// Renders assets/*.svg and README.md from data/config.json, data/stats.json, data/mascots/,
// data/glyphs.json and data/signature.json.
//
// Every piece of the page is drawn three times: wide for light and for dark pages, and one narrow
// version for phones that follows the reader's light/dark setting by itself. (GitHub rewrites
// theme-based <source> rules in a way that drops a width condition, so width and theme can't be
// combined in the README; see `pic` at the bottom.)
//
// Usage: node scripts/render.mjs      (PROFILE_NOW=2026-07-01T20:00:00Z to preview another moment)
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SERIF, KAI, THEMES, STAR, esc, r1, compact, thousands, measure, fit, wrap, trim, sprite, typePath, typeWidth } from './lib.mjs';
import { LILY, lily, BLOSSOM, PETAL_FALL, blossom, RIDGE_CSS, ridge } from './flora.mjs';

const root = new URL('..', import.meta.url);
const readJson = async (p) => JSON.parse(await readFile(new URL(p, root), 'utf8'));
const cfg = await readJson('data/config.json');
const stats = await readJson('data/stats.json');
const signature = await readJson('data/signature.json');
const mascots = { bunny: await readJson('data/mascots/bunny.json'), elfie: await readJson('data/mascots/elfie.json') };
// The GitHub avatar as a data URI, if scripts/fetch.mjs has saved one.
const avatar = await (async () => {
  for (const [ext, type] of [['jpg', 'jpeg'], ['png', 'png']]) {
    try {
      return `data:image/${type};base64,${(await readFile(new URL(`data/avatar.${ext}`, root))).toString('base64')}`;
    } catch { /* try the other format */ }
  }
  return null;
})();

const slug = (full) => full.split('/')[1].toLowerCase().replace(/[^a-z0-9_.-]/g, '-');
const isMine = (repo) => repo.split('/')[0].toLowerCase() === cfg.user.toLowerCase();

// ---------- the moment being drawn ----------
// The page is re-rendered a few times a day, so it can follow the real sky: the moon's phase,
// the season, and whether it is the small hours where the author lives.
const DAY = 864e5;
const NOW = process.env.PROFILE_NOW ? new Date(process.env.PROFILE_NOW) : new Date();
const here = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: cfg.timezone || 'UTC', hour12: false, year: 'numeric', month: 'numeric', hour: 'numeric' })
  .formatToParts(NOW).map((part) => [part.type, Number(part.value)]));
const asleep = here.hour % 24 < 7;
const season = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][here.month - 1];
// 0 = new moon, 0.5 = full; counted from the new moon of 6 January 2000.
const moonPhase = ((((NOW - Date.UTC(2000, 0, 6, 18, 14)) / DAY / 29.530588853) % 1) + 1) % 1;

const loop = (who) => trim((asleep && cfg.mascots[who].night?.length ? cfg.mascots[who].night : cfg.mascots[who].play).flatMap((key) => mascots[who].animations[key]));

// Daily contribution counts from the day the account was created (at most the last year).
const utc = (day) => Date.parse(`${day.slice(0, 10)}T00:00:00Z`);
const calendar = (() => {
  const { start, counts } = stats.contributions;
  const skip = Math.min(Math.max(0, Math.round((utc(stats.joined || start) - utc(start)) / DAY)), counts.length - 1);
  return { first: utc(start) + skip * DAY, days: counts.slice(skip) };
})();
const dateText = (ms, options) => new Date(ms).toLocaleString('en-US', { timeZone: 'UTC', ...options });

// Sentences in the config may mention {repos}, {stars}, {followers}, {prs}, {contributions} and {year}.
const numbers = {
  repos: thousands(stats.publicRepos), stars: compact(stats.ownStars), followers: thousands(stats.followers),
  prs: thousands(stats.mergedPRs), contributions: thousands(calendar.days.reduce((sum, v) => sum + v, 0)), year: here.year,
};
const fill = (sentence) => sentence.replace(/\{(\w+)\}/g, (all, key) => numbers[key] ?? all);

// What I'm on lately: the line written in the config, or else the repo pushed to most recently.
const lately = (() => {
  if (cfg.now.zh || cfg.now.en) return { zh: cfg.now.zh, en: cfg.now.en };
  const repo = stats.latest?.repo?.split('/')[1];
  return repo ? { zh: cfg.now.autoZh.replace('{repo}', repo), en: cfg.now.autoEn.replace('{repo}', repo) } : { zh: '', en: '' };
})();

// ---------- themes ----------
// Wide pieces carry their colours literally. The narrow piece refers to paint servers whose colour
// a media query switches, so one file serves both light and dark; it also paints its own background,
// which keeps it readable if GitHub's theme and the system's disagree.
const PAGE = { light: '#ffffff', dark: '#0d1117' };
const PAINTS = ['text', 'sub', 'muted', 'line', 'accent', 'bg'];
const ADAPTIVE = { ...Object.fromEntries(PAINTS.map((key) => [key, `url(#p-${key})`])), adaptive: true };
const modes = { light: { ...THEMES.light, bg: PAGE.light }, dark: { ...THEMES.dark, bg: PAGE.dark }, narrow: ADAPTIVE };
const adaptiveDefs = () => {
  const rule = (theme) => PAINTS.map((key) => `.s-${key}{stop-color:${modes[theme][key]}}`).join('');
  return '<defs>' + PAINTS.map((key) => `<linearGradient id="p-${key}" gradientUnits="userSpaceOnUse" x1="0" x2="1"><stop class="s-${key}"/></linearGradient>`).join('') + '</defs>' +
    `<style>${rule('light')}.night{display:none}@media (prefers-color-scheme:dark){${rule('dark')}.day{display:none}.night{display:inline}}</style>`;
};
// Something that differs by day and by night: drawn once in a themed file, both ways in an adaptive one.
const dayNight = (mode, day, night) => (mode === 'narrow' ? `<g class="day">${day}</g><g class="night">${night}</g>` : mode === 'dark' ? night : day);
// A gradient stop in the accent colour (a paint server can't be a stop colour, so adaptive files use the class).
const accentStop = (t, offset, opacity) => `<stop offset="${offset}" ${t.adaptive ? 'class="s-accent"' : `stop-color="${t.accent}"`} stop-opacity="${opacity}"/>`;

const svg = (t, w, h, title, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}" font-family="${SERIF}"><title>${esc(title)}</title>` +
  (t.adaptive ? `${adaptiveDefs()}<rect width="${w}" height="${h}" fill="${t.bg}"/>` : '') + `${body}</svg>\n`;

// ---------- text ----------
// `sys` is ordinary text in whatever fonts the reader has; `set` draws the run as outlines in the
// page's own fonts ('latin', 'italic' or 'kai') and falls back to `sys` if a character is missing.
function sys(x, y, str, { size, fill: color, anchor, spacing, italic, family } = {}) {
  const attrs = [
    `x="${r1(x)}" y="${y}" font-size="${size}" fill="${color}"`,
    italic ? 'font-style="italic"' : '',
    family ? `font-family="${family}"` : '',
    anchor ? `text-anchor="${anchor}"` : '',
    spacing ? `letter-spacing="${spacing}"` : '',
  ].filter(Boolean).join(' ');
  return `<text ${attrs}>${str}</text>`;
}
function set(x, y, str, { size, font = 'latin', fill: color, spacing = 0, anchor = 'start', opacity } = {}) {
  const outline = typePath(x, y, str, { size, font, spacing, anchor });
  if (!outline) return sys(x, y, esc(str), { size, fill: color, anchor, spacing, italic: font === 'italic', family: font === 'kai' ? KAI : undefined });
  return `<path fill="${color}"${opacity ? ` opacity="${opacity}"` : ''} d="${outline.d}"/>`;
}
const hairline = (t, x, y, w) => `<rect x="${r1(x)}" y="${y}" width="${r1(w)}" height="1" fill="${t.line}"/>`;
const starIcon = (t, x, y, size, attrs = '') => `<path ${attrs} transform="translate(${r1(x)} ${r1(y)}) scale(${r1(size / 16 * 100) / 100})" fill="${t.accent}" d="${STAR}"/>`;

// ---------- small moving parts, shared by several pieces ----------
// Every animation is a CSS class; `motion` wraps a piece's rules and switches them off for reduced motion.
const motion = (rules, classes) => `${rules}@media (prefers-reduced-motion:reduce){${classes}{animation:none}}`;

// Things arrive softly, one after another: `enter(delay, …)` fades its content in from a few pixels below.
const ENTER = '@keyframes in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}.in{animation:in .9s cubic-bezier(.2,.7,.2,1) both}';
const enter = (delay, inner) => (inner ? `<g class="in" style="animation-delay:${delay}s">${inner}</g>` : '');
// A slow breath: opacity easing between `low` and 1.
const breath = (name, low, seconds) => `@keyframes ${name}{0%,100%{opacity:1}50%{opacity:${low}}}.${name}{animation:${name} ${seconds}s ease-in-out infinite}`;

// Lepus, the hare, as a faint constellation: stars at their rough places, joined by hairlines.
// [x, y] in a unit box; the lines index into the stars.
const LEPUS = {
  stars: [[0.84, 0.14], [0.76, 0.08], [0.70, 0.24], [0.58, 0.34], [0.44, 0.44], [0.54, 0.62], [0.69, 0.52], [0.80, 0.58], [0.31, 0.52], [0.16, 0.64], [0.38, 0.78], [0.22, 0.84]],
  lines: [[0, 2, 1], [2, 3, 4, 5, 6, 3], [6, 7], [4, 8, 9], [5, 10, 11, 9]],
};
function constellation(t, x, y, w, h) {
  const at = ([u, v]) => [r1(x + u * w), r1(y + v * h)];
  const lines = LEPUS.lines.map((line) => `M${line.map((i) => at(LEPUS.stars[i]).join(' ')).join('L')}`).join('');
  return `<path class="cn" d="${lines}" fill="none" stroke="${t.text}" stroke-width="0.7"/>` +
    LEPUS.stars.map((star, i) => { const [sx, sy] = at(star); return `<rect class="st" style="animation-delay:${-i * 0.5}s" x="${sx - 1}" y="${sy - 1}" width="2" height="2" fill="${t.text}"/>`; }).join('');
}

