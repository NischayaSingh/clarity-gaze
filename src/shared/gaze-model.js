/**
 * The personal gaze model. It maps eye features to a point on screen and keeps
 * learning from every click, using ridge regression.
 *
 * What makes it improve with use:
 *  - samples are kept per screen area, so one busy corner cannot push the rest out
 *  - the regularisation strength and the feature set are re-chosen by
 *    leave-one-out error as data grows
 *  - every click is first predicted, then learned, which gives an honest
 *    running accuracy figure
 *  - implicit samples that look like "clicked without looking" are skipped
 */
const CELL_W = 240;
const CELL_H = 180;
const PER_CELL = 12;
const MAX_SAMPLES = 360;
const MIN_SAMPLES = 6;
const LAMBDAS = [0.3, 3, 30, 300];
const APPEARANCE_WEIGHT = 0.3;
const WEIGHTS = { calibration: 1, click: 1, rest: 0.25 };

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
};

/** Cholesky factor of a symmetric positive definite n×n matrix, in place. */
function cholesky(a, n) {
  for (let j = 0; j < n; j++) {
    let diagonal = a[j * n + j];
    for (let k = 0; k < j; k++) diagonal -= a[j * n + k] ** 2;
    a[j * n + j] = Math.sqrt(Math.max(diagonal, 1e-9));
    for (let i = j + 1; i < n; i++) {
      let value = a[i * n + j];
      for (let k = 0; k < j; k++) value -= a[i * n + k] * a[j * n + k];
      a[i * n + j] = value / a[j * n + j];
    }
  }
  return a;
}

/** Solve L v = b. */
function forward(l, n, b) {
  const v = Float64Array.from(b);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) v[i] -= l[i * n + k] * v[k];
    v[i] /= l[i * n + i];
  }
  return v;
}

/** Solve Lᵀ x = v. */
function backward(l, n, v) {
  const x = Float64Array.from(v);
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) x[i] -= l[k * n + i] * x[k];
    x[i] /= l[i * n + i];
  }
  return x;
}

const dot = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

const columns = (sample, variant) => (variant === 'combined' ? sample.f.concat(sample.a) : sample.f);

/** Weighted ridge fit on standardised features; optionally its leave-one-out error. */
function fit(samples, variant, lambda, withError) {
  const rows = samples.map((s) => columns(s, variant));
  const d = rows[0].length;
  const geometry = samples[0].f.length;
  const total = samples.reduce((sum, s) => sum + s.w, 0);
  const mean = new Float64Array(d);
  const scale = new Float64Array(d);
  rows.forEach((row, i) => row.forEach((v, j) => (mean[j] += (samples[i].w * v) / total)));
  rows.forEach((row, i) => row.forEach((v, j) => (scale[j] += (samples[i].w * (v - mean[j]) ** 2) / total)));
  for (let j = 0; j < d; j++) {
    const sd = Math.sqrt(scale[j]);
    scale[j] = sd > 1e-4 ? (j < geometry ? 1 : APPEARANCE_WEIGHT) / sd : 0;
  }
  const standardise = (row) => Float64Array.from(row, (v, j) => Math.max(-5, Math.min(5, (v - mean[j]) * scale[j])));
  const z = rows.map(standardise);

  const x0 = samples.reduce((sum, s) => sum + s.w * s.x, 0) / total;
  const y0 = samples.reduce((sum, s) => sum + s.w * s.y, 0) / total;
  const a = new Float64Array(d * d);
  const bx = new Float64Array(d);
  const by = new Float64Array(d);
  z.forEach((row, i) => {
    const w = samples[i].w;
    for (let j = 0; j < d; j++) {
      const wz = w * row[j];
      bx[j] += wz * (samples[i].x - x0);
      by[j] += wz * (samples[i].y - y0);
      for (let k = 0; k <= j; k++) a[j * d + k] += wz * row[k];
    }
  });
  for (let j = 0; j < d; j++) a[j * d + j] += lambda;
  cholesky(a, d);
  const wx = backward(a, d, forward(a, d, bx));
  const wy = backward(a, d, forward(a, d, by));
  const model = { variant, lambda, standardise, x0, y0, wx, wy };

  if (withError) {
    const errors = z.map((row, i) => {
      const t = forward(a, d, row);
      const leverage = Math.min(0.99, samples[i].w * (dot(t, t) + 1 / total));
      const ex = samples[i].x - x0 - dot(row, wx);
      const ey = samples[i].y - y0 - dot(row, wy);
      return Math.hypot(ex, ey) / (1 - leverage);
    });
    model.error = median(errors);
  }
  return model;
}

