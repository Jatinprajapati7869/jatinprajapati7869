import fs from "node:fs";
import opentype from "opentype.js";

const fontFile = process.argv[2] || "/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf";
const cols = Number(process.argv[3] || 20);
const rows = Number(process.argv[4] || 20);
const out = process.argv[5] || "data/kanji.txt";

function flatten(commands) {
  const points = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const pushLine = (x, y) => {
    points.push([cx, cy, x, y]);
    cx = x;
    cy = y;
  };
  const curve = (controls, x, y) => {
    const steps = 8;
    const p0x = cx;
    const p0y = cy;
    let prevX = cx;
    let prevY = cy;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const mt = 1 - t;
      let nx;
      let ny;
      if (controls.length === 2) {
        nx = mt * mt * p0x + 2 * mt * t * controls[0] + t * t * x;
        ny = mt * mt * p0y + 2 * mt * t * controls[1] + t * t * y;
      } else {
        nx = mt ** 3 * p0x + 3 * mt * mt * t * controls[0] + 3 * mt * t * t * controls[2] + t ** 3 * x;
        ny = mt ** 3 * p0y + 3 * mt * mt * t * controls[1] + 3 * mt * t * t * controls[3] + t ** 3 * y;
      }
      points.push([prevX, prevY, nx, ny]);
      prevX = nx;
      prevY = ny;
    }
    cx = x;
    cy = y;
  };
  for (const command of commands) {
    if (command.type === "M") {
      cx = command.x;
      cy = command.y;
      sx = cx;
      sy = cy;
    } else if (command.type === "L") pushLine(command.x, command.y);
    else if (command.type === "Q") curve([command.x1, command.y1], command.x, command.y);
    else if (command.type === "C") curve([command.x1, command.y1, command.x2, command.y2], command.x, command.y);
    else if (command.type === "Z") pushLine(sx, sy);
  }
  return points;
}

function inside(segments, x, y) {
  let hits = 0;
  for (const [ax, ay, bx, by] of segments) {
    if (ay > y === by > y) continue;
    const xAt = ax + ((bx - ax) * (y - ay)) / (by - ay);
    if (x < xAt) hits += 1;
  }
  return hits % 2 === 1;
}

const font = opentype.loadSync(fontFile);
const glyph = font.charToGlyph("綴");
if (!glyph || glyph.unicode !== "綴".codePointAt(0)) {
  throw new Error(`font has no 綴: ${fontFile}`);
}
const size = 240;
const path = glyph.getPath(0, size * 0.9, size);
const box = path.getBoundingBox();
const segments = flatten(path.commands);
const lines = [];
for (let y = 0; y < rows; y += 1) {
  let line = "";
  for (let x = 0; x < cols; x += 1) {
    let cover = 0;
    const samples = 4;
    for (let sy = 0; sy < samples; sy += 1) {
      for (let sx = 0; sx < samples; sx += 1) {
        const px = box.x1 + ((x + (sx + 0.5) / samples) / cols) * (box.x2 - box.x1);
        const py = box.y1 + ((y + (sy + 0.5) / samples) / rows) * (box.y2 - box.y1);
        if (inside(segments, px, py)) cover += 1;
      }
    }
    line += cover >= 8 ? "#" : ".";
  }
  lines.push(line);
}
fs.writeFileSync(out, `${lines.join("\n")}\n`);
console.log(lines.join("\n"));
console.log(`wrote ${out}`);
