import prompt from './prompt.json' with { type: 'json' };

/** The model fine-tuned by training/train.py. Training uses the same prompt. */
export const MODEL_ID = prompt.model;

export function buildMessages(text) {
  return [
    { role: 'system', content: prompt.system },
    { role: 'user', content: text },
  ];
}
