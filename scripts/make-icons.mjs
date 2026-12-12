import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** Night notebook. Matches the dark 「夜の手帳」 icon: full-bleed #1A1815, cream band, Shippori Mincho B1 800 「日」. */
const PAPER = [0x1a, 0x18, 0x15, 255];
const INK = [0xe9, 0xe2, 0xd4, 255];
const SHU = [0xd2, 0x67, 0x4e, 255];

const CANVAS = 180;
const BAND = 34;
const FONT = 92;
const UPEM = 1000;
const ASCENT = 1160;
const DESCENT = 288;
const CIRCLE_INSET = 22;
const CIRCLE_BOX = 30;
const CIRCLE_STROKE = 2.5;

/** Outline of U+65E5 in Shippori Mincho B1 weight 800 (unitsPerEm 1000, y-up). */
const GLYPH =
  'M316 -2Q317 -9 317 -18L318 -29Q318 -40 303.5 -53.0Q289 -66 265.5 -74.5Q242 -83 217 -83Q203 -83 194.5 -77.0Q186 -71 186 -63Q190 -4 193.0 51.5Q196 107 197 197V597Q197 695 188 773V777Q188 793 201 793Q207 793 211 791L311 748Q322 743 336 743H669Q685 743 695 755L712 776Q717 781 724.5 790.5Q732 800 737.0 804.5Q742 809 746 809Q754 809 791.0 779.5Q828 750 846 729Q851 722 851 718Q851 710 842 704L834 700Q817 692 817 676V204Q819 95 824 -16V-21Q824 -35 814 -41Q796 -54 767.0 -64.5Q738 -75 714 -75Q699 -75 694 -67Q691 -63 691 -57Q691 -53 693 -43Q693 -41 695 -15V-5Q695 5 689.5 10.5Q684 16 674 16H337Q316 16 316 -2ZM695 421V693Q695 703 689.5 708.5Q684 714 674 714H337Q327 714 321.5 708.5Q316 703 316 693V421Q316 411 321.5 405.5Q327 400 337 400H674Q684 400 689.5 405.5Q695 411 695 421ZM316 351V66Q316 56 321.5 50.5Q327 45 337 45H674Q684 45 689.5 50.5Q695 56 695 66V351Q695 361 689.5 366.5Q684 372 674 372H337Q327 372 321.5 366.5Q316 361 316 351Z';

function layout() {
  const lineBox = ((ASCENT + DESCENT) * FONT) / UPEM;
  const lineTop = BAND + (CANVAS - BAND - lineBox) / 2;
  const baseline = lineTop + (ASCENT * FONT) / UPEM;
  const emLeft = (CANVAS - FONT) / 2;
  return { baseline, emLeft, scale: FONT / UPEM };
}

