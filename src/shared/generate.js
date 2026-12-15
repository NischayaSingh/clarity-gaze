/** Model output → checked bullets, with the rule-based rewrite as the safety net. */
import { buildMessages } from './prompt.js';
import { countWords, simplifyWithRules } from './simplify-rules.js';
import { parseBullets, rejectionReason } from './validate.js';

const MAX_AI_WORDS = 220; // longer passages are too much for a 360M model

export function rulesResult(text, note) {
  return { bullets: simplifyWithRules(text), engine: 'rules', note };
}

/** @param {Function|null} generator a Transformers.js text-generation pipeline */
export async function simplifyWithModel(generator, text) {
  if (!generator) return rulesResult(text, 'The AI model is not available on this device.');
  if (countWords(text) > MAX_AI_WORDS) return rulesResult(text, 'This passage is too long for the AI model.');

  const output = await generator(buildMessages(text), {
    max_new_tokens: Math.min(384, Math.round(countWords(text) * 2) + 40),
    do_sample: false,
    repetition_penalty: 1.05,
  });
  const reply = output[0].generated_text.at(-1).content;
  const bullets = parseBullets(reply);
  const reason = rejectionReason(text, bullets);
  return reason
    ? { ...rulesResult(text, `AI rewrite discarded (${reason}).`), discarded: reply }
    : { bullets, engine: 'ai', note: 'Written by AI on your device. Check the original before you act.' };
}
