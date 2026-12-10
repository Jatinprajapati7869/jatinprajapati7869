import opentype from "opentype.js";

export const THEMES = {
  dark: {
    ink: "#f0f6fc",
    muted: "#9aa4b2",
    gold: "#e6c34a",
    sky: "#0c1a2e",
    water: "#123049",
    horizon: "#7eb6d6",
    star: "#e7f4ff",
    starWarm: "#ffe7a3",
    ripple: "#8ec4de",
    frame: "#e6c34a",
    panelStroke: "#24527a",
    moonLit: "#f6f1e4",
    moonShade: "#2c4d73",
    halo: "#f6e7b0",
  },
  light: {
    ink: "#1c2430",
    muted: "#5c6570",
    gold: "#9a7424",
    sky: "#0c1a2e",
    water: "#123049",
    horizon: "#7eb6d6",
    star: "#e7f4ff",
    starWarm: "#ffe7a3",
    ripple: "#8ec4de",
    frame: "#9a7424",
    panelStroke: "#24527a",
    moonLit: "#f6f1e4",
    moonShade: "#2c4d73",
    halo: "#f6e7b0",
  },
};

const fontCache = new Map();

export function loadFont(file) {
  let font = fontCache.get(file);
  if (!font) {
    font = opentype.loadSync(file);
    fontCache.set(file, font);
  }
  return font;
}

export function textWidth(font, text, size) {
  return font.getAdvanceWidth(text, size);
}

export function textPath(font, text, x, y, size, options = {}) {
  const width = font.getAdvanceWidth(text, size);
  let origin = x;
  if (options.anchor === "end") origin = x - width;
  else if (options.anchor === "middle") origin = x - width / 2;
  const path = font.getPath(text, origin, y, size);
  const d = path.toPathData(1);
  const attrs = [];
  if (options.cls) attrs.push(`class="${options.cls}"`);
  if (options.fill) attrs.push(`fill="${options.fill}"`);
  return { width, markup: `<path ${attrs.join(" ")} d="${d}"/>` };
}

export function cellsToPath(cells) {
  const byRow = new Map();
  for (const [x, y] of cells) {
    const row = byRow.get(y);
    if (row) row.push(x);
    else byRow.set(y, [x]);
  }
  let d = "";
  for (const [y, xs] of byRow) {
    xs.sort((a, b) => a - b);
    let start = xs[0];
    let prev = xs[0];
    const flush = (from, to) => {
      const n = to - from + 1;
      d += `M${from} ${y}h${n}v1h-${n}z`;
    };
    for (let i = 1; i < xs.length; i += 1) {
      if (xs[i] === prev + 1) prev = xs[i];
      else {
        flush(start, prev);
        start = xs[i];
        prev = xs[i];
      }
    }
    flush(start, prev);
  }
  return d;
}

function pushCell(map, key, x, y) {
  const list = map.get(key);
  if (list) list.push([x, y]);
  else map.set(key, [[x, y]]);
}

export function spriteLayers(sprite) {
  const frames = sprite.frames;
  const at = (frame, x, y) => {
    const ch = frames[frame].rows[y][x];
    return ch === "." ? null : ch;
  };
  const staticMap = new Map();
  const deltas = frames.map(() => new Map());
  for (let y = 0; y < sprite.h; y += 1) {
    for (let x = 0; x < sprite.w; x += 1) {
      const first = at(0, x, y);
      let same = true;
      for (let i = 1; i < frames.length; i += 1) {
        if (at(i, x, y) !== first) {
          same = false;
          break;
        }
      }
      if (same) {
        if (first) pushCell(staticMap, first, x, y);
      } else {
        for (let i = 0; i < frames.length; i += 1) {
          const ch = at(i, x, y);
          if (ch) pushCell(deltas[i], ch, x, y);
        }
      }
    }
  }
  return { staticMap, deltas };
}

function roundPct(value) {
  return Math.round(value * 1000) / 1000;
}

