import test from 'node:test';
import assert from 'node:assert/strict';
import { GazeModel } from '../src/shared/gaze-model.js';
import { OneEuroFilter } from '../src/shared/one-euro.js';
import { eyeGeometry } from '../src/shared/eye-features.js';
import { detectorTuning, learnFromFeedback, rereadsNeeded } from '../src/shared/adapt.js';

let seed = 3;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const noise = (sd) => sd * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());

/** A toy eye: features depend on where on a 1400x800 screen it looks. */
function lookAt(x, y) {
  const f = [(x - 700) / 9000 + noise(0.004), (y - 400) / 12000 + noise(0.004), ...Array.from({ length: 14 }, () => noise(0.002))];
  return { f, a: Array.from({ length: 120 }, () => 0.5 + noise(0.05)), x, y };
}
const click = () => lookAt(100 + random() * 1200, 100 + random() * 600);
const testError = (model) => {
  const errors = Array.from({ length: 100 }, () => {
    const s = click();
    const p = model.predict(s.f, s.a);
    return Math.hypot(p.x - s.x, p.y - s.y);
  }).sort((a, b) => a - b);
  return errors[50];
};

test('the gaze model gets more accurate as it learns', () => {
  const model = new GazeModel();
  for (let i = 0; i < 10; i++) model.add(click());
  model.train();
  const early = testError(model);
  for (let i = 0; i < 150; i++) {
    model.add(click());
    if (i % 10 === 9) model.train();
  }
  model.train();
  const late = testError(model);
  assert.ok(late < early && late < 90, `${early.toFixed(0)} -> ${late.toFixed(0)} px`);
  assert.ok(model.accuracy().errorPx > 0);
});

test('it ignores a lone wild click but follows a real change', () => {
  const model = new GazeModel();
  for (let i = 0; i < 60; i++) {
    model.add(click());
    model.train(); // as in the extension, so each click is first predicted
  }
  const wild = { ...lookAt(100, 100), x: 1300, y: 700 };
  assert.equal(model.add(wild), false);
  assert.equal(model.add(wild), false);
  assert.equal(model.add(wild), false);
  assert.equal(model.add(wild), true);
});

test('what was learned survives a restart', () => {
  const model = new GazeModel();
  for (let i = 0; i < 40; i++) model.add(click());
  model.train();
  const again = new GazeModel(JSON.parse(JSON.stringify(model)));
  const s = click();
  assert.ok(Math.abs(again.predict(s.f, s.a).x - model.predict(s.f, s.a).x) < 40);
});

test('one busy corner cannot push out the rest of the screen', () => {
  const model = new GazeModel();
  model.add(lookAt(1200, 700));
  for (let i = 0; i < 500; i++) model.add(lookAt(50, 50));
  assert.ok(model.size <= 13);
  assert.ok(model.samples.some((s) => s.x === 1200));
});

test('the filter is steady at rest and quick after a jump', () => {
  const filter = new OneEuroFilter();
  let t = 0;
  const still = [];
  for (let i = 0; i < 90; i++) still.push(filter.filter(500 + noise(40), 300 + noise(40), (t += 33)).x);
  const spread = Math.sqrt(still.slice(30).reduce((s, v) => s + (v - 500) ** 2, 0) / 60);
  assert.ok(spread < 25, `spread ${spread}`);
  let ms = 0;
  for (; ms < 2000; ms += 33) if (filter.filter(1100, 300, (t += 33)).x > 1040) break;
  assert.ok(ms <= 200, `took ${ms} ms`);
});

test('iris position shows up in the features', () => {
  const face = (shift) => {
    const points = Array.from({ length: 478 }, () => [320, 240]);
    const set = (i, x, y) => (points[i] = [x, y]);
    set(33, 250, 220); set(133, 290, 220); set(159, 270, 212); set(145, 270, 228);
    set(362, 350, 220); set(263, 390, 220); set(386, 370, 212); set(374, 370, 228);
    set(468, 270 + shift, 220); set(473, 370 + shift, 220); set(1, 320, 270);
    return eyeGeometry(points, 640, 480);
  };
  assert.ok(face(6).values[4] > 0.1 && face(-6).values[4] < -0.1);
  assert.equal(eyeGeometry([[0, 0]], 640, 480), null);
});

test('noise sets the smoothing, feedback sets the eagerness', () => {
  assert.ok(detectorTuning(0).smoothingMs < detectorTuning(100).smoothingMs);
  let score = 0;
  score = learnFromFeedback(learnFromFeedback(score, 'unwanted'), 'unwanted');
  assert.equal(rereadsNeeded(3, score), 4);
  for (let i = 0; i < 10; i++) score = learnFromFeedback(score, 'wanted');
  assert.equal(rereadsNeeded(3, score), 2);
});
