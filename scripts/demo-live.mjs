/**
 * A demo you can watch: opens a visible browser window with the extension in
 * mouse mode (no camera), rereads one paragraph until it is simplified, then
 * stays open to try. Close the browser to end. npm run demo:live
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { close, demo, evaluate, exited, launch, open, root, send, sleep, until } from './browser.mjs';

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => close().then(() => process.exit()));

try {
  const hidden = Boolean(process.env.CG_HEADLESS); // to check the walkthrough itself
  const id = await launch({ visible: !hidden });
  const popup = await open(`chrome-extension://${id}/popup.html`);
  await evaluate(
    popup.session,
    `chrome.storage.local.set({ enabled: true, source: 'mouse', engine: 'learn', sensitivity: 'medium', showGazeDot: true })`,
  );

  const reader = await open(`chrome-extension://${id}/viewer.html`);
  await send('Target.activateTarget', { targetId: reader.targetId });
  const { root: document } = await send('DOM.getDocument', {}, reader.session);
  const { nodeId } = await send('DOM.querySelector', { nodeId: document.nodeId, selector: '#file' }, reader.session);
  await send('DOM.setFileInputFiles', { nodeId, files: [join(root, 'demo/sample-notice.pdf')] }, reader.session);
  await until('PDF', () => evaluate(reader.session, `document.querySelectorAll('.block').length >= 2`));

  const page = await open(demo);
  /** Put the demo page in front; the first-install setup tab can open late. */
  async function showPage() {
    const { targetInfos } = await send('Target.getTargets');
    for (const t of targetInfos) {
      if (t.type === 'page' && (t.url === 'about:blank' || t.url.endsWith('/onboarding.html'))) {
        await send('Target.closeTarget', { targetId: t.targetId });
      }
    }
    await send('Target.activateTarget', { targetId: page.targetId });
    await send('Page.bringToFront', {}, page.session);
  }
  await sleep(3000);

  /** Move the pointer along a paragraph, as eyes would. */
  async function read(selector, ms) {
    const box = await evaluate(
      page.session,
      `(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`,
    );
    const started = Date.now();
    for (let part = 0; part < 1; part = (Date.now() - started) / ms) {
      await send(
        'Input.dispatchMouseEvent',
        { type: 'mouseMoved', x: box.x + 40 + (box.w - 80) * part, y: box.y + box.h / 2 },
        page.session,
      );
      await sleep(12);
    }
    if (process.env.CG_DEBUG) {
      const seen = await evaluate(page.session, `JSON.stringify({ y: Math.round(scrollY), dot: document.querySelector('[data-cg-ui=dot]')?.style.transform, cards: document.querySelectorAll('[data-cg-ui=card]').length, state: document.visibilityState })`);
      console.log('   ', selector, `box ${Math.round(box.y)}+${Math.round(box.h)}`, seen);
    }
  }

  const hasCard = () => evaluate(page.session, `!!document.querySelector('[data-cg-ui=card]')`);
  async function walkthrough() {
    await showPage();
    await evaluate(page.session, `scrollTo(0, 0)`);
    console.log('Reading the first paragraph, then going back to it three times…');
    await read('#eligibility', 1500);
    for (let i = 1; i <= 3; i++) {
      await read('#deadline', 1100);
      console.log(`  reread ${i} of 3`);
      await read('#eligibility', 1100);
    }
    return until('simplified card', hasCard, 6000).catch(() => false);
  }

  console.log('Please keep your mouse off the demo window for about 15 seconds.');
  await sleep(2000);
  if ((await walkthrough()) || (await walkthrough())) {
    console.log('The paragraph was simplified.');
  } else {
    const state = await evaluate(page.session, `document.visibilityState + ', ' + innerWidth + 'x' + innerHeight`);
    console.log(`The walkthrough did not trigger (page ${state}). Try it yourself: point at a paragraph and press Option+Shift+S.`);
  }

  const { data } = await send('Page.captureScreenshot', {}, page.session);
  if (process.env.CG_SHOT) writeFileSync(process.env.CG_SHOT, Buffer.from(data, 'base64'));

  console.log('The window is yours. Close the browser (Cmd+Q in that window) to end the demo.');
  if (!hidden && !process.env.CG_DEBUG) await exited();
} catch (error) {
  console.error('Demo stopped:', error.message);
  process.exitCode = 1;
} finally {
  await close();
  process.exit();
}
