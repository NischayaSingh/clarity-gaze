/** Measure the on-device model inside the real extension: npm run benchmark:ai */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { close, evaluate, launch, open, root } from './browser.mjs';
import { fleschKincaidGrade } from '../src/shared/readability.js';

// final-test.json was written for measuring only and never trained on.
const name = process.env.CG_SET ?? 'final-test';
const corpus = JSON.parse(readFileSync(join(root, `benchmarks/${name}.json`), 'utf8'));
const rows = [];
try {
  const id = await launch();
  const popup = await open(`chrome-extension://${id}/popup.html`);
  await evaluate(popup.session, `chrome.storage.local.set({ enabled: true, source: 'mouse', engine: 'ai' })`);
  for (const [index, text] of corpus.entries()) {
    const started = Date.now();
    const result = await evaluate(popup.session, `chrome.runtime.sendMessage({ type: 'cg:simplify', text: ${JSON.stringify(text)} })`);
    if (!result?.bullets) throw new Error(`#${index}: no answer ${JSON.stringify(result)}`);
    rows.push({
      index,
      engine: result.engine,
      seconds: (Date.now() - started) / 1000,
      gradeBefore: fleschKincaidGrade(text),
      gradeAfter: fleschKincaidGrade(result.bullets),
      note: result.note,
      bullets: result.bullets,
      discarded: result.discarded,
    });
    console.log(`#${index} ${result.engine.padEnd(5)} ${rows.at(-1).seconds.toFixed(1)} s  ${result.note}`);
    if (process.env.CG_VERBOSE) console.log(result.discarded ?? result.bullets.map((b) => `- ${b}`).join('\n'), '\n');
  }
  writeFileSync(join(root, `benchmarks/ai-results-${name}.json`), JSON.stringify(rows, null, 2));
  console.log(`${name}: ${rows.filter((r) => r.engine === 'ai').length} of ${rows.length} AI rewrites passed the safety checks.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await close();
  process.exit();
}
