/**
 * Glue between a ReadingController and the extension: settings, gaze input,
 * calibration clicks and simplification requests. Shared by the content script
 * and the PDF viewer.
 */
import { ReadingController } from './controller.js';
import { rulesResult } from '../shared/generate.js';
import { learnFromFeedback } from '../shared/adapt.js';

const MOUSE_HZ = 30;
const REST_MS = 300; // pointer still this long after travelling: probably looked at
const REST_TRAVEL_PX = 150;

const send = (message) => chrome.runtime.sendMessage(message);

/**
 * @param {Element} root where to look for paragraphs
 * @param {{listen?: Function, viewer?: boolean}} [options] how messages arrive
 */
export function attach(root, { listen, viewer = false } = {}) {
  let settings = null;
  let zoom = 1;
  let origin = null; // screen position of the viewport's top-left corner
  let mouse = null;
  let mouseTimer = null;
  let restTimer = null;
  let travelled = 0;
  let previous = null;

  // What the bandit knows lives in extension storage, shared by all tabs.
  let policy = null;
  chrome.storage.local.get('policy').then((stored) => (policy = stored.policy ?? null));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.policy) policy = changes.policy.newValue ?? null;
  });
  const memory = {
    get: () => policy,
    set(next) {
      policy = next;
      chrome.storage.local.set({ policy: next }).catch(() => {});
    },
    // Page text is only kept if the reader asked for it.
    example(entry) {
      if (!settings?.keepExamples) return;
      chrome.storage.local
        .get('examples')
        .then(({ examples = [] }) => chrome.storage.local.set({ examples: [...examples, entry].slice(-200) }))
        .catch(() => {});
    },
  };

  const controller = new ReadingController({
    root,
    memory,
    onFeedback(event) {
      const adaptScore = learnFromFeedback(settings?.adaptScore ?? 0, event);
      chrome.storage.local.set({ adaptScore }).catch(() => {});
    },
    async simplify(text, writer) {
      if (writer !== 'ai') return rulesResult(text);
      const reply = await send({ type: 'cg:simplify', text }).catch(() => null);
      return reply?.bullets ? reply : rulesResult(text, 'The AI model did not answer.');
    },
  });

  const active = () => settings?.enabled && document.visibilityState === 'visible';

  function apply(next, nextZoom) {
    settings = next;
    if (nextZoom) zoom = nextZoom;
    clearInterval(mouseTimer);
    if (!settings.enabled) return controller.stop();
    controller.configure(settings);
    if (settings.source === 'mouse') {
      controller.tune(0); // a mouse does not jitter
      mouseTimer = setInterval(() => {
        if (mouse && active()) controller.gaze(mouse.x, mouse.y);
      }, 1000 / MOUSE_HZ);
    }
  }

  // Calibration targets are stored in screen coordinates so that they carry
  // over between windows and pages.
  function calibrate(event, kind) {
    origin = { x: event.screenX - event.clientX * zoom, y: event.screenY - event.clientY * zoom };
    if (!active() || settings.source !== 'webcam' || !event.isTrusted) return;
    send({ type: 'cg:calibrate', x: event.screenX, y: event.screenY, kind }).catch(() => {});
  }

  addEventListener(
    'mousemove',
    (event) => {
      mouse = { x: event.clientX, y: event.clientY };
      if (active() && settings.source === 'mouse') controller.drawDot(mouse.x, mouse.y);
      if (previous) travelled += Math.hypot(event.screenX - previous.screenX, event.screenY - previous.screenY);
      previous = { screenX: event.screenX, screenY: event.screenY };
      clearTimeout(restTimer);
      restTimer = setTimeout(() => {
        if (travelled > REST_TRAVEL_PX) calibrate(event, 'rest');
        travelled = 0;
      }, REST_MS);
    },
    { passive: true, capture: true },
  );
  addEventListener(
    'click',
    (event) => {
      clearTimeout(restTimer);
      travelled = 0;
      calibrate(event, 'click');
    },
    { capture: true },
  );

  // Alt+Shift+S simplifies the paragraph under the pointer, without any gaze.
  addEventListener('keydown', (event) => {
    if (!active() || !event.altKey || !event.shiftKey || event.code !== 'KeyS' || !mouse) return;
    const element = controller.paragraphAt(mouse.x, mouse.y);
    if (element) {
      event.preventDefault();
      controller.intervene(element, 'shortcut');
    }
  });

  document.addEventListener('visibilitychange', () => controller.detector.reset());

  const subscribe = listen ?? ((handler) => chrome.runtime.onMessage.addListener((m) => void handler(m)));
  subscribe((message) => {
    if (message.type === 'cg:settings') apply(message.settings, message.zoom);
    if (message.type === 'cg:gaze' && active() && settings.source === 'webcam') {
      zoom = message.zoom || zoom;
      controller.tune(message.noise ?? 60);
      const from = origin ?? {
        x: window.screenX,
        y: window.screenY + window.outerHeight - window.innerHeight * zoom,
      };
      controller.gaze((message.x - from.x) / zoom, (message.y - from.y) / zoom);
    }
  });

  // Moving or resizing the window invalidates the measured origin.
  addEventListener('resize', () => (origin = null));

  send({ type: 'cg:hello', viewer })
    .then((reply) => reply?.settings && apply(reply.settings, reply.zoom))
    .catch(() => {});

  return controller;
}