// A small boat far out on the water, drifting; at night it carries a lamp.
function boat(t, x, horizon, night) {
  const s = 1.5, rows = ['..#..', '.##..', '###..', '#####', '.###.'];
  const hull = rows.map((row, j) => [...row].map((ch, i) => (ch === '#' ? `<rect x="${i * s}" y="${(j - 5) * s}" width="${s}" height="${s}"/>` : '')).join('')).join('');
  return `<g transform="translate(${x} ${horizon})"><g class="bo"><g class="bb" fill="${night ? t.text : t.accent}" opacity="${night ? 0.45 : 0.55}">${hull}</g>` +
    (night ? `<rect class="tw" x="${2 * s}" y="${-6.2 * s}" width="${s}" height="${s}" fill="#ffd76a"/>` : '') + '</g></g>';
}

// Reflections on water: a few strokes, shorter and fainter with depth, slowly breathing.
const RIPPLE = '@keyframes rp{0%,100%{transform:scaleX(1)}50%{transform:scaleX(.78)}}.rp{transform-box:fill-box;transform-origin:center;animation:rp 5s ease-in-out infinite}';
const ripples = (t, cx, y, widths) => widths.map((w, i) =>
  `<rect class="rp" style="animation-delay:${-i * 0.9}s" x="${r1(cx - w / 2)}" y="${y + i * 8}" width="${w}" height="1.5" rx="0.75" fill="${t.accent}" opacity="${[0.55, 0.38, 0.24, 0.13][i]}"/>`).join('');

// A four-point sparkle that twinkles; `low` is how dim it gets.
const twinkle = (low) => `@keyframes tw{0%,100%{opacity:${low}}50%{opacity:1}}.tw{animation:tw 3.6s ease-in-out infinite}`;
const sparkle = (t, x, y, r, delay = 0) =>
  `<path class="tw" style="animation-delay:${-delay}s" transform="translate(${x} ${y})" d="M0 ${-r}Q0 0 ${r} 0Q0 0 0 ${r}Q0 0 ${-r} 0Q0 0 0 ${-r}Z" fill="${t.accent}"/>`;

// A rule that reads as water: a shallow wave drifting sideways, clipped to its span.
const WATER = '@keyframes wl{to{transform:translateX(28px)}}.wl{animation:wl 7s linear infinite}';
function waterline(t, x, y, w) {
  const length = 28;
  let d = `M${r1(x - length)} ${y}`;
  for (let k = 0; k < Math.ceil(w / length) + 2; k++) d += `q${length / 4} -3 ${length / 2} 0t${length / 2} 0`;
  return `<clipPath id="span"><rect x="${r1(x)}" y="${y - 6}" width="${r1(w)}" height="12"/></clipPath>` +
    `<g clip-path="url(#span)"><path class="wl" d="${d}" fill="none" stroke="${t.accent}" stroke-width="1.2" opacity="0.5"/></g>`;
}

// The moon at tonight's phase: a faint disc, the lit part over it, and a slow halo.
function moon(t, cx, cy, radius) {
  const c = Math.cos(2 * Math.PI * moonPhase), waxing = moonPhase < 0.5;
  // The lit limb is on the right while waxing; the terminator is half an ellipse that bulges
  // toward the limb for a crescent and away from it for a gibbous moon.
  const limb = waxing ? 1 : 0, terminator = (c > 0) === waxing ? 0 : 1;
  const lit = `M${cx} ${cy - radius}A${radius} ${radius} 0 0 ${limb} ${cx} ${cy + radius}A${r1(Math.max(0.1, Math.abs(c) * radius))} ${radius} 0 0 ${terminator} ${cx} ${cy - radius}Z`;
  return `<circle class="ha" cx="${cx}" cy="${cy}" r="${r1(radius * 1.65)}" fill="none" stroke="${t.text}" stroke-width="1"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${t.text}" opacity="0.1"/>` +
    `<path d="${lit}" fill="${t.text}" opacity="0.92"/>`;
}

// What falls through the sky this season: snow, petals or leaves; on summer nights, fireflies.
// `night` picks the colours that show on a dark page.
function weather(t, night, { x0, x1, y0, y1, count }) {
  // A small fixed pseudo-random sequence, so the scatter is the same on every render.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const shape = {
    winter: () => `<rect width="2.6" height="2.6" fill="${night ? t.text : t.accent}" opacity="${night ? 0.85 : 0.5}"/>`,
    spring: () => `<ellipse rx="3.2" ry="1.9" transform="rotate(${Math.round(random() * 180)})" fill="#f3a9c4" opacity="0.85"/>`,
    autumn: () => `<path d="M0 -4Q3.4 -1 0 4Q-3.4 -1 0 -4Z" transform="rotate(${Math.round(random() * 180)})" fill="#e2994d" opacity="0.85"/>`,
    summer: () => (night ? '<circle r="1.7" fill="#ffd76a"/>' : ''),
  }[season];
  let out = '';
  for (let i = 0; i < count; i++) {
    const x = Math.round(x0 + random() * (x1 - x0));
    const one = shape();
    if (!one) continue;
    out += season === 'summer'
      ? `<g transform="translate(${x} ${Math.round(y0 + 0.45 * (y1 - y0) + random() * 0.5 * (y1 - y0))})"><g class="tw" style="animation-delay:${-r1(random() * 4)}s"><g class="sway" style="animation-delay:${-r1(random() * 6)}s">${one}</g></g></g>`
      : `<g transform="translate(${x} ${y0})"><g class="fall" style="animation-duration:${r1(10 + random() * 9)}s;animation-delay:${-r1(random() * 18)}s"><g class="sway" style="animation-delay:${-r1(random() * 6)}s">${one}</g></g></g>`;
  }
  return out;
}
const weatherCss = (fall) =>
  `@keyframes fall{0%{transform:translateY(-12px);opacity:0}7%{opacity:1}86%{opacity:1}100%{transform:translateY(${fall}px);opacity:0}}.fall{animation:fall 14s linear infinite}` +
  '@keyframes sway{0%,100%{transform:translateX(-7px)}50%{transform:translateX(7px)}}.sway{animation:sway 5s ease-in-out infinite}';

