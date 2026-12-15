/** Launch a browser with a throwaway profile and dist/ loaded, driven over CDP. */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDemo } from './serve-demo.mjs';

export const root = fileURLToPath(new URL('..', import.meta.url));
const browser = process.argv[2] ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let profile;
let server;
let child;
export let demo;
let socket;
let nextId = 0;
const pending = new Map();
const targets = new Map(); // sessionId -> targetInfo
const external = new Set();
const local = new Set(); // proof that requests are being observed
const logs = [];

function send(method, params = {}, sessionId) {
  const id = ++nextId;
  socket.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${method} timed out`)), 90_000);
    pending.set(id, { resolve, reject, timer, method });
  });
}

function onMessage({ data }) {
  const message = JSON.parse(data);
  if (message.id) {
    const call = pending.get(message.id);
    if (!call) return;
    pending.delete(message.id);
    clearTimeout(call.timer);
    message.error ? call.reject(new Error(`${call.method}: ${message.error.message}`)) : call.resolve(message.result);
    return;
  }
  const { method, params, sessionId } = message;
  if (method === 'Target.attachedToTarget') {
    const session = params.sessionId;
    targets.set(session, params.targetInfo);
    const quiet = () => {};
    send('Runtime.enable', {}, session).catch(quiet);
    send('Network.enable', {}, session).catch(quiet);
    send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, session).catch(quiet);
    send('Runtime.runIfWaitingForDebugger', {}, session).catch(quiet);
  }
  if (method === 'Network.requestWillBeSent') {
    const url = params.request.url;
    const origin = targets.get(sessionId)?.url ?? '';
    const ours = origin.startsWith('chrome-extension://') || origin.startsWith(demo);
    if (!ours) return;
    if (/^(chrome-extension|data|blob):/.test(url)) local.add(url);
    else if (!url.startsWith(demo)) external.add(url);
  }
  if (method === 'Runtime.consoleAPICalled' || method === 'Runtime.exceptionThrown') {
    const text =
      params.exceptionDetails?.exception?.description ??
      params.args?.map((a) => a.value ?? a.description).join(' ');
    logs.push(`[${targets.get(sessionId)?.url.split('/').pop()}] ${params.type ?? 'exception'}: ${text}`.slice(0, 300));
  }
}

async function evaluate(sessionId, expression) {
  const { result, exceptionDetails } = await send(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    sessionId,
  );
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

async function until(label, check, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check().catch(() => null);
    if (value) return value;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function open(url) {
  const { targetId } = await send('Target.createTarget', { url });
  const session = await until(`tab ${url}`, async () => [...targets].find(([, t]) => t.targetId === targetId)?.[0]);
  await until('page load', () =>
    evaluate(session, `location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`),
  );
  return { session, targetId };
}

/** @param {{visible?: boolean}} [options] a real window using the real camera */
export async function launch({ visible = false } = {}) {
  profile = mkdtempSync(join(tmpdir(), 'cg-e2e-'));
  server = await serveDemo(0);
  demo = `http://127.0.0.1:${server.address().port}/`;
  const flags = [
    // A visible demo window keeps running even when another app covers it.
    ...(visible
      ? ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling']
      : ['--headless=new', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']),
    `--user-data-dir=${profile}`,
    `--load-extension=${join(root, 'dist')}`,
    `--disable-extensions-except=${join(root, 'dist')}`,
    '--remote-debugging-port=0',
    ...(process.env.CG_FAKE_VIDEO
      ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${process.env.CG_FAKE_VIDEO}`]
      : []),
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1200,900',
    'about:blank',
  ];
  // macOS asks for the camera on behalf of whoever started the program. Started
  // directly from a terminal or a coding tool, the browser never gets to ask,
  // so a real window is opened the way the Finder would open it.
  const bundle = /^(.*\.app)\/Contents\/MacOS\//.exec(browser)?.[1];
  const viaSystem = visible && process.platform === 'darwin' && bundle;
  child = viaSystem
    ? spawn('/usr/bin/open', ['-W', '-n', '-a', bundle, '--args', ...flags], { stdio: 'ignore' })
    : spawn(browser, flags, { stdio: 'ignore' });

  const portFile = join(profile, 'DevToolsActivePort');
  await until('browser start', async () => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'), 60_000);
  const [port, path] = readFileSync(portFile, 'utf8').split('\n');
  socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  socket.onmessage = onMessage;
  await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = reject)));
  await send('Target.setDiscoverTargets', { discover: true });
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });

  return until('extension', async () => {
    const { targetInfos } = await send('Target.getTargets');
    const worker = targetInfos.find((t) => t.url.startsWith('chrome-extension://') && t.url.endsWith('background.js'));
    return worker && new URL(worker.url).host;
  });
}

export async function close() {
  // Ask the browser itself: killing `open` would leave it running.
  if (socket?.readyState === 1) await Promise.race([send('Browser.close').catch(() => {}), sleep(3000)]);
  child?.kill();
  server?.close();
  await sleep(1000);
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}

/** Resolves when the browser is closed. */
export const exited = () => new Promise((resolve) => child.once('exit', resolve));

export { send, evaluate, until, open, external, local, logs };
