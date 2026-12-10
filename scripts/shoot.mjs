import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "preview");
const ARTIFACTS = "/opt/cursor/artifacts";

function pageHtml({ bg, width, body, base }) {
  return `<!doctype html><html><head><meta charset="utf-8"><base href="${base}"><style>
    html,body{margin:0;padding:0;background:${bg};}
    body{width:${width}px;}
    img,picture{display:block;width:100%;}
    .md{font:16px/1.5 Georgia, "Times New Roman", serif;color:${bg === "#0d1117" ? "#f0f6fc" : "#1c2430"};padding:8px 16px 28px;}
    .md a{color:${bg === "#0d1117" ? "#7ec8e3" : "#1a6a8a"};}
    .md h2{font-weight:500;font-size:20px;margin:22px 0 8px;}
    .md ul{padding-left:18px;}
  </style></head><body>${body}</body></html>`;
}

function svgFrame(file, bg, width) {
  const name = path.basename(file);
  return pageHtml({
    bg,
    width,
    base: `file://${path.join(ROOT, "assets")}/`,
    body: `<img src="${name}" width="${width}" alt="">`,
  });
}

function writeHtml(name, html) {
  const file = path.join(OUT, name);
  fs.writeFileSync(file, html);
  return file;
}

function diffCount(aBuf, bBuf) {
  const a = PNG.sync.read(aBuf);
  const b = PNG.sync.read(bBuf);
  if (a.width !== b.width || a.height !== b.height) return -1;
  let count = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (
      Math.abs(a.data[i] - b.data[i]) > 18 ||
      Math.abs(a.data[i + 1] - b.data[i + 1]) > 18 ||
      Math.abs(a.data[i + 2] - b.data[i + 2]) > 18
    ) {
      count += 1;
    }
  }
  return count;
}

