// Keeps data/glyphs.json current: the outlines of every character the page sets in its own typefaces,
// so the page looks the same whatever fonts a visitor has. Latin comes from Baskervville (regular and
// italic); Japanese comes from Shippori Mincho (matching jatinprajapati.xyz). Both are under the SIL
// Open Font License. The fonts themselves are only downloaded (into .cache/, not committed) when the
// page needs a character the cache doesn't have yet, typically after new wording in data/config.json.
// Usage: node scripts/glyphs.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const BASKERVVILLE = 'https://raw.githubusercontent.com/google/fonts/main/ofl/baskervville';
const FONTS = {
  latin: { file: 'Baskervville.ttf', url: `${BASKERVVILLE}/Baskervville%5Bwght%5D.ttf` },
  italic: { file: 'Baskervville-Italic.ttf', url: `${BASKERVVILLE}/Baskervville-Italic%5Bwght%5D.ttf` },
  kai: { file: 'ShipporiMincho-Regular.ttf', url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/shipporimincho/ShipporiMincho-Regular.ttf' },
};

// Every font carries printable ASCII and a little punctuation; the Kai font also gets every
// non-ASCII character that appears in the config, plus common Chinese punctuation.
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const PUNCTUATION = '·—–…‘’“”©';
const CHINESE_PUNCTUATION = '，。；：、！？（）《》「」『』・ー〜～';
const config = await readFile(new URL('data/config.json', root), 'utf8');
const fromConfig = [...new Set([...config].filter((ch) => ch.codePointAt(0) > 0x7f))].join('');
const wanted = {
  latin: ASCII + PUNCTUATION,
  italic: ASCII + PUNCTUATION,
  kai: ASCII + PUNCTUATION + CHINESE_PUNCTUATION + fromConfig,
};

const cachePath = new URL('data/glyphs.json', root);
const cache = existsSync(cachePath) ? JSON.parse(await readFile(cachePath, 'utf8')) : {};
const missing = Object.fromEntries(Object.entries(wanted).map(([name, chars]) => {
  const have = cache[name]?.source === FONTS[name].url ? cache[name].glyphs : {};
  return [name, [...new Set(chars)].filter((ch) => !(ch in have) && !cache[name]?.absent?.includes(ch))];
}));
if (Object.values(missing).every((list) => !list.length)) {
  console.log('glyphs: up to date');
  process.exit(0);
}

const { default: opentype } = await import('opentype.js');
const fontDir = new URL('.cache/fonts/', root);
await mkdir(fontDir, { recursive: true });
for (const [name, { file, url }] of Object.entries(FONTS)) {
  if (!missing[name].length) continue;
  const path = new URL(file, fontDir);
  if (!existsSync(path)) {
    console.log(`glyphs: downloading ${file}`);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
    await writeFile(path, Buffer.from(await r.arrayBuffer()));
  }
  const data = await readFile(path);
  const font = opentype.parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  if (cache[name]?.source !== url) cache[name] = { source: url, upm: font.unitsPerEm, glyphs: {}, absent: [] };
  for (const ch of missing[name]) {
    const glyph = font.charToGlyph(ch);
    if (!glyph || glyph.index === 0) { cache[name].absent.push(ch); continue; }
    // Outline in font units with y pointing down, as integers.
    const d = glyph.getPath(0, 0, font.unitsPerEm).commands.map((c) => {
      const n = (v) => Math.round(v);
      if (c.type === 'M' || c.type === 'L') return `${c.type}${n(c.x)} ${n(c.y)}`;
      if (c.type === 'Q') return `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`;
      if (c.type === 'C') return `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
      return 'Z';
    }).join('');
    cache[name].glyphs[ch] = [Math.round(glyph.advanceWidth), d];
  }
  console.log(`glyphs: ${name} +${missing[name].length - cache[name].absent.filter((ch) => missing[name].includes(ch)).length}`);
}

// One glyph per line, so a change of wording shows up as a small diff.
const lines = Object.entries(cache).map(([name, font]) => {
  const glyphs = Object.entries(font.glyphs).sort(([a], [b]) => a.codePointAt(0) - b.codePointAt(0))
    .map(([ch, value]) => `   ${JSON.stringify(ch)}: ${JSON.stringify(value)}`).join(',\n');
  return ` ${JSON.stringify(name)}: {\n  "source": ${JSON.stringify(font.source)},\n  "upm": ${font.upm},\n  "absent": ${JSON.stringify(font.absent)},\n  "glyphs": {\n${glyphs}\n  }\n }`;
});
await writeFile(cachePath, `{\n${lines.join(',\n')}\n}\n`);
