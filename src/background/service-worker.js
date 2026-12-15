/**
 * Routes messages between pages and the offscreen document, which owns the
 * camera and the model. Holds no page text beyond the request in flight.
 */
import { loadSettings } from '../shared/settings.js';

const OFFSCREEN = 'offscreen.html';
let opening = null;

/** Callers share one promise, so none sends before the document has loaded. */
function ensureOffscreen() {
  opening ??= (async () => {
    if (await chrome.offscreen.hasDocument()) return;
    await chrome.offscreen.createDocument({
      url: OFFSCREEN,
      reasons: ['USER_MEDIA', 'WORKERS'],
      justification: 'Estimate gaze from the webcam and rewrite paragraphs on this device.',
    });
  })().finally(() => (opening = null));
  return opening;
}

const toOffscreen = (message) => chrome.runtime.sendMessage({ ...message, target: 'offscreen' });

async function zoomOf(tabId) {
  return chrome.tabs.getZoom(tabId).catch(() => 1);
}

/** Start or stop the camera to match the settings. */
async function sync() {
  const settings = await loadSettings();
  const needsCamera = settings.enabled && settings.source === 'webcam';
  const needsModel = settings.enabled && (settings.engine === 'ai' || (settings.engine === 'learn' && settings.learnWithAi));
  if (needsCamera || needsModel) {
    await ensureOffscreen();
    await toOffscreen({ type: needsCamera ? 'start-camera' : 'stop-camera' });
    if (needsModel) await toOffscreen({ type: 'warm' });
  } else if (await chrome.offscreen.hasDocument()) {
    await chrome.offscreen.closeDocument();
    await chrome.storage.session.remove('tracker');
  }
  await chrome.action.setBadgeText({ text: settings.enabled ? 'ON' : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#2f6f6a' });
}

async function broadcastSettings() {
  const settings = await loadSettings();
  for (const tab of await chrome.tabs.query({})) {
    const zoom = await zoomOf(tab.id);
    chrome.tabs.sendMessage(tab.id, { type: 'cg:settings', settings, zoom }).catch(() => {});
  }
  chrome.runtime.sendMessage({ type: 'cg:settings', settings }).catch(() => {});
}

// Looking these up for every sample would add delay, so they are remembered.
let target = null;
const forgetTarget = () => (target = null);
chrome.tabs.onActivated.addListener(forgetTarget);
chrome.tabs.onZoomChange.addListener(forgetTarget);
chrome.windows.onFocusChanged.addListener(forgetTarget);

async function findTarget() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return null;
  const { viewerTabs = [] } = await chrome.storage.session.get('viewerTabs');
  return { tabId: tab.id, zoom: await zoomOf(tab.id), viewer: viewerTabs.includes(tab.id), at: Date.now() };
}

/** Gaze goes only to the tab the user is looking at. */
async function forwardGaze(message) {
  if (!target || Date.now() - target.at > 1000) target = await findTarget();
  if (!target) return;
  const { tabId, zoom, viewer } = target;
  const payload = { ...message, zoom, tabId };
  if (viewer) chrome.runtime.sendMessage({ ...payload, target: 'viewer' }).catch(() => {});
  else chrome.tabs.sendMessage(tabId, payload).catch(() => {});
}

async function handle(message, sender) {
  switch (message.type) {
    case 'cg:hello': {
      const tabId = sender.tab?.id;
      if (message.viewer && tabId !== undefined) {
        const { viewerTabs = [] } = await chrome.storage.session.get('viewerTabs');
        await chrome.storage.session.set({ viewerTabs: [...new Set([...viewerTabs, tabId])] });
        forgetTarget();
      }
      return { settings: await loadSettings(), zoom: tabId === undefined ? 1 : await zoomOf(tabId), tabId };
    }
    case 'cg:gaze':
      await forwardGaze(message);
      return {};
    case 'cg:calibrate':
      if (!(await chrome.offscreen.hasDocument())) return { recorded: false };
      return toOffscreen({ type: 'calibrate', x: message.x, y: message.y, kind: message.kind });
    case 'cg:clear-calibration':
      await ensureOffscreen();
      return toOffscreen({ type: 'clear-calibration' });
    case 'cg:simplify':
      await ensureOffscreen();
      return toOffscreen({ type: 'simplify', text: message.text });
    case 'cg:tracker-status':
      await chrome.storage.session.set({ tracker: message.status });
      return {};
    case 'cg:sync':
      await sync();
      return {};
    default:
      return {};
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || message.target || !message.type?.startsWith('cg:')) return false;
  handle(message, sender).then(sendResponse, (error) => sendResponse({ error: String(error.message ?? error) }));
  return true;
});

chrome.storage.onChanged.addListener((changes, area) => {
  // Learned data changes often and is not a setting.
  if (area === 'local' && Object.keys(changes).some((key) => key !== 'policy' && key !== 'examples')) {
    sync().then(broadcastSettings, console.error);
  }
});

chrome.runtime.onStartup.addListener(sync);
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: 'onboarding.html' });
  sync();
});
