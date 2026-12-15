/**
 * Geometric gaze features from MediaPipe Face Mesh landmarks (with iris):
 * where each iris sits inside its eye, how open the lids are, and where the
 * head is. Far less sensitive to lighting than raw eye pixels.
 */
const EYES = [
  // corners ordered image-left to image-right, then upper and lower lid
  { a: 33, b: 133, top: 159, bottom: 145 },
  { a: 362, b: 263, top: 386, bottom: 374 },
];
const IRIS = [468, 473];
const NOSE_TIP = 1;

export const FEATURE_COUNT = 16;

/**
 * @param {number[][]} points 478 [x, y] landmarks in video pixels
 * @returns {{values:number[], openness:number}|null} null without iris points
 */
export function eyeGeometry(points, width, height) {
  if (!points || points.length < 478 || !width || !height) return null;
  const at = (i) => ({ x: points[i][0], y: points[i][1] });
  const irises = IRIS.map(at);

  const eyes = EYES.map(({ a, b, top, bottom }) => {
    const [p, q] = [at(a), at(b)];
    const size = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const axis = { x: (q.x - p.x) / size, y: (q.y - p.y) / size };
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    // Position along the eye (u) and below it (v), in eye widths.
    const local = (point) => ({
      u: ((point.x - mid.x) * axis.x + (point.y - mid.y) * axis.y) / size,
      v: (-(point.x - mid.x) * axis.y + (point.y - mid.y) * axis.x) / size,
    });
    const iris = irises.reduce((best, c) =>
      Math.hypot(c.x - mid.x, c.y - mid.y) < Math.hypot(best.x - mid.x, best.y - mid.y) ? c : best,
    );
    const [upper, lower] = [local(at(top)), local(at(bottom))];
    return { ...local(iris), mid, open: lower.v - upper.v, lid: upper.v };
  });

  const [one, two] = eyes;
  const span = Math.hypot(two.mid.x - one.mid.x, two.mid.y - one.mid.y) || 1;
  const centre = { x: (one.mid.x + two.mid.x) / 2, y: (one.mid.y + two.mid.y) / 2 };
  const nose = at(NOSE_TIP);
  return {
    openness: (one.open + two.open) / 2,
    values: [
      one.u, one.v, two.u, two.v,
      (one.u + two.u) / 2, (one.v + two.v) / 2,
      one.open, two.open, one.lid, two.lid,
      centre.x / width, centre.y / height, span / width,
      Math.atan2(two.mid.y - one.mid.y, two.mid.x - one.mid.x),
      (nose.x - centre.x) / span, (nose.y - centre.y) / span,
    ],
  };
}

/** A blink hides the iris, so those frames must not be used. */
export function createBlinkFilter() {
  let typical = null;
  return (openness) => {
    if (openness < 0.08 || (typical !== null && openness < typical * 0.6)) return true;
    typical = typical === null ? openness : typical + 0.05 * (openness - typical);
    return false;
  };
}
