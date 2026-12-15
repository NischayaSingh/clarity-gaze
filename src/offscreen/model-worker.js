/**
 * Runs the language model away from the gaze loop. Model and runtime files are
 * read from the extension package only: remote loading is switched off.
 */
import { env, pipeline } from '@huggingface/transformers';
import { rulesResult, simplifyWithModel } from '../shared/generate.js';
import { MODEL_ID } from '../shared/prompt.js';

let loading = null;

function load(base) {
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = new URL('models/', base).href;
  env.useBrowserCache = false;
  env.useWasmCache = false;
  env.backends.onnx.wasm.wasmPaths = {
    mjs: new URL('ort/ort-wasm-simd-threaded.asyncify.mjs', base).href,
    wasm: new URL('ort/ort-wasm-simd-threaded.asyncify.wasm', base).href,
  };
  env.backends.onnx.wasm.numThreads = 1;

  loading ??= (async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter?.features.has('shader-f16')) throw new Error('WebGPU with 16-bit support is not available');
    return pipeline('text-generation', MODEL_ID, { device: 'webgpu', dtype: 'q4f16' });
  })();
  return loading;
}

let queue = Promise.resolve();

self.onmessage = ({ data: { id, text, base, warm } }) => {
  if (warm) {
    load(base).catch(() => {});
    return;
  }
  queue = queue.then(async () => {
    let result;
    try {
      result = await simplifyWithModel(await load(base), text);
    } catch (error) {
      console.warn('AI simplification failed', error);
      result = rulesResult(text, 'The AI model could not run on this device.');
    }
    self.postMessage({ id, result });
  });
};
