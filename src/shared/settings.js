export const DEFAULT_SETTINGS = Object.freeze({
  enabled: false, // the camera never starts until the user turns assistance on
  source: 'webcam', // 'webcam' | 'mouse' (demo mode, no camera)
  // 'rules' is the default on purpose: the small model can change meaning in
  // ways no automatic check catches (see docs/EVALUATION.md).
  // 'learn' lets the reader's eye movements choose; 'ai' always tries the
  // trained model first (rules as fallback). The AI can change meaning.
  engine: 'learn', // 'learn' | 'rules' | 'ai'
  sensitivity: 'medium', // 'low' | 'medium' | 'high'
  showGazeDot: false,
  adaptScore: 0, // learned from feedback: below 0 offers help less, above 0 more
  learnWithAi: false, // may 'learn' try the AI wording too?
  keepExamples: false, // opt-in: store rewrites read, to train the model later
});

/** How many rereading passes it takes to trigger, per sensitivity level. */
export const PASS_THRESHOLDS = Object.freeze({ low: 4, medium: 3, high: 2 });

export function normalizeSettings(stored = {}) {
  const out = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (typeof stored[key] === typeof DEFAULT_SETTINGS[key]) out[key] = stored[key];
  }
  if (!(out.sensitivity in PASS_THRESHOLDS)) out.sensitivity = 'medium';
  return out;
}

export async function loadSettings() {
  return normalizeSettings(await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS)));
}