export class GazeModel {
  constructor(stored = {}) {
    this.samples = Array.isArray(stored.samples) ? stored.samples : [];
    this.errors = Array.isArray(stored.errors) ? stored.errors : [];
    this.rejected = 0;
    this.model = null;
    this.bias = { x: 0, y: 0 };
    this.choice = null;
    this.chosenAt = 0;
    this.added = 0;
    if (this.samples.length >= MIN_SAMPLES) this.train();
  }

  toJSON() {
    return { samples: this.samples, errors: this.errors };
  }

  get size() {
    return this.samples.length;
  }

  /** Typical distance between prediction and click, in screen pixels. */
  accuracy() {
    return { errorPx: median(this.errors), checks: this.errors.length };
  }

  /**
   * @param {{f:number[], a:number[], x:number, y:number, kind:string}} sample
   * @returns {boolean} whether it was learned
   */
  add({ f, a, x, y, kind = 'click', t = Date.now() }) {
    const prediction = this.predict(f, a);
    if (prediction) {
      const error = Math.hypot(prediction.x - x, prediction.y - y);
      const typical = median(this.errors);
      // A far-off implicit sample is probably a click without looking. Several
      // in a row mean something really changed (new seat), so accept then.
      const suspicious = kind !== 'calibration' && this.size >= 20 && typical && error > Math.max(350, 3.5 * typical);
      if (suspicious && this.rejected < 3) {
        this.rejected++;
        return false;
      }
      if (kind !== 'rest') {
        this.errors.push(Math.round(error));
        if (this.errors.length > 20) this.errors.shift();
      }
    }
    this.rejected = 0;

    const round = (values) => values.map((v) => Math.round(v * 1e4) / 1e4);
    this.samples.push({ f: round(f), a: round(a), x, y, w: WEIGHTS[kind] ?? 1, t });
    this.added++;

    const cell = (s) => `${Math.floor(s.x / CELL_W)},${Math.floor(s.y / CELL_H)}`;
    const here = cell(this.samples.at(-1));
    const neighbours = this.samples.filter((s) => cell(s) === here);
    if (neighbours.length > PER_CELL) this.#evict(neighbours);
    if (this.size > MAX_SAMPLES) this.#evict(this.samples);
    return true;
  }

  /** Drop the least valuable: weak samples first, then the oldest. */
  #evict(candidates) {
    const victim = candidates.reduce((worst, s) => (s.w < worst.w || (s.w === worst.w && s.t < worst.t) ? s : worst));
    this.samples.splice(this.samples.indexOf(victim), 1);
  }

  train() {
    if (this.size < MIN_SAMPLES) {
      this.model = null;
      return;
    }
    // Re-choosing is the slow part, so only do it when there is enough news.
    if (!this.choice || this.added - this.chosenAt >= 10) {
      let best = null;
      for (const variant of ['geometry', 'combined']) {
        for (const lambda of LAMBDAS) {
          const candidate = fit(this.samples, variant, lambda, true);
          if (!best || candidate.error < best.error) best = candidate;
        }
      }
      this.choice = { variant: best.variant, lambda: best.lambda };
      this.chosenAt = this.added;
    }
    this.model = fit(this.samples, this.choice.variant, this.choice.lambda, false);

    // Correct recent drift (the head moved) faster than retraining alone does.
    const recent = this.samples.filter((s) => s.w >= 1).slice(-6);
    this.bias = { x: 0, y: 0 };
    if (recent.length < 4) return;
    const residuals = recent.map((s) => {
      const p = this.predict(s.f, s.a);
      return { x: s.x - p.x, y: s.y - p.y };
    });
    this.bias = { x: median(residuals.map((r) => r.x)) / 2, y: median(residuals.map((r) => r.y)) / 2 };
  }

  predict(f, a) {
    const m = this.model;
    if (!m) return null;
    const z = m.standardise(columns({ f, a }, m.variant));
    return { x: m.x0 + dot(z, m.wx) + this.bias.x, y: m.y0 + dot(z, m.wy) + this.bias.y };
  }
}
