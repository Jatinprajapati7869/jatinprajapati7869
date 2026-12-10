// Paper cut-outs shared with chimneys.ai (its src/flora.js), built from flat pieces of colour:
// a water lily, a branch of cherry blossom with a sparrow on it, and a line of hills with a
// cabin whose chimney smokes. Each returns SVG markup in its own coordinates; the caller places
// it. `night` picks the tones that read on a dark page.

const DAY = {
  leaf: ['#2c463d', '#48695a', '#7c9c84', '#a9bfa8'],
  lily: ['#b97886', '#d9a3a8', '#edcdc8', '#f6e6df'],
  water: '#aabbd2',
  gold: '#d6ae63',
  bark: ['#3b302c', '#5c4b43'],
  blossom: ['#d992a0', '#ecc0c4', '#f6dedc'],
  bird: ['#5f4b40', '#9a7f6a', '#eadfce'],
  eye: '#1f1a17',
  far: ['#cdd5df', '#dbe1e8'],
  mid: ['#9fb0bf', '#b6c3ce'],
  near: ['#48695a', '#7c9c84'],
  pine: '#2c463d',
  cloud: ['#ecc0c4', '#f6dedc', '#efa474', '#dbe1e8', '#cdd5df'],
  cloth: ['#f6f1e7', '#d9d2c3'],
  skin: '#e3c3a2',
  wall: ['#f6f1e7', '#d9d2c3'],
  roof: ['#a8485a', '#7f2f3f'],
  window: '#9fb0bf',
  smoke: '#b6c3ce',
};
const NIGHT = {
  ...DAY,
  leaf: ['#3f6354', '#5a8270', '#86a890', '#a9bfa8'],
  water: '#5b6f96',
  bark: ['#8b7669', '#a48f82'],
  bird: ['#8a7262', '#b59a84', '#eadfce'],
  eye: '#17130f',
  far: ['#161d28', '#1b2431'],
  mid: ['#1f2937', '#273344'],
  near: ['#28423a', '#335348'],
  pine: '#1d302a',
  cloud: ['#232c3b', '#1d2532', '#2a3446', '#1d2532', '#232c3b'],
  cloth: ['#d8d3ca', '#aaa497'],
  wall: ['#3b4352', '#2c3340'],
  roof: ['#6a3340', '#4f2630'],
  window: '#f2c14e',
  smoke: '#55627a',
};

const n1 = (v) => Math.round(v * 10) / 10;
const poly = (pts, fill) => `<polygon points="${pts.map(([x, y]) => `${n1(x)},${n1(y)}`).join(' ')}" fill="${fill}"/>`;
const turn = (cx, cy, deg) => {
  const r = (deg * Math.PI) / 180;
  return (x, y) => [cx + x * Math.cos(r) - y * Math.sin(r), cy + x * Math.sin(r) + y * Math.cos(r)];
};
// A petal: a kite standing on its base point, cut down the middle into two tones.
const petal = (cx, cy, len, wid, deg, c1, c2, belly = 0.45) => {
  const T = turn(cx, cy, deg);
  const b = T(0, 0), tip = T(0, -len);
  return poly([b, T(-wid / 2, -len * belly), tip], c1) + poly([b, T(wid / 2, -len * belly), tip], c2);
};
// A lily pad: a flat ellipse with a wedge cut out, lighter on its far half.
const pad = (cx, cy, rx, ry, notch, c1, c2) => {
  const ring = (from, to) => {
    const pts = [[cx, cy]];
    for (let a = from; a <= to + 0.01; a += 20) pts.push([cx + rx * Math.cos((a * Math.PI) / 180), cy + ry * Math.sin((a * Math.PI) / 180)]);
    return pts;
  };
  return poly(ring(notch + 22, notch + 180), c1) + poly(ring(notch + 180, notch + 338), c2);
};
const disc = (cx, cy, r, fill, extra = '') => `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r)}" fill="${fill}"${extra}/>`;