// ---------- the cover ----------
// Avatar, name and tagline on the left; on the right the two mascots at the water's edge, under a
// sun by day and the moon by night. Below the horizon: the motto, what I'm on lately, and the stars.
function hero(t, mode) {
  const narrow = mode === 'narrow';
  const g = narrow
    ? { w: 420, pad: 10, face: [34, 42, 22], name: [68, 58, 54], zh: [96, 18.5, 1], en: [119, 14.5], site: [142, 14.5], horizon: 276, girl: 132, whale: 2.25, gap: 8, moon: [84, 178, 15], sunR: 24,
        stars: [[16, 160, 2], [30, 238, 2], [176, 250, 2], [132, 232, 2]], clouds: [[146, 148, 3], [22, 208, 2.5]], shoot: [250, 138, -90, 36],
        cetus: [138, 136, 112, 76], boat: 150, drift: 26, birds: [[226, 172, 0.8], [240, 180, 0.6]],
        sky: { x0: 0, x1: 420, y0: 128, count: 9 }, girlRipples: [104, 62], whaleRipples: [56, 30], sunRipples: [34, 18], moonRipples: [26, 14] }
    : { w: 900, pad: 0, face: [42, 72, 32], name: [94, 98, 78], zh: [154, 23, 2], en: [181, 17], site: [208, 17], horizon: 236, girl: 172, whale: 3, gap: 14, moon: [548, 74, 19], sunR: 30,
        stars: [[604, 36, 2], [628, 112, 2], [672, 70, 3], [706, 28, 2], [588, 150, 2], [650, 148, 2], [352, 22, 2]], clouds: [[404, 78, 4], [606, 36, 3]], shoot: [560, 10, -120, 48],
        cetus: [398, 20, 134, 100], boat: 352, drift: 44, birds: [[500, 118, 1], [518, 128, 0.75]],
        sky: { x0: 310, x1: 900, y0: 0, count: 13 }, girlRipples: [150, 104, 62, 28], whaleRipples: [84, 56, 34, 16], sunRipples: [44, 24], moonRipples: [34, 18] };
  // With a photograph above it (see `portrait`), the name and taglines move onto the photograph
  // and this piece is only the strip of sea: the same scene under a lower sky.
  const P = Boolean(portraitData);
  if (P) Object.assign(g, narrow
    ? { horizon: 146, moon: [84, 48, 15], stars: [[16, 30, 2], [30, 108, 2], [176, 120, 2], [132, 102, 2]], clouds: [[146, 18, 3], [22, 78, 2.5]], shoot: [250, 10, -90, 36],
        cetus: [138, 8, 112, 76], birds: [[226, 42, 0.8], [240, 50, 0.6]], sky: { x0: 0, x1: 420, y0: 0, count: 9 } }
    : { horizon: 184, girl: 164, moon: [548, 62, 18], stars: [[604, 20, 2], [628, 88, 2], [672, 50, 3], [706, 14, 2], [588, 118, 2], [650, 116, 2], [436, 30, 2]], clouds: [[404, 56, 4], [606, 22, 3]],
        shoot: [560, 8, -120, 48], cetus: [398, 12, 120, 90], birds: [[500, 88, 1], [518, 98, 0.75]], sky: { x0: 340, x1: 900, y0: 0, count: 13 } });
  const { w: W, pad, horizon } = g;
  const site = cfg.site?.label;

  const girlFrames = loop('elfie'), whaleFrames = loop('bunny');
  const gs = g.girl / girlFrames[0].rows.length, ws = g.whale;
  const girlW = girlFrames[0].rows[0].length * gs, whaleW = whaleFrames[0].rows[0].length * ws;
  const girlX = W - pad - 4 - girlW, whaleX = girlX - g.gap - whaleW;
  const girl = sprite(mascots.elfie.palette, girlFrames, { x: girlX, y: horizon - g.girl, s: gs, id: 'g' });
  const whale = sprite(mascots.bunny.palette, whaleFrames, { x: whaleX, y: horizon - whaleFrames[0].rows.length * ws, s: ws, id: 'w' });

  // By day: the sun half-risen, glowing slowly inside a ring of rays; two clouds; a boat far out.
  // By night: the moon at its real phase and its light on the water, the whale's own constellation
  // among the stars, the boat's lamp, and now and then a shooting star.
  const sunX = narrow ? pad + 76 : whaleX - 96;
  const cloud = ([x, y, s], delay) =>
    `<g class="cl" style="animation-delay:${-delay}s" fill="${t.accent}" opacity="0.16">` +
    [[3, 0, 4], [1, 1, 8], [0, 2, 11]].map(([cx, cy, cw]) => `<rect x="${x + cx * s}" y="${y + cy * s}" width="${cw * s}" height="${s}"/>`).join('') + '</g>';
  const day =
    `<g clip-path="url(#above)"><circle class="ry" cx="${r1(sunX)}" cy="${horizon}" r="${g.sunR + 12}" fill="none" stroke="${t.accent}" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="1 10" opacity="0.6"/></g>` +
    `<g clip-path="url(#above)"><circle class="gw" cx="${r1(sunX)}" cy="${horizon}" r="${g.sunR + 5}" fill="none" stroke="${t.accent}" stroke-width="5"/></g>` +
    `<path d="M${r1(sunX - g.sunR)} ${horizon}a${g.sunR} ${g.sunR} 0 0 1 ${g.sunR * 2} 0" fill="none" stroke="${t.accent}" stroke-width="1.5" opacity="0.65"/>` +
    g.clouds.map((c, i) => cloud(c, i * 9)).join('') +
    // two gulls, far off
    `<g class="bd" fill="none" stroke="${t.accent}" stroke-width="1.1" stroke-linecap="round" opacity="0.55">` +
    g.birds.map(([x, y, s], i) => `<g transform="translate(${x} ${y}) scale(${s})"><path class="fp" style="animation-delay:${-i * 0.4}s" d="M-5 0q2.5 -3 5 0q2.5 -3 5 0"/></g>`).join('') + '</g>' +
    boat(t, g.boat, horizon, false);
  const night =
    moon(t, ...g.moon) +
    constellation(t, ...g.cetus) +
    g.stars.map(([x, y, s], i) => `<rect class="st" style="animation-delay:${-i * 0.7}s" x="${x}" y="${y}" width="${s}" height="${s}" fill="${t.text}"/>`).join('') +
    `<path class="sh" d="M${g.shoot[0]} ${g.shoot[1]}l-30 12" fill="none" stroke="${t.text}" stroke-width="1.5" stroke-linecap="round"/>` +
    boat(t, g.boat, horizon, true);
  const sky = { ...g.sky, y1: horizon };

  // The avatar sits before the name as a round portrait, inside a thin ring and a slow ring of dots.
  const [faceX, faceY, faceR] = g.face;
  const portrait = avatar
    ? `<clipPath id="face"><circle cx="${faceX}" cy="${faceY}" r="${faceR}"/></clipPath>` +
      `<image href="${avatar}" x="${faceX - faceR}" y="${faceY - faceR}" width="${faceR * 2}" height="${faceR * 2}" clip-path="url(#face)" preserveAspectRatio="xMidYMid slice"/>` +
      `<circle cx="${faceX}" cy="${faceY}" r="${faceR + 2.5}" fill="none" stroke="${t.accent}" stroke-width="1.5" opacity="0.75"/>` +
      `<circle class="ry" cx="${faceX}" cy="${faceY}" r="${faceR + 7.5}" fill="none" stroke="${t.accent}" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="1 8" opacity="0.55"/>`
    : '';
  const [nameX0, nameY, nameSize] = g.name;
  const nameX = avatar ? nameX0 : pad;
  const nameW = typeWidth(cfg.name, { size: nameSize, font: 'italic' });

  const css = motion(
    RIPPLE + twinkle(0.25) + weatherCss(horizon - sky.y0 + 12) +
    '@keyframes st{0%,100%{opacity:.2}50%{opacity:.95}}.st{animation:st 4.2s ease-in-out infinite}' +
    '@keyframes ha{0%,100%{opacity:.05}50%{opacity:.22}}.ha{animation:ha 6s ease-in-out infinite}' +
    `@keyframes sh{0%{opacity:0;transform:translate(0,0)}2%{opacity:1}9%,100%{opacity:0;transform:translate(${g.shoot[2]}px,${g.shoot[3]}px)}}.sh{opacity:0;animation:sh 11s ease-in 3s infinite}` +
    '@keyframes ry{to{transform:rotate(360deg)}}.ry{transform-box:fill-box;transform-origin:center;animation:ry 80s linear infinite}' +
    '@keyframes cl{0%,100%{transform:translateX(0)}50%{transform:translateX(44px)}}.cl{animation:cl 28s ease-in-out infinite}' +
    '@keyframes dr{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}.dr{animation:dr 1.6s .5s ease-out both}' +
    ENTER + breath('dot', 0.4, 4.8) +
    // the horizon is drawn from the left, and every so often a glint of light runs along it
    '@keyframes hz{from{transform:scaleX(0)}to{transform:scaleX(1)}}.hz{transform-origin:0 0;animation:hz 1.5s .2s cubic-bezier(.3,.7,.2,1) both}' +
    `@keyframes gl{0%{transform:translateX(-90px);opacity:0}6%{opacity:1}40%{opacity:1}48%,100%{transform:translateX(${W}px);opacity:0}}.gl{animation:gl 13s ease-in-out 2s infinite both}` +
    '@keyframes gw{0%,100%{opacity:.04}50%{opacity:.2}}.gw{animation:gw 7s ease-in-out infinite}' +
    '@keyframes cn{0%,100%{opacity:.08}50%{opacity:.3}}.cn{animation:cn 9s ease-in-out infinite}' +
    `@keyframes bo{0%,100%{transform:translateX(0)}50%{transform:translateX(${g.drift}px)}}.bo{animation:bo 64s ease-in-out infinite}` +
    '@keyframes bb{0%,100%{transform:translateY(0)}50%{transform:translateY(-1px)}}.bb{animation:bb 3.4s ease-in-out infinite}' +
    '@keyframes bd{0%,100%{transform:translate(0,0)}50%{transform:translate(46px,-9px)}}.bd{animation:bd 46s ease-in-out infinite}' +
    '@keyframes fp{0%,100%{transform:scaleY(1)}50%{transform:scaleY(.25)}}.fp{transform-origin:0 0;animation:fp 1.4s ease-in-out infinite}',
    '.rp,.tw,.fall,.sway,.st,.ha,.sh,.ry,.cl,.dr,.in,.dot,.hz,.gl,.gw,.cn,.bo,.bb,.bd,.fp');

  // Below the horizon.
  const mottoSize = narrow ? 23 : 27;
  // Under a photograph, a wide strip keeps its words in the empty sky on the left instead.
  const aloft = P && !narrow;
  const mottoY = aloft ? 62 : horizon + (narrow ? 48 : 50);
  const mottoW = typeWidth(cfg.motto.text, { size: mottoSize, font: 'italic' });
  const starCount = thousands(stats.ownStars);
  const below = aloft
    ? [
      lately.zh ? sys(1, mottoY + 31, esc(lately.zh), { size: 14.5, fill: t.muted, family: KAI }) : '',
      lately.en ? sys(1, mottoY + 51, esc(lately.en), { size: 12.5, fill: t.muted, italic: true }) : '',
      starIcon(t, 0, mottoY + 73, 17, 'class="tw"'),
      set(24, mottoY + 88, starCount, { size: 24, fill: t.text }),
      sys(32 + typeWidth(starCount, { size: 24 }), mottoY + 88, esc(cfg.stars.caption), { size: 12.5, fill: t.muted, italic: true }),
    ]
    : narrow
    ? [
      starIcon(t, pad, mottoY + 22, 17, 'class="tw"'),
      set(pad + 24, mottoY + 37, starCount, { size: 24, fill: t.text }),
      sys(pad + 32 + typeWidth(starCount, { size: 24 }), mottoY + 37, esc(cfg.stars.caption), { size: 12.5, fill: t.muted, italic: true }),
      lately.zh ? sys(pad, mottoY + 66, esc(lately.zh), { size: 14, fill: t.muted, family: KAI }) : '',
      lately.en ? sys(pad, mottoY + 85, esc(lately.en), { size: 12, fill: t.muted, italic: true }) : '',
    ]
    : [
      lately.zh ? sys(1, horizon + 82, esc(lately.zh), { size: 14.5, fill: t.muted, family: KAI }) : '',
      lately.en ? sys(1, horizon + 102, esc(lately.en), { size: 12.5, fill: t.muted, italic: true }) : '',
      set(W - 30, horizon + 96, starCount, { size: 36, fill: t.text, anchor: 'end' }),
      starIcon(t, W - 23, horizon + 71, 22, 'class="tw"'),
      sys(W, horizon + 117, esc(cfg.stars.caption), { size: 12.5, fill: t.muted, italic: true, anchor: 'end' }),
    ];

  const body = [
    `<style>${girl.css}${whale.css}${css}</style>`,
    `<clipPath id="above"><rect x="0" y="0" width="${W}" height="${horizon}"/></clipPath>`,
    `<defs><linearGradient id="glint">${accentStop(t, 0, 0)}${accentStop(t, 0.5, 0.95)}${accentStop(t, 1, 0)}</linearGradient></defs>`,
    // The page assembles itself in a quiet order: name, taglines, the scene, then what lies below.
    enter(0.9, dayNight(mode, day, night)),
    ...(P ? [] : [
    enter(0, portrait +
      set(nameX, nameY, cfg.name, { size: nameSize, font: 'italic', fill: t.text }) +
      `<g class="dot">${set(nameX + nameW + 1, nameY, '.', { size: nameSize, fill: t.accent })}</g>`),
    // A pen stroke under the name that draws itself once.
    `<path class="dr" pathLength="1" d="M${nameX} ${nameY + 17}c${r1(nameW * 0.19)} -7 ${r1(nameW * 0.38)} 5 ${r1(nameW * 0.58)} -2s${r1(nameW * 0.28)} -5 ${r1(nameW * 0.44)} 1" fill="none" stroke="${t.accent}" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="1 1.2" opacity="0.7"/>`,
    enter(0.3, set(pad + 1, g.zh[0], cfg.taglineZh, { size: g.zh[1], font: 'kai', fill: t.text, spacing: g.zh[2] })),
    enter(0.5, set(pad + 1, g.en[0], cfg.taglineEn, { size: g.en[1], font: 'italic', fill: t.muted })),
    // Where the rest lives. The README makes the whole picture a link to it.
    site ? enter(0.65, set(pad + 1, g.site[0], site, { size: g.site[1], font: 'italic', fill: t.accent }) +
      `<path transform="translate(${r1(pad + 1 + typeWidth(site, { size: g.site[1], font: 'italic' }) + 6)} ${g.site[0] - 2})" d="M0 0L6 -6M1.6 -6H6V-1.6" fill="none" stroke="${t.accent}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`) : '',
    ]),
    enter(0.7, girl.svg + whale.svg),
    `<g clip-path="url(#above)">${dayNight(mode, weather(t, false, sky), weather(t, true, sky))}</g>`,
    `<g class="hz">${hairline(t, pad, horizon, W - pad * 2)}</g>`,
    `<rect class="gl" x="0" y="${horizon - 0.5}" width="90" height="2" fill="url(#glint)"/>`,
    enter(1.1, ripples(t, whaleX + whaleW / 2, horizon + 9, g.whaleRipples) +
      ripples(t, girlX + girlW / 2, horizon + 9, g.girlRipples) +
      dayNight(mode, ripples(t, sunX, horizon + 9, g.sunRipples), ripples(t, g.moon[0], horizon + 9, g.moonRipples))),
    enter(1.2, set(pad, mottoY, cfg.motto.text, { size: mottoSize, font: 'italic', fill: t.text }) +
      // a small diamond sets the motto apart from its reading
      (cfg.motto.zh
        ? `<path class="tw" transform="translate(${r1(pad + mottoW + 13)} ${mottoY - mottoSize * 0.27}) rotate(45)" d="M-2.2 -2.2h4.4v4.4h-4.4z" fill="${t.accent}"/>` +
          set(pad + mottoW + 26, mottoY, cfg.motto.zh, { size: narrow ? 16 : 18, font: 'kai', fill: t.sub })
        : '')),
    enter(1.5, below.join('')),
  ];
  return svg(t, W, horizon + (narrow ? 148 : aloft ? 46 : 130), `${cfg.name} — ${cfg.taglineZh} ${cfg.motto.text} ${starCount} ${cfg.stars.caption}`, body.join(''));
}

