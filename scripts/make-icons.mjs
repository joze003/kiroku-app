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

function insideRoundRect(nx, ny, x, y, w, h, r) {
  const left = x + r;
  const right = x + w - r;
  const top = y + r;
  const bottom = y + h - r;
  if (nx >= left && nx <= right && ny >= y && ny <= y + h) return true;
  if (ny >= top && ny <= bottom && nx >= x && nx <= x + w) return true;
  return [[left, top], [right, top], [left, bottom], [right, bottom]].some(([cx, cy]) => (nx - cx) ** 2 + (ny - cy) ** 2 <= r * r);
}

function sample(nx, ny) {
  let color = [246, 199, 182, 255];
  if (insideRoundRect(nx, ny, 0.26, 0.16, 0.48, 0.68, 0.07)) color = [255, 249, 245, 255];
  if (insideRoundRect(nx, ny, 0.56, 0.16, 0.1, 0.18, 0.03)) color = [224, 122, 95, 255];
  const onPaper = insideRoundRect(nx, ny, 0.26, 0.16, 0.48, 0.68, 0.07);
  if (onPaper && Math.abs(nx - 0.39) < 0.012 && ny > 0.2 && ny < 0.8) color = [236, 214, 206, 255];
  const lines = [
    [0.4, 0.46, 0.66],
    [0.5, 0.46, 0.66],
    [0.6, 0.46, 0.58],
  ];
  for (const [y, x0, x1] of lines) {
    if (Math.abs(ny - y) < 0.012 && nx > x0 && nx < x1) color = [224, 122, 95, 255];
  }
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