// ---------- water lily ----------
// 330 wide; the water lies at y = 149 and the bloom stands about 74 above it.
export const LILY = { width: 330, water: 149 };
export function lily(night) {
  const C = night ? NIGHT : DAY;
  const bloom = (cx, cy, k) =>
    [
      [[-74, 74, -46, 46, -18, 18], 74, 34, C.lily[0], C.lily[1]],
      [[-56, 56, -28, 28, 0], 58, 30, C.lily[1], C.lily[2]],
      [[-16, 16], 44, 24, C.lily[2], C.lily[3]],
    ].map(([angles, len, wid, c1, c2]) => angles.map((a) => petal(cx, cy, len * k, wid * k, a, c1, c2)).join('')).join('');
  let s = '';
  // what the water gives back: the bloom again, flattened and faint
  s += `<g opacity="0.17" transform="matrix(1 0 0 -0.42 0 ${n1(LILY.water * 1.42)})">${bloom(162, 138, 1)}</g>`;
  s += pad(78, 150, 58, 15, 200, C.leaf[0], C.leaf[1]);
  s += pad(248, 146, 46, 12, 320, C.leaf[1], C.leaf[2]);
  s += pad(172, 160, 34, 9, 250, C.leaf[0], C.leaf[2]);
  s += pad(308, 156, 22, 6, 160, C.leaf[2], C.leaf[3]);
  s += bloom(162, 138, 1) + poly([[153, 138], [162, 123], [171, 138]], C.gold);
  // a second, smaller bloom on the far pad, and a bud still closed
  s += bloom(252, 142, 0.42) + poly([[248.5, 142], [252, 136], [255.5, 142]], C.gold);
  s += petal(60, 140, 38, 20, -8, C.lily[0], C.lily[1]) + petal(60, 140, 30, 14, 10, C.lily[1], C.lily[2]);
  return s;
}

// ---------- cherry blossom, with a sparrow ----------
// 440 × 190: the branch comes in from the top right corner and thins as it goes left.
// Loose petals carry the class `pf` (see PETAL_FALL).
export const BLOSSOM = { width: 440, height: 190 };
export const PETAL_FALL = '@keyframes pf{0%{transform:translate(0,-10px) rotate(0);opacity:0}12%{opacity:.9}80%{opacity:.7}100%{transform:translate(-46px,120px) rotate(200deg);opacity:0}}.pf{transform-box:fill-box;transform-origin:center;animation:pf 11s linear infinite}';
export function blossom(night) {
  const C = night ? NIGHT : DAY;
  let s = '';
  s += poly([[440, 6], [440, 22], [300, 78], [296, 66]], C.bark[0]);
  s += poly([[300, 78], [296, 66], [176, 60], [178, 70]], C.bark[1]);
  s += poly([[178, 70], [176, 60], [70, 112], [74, 118]], C.bark[0]);
  s += poly([[258, 68], [264, 72], [228, 132], [224, 130]], C.bark[1]);
  s += poly([[352, 50], [358, 46], [384, 104], [380, 106]], C.bark[1]);
  s += poly([[134, 84], [138, 88], [108, 150], [105, 148]], C.bark[1]);
  const flower = (x, y, r, rot) => {
    let f = '';
    for (let k = 0; k < 5; k++) f += petal(x, y, r, r * 0.95, rot + 72 * k, C.blossom[k % 2 ? 1 : 2], C.blossom[k % 2 ? 0 : 1], 0.62);
    return f + poly([[x - 3, y - 3], [x + 3, y - 3], [x + 3, y + 3], [x - 3, y + 3]], C.gold);
  };
  for (const [x, y, r, rot] of [[296, 62, 24, 10], [224, 134, 21, 40], [176, 56, 19, 0], [116, 92, 22, 24], [382, 108, 20, 60], [70, 118, 17, 12], [338, 40, 15, 30], [106, 152, 18, 50], [408, 30, 14, 0]]) s += flower(x, y, r, rot);
  for (const [x, y] of [[250, 96], [150, 72], [316, 92], [96, 104], [128, 128], [366, 76]]) s += petal(x, y, 13, 10, 20, C.blossom[0], C.blossom[1], 0.6);
  const B = C.bird;
  s +=
    poly([[212, 54], [196, 48], [200, 58]], B[0]) + // tail
    poly([[210, 56], [232, 46], [244, 56], [226, 66]], B[1]) + // body
    poly([[218, 60], [240, 58], [228, 66]], B[2]) + // belly
    poly([[216, 54], [232, 50], [226, 61]], B[0]) + // wing
    poly([[234, 42], [244, 43], [246, 52], [236, 52]], B[1]) + // head
    poly([[244, 45], [251, 47], [244, 49]], C.gold) + // beak
    poly([[239, 45], [241, 45], [241, 47], [239, 47]], C.eye) +
    poly([[224, 65], [225, 65], [225, 71], [224, 71]], B[0]) +
    poly([[230, 65], [231, 65], [231, 71], [230, 71]], B[0]);
  // petals that have let go
  for (const [x, y, d] of [[210, 150, 0], [300, 120, 3.7], [140, 160, 7.2]]) {
    s += `<g transform="translate(${x} ${y})"><g class="pf" style="animation-delay:${-d}s">${petal(0, 0, 13, 11, 30, C.blossom[1], C.blossom[0], 0.6)}</g></g>`;
  }
  return s;
}