// ---------- section title ----------
// In two voices; a waterline runs off to the right and ends in three sparkles, small, large, small.
// The water line ends in three sparkles, or in a cut-paper flower from chimneys.ai: a water lily
// afloat on the line, or a branch of cherry blossom reaching in over it (`deco`).
function label(t, mode, zh, en, deco) {
  const narrow = mode === 'narrow';
  const W = narrow ? 420 : 900, pad = narrow ? 10 : 0;
  const zhSize = narrow ? 18.5 : 21, spacing = narrow ? 4 : 6;
  const enX = pad + typeWidth(zh, { size: zhSize, font: 'kai', spacing }) + 14;
  const lineX = enX + typeWidth(en, { size: narrow ? 14.5 : 16, font: 'italic' }) + 16;
  const y = narrow ? 42 : 52, big = narrow ? 6 : 7;
  const flora = (draw) => dayNight(mode, draw(false), draw(true));
  let lineEnd = W - pad - 40;
  let tail = sparkle(t, W - pad - 30, y - 3, 2.6, 1.2) + sparkle(t, W - pad - 17, y - 7, big, 0) + sparkle(t, W - pad - 4, y - 2, 3.2, 2.4);
  if (deco === 'lily') {
    const k = narrow ? 0.29 : 0.37;
    lineEnd = W - pad;
    tail = `<g transform="translate(${r1(W - pad - LILY.width * k)} ${r1(y - 6 - LILY.water * k)}) scale(${k})">${flora(lily)}</g>`;
  } else if (deco === 'blossom') {
    const k = narrow ? 0.21 : 0.28;
    lineEnd = W - pad;
    tail = `<g transform="translate(${r1(W - pad - BLOSSOM.width * k)} 0) scale(${k})">${flora(blossom)}</g>`;
  }
  const body = [
    `<style>${motion(WATER + twinkle(0.2) + ENTER + (deco === 'blossom' ? PETAL_FALL : ''), '.wl,.tw,.in,.pf')}</style>`,
    enter(0, set(pad, y, zh, { size: zhSize, font: 'kai', fill: t.text, spacing })),
    enter(0.15, set(enX, y, en, { size: narrow ? 14.5 : 16, font: 'italic', fill: t.muted })),
    enter(0.3, waterline(t, lineX, y - 6, lineEnd - lineX)),
    enter(0.5, tail),
  ];
  return svg(t, W, narrow ? 60 : 74, `${zh} · ${en}`, body.join(''));
}

