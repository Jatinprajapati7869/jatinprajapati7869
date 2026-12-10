import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { PNG } from "pngjs";

const HELP = `Usage: node scripts/import-sprite.mjs [options] frame.png [frame2.png ...]

Snap PNG frames to a pixel grid, quantize to at most 24 colours, and write palette-row JSON.

Options:
  --out data/sprite.json     Output path
  --colors 24                Palette size cap
  --cell auto                Pixel size in source pixels, or auto
  --durations 3200,90,150,90 Per-frame milliseconds. Defaults to 3000 for frame 0 and 120 for the rest.
`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readPng(file) {
  const png = PNG.sync.read(fs.readFileSync(file));
  return { width: png.width, height: png.height, data: png.data, file };
}

function cornerBackground(image) {
  const { width, height, data } = image;
  const points = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];
  const samples = points.map(([x, y]) => {
    const i = (y * width + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  });
  if (samples.some((sample) => sample[3] < 250)) return null;
  const [r, g, b] = samples[0];
  if (samples.some((sample) => Math.abs(sample[0] - r) + Math.abs(sample[1] - g) + Math.abs(sample[2] - b) > 30)) {
    return null;
  }
  let count = 0;
  const total = width * height;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) <= 36) count += 1;
  }
  if (count / total < 0.35) return null;
  return [r, g, b];
}

function usesAlpha(image) {
  const { data } = image;
  let low = 0;
  let high = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 16) low += 1;
    else if (data[i] > 240) high += 1;
  }
  return low > 0 && high > 0;
}

function isBackground(image, x, y, alphaMode, bg) {
  const i = (y * image.width + x) * 4;
  const a = image.data[i + 3];
  if (alphaMode) return a < 128;
  if (!bg) return false;
  const dist =
    Math.abs(image.data[i] - bg[0]) +
    Math.abs(image.data[i + 1] - bg[1]) +
    Math.abs(image.data[i + 2] - bg[2]);
  return dist <= 36;
}

function cellScore(image, cell, alphaMode, bg) {
  const cols = Math.floor(image.width / cell);
  const rows = Math.floor(image.height / cell);
  if (cols < 2 || rows < 2) return Infinity;
  let sum = 0;
  let n = 0;
  for (let cy = 0; cy < rows; cy += 1) {
    for (let cx = 0; cx < cols; cx += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      const samples = [];
      for (let y = 0; y < cell; y += 1) {
        for (let x = 0; x < cell; x += 1) {
          const px = cx * cell + x;
          const py = cy * cell + y;
          if (isBackground(image, px, py, alphaMode, bg)) continue;
          const i = (py * image.width + px) * 4;
          samples.push([image.data[i], image.data[i + 1], image.data[i + 2]]);
          r += image.data[i];
          g += image.data[i + 1];
          b += image.data[i + 2];
          count += 1;
        }
      }
      if (count < 2) continue;
      r /= count;
      g /= count;
      b /= count;
      let variance = 0;
      for (const sample of samples) {
        variance += (sample[0] - r) ** 2 + (sample[1] - g) ** 2 + (sample[2] - b) ** 2;
      }
      sum += variance / count;
      n += 1;
    }
  }
  const leftover = (image.width % cell) + (image.height % cell);
  return (n ? sum / n : 0) + leftover * 40;
}

function detectCell(image, alphaMode, bg) {
  const limit = Math.min(64, Math.floor(Math.min(image.width, image.height) / 2));
  let best = null;
  for (let cell = 1; cell <= limit; cell += 1) {
    const score = cellScore(image, cell, alphaMode, bg);
    if (!best || score < best.score - 0.5 || (score <= best.score + 0.5 && cell > best.cell)) {
      best = { cell, score };
    }
  }
  return best.cell;
}