// ---------- hills, a cabin with a smoking chimney, and a figure under a parasol ----------
// Drawn 1440 wide with the ground running out at y = 300; by day the sun is coming up behind
// the far ridge, by night there is a moon and the cabin's window is lit. Smoke puffs carry the
// class `sm`, the sun's glow `sg` (see RIDGE_CSS).
export const RIDGE_CSS =
  '@keyframes sm{0%{transform:translate(0,0) scale(.45);opacity:0}18%{opacity:.75}100%{transform:translate(26px,-58px) scale(1.9);opacity:0}}.sm{transform-box:fill-box;transform-origin:center;animation:sm 7s linear infinite}' +
  '@keyframes sg{0%,100%{opacity:.5}50%{opacity:.85}}.sg{animation:sg 9s ease-in-out infinite}';
export function ridge(night) {
  const C = night ? NIGHT : DAY;
  const line = (pts, fill) => poly([...pts, [1440, 300], [0, 300]], fill);
  const lit = (rows, fill) => rows.map(([a, b, c, d, e, f]) => poly([[a, b], [c, d], [e, f], [a, f]], fill)).join('');
  let s = '';
  // thin bars of cloud that catch the light
  for (const [x, y, w, c] of [[880, 126, 120, 0], [1040, 112, 170, 1], [960, 146, 70, 2], [1150, 138, 90, 0], [300, 118, 140, 3], [470, 136, 80, 4]]) {
    s += `<rect x="${x}" y="${y}" width="${w}" height="3.4" rx="1.7" fill="${C.cloud[c]}"/>`;
  }
  s += night
    ? disc(1010, 136, 22, '#e6ebf5', ' opacity="0.9"') +
      `<circle class="sg" cx="1010" cy="136" r="32" fill="none" stroke="#e6ebf5" stroke-width="1.5" opacity="0.5"/>` +
      [[820, 122], [900, 96], [1120, 104], [1190, 128], [640, 110], [540, 128], [1300, 116], [240, 108]].map(([x, y], i) => `<rect class="tw" style="animation-delay:${-i * 0.6}s" x="${x}" y="${y}" width="3" height="3" fill="#e6ebf5"/>`).join('')
    : `<circle class="sg" cx="1010" cy="176" r="62" fill="#efa474" opacity="0.5"/>` + disc(1010, 176, 50, '#efa474') + disc(1010, 176, 38, '#e2814d');
  const far = [[0, 212], [110, 172], [250, 202], [380, 150], [520, 198], [660, 160], [800, 206], [940, 178], [1090, 202], [1230, 158], [1340, 190], [1440, 176]];
  const mid = [[0, 242], [160, 198], [300, 234], [470, 190], [640, 240], [820, 214], [1000, 246], [1180, 206], [1320, 238], [1440, 216]];
  const near = [[0, 272], [200, 240], [420, 264], [640, 246], [860, 272], [1100, 250], [1300, 270], [1440, 256]];
  s += line(far, C.far[0]);
  s += lit([[250, 202, 380, 150, 420, 300], [520, 198, 660, 160, 700, 300], [1090, 202, 1230, 158, 1270, 300]], C.far[1]);
  s += line(mid, C.mid[0]);
  s += lit([[0, 242, 160, 198, 210, 300], [300, 234, 470, 190, 520, 300], [1000, 246, 1180, 206, 1230, 300]], C.mid[1]);

  // the cabin stands on the middle ridge, where it rises to 820
  const [hx, hy] = [790, 220];
  let cabin = '';
  // smoke first, so it rises from behind the chimney
  for (let k = 0; k < 4; k++) cabin += `<g transform="translate(${hx + 27} ${hy - 44})"><circle class="sm" style="animation-delay:${n1(-k * 1.75)}s" r="5" fill="${C.smoke}"/></g>`;
  cabin += poly([[hx + 23, hy - 26], [hx + 31, hy - 26], [hx + 31, hy - 43], [hx + 23, hy - 43]], C.bark[0]); // chimney
  cabin += poly([[hx + 22, hy - 43], [hx + 32, hy - 43], [hx + 32, hy - 46], [hx + 22, hy - 46]], C.bark[1]); // its cap
  cabin += poly([[hx, hy], [hx + 40, hy], [hx + 40, hy - 22], [hx, hy - 22]], C.wall[0]); // front wall
  cabin += poly([[hx + 26, hy], [hx + 40, hy], [hx + 40, hy - 22], [hx + 26, hy - 22]], C.wall[1]); // its shaded end
  cabin += poly([[hx - 5, hy - 21], [hx + 45, hy - 21], [hx + 33, hy - 38], [hx + 7, hy - 38]], C.roof[0]); // roof
  cabin += poly([[hx + 26, hy - 21], [hx + 45, hy - 21], [hx + 33, hy - 38]], C.roof[1]);
  cabin += poly([[hx + 7, hy], [hx + 14, hy], [hx + 14, hy - 13], [hx + 7, hy - 13]], C.bark[1]); // door
  cabin += poly([[hx + 18, hy - 8], [hx + 24, hy - 8], [hx + 24, hy - 15], [hx + 18, hy - 15]], C.window);
  if (night) cabin += `<circle class="sg" cx="${hx + 21}" cy="${hy - 11.5}" r="9" fill="${C.window}" opacity="0.25"/>`;
  s += cabin;

  s += line(near, C.near[0]);
  s += lit([[0, 272, 200, 240, 260, 300], [420, 264, 640, 246, 700, 300], [860, 272, 1100, 250, 1160, 300]], C.near[1]);
  // pines on the right-hand rise
  for (const [x, y, k] of [[1150, 252, 1], [1178, 254, 0.75], [1124, 254, 0.6]]) {
    s += poly([[x, y - 46 * k], [x - 13 * k, y - 14 * k], [x + 13 * k, y - 14 * k]], C.pine) + poly([[x, y - 30 * k], [x - 17 * k, y + 2 * k], [x + 17 * k, y + 2 * k]], C.pine) +
      poly([[x - 1.6, y], [x + 1.6, y], [x + 1.6, y + 8], [x - 1.6, y + 8]], C.bark[0]);
  }
  // a figure on the near hill, in white, under a green parasol
  const [fx, fy] = [318, 252];
  s += poly([[fx - 9, fy], [fx + 10, fy], [fx + 4, fy - 26], [fx - 3, fy - 26]], C.cloth[0]); // skirt
  s += poly([[fx + 2, fy], [fx + 10, fy], [fx + 4, fy - 26]], C.cloth[1]); // its shaded side
  s += poly([[fx - 3, fy - 26], [fx + 4, fy - 26], [fx + 3, fy - 38], [fx - 2, fy - 38]], C.cloth[0]); // bodice
  s += poly([[fx - 3, fy - 30], [fx - 16, fy - 24], [fx - 14, fy - 21], [fx - 2, fy - 26]], C.blossom[2]); // scarf, blown back
  s += disc(fx + 0.5, fy - 42, 4, C.skin);
  s += poly([[fx - 5, fy - 44], [fx + 6, fy - 44], [fx + 3, fy - 48], [fx - 2, fy - 48]], DAY.bird[0]); // hat
  s += poly([[fx + 3, fy - 34], [fx + 4.2, fy - 34], [fx + 15.2, fy - 56], [fx + 14, fy - 56]], C.bark[0]); // parasol stick
  const fan = [];
  for (let k = 0; k <= 6; k++) fan.push([fx + 15 + 22 * Math.cos(Math.PI + (k / 6) * Math.PI), fy - 56 + 12 * Math.sin(Math.PI + (k / 6) * Math.PI)]);
  for (let k = 0; k < 6; k++) s += poly([[fx + 15, fy - 55], fan[k], fan[k + 1]], C.leaf[k % 2 ? 2 : 3]);
  return s;
}
