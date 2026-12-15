import test from 'node:test';
import assert from 'node:assert/strict';
import { countWords, simplifyWithRules, splitSentences } from '../src/shared/simplify-rules.js';
import { fleschKincaidGrade } from '../src/shared/readability.js';
import { parseBullets, rejectionReason } from '../src/shared/validate.js';
import { simplifyWithModel } from '../src/shared/generate.js';

const DENSE =
  'Applicants shall furnish the requisite documents prior to 31 March 2027, failing which the application shall be deemed to have been rejected, and the fee of Rs. 1,500 shall not be refunded under any circumstances.';

test('abbreviations and amounts do not end sentences', () => {
  assert.equal(splitSentences('Pay Rs. 500 to Dr. Rao. Keep the receipt.').length, 2);
});

test('rules split, use plain words and keep every number', () => {
  const bullets = simplifyWithRules(DENSE);
  const joined = bullets.join(' ');
  assert.ok(bullets.length >= 3, joined);
  for (const value of ['31 March 2027', 'Rs. 1,500']) assert.ok(joined.includes(value), joined);
  assert.match(joined, /before/);
  assert.match(joined, /not/);
  assert.doesNotMatch(joined, /furnish|requisite|shall/i);
  assert.ok(fleschKincaidGrade(bullets) < fleschKincaidGrade(DENSE));
});

test('a liability disclaimer keeps its meaning', () => {
  assert.match(simplifyWithRules('The bank shall not be liable for any loss.')[0], /bank is not responsible/i);
});

test('a proviso that is an exception is not turned into a condition', () => {
  const out = simplifyWithRules(
    'A penalty of Rs. 150 shall be levied on the account holder each month, provided that no penalty shall be levied on basic savings accounts.',
  ).join(' ');
  assert.match(out, /However, no penalty will be charged/);
});

test('"shall" keeps duties and does not invent them', () => {
  assert.match(simplifyWithRules('Applicants shall submit the form.')[0], /must submit/);
  assert.match(simplifyWithRules('The customer shall have zero liability.')[0], /will have zero/);
});

test('word count handles numbers', () => assert.equal(countWords('Pay Rs 1,500 by 31/03/2027.'), 5));

test('model output is rejected when facts change', () => {
  const source = 'You must not pay after 31 March. The fee is Rs 1500 for each form you send.';
  const good = ['Do not pay after 31 March.', 'Each form you send has a fee of Rs 1500.'];
  assert.equal(rejectionReason(source, good), null);
  assert.match(rejectionReason(source, ['Do not pay after 30 March.', good[1]]), /number/);
  assert.match(rejectionReason(source, ['Pay after 31 March.', good[1]]), /not/);
  assert.match(rejectionReason(source, ['Do not pay late.', 'Send the form.']), /./);
  assert.match(rejectionReason(source, []), /number of points/);
});

test('a reversed deadline direction is rejected', () => {
  const source = 'No candidate may enter the hall after the gates have been closed, and no request is allowed.';
  const bullets = ['No candidate can enter the hall until the gates are closed.', 'No request is allowed.'];
  assert.match(rejectionReason(source, bullets), /until/);
});

test('bullets are parsed from model text', () => {
  assert.deepEqual(parseBullets('Here you go:\n- One\n* **Two**\n3. Three\n'), ['One', 'Two', 'Three']);
});

test('a bad model reply falls back to the rules', async () => {
  const fake = async () => [{ generated_text: [{ role: 'assistant', content: '- Send money now.\n- All is fine.' }] }];
  const result = await simplifyWithModel(fake, DENSE);
  assert.equal(result.engine, 'rules');
  assert.match(result.note, /discarded/);
});
