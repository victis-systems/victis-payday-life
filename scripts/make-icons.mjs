// Draws Payday Life's icon (a calendar page with a gold coin on deep teal) as PNGs, with no image libraries.
//   node scripts/make-icons.mjs
// Writes icon-192.png, icon-512.png, icon-maskable-512.png, the F-Droid icon, the feature graphic
// and the Android launcher PNGs. The Android vector icon (res/drawable/ic_launcher_foreground.xml)
// draws the same shapes, in the same 108-unit grid.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function pngOf(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (w * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const clamp = (v) => Math.max(0, Math.min(1, v));
// Signed distance to a rounded rectangle (centre cx, cy; half sizes hx, hy; corner radius r).
function rbox(x, y, cx, cy, hx, hy, r) {
  const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
const circle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) - r;

const TEAL_TOP = [22, 120, 94], TEAL_BOTTOM = [9, 66, 51];
const PAPER = [244, 251, 248], BAND = [191, 230, 214], RING = [10, 61, 47], DOT = [15, 92, 71];
const GOLD = [242, 179, 61], GOLD_DARK = [201, 135, 24];

// The shapes, in Android's 108-unit adaptive-icon grid (safe zone 21 to 87).
// `px` is how many grid units one pixel covers, for soft edges.
function shapes(x, y, px) {
  const cover = (d) => clamp(0.5 - d / px);
  const layers = [];
  layers.push([PAPER, cover(rbox(x, y, 51, 55, 22, 21, 5))]);                       // calendar page
  layers.push([BAND, cover(Math.max(rbox(x, y, 51, 55, 22, 21, 5), y - 45))]);      // its top band
  for (const rx of [41, 61]) layers.push([RING, cover(rbox(x, y, rx, 35, 1.8, 5, 1.8))]); // binder rings
  for (const [dx, dy] of [[38, 52], [48, 52], [58, 52], [38, 62], [48, 62]]) layers.push([DOT, cover(rbox(x, y, dx + 2.5, dy + 2.5, 2.5, 2.5, 1))]);
  layers.push([GOLD_DARK, cover(circle(x, y, 71, 69, 14))]);                         // coin
  layers.push([GOLD, cover(circle(x, y, 71, 69, 11.5))]);
  layers.push([GOLD_DARK, cover(rbox(x, y, 71, 69, 1.6, 6.5, 1.6))]);              // the mark on the coin
  return layers;
}

// u, v in 0..1 across the image. `zoom` is how many grid units the image spans (108 = the full adaptive icon).
function art(u, v, { zoom = 108, round = false, bg = true, size = 512 } = {}) {
  const x = 54 + (u - 0.5) * zoom, y = 54 + (v - 0.5) * zoom;
  const px = zoom / size;
  let col = bg ? mix(TEAL_TOP, TEAL_BOTTOM, clamp(v * 1.1)) : [0, 0, 0];
  let alpha = bg ? 1 : 0;
  for (const [c, a] of shapes(x, y, px)) {
    if (a <= 0) continue;
    col = alpha ? mix(col, c, a) : c;
    alpha = Math.max(alpha, a);
  }
  if (round) alpha *= clamp(0.5 - (Math.hypot(u - 0.5, v - 0.5) - 0.5) * size);
  return [...col, Math.round(alpha * 255)];
}

function write(path, size, opts) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, pngOf(size, size, (x, y) => art((x + 0.5) / size, (y + 0.5) / size, { ...opts, size })));
}

write(join(root, "icon-192.png"), 192, { zoom: 80 });
write(join(root, "icon-512.png"), 512, { zoom: 80 });
write(join(root, "icon-maskable-512.png"), 512, { zoom: 108 });
write(join(root, "fastlane/metadata/android/en-US/images/icon.png"), 512, { zoom: 80 });
const res = join(root, "android-app/android/app/src/main/res");
for (const [dpi, size] of [["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192]]) {
  write(join(res, `mipmap-${dpi}/ic_launcher.png`), size, { zoom: 84 });
  write(join(res, `mipmap-${dpi}/ic_launcher_round.png`), size, { zoom: 90, round: true });
}
// Feature graphic (1024x500): the icon's art on the left of a wide teal band.
{
  const fw = 1024, fh = 500;
  const p = join(root, "fastlane/metadata/android/en-US/images/featureGraphic.png");
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, pngOf(fw, fh, (x, y) => {
    const u = (x - fw * 0.08) / fh, v = (y + 0.5) / fh;
    if (u >= 0 && u <= 1) return art(u, v, { zoom: 90, size: fh });
    return [...mix(TEAL_TOP, TEAL_BOTTOM, clamp(v * 1.1)), 255];
  }));
}
console.log("icons written");