function frameCss(name, index, frames) {
  const total = frames.reduce((sum, frame) => sum + frame.dur, 0);
  let cursor = 0;
  let start = 0;
  let end = 0;
  for (let i = 0; i < frames.length; i += 1) {
    if (i === index) start = cursor;
    cursor += frames[i].dur;
    if (i === index) end = cursor;
  }
  const a = roundPct((start / total) * 100);
  const b = roundPct((end / total) * 100);
  let framesCss;
  if (a === 0 && b >= 99.999) framesCss = `0%{opacity:1}100%{opacity:1}`;
  else if (a === 0) framesCss = `0%{opacity:1}${b}%{opacity:0}`;
  else if (b >= 99.999) framesCss = `0%{opacity:0}${a}%{opacity:1}`;
  else framesCss = `0%{opacity:0}${a}%{opacity:1}${b}%{opacity:0}`;
  const base = index === 0 ? 1 : 0;
  return `.${name}{opacity:${base};animation:${name} ${total}ms step-end infinite}@keyframes ${name}{${framesCss}}`;
}

function paintMap(map, palette) {
  let body = "";
  for (const [ch, cells] of map) {
    const fill = palette[ch.charCodeAt(0) - 97];
    body += `<path fill="${fill}" d="${cellsToPath(cells)}"/>`;
  }
  return body;
}

export function spriteMarkup(sprite, { x, y, scale, prefix }) {
  const { staticMap, deltas } = spriteLayers(sprite);
  const groups = [`<g>${paintMap(staticMap, sprite.palette)}</g>`];
  const css = [];
  deltas.forEach((map, index) => {
    const body = paintMap(map, sprite.palette);
    if (!body) return;
    const name = `${prefix}${index}`;
    groups.push(`<g class="mv ${name}">${body}</g>`);
    css.push(frameCss(name, index, sprite.frames));
  });
  const markup = `<g transform="translate(${x} ${y}) scale(${scale})" shape-rendering="crispEdges">${groups.join("")}</g>`;
  return { css: css.join(""), markup };
}

export function motionCss(extra) {
  return `${extra}@media (prefers-reduced-motion:reduce){.mv{animation:none}}`;
}

const SYNODIC_DAYS = 29.530588853;
const KNOWN_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14, 0);

export function moonPhase(date) {
  const days = (date.getTime() - KNOWN_NEW_MOON) / 86400000;
  let age = days % SYNODIC_DAYS;
  if (age < 0) age += SYNODIC_DAYS;
  const steps = 48;
  return Math.round((age / SYNODIC_DAYS) * steps) / steps;
}

export function moonLitPath(cx, cy, r, phase) {
  const p = ((phase % 1) + 1) % 1;
  if (p < 1 / 48 || p > 1 - 1 / 48) return "";
  const cos = Math.cos(p * 2 * Math.PI);
  const rx = Math.max(0.8, Math.abs(cos) * r);
  const waxing = p < 0.5;
  const outer = waxing ? 1 : 0;
  const term = waxing ? (cos > 0 ? 0 : 1) : cos > 0 ? 1 : 0;
  return `M${cx} ${cy - r}A${r} ${r} 0 0 ${outer} ${cx} ${cy + r}A${round1(rx)} ${r} 0 0 ${term} ${cx} ${cy - r}Z`;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

export function assertSprite(sprite) {
  if (!sprite || !Array.isArray(sprite.palette) || sprite.palette.length < 1 || sprite.palette.length > 24) {
    throw new Error("sprite palette must hold 1 to 24 colours");
  }
  if (!Number.isInteger(sprite.w) || !Number.isInteger(sprite.h) || sprite.w < 1 || sprite.h < 1) {
    throw new Error("sprite size is invalid");
  }
  if (!Array.isArray(sprite.frames) || sprite.frames.length < 1) {
    throw new Error("sprite needs at least one frame");
  }
  for (const frame of sprite.frames) {
    if (!Number.isInteger(frame.dur) || frame.dur <= 0) throw new Error("frame duration must be a positive integer");
    if (!Array.isArray(frame.rows) || frame.rows.length !== sprite.h) throw new Error("frame height does not match sprite.h");
    for (const row of frame.rows) {
      if (typeof row !== "string" || row.length !== sprite.w) throw new Error("frame width does not match sprite.w");
      for (const ch of row) {
        if (ch === ".") continue;
        const index = ch.charCodeAt(0) - 97;
        if (index < 0 || index >= sprite.palette.length) throw new Error(`pixel '${ch}' is outside the palette`);
      }
    }
  }
}

export function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function svgDocument({ width, height, label, css, body }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(label)}">
<style type="text/css"><![CDATA[${css}]]></style>
${body}
</svg>
`;
}
