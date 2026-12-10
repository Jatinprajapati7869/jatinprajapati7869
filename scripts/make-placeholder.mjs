import fs from "node:fs";
import path from "node:path";

const W = 30;
const H = 50;

const INK = {
  X: "#1b2433",
  s: "#f4d5c2",
  S: "#e2b399",
  b: "#ee9aa4",
  h: "#e7fffb",
  i: "#b7e6f6",
  m: "#7eb6e0",
  d: "#4c86c4",
  n: "#2c5c94",
  y: "#3ec0ef",
  p: "#16324d",
  w: "#ffffff",
  r: "#f7f4ee",
  R: "#d9d3c8",
  g: "#e6c34a",
  G: "#a8842a",
  c: "#7ad7f8",
  C: "#2a96be",
  k: "#ccc6e6",
  K: "#8d92bc",
  u: "#c47d7a",
  a: "#d7c39a",
};

function grid() {
  return Array.from({ length: H }, () => Array(W).fill("."));
}

function set(g, x, y, color) {
  if (x >= 0 && y >= 0 && x < W && y < H && color) g[y][x] = color;
}

function fillRect(g, x, y, w, h, color) {
  for (let yy = y; yy < y + h; yy += 1) {
    for (let xx = x; xx < x + w; xx += 1) set(g, xx, yy, color);
  }
}

function fillEllipse(g, cx, cy, rx, ry, color) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x += 1) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) set(g, x, y, color);
    }
  }
}

function outline(g) {
  const add = [];
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (g[y][x] !== ".") continue;
      const hit =
        (x > 0 && g[y][x - 1] !== ".") ||
        (x + 1 < W && g[y][x + 1] !== ".") ||
        (y > 0 && g[y - 1][x] !== ".") ||
        (y + 1 < H && g[y + 1][x] !== ".");
      if (hit) add.push([x, y]);
    }
  }
  for (const [x, y] of add) g[y][x] = "X";
}

function crystal(g, cx, cy) {
  set(g, cx, cy - 2, "g");
  set(g, cx - 1, cy - 1, "g");
  set(g, cx, cy - 1, "c");
  set(g, cx + 1, cy - 1, "g");
  set(g, cx - 2, cy, "g");
  set(g, cx - 1, cy, "c");
  set(g, cx, cy, "C");
  set(g, cx + 1, cy, "c");
  set(g, cx + 2, cy, "g");
  set(g, cx - 1, cy + 1, "g");
  set(g, cx, cy + 1, "c");
  set(g, cx + 1, cy + 1, "g");
  set(g, cx, cy + 2, "g");
}

function eyes(g, mode) {
  const spots = [11, 17];
  for (const x of spots) {
    if (mode === "open") {
      fillRect(g, x, 15, 3, 3, "y");
      set(g, x + 1, 16, "p");
      set(g, x, 15, "w");
      set(g, x, 14, "X");
      set(g, x + 1, 14, "X");
      set(g, x + 2, 14, "X");
    } else if (mode === "half") {
      fillRect(g, x, 16, 3, 2, "y");
      set(g, x + 1, 16, "p");
      set(g, x, 15, "X");
      set(g, x + 1, 15, "X");
      set(g, x + 2, 15, "X");
    } else {
      set(g, x, 16, "X");
      set(g, x + 1, 16, "X");
      set(g, x + 2, 16, "X");
    }
  }
}

function paint(mode) {
  const g = grid();
  fillEllipse(g, 15, 24, 7.2, 14, "m");
  fillEllipse(g, 15, 33, 5.2, 7, "d");
  fillRect(g, 4, 24, 4, 13, "k");
  fillRect(g, 22, 24, 4, 14, "k");
  fillRect(g, 4, 24, 1, 13, "K");
  fillRect(g, 25, 24, 1, 14, "K");
  for (let y = 31; y <= 41; y += 1) {
    const flare = Math.floor((y - 31) / 2);
    fillRect(g, 10 - flare, y, 10 + flare * 2, 1, y > 38 ? "R" : "r");
  }
  fillRect(g, 11, 23, 8, 8, "r");
  fillRect(g, 13, 23, 4, 8, "r");
  fillRect(g, 10, 30, 10, 2, "g");
  fillRect(g, 10, 32, 10, 1, "G");
  fillRect(g, 11, 40, 8, 2, "R");
  fillRect(g, 12, 42, 2, 4, "s");
  fillRect(g, 16, 42, 2, 4, "S");
  fillRect(g, 11, 46, 4, 2, "a");
  fillRect(g, 15, 46, 4, 2, "a");
  set(g, 11, 46, "g");
  set(g, 18, 46, "g");
  fillRect(g, 8, 25, 3, 7, "s");
  fillRect(g, 19, 25, 3, 7, "s");
  fillRect(g, 8, 24, 3, 2, "r");
  fillRect(g, 19, 24, 3, 2, "r");
  set(g, 8, 30, "g");
  set(g, 9, 31, "g");
  set(g, 20, 30, "g");
  set(g, 21, 31, "g");
  fillEllipse(g, 15, 14, 6.2, 6.4, "s");
  fillEllipse(g, 15, 9, 8.2, 6.2, "i");
  fillEllipse(g, 13, 7, 5.5, 3.6, "h");
  fillRect(g, 8, 10, 14, 2, "i");
  fillRect(g, 9, 12, 12, 1, "m");
  fillRect(g, 6, 12, 3, 18, "i");
  fillRect(g, 6, 24, 2, 10, "m");
  fillRect(g, 21, 12, 3, 20, "m");
  fillRect(g, 22, 26, 2, 10, "d");
  set(g, 15, 2, "h");
  set(g, 16, 3, "i");
  set(g, 15, 3, "h");
  set(g, 15, 4, "i");
  fillEllipse(g, 15, 16, 5.1, 4.6, "s");
  set(g, 10, 17, "b");
  set(g, 11, 18, "b");
  set(g, 19, 17, "b");
  set(g, 18, 18, "b");
  set(g, 14, 19, "u");
  set(g, 15, 19, "u");
  eyes(g, mode);
  crystal(g, 15, 27);
  set(g, 9, 23, "g");
  set(g, 10, 24, "G");
  set(g, 20, 23, "g");
  set(g, 19, 24, "G");
  outline(g);
  for (let y = 42; y <= 45; y += 1) {
    set(g, 14, y, ".");
    set(g, 15, y, ".");
  }
  return g;
}

function serialize(frames) {
  const used = [];
  for (const rows of frames) {
    for (const row of rows) {
      for (const ch of row) {
        if (ch !== "." && !used.includes(ch)) used.push(ch);
      }
    }
  }
  if (used.length > 24) {
    throw new Error(`placeholder uses ${used.length} colours`);
  }
  const palette = used.map((ch) => {
    const hex = INK[ch];
    if (!hex) throw new Error(`missing ink ${ch}`);
    return hex;
  });
  const letter = new Map(used.map((ch, index) => [ch, String.fromCharCode(97 + index)]));
  return {
    name: "elfie-placeholder",
    w: W,
    h: H,
    palette,
    frames: frames.map((rows, index) => ({
      dur: [3200, 90, 150, 90][index],
      rows: rows.map((row) => row.map((ch) => (ch === "." ? "." : letter.get(ch))).join("")),
    })),
  };
}

const modes = ["open", "half", "closed", "half"];
const sprite = serialize(modes.map((mode) => paint(mode)));
const out = path.resolve("data/sprite.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(sprite, null, 2)}\n`);
console.log(`wrote ${out} ${sprite.w}x${sprite.h} ${sprite.palette.length} colours ${sprite.frames.length} frames`);
