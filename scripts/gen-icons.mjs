import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve('src-tauri/icons');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Minimal pure-Node PNG encoder (RGBA8)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(w, h, rgba) {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    rgba.copy(raw, y * (1 + w * 4) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function hex(s) {
  return [
    parseInt(s.slice(1, 3), 16),
    parseInt(s.slice(3, 5), 16),
    parseInt(s.slice(5, 7), 16),
  ];
}

function blendPx(buf, w, h, x, y, rgb, a) {
  if (x < 0 || y < 0 || x >= w || y >= h || a <= 0) return;
  const i = (y * w + x) * 4;
  const srcA = Math.min(1, a);
  const dstA = buf[i + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf[i] = Math.round((rgb[0] * srcA + buf[i] * dstA * (1 - srcA)) / outA);
  buf[i + 1] = Math.round((rgb[1] * srcA + buf[i + 1] * dstA * (1 - srcA)) / outA);
  buf[i + 2] = Math.round((rgb[2] * srcA + buf[i + 2] * dstA * (1 - srcA)) / outA);
  buf[i + 3] = Math.round(outA * 255);
}

// Signed distance to triangle (for pointy cute ears!)
function sdTri(px, py, ax, ay, bx, by, cx, cy) {
  const e0x = bx - ax, e0y = by - ay;
  const e1x = cx - bx, e1y = cy - by;
  const e2x = ax - cx, e2y = ay - cy;
  const v0x = px - ax, v0y = py - ay;
  const v1x = px - bx, v1y = py - by;
  const v2x = px - cx, v2y = py - cy;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const pq0 = clamp((v0x * e0x + v0y * e0y) / (e0x * e0x + e0y * e0y));
  const pq1 = clamp((v1x * e1x + v1y * e1y) / (e1x * e1x + e1y * e1y));
  const pq2 = clamp((v2x * e2x + v2y * e2y) / (e2x * e2x + e2y * e2y));
  const d0 = Math.hypot(v0x - e0x * pq0, v0y - e0y * pq0);
  const d1 = Math.hypot(v1x - e1x * pq1, v1y - e1y * pq1);
  const d2 = Math.hypot(v2x - e2x * pq2, v2y - e2y * pq2);
  const s = Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  const c0 = s * ((bx - ax) * (py - ay) - (by - ay) * (px - ax));
  const c1 = s * ((cx - bx) * (py - by) - (cy - by) * (px - bx));
  const c2 = s * ((ax - cx) * (py - cy) - (ay - cy) * (px - cx));
  const inside = c0 >= 0 && c1 >= 0 && c2 >= 0;
  return inside ? -Math.min(d0, d1, d2) : Math.min(d0, d1, d2);
}

function renderCatIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const border = hex('#fbf5e9');
  const fur = hex('#EE8E35');
  const stripe = hex('#C55F14');
  const innerEar = hex('#DC784A');
  const cream = hex('#FFF3D6');
  const pupil = hex('#1D0D04');
  const nose = hex('#F17A80');
  const blush = hex('#F5857A');
  const white = hex('#FFFFFF');

  const aa = 1.6 / size;
  const smooth = (d) => Math.max(0, Math.min(1, 0.5 - d / aa));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;

      // Head silhouette (slightly plump rounded chibi cat + pointy ears)
      const dx = (u - 0.5) / 0.34;
      const dy = (v - 0.56) / 0.28;
      const head = (Math.hypot(dx, dy) - 1.0) * 0.28;
      const earL = sdTri(u, v, 0.19, 0.45, 0.23, 0.11, 0.44, 0.31);
      const earR = sdTri(u, v, 0.81, 0.45, 0.77, 0.11, 0.56, 0.31);
      const bodyD = Math.min(head, earL, earR);

      // Die-cut sticker border (#fbf5e9)
      const stickerA = smooth(bodyD - 0.068);
      if (stickerA > 0) blendPx(buf, size, size, x, y, border, stickerA);

      // Orange tabby head fill
      const furA = smooth(bodyD);
      if (furA > 0) {
        blendPx(buf, size, size, x, y, fur, furA);

        // Inner ears
        const inL = sdTri(u, v, 0.24, 0.40, 0.27, 0.19, 0.39, 0.32);
        const inR = sdTri(u, v, 0.76, 0.40, 0.73, 0.19, 0.61, 0.32);
        const inEarA = smooth(Math.min(inL, inR));
        if (inEarA > 0) blendPx(buf, size, size, x, y, innerEar, inEarA * 0.9 * furA);

        // 3 iconic forehead teardrop stripes
        const stM = Math.hypot((u - 0.5) / 0.032, (v - 0.39) / 0.088) - 1.0;
        const stL = Math.hypot((u - 0.40) / 0.028, (v - 0.40) / 0.072) - 1.0;
        const stR = Math.hypot((u - 0.60) / 0.028, (v - 0.40) / 0.072) - 1.0;
        const fhA = smooth(Math.min(stM, stL, stR) * 0.04);
        if (fhA > 0) blendPx(buf, size, size, x, y, stripe, fhA * furA);

        // Rosy blush ovals
        const bL = (Math.hypot((u - 0.27) / 0.068, (v - 0.66) / 0.038) - 1.0) * 0.05;
        const bR = (Math.hypot((u - 0.73) / 0.068, (v - 0.66) / 0.038) - 1.0) * 0.05;
        const bA = smooth(Math.min(bL, bR));
        if (bA > 0) blendPx(buf, size, size, x, y, blush, bA * 0.85 * furA);

        // Big cute cream eye rings
        const eL = Math.hypot((u - 0.36) / 0.092, (v - 0.57) / 0.10) - 1.0;
        const eR = Math.hypot((u - 0.64) / 0.092, (v - 0.57) / 0.10) - 1.0;
        const eA = smooth(Math.min(eL, eR) * 0.08);
        if (eA > 0) blendPx(buf, size, size, x, y, cream, eA * furA);

        // Solid dark espresso pupils
        const pL = Math.hypot((u - 0.36) / 0.066, (v - 0.57) / 0.074) - 1.0;
        const pR = Math.hypot((u - 0.64) / 0.066, (v - 0.57) / 0.074) - 1.0;
        const pA = smooth(Math.min(pL, pR) * 0.06);
        if (pA > 0) blendPx(buf, size, size, x, y, pupil, pA * furA);

        // Crisp white eye sparkles
        const sL = Math.hypot((u - 0.338) / 0.024, (v - 0.542) / 0.024) - 1.0;
        const sR = Math.hypot((u - 0.618) / 0.024, (v - 0.542) / 0.024) - 1.0;
        const sA = smooth(Math.min(sL, sR) * 0.02);
        if (sA > 0) blendPx(buf, size, size, x, y, white, sA * furA);

        // Pink button nose
        const nD = (Math.hypot((u - 0.5) / 0.044, (v - 0.65) / 0.03) - 1.0) * 0.03;
        const nA = smooth(nD);
        if (nA > 0) blendPx(buf, size, size, x, y, nose, nA * furA);
      }
    }
  }
  return encodePng(size, size, buf);
}

