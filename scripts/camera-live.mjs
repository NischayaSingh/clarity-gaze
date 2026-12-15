/**
 * Try real eye tracking: a browser window on the camera setup page, with the
 * demo page in a second tab. Uses a temporary profile, so calibration is
 * forgotten on quit. npm run camera
 */
import { close, demo, evaluate, exited, launch, open, send, sleep } from './browser.mjs';

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => close().then(() => process.exit()));

try {
  const id = await launch({ visible: true });
  const popup = await open(`chrome-extension://${id}/popup.html`);
  await open(demo);
  const setup = await open(`chrome-extension://${id}/onboarding.html`);
  await sleep(1500);
  const { targetInfos } = await send('Target.getTargets');
  const seen = new Set();
  for (const t of targetInfos.filter((t) => t.type === 'page')) {
    // The blank tab and the second setup tab opened by installing are not needed.
    const extra = t.url === 'about:blank' || (t.url.endsWith('/onboarding.html') && seen.has(t.url));
    if (t.url.endsWith('/onboarding.html')) seen.add(t.url);
    if (extra) await send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
  }
  const [front] = (await send('Target.getTargets')).targetInfos.filter((t) => t.url.endsWith('/onboarding.html'));
  if (front) await send('Target.activateTarget', { targetId: front.targetId });
  console.log('The window is open. Click "Allow camera" and choose Allow. Cmd+Q in that window ends it.');

  // Report the tracker's state, never any picture.
  let last = '';
  let open_ = true;
  exited().then(() => (open_ = false));
  while (open_) {
    const state = await evaluate(popup.session, `chrome.storage.session.get('tracker').then(r => r.tracker?.state ?? '')`).catch(() => last);
    if (state !== last) console.log(`camera: ${(last = state) || 'off'}`);
    await sleep(1000);
  }
} catch (error) {
  console.error('Stopped:', error.message);
  process.exitCode = 1;
} finally {
  await close();
  process.exit();
}
