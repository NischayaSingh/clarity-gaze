import test from 'node:test';
import assert from 'node:assert/strict';
import { RegressionDetector } from '../src/shared/regression-detector.js';

const A = { id: 'a', left: 100, right: 700, top: 100, bottom: 300, lineHeight: 24, words: 60 };
const B = { id: 'b', left: 100, right: 700, top: 500, bottom: 700, lineHeight: 24, words: 60 };

/** Hold the gaze at one point for `ms`, sampling at 20 Hz. */
function look(detector, clock, x, y, ms) {
  const fired = [];
  for (const end = clock.t + ms; clock.t < end; clock.t += 50) {
    const id = detector.addSample({ x, y, t: clock.t }, [A, B]);
    if (id !== null) fired.push(id);
  }
  return fired;
}
const onA = (d, c, ms = 1500) => look(d, c, 400, 180, ms);
const onB = (d, c, ms = 1500) => look(d, c, 400, 600, ms);

test('reading a paragraph once never triggers', () => {
  const d = new RegressionDetector();
  const c = { t: 0 };
  const fired = [];
  for (let y = 110; y < 300; y += 24) fired.push(...look(d, c, 400, y, 600));
  assert.deepEqual(fired, []);
});

test('the third return to a paragraph triggers, once', () => {
  const d = new RegressionDetector();
  const c = { t: 0 };
  onA(d, c);
  for (let i = 0; i < 2; i++) {
    onB(d, c);
    assert.deepEqual(onA(d, c), []);
  }
  onB(d, c);
  assert.deepEqual(onA(d, c), ['a']);
  onB(d, c);
  assert.deepEqual(onA(d, c), []);
});

test('backward sweeps inside one paragraph count as rereading', () => {
  const d = new RegressionDetector();
  const c = { t: 0 };
  const fired = [];
  for (let pass = 0; pass < 4; pass++) {
    for (const y of [120, 180, 240, 290]) fired.push(...look(d, c, 400, y, 700));
  }
  assert.deepEqual(fired, ['a']);
});

test('jitter across a paragraph edge is not rereading', () => {
  const d = new RegressionDetector();
  const c = { t: 0 };
  onA(d, c);
  const fired = [];
  for (let i = 0; i < 200; i++) fired.push(...look(d, c, 400, i % 2 ? 290 : 350, 50));
  assert.deepEqual(fired, []);
  assert.equal(d.state('a').passes, 0);
});

test('short paragraphs are left alone, and re-arming works', () => {
  const short = { ...A, words: 10 };
  const d = new RegressionDetector({ threshold: 1 });
  let t = 0;
  const run = (y) => {
    const fired = [];
    for (let i = 0; i < 60; i++, t += 50) fired.push(d.addSample({ x: 400, y, t }, [short, B]));
    return fired.filter(Boolean);
  };
  run(180);
  run(600);
  assert.deepEqual(run(180), []);
  d.rearm('a');
  assert.equal(d.state('a').passes, 0);
});

test('old passes are forgotten', () => {
  const d = new RegressionDetector({ forgetMs: 5000 });
  const c = { t: 0 };
  onA(d, c);
  onB(d, c);
  onA(d, c);
  assert.equal(d.state('a').passes, 1);
  onB(d, c, 7000);
  onA(d, c, 1500); // long enough to get through the smoothing window
  assert.equal(d.state('a').passes, 0);
});
