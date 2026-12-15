/** Serve demo/ on this computer only: npm run demo */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../demo/', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.pdf': 'application/pdf' };

export function serveDemo(port = 8321) {
  const server = createServer(async (request, response) => {
    const name = basename(new URL(request.url, 'http://x').pathname) || 'index.html';
    try {
      const body = await readFile(join(root, name));
      response.writeHead(200, { 'content-type': types[extname(name)] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404).end('Not found');
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await serveDemo();
  console.log(`Demo page: http://127.0.0.1:${server.address().port}/`);
}
