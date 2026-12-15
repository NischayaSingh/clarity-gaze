/**
 * Group positioned PDF text runs into paragraphs. PDFs have no paragraph
 * structure, so it is rebuilt from geometry: runs → lines → blocks. Large
 * horizontal gaps are kept apart so two-column papers are not interleaved.
 *
 * @param {{text:string, x:number, y:number, width:number, height:number}[]} runs
 *        top-left origin, y grows downwards
 */
export function groupParagraphs(runs) {
  const items = runs.filter((r) => r.text.trim()).sort((a, b) => a.y - b.y || a.x - b.x);

  const lines = [];
  for (const run of items) {
    const line = lines.findLast(
      (l) =>
        Math.abs(l.y - run.y) < run.height * 0.5 &&
        run.x - l.right < run.height * 1.5 &&
        l.x - (run.x + run.width) < run.height * 1.5,
    );
    if (line) {
      line.parts.push(run);
      line.x = Math.min(line.x, run.x);
      line.right = Math.max(line.right, run.x + run.width);
      line.height = Math.max(line.height, run.height);
    } else {
      lines.push({ parts: [run], x: run.x, y: run.y, right: run.x + run.width, height: run.height });
    }
  }

  const blocks = [];
  for (const line of lines) {
    const parts = line.parts.sort((a, b) => a.x - b.x);
    let text = '';
    let end = null;
    for (const part of parts) {
      const spaced = end !== null && part.x - end > part.height * 0.15 && !/\s$/.test(text) && !/^\s/.test(part.text);
      text += (spaced ? ' ' : '') + part.text;
      end = part.x + part.width;
    }
    text = text.replace(/\s+/g, ' ').trim();

    const block = blocks.findLast(
      (b) =>
        line.y - b.lastY > 0 &&
        line.y - b.lastY < line.height * 1.9 &&
        Math.abs(line.height - b.lineHeight) < line.height * 0.25 &&
        line.x < b.right &&
        line.right > b.left,
    );
    // A first-line indent after a short line starts a new paragraph.
    const indented = block && line.x - block.left > line.height && block.lastRight < block.right - line.height * 2;
    if (block && !indented) {
      block.text = /[a-z]-$/.test(block.text) ? block.text.slice(0, -1) + text : `${block.text} ${text}`;
      block.left = Math.min(block.left, line.x);
      block.right = Math.max(block.right, line.right);
      block.bottom = line.y + line.height;
      block.lastY = line.y;
      block.lastRight = line.right;
    } else {
      blocks.push({
        text,
        left: line.x,
        top: line.y,
        right: line.right,
        bottom: line.y + line.height,
        lastY: line.y,
        lastRight: line.right,
        lineHeight: line.height,
      });
    }
  }
  return blocks.map(({ lastY, lastRight, ...block }) => block);
}
