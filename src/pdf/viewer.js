import { attach } from '../content/extension-page.js';
import { renderPdf } from './render.js';

const pages = document.getElementById('pages');
const status = document.getElementById('pdf-status');

// The viewer is an extension page, so gaze arrives as a broadcast addressed by
// tab id. Re-dispatch it to the same handler the content script uses.
const realAddListener = chrome.runtime.onMessage.addListener.bind(chrome.runtime.onMessage);
const { tabId } = await chrome.runtime.sendMessage({ type: 'cg:hello', viewer: true });
const forThisTab = (handler) =>
  realAddListener((message, sender) => {
    const mine = message.type === 'cg:settings' || (message.target === 'viewer' && message.tabId === tabId);
    if (sender.id === chrome.runtime.id && mine) handler(message);
  });
const controller = attach(pages, { listen: forThisTab, viewer: true });

async function open(file) {
  if (!file) return;
  controller.stop();
  status.textContent = `Opening ${file.name}…`;
  try {
    const count = await renderPdf(await file.arrayBuffer(), pages, {
      workerSrc: chrome.runtime.getURL('pdf.worker.min.mjs'),
    });
    controller.scannedAt = -Infinity;
    status.textContent = `${file.name}: ${count} page${count === 1 ? '' : 's'}.`;
  } catch (error) {
    status.textContent = `Could not open this PDF: ${error.message}`;
  }
}

document.getElementById('file').addEventListener('change', (event) => open(event.target.files[0]));
addEventListener('dragover', (event) => {
  event.preventDefault();
  pages.classList.add('dragging');
});
addEventListener('dragleave', () => pages.classList.remove('dragging'));
addEventListener('drop', (event) => {
  event.preventDefault();
  pages.classList.remove('dragging');
  open(event.dataTransfer.files[0]);
});
