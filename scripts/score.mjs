/** Apply the extension's own safety checks to model outputs: node scripts/score.mjs trained */
import { readFileSync } from 'node:fs';
import { parseBullets, rejectionReason } from '../src/shared/validate.js';
import { fleschKincaidGrade } from '../src/shared/readability.js';

const name = process.argv[2] ?? 'trained';
const results = JSON.parse(readFileSync(new URL(`../training/out/${name}-outputs.json`, import.meta.url)));
for (const [set, rows] of Object.entries(results)) {
  const reasons = {};
  let passed = 0;
  let grade = 0;
  for (const row of rows) {
    const bullets = parseBullets(row.reply);
    // A one-sentence paragraph may rightly become a single point.
    const reason = rejectionReason(row.source, bullets);
    if (reason) reasons[reason] = (reasons[reason] ?? 0) + 1;
    else {
      passed++;
      grade += fleschKincaidGrade(bullets);
    }
    if (process.argv.includes(`--show=${set}`)) console.log(`\n> ${row.source}\n${row.reply}\n  [${reason ?? 'passes'}]`);
  }
  console.log(`${name.padEnd(8)} ${set.padEnd(10)} ${passed}/${rows.length} pass the safety checks`,
    passed ? `(mean grade ${(grade / passed).toFixed(1)})` : '', JSON.stringify(reasons));
}
