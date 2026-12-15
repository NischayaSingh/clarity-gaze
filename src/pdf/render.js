/**
 * Draw a PDF with PDF.js and lay one transparent, selectable element over each
 * reconstructed paragraph. Those elements are what gaze tracking works on.
 */
import * as pdfjs from 'pdfjs-dist';
import { groupParagraphs } from '../shared/pdf-layout.js';

export async function renderPdf(data, container, { workerSrc, scale = 1.35 }) {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  // No remote fonts or character maps: nothing is fetched from the network.
  const task = pdfjs.getDocument({ data, useSystemFonts: true });
  const pdf = await task.promise;
  container.replaceChildren();

  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale });
    const ratio = window.devicePixelRatio || 1;

    const holder = document.createElement('div');
    holder.className = 'page';
    holder.style.width = `${viewport.width}px`;
    holder.style.height = `${viewport.height}px`;
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    holder.append(canvas);
    container.append(holder);
    await page.render({ canvas, viewport, transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0] }).promise;

    const { items } = await page.getTextContent();
    const runs = items
      .filter((item) => item.str !== undefined)
      .map((item) => {
        const [, , c, d, x, y] = pdfjs.Util.transform(viewport.transform, item.transform);
        const height = Math.hypot(c, d);
        return { text: item.str, x, y: y - height, width: item.width * viewport.scale, height };
      });

    for (const block of groupParagraphs(runs)) {
      const element = document.createElement('div');
      element.className = 'block';
      element.dataset.cgParagraph = 'pdf';
      element.dataset.cgText = block.text;
      element.dataset.cgLineHeight = String(block.lineHeight * 1.2);
      element.style.left = `${block.left}px`;
      element.style.top = `${block.top}px`;
      element.style.width = `${block.right - block.left}px`;
      element.style.height = `${block.bottom - block.top + block.lineHeight * 0.25}px`;
      element.style.font = `${block.lineHeight}px/1.2 sans-serif`;
      element.textContent = block.text;
      holder.append(element);
    }
  }
  return pdf.numPages;
}