// ---------- photographs ----------
// Embedded (an SVG shown as an image can't load anything from outside itself), and never cropped:
// the rows the config names are justified like a contact sheet. Every photograph keeps its own
// proportions, the ones in a row share a height, and each row runs the full width.
const embed = async (file) => `data:image/jpeg;base64,${(await readFile(new URL(`data/photos/${file}`, root))).toString('base64')}`;
const photoData = await Promise.all((cfg.photos?.items ?? []).map(async (p) => ({ ...p, uri: await embed(p.file) })));
const portraitData = cfg.portrait ? { ...cfg.portrait, uri: await embed(cfg.portrait.file) } : null;
// Brush strokes for the portrait's arrival, made from the photograph by tools/portrait-strokes.mjs
// in the chimneys-ai repository; without the file the photograph simply fades in.
const strokes = portraitData ? await readJson('data/portrait-strokes.json').catch(() => null) : null;
// The first picture, when the config names one: the name and taglines set as they always were,
// and beside them (under them when narrow) a photograph of me, whole, mounted like a print:
// a hairline frame a little way off the picture, drawn once, and a caption under its corner.
// Nothing is set on the photograph itself. The strip of sea from `hero` follows.
function portrait(t, mode) {
  const narrow = mode === 'narrow';
  const W = narrow ? 420 : 900, pad = narrow ? 10 : 0;
  const p = portraitData, site = cfg.site?.label, mat = narrow ? 5 : 6;
  // the frame's box; the photograph sits inside it by `mat` on every side
  const frameW = narrow ? W - pad * 2 : 500, frameX = W - pad - frameW;
  const picW = frameW - mat * 2, picH = (picW * p.h) / p.w, frameH = picH + mat * 2;
  const frameY = narrow ? 162 : 16;
  const [nameY, nameSize] = narrow ? [58, 54] : [Math.round(frameY + frameH / 2 - 14), 78];
  const nameW = typeWidth(cfg.name, { size: nameSize, font: 'italic' });
  const lines = narrow ? { zh: [38, 18.5, 1], en: [61, 14.5], site: [84, 14.5] } : { zh: [56, 20.5, 1.5], en: [83, 17], site: [110, 17] };
  const pic = `x="${r1(frameX + mat)}" y="${r1(frameY + mat)}" width="${r1(picW)}" height="${r1(picH)}"`;
  const capY = Math.round(frameY + frameH) + (narrow ? 19 : 21);
  const midX = frameX + frameW / 2, midY = frameY + frameH / 2;
  // The strokes, a few at a time. A soft wash goes down first (blurred, so it reads as paint laid
  // in, not as separate marks); each pass after it is finer and less soft than the last, down to
  // small crisp touches that only go where the picture has an edge. The passes overlap: the next
  // one begins while the one before is still going on, so the picture sharpens by degrees and
  // never all at once. A step's strokes share a width, a shade broader or narrower than the pass's own.
  // The last two passes, the small strokes and the touches, are given the longest: that is where
  // the picture comes into its own.
  const START = [0.3, 0.7, 1.3, 2.0, 2.8, 3.7, 4.9], SPAN = [0.7, 1.0, 1.2, 1.4, 1.7, 2.5, 2.2], STEPS = [9, 15, 20, 26, 36, 56, 40];
  let paint = '', painted = 0.3;
  if (strokes) {
    const k = picW / strokes.w, edge = 24;
    const region = `filterUnits="userSpaceOnUse" x="${-edge}" y="${-edge}" width="${strokes.w + edge * 2}" height="${strokes.h + edge * 2}"`;
    // Oil paint, in one filter over everything painted. The strokes' edges are pushed about a
    // little, so none is a clean capsule. Then the paint is given body: its own lights and darks,
    // together with a grain drawn out along the way the brush mostly goes, are read as the height
    // of the paint and lit from the upper left, which leaves ridges where one stroke lies over
    // another and bristle marks along each.
    const oil = `<filter id="oil" ${region} color-interpolation-filters="sRGB">` +
      '<feTurbulence type="fractalNoise" baseFrequency="0.03 0.05" numOctaves="1" seed="7" result="wob"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="wob" scale="5" xChannelSelector="R" yChannelSelector="G" result="pt"/>' +
      '<feTurbulence type="fractalNoise" baseFrequency="0.016 0.3" numOctaves="2" seed="3" result="grain"/>' +
      '<feColorMatrix in="grain" type="luminanceToAlpha" result="grainH"/>' +
      '<feColorMatrix in="pt" type="luminanceToAlpha" result="ptH"/>' +
      '<feComposite in="ptH" in2="grainH" operator="arithmetic" k1="0" k2="0.78" k3="0.22" k4="0" result="h0"/>' +
      '<feGaussianBlur in="h0" stdDeviation="1.3" result="h"/>' +
      '<feDiffuseLighting in="h" surfaceScale="3.6" diffuseConstant="1.17" lighting-color="#fff" result="shade"><feDistantLight azimuth="225" elevation="58"/></feDiffuseLighting>' +
      '<feSpecularLighting in="h" surfaceScale="4" specularConstant="0.3" specularExponent="24" lighting-color="#fff6ec" result="shine"><feDistantLight azimuth="225" elevation="50"/></feSpecularLighting>' +
      '<feComposite in="pt" in2="shade" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="lit"/>' +
      '<feComposite in="shine" in2="lit" operator="arithmetic" k1="0" k2="0.55" k3="1" k4="0" result="wet"/>' +
      '<feComposite in="wet" in2="pt" operator="in"/></filter>';
    paint = oil + strokes.passes.map((pass, i) => (pass.soft ? `<filter id="ws${i}" ${region}><feGaussianBlur stdDeviation="${pass.soft}"/></filter>` : '')).join('') +
      `<g transform="translate(${r1(frameX + mat)} ${r1(frameY + mat)}) scale(${Math.round(k * 1e4) / 1e4})"><g filter="url(#oil)" fill="none" stroke-linecap="round">` +
      // the canvas is toned first, as a painter would, so no bare patch shows through at the end
      (strokes.ground ? `<rect class="gd" x="${-edge}" y="${-edge}" width="${strokes.w + edge * 2}" height="${strokes.h + edge * 2}" fill="#${strokes.ground}"/>` : '');
    strokes.passes.forEach((pass, i) => {
      const last = START.length - 1, start = START[Math.min(i, last)], span = SPAN[Math.min(i, last)], steps = STEPS[Math.min(i, last)];
      const list = pass.strokes, per = Math.ceil(list.length / steps);
      if (pass.soft) paint += `<g filter="url(#ws${i})">`;
      for (let s = 0; s * per < list.length; s++) {
        const width = Math.round(pass.width * (0.82 + 0.36 * ((s * 7) % 10) / 9) * 10) / 10;
        // broad strokes come up slowly, small ones quickly
        paint += `<g class="bs" stroke-width="${width}" style="animation-delay:${Math.round((start + (span * s) / steps) * 100) / 100}s${pass.width > 10 ? ';animation-duration:.6s' : ''}">` +
          list.slice(s * per, (s + 1) * per).map(([x, y, dx, dy, c]) => `<path d="M${x} ${y}l${dx} ${dy}" stroke="#${c}"/>`).join('') + '</g>';
      }
      if (pass.soft) paint += '</g>';
      painted = Math.max(painted, start + span);
    });
    paint += '</g></g>';
  }
  const css = motion(
    '@keyframes dr{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}.dr{animation:dr 1.6s .5s ease-out both}' +
    '@keyframes fm{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}.fm{animation:fm 6.4s .4s cubic-bezier(.4,.1,.2,1) both}' +
    ENTER + breath('dot', 0.4, 4.8) +
    // The photograph arrives the way it does on chimneys.ai: painted first, in short strokes that
    // take their colours from it, broad ones and then finer; then the painting gives way to the
    // photograph out of focus, and that to the photograph. An image can't run a script, so the
    // strokes were worked out beforehand (data/portrait-strokes.json) and are switched on in turn.
    // The finished painting is left a moment to be looked at before it goes.
    `@keyframes on{from{opacity:0}to{opacity:1}}.bs{animation:on .3s ease-out both}.gd{animation:on 1s .25s ease-out both}.b1{animation:on .8s ${r1(painted + 0.5)}s ease-in-out both}.b2{animation:on 1.2s ${r1(painted + 1)}s ease-in-out both}`,
    '.dr,.fm,.in,.dot,.bs,.gd,.b1,.b2');
  const body = [
    `<style>${css}</style>`,
    enter(0, set(pad, nameY, cfg.name, { size: nameSize, font: 'italic', fill: t.text }) +
      `<g class="dot">${set(pad + nameW + 1, nameY, '.', { size: nameSize, fill: t.accent })}</g>`),
    `<path class="dr" pathLength="1" d="M${pad} ${nameY + (narrow ? 13 : 17)}c${r1(nameW * 0.19)} -7 ${r1(nameW * 0.38)} 5 ${r1(nameW * 0.58)} -2s${r1(nameW * 0.28)} -5 ${r1(nameW * 0.44)} 1" fill="none" stroke="${t.accent}" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="1 1.2" opacity="0.7"/>`,
    enter(0.3, set(pad + 1, nameY + lines.zh[0], cfg.taglineZh, { size: lines.zh[1], font: 'kai', fill: t.text, spacing: lines.zh[2] })),
    enter(0.5, set(pad + 1, nameY + lines.en[0], cfg.taglineEn, { size: lines.en[1], font: 'italic', fill: t.muted })),
    site ? enter(0.65, set(pad + 1, nameY + lines.site[0], site, { size: lines.site[1], font: 'italic', fill: t.accent }) +
      `<path transform="translate(${r1(pad + 1 + typeWidth(site, { size: lines.site[1], font: 'italic' }) + 6)} ${nameY + lines.site[0] - 2})" d="M0 0L6 -6M1.6 -6H6V-1.6" fill="none" stroke="${t.accent}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`) : '',
    `<clipPath id="pc"><rect ${pic} rx="2"/></clipPath>` +
      `<defs><image id="ph" href="${p.uri}" ${pic} preserveAspectRatio="none"/><filter id="bl" filterUnits="userSpaceOnUse" x="${r1(frameX - 40)}" y="${r1(frameY - 40)}" width="${r1(frameW + 80)}" height="${r1(frameH + 80)}"><feGaussianBlur stdDeviation="${narrow ? 5 : 6}"/></filter></defs>` +
      // the out-of-focus copy is drawn a little large, so the soft rim the blur leaves falls outside the frame
      `<g clip-path="url(#pc)">${paint}<use href="#ph" class="b1" filter="url(#bl)" transform="translate(${r1(midX)} ${r1(midY)}) scale(1.22) translate(${r1(-midX)} ${r1(-midY)})"/><use href="#ph" class="b2"/></g>`,
    // the frame, starting from its top left corner and going round
    `<path class="fm" pathLength="1" d="M${r1(frameX + 0.5)} ${r1(frameY + 0.5)}h${r1(frameW - 1)}v${r1(frameH - 1)}h${r1(1 - frameW)}z" fill="none" stroke="${t.muted}" stroke-width="1" stroke-dasharray="1 1.2" opacity="0.6"/>`,
    p.caption ? enter(1.4, set(W - pad, capY, p.caption, { size: narrow ? 12 : 13, font: 'italic', fill: t.muted, anchor: 'end' })) : '',
  ];
  const height = Math.max(capY + 10, narrow ? 0 : nameY + lines.site[0] + 16);
  return svg(t, W, height, `${cfg.name} — ${cfg.taglineZh} ${cfg.taglineEn}${site ? ` ${site}` : ''}`, body.join(''));
}

