const $ = (id) => document.getElementById(id);
const send = (message) => chrome.runtime.sendMessage(message);

const WHERE_TO_ALLOW =
  'Click the camera icon in the address bar and allow it. On a Mac, also open System Settings, Privacy & Security, Camera, and turn your browser on. Then quit and reopen the browser.';
const PROBLEMS = {
  NotAllowedError: `The camera is blocked. ${WHERE_TO_ALLOW}`,
  NotFoundError: 'No camera was found. Plug one in, or open the laptop lid, and try again.',
  NotReadableError: 'The camera is busy or cannot start. Close other apps that use it (Meet, Zoom, FaceTime) and try again.',
};
let preview = null;

/** Show what the camera sees, so it is obvious that it works. It stays here. */
function showPreview(stream) {
  preview?.getTracks().forEach((track) => track.stop());
  preview = stream;
  $('preview').srcObject = stream;
  $('preview').hidden = false;
  return $('preview').play();
}

function enableSteps() {
  $('calibrate').disabled = $('check').disabled = false;
}

// The permission prompt can only be shown by a visible extension page; the
// offscreen document inherits the answer.
async function startCamera() {
  $('allow').disabled = true;
  $('camera-status').textContent = 'Waiting for the camera. If your browser or Mac asks, choose Allow.';
  // getUserMedia can wait for ever without saying why.
  const slow = setTimeout(() => {
    $('camera-status').textContent = `Still waiting. If you see no question, the camera is probably blocked. ${WHERE_TO_ALLOW}`;
    $('allow').disabled = false;
  }, 10_000);
  try {
    await showPreview(await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } }));
    $('camera-status').textContent = 'Camera is working. Sit so your whole face is in the picture.';
    enableSteps();
    await chrome.storage.local.set({ enabled: true, source: 'webcam' });
    await send({ type: 'cg:sync' });
  } catch (error) {
    $('camera-status').textContent = PROBLEMS[error.name] ?? `The camera could not start (${error.name}: ${error.message}).`;
  }
  clearTimeout(slow);
  $('allow').disabled = false;
}

$('allow').addEventListener('click', startCamera);
navigator.permissions.query({ name: 'camera' }).then((permission) => {
  if (permission.state === 'granted') startCamera();
});

const POINTS = [0.08, 0.5, 0.92].flatMap((y) => [0.06, 0.5, 0.94].map((x) => [x, y]));
const HINT = 'Look at the dot, then click it. Press Esc to stop.';
let queue = null; // null while the dots are not a calibration

function next() {
  const point = queue.shift();
  if (!point) return finish('Calibration saved.');
  $('target').style.left = `${point[0] * 100}%`;
  $('target').style.top = `${point[1] * 100}%`;
  $('target').focus();
}

function finish(message) {
  queue = null;
  $('stage').hidden = true;
  $('calibration-status').textContent = message;
}

$('calibrate').addEventListener('click', async () => {
  $('hint').textContent = HINT;
  await chrome.storage.local.set({ enabled: true, source: 'webcam' });
  await send({ type: 'cg:sync' });
  queue = [...POINTS, ...POINTS];
  $('stage').hidden = false;
  next();
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let busy = false;

$('target').addEventListener('click', async (event) => {
  if (!event.screenX && !event.screenY) return; // keyboard click: not a gaze target
  if (busy || !queue) return;
  busy = true;
  const message = { type: 'cg:calibrate', x: event.screenX, y: event.screenY, kind: 'calibration' };
  const reply = await send(message);
  if (reply?.recorded) {
    // The eyes are still on the dot: a second look costs nothing.
    await wait(300);
    await send(message);
    $('hint').textContent = HINT;
    next();
  } else {
    $('hint').textContent = 'The camera cannot see your eyes yet. Face the screen, wait a moment and click again.';
  }
  busy = false;
});

const CHECK_POINTS = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
let collect = null;

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'cg:gaze') collect?.push(message);
});

const middle = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

// Measures the distance between where the dot is and where the model thinks
// you look. Nothing is learned during the check.
$('check').addEventListener('click', async (event) => {
  const zoom = await chrome.tabs.getZoom();
  const from = event.screenX
    ? { x: event.screenX - event.clientX * zoom, y: event.screenY - event.clientY * zoom }
    : { x: window.screenX, y: window.screenY + window.outerHeight - window.innerHeight * zoom };
  await chrome.storage.local.set({ enabled: true, source: 'webcam' });
  await send({ type: 'cg:sync' });
  $('stage').hidden = false;
  $('hint').textContent = 'Look at the dot until it moves. Press Esc to stop.';
  const errors = [];
  for (const [fx, fy] of CHECK_POINTS) {
    if ($('stage').hidden) return;
    $('target').style.left = `${fx * 100}%`;
    $('target').style.top = `${fy * 100}%`;
    await wait(900); // time for the eyes to arrive
    collect = [];
    await wait(1100);
    if (collect.length >= 5) {
      const x = from.x + fx * innerWidth * zoom;
      const y = from.y + fy * innerHeight * zoom;
      errors.push(Math.hypot(middle(collect.map((p) => p.x)) - x, middle(collect.map((p) => p.y)) - y));
    }
    collect = null;
  }
  if ($('stage').hidden) return;
  $('stage').hidden = true;
  if (errors.length < 3) {
    $('check-status').textContent = 'No gaze estimates arrived. Calibrate first, and make sure your face is visible.';
    return;
  }
  const error = Math.round(middle(errors) / zoom);
  const lines = Math.max(1, Math.round(error / 24));
  $('check-status').textContent = `Typical error: ${error} px, about ${lines} line${lines === 1 ? '' : 's'} of text.`;
});

addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('stage').hidden) finish('Calibration stopped.');
});

$('clear').addEventListener('click', async () => {
  await send({ type: 'cg:clear-calibration' });
  $('calibration-status').textContent = 'Calibration forgotten.';
});

chrome.storage.session.onChanged?.addListener((changes) => {
  const tracker = changes.tracker?.newValue;
  if (!tracker) return;
  const text = {
    starting: 'Loading the face tracker…',
    'no-face': 'No face visible. Move into view of the camera and face a light.',
    'needs-calibration': 'Your face is being tracked. Ready to calibrate.',
    tracking: 'Your face is being tracked.',
    error: `The face tracker stopped: ${tracker.detail}`,
  }[tracker.state];
  if (text) $('calibration-status').textContent = text;
});
