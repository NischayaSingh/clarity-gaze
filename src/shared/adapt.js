/**
 * How the reading detector adapts: to the tracker's noise (so a good signal
 * reacts fast and a poor one is smoothed more), and to the reader's feedback.
 */
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/** @param {number} noisePx how much the gaze point jitters; 0 for a mouse */
export function detectorTuning(noisePx = 60) {
  const n = clamp(noisePx, 0, 150);
  return {
    smoothingMs: clamp(n * 10, 120, 1000),
    enterMs: clamp(150 + n * 2, 150, 300),
    sweepMs: clamp(200 + n * 4, 200, 500),
    minSweepPx: clamp(60 + n * 0.5, 60, 120),
    marginPx: clamp(20 + n * 0.3, 20, 50),
  };
}

/**
 * 'unwanted': a card was closed or undone right away.
 * 'wanted': the reader asked for help that had not been offered.
 */
export function learnFromFeedback(score, event) {
  const step = event === 'unwanted' ? -1 : event === 'wanted' ? 1 : 0;
  return clamp(score + step, -4, 4);
}

export function rereadsNeeded(base, score) {
  const offset = score <= -4 ? 2 : score <= -2 ? 1 : score >= 2 ? -1 : 0;
  return clamp(base + offset, 2, 6);
}
