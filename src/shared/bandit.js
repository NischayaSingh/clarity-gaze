/**
 * Reinforcement learning of how to present help to this reader: a contextual
 * multi-armed bandit solved with Thompson sampling. Each way of writing or
 * laying out a card is an "arm"; the reward comes from the reader's eye
 * movements on the card (see reading-reward.js).
 */
export const ARMS = Object.freeze({
  plain: { writer: 'rules', layout: 'plain', label: 'Plain points' },
  roomy: { writer: 'rules', layout: 'roomy', label: 'Extra spacing' },
  marked: { writer: 'rules', layout: 'marked', label: 'Numbers and conditions in bold' },
  ai: { writer: 'ai', layout: 'plain', label: 'Trained AI wording' },
});

const DISCOUNT = 0.97; // older readings slowly count for less
const DEFAULT_MS_PER_WORD = 350;

export const contextOf = (words) => (words > 60 ? 'long' : 'short');

/** Marsaglia-Tsang gamma sampler, for shape >= 1. */
function gamma(shape, random) {
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    const v = (1 + c * normal) ** 3;
    if (v > 0 && Math.log(1 - random()) < 0.5 * normal * normal + d - d * v + d * Math.log(v)) return d * v;
  }
}

function beta(a, b, random) {
  const x = gamma(a, random);
  return x / (x + gamma(b, random));
}

export function emptyPolicy() {
  return { contexts: {}, readings: 0, msPerWord: DEFAULT_MS_PER_WORD };
}

const statsFor = (policy, context, arm) => policy?.contexts?.[context]?.[arm] ?? [0, 0];

export function chooseArm(policy, context, available, random = Math.random) {
  let best = available[0];
  let bestDraw = -1;
  for (const arm of available) {
    const [wins, losses] = statsFor(policy, context, arm);
    const draw = beta(1 + wins, 1 + losses, random);
    if (draw > bestDraw) [best, bestDraw] = [arm, draw];
  }
  return best;
}

/** Returns a new policy that has learned from one reading. `reward` is 0..1. */
export function learn(policy, context, arm, reward, msPerWord) {
  const next = structuredClone(policy?.contexts ? policy : emptyPolicy());
  const [wins, losses] = statsFor(next, context, arm);
  (next.contexts[context] ??= {})[arm] = [wins * DISCOUNT + reward, losses * DISCOUNT + (1 - reward)];
  next.readings += 1;
  if (msPerWord) next.msPerWord += 0.2 * (msPerWord - next.msPerWord);
  return next;
}

/** The arm with the best average so far, for showing to the reader. */
export function favourite(policy) {
  const totals = {};
  for (const arms of Object.values(policy?.contexts ?? {})) {
    for (const [arm, [wins, losses]] of Object.entries(arms)) {
      totals[arm] ??= [0, 0];
      totals[arm][0] += wins;
      totals[arm][1] += losses;
    }
  }
  const ranked = Object.entries(totals)
    .filter(([, [w, l]]) => w + l >= 3)
    .sort(([, a], [, b]) => b[0] / (b[0] + b[1]) - a[0] / (a[0] + a[1]));
  return ranked[0]?.[0] ?? null;
}