function photos(t, mode) {
  const narrow = mode === 'narrow';
  const W = narrow ? 420 : 900, pad = narrow ? 10 : 0, gap = narrow ? 8 : 10, inner = W - pad * 2;
  const rows = cfg.photos.rows?.[narrow ? 'narrow' : 'wide'] ?? [photoData.map((_, i) => i)];
  let top = 0, seen = 0;
  const frames = [];
  for (const row of rows) {
    const h = (inner - gap * (row.length - 1)) / row.reduce((sum, i) => sum + photoData[i].w / photoData[i].h, 0);
    let x = pad;
    for (const i of row) {
      const p = photoData[i], w = (h * p.w) / p.h;
      const frame = `x="${r1(x)}" y="${r1(top)}" width="${r1(w)}" height="${r1(h)}"`;
      frames.push(enter(0.12 * seen++, `<clipPath id="ph${i}"><rect ${frame} rx="5"/></clipPath>` +
        `<image href="${p.uri}" ${frame} preserveAspectRatio="none" clip-path="url(#ph${i})"/>` +
        `<rect ${frame} rx="5" fill="none" stroke="${t.line}" opacity="0.7"/>`));
      x += w + gap;
    }
    top += h + gap;
  }
  const bottom = top - gap;
  const capY = Math.round(bottom) + (narrow ? 25 : 28), moreSize = narrow ? 14 : 15.5;
  const moreY = narrow && cfg.photos.more ? capY + 23 : capY;
  const body = [
    `<style>${motion(ENTER, '.in')}</style>`,
    ...frames,
    // the way to the rest: at the end of the caption's line when wide, on a line of its own when narrow
    enter(0.6, set(pad, capY, cfg.photos.caption, { size: narrow ? 13.5 : 15, font: 'kai', fill: t.sub, spacing: 1 }) +
      (cfg.photos.more
        ? set(W - pad - 12, moreY, cfg.photos.more, { size: moreSize, font: 'italic', fill: t.accent, anchor: 'end' }) +
          `<path transform="translate(${W - pad - 7} ${moreY - 2})" d="M0 0L6 -6M1.6 -6H6V-1.6" fill="none" stroke="${t.accent}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`
        : '')),
  ];
  return svg(t, W, moreY + 14,photoData.map((p) => p.alt).filter(Boolean).join(' · ') || cfg.photos.caption, body.join(''));
}

// ---------- one entry of the list of works ----------
// Set like a table of contents: numeral, title, a dotted leader whose dots drift toward the star
// count; then the description (Chinese and English when wide, Chinese alone when narrow) and my part in it.
const NUMERALS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
function work(t, mode, item, index) {
  const narrow = mode === 'narrow';
  const W = narrow ? 420 : 900, pad = narrow ? 10 : 0;
  const [owner, name] = item.repo.split('/');
  const mine = isMine(item.repo);
  const info = stats.repos?.[item.repo] || {};
  const prs = stats.prs?.[item.repo] ?? 0;
  const role = cfg.roles[mine ? 'author' : 'contributor'];
  const left = pad + (narrow ? 28 : 46), titleY = narrow ? 28 : 32;
  const nameSize = narrow ? 21 : 24, ownerSize = narrow ? 14.5 : 17.5, starSize = narrow ? 15.5 : 17;
  const prefix = mine ? '' : `${owner} / `;
  const prefixW = prefix ? typeWidth(prefix, { size: ownerSize, font: 'italic' }) : 0;
  const stars = info.stars === undefined ? '' : compact(info.stars);
  const starsRight = W - pad - (narrow ? 19 : 24);
  const leaderFrom = left + prefixW + typeWidth(name, { size: nameSize }) + 14;
  const leaderTo = starsRight - typeWidth(stars, { size: starSize }) - 12;
  const css = motion('@keyframes ld{to{stroke-dashoffset:-8.1}}.ld{animation:ld 2.6s linear infinite}' + twinkle(0.45) + ENTER, '.ld,.tw,.in');
  // Rows arrive one after another, each a beat behind the one above.
  const arrive = (parts) => `<style>${css}</style>${enter(r1(0.1 + index * 0.09), parts.join(''))}`;
  const head = [
    set(pad, titleY, `${NUMERALS[index] || index + 1}.`, { size: narrow ? 16 : 18.5, font: 'italic', fill: t.accent }),
    prefix ? set(left, titleY, prefix, { size: ownerSize, font: 'italic', fill: t.muted }) : '',
    set(left + prefixW, titleY, name, { size: nameSize, fill: t.text }),
    leaderTo - leaderFrom > 20
      ? `<line class="ld" x1="${r1(leaderFrom)}" y1="${titleY - 6}" x2="${r1(leaderTo)}" y2="${titleY - 6}" stroke="${t.muted}" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="0.1 8" opacity="0.7"/>`
      : '',
    stars ? set(starsRight, titleY, stars, { size: starSize, fill: t.sub, anchor: 'end' }) : '',
    stars ? starIcon(t, starsRight + 5, titleY - (narrow ? 12.5 : 14), narrow ? 13.5 : 15, `class="tw" style="animation-delay:${-index * 0.7}s"`) : '',
  ];
  const title = `${item.repo}: ${item.en || item.zh || ''}`;
  if (narrow) {
    const lines = wrap(item.zh || item.en || '', 14.5, W - left - pad, 2);
    const body = [
      ...head,
      ...lines.map((line, i) => sys(left, 52 + i * 21, esc(line), { size: 14.5, fill: t.sub, family: KAI })),
      sys(left, 52 + lines.length * 21 + 1, esc(role.zh.replace('{n}', prs)), { size: 12.5, fill: t.muted, family: KAI }),
    ];
    return svg(t, W, 52 + lines.length * 21 + 22, title, arrive(body));
  }
  const roleW = 150;
  const body = [
    ...head,
    sys(left, 61, esc(fit(item.zh || '', 16, W - left - roleW)), { size: 16, fill: t.sub, family: KAI }),
    sys(left, 83, esc(fit(item.en || '', 13, W - left - roleW)), { size: 13, fill: t.muted, italic: true }),
    sys(W, 61, esc(role.zh.replace('{n}', prs)), { size: 14, fill: t.muted, family: KAI, anchor: 'end' }),
    sys(W, 83, esc(role.en.replace('{n}', prs)), { size: 13, fill: t.muted, italic: true, anchor: 'end' }),
  ];
  return svg(t, W, 108, title, arrive(body));
}

