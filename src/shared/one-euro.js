/**
 * One Euro filter (Casiez et al., CHI 2012) for a 2-D point: heavy smoothing
 * while the eyes rest, very little while they jump, so it does not feel laggy.
 */
export class OneEuroFilter {
  constructor({ minCutoff = 0.8, beta = 0.002, derivativeCutoff = 1 } = {}) {
    Object.assign(this, { minCutoff, beta, derivativeCutoff });
    this.reset();
  }

  reset() {
    this.last = null;
  }

  filter(x, y, t) {
    const last = this.last;
    // After a gap (blink, face lost) start again instead of gliding across.
    if (!last || t - last.t > 500 || t <= last.t) {
      this.last = { x, y, dx: 0, dy: 0, t };
      return { x, y };
    }
    const dt = (t - last.t) / 1000;
    const alpha = (cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    const ad = alpha(this.derivativeCutoff);
    const dx = last.dx + ad * ((x - last.x) / dt - last.dx);
    const dy = last.dy + ad * ((y - last.y) / dt - last.dy);
    const a = alpha(this.minCutoff + this.beta * Math.hypot(dx, dy));
    this.last = { x: last.x + a * (x - last.x), y: last.y + a * (y - last.y), dx, dy, t };
    return { x: this.last.x, y: this.last.y };
  }
}
