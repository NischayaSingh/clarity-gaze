/** Write demo/sample-notice.pdf, a small text PDF for trying the reader. */
import { writeFileSync } from 'node:fs';

const paragraphs = [
  'Applicants shall furnish the requisite documents prior to 31 March 2027, failing which the application shall be deemed to have been rejected, and the processing fee of Rs. 1,500 shall not be refunded under any circumstances whatsoever.',
  'In the event that a student is found to have submitted false information at any point of time, the scholarship shall be terminated forthwith, and the student shall be liable to refund the entire amount with interest within 30 days.',
];

const wrap = (text, width = 70) => text.match(new RegExp(`.{1,${width}}(?:\\s|$)`, 'g')).map((s) => s.trim());
const escape = (s) => s.replace(/[\\()]/g, '\\$&');

let y = 760;
let content = `BT /F1 16 Tf 72 ${y} Td (Sample notice - not a real document) Tj ET\n`;
y -= 40;
for (const paragraph of paragraphs) {
  for (const line of wrap(paragraph)) {
    content += `BT /F1 12 Tf 72 ${y} Td (${escape(line)}) Tj ET\n`;
    y -= 16;
  }
  y -= 28;
}

const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  `<< /Length ${content.length} >>\nstream\n${content}endstream`,
];
let pdf = '%PDF-1.4\n';
const offsets = objects.map((body, i) => {
  const offset = pdf.length;
  pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  return offset;
});
const xref = pdf.length;
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(new URL('../demo/sample-notice.pdf', import.meta.url), pdf, 'latin1');
console.log('Wrote demo/sample-notice.pdf');