// Wrap multiple PNGs into a valid Windows ICO file (modern Vista+ PNG-in-ICO)
function buildIco(pngEntries) {
  const count = pngEntries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(count * 16);
  let offset = 6 + count * 16;
  pngEntries.forEach(({ size, png }, i) => {
    const base = i * 16;
    dir[base] = size >= 256 ? 0 : size;
    dir[base + 1] = size >= 256 ? 0 : size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += png.length;
  });

  return Buffer.concat([header, dir, ...pngEntries.map((e) => e.png)]);
}

const p32 = renderCatIcon(32);
const p64 = renderCatIcon(64);
const p128 = renderCatIcon(128);
const p256 = renderCatIcon(256);

fs.writeFileSync(path.join(OUT_DIR, '32x32.png'), p32);
fs.writeFileSync(path.join(OUT_DIR, '128x128.png'), p128);
fs.writeFileSync(path.join(OUT_DIR, '128x128@2x.png'), p256);
fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), p256);
fs.writeFileSync(
  path.join(OUT_DIR, 'icon.ico'),
  buildIco([
    { size: 32, png: p32 },
    { size: 64, png: p64 },
    { size: 128, png: p128 },
    { size: 256, png: p256 },
  ])
);

console.log('[gen-icons] Generated 32x32.png, 128x128.png, 128x128@2x.png, icon.png, icon.ico');
