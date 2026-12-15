import { rulesResult } from '../shared/generate.js';

const TIMEOUT_MS = 45_000; // the first request also loads the model

export function createModelClient(workerUrl, base) {
  let worker = null;
  let nextId = 0;
  const pending = new Map();

  function start() {
    worker = new Worker(workerUrl, { type: 'module' });
    worker.onmessage = ({ data }) => pending.get(data.id)?.(data.result);
    worker.onerror = () => {
      for (const resolve of pending.values()) resolve(null);
      worker.terminate();
      worker = null;
    };
  }

  function simplify(text) {
    if (!worker) start();
    const id = ++nextId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => done(null), TIMEOUT_MS);
      const done = (result) => {
        clearTimeout(timer);
        pending.delete(id);
        resolve(result ?? rulesResult(text, 'The AI model did not answer.'));
      };
      pending.set(id, done);
      worker.postMessage({ id, text, base });
    });
  }

  /** Load the model ahead of time, so the first rewrite is not slow. */
  simplify.warm = () => {
    if (!worker) start();
    worker.postMessage({ warm: true, base });
  };
  return simplify;
}
