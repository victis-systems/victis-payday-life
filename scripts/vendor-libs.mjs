#!/usr/bin/env node
/*
 * Copies the paystub reader's files from npm into lib/ocr/, so the app reads paystub photos on the phone,
 * loads nothing from the internet and needs no build step.
 *   onnxruntime-web 1.31.1 (Microsoft, MIT)          runs the models in WebAssembly -> lib/ocr/ort.wasm.bundle.min.mjs, lib/ocr/ort-wasm-simd-threaded.wasm
 *   paddle-ocr-onnx-models 0.2.0 (Apache-2.0)        PaddleOCR's PP-OCRv4 mobile models (Baidu), as ONNX
 *                                                    -> lib/ocr/ch_PP-OCRv4_det_infer.onnx (finds the text), lib/ocr/ch_PP-OCRv4_rec_infer.onnx (reads it)
 * Every file is copied unchanged and must match the SHA-256 pinned below (the two models are the same files
 * RapidOCR publishes, with the same checksums, in its default_models.yaml). No model here was trained by Google.
 * lib/ocr/ocr-engine.js and lib/ocr/victis-ocr.js are Victis's own code (the same files in Victis Budget and Home
 * and Warranty Life), not copied from npm. The licenses are in lib/THIRD-PARTY.md.
 *
 *   node scripts/vendor-libs.mjs          copy them (after npm ci)
 *   node scripts/vendor-libs.mjs --check  fail if lib/ocr/ doesn't match the pinned npm versions
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
// onnxruntime-web ships no license file; its package.json says MIT. This is the MIT license of the project
// (https://github.com/microsoft/onnxruntime/blob/main/LICENSE).
const ORT_LICENSE = `MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
const LIBS = [
  {
    name: "onnxruntime-web", license: "MIT", url: "https://github.com/microsoft/onnxruntime",
    licenseText: ORT_LICENSE,
    files: [
      ["dist/ort.wasm.bundle.min.mjs", "lib/ocr/ort.wasm.bundle.min.mjs", "51bd7168175767324ab0acfcfc4ca94a096a3826e3ebac9ccc4f195eb865f8dd"],
      ["dist/ort-wasm-simd-threaded.wasm", "lib/ocr/ort-wasm-simd-threaded.wasm", "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d"],
    ],
    also: "ONNX Runtime's WebAssembly build (CPU only, one thread). It is compiled with open-source libraries that " +
      "ONNX Runtime lists in its ThirdPartyNotices.txt (https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt), " +
      "among them ONNX (Apache-2.0), Protocol Buffers (BSD-3-Clause), Abseil (Apache-2.0), RE2 (BSD-3-Clause), " +
      "FlatBuffers (Apache-2.0), SafeInt (MIT), GSL (MIT), Eigen (MPL-2.0) and the Emscripten runtime (MIT). None is GPL. " +
      "It makes no network calls: the app hands it the model bytes.",
  },
  {
    name: "paddle-ocr-onnx-models", license: "Apache-2.0", url: "https://github.com/ocavue/paddle-ocr-onnx-models",
    licenseFile: "LICENSE",
    files: [
      ["models/ch_PP-OCRv4_det_infer.onnx", "lib/ocr/ch_PP-OCRv4_det_infer.onnx", "d2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9"],
      ["models/ch_PP-OCRv4_rec_infer.onnx", "lib/ocr/ch_PP-OCRv4_rec_infer.onnx", "48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b"],
    ],
    also: "PaddleOCR's PP-OCRv4 mobile text detector and text recogniser (Baidu, https://github.com/PaddlePaddle/PaddleOCR, " +
      "Apache-2.0), converted to ONNX by the RapidOCR project (https://github.com/RapidAI/RapidOCR, Apache-2.0) and " +
      "republished on npm unchanged. The checksums match RapidOCR's own list (rapidocr 3.8.4, default_models.yaml). The " +
      "recogniser knows Chinese and Latin text; the app only lets Latin letters, digits and signs come out. Its list of " +
      "characters is stored inside the model file.",
  },
];
const check = process.argv.includes("--check");
let bad = 0;
let total = 0;
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

const notes = [
  "# Third-party code in lib/",
  "",
  "Copied unchanged from npm into `lib/ocr/` by `scripts/vendor-libs.mjs` (`npm run vendor`; `npm run vendor:check`",
  "makes sure these files still match the pinned versions and checksums). They read paystub photos on the phone.",
  "Nothing else in the app comes from outside, and nothing here is ever fetched from the internet.",
  "",
  "`lib/ocr/ocr-engine.js` (finds and reads the text) and `lib/ocr/victis-ocr.js` (starts it in a worker) are",
  "Victis's own code, Apache-2.0 like the app, and the same files in Victis Budget and Home and Warranty Life.",
  "No model or service here is from Google.",
  "",
];
for (const lib of LIBS) {
  const dir = join(root, "node_modules", lib.name);
  if (!existsSync(dir)) { console.error(`Run npm ci first: ${lib.name} is missing.`); process.exit(1); }
  const meta = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const want = pkg.devDependencies[lib.name];
  if (meta.version !== want) { console.error(`${lib.name} is ${meta.version} but package.json pins ${want}. Run npm ci.`); bad++; continue; }
  // paddle-ocr-onnx-models states its license only in its LICENSE file (and README), not in package.json.
  const stated = meta.license || (lib.licenseFile && /^\s*Apache License\s+Version 2\.0/.test(readFileSync(join(dir, lib.licenseFile), "utf8")) ? "Apache-2.0" : undefined);
  if (stated !== lib.license) { console.error(`${lib.name} license changed to ${stated}.`); bad++; continue; }
  notes.push(`## ${lib.name} ${meta.version} (${lib.license})`, "", lib.url, "", lib.also, "", "| File | Size | SHA-256 |", "| --- | --- | --- |");
  for (const [from, to, pin] of lib.files) {
    const buf = readFileSync(join(dir, from));
    total += buf.length;
    if (sha(buf) !== pin) { console.error(`${lib.name}/${from} has SHA-256 ${sha(buf)}, not the pinned ${pin}.`); bad++; continue; }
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
  if (lib.licenseText) notes.push("```", lib.licenseText, "```", "");
  else if (lib.licenseFile) notes.push("```", readFileSync(join(dir, lib.licenseFile), "utf8").trim(), "```", "");
  else notes.push(`License: ${lib.license}, as stated in the package's package.json (the package ships no license file).`, "");
}
notes.push(`Total: ${(total / 1048576).toFixed(1)} MB.`, "");
const notesText = notes.join("\n");
const notesPath = join(root, "lib/THIRD-PARTY.md");
if (check) {
  if (!existsSync(notesPath) || readFileSync(notesPath, "utf8") !== notesText) { console.error("lib/THIRD-PARTY.md is out of date. Run npm run vendor."); bad++; }
} else writeFileSync(notesPath, notesText);
if (bad) process.exit(1);
console.log(check ? `lib/ocr/ matches the pinned libraries (${(total / 1048576).toFixed(1)} MB).` : `Done (${(total / 1048576).toFixed(1)} MB).`);
