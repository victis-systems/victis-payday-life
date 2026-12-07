#!/usr/bin/env node
/*
 * Copies the paystub reader (Tesseract.js) from npm into lib/, so the app reads paystub photos on the phone,
 * loads nothing from the internet and needs no build step.
 *   tesseract.js 7.0.0 (Apache-2.0)            the page side and the worker      -> lib/tesseract.min.js, lib/worker.min.js
 *   tesseract.js-core 7.0.0 (Apache-2.0)       Tesseract compiled to WebAssembly  -> lib/tesseract-core-*-lstm.{js,wasm}
 *   @tesseract.js-data/eng 1.0.0 (MIT)         English text model ("best int")    -> lib/eng.traineddata.gz
 * Only the two LSTM builds of the core are copied (with SIMD, and without for phones that lack it): the page
 * picks one itself, so the other builds are never asked for. Every file is copied unchanged.
 * Nothing here is from Google. The licenses are in lib/THIRD-PARTY.md.
 *
 *   node scripts/vendor-libs.mjs          copy them (after npm ci)
 *   node scripts/vendor-libs.mjs --check  fail if lib/ doesn't match the pinned npm versions
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const LIBS = [
  {
    name: "tesseract.js", license: "Apache-2.0", url: "https://github.com/naptha/tesseract.js",
    licenseFile: "LICENSE.md",
    files: [["dist/tesseract.min.js", "lib/tesseract.min.js"], ["dist/worker.min.js", "lib/worker.min.js"]],
    also: "The two minified files also hold small libraries, as their own notices say: regenerator-runtime (MIT), " +
      "buffer (MIT), ieee754 (BSD-3-Clause), zlib.js (MIT), idb-keyval (Apache-2.0), bmp-js (MIT), is-url (MIT) and " +
      "wasm-feature-detect (Apache-2.0). Readable source: https://github.com/naptha/tesseract.js/tree/v7.0.0/src",
    notices: ["dist/tesseract.min.js.LICENSE.txt", "dist/worker.min.js.LICENSE.txt"],
  },
  {
    name: "tesseract.js-core", license: "Apache-2.0", url: "https://github.com/naptha/tesseract.js-core",
    licenseFile: "LICENSE",
    files: [
      ["tesseract-core-simd-lstm.js", "lib/tesseract-core-simd-lstm.js"],
      ["tesseract-core-simd-lstm.wasm", "lib/tesseract-core-simd-lstm.wasm"],
      ["tesseract-core-lstm.js", "lib/tesseract-core-lstm.js"],
      ["tesseract-core-lstm.wasm", "lib/tesseract-core-lstm.wasm"],
    ],
    also: "Tesseract OCR (Apache-2.0) compiled to WebAssembly with the image libraries it uses: Leptonica " +
      "(BSD-2-Clause), libpng (libpng license), zlib (zlib license), libjpeg (IJG license) and libtiff (libtiff " +
      "license). All are permissive; none is GPL. Build scripts: https://github.com/naptha/tesseract.js-core",
  },
  {
    name: "@tesseract.js-data/eng", license: "MIT", url: "https://github.com/naptha/tessdata",
    files: [["4.0.0_best_int/eng.traineddata.gz", "lib/eng.traineddata.gz"]],
    also: "The npm package is MIT. The English model inside it is the Tesseract project's tessdata_best model " +
      "(Apache-2.0, https://github.com/tesseract-ocr/tessdata_best), turned into integers by the Tesseract.js " +
      "project so it is smaller and faster.",
  },
];
const check = process.argv.includes("--check");
let bad = 0;
let total = 0;
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

const notes = [
  "# Third-party code in lib/",
  "",
  "Copied unchanged from npm by `scripts/vendor-libs.mjs` (`npm run vendor`; `npm run vendor:check` makes sure",
  "these files still match the pinned versions). They read paystub photos on the phone. Nothing else in the app",
  "comes from outside, and nothing here is ever fetched from the internet.",
  "",
];
for (const lib of LIBS) {
  const dir = join(root, "node_modules", lib.name);
  if (!existsSync(dir)) { console.error(`Run npm ci first: ${lib.name} is missing.`); process.exit(1); }
  const meta = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const want = pkg.devDependencies[lib.name];
  if (meta.version !== want) { console.error(`${lib.name} is ${meta.version} but package.json pins ${want}. Run npm ci.`); bad++; continue; }
  if (meta.license !== lib.license) { console.error(`${lib.name} license changed to ${meta.license}.`); bad++; continue; }
  notes.push(`## ${lib.name} ${meta.version} (${lib.license})`, "", lib.url, "", lib.also, "", "| File | Size | SHA-256 |", "| --- | --- | --- |");
  for (const [from, to] of lib.files) {
    const buf = readFileSync(join(dir, from));
    total += buf.length;
    notes.push(`| \`${to}\` | ${buf.length.toLocaleString("en-US")} bytes | \`${sha(buf)}\` |`);
    const out = join(root, to);
    if (check) {
      if (!existsSync(out) || !readFileSync(out).equals(buf)) { console.error(`${to} doesn't match ${lib.name} ${meta.version}. Run npm run vendor.`); bad++; }
    } else {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, buf);
      console.log(`${to} <- ${lib.name} ${meta.version}/${from}`);
    }
  }
  notes.push("");
  for (const n of lib.notices || []) notes.push("Notice kept in `" + n.split("/").pop() + "`:", "", "```", readFileSync(join(dir, n), "utf8").trim(), "```", "");
  if (lib.licenseFile) notes.push("```", readFileSync(join(dir, lib.licenseFile), "utf8").trim(), "```", "");
  else notes.push(`License: ${lib.license}, as stated in the package's package.json (the package ships no license file).`, "");
}
notes.push(`Total: ${(total / 1048576).toFixed(1)} MB.`, "");
const notesText = notes.join("\n");
const notesPath = join(root, "lib/THIRD-PARTY.md");
if (check) {
  if (!existsSync(notesPath) || readFileSync(notesPath, "utf8") !== notesText) { console.error("lib/THIRD-PARTY.md is out of date. Run npm run vendor."); bad++; }
} else writeFileSync(notesPath, notesText);
if (bad) process.exit(1);
console.log(check ? `lib/ matches the pinned libraries (${(total / 1048576).toFixed(1)} MB).` : `Done (${(total / 1048576).toFixed(1)} MB).`);