// ---------- the past year as a sea ----------
// Contributions per day, smoothed into a swell, with fainter lines inside it like depth contours
// that sway. Calm stretches keep a slight ripple so they still read as water; the days my own
// projects began are marked on the surface; today is a dot that pulses at the right edge.
function year(t, mode) {
  const narrow = mode === 'narrow';
  const W = narrow ? 420 : 900, pad = narrow ? 10 : 0;
  const { first, days } = calendar;
  const n = days.length, base = narrow ? 150 : 172, height = narrow ? 86 : 118, width = W - pad * 2 - 9;
  const x = (i) => pad + (i / (n - 1)) * width;
  const smooth = (reach) => days.map((_, i) => {
    const from = Math.max(0, i - reach), to = Math.min(n - 1, i + reach);
    let sum = 0;
    for (let k = from; k <= to; k++) sum += days[k];
    return sum / (to - from + 1);
  });
  const top = Math.max(...smooth(3), 1);
  // Catmull-Rom through every third day (and the last one), written as cubic Béziers.
  const curve = (reach, scale, phase) => {
    const values = smooth(reach);
    const point = (i) => [x(i), base - Math.sqrt(Math.min(values[i] / top, 1)) * height * scale - 1.3 * Math.sin(i / 3.2 + phase) - 2];
    const pts = [];
    for (let i = 0; i < n - 1; i += 3) pts.push(point(i));
    pts.push(point(n - 1));
    let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      d += `C${r1(p1[0] + (p2[0] - p0[0]) / 6)} ${r1(p1[1] + (p2[1] - p0[1]) / 6)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)} ${r1(p2[1] - (p3[1] - p1[1]) / 6)} ${r1(p2[0])} ${r1(p2[1])}`;
    }
    return { d, end: pts.at(-1), y: (i) => point(i)[1] };
  };
  const surface = curve(3, 1, 0);

  const months = [];
  days.forEach((_, i) => {
    const date = new Date(first + i * DAY);
    if (date.getUTCDate() === 1 || i === 0) months.push({ x: x(i), name: dateText(date, { month: 'short' }) });
  });
  // The opening partial month only gets a label when it has room before the next one.
  if (months.length > 1 && months[1].x - months[0].x < 44) months.shift();
  const monthGap = narrow ? 2 : 1; // every other month when narrow

  // Notes on the surface: the day each of my own works was created, if it falls inside the chart.
  const noteSize = narrow ? 11.5 : 12.5;
  const notes = cfg.works.filter((item) => isMine(item.repo) && stats.repos?.[item.repo]?.created)
    .map((item) => ({ text: cfg.milestone.replace('{name}', item.repo.split('/')[1]), i: Math.round((utc(stats.repos[item.repo].created) - first) / DAY) }))
    .filter((note) => note.i > 0 && note.i < n - 1)
    .sort((a, b) => a.i - b.i)
    .map((note) => ({ ...note, x: x(note.i), y: surface.y(note.i), w: measure(note.text, noteSize) }));
  // The highest the swell gets between two x positions (smaller y is higher).
  const crest = (xa, xb) => {
    const at = (px) => Math.min(n - 1, Math.max(0, Math.round(((px - pad) / width) * (n - 1))));
    let y = Infinity;
    for (let i = at(xa); i <= at(xb); i++) y = Math.min(y, surface.y(i));
    return y;
  };
  const placed = [];
  for (const note of notes) {
    // Text goes beside its mark, on whichever side the water is lower, lifted clear of the swell
    // under it and of any note already placed.
    const leftCrest = note.x - note.w - 6 < pad ? -Infinity : crest(note.x - note.w - 6, note.x);
    const rightCrest = note.x + note.w + 6 > W - pad ? -Infinity : crest(note.x, note.x + note.w + 6);
    const onLeft = leftCrest >= rightCrest;
    let textY = Math.max(noteSize + 2, Math.max(leftCrest, rightCrest) - 9);
    while (placed.some((p) => Math.abs(p.textY - textY) < noteSize + 3 && Math.abs(p.x - note.x) < note.w + p.w)) textY -= noteSize + 4;
    placed.push({ ...note, onLeft, textY: Math.max(noteSize + 2, textY) });
  }
  const marks = placed.map((note) =>
    `<line x1="${r1(note.x)}" y1="${r1(note.y - 4)}" x2="${r1(note.x)}" y2="${r1(note.textY - noteSize * 0.35)}" stroke="${t.muted}" stroke-width="1" stroke-dasharray="1 3" opacity="0.8"/>` +
    `<circle cx="${r1(note.x)}" cy="${r1(note.y)}" r="2.6" fill="${t.bg}" stroke="${t.accent}" stroke-width="1.4"/>` +
    sys(note.x + (note.onLeft ? -6 : 6), r1(note.textY), esc(note.text), { size: noteSize, fill: t.sub, family: KAI, anchor: note.onLeft ? 'end' : 'start' })).join('');

  // Glints on the three highest crests, well apart from each other.
  const crests = [];
  for (let i = 2; i < n - 2; i++) {
    const y = surface.y(i);
    if (y < surface.y(i - 2) && y <= surface.y(i + 2) && y < base - height * 0.3) crests.push({ x: x(i), y });
  }
  const glints = [];
  for (const c of crests.sort((a, b) => a.y - b.y)) {
    if (glints.length < 3 && glints.every((g) => Math.abs(g.x - c.x) > (narrow ? 34 : 70))) glints.push(c);
  }
  // A fish that jumps, once in a while, out in the calm water.
  const calm = Math.round(n * 0.3);
  const fish = `<g transform="translate(${r1(x(calm))} ${r1(surface.y(calm))})"><g class="jp" fill="${t.accent}"><ellipse rx="3.4" ry="1.7"/><path d="M-3 0l-3 -2.2v4.4z"/></g></g>`;

  const css = motion(
    '@keyframes sy{0%,100%{transform:translateY(0)}50%{transform:translateY(3px)}}.sy{animation:sy 6s ease-in-out infinite}' +
    '@keyframes pg{0%{transform:scale(1);opacity:.8}70%,100%{transform:scale(3);opacity:0}}.pg{transform-box:fill-box;transform-origin:center;animation:pg 2.6s ease-out infinite}' +
    ENTER + twinkle(0) + breath('se', 0.7, 8) +
    // the surface is drawn from the left; the water fills in behind it
    '@keyframes dw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}.dw{animation:dw 2.6s .2s cubic-bezier(.4,.5,.3,1) both}' +
    '@keyframes jp{0%,80%{opacity:0;transform:translate(0,3px) rotate(-55deg)}82%{opacity:1}86%{transform:translate(10px,-13px) rotate(0deg)}90%{opacity:1}91%,100%{opacity:0;transform:translate(20px,3px) rotate(55deg)}}.jp{animation:jp 21s ease-in-out infinite}',
    '.sy,.pg,.in,.tw,.se,.dw,.jp');
  const [nowX, nowY] = surface.end.map(r1);
  const body = [
    `<style>${css}</style>`,
    `<defs><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">${accentStop(t, 0, 0.3)}${accentStop(t, 1, 0.03)}</linearGradient></defs>`,
    enter(1.3, `<path class="se" d="${surface.d}L${r1(pad + width)} ${base + 6}L${pad} ${base + 6}Z" fill="url(#sea)"/>`),
    enter(1.7, `<path class="sy" style="animation-delay:-2s;animation-duration:8s" d="${curve(7, 0.36, 2.1).d}" fill="none" stroke="${t.accent}" stroke-width="1" opacity="0.28"/>` +
      `<path class="sy" d="${curve(5, 0.68, 1.1).d}" fill="none" stroke="${t.accent}" stroke-width="1" opacity="0.5"/>`),
    `<path class="dw" pathLength="1" d="${surface.d}" fill="none" stroke="${t.accent}" stroke-width="1.7" stroke-linecap="round" stroke-dasharray="1 1.2"/>`,
    fish,
    enter(2.2, marks + glints.map((g, i) => sparkle(t, r1(g.x), r1(g.y - 8), 3.4, i * 1.3)).join('')),
    enter(2.7, `<circle class="pg" cx="${nowX}" cy="${nowY}" r="3" fill="none" stroke="${t.accent}" stroke-width="1.2"/>` +
      `<circle cx="${nowX}" cy="${nowY}" r="3" fill="${t.accent}"/>`),
    enter(0, sys(pad + 1, narrow ? 24 : 30, esc(fill(cfg.year.zh)), { size: narrow ? 15 : 17, fill: t.sub, family: KAI })),
    enter(0.15, sys(pad + 1, narrow ? 43 : 52, esc(fill(cfg.year.en)), { size: narrow ? 12 : 13, fill: t.muted, italic: true })),
    enter(2.4, months.filter((m, i) => i % monthGap === 0 && m.x < W - pad - 24).map((m) => sys(m.x, base + 30, m.name, { size: 12, fill: t.muted, italic: true })).join('')),
  ];
  return svg(t, W, base + 42, fill(cfg.year.en), body.join(''));
}

