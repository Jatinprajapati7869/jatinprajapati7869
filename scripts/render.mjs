import fs from "node:fs";
import path from "node:path";
import {
  THEMES,
  assertSprite,
  loadFont,
  moonLitPath,
  moonPhase,
  motionCss,
  spriteMarkup,
  svgDocument,
  textPath,
  textWidth,
} from "./lib.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ASSETS = path.join(ROOT, "assets");
const REGULAR = path.join(ROOT, "fonts/EBGaramond-Regular.ttf");
const ITALIC = path.join(ROOT, "fonts/EBGaramond-Italic.ttf");

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
}

function requireString(config, key) {
  if (typeof config[key] !== "string" || config[key].trim() === "") {
    throw new Error(`config.${key} must be a non-empty string`);
  }
}

function loadConfig() {
  const config = readJson("data/config.json");
  for (const key of ["name", "handle", "bio", "place", "site", "siteLabel", "caption", "motto", "label"]) {
    requireString(config, key);
  }
  if (!Array.isArray(config.about) || config.about.some((line) => typeof line !== "string")) {
    throw new Error("config.about must be a list of strings");
  }
  if (!Array.isArray(config.featured) || config.featured.length === 0) {
    throw new Error("config.featured must list repository names");
  }
  if (!config.building || typeof config.building.name !== "string" || typeof config.building.url !== "string") {
    throw new Error("config.building is incomplete");
  }
  return config;
}

function loadKanji() {
  const text = fs.readFileSync(path.join(ROOT, "data/kanji.txt"), "utf8").trimEnd();
  const rows = text.split("\n").map((row) => [...row]);
  const width = rows[0].length;
  if (rows.some((row) => row.length !== width)) throw new Error("data/kanji.txt rows differ in length");
  const stars = [];
  for (let y = 0; y < rows.length; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rows[y][x] === "#") stars.push([x, y]);
    }
  }
  if (stars.length < 8) throw new Error("data/kanji.txt has too few stars");
  return { cols: width, rows: rows.length, stars, grid: rows };
}

function writeIfChanged(file, text) {
  const prev = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  if (prev === text) return;
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

async function fetchJson(url, token) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "jatin-profile-render",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`GitHub ${response.status} for ${url}`);
  return response.json();
}

function repoRecord(repo) {
  if (!repo || typeof repo.name !== "string" || typeof repo.html_url !== "string") {
    throw new Error("unexpected repository payload");
  }
  return {
    name: repo.name,
    description: typeof repo.description === "string" ? repo.description.trim() : "",
    stars: Number.isFinite(repo.stargazers_count) ? repo.stargazers_count : 0,
    url: repo.html_url,
    language: typeof repo.language === "string" ? repo.language : "",
    pushedAt: typeof repo.pushed_at === "string" ? repo.pushed_at : "",
  };
}

function fallbackLive(config, previous) {
  if (previous && Array.isArray(previous.featured) && previous.featured.length > 0) return previous;
  return {
    publicRepos: config.publicReposFallback,
    lately: config.featured[0],
    featured: config.featured.map((name) => ({
      name,
      description: "",
      stars: 0,
      url: `https://github.com/${config.handle}/${name}`,
      language: "",
      pushedAt: "",
    })),
  };
}

async function loadLive(config) {
  const livePath = path.join(ROOT, "data/live.json");
  const previous = fs.existsSync(livePath) ? JSON.parse(fs.readFileSync(livePath, "utf8")) : null;
  if (process.env.SKIP_FETCH === "1") {
    if (!previous) throw new Error("SKIP_FETCH=1 requires data/live.json");
    return previous;
  }
  const token = process.env.GITHUB_TOKEN || "";
  try {
    const [user, repos] = await Promise.all([
      fetchJson(`https://api.github.com/users/${config.handle}`, token),
      fetchJson(`https://api.github.com/users/${config.handle}/repos?per_page=100&type=owner&sort=pushed`, token),
    ]);
    if (!Array.isArray(repos)) throw new Error("repos payload");
    const owned = repos.filter((repo) => repo && repo.fork === false).map(repoRecord);
    const byName = new Map(owned.map((repo) => [repo.name, repo]));
    const featured = config.featured.map((name) => {
      const repo = byName.get(name);
      if (repo) return repo;
      const prior = previous?.featured?.find((item) => item.name === name);
      return (
        prior || {
          name,
          description: "",
          stars: 0,
          url: `https://github.com/${config.handle}/${name}`,
          language: "",
          pushedAt: "",
        }
      );
    });
    const latelyPool = owned.filter((repo) => repo.name !== config.handle && repo.description);
    latelyPool.sort((a, b) => (a.pushedAt < b.pushedAt ? 1 : -1));
    const live = {
      publicRepos: Number.isFinite(user.public_repos) ? user.public_repos : config.publicReposFallback,
      lately: latelyPool[0]?.name || featured[0].name,
      featured: featured.map(({ name, description, stars, url, language }) => ({
        name,
        description,
        stars,
        url,
        language,
      })),
    };
    writeIfChanged(livePath, `${JSON.stringify(live, null, 2)}\n`);
    return live;
  } catch (error) {
    console.error(`live fetch failed (${error.message}); using the last snapshot`);
    return fallbackLive(config, previous);
  }
}

