/** Bundle the sources into dist/, the folder to load as an unpacked extension. */
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { patchEmscripten } from './csp-patch.mjs';
import { writeIcons } from './icons.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const from = (...parts) => join(root, ...parts);
const copy = (source, target) => {
  mkdirSync(dirname(join(dist, target)), { recursive: true });
  cpSync(from(source), join(dist, target), { recursive: true });
};

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const common = { bundle: true, target: 'chrome116', legalComments: 'linked', logLevel: 'warning', absWorkingDir: root };

// Content scripts cannot be ES modules.
await build({ ...common, format: 'iife', entryPoints: { content: 'src/content/content.js' }, outdir: dist });
await build({
  ...common,
  format: 'esm',
  platform: 'browser',
  minify: true,
  entryPoints: {
    background: 'src/background/service-worker.js',
    offscreen: 'src/offscreen/offscreen.js',
    'model-worker': 'src/offscreen/model-worker.js',
    popup: 'src/popup/popup.js',
    onboarding: 'src/onboarding/onboarding.js',
    viewer: 'src/pdf/viewer.js',
  },
  outdir: dist,
});

copy('manifest.json', 'manifest.json');
for (const page of ['offscreen/offscreen.html', 'popup/popup.html', 'onboarding/onboarding.html', 'pdf/viewer.html']) {
  copy(`src/${page}`, page.split('/')[1]);
}
copy('src/styles/ui.css', 'ui.css');
copy('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs');
copy('node_modules/webgazer/dist/webgazer.js', 'webgazer.js');
// WebGazer asks Face Mesh for no iris points; the bundled model can give them.
{
  const path = join(dist, 'webgazer.js');
  const source = readFileSync(path, 'utf8');
  const before = 'const e={runtime:"mediapipe",solutionPath:';
  if (!source.includes(before)) throw new Error('webgazer.js changed: cannot switch iris tracking on');
  writeFileSync(path, source.replace(before, 'const e={runtime:"mediapipe",refineLandmarks:!0,solutionPath:'));
}
copy('node_modules/webgazer/dist/mediapipe/face_mesh', 'mediapipe/face_mesh');
for (const file of ['face_mesh_solution_simd_wasm_bin.js', 'face_mesh_solution_wasm_bin.js']) {
  const path = join(dist, 'mediapipe/face_mesh', file);
  writeFileSync(path, patchEmscripten(readFileSync(path, 'utf8')));
}
for (const file of ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) {
  copy(`node_modules/onnxruntime-web/dist/${file}`, `ort/${file}`);
}
writeIcons(join(dist, 'icons'));

// Only the model the extension uses goes into the package.
const { model } = JSON.parse(readFileSync(from('src/shared/prompt.json'), 'utf8'));
if (existsSync(from('models', model))) copy(`models/${model}`, `models/${model}`);
else console.warn(`No models/${model}: run "npm run train" for the AI rewriter. Simple rules still work.`);
console.log('Built dist/');
