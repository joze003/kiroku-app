import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function sample(nx, ny) {
  const paper = [243, 239, 230, 255];
  const ink = [36, 33, 28, 255];
  const shu = [181, 67, 46, 255];
  let color = paper;
  if (ny < 0.16) color = ink;
  const x0 = 0.3;
  const x1 = 0.66;
  const y0 = 0.32;
  const y1 = 0.78;
  const stroke = 0.045;
  const mid = (y0 + y1) / 2;
  const across = nx >= x0 && nx <= x1;
  const down = ny >= y0 && ny <= y1;
  const onFrame =
    (across && (Math.abs(ny - y0) <= stroke / 2 || Math.abs(ny - y1) <= stroke / 2 || Math.abs(ny - mid) <= stroke / 2)) ||
    (down && (Math.abs(nx - x0) <= stroke / 2 || Math.abs(nx - x1) <= stroke / 2));
  if (onFrame) color = ink;
  const cx = 0.74;
  const cy = 0.7;
  const radius = 0.07;
  const ring = 0.016;
  const distance = Math.hypot(nx - cx, ny - cy);
  if (distance <= radius && distance >= radius - ring) color = shu;
  return color;
}

function render(size) {
  const ss = 4;
  const out = Buffer.alloc(size * size * 4);
  const n = ss * ss;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const [cr, cg, cb, ca] = sample((x * ss + sx + 0.5) / (size * ss), (y * ss + sy + 0.5) / (size * ss));
          r += cr;
          g += cg;
          b += cb;
          a += ca;
        }
      }
      const offset = (y * size + x) * 4;
      out[offset] = Math.round(r / n);
      out[offset + 1] = Math.round(g / n);
      out[offset + 2] = Math.round(b / n);
      out[offset + 3] = Math.round(a / n);
    }
  }
  return out;
}

const dir = path.resolve('public/icons');
fs.mkdirSync(dir, { recursive: true });
for (const size of [180, 192, 512]) {
  const name = size === 180 ? 'apple-touch-icon.png' : `icon-${size}.png`;
  fs.writeFileSync(path.join(dir, name), encodePNG(size, size, render(size)));
  console.log(name);
}
