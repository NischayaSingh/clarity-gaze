/**
 * End-to-end check of the built extension in a throwaway headless browser
 * profile with a fake camera. Usage: npm run e2e [-- /path/to/chromium]
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { close, demo, evaluate, external, launch, local, logs, open, root, send, sleep, until } from './browser.mjs';

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
}

try {
  const id = await launch();
  check('extension loads', true);
  const popup = await open(`chrome-extension://${id}/popup.html`);
  const set = (settings) => evaluate(popup.session, `chrome.storage.local.set(${JSON.stringify(settings)})`);
  await set({ enabled: true, source: 'mouse', engine: 'learn', sensitivity: 'medium', keepExamples: true });

  // --- web page, mouse standing in for gaze --------------------------------
  const page = await open(demo);
  await send('Target.activateTarget', { targetId: page.targetId });
  await sleep(1000);
  const centre = (selector) =>
    evaluate(page.session, `(() => { const e = document.querySelector('${selector}'); e.scrollIntoView({block:'center'}); const r = e.getBoundingClientRect(); return {x: r.x + 100, y: r.y + r.height / 2}; })()`);
  const point = async (selector) => {
    const r = await evaluate(page.session, `(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return {x: r.x + 100, y: r.y + r.height / 2}; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...r }, page.session);
  };
  const cards = () => evaluate(page.session, `document.querySelectorAll('[data-cg-ui=card]').length`);
  const cardText = (part) =>
    evaluate(page.session, `[...document.querySelectorAll('[data-cg-ui=card]')].map(h => h.shadowRoot.querySelector('${part}').textContent).join(' | ')`);

  await evaluate(page.session, 'scrollTo(0, 0)');
  await point('#eligibility');
  await sleep(1600);
  for (let i = 0; i < 2; i++) {
    await point('#deadline');
    await sleep(1400);
    await point('#eligibility');
    await sleep(1400);
  }
  check('two rereads do not trigger', (await cards()) === 0);
  await point('#deadline');
  await sleep(1400);
  await point('#eligibility');
  await until('card', async () => (await cards()) === 1, 8000).catch(() => {});
  check('third reread simplifies that paragraph only', (await cards()) === 1);
  check('original is hidden, not removed', await evaluate(page.session, `getComputedStyle(document.querySelector('#eligibility')).display === 'none'`));
  check('numbers survive', /31 July 2026/.test(await cardText('ul')) && /2,50,000/.test(await cardText('ul')));

  // Read the card with the pointer, then look away: that is one lesson.
  const stored = () => evaluate(popup.session, `chrome.storage.local.get(['policy','examples'])`);
  const card = await evaluate(page.session, `(() => { const r = document.querySelector('[data-cg-ui=card]').shadowRoot.querySelector('ul').getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height}; })()`);
  for (let i = 0; i <= 80; i++) { // about 10 s, the time it takes to read
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: card.x + 30 + ((i % 10) * (card.w - 60)) / 10, y: card.y + 12 + (i / 80) * (card.h - 24) }, page.session);
    await sleep(120);
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, page.session);
  const lesson = await until('lesson', async () => ((await stored()).policy?.readings ? stored() : null), 8000).catch(() => null);
  check('reading the card teaches the policy', Boolean(lesson), lesson ? `reward ${lesson.examples?.[0]?.reward}` : '');
  await evaluate(page.session, `document.querySelector('[data-cg-ui=card]').shadowRoot.querySelector('.toggle').click()`);
  check('"Show original" restores it', await evaluate(page.session, `getComputedStyle(document.querySelector('#eligibility')).display !== 'none'`));
  await evaluate(page.session, `document.querySelector('[data-cg-ui=card]').shadowRoot.querySelector('.close').click()`);

  const shortcut = async (selector) => {
    const r = await centre(selector);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...r }, page.session);
    for (const type of ['rawKeyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, modifiers: 9, key: 'S', code: 'KeyS', windowsVirtualKeyCode: 83 }, page.session);
    }
  };
  await shortcut('#declaration');
  await until('form card', async () => (await cards()) === 1, 8000).catch(() => {});
  check('paragraph with a form field stays usable', await evaluate(page.session, `(() => { const i = document.querySelector('#name'); i.focus(); return i.offsetParent !== null && document.activeElement === i; })()`));
  await shortcut('#bank');
  await until('list card', async () => (await cards()) === 2, 8000).catch(() => {});
  check('list items work and stay valid HTML', await evaluate(page.session, `!!document.querySelector('#bank > [data-cg-ui=card]')`));

  // --- on-device model ------------------------------------------------------
  await evaluate(page.session, `document.querySelectorAll('[data-cg-ui=card]').forEach(h => h.shadowRoot.querySelector('.close').click())`);
  await set({ engine: 'ai' });
  await sleep(1500);
  const started = Date.now();
  await shortcut('#eligibility');
  await until('AI card', async () => (await cards()) === 1 && !/Rewriting/.test(await cardText('ul')), 60_000);
  const note = await cardText('.note');
  check('AI engine answers (model or safe fallback)', note.length > 0, `${((Date.now() - started) / 1000).toFixed(1)} s: ${note}`);
  console.log('      ', await cardText('ul'));
  const { data } = await send('Page.captureScreenshot', {}, page.session);
  if (process.env.CG_SHOT) writeFileSync(process.env.CG_SHOT, Buffer.from(data, 'base64'));

  // --- webcam pipeline ------------------------------------------------------
  await set({ source: 'webcam' });
  const tracker = await until(
    'tracker',
    async () => {
      const t = await evaluate(popup.session, `chrome.storage.session.get('tracker').then(r => r.tracker)`);
      return t && !['starting', 'stopped'].includes(t.state) ? t : null;
    },
    40_000,
  );
  check('camera and face tracker start', ['no-face', 'needs-calibration', 'tracking'].includes(tracker.state), `${tracker.state} ${tracker.detail}`);

  if (process.env.CG_FAKE_VIDEO) {
    await send('Target.activateTarget', { targetId: page.targetId });
    for (let i = 0; i < 6; i++) {
      await evaluate(popup.session, `chrome.runtime.sendMessage({type:'cg:calibrate', x:${200 + i * 60}, y:${300 + i * 20}, kind:'click'})`);
      await sleep(300);
    }
    const state = await until('gaze', async () => {
      const t = await evaluate(popup.session, `chrome.storage.session.get('tracker').then(r => r.tracker)`);
      return t.state === 'tracking' ? t : null;
    }, 8000).catch(() => null);
    check('calibration leads to gaze estimates', Boolean(state));
    await set({ showGazeDot: true });
    const dot = () => `!!document.querySelector('[data-cg-ui=dot]')`;
    const onPage = await until('dot', () => evaluate(page.session, dot()), 8000).catch(() => false);
    check('webcam gaze reaches the web page', onPage);
    const reader = await open(`chrome-extension://${id}/viewer.html`);
    await send('Target.activateTarget', { targetId: reader.targetId });
    const inViewer = await until('viewer dot', () => evaluate(reader.session, dot()), 8000).catch(() => false);
    check('webcam gaze reaches the PDF reader', inViewer);
    await set({ showGazeDot: false });

    // The setup page, clicked the way a person would.
    const setup = await open(`chrome-extension://${id}/onboarding.html`);
    await send('Target.activateTarget', { targetId: setup.targetId });
    const press = async (selector) => {
      const point = await evaluate(setup.session, `(() => { const e = document.querySelector('${selector}'); e.scrollIntoView({block:'nearest'}); const r = e.getBoundingClientRect(); return {x: r.x + r.width / 2, y: r.y + r.height / 2}; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 }, setup.session);
      }
    };
    const trackerNow = () => evaluate(popup.session, `chrome.storage.session.get('tracker').then(r => r.tracker)`);
    await evaluate(popup.session, `chrome.runtime.sendMessage({ type: 'cg:clear-calibration' })`);
    await sleep(1500);
    check('"Forget what it learned" empties the model', (await trackerNow()).samples === 0);
    await until('buttons', () => evaluate(setup.session, `!document.querySelector('#calibrate').disabled`));
    await press('#calibrate');
    for (let i = 0; i < 18; i++) {
      await sleep(550);
      await press('#target');
    }
    const saved = await until('calibration', () => evaluate(setup.session, `document.querySelector('#calibration-status').textContent.includes('saved')`), 15_000).catch(() => false);
    await sleep(1500);
    const learned = (await trackerNow()).samples;
    check('dot calibration teaches the model', saved && learned >= 30, `${learned} samples`);
    await press('#check');
    const result = await until('accuracy', () => evaluate(setup.session, `document.querySelector('#check-status').textContent`), 25_000).catch(() => '');
    check('accuracy check reports a figure', /Typical error: \d+ px/.test(result), result);
  }

  // --- PDF reader -----------------------------------------------------------
  await set({ source: 'mouse', engine: 'rules', keepExamples: false });
  const viewer = await open(`chrome-extension://${id}/viewer.html`);
  await send('Target.activateTarget', { targetId: viewer.targetId });
  const { root: document } = await send('DOM.getDocument', {}, viewer.session);
  const { nodeId } = await send('DOM.querySelector', { nodeId: document.nodeId, selector: '#file' }, viewer.session);
  await send('DOM.setFileInputFiles', { nodeId, files: [join(root, 'demo/sample-notice.pdf')] }, viewer.session);
  await until('PDF paragraphs', () => evaluate(viewer.session, `document.querySelectorAll('.block').length >= 2`));
  await sleep(500);
  const r = await evaluate(viewer.session, `(() => { const r = document.querySelectorAll('.block')[1].getBoundingClientRect(); return {x: r.x + 60, y: r.y + r.height / 2}; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...r }, viewer.session);
  for (const type of ['rawKeyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, modifiers: 9, key: 'S', code: 'KeyS', windowsVirtualKeyCode: 83 }, viewer.session);
  }
  await until('PDF card', () => evaluate(viewer.session, `!!document.querySelector('[data-cg-ui=card]')?.shadowRoot.textContent.includes('31 March')`), 8000).catch(() => {});
  check('PDF paragraph is simplified', await evaluate(viewer.session, `!!document.querySelector('[data-cg-ui=card]')?.shadowRoot.textContent.includes('31 March')`));

  check('no request left the computer', external.size === 0 && local.size > 0, [...external].join(', ') || `${local.size} local requests observed`);
} catch (error) {
  failures++;
  console.log('FAIL ', error.message);
} finally {
  if (failures || process.env.CG_LOGS) console.log(logs.slice(-30).join('\n'));
  await close();
  process.exit(failures ? 1 : 0);
}
