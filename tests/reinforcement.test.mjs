import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseArm, emptyPolicy, favourite, learn } from '../src/shared/bandit.js';
import { CardReading } from '../src/shared/reading-reward.js';

let seed = 5;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const box = { left: 100, right: 700, top: 100, bottom: 400 };

function read(path, words = 30) {
  const reading = new CardReading({ words });
  let t = 0;
  let over = false;
  for (const [y, ms] of path) {
    for (const end = t + ms; t < end; t += 50) over ||= reading.sample({ x: 400, y, t }, box);
  }
  return { reading, over };
}

test('the bandit comes to prefer what this reader reads best', () => {
  const quality = { plain: 0.45, roomy: 0.8, marked: 0.5 };
  let policy = emptyPolicy();
  const picks = [];
  for (let i = 0; i < 400; i++) {
    const arm = chooseArm(policy, 'short', Object.keys(quality), random);
    picks.push(arm);
    policy = learn(policy, 'short', arm, Math.min(1, Math.max(0, quality[arm] + (random() - 0.5) * 0.3)), 300);
  }
  const late = picks.slice(-100).filter((a) => a === 'roomy').length;
  assert.ok(late > 70, `chose the best arm ${late}/100 times`);
  assert.equal(favourite(policy), 'roomy');
  assert.equal(policy.readings, 400);
});

test('reading straight through earns more than going back over it', () => {
  const smooth = read([[140, 1500], [200, 1500], [260, 1500], [900, 3000]]);
  assert.ok(smooth.over);
  const back = read([[140, 1500], [260, 1500], [140, 1000], [260, 1500], [140, 1000], [260, 1000], [900, 3000]]);
  const a = smooth.reading.result();
  const b = back.reading.result();
  assert.ok(a.reward > 0.8, `${a.reward}`);
  assert.ok(b.reward < a.reward - 0.2, `${b.reward} vs ${a.reward}`);
});

test('a card that was not read teaches nothing; a dismissed one scores zero', () => {
  const { reading } = read([[200, 500]]);
  assert.equal(reading.result(), null);
  assert.equal(reading.result({ dismissed: true }).reward, 0);
});