// ---------- colophon ----------
// The whale again, small, on its own patch of water; a closing line; then the signature, which
// writes itself every so often, over a line of small capitals.
function footer(t, mode) {
  const narrow = mode === 'narrow';
  const W = narrow ? 420 : 900;
  const frames = loop('bunny');
  const s = 1.5, w = frames[0].rows[0].length * s, h = frames[0].rows.length * s, top = 16;
  const mark = sprite(mascots.bunny.palette, frames, { x: (W - w) / 2, y: top, s, id: 'c' });
  const quoteY = top + h + 58;
  const signW = narrow ? 190 : 220, k = signW / signature.width, signH = signature.height * k;
  const signX = (W - signW) / 2, signY = quoteY + 28;
  // The hills under it all: the whole 1440 when wide, the stretch from the figure to the sun when narrow.
  const bandY = Math.round(signY + signH + 28), bandH = narrow ? 104 : 128;
  const viewW = narrow ? 900 : 1440, viewX = narrow ? 222 : 0, viewH = (viewW * bandH) / W;
  // The caption tucks under the left half of the signature, before its closing loop.
  const captionSize = narrow ? 8.5 : 9, captionSpacing = narrow ? 1.1 : 1.3;
  // The signature is written the way it was signed: one long stroke from the C through to the end
  // of the y, then the bar. Its ink comes as frames in the order the pen laid it down (see
  // data/signature.json); each switches on at its moment, and once the writing is done the
  // precise outline takes over.
  const cycle = 12, lead = 0.5;
  const at = (seconds) => `${Math.round(((seconds + lead) / cycle) * 1e4) / 100}%`;
  const css = motion(
    RIPPLE +
    signature.frames.map((frame, i) => `@keyframes f${i}{0%{opacity:0}${at(frame.at)},100%{opacity:1}}`).join('') +
    `.fr{animation-duration:${cycle}s;animation-timing-function:step-end;animation-iteration-count:infinite}` +
    `@keyframes fin{0%{opacity:0}${at(signature.end + 0.06)},100%{opacity:1}}.fin{animation:fin ${cycle}s step-end infinite}` +
    `@keyframes fd{0%,93%{opacity:1}98%,100%{opacity:0}}.fd{animation:fd ${cycle}s linear infinite}` +
    // the seal comes down once the signing is done
    `@keyframes sl{0%,${at(signature.end + 0.3)}{opacity:0;transform:scale(1.6)}${at(signature.end + 0.48)},93%{opacity:1;transform:scale(1)}98%,100%{opacity:0;transform:scale(1)}}` +
    `.sl{transform-box:fill-box;transform-origin:center;animation:sl ${cycle}s cubic-bezier(.2,.9,.3,1) infinite}` +
    '@keyframes bl{0%,100%{transform:scale(1)}50%{transform:scale(1.16)}}.bl{transform-box:fill-box;transform-origin:center;animation:bl 5.6s ease-in-out infinite}' +
    RIDGE_CSS + twinkle(0.25) + ENTER,
    '.rp,.fr,.fin,.fd,.sl,.bl,.sm,.sg,.tw,.in');
  // Moss flowers, small as grains of rice, either side of the line that names them.
  const quoteSize = narrow ? 16.5 : 18;
  const quoteW = typeWidth(cfg.footer.quote, { size: quoteSize, font: 'kai', spacing: 2 });
  const blossom = (x, y, r, delay) => `<g class="bl" style="animation-delay:${-delay}s">` +
    [0, 1, 2, 3, 4].map((p) => `<circle cx="${r1(x + r * 0.62 * Math.sin((p * 2 * Math.PI) / 5))}" cy="${r1(y - r * 0.62 * Math.cos((p * 2 * Math.PI) / 5))}" r="${r1(r * 0.44)}" fill="${t.accent}" opacity="0.5"/>`).join('') +
    `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r * 0.3)}" fill="#f2c14e"/></g>`;
  const left = W / 2 - quoteW / 2, right = W / 2 + quoteW / 2;
  const flowers = blossom(left - 16, quoteY - 7, 4.4, 0) + blossom(left - 27, quoteY - 1, 3, 1.8) + blossom(right + 12, quoteY - 5, 3.8, 3.1) + blossom(right + 22, quoteY - 12, 2.6, 4.2);
  // A small seal beside the signature, cut in relief: a hairline frame and the character in red,
  // nothing filled in.
  const sealSize = narrow ? 13 : 15, sealX = signX + signW + 5, sealY = signY + signH * 0.57, red = '#b9503f';
  const latin = /^[ -~]+$/.test(cfg.footer.seal || '');
  const glyphSize = sealSize * (latin ? 0.86 : 0.7);
  const seal = cfg.footer.seal
    ? `<g transform="rotate(-4 ${r1(sealX + sealSize / 2)} ${r1(sealY + sealSize / 2)})"><g class="sl" opacity="0.92">` +
      `<rect x="${r1(sealX)}" y="${r1(sealY)}" width="${sealSize}" height="${sealSize}" rx="1.6" fill="none" stroke="${red}" stroke-width="1"/>` +
      set(sealX + sealSize / 2, sealY + sealSize / 2 + glyphSize * (latin ? 0.32 : 0.36), cfg.footer.seal, { size: glyphSize, font: latin ? 'latin' : 'kai', fill: red, anchor: 'middle' }) + '</g></g>'
    : '';
  const body = [
    `<style>${mark.css}${css}</style>`,
    mark.svg,
    ripples(t, W / 2, top + h + 5, [46, 26, 12]),
    flowers,
    set(W / 2, quoteY, cfg.footer.quote, { size: quoteSize, font: 'kai', fill: t.sub, anchor: 'middle', spacing: 2 }),
    seal,
    `<g class="fd" fill="${t.text}" fill-rule="nonzero" transform="translate(${r1(signX)} ${r1(signY)}) scale(${Math.round(k * 1e4) / 1e4})">` +
      signature.frames.map((frame, i) => `<path class="fr" style="animation-name:f${i}" d="${frame.d}"/>`).join('') +
      `<path class="fin" d="${signature.d}"/></g>`,
    cfg.footer.caption ? set(W / 2, signY + signH + 15, fill(cfg.footer.caption), { size: captionSize, fill: t.muted, spacing: captionSpacing, anchor: 'middle' }) : '',
    // The page ends where chimneys.ai does: hills, a figure under a parasol, and a cabin whose
    // chimney smokes. Sunrise on a light page; a moon and a lit window on a dark one. The band
    // fades out at both ends rather than stopping at the edge.
    `<defs><linearGradient id="fade"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.07" stop-color="#fff"/><stop offset="0.93" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
      `<mask id="edge" maskUnits="userSpaceOnUse" x="0" y="${bandY}" width="${W}" height="${bandH}"><rect x="0" y="${bandY}" width="${W}" height="${bandH}" fill="url(#fade)"/></mask></defs>`,
    enter(0.4, `<g mask="url(#edge)"><svg x="0" y="${bandY}" width="${W}" height="${bandH}" viewBox="${viewX} ${r1(300 - viewH)} ${viewW} ${r1(viewH)}" preserveAspectRatio="none">${dayNight(mode, ridge(false), ridge(true))}</svg></g>`),
  ];
  return svg(t, W, bandY + bandH, `${cfg.footer.quote} — ${cfg.name}`, body.join(''));
}

// ---------- the "also" line ----------
// Each name is its own small image, so each can be its own link; `plain` is the lead-in word.
function chip(t, text, { plain = false } = {}) {
  const size = 15, font = plain ? 'kai' : 'italic';
  const textW = typeWidth(text, { size, font });
  const w = Math.ceil(textW + (plain ? 8 : 24)), h = 26;
  const body = (plain ? '' : `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="${(h - 1) / 2}" fill="none" stroke="${t.line}"/>`) +
    set(plain ? 0 : 12, 17.5, text, { size, font, fill: plain ? t.muted : t.sub });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(text)}"><title>${esc(text)}</title>${body}</svg>\n`;
}

// ---------- write assets ----------
// With --pin the images are left as they are on disk and only the README is re-pointed (see below).
const pinOnly = process.argv.includes('--pin');
const assets = new URL('assets/', root);
if (!pinOnly) {
  await rm(assets, { recursive: true, force: true });
  await mkdir(assets, { recursive: true });
}
let files = 0;
const seen = createHash('sha1'); // over every image, to tell whether they have changed
async function emit(name, draw, which = ['light', 'dark', 'narrow']) {
  for (const mode of which) {
    const file = new URL(`${name}-${mode}.svg`, assets);
    const content = pinOnly ? await readFile(file, 'utf8') : draw(modes[mode], mode);
    if (!pinOnly) await writeFile(file, content);
    seen.update(`${name}-${mode}\n${content}`);
    files++;
  }
}
if (portraitData) await emit('portrait', portrait);
await emit('hero', hero);
await emit('label-works', (t, mode) => label(t, mode, cfg.labels.works.zh, cfg.labels.works.en, 'lily'));
for (const [i, item] of cfg.works.entries()) await emit(`work-${slug(item.repo)}`, (t, mode) => work(t, mode, item, i));
await emit('label-year', (t, mode) => label(t, mode, cfg.labels.year.zh, cfg.labels.year.en, 'blossom'));
await emit('year', year);
if (photoData.length) {
  await emit('label-photos', (t, mode) => label(t, mode, cfg.labels.photos.zh, cfg.labels.photos.en));
  await emit('photos', photos);
}
await emit('footer', footer);
const themed = ['light', 'dark'];
if (cfg.more?.length) {
  await emit('chip--more', (t) => chip(t, cfg.labels.more, { plain: true }), themed);
  for (const repo of cfg.more) await emit(`chip-${slug(repo)}`, (t) => chip(t, repo.split('/')[1]), themed);
}
await emit('chip--merged', (t) => chip(t, cfg.labels.merged), themed);

// ---------- write README.md ----------
// The README addresses the images by commit, not by branch. GitHub's file server goes on handing
// out a branch's previous copy for minutes after a push, whatever is added to the address, while
// a commit's files never change. A plain render keeps the commit the README already names;
// `--pin`, run once the images are committed, moves it to HEAD if the images have changed since
// (the digest in the README's second line records which images it was pinned for).
const readmePath = new URL('README.md', root);
const before = await readFile(readmePath, 'utf8').catch(() => '');
const digest = seen.digest('hex').slice(0, 16);
let ref = (before.match(/\/([0-9a-f]{40})\/assets\//) || [])[1] || 'main';
let pinnedFor = (before.match(/<!-- images: ([0-9a-f]+) -->/) || [])[1] || '';
if (pinOnly && pinnedFor !== digest) {
  ref = execSync('git rev-parse HEAD', { cwd: fileURLToPath(root), encoding: 'utf8' }).trim();
  pinnedFor = digest;
}
const RAW = `https://raw.githubusercontent.com/${cfg.user}/${cfg.user}/${ref}/assets`;
const GH = 'https://github.com';
// Narrow screens get the adaptive file; otherwise GitHub picks dark or light. The width rule must
// come first and must not mention the colour scheme (see the note at the top of this file).
const url = (file) => `${RAW}/${file}.svg`;
const pic = (name, alt) =>
  `<picture><source media="(max-width: 600px)" srcset="${url(`${name}-narrow`)}"><source media="(prefers-color-scheme: dark)" srcset="${url(`${name}-dark`)}"><img src="${url(`${name}-light`)}" alt="${esc(alt)}" width="100%"></picture>`;
const chipPic = (name, alt) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="${url(`${name}-dark`)}"><img src="${url(`${name}-light`)}" alt="${esc(alt)}" height="26"></picture>`;
const link = (href, inner) => `<a href="${href}">${inner}</a>`;
// The first and the last picture lead to the site, when the config names one.
const home = (inner) => (cfg.site?.url ? link(cfg.site.url, inner) : inner);
const mergedAll = `${GH}/search?q=is%3Apr+author%3A${cfg.user}+is%3Amerged+-user%3A${cfg.user}&type=pullrequests`;
const also = cfg.more?.length
  ? [chipPic('chip--more', cfg.labels.more), ...cfg.more.map((repo) => link(`${GH}/${repo}`, chipPic(`chip-${slug(repo)}`, repo.split('/')[1]))), link(mergedAll, chipPic('chip--merged', cfg.labels.merged))].join('\n  ')
  : link(mergedAll, chipPic('chip--merged', cfg.labels.merged));

const readme = `<!-- Generated by scripts/render.mjs from data/config.json. Edit the config, not this file. -->
<!-- images: ${pinnedFor} -->

<p>
  ${portraitData ? `${home(pic('portrait', `${cfg.name} — ${portraitData.alt || cfg.taglineEn}`))}\n  ` : ''}${home(pic('hero', `${cfg.name} — ${cfg.taglineZh} ${cfg.taglineEn} ${cfg.motto.text}${cfg.site ? ` ${cfg.site.label}` : ''}`))}
</p>

<p>
  ${pic('label-works', `${cfg.labels.works.zh} · ${cfg.labels.works.en}`)}
${cfg.works.map((p) => `  ${link(`${GH}/${p.repo}`, pic(`work-${slug(p.repo)}`, `${p.repo}: ${p.en || p.zh || ''}`))}`).join('\n')}
</p>
${also ? `\n<p>\n  ${also}\n</p>\n` : ''}
<p>
  ${pic('label-year', `${cfg.labels.year.zh} · ${cfg.labels.year.en}`)}
  ${pic('year', fill(cfg.year.en))}
</p>
${photoData.length ? `\n<p>\n  ${pic('label-photos', `${cfg.labels.photos.zh} · ${cfg.labels.photos.en}`)}\n  ${link(cfg.photos.url || cfg.site?.url, pic('photos', photoData.map((p) => p.alt).filter(Boolean).join(' · ') || cfg.photos.caption))}\n</p>\n` : ''}
<p>
  ${home(pic('footer', `${cfg.footer.quote} — ${cfg.name}`))}
</p>
`;
await writeFile(readmePath, readme);
console.log(pinOnly
  ? `README ${readme === before ? 'already points at the current images' : `now points at ${ref.slice(0, 7)}`}`
  : `rendered ${files} SVGs and README.md · ${season}, ${asleep ? 'asleep' : 'awake'}, moon ${Math.round(moonPhase * 100)}%`);