function majority(image, cx, cy, cell, alphaMode, bg) {
  const counts = new Map();
  for (let y = 0; y < cell; y += 1) {
    for (let x = 0; x < cell; x += 1) {
      const px = cx * cell + x;
      const py = cy * cell + y;
      if (px >= image.width || py >= image.height) continue;
      if (isBackground(image, px, py, alphaMode, bg)) continue;
      const i = (py * image.width + px) * 4;
      const key = `${image.data[i]},${image.data[i + 1]},${image.data[i + 2]}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  if (counts.size === 0) return null;
  let best = null;
  let bestCount = -1;
  for (const [key, count] of counts) {
    if (count > bestCount) {
      best = key;
      bestCount = count;
    }
  }
  const [r, g, b] = best.split(",").map(Number);
  return { r, g, b, count: bestCount };
}

function medianCut(colors, maxColors) {
  let buckets = [colors.map((color) => ({ ...color }))];
  while (buckets.length < maxColors) {
    let index = -1;
    let range = 0;
    let channel = "r";
    buckets.forEach((bucket, bucketIndex) => {
      if (bucket.length < 2) return;
      for (const key of ["r", "g", "b"]) {
        let min = 255;
        let max = 0;
        for (const color of bucket) {
          min = Math.min(min, color[key]);
          max = Math.max(max, color[key]);
        }
        if (max - min > range) {
          range = max - min;
          index = bucketIndex;
          channel = key;
        }
      }
    });
    if (index < 0) break;
    const bucket = buckets[index].slice().sort((a, b) => a[channel] - b[channel]);
    const total = bucket.reduce((sum, color) => sum + color.count, 0);
    let acc = 0;
    let split = 1;
    for (let i = 0; i < bucket.length - 1; i += 1) {
      acc += bucket[i].count;
      if (acc >= total / 2) {
        split = i + 1;
        break;
      }
    }
    buckets.splice(index, 1, bucket.slice(0, split), bucket.slice(split));
  }
  return buckets.map((bucket) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (const color of bucket) {
      r += color.r * color.count;
      g += color.g * color.count;
      b += color.b * color.count;
      n += color.count;
    }
    return {
      r: Math.round(r / n),
      g: Math.round(g / n),
      b: Math.round(b / n),
    };
  });
}

function hex(color) {
  const part = (n) => n.toString(16).padStart(2, "0");
  return `#${part(color.r)}${part(color.g)}${part(color.b)}`;
}

function nearest(color, palette) {
  let best = 0;
  let bestDist = Infinity;
  palette.forEach((swatch, index) => {
    const dist = (color.r - swatch.r) ** 2 + (color.g - swatch.g) ** 2 + (color.b - swatch.b) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = index;
    }
  });
  return best;
}

function parseDurations(value, count) {
  if (!value) {
    return Array.from({ length: count }, (_, index) => (index === 0 ? 3000 : 120));
  }
  const parts = value.split(",").map((part) => Number(part.trim()));
  if (parts.some((part) => !Number.isInteger(part) || part <= 0)) {
    fail("--durations needs positive integers");
  }
  if (parts.length === 1) return Array.from({ length: count }, () => parts[0]);
  if (parts.length !== count) fail(`--durations has ${parts.length} values for ${count} frames`);
  return parts;
}

function importFrames(files, options) {
  if (files.length === 0) fail(HELP);
  const maxColors = Number(options.colors);
  if (!Number.isInteger(maxColors) || maxColors < 2 || maxColors > 24) {
    fail("--colors must be an integer from 2 to 24");
  }
  const images = files.map(readPng);
  const prepared = images.map((image) => {
    const alphaMode = usesAlpha(image);
    const bg = alphaMode ? null : cornerBackground(image);
    const cell = options.cell === "auto" ? detectCell(image, alphaMode, bg) : Number(options.cell);
    if (!Number.isInteger(cell) || cell < 1) fail("--cell must be auto or a positive integer");
    return { image, alphaMode, bg, cell };
  });
  const cell = prepared[0].cell;
  if (prepared.some((frame) => frame.cell !== cell && options.cell === "auto")) {
    const sizes = prepared.map((frame) => frame.cell).join(", ");
    fail(`frames disagree on pixel size (${sizes}). Pass --cell explicitly.`);
  }
  const grids = prepared.map((frame) => {
    const cols = Math.floor(frame.image.width / cell);
    const rows = Math.floor(frame.image.height / cell);
    const cells = [];
    for (let y = 0; y < rows; y += 1) {
      const row = [];
      for (let x = 0; x < cols; x += 1) {
        row.push(majority(frame.image, x, y, cell, frame.alphaMode, frame.bg));
      }
      cells.push(row);
    }
    return cells;
  });
  const w = grids[0][0].length;
  const h = grids[0].length;
  if (grids.some((grid) => grid.length !== h || grid[0].length !== w)) {
    fail("frames snapped to different grid sizes");
  }
  const histogram = new Map();
  for (const grid of grids) {
    for (const row of grid) {
      for (const color of row) {
        if (!color) continue;
        const key = `${color.r},${color.g},${color.b}`;
        const found = histogram.get(key);
        if (found) found.count += color.count;
        else histogram.set(key, { ...color });
      }
    }
  }
  const unique = [...histogram.values()];
  const palette = unique.length <= maxColors ? unique.map(({ r, g, b }) => ({ r, g, b })) : medianCut(unique, maxColors);
  const counted = palette.map((swatch) => ({ ...swatch, count: 0 }));
  const indexed = grids.map((grid) =>
    grid.map((row) =>
      row.map((color) => {
        if (!color) return null;
        const index = nearest(color, counted);
        counted[index].count += 1;
        return index;
      }),
    ),
  );
  const order = counted.map((swatch, index) => index).sort((a, b) => counted[b].count - counted[a].count);
  const remap = new Map(order.map((from, to) => [from, to]));
  const durations = parseDurations(options.durations, grids.length);
  return {
    name: path.basename(files[0], path.extname(files[0])),
    cell,
    w,
    h,
    palette: order.map((index) => hex(counted[index])),
    frames: indexed.map((grid, frame) => ({
      dur: durations[frame],
      rows: grid.map((row) =>
        row.map((index) => (index === null ? "." : String.fromCharCode(97 + remap.get(index)))).join(""),
      ),
    })),
  };
}

function main() {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: {
      out: { type: "string", default: "data/sprite.json" },
      colors: { type: "string", default: "24" },
      cell: { type: "string", default: "auto" },
      durations: { type: "string" },
      help: { type: "boolean", default: false },
    },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(HELP);
    return;
  }
  const sprite = importFrames(positionals, values);
  fs.mkdirSync(path.dirname(values.out), { recursive: true });
  fs.writeFileSync(values.out, `${JSON.stringify(sprite, null, 2)}\n`);
  console.log(
    `wrote ${values.out} ${sprite.w}x${sprite.h} cell ${sprite.cell}px ${sprite.palette.length} colours ${sprite.frames.length} frames`,
  );
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invokedDirectly) main();

export { importFrames };
