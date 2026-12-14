'use strict';
// Epoch One's own icon (apple-touch-icon and favicon.ico): an embossed orange coin, drawn pixel by pixel. Plain JS, no libraries.
const { encodePng } = require('./png');

// ---- the symbols, as yes/no shapes on a plane from -1 to 1 (up is positive) ----
function inPoly(x, y, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const hexPts = (r) => [0, 1, 2, 3, 4, 5].map((k) => [r * Math.cos(Math.PI / 6 + k * Math.PI / 3), r * Math.sin(Math.PI / 6 + k * Math.PI / 3)]);
const HEX_O = hexPts(0.58), HEX_M = hexPts(0.44), HEX_I = hexPts(0.17);
const BOLT = [[0.1, 0.62], [-0.32, -0.04], [-0.03, -0.04], [-0.13, -0.62], [0.33, 0.1], [0.05, 0.1]];
const DIAMOND = [[0, 0.58], [0.5, 0.16], [0, -0.6], [-0.5, 0.16]];
const STAR = (() => { const p = []; for (let k = 0; k < 10; k++) { const r = k % 2 ? 0.26 : 0.62, a = Math.PI / 2 + k * Math.PI / 5; p.push([r * Math.cos(a), r * Math.sin(a)]); } return p; })();
const STAR_S = STAR.map((p) => [p[0] * 0.42, p[1] * 0.42 - 0.02]);
const shield = (k) => [[-0.42 * k, 0.5 * k], [0.42 * k, 0.5 * k], [0.42 * k, 0.04 * k], [0, -0.6 * k], [-0.42 * k, 0.04 * k]];
const SHIELD_O = shield(1), SHIELD_I = shield(0.66);
const GLYPHS = {
  gear: (x, y) => { const r = Math.hypot(x, y), a = Math.atan2(y, x), R = Math.cos(8 * a) > 0 ? 0.6 : 0.46; return r < R && r > 0.2; },
  block: (x, y) => (inPoly(x, y, HEX_O) && !inPoly(x, y, HEX_M)) || inPoly(x, y, HEX_I),
  chip: (x, y) => {
    const ax = Math.abs(x), ay = Math.abs(y);
    if (ax < 0.34 && ay < 0.34) return !(ax < 0.2 && ay < 0.2) || (ax < 0.08 && ay < 0.08);
    for (const p of [-0.2, 0, 0.2]) { if (Math.abs(x - p) < 0.045 && ay >= 0.34 && ay < 0.56) return true; if (Math.abs(y - p) < 0.045 && ax >= 0.34 && ax < 0.56) return true; }
    return false;
  },
  bolt: (x, y) => inPoly(x, y, BOLT),
  diamond: (x, y) => inPoly(x, y, DIAMOND) && !(Math.abs(y - 0.16) < 0.022 && Math.abs(x) < 0.46) && !(Math.abs(x) < 0.022 && y < 0.16),
  star: (x, y) => inPoly(x, y, STAR),
  shield: (x, y) => (inPoly(x, y, SHIELD_O) && !inPoly(x, y, SHIELD_I)) || inPoly(x, y + 0.02, STAR_S),
  key: (x, y) => {
    const r = Math.hypot(x + 0.28, y);
    if (r < 0.27 && r > 0.11) return true;
    if (x > -0.06 && x < 0.58 && Math.abs(y) < 0.07) return true;
    return (x > 0.34 && x < 0.43 && y < -0.05 && y > -0.22) || (x > 0.48 && x < 0.57 && y < -0.05 && y > -0.18);
  },
  // the flagship: a block with a star in the middle
  genesis: (x, y) => (inPoly(x, y, HEX_O) && !inPoly(x, y, HEX_M)) || inPoly(x, y, STAR.map((p) => [p[0] * 0.6, p[1] * 0.6])),
};

// ---- the picture ----
const hex3 = (h) => { const n = parseInt(h.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const scale = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const R_COIN = 0.84, R_FACE = 0.66;

function shade(u, v, M) {
  const P = M.p, r = Math.hypot(u, v);
  // page backdrop: a pale gradient with faint diagonal stripes, like a 2011 header strip
  let col = mix(M.bgTop, M.bgBot, (1 - v) / 2);
  if ((((u + v) * 9) % 1 + 1) % 1 < 0.5) col = scale(col, 0.985);
  // soft shadow under the coin
  const ds = Math.hypot(u - 0.035, v + 0.06) - R_COIN;
  if (ds < 0.14) col = mix(col, [20, 30, 50], 0.34 * (1 - smooth(Math.max(0, ds + 0.02) / 0.16)));
  if (r > R_COIN) return col;
  // the rim: lit from the top left
  const lit = (-u * 0.6 + v * 0.8) / R_COIN;
  let c;
  if (r > R_FACE + 0.03) {
    c = mix(P.c, P.b, clamp01(0.5 + 0.55 * lit));
    const a = Math.atan2(v, u);
    if (M.edge === 'reeded' && Math.sin(a * 60) > 0.1 && r > 0.73) c = scale(c, 0.84);
    else if (M.edge === 'dashed' && Math.sin(a * 28) > 0.55 && r > 0.72) c = scale(c, 0.8);
    else if (M.edge === 'beaded') { const rr = 0.785, aa = a * 40; const dx = (r - rr) * 40, dy = Math.sin(aa); if (dx * dx + dy * dy * 0.6 < 0.45) c = mix(c, P.hi, 0.55); }
    if (r > R_COIN - 0.014) c = scale(P.c, 0.65);
    else if (r > R_COIN - 0.03) c = mix(c, P.hi, 0.25);
  } else if (r > R_FACE) {
    c = scale(P.c, 0.72); // the groove between rim and face
  } else {
    // the face is a gentle bowl: dark at the top left, light at the bottom right
    c = mix(P.a, P.hi, clamp01(0.5 - 0.5 * (-u * 0.5 + v * 0.85) / R_FACE) * 0.7);
    const g = M.glyph, d = 0.02;
    if (g(u, v)) c = mix(P.b, P.hi, clamp01(0.45 + 0.5 * (-u * 0.55 + v * 0.8)));
    else if (g(u - d, v + d)) c = scale(c, 0.68);
    else if (g(u + d * 0.7, v - d * 0.7)) c = mix(c, P.hi, 0.55);
  }
  // the gloss: a pale lens across the top half
  const e = (u / 0.7) ** 2 + ((v - 0.5) / 0.34) ** 2;
  if (e < 1 && r < R_COIN - 0.02) c = mix(c, [255, 255, 255], 0.14 + 0.3 * Math.pow(1 - e, 0.8));
  return c;
}
function render(model, size) {
  const SS = 2, out = Buffer.alloc(size * size * 3);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const u = ((px + (sx + 0.5) / SS) / size) * 2 - 1, v = 1 - ((py + (sy + 0.5) / SS) / size) * 2, c = shade(u, v, model);
      r += c[0]; g += c[1]; b += c[2];
    }
    const o = (py * size + px) * 3, n = SS * SS;
    out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n);
  }
  return encodePng(out, size, size);
}
const BRAND = { p: { a: hex3('#f7931a'), b: hex3('#ffd27a'), c: hex3('#8f5200'), hi: hex3('#fff0cf') }, glyph: GLYPHS.block, edge: 'beaded', bgTop: hex3('#eef3fa'), bgBot: hex3('#b9cde4') };
const cache = new Map();
// the site's icon: an orange coin with a hex block, drawn once per size
function brandPng(size) { size = size || 180; if (!cache.has(size)) cache.set(size, render(BRAND, size)); return cache.get(size); }

module.exports = { brandPng };
