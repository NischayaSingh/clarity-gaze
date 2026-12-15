import { DEFAULT_SETTINGS, PASS_THRESHOLDS, loadSettings } from '../shared/settings.js';
import { rereadsNeeded } from '../shared/adapt.js';
import { ARMS, favourite } from '../shared/bandit.js';

const STATUS = {
  starting: 'Starting the camera…',
  tracking: 'Tracking your gaze.',
  'needs-calibration': 'Camera is on. Click around a page, or open “Set up camera”, so it can learn your eyes.',
  'no-face': 'Camera is on, but no face is visible.',
  'no-permission': 'Camera access is needed. Open “Set up camera”.',
  error: 'The camera could not start.',
  stopped: '',
};

const settings = await loadSettings();

async function showStatus() {
  const { tracker } = await chrome.storage.session.get('tracker');
  const current = await loadSettings();
  const element = document.getElementById('status');
  if (!current.enabled) element.textContent = 'Off. The camera is not in use.';
  else if (current.source === 'mouse') element.textContent = 'Demo mode: following the mouse pointer.';
  else element.textContent = STATUS[tracker?.state] ?? 'Starting the camera…';

  const lines = [];
  if (current.enabled && current.source === 'webcam' && tracker?.fps) {
    lines.push(`${tracker.fps} looks a second, learned from ${tracker.samples}.`);
    if (tracker.errorPx != null) lines.push(`Typical error ${tracker.errorPx} px over your last ${tracker.checks} clicks.`);
  }
  const needed = rereadsNeeded(PASS_THRESHOLDS[current.sensitivity], current.adaptScore);
  lines.push(`Offers help after ${needed} rereads${current.adaptScore ? ' (adjusted to you)' : ''}.`);
  const { policy, examples = [] } = await chrome.storage.local.get(['policy', 'examples']);
  if (policy?.readings) {
    const best = favourite(policy);
    lines.push(`Learned from ${policy.readings} reading${policy.readings === 1 ? '' : 's'}.`);
    if (best) lines.push(`So far you read “${ARMS[best].label.toLowerCase()}” best.`);
  }
  if (examples.length) lines.push(`${examples.length} training examples kept.`);
  document.getElementById('export').disabled = !examples.length;
  document.getElementById('learned').textContent = lines.join(' ');
}

for (const key of Object.keys(DEFAULT_SETTINGS)) {
  const input = document.getElementById(key);
  if (!input) continue; // learned values have no control of their own
  const property = input.type === 'checkbox' ? 'checked' : 'value';
  input[property] = settings[key];
  input.addEventListener('change', async () => {
    await chrome.storage.local.set({ [key]: input[property] });
    showStatus();
  });
}

document.getElementById('forget').addEventListener('click', async () => {
  await chrome.storage.local.set({ adaptScore: 0 });
  await chrome.storage.local.remove(['policy', 'examples']);
  await chrome.runtime.sendMessage({ type: 'cg:clear-calibration' });
  showStatus();
});

document.getElementById('export').addEventListener('click', async () => {
  const { examples = [] } = await chrome.storage.local.get('examples');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(examples.map((e) => `${JSON.stringify(e)}\n`), { type: 'application/jsonl' }));
  link.download = 'examples.jsonl';
  link.click();
  URL.revokeObjectURL(link.href);
});

// Settings can change elsewhere (the setup page), so keep the controls in step.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'local') {
    for (const [key, { newValue }] of Object.entries(changes)) {
      const input = document.getElementById(key);
      if (input) input[input.type === 'checkbox' ? 'checked' : 'value'] = newValue;
    }
  }
  showStatus();
});
showStatus();
