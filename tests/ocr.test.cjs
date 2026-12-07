// One real photo-reading test: Tesseract.js reads a made-up paystub picture (tests/fixtures/paystub.png, drawn by
// tests/fixtures/make-paystub.py) using the English model the app ships in lib/, and paystub.js finds the numbers.
// It runs in Node with the same npm packages that scripts/vendor-libs.mjs copies into lib/. No network.
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const S = require("../paystub.js");

const root = path.resolve(__dirname, "..");

test("Tesseract reads a paystub picture with the app's own English model, and the numbers come out right", { timeout: 120000 }, async () => {
  const { createWorker } = require("tesseract.js");
  const worker = await createWorker("eng", 1, { langPath: path.join(root, "lib"), gzip: true, cacheMethod: "none" });
  try {
    const r = await worker.recognize(path.join(__dirname, "fixtures", "paystub.png"));
    const n = S.read(r.data.text, { rate: 15, mult: 1.5 });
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
  } finally {
    await worker.terminate();
  }
});
