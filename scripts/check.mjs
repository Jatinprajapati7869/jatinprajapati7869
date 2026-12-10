import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { assertSprite, moonLitPath, moonPhase } from "./lib.mjs";
import { importFrames } from "./import-sprite.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const files = [
  "header-dark.svg",
  "header-light.svg",
  "header-narrow.svg",
  "hero-dark.svg",
  "hero-light.svg",
  "hero-narrow.svg",
  "label-dark.svg",
  "label-light.svg",
  "label-narrow.svg",
];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function render() {
  const result = spawnSync("node", ["scripts/render.mjs"], {
    cwd: ROOT,
    env: { ...process.env, SKIP_FETCH: "1" },
    encoding: "utf8",
  });
  if (result.status !== 0) fail(result.stderr || result.stdout || "render failed");
}

function snapshot() {
  const out = {};
  for (const file of files) out[file] = fs.readFileSync(path.join(ROOT, "assets", file));
  out["README.md"] = fs.readFileSync(path.join(ROOT, "README.md"));
  return out;
}

function same(a, b) {
  for (const key of Object.keys(a)) {
    if (!a[key].equals(b[key])) return key;
  }
  return null;
}

function checkSvg(name) {
  const file = path.join(ROOT, "assets", name);
  const text = fs.readFileSync(file, "utf8");
  const bytes = Buffer.byteLength(text);
  if (bytes > 150 * 1024) fail(`${name} is ${bytes} bytes`);
  if (/<script/i.test(text)) fail(`${name} contains a script`);
  const withoutNamespace = text.replaceAll("http://www.w3.org/2000/svg", "");
  if (/https?:\/\//.test(withoutNamespace)) fail(`${name} links an external URL`);
  if (!text.includes("prefers-reduced-motion:reduce")) fail(`${name} ignores reduced motion`);
  if (name.startsWith("hero-") && !text.includes(".f0{opacity:1")) fail(`${name} frame 0 is not visible`);
  const parsed = spawnSync("python3", ["-c", "import sys,xml.etree.ElementTree as ET; ET.parse(sys.argv[1])", file], {
    encoding: "utf8",
  });
  if (parsed.status !== 0) fail(`${name} is not well-formed XML\n${parsed.stderr}`);
  console.log(`${name} ${bytes} bytes`);
}

function writePng(file, width, height, paint) {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = paint(x, y);
      const i = (y * width + x) * 4;
      png.data[i] = r;
      png.data[i + 1] = g;
      png.data[i + 2] = b;
      png.data[i + 3] = a;
    }
  }
  fs.writeFileSync(file, PNG.sync.write(png));
}

function scaleNearest(file, factor) {
  const src = PNG.sync.read(fs.readFileSync(file));
  const png = new PNG({ width: src.width * factor, height: src.height * factor });
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const si = (Math.floor(y / factor) * src.width + Math.floor(x / factor)) * 4;
      const di = (y * png.width + x) * 4;
      png.data[di] = src.data[si];
      png.data[di + 1] = src.data[si + 1];
      png.data[di + 2] = src.data[si + 2];
      png.data[di + 3] = src.data[si + 3];
    }
  }
  fs.writeFileSync(file, PNG.sync.write(png));
}

function checkImporter() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-"));
  const base = path.join(dir, "base.png");
  const swatches = [
    [0, 0, 0, 0],
    [20, 40, 80, 255],
    [200, 30, 40, 255],
    [240, 200, 40, 255],
    [40, 180, 90, 255],
    [230, 230, 240, 255],
  ];
  const cell = (x, y) => swatches[(x * 2 + y * 3) % swatches.length];
  writePng(base, 6, 6, cell);
  const second = path.join(dir, "blink.png");
  writePng(second, 6, 6, (x, y) => (x === 3 && y === 3 ? [10, 20, 40, 255] : cell(x, y)));
  scaleNearest(base, 5);
  scaleNearest(second, 5);
  const sprite = importFrames([base, second], { colors: "24", cell: "auto", durations: "400,80" });
  if (sprite.cell !== 5) fail(`importer chose cell ${sprite.cell}, expected 5`);
  if (sprite.w !== 6 || sprite.h !== 6) fail(`importer grid ${sprite.w}x${sprite.h}`);
  if (sprite.palette.length > 8) fail(`importer palette ${sprite.palette.length}`);
  if (sprite.frames[0].dur !== 400 || sprite.frames[1].dur !== 80) fail("durations were not kept");
  assertSprite(sprite);
  const changed = sprite.frames[0].rows[3][3] !== sprite.frames[1].rows[3][3];
  if (!changed) fail("importer dropped the changed pixel");
  console.log(`importer cell ${sprite.cell} palette ${sprite.palette.length}`);
}

const phase = moonPhase(new Date("2026-12-10T12:00:00Z"));
if (!(phase >= 0 && phase < 1)) fail(`moon phase ${phase}`);
if (moonPhase(new Date("2026-12-10T12:00:00Z")) !== phase) fail("moon phase is not stable");
const lit = moonLitPath(40, 40, 18, phase);
if (lit.includes("NaN")) fail("moon path is NaN");
console.log(`moon phase ${phase} path ${lit ? "lit" : "new"}`);

render();
const first = snapshot();
render();
const drifted = same(first, snapshot());
if (drifted) fail(`second render changed ${drifted}`);

for (const name of files) checkSvg(name);
const sprite = JSON.parse(fs.readFileSync(path.join(ROOT, "data/sprite.json"), "utf8"));
assertSprite(sprite);
if (sprite.frames.length < 2 || sprite.frames.length > 4) fail("placeholder needs 2 to 4 frames");
checkImporter();
const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
if (!readme.includes('media="(max-width: 600px)"')) fail("README is missing the narrow source");
if (!readme.includes("prefers-color-scheme: dark")) fail("README is missing the dark source");
if (!readme.includes("https://tsuzuri.xyz")) fail("README is missing the site");
console.log("check ok");
