/**
 * Paragraph-level reading-regression detector.
 *
 * Input: a stream of gaze points and the boxes of the paragraphs on screen,
 * both in the same (document) coordinate space.
 * Output: the id of a paragraph once the reader has gone back over it often
 * enough. Two things count as one "rereading pass":
 *   1. re-entry: gaze returns to a paragraph that was already being read
 *   2. backward sweep: gaze jumps back up several lines inside a paragraph
 *
 * Webcam gaze is noisy, so points are median-smoothed and a paragraph only
 * changes after the gaze has stayed on the new one for a moment.
 */
export const DETECTOR_DEFAULTS = Object.freeze({
  threshold: 3, // passes needed to trigger
  minWords: 25, // shorter blocks are not "dense"
  smoothingMs: 1000, // webcam gaze is very noisy
  enterMs: 250, // stable time before gaze counts as "in" a paragraph
  exitMs: 400, // stable time before gaze counts as "outside every paragraph"
  minReadMs: 900, // dwell before a paragraph counts as having been read
  minTotalMs: 2500, // dwell before it may trigger
  sweepLines: 2, // upward jump, in lines, that counts as going back
  minSweepPx: 90, // ...but never less than this (gaze jitter)
  sweepMs: 500,
  marginPx: 40,
  forgetMs: 90_000, // passes are forgotten after this long away
  maxGapMs: 200, // one sample never adds more dwell than this
});

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export function hitTest(x, y, boxes, margin) {
  let best = null;
  let bestDistance = Infinity;
  for (const box of boxes) {
    // Distance from the point to the rectangle (0 when inside).
    const dx = Math.max(box.left - x, 0, x - box.right);
    const dy = Math.max(box.top - y, 0, y - box.bottom);
    const distance = Math.hypot(dx, dy);
    if (distance <= margin && distance < bestDistance) {
      best = box;
      bestDistance = distance;
    }
  }
  return best;
}

export class RegressionDetector {
  constructor(options = {}) {
    this.options = { ...DETECTOR_DEFAULTS, ...options };
    this.states = new Map();
    this.reset();
  }

  /** Forget the gaze position (tab hidden, tracking paused). Counts are kept. */
  reset() {
    this.window = [];
    this.current = null;
    this.candidate = undefined;
    this.candidateSince = 0;
    this.lastT = null;
  }

  clear() {
    this.states.clear();
    this.reset();
  }

  state(id) {
    let state = this.states.get(id);
    if (!state) {
      state = { passes: 0, dwell: 0, lastSeen: null, highWater: 0, sweepSince: null, done: false };
      this.states.set(id, state);
    }
    return state;
  }

  /** Allow a paragraph to trigger again (the reader restored the original). */
  rearm(id) {
    Object.assign(this.state(id), { passes: 0, dwell: 0, done: false, sweepSince: null });
  }

  addSample({ x, y, t }, boxes) {
    const o = this.options;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    // A long pause (blink, face lost) must not be smoothed across.
    if (this.lastT !== null && t - this.lastT > 1000) this.window = [];
    const gap = this.lastT === null ? 0 : Math.min(Math.max(t - this.lastT, 0), o.maxGapMs);
    this.lastT = t;

    this.window.push({ x, y, t });
    while (this.window.length > 1 && t - this.window[0].t > o.smoothingMs) this.window.shift();
    const sx = median(this.window.map((p) => p.x));
    const sy = median(this.window.map((p) => p.y));

    const box = hitTest(sx, sy, boxes, o.marginPx);
    this.#updateCurrent(box?.id ?? null, sy, t);

    // Only accumulate while the gaze really is on the current paragraph.
    if (this.current === null || box?.id !== this.current) return null;
    const state = this.state(this.current);
    state.dwell += gap;
    state.lastSeen = t;
    this.#detectSweep(state, sy, t, box);

    if (
      !state.done &&
      state.passes >= o.threshold &&
      state.dwell >= o.minTotalMs &&
      (box.words ?? Infinity) >= o.minWords
    ) {
      state.done = true;
      return this.current;
    }
    return null;
  }

  #updateCurrent(hit, y, t) {
    const o = this.options;
    if (hit === this.current) {
      this.candidate = undefined;
      return;
    }
    if (hit !== this.candidate) {
      this.candidate = hit;
      this.candidateSince = t;
    }
    if (t - this.candidateSince < (hit === null ? o.exitMs : o.enterMs)) return;

    this.current = hit;
    this.candidate = undefined;
    if (hit === null) return;

    const state = this.state(hit);
    if (state.lastSeen !== null && t - state.lastSeen > o.forgetMs) {
      state.passes = 0;
      state.dwell = 0;
    }
    if (state.dwell >= o.minReadMs) state.passes += 1; // re-entry
    state.highWater = y;
    state.sweepSince = null;
  }

  #detectSweep(state, y, t, box) {
    const o = this.options;
    if (y >= state.highWater) {
      state.highWater = y;
      state.sweepSince = null;
      return;
    }
    const needed = Math.max(o.sweepLines * (box.lineHeight || 24), o.minSweepPx);
    if (state.highWater - y < needed) {
      state.sweepSince = null;
      return;
    }
    state.sweepSince ??= t;
    if (t - state.sweepSince >= o.sweepMs) {
      if (state.dwell >= o.minReadMs) state.passes += 1;
      state.highWater = y; // re-arm: must read down again before the next one
      state.sweepSince = null;
    }
  }
}