function cropDiff(aBuf, bBuf, box) {
  const a = PNG.sync.read(aBuf);
  const b = PNG.sync.read(bBuf);
  let count = 0;
  for (let y = box.y; y < box.y + box.h && y < a.height; y += 1) {
    for (let x = box.x; x < box.x + box.w && x < a.width; x += 1) {
      const i = (y * a.width + x) * 4;
      if (
        Math.abs(a.data[i] - b.data[i]) > 18 ||
        Math.abs(a.data[i + 1] - b.data[i + 1]) > 18 ||
        Math.abs(a.data[i + 2] - b.data[i + 2]) > 18
      ) {
        count += 1;
      }
    }
  }
  return count;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox", "--disable-gpu"],
  });
  const shots = [
    ["header-dark.svg", "#0d1117", 900, "header-dark-900.png"],
    ["header-light.svg", "#ffffff", 900, "header-light-900.png"],
    ["hero-dark.svg", "#0d1117", 900, "hero-dark-900.png"],
    ["hero-light.svg", "#ffffff", 900, "hero-light-900.png"],
    ["label-dark.svg", "#0d1117", 900, "label-dark-900.png"],
    ["label-light.svg", "#ffffff", 900, "label-light-900.png"],
  ];
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 900, height: 500 } });
  for (const [file, bg, width, name] of shots) {
    await page.setViewportSize({ width, height: 520 });
    const htmlFile = writeHtml(`frame-${name}.html`, svgFrame(file, bg, width));
    await page.goto(`file://${htmlFile}`, { waitUntil: "load" });
    await page.waitForTimeout(40);
    const png = await page.locator("img").screenshot();
    fs.writeFileSync(path.join(OUT, name), png);
  }

  const narrows = [
    ["header-narrow.svg", "dark", "header-narrow-dark-420.png"],
    ["header-narrow.svg", "light", "header-narrow-light-420.png"],
    ["hero-narrow.svg", "dark", "hero-narrow-dark-420.png"],
    ["hero-narrow.svg", "light", "hero-narrow-light-420.png"],
    ["label-narrow.svg", "dark", "label-narrow-dark-420.png"],
    ["label-narrow.svg", "light", "label-narrow-light-420.png"],
  ];
  for (const [file, scheme, name] of narrows) {
    const narrowPage = await browser.newPage({
      deviceScaleFactor: 2,
      colorScheme: scheme,
      viewport: { width: 420, height: 520 },
    });
    const bg = scheme === "dark" ? "#0d1117" : "#ffffff";
    const htmlFile = writeHtml(`frame-${name}.html`, svgFrame(file, bg, 420));
    await narrowPage.goto(`file://${htmlFile}`, { waitUntil: "load" });
    await narrowPage.waitForTimeout(50);
    fs.writeFileSync(path.join(OUT, name), await narrowPage.locator("img").screenshot());
    await narrowPage.close();
  }

  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  const htmlBody = readme
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/^- (.+)$/gm, "<li>$1</li>")
    .replace(/(<li>.*<\/li>\n?)+/g, (list) => `<ul>${list}</ul>`)
    .split(/\n\n+/)
    .map((block) => (block.startsWith("<") ? block : `<p>${block.replaceAll("\n", " ")}</p>`))
    .join("\n");

  for (const [scheme, width, name] of [
    ["dark", 900, "readme-dark-900.png"],
    ["light", 900, "readme-light-900.png"],
    ["dark", 420, "readme-narrow-dark-420.png"],
    ["light", 420, "readme-narrow-light-420.png"],
  ]) {
    const bg = scheme === "dark" ? "#0d1117" : "#ffffff";
    const readmePage = await browser.newPage({
      deviceScaleFactor: 1,
      colorScheme: scheme,
      viewport: { width, height: 900 },
    });
    const htmlFile = writeHtml(
      `readme-${name}.html`,
      pageHtml({ bg, width, base: `file://${ROOT}/`, body: `<div class="md">${htmlBody}</div>` }),
    );
    await readmePage.goto(`file://${htmlFile}`, { waitUntil: "load" });
    await readmePage.waitForTimeout(200);
    fs.writeFileSync(path.join(OUT, name), await readmePage.screenshot({ fullPage: true }));
    await readmePage.close();
  }

  const motion = await browser.newPage({
    viewport: { width: 960, height: 320 },
    deviceScaleFactor: 1,
    reducedMotion: "no-preference",
    colorScheme: "dark",
  });
  const heroHtml = pageHtml({
    bg: "#0d1117",
    width: 900,
    base: `file://${path.join(ROOT, "assets")}/`,
    body: `<img src="hero-dark.svg" width="900" alt="">`,
  });
  const motionFile = writeHtml("motion.html", heroHtml);
  await motion.goto(`file://${motionFile}`, { waitUntil: "load" });
  await motion.waitForTimeout(200);
  const early = await motion.screenshot();
  await motion.waitForTimeout(1300);
  const mid = await motion.screenshot();
  await motion.waitForTimeout(1820);
  const blink = await motion.screenshot();
  fs.writeFileSync(path.join(OUT, "hero-motion-early.png"), early);
  fs.writeFileSync(path.join(OUT, "hero-motion-blink.png"), blink);

  const still = await browser.newPage({
    viewport: { width: 900, height: 280 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  await still.goto(`file://${path.join(ROOT, "assets/hero-dark.svg")}`, { waitUntil: "load" });
  const reducedStyle = await still.evaluate(() => {
    const el = document.querySelector(".mv");
    const computed = getComputedStyle(el);
    return {
      matches: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      animationName: computed.animationName,
    };
  });
  const stillA = await still.screenshot();
  await still.waitForTimeout(2000);
  const stillB = await still.screenshot();
  fs.writeFileSync(path.join(OUT, "hero-reduced-motion.png"), stillA);

  const face = { x: 566, y: 44, w: 90, h: 72 };
  const report = {
    twinkleDiff: diffCount(early, mid),
    blinkDiff: diffCount(early, blink),
    faceTwinkleDiff: cropDiff(early, mid, face),
    faceBlinkDiff: cropDiff(early, blink, face),
    reducedDiff: diffCount(stillA, stillB),
    reducedStyle,
  };
  fs.writeFileSync(path.join(OUT, "motion-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report));
  if (report.twinkleDiff < 1) throw new Error("stars did not move");
  if (report.faceBlinkDiff < 1) throw new Error("blink did not change the face");
  if (!reducedStyle.matches || reducedStyle.animationName !== "none") {
    throw new Error(`reduced motion did not stop animation: ${JSON.stringify(reducedStyle)}`);
  }
  if (report.reducedDiff !== 0) throw new Error(`reduced motion still changed ${report.reducedDiff} pixels`);
  await browser.close();

  const keep = [
    "header-dark-900.png",
    "header-light-900.png",
    "header-narrow-dark-420.png",
    "hero-dark-900.png",
    "hero-light-900.png",
    "hero-narrow-dark-420.png",
    "hero-narrow-light-420.png",
    "label-dark-900.png",
    "label-light-900.png",
    "readme-dark-900.png",
    "readme-light-900.png",
    "readme-narrow-dark-420.png",
    "hero-motion-early.png",
    "hero-motion-blink.png",
    "hero-reduced-motion.png",
  ];
  for (const name of keep) {
    fs.copyFileSync(path.join(OUT, name), path.join(ARTIFACTS, name));
  }
}

main();