function tokenize(d) {
  return d.match(/[MLHVQZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
}

function flattenQuad(x0, y0, x1, y1, x2, y2, out) {
  const dx = x2 - x0;
  const dy = y2 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const dist = Math.abs((x1 - x0) * dy - (y1 - y0) * dx) / len;
  if (dist <= 0.35) {
    out.push({ x: x2, y: y2 });
    return;
  }
  const ax = (x0 + x1) / 2;
  const ay = (y0 + y1) / 2;
  const bx = (x1 + x2) / 2;
  const by = (y1 + y2) / 2;
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  flattenQuad(x0, y0, ax, ay, mx, my, out);
  flattenQuad(mx, my, bx, by, x2, y2, out);
}

/** Closed contours in the 180 design space (y-down). */
function glyphContours() {
  const { baseline, emLeft, scale } = layout();
  const map = (x, y) => ({ x: emLeft + x * scale, y: baseline - y * scale });
  const tokens = tokenize(GLYPH);
  const contours = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let current = null;
  const num = () => Number(tokens[i++]);
  const push = (x, y) => {
    current.push(map(x, y));
    cx = x;
    cy = y;
  };
  while (i < tokens.length) {
    const op = tokens[i++];
    if (op === 'M') {
      if (current?.length) contours.push(current);
      cx = num();
      cy = num();
      sx = cx;
      sy = cy;
      current = [map(cx, cy)];
    } else if (op === 'L') {
      push(num(), num());
    } else if (op === 'H') {
      push(num(), cy);
    } else if (op === 'V') {
      push(cx, num());
    } else if (op === 'Q') {
      const x1 = num();
      const y1 = num();
      const x2 = num();
      const y2 = num();
      const flat = [];
      flattenQuad(cx, cy, x1, y1, x2, y2, flat);
      for (const point of flat) current.push(map(point.x, point.y));
      cx = x2;
      cy = y2;
    } else if (op === 'Z') {
      if (cx !== sx || cy !== sy) current.push(map(sx, sy));
      contours.push(current);
      current = [];
      cx = sx;
      cy = sy;
    } else {
      throw new Error(`Unknown glyph path op ${op}`);
    }
  }
  if (current?.length) contours.push(current);
  return contours;
}

function rasterGlyph(contours, width, height, toPx) {
  const mask = new Uint8Array(width * height);
  const edges = [];
  for (const contour of contours) {
    const px = contour.map((point) => toPx(point.x, point.y));
    for (let i = 0; i < px.length - 1; i++) {
      const a = px[i];
      const b = px[i + 1];
      if (a.y === b.y) continue;
      const down = b.y > a.y;
      edges.push({
        y0: down ? a.y : b.y,
        y1: down ? b.y : a.y,
        x0: down ? a.x : b.x,
        x1: down ? b.x : a.x,
        wind: down ? 1 : -1,
      });
    }
  }
  for (let y = 0; y < height; y++) {
    const yscan = y + 0.5;
    const hits = [];
    for (const edge of edges) {
      if (yscan < edge.y0 || yscan >= edge.y1) continue;
      const t = (yscan - edge.y0) / (edge.y1 - edge.y0);
      hits.push({ x: edge.x0 + t * (edge.x1 - edge.x0), wind: edge.wind });
    }
    hits.sort((a, b) => a.x - b.x);
    let wind = 0;
    let from = 0;
    for (const hit of hits) {
      if (wind !== 0) {
        const x0 = Math.max(0, Math.ceil(from - 0.5));
        const x1 = Math.min(width, Math.ceil(hit.x - 0.5));
        for (let x = x0; x < x1; x++) mask[y * width + x] = 1;
      }
      wind += hit.wind;
      from = hit.x;
    }
  }
  return mask;
}

function render(size, contours) {
  const ss = 4;
  const big = size * ss;
  const k = big / CANVAS;
  const toPx = (x, y) => ({ x: x * k, y: y * k });
  const mask = rasterGlyph(contours, big, big, toPx);
  const cx = (CANVAS - CIRCLE_INSET - CIRCLE_BOX / 2) * k;
  const cy = cx;
  const outer = (CIRCLE_BOX / 2) * k;
  const inner = outer - CIRCLE_STROKE * k;
  const band = BAND * k;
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
          const px = x * ss + sx;
          const py = y * ss + sy;
          let color = PAPER;
          if (py + 0.5 < band) color = INK;
          if (mask[py * big + px]) color = INK;
          const dx = px + 0.5 - cx;
          const dy = py + 0.5 - cy;
          const dist = Math.hypot(dx, dy);
          if (dist <= outer && dist >= inner) color = SHU;
          r += color[0];
          g += color[1];
          b += color[2];
          a += color[3];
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

function svg() {
  const { baseline, emLeft, scale } = layout();
  const cx = CANVAS - CIRCLE_INSET - CIRCLE_BOX / 2;
  const radius = CIRCLE_BOX / 2 - CIRCLE_STROKE / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS} ${CANVAS}">
  <rect width="${CANVAS}" height="${CANVAS}" fill="#1A1815"/>
  <rect width="${CANVAS}" height="${BAND}" fill="#E9E2D4"/>
  <path fill="#E9E2D4" transform="translate(${emLeft} ${baseline}) scale(${scale} ${-scale})" d="${GLYPH}"/>
  <circle cx="${cx}" cy="${cx}" r="${radius}" fill="none" stroke="#D2674E" stroke-width="${CIRCLE_STROKE}"/>
</svg>
`;
}

function sample(rgba, size, x, y) {
  const o = (y * size + x) * 4;
  return [rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3]];
}

function near(pixel, expected, slack = 8) {
  return pixel.every((channel, i) => Math.abs(channel - expected[i]) <= slack);
}

const publicDir = path.resolve('public');
const iconDir = path.join(publicDir, 'icons');
fs.mkdirSync(iconDir, { recursive: true });
for (const stale of ['favicon.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png']) {
  fs.rmSync(path.join(publicDir, stale), { force: true });
}

const contours = glyphContours();
const preview = render(180, contours);
const checks = [
  ['band', 90, 8, INK],
  ['ground', 12, 100, PAPER],
  ['stroke', 67, 110, INK],
  ['upper counter', 90, 96, PAPER],
  ['lower counter', 90, 128, PAPER],
  ['ring center', 143, 143, PAPER],
  ['ring', 143, 129, SHU],
];
for (const [label, x, y, expected] of checks) {
  const pixel = sample(preview, 180, x, y);
  if (!near(pixel, expected)) {
    throw new Error(`${label} at ${x},${y} is ${pixel.join(',')} expected ${expected.join(',')}`);
  }
}

fs.writeFileSync(path.join(publicDir, 'favicon-dark1.svg'), svg());
console.log('favicon-dark1.svg');
for (const size of [180, 192, 512]) {
  const name = size === 180 ? 'apple-touch-icon-dark1.png' : `icon-${size}-dark1.png`;
  const rgba = size === 180 ? preview : render(size, contours);
  fs.writeFileSync(path.join(iconDir, name), encodePNG(size, size, rgba));
  console.log(name);
}