function fit(font, text, size, maxWidth) {
  if (textWidth(font, text, size) <= maxWidth) return text;
  let value = text;
  while (value.length > 1 && textWidth(font, `${value}...`, size) > maxWidth) {
    value = value.slice(0, -1);
  }
  return `${value}...`;
}

function picture(alt, base, href) {
  const src = (name) => href(name);
  return `<picture>
  <source media="(max-width: 600px)" srcset="${src(`${base}-narrow.svg`)}" />
  <source media="(prefers-color-scheme: dark)" srcset="${src(`${base}-dark.svg`)}" />
  <img alt="${alt}" src="${src(`${base}-light.svg`)}" width="100%" />
</picture>`;
}

function mdEscape(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function readme(config, live, href) {
  const about = config.about.map((line) => mdEscape(line)).join("\n\n");
  const work = live.featured
    .map((repo) => {
      const bits = [repo.language, repo.stars ? `${repo.stars} stars` : ""].filter(Boolean).join(" · ");
      const meta = bits ? ` · ${bits}` : "";
      const desc = repo.description.trim() ? `\n  ${mdEscape(repo.description.trim())}` : "";
      return `- [${mdEscape(repo.name)}](${repo.url})${meta}${desc}`;
    })
    .join("\n");
  return `<!-- Generated by scripts/render.mjs from data/config.json. Edit the config, then run npm run render. Sprite swap steps live in CONTRIBUTING.md. -->

<a href="${config.site}">
${picture(`${config.name}. ${config.bio}`, "header", href)}
</a>

${picture(`Night scene. A pixel figure with long icy-blue hair stands at the water. Stars trace the kanji 綴.`, "hero", href)}

${picture(config.label, "label", href)}

## About

${about}

## Tsuzuri

[${mdEscape(config.building.name)}](${config.building.url}) is an offline Android app. ${mdEscape(config.building.line)}

${mdEscape(config.building.detail)}

Legal pages live in [${mdEscape(config.legal.name)}](${config.legal.url}).

## Selected work

${work}

## Find him

- Site: [${mdEscape(config.siteLabel)}](${config.site})
- GitHub: [${mdEscape(config.handle)}](https://github.com/${config.handle})
`;
}

function themeCss(narrow) {
  if (!narrow) return "";
  const dark = THEMES.dark;
  const light = THEMES.light;
  return `.ink{fill:${light.ink}}.muted{fill:${light.muted}}@media (prefers-color-scheme:dark){.ink{fill:${dark.ink}}.muted{fill:${dark.muted}}}`;
}

function sceneCss() {
  return [
    ".tw{animation:tw 3.8s ease-in-out infinite alternate}",
    "@keyframes tw{from{opacity:.5}to{opacity:1}}",
    ".halo{animation:halo 6.5s ease-in-out infinite alternate}",
    "@keyframes halo{from{opacity:.3}to{opacity:.72}}",
    ".rp{transform-box:fill-box;transform-origin:center;animation:rp 5s ease-in-out infinite alternate}",
    "@keyframes rp{to{transform:scaleX(.74)}}",
    ".wave{animation:wave 8s linear infinite}",
    "@keyframes wave{to{transform:translateX(-48px)}}",
  ].join("");
}

function drawText(font, text, x, y, size, theme, narrow, role, anchor) {
  const options = { anchor };
  if (narrow) options.cls = role;
  else options.fill = role === "muted" ? theme.muted : theme.ink;
  return textPath(font, text, x, y, size, options).markup;
}

function headerSvg({ config, theme, narrow, regular, italic, photo }) {
  const width = narrow ? 420 : 900;
  const height = narrow ? 392 : 236;
  const parts = [];
  if (narrow) {
    parts.push(drawText(italic, `${config.name}.`, 210, 78, 68, theme, true, "ink", "middle"));
    parts.push(drawText(regular, config.bio, 210, 112, 18, theme, true, "muted", "middle"));
    parts.push(drawText(regular, config.place, 210, 136, 15, theme, true, "muted", "middle"));
    parts.push(portrait(132, 156, 156, theme, photo));
    parts.push(drawText(italic, config.caption, 288, 340, 15, theme, true, "muted", "end"));
  } else {
    parts.push(drawText(italic, `${config.name}.`, 36, 112, 84, theme, false, "ink", "start"));
    parts.push(drawText(regular, config.bio, 40, 150, 22, theme, false, "muted", "start"));
    parts.push(drawText(regular, `${config.place}, ${config.siteLabel}`, 40, 180, 16, theme, false, "muted", "start"));
    parts.push(portrait(708, 28, 160, theme, photo));
    parts.push(drawText(italic, config.caption, 868, 214, 15, theme, false, "muted", "end"));
  }
  const css = motionCss(themeCss(narrow));
  return svgDocument({
    width,
    height,
    label: `${config.name}. ${config.bio} ${config.caption}`,
    css,
    body: parts.join("\n"),
  });
}

function portrait(x, y, size, theme, photo) {
  const href = `data:image/jpeg;base64,${photo}`;
  return `<clipPath id="face"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="6"/></clipPath>
<g clip-path="url(#face)"><image href="${href}" x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice"/></g>
<rect x="${x + 0.5}" y="${y + 0.5}" width="${size - 1}" height="${size - 1}" rx="6" fill="none" stroke="${theme.frame}" stroke-width="2"/>`;
}

function kanjiMarkup(kanji, originX, originY, step, theme) {
  return kanji.stars
    .map(([x, y]) => `<rect x="${originX + x * step}" y="${originY + y * step}" width="${step}" height="${step}" fill="${theme.star}"/>`)
    .join("");
}

function looseStars(theme, bounds, blocked, count) {
  let seed = 0x71a3;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const placed = [];
  const rects = [];
  let guard = 0;
  while (placed.length < count && guard < 800) {
    guard += 1;
    const x = Math.round(bounds.x + rand() * (bounds.w - 4));
    const y = Math.round(bounds.y + rand() * (bounds.h - 4));
    const size = rand() > 0.82 ? 3 : 2;
    const box = { x, y, w: size, h: size };
    const hit = blocked.some((block) => overlaps(box, block)) || placed.some((star) => Math.hypot(star.x - x, star.y - y) < 14);
    if (hit) continue;
    placed.push({ x, y });
    const fill = rand() > 0.8 ? theme.starWarm : theme.star;
    const delay = (rand() * 3.2).toFixed(2);
    rects.push(
      `<rect class="mv tw" opacity="0.75" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${size}" height="${size}" fill="${fill}"/>`,
    );
  }
  return rects.join("");
}

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function moonMarkup(cx, cy, r, phase, theme) {
  const lit = moonLitPath(cx, cy, r, phase);
  return `<circle cx="${cx}" cy="${cy}" r="${r + 14}" fill="none" stroke="${theme.halo}" stroke-width="1" class="mv halo" opacity="0.45"/>
<circle cx="${cx}" cy="${cy}" r="${r + 6}" fill="none" stroke="${theme.halo}" stroke-width="1.4" opacity="0.7"/>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="${theme.moonShade}"/>
${lit ? `<path fill="${theme.moonLit}" d="${lit}"/>` : ""}`;
}

function ripples(cx, horizon, theme) {
  const bits = [];
  for (let i = 0; i < 4; i += 1) {
    const y = horizon + 7 + i * 7;
    const width = 78 - i * 12;
    const opacity = (0.42 - i * 0.08).toFixed(2);
    const delay = (i * 0.35).toFixed(2);
    bits.push(
      `<rect class="mv rp" style="animation-delay:${delay}s" x="${cx - width / 2}" y="${y}" width="${width}" height="1.6" rx="0.8" fill="${theme.ripple}" opacity="${opacity}"/>`,
    );
  }
  return bits.join("");
}

function heroSvg({ config, live, theme, narrow, sprite, kanji, phase, regular, italic }) {
  const width = narrow ? 420 : 900;
  const height = narrow ? 430 : 268;
  const panel = narrow
    ? { x: 16, y: 12, w: 388, h: 268 }
    : { x: 318, y: 14, w: 558, h: 240 };
  const horizon = panel.y + Math.round(panel.h * 0.74);
  const scale = 3;
  const charX = narrow ? panel.x + 168 : panel.x + 248;
  const charY = horizon - sprite.h * scale + 2;
  const moon = narrow
    ? { x: panel.x + panel.w - 48, y: panel.y + 40, r: 16 }
    : { x: panel.x + panel.w - 58, y: panel.y + 46, r: 20 };
  const step = 4;
  const kanjiX = panel.x + 18;
  const kanjiY = panel.y + 16;
  const kanjiBox = {
    x: kanjiX - 4,
    y: kanjiY - 4,
    w: kanji.cols * step + 8,
    h: kanji.rows * step + 8,
  };
  const charBox = { x: charX - 6, y: charY - 6, w: sprite.w * scale + 12, h: sprite.h * scale + 12 };
  const moonBox = { x: moon.x - moon.r - 18, y: moon.y - moon.r - 18, w: (moon.r + 18) * 2, h: (moon.r + 18) * 2 };
  const spriteArt = spriteMarkup(sprite, { x: charX, y: charY, scale, prefix: "f" });
  const repoCount = `${live.publicRepos} public repos`;
  const lately = `Lately, ${live.lately}`;
  const texts = [];
  if (narrow) {
    const textY = panel.y + panel.h + 48;
    texts.push(drawText(italic, config.motto, 210, textY, 28, theme, true, "ink", "middle"));
    texts.push(drawText(italic, config.building.name, 210, textY + 32, 18, theme, true, "ink", "middle"));
    texts.push(drawText(regular, fit(regular, lately, 16, 360), 210, textY + 58, 16, theme, true, "muted", "middle"));
    texts.push(drawText(regular, repoCount, 210, textY + 80, 16, theme, true, "muted", "middle"));
  } else {
    texts.push(drawText(italic, config.motto, 36, 108, 36, theme, false, "ink", "start"));
    texts.push(drawText(italic, config.building.name, 40, 146, 22, theme, false, "ink", "start"));
    texts.push(drawText(regular, fit(regular, lately, 16, 250), 40, 180, 16, theme, false, "muted", "start"));
    texts.push(drawText(regular, repoCount, 40, 204, 16, theme, false, "muted", "start"));
  }
  const body = `
<clipPath id="night"><rect x="${panel.x}" y="${panel.y}" width="${panel.w}" height="${panel.h}" rx="16"/></clipPath>
<g clip-path="url(#night)">
  <rect x="${panel.x}" y="${panel.y}" width="${panel.w}" height="${panel.h}" fill="${theme.sky}"/>
  <rect x="${panel.x}" y="${horizon}" width="${panel.w}" height="${panel.y + panel.h - horizon}" fill="${theme.water}"/>
  <rect x="${panel.x}" y="${horizon}" width="${panel.w}" height="1.2" fill="${theme.horizon}" opacity="0.85"/>
  ${kanjiMarkup(kanji, kanjiX, kanjiY, step, theme)}
  ${looseStars(theme, { x: panel.x + 8, y: panel.y + 8, w: panel.w - 16, h: horizon - panel.y - 10 }, [kanjiBox, charBox, moonBox], narrow ? 18 : 26)}
  ${moonMarkup(moon.x, moon.y, moon.r, phase, theme)}
  ${spriteArt.markup}
  ${ripples(charX + (sprite.w * scale) / 2, horizon, theme)}
</g>
<rect x="${panel.x + 0.5}" y="${panel.y + 0.5}" width="${panel.w - 1}" height="${panel.h - 1}" rx="16" fill="none" stroke="${theme.panelStroke}" stroke-width="1"/>
${texts.join("\n")}`;
  const css = motionCss(themeCss(narrow) + sceneCss() + spriteArt.css);
  return svgDocument({
    width,
    height,
    label: `${config.motto} Night water, moon, and the kanji 綴 in the stars.`,
    css,
    body,
  });
}

function wavePath(y, from, to, amp, length) {
  let d = `M${from} ${y}`;
  let dir = -1;
  for (let x = from; x < to; x += length / 2) {
    const cx = x + length / 4;
    const ex = x + length / 2;
    d += `Q${cx} ${y + dir * amp} ${ex} ${y}`;
    dir *= -1;
  }
  return d;
}

function labelSvg({ config, theme, narrow, italic }) {
  const width = narrow ? 420 : 900;
  const height = narrow ? 86 : 78;
  const title = config.label;
  const titleSize = narrow ? 26 : 28;
  const titleX = narrow ? 20 : 28;
  const titleY = narrow ? 36 : 46;
  const titleW = textWidth(italic, title, titleSize);
  const waveY = narrow ? 62 : 48;
  const waveStart = narrow ? 16 : titleX + titleW + 22;
  const diamond = narrow ? 392 : 860;
  const wave = `<g class="mv wave" fill="none" stroke="${theme.gold}" stroke-width="1.4" opacity="0.9">
    <path d="${wavePath(waveY, waveStart - 48, width + 48, 5, 48)}"/>
    <path d="${wavePath(waveY + 6, waveStart - 48, width + 48, 3, 48)}" opacity="0.45"/>
  </g>`;
  const clip = `<clipPath id="wash"><rect x="${waveStart}" y="0" width="${Math.max(0, diamond - 18 - waveStart)}" height="${height}"/></clipPath>`;
  const mark = pixelDiamond(diamond, narrow ? 24 : 36, theme);
  const body = `${drawText(italic, title, titleX, titleY, titleSize, theme, narrow, "ink", "start")}
${clip}
<g clip-path="url(#wash)">${wave}</g>
${mark}`;
  return svgDocument({
    width,
    height,
    label: title,
    css: motionCss(themeCss(narrow) + sceneCss()),
    body,
  });
}

function pixelDiamond(cx, cy, theme) {
  const cells = [];
  for (let y = -3; y <= 3; y += 1) {
    const reach = 3 - Math.abs(y);
    for (let x = -reach; x <= reach; x += 1) {
      const edge = Math.abs(x) === reach || Math.abs(y) === 3;
      const fill = x === 0 && y === 0 ? theme.star : edge ? theme.gold : "#7ad7f8";
      cells.push(`<rect x="${cx + x * 3}" y="${cy + y * 3}" width="3" height="3" fill="${fill}"/>`);
    }
  }
  return `<g shape-rendering="crispEdges">${cells.join("")}</g>`;
}

function hrefFor(name) {
  const sha = process.env.ASSET_SHA;
  const repo = process.env.GITHUB_REPOSITORY || "Jatinprajapati7869/jatinprajapati7869";
  if (!sha) return `assets/${name}`;
  return `https://raw.githubusercontent.com/${repo}/${sha}/assets/${name}`;
}

async function main() {
  const config = loadConfig();
  const sprite = readJson("data/sprite.json");
  assertSprite(sprite);
  const kanji = loadKanji();
  const live = await loadLive(config);
  const photo = fs.readFileSync(path.join(ROOT, "data/portrait.jpg")).toString("base64");
  const regular = loadFont(REGULAR);
  const italic = loadFont(ITALIC);
  const phase = moonPhase(new Date());
  const readmeOnly = process.argv.includes("--readme-only");
  fs.mkdirSync(ASSETS, { recursive: true });
  if (!readmeOnly) {
    for (const narrow of [false, true]) {
      for (const name of narrow ? ["light"] : ["dark", "light"]) {
        const theme = THEMES[narrow ? "light" : name];
        const fileTheme = narrow ? "narrow" : name;
        writeIfChanged(
          path.join(ASSETS, `header-${fileTheme}.svg`),
          headerSvg({ config, theme, narrow, regular, italic, photo }),
        );
        writeIfChanged(
          path.join(ASSETS, `hero-${fileTheme}.svg`),
          heroSvg({ config, live, theme, narrow, sprite, kanji, phase, regular, italic }),
        );
        writeIfChanged(
          path.join(ASSETS, `label-${fileTheme}.svg`),
          labelSvg({ config, theme, narrow, italic }),
        );
        if (narrow) break;
      }
    }
  }
  writeIfChanged(path.join(ROOT, "README.md"), readme(config, live, hrefFor));
  console.log(`rendered moon phase ${phase.toFixed(3)} lately ${live.lately} repos ${live.publicRepos}`);
}

main();
