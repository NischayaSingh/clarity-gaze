/** Draw the toolbar icon (an eye) as PNG files, without image libraries. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function png(size) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      const v = (y + 0.5) / size - 0.5;
      const eye = Math.abs(v) < 0.26 * (1 - (u / 0.42) ** 2);
      const iris = Math.hypot(u, v) < 0.14;
      const inside = Math.hypot(u, v) < 0.5;
      const rgb = iris ? [31, 36, 48] : eye ? [253, 246, 227] : [47, 111, 106];
      rows.set([...rgb, inside ? 255 : 0], y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function writeIcons(folder) {
  mkdirSync(folder, { recursive: true });
  for (const size of [32, 128]) writeFileSync(join(folder, `icon${size}.png`), png(size));
}
