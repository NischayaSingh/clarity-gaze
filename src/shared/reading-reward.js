/**
 * Turns the eye movements on one simplified card into a reward between 0 and 1:
 * reading it straight through at a comfortable pace scores high; going back
 * over it, reading it slowly or throwing it away scores low.
 */
const MARGIN_PX = 40;
const AWAY_MS = 2500; // gone this long: the reader has moved on
const RETURN_MS = 600; // away at least this long before a return counts
const SWEEP_MS = 300;
const MAX_MS = 60_000;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export class CardReading {
  constructor({ words, lineHeight = 30, noisePx = 0 }) {
    this.words = Math.max(words, 1);
    this.sweepPx = Math.max(2 * lineHeight, 60 + noisePx * 0.5);
    this.dwell = 0;
    this.regressions = 0;
    this.highWater = -Infinity;
    this.sweepSince = null;
    this.lastT = null;
    this.firstT = null;
    this.awaySince = null;
  }

  /** @returns {boolean} true once the reading is over */
  sample({ x, y, t }, box) {
    this.firstT ??= t;
    const gap = this.lastT === null ? 0 : Math.min(t - this.lastT, 200);
    this.lastT = t;
    const inside =
      x >= box.left - MARGIN_PX && x <= box.right + MARGIN_PX && y >= box.top - MARGIN_PX && y <= box.bottom + MARGIN_PX;

    if (!inside) {
      this.awaySince ??= t;
      this.sweepSince = null;
      const read = this.dwell >= this.minimumMs();
      return (read && t - this.awaySince >= AWAY_MS) || t - this.firstT >= MAX_MS;
    }
    if (this.awaySince !== null && t - this.awaySince >= RETURN_MS && this.dwell >= 1000) this.regressions++;
    this.awaySince = null;
    this.dwell += gap;

    const line = y - box.top; // relative, so scrolling is not mistaken for going back
    if (line >= this.highWater) {
      this.highWater = line;
      this.sweepSince = null;
    } else if (this.highWater - line >= this.sweepPx) {
      this.sweepSince ??= t;
      if (t - this.sweepSince >= SWEEP_MS) {
        this.regressions++;
        this.highWater = line;
        this.sweepSince = null;
      }
    } else {
      this.sweepSince = null;
    }
    return t - this.firstT >= MAX_MS;
  }

  minimumMs() {
    return Math.max(1500, this.words * 90);
  }

  /**
   * @param {{dismissed?: boolean, baselineMsPerWord?: number}} [outcome]
   * @returns {{reward:number, msPerWord:number|null}|null} null: not read, so nothing to learn
   */
  result({ dismissed = false, baselineMsPerWord = 350 } = {}) {
    if (dismissed) return { reward: 0, msPerWord: null };
    if (this.dwell < this.minimumMs()) return null;
    const msPerWord = this.dwell / this.words;
    const smooth = clamp(1 - 0.3 * this.regressions, 0, 1);
    const pace = clamp(baselineMsPerWord / msPerWord, 0, 1.5) / 1.5;
    return { reward: 0.6 * smooth + 0.4 * pace, msPerWord };
  }
}
