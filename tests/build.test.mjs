import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { patchEmscripten } from '../scripts/csp-patch.mjs';
import { groupParagraphs } from '../src/shared/pdf-layout.js';
import { normalizeSettings } from '../src/shared/settings.js';

test('the face mesh loader has no dynamic code after patching', () => {
  for (const name of ['face_mesh_solution_wasm_bin.js', 'face_mesh_solution_simd_wasm_bin.js']) {
    const file = new URL(`../node_modules/webgazer/dist/mediapipe/face_mesh/${name}`, import.meta.url);
    const patched = patchEmscripten(readFileSync(file, 'utf8'));
    assert.doesNotMatch(patched, /new Function|new_\(Function/);
    new vm.Script(patched);
  }
});

test('the extension may only connect to itself', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url)));
  const csp = manifest.content_security_policy.extension_pages;
  assert.match(csp, /connect-src 'self' data: blob:(;|$)/);
  assert.doesNotMatch(csp, /https?:|'unsafe-eval'/);
  assert.equal(manifest.host_permissions, undefined);
});

test('camera stays off by default and bad settings are ignored', () => {
  assert.equal(normalizeSettings({}).enabled, false);
  assert.equal(normalizeSettings({ sensitivity: 'extreme', enabled: 'yes' }).sensitivity, 'medium');
});

test('two PDF columns are not mixed', () => {
  const run = (text, x, y) => ({ text, x, y, width: 200, height: 10 });
  const blocks = groupParagraphs([
    run('Left column first', 50, 100),
    run('Right column first', 320, 100),
    run('left second exam-', 50, 113),
    run('right second', 320, 113),
    run('ple ends.', 50, 126),
    run('A new paragraph', 50, 180),
  ]);
  assert.deepEqual(
    blocks.map((b) => b.text),
    ['Left column first left second example ends.', 'Right column first right second', 'A new paragraph'],
  );
});
