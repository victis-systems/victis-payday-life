// Real photo-reading tests: the reader the app ships in lib/ocr/ (ocr-engine.js with PaddleOCR's models, run by the
// ONNX Runtime Web build in lib/ocr/) reads made-up paystub pictures, and paystub.js finds the numbers. The pictures
// are drawn by tests/fixtures/make-paystub.py and make-hard-paystubs.py. It runs in Node, from the very files in
// lib/ocr/, with no network.
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");
const S = require("../paystub.js");

const lib = path.resolve(__dirname, "..", "lib", "ocr");
let engine = null;
async function reader() {
  if (engine) return engine;
  const ort = await import(path.join(lib, "ort.wasm.bundle.min.mjs"));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = fs.readFileSync(path.join(lib, "ort-wasm-simd-threaded.wasm"));
  const Engine = require(path.join(lib, "ocr-engine.js"));
  engine = await Engine.create(ort, {
    det: fs.readFileSync(path.join(lib, "ch_PP-OCRv4_det_infer.onnx")),
    rec: fs.readFileSync(path.join(lib, "ch_PP-OCRv4_rec_infer.onnx")),
  });
  return engine;
}
function picture(name) {
  const png = PNG.sync.read(fs.readFileSync(path.join(__dirname, "fixtures", name)));
  return { data: png.data, width: png.width, height: png.height };
}
async function numbers(name, rate) {
  const stages = new Set();
  const r = await (await reader()).read(picture(name), (stage) => stages.add(stage));
  assert.deepEqual([...stages], ["finding", "reading"]);
  assert.ok(r.confidence > 80, "the reader is sure of what it read (" + r.confidence + ")");
  return S.read(r.text, { rate, mult: 1.5 });
}

test("the app's reader reads a paystub picture, and the numbers come out right", { timeout: 120000 }, async () => {
  const n = await numbers("paystub.png", 15);
  assert.equal(n.periodStart, "2026-11-10");
  assert.equal(n.periodEnd, "2026-11-23");
  assert.equal(n.payDate, "2026-11-27");
  assert.equal(n.regHours, 72.5);
  assert.equal(n.regRate, 15);
  assert.equal(n.otHours, 4);
  assert.equal(n.otRate, 22.5);
  assert.equal(n.tips, 210.35);
  assert.equal(n.gross, 1387.85);
  assert.equal(n.net, 1171.68);
});

// Pictures that are hard to read. Tesseract, the old reader, missed 4 of the 10 numbers on the blurry, speckled one.
const HARD = {
  "paystub-small-noisy.png": { periodStart: "2026-11-02", periodEnd: "2026-11-15", payDate: "2026-11-20", regHours: 80, regRate: 14, otHours: null, otRate: null, tips: null, gross: 1120, net: 953.12 },
  "paystub-tilted-mono.png": { periodStart: "2026-11-16", periodEnd: "2026-11-29", payDate: "2026-12-04", regHours: 72, regRate: 18.5, otHours: 3.5, otRate: 27.75, tips: 62.1, gross: 1491.23, net: 1198.64 },
  "paystub-blurry-speckled.png": { periodStart: "2026-11-01", periodEnd: "2026-11-14", payDate: "2026-11-18", regHours: 58.25, regRate: 12.75, otHours: 2, otRate: 19.13, tips: 301.75, gross: 1082.7, net: 947.05 },
};
for (const [name, want] of Object.entries(HARD)) {
  test("the app's reader gets every number off a hard picture: " + name, { timeout: 120000 }, async () => {
    const n = await numbers(name, want.regRate);
    for (const [k, v] of Object.entries(want)) assert.equal(n[k] == null ? null : n[k], v, k);
  });
}

test("a blank picture reads as nothing, without an error", { timeout: 60000 }, async () => {
  const w = 400, h = 300, data = new Uint8Array(w * h * 4).fill(255);
  const r = await (await reader()).read({ data, width: w, height: h });
  assert.equal(r.text, "");
  assert.deepEqual(r.lines, []);
});
