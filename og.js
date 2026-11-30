'use strict';
// ogBit coins: eight original embossed coin badges in two teams, drawn by code from a server secret.
// Miners are the odd-job rig and hardware coins (gear, block, chip, bolt). Traders are the exchange coins (diamond, star, shield, key).
// Even slots are miners and odd slots are traders, so the teams stay level. Each picture is a flat 2011-style coin: bevelled rim,
// embossed symbol and a glossy highlight. Plain JS, no libraries; the PNG is drawn pixel by pixel.
const crypto = require('crypto');
const { encodePng } = require('./png');

// ---- looks: metals (a = face, b = light rim, c = dark edge, hi = highlight) ----
const METALS = [
  { n: 'Gold', a: '#e8a317', b: '#ffd45e', c: '#8f5f04', hi: '#fff0a8' },
  { n: 'Orange', a: '#f7931a', b: '#ffbb66', c: '#9b5200', hi: '#ffe2b8' },
  { n: 'Silver', a: '#a9b3c1', b: '#e6ebf2', c: '#667080', hi: '#ffffff' },
  { n: 'Copper', a: '#c9743f', b: '#eea577', c: '#763a17', hi: '#ffdcc4' },
  { n: 'Steel blue', a: '#5b8cc4', b: '#9fc6ee', c: '#2f537e', hi: '#dfeeff' },
  { n: 'Green', a: '#56a658', b: '#a0dc9b', c: '#2c6630', hi: '#defad9' },
  { n: 'Violet', a: '#8a6cc6', b: '#bda6ea', c: '#523b88', hi: '#ece2ff' },
  { n: 'Rose', a: '#d4698a', b: '#f2a4bd', c: '#85324d', hi: '#ffe0ea' },
];
const SPECIES = {
  miner: {
    gear: { name: 'Gear', w: 14, looks: [0, 1, 3, 2] },
    block: { name: 'Block', w: 14, looks: [1, 4, 2, 5] },
    chip: { name: 'Chip', w: 12, looks: [5, 4, 2, 0] },
    bolt: { name: 'Bolt', w: 12, looks: [0, 6, 1, 4] },
  },
  trader: {
    diamond: { name: 'Diamond', w: 14, looks: [4, 6, 2, 5] },
    star: { name: 'Star', w: 14, looks: [0, 1, 7, 2] },
    shield: { name: 'Shield', w: 12, looks: [2, 4, 5, 3] },
    key: { name: 'Key', w: 12, looks: [0, 3, 6, 7] },
  },
};
for (const team of Object.values(SPECIES)) for (const sp of Object.values(team)) sp.looks = sp.looks.map((i) => METALS[i]);
const EDGES = [['plain', 30], ['reeded', 30], ['beaded', 22], ['dashed', 18]];
const BGS = [['#f6f9fd', '#d4e3f3'], ['#fffaf0', '#f0e0bd'], ['#f3faf1', '#d0e7cc'], ['#faf3fa', '#e5d2e8']];
const NAMES = {
  miner: ['NONCE', 'HASHY', 'GPURIG', 'CPUMINER', 'BLOCKHEAD', 'ORPHAN', 'DIFFICULTY', 'MEGAHASH', 'GIGAHASH', 'FPGA', 'OVERCLOCK', 'SHA256', 'RIGGY', 'POOLBOY', 'TARGET', 'MIDSTATE', 'SOLOMINE', 'HALVING', 'TERAHASH', 'WATTAGE', 'HEATSINK', 'CRUNCH', 'GRINDER', 'DUSTY', 'PICKAXE', 'MOTHERBOARD', 'FANSPEED', 'BITSHIFT'],
  trader: ['BIDASK', 'ORDERBOOK', 'SPREAD', 'MARGIN', 'LIQUID', 'VOLUME', 'BULLISH', 'BEARISH', 'WALLET', 'PEGGED', 'MOONBOY', 'HODLER', 'ALTCOIN', 'TRADEBOT', 'ARBITRAGE', 'SLIPPAGE', 'LIMITBUY', 'STOPLOSS', 'DEPTH', 'CANDLES', 'TICKTOCK', 'CHARTIST', 'BROKER', 'DEALER', 'PUNTER', 'FLOOR', 'THEPIT', 'MIDPOINT'],
};

// ---- classes: each is an ability that works from real chain numbers (fn names the report in report.js) ----
const ROLES = {
  SCANNER: { team: 'miner', fn: 'HUNTER', blurb: 'Scans the launch block and tells you which wallets got in first.' },
  BOOKKEEPER: { team: 'miner', fn: 'ARCHIVIST', blurb: 'Keeps the milestone log, one entry for every step up the curve.' },
  PROSPECTOR: { team: 'miner', fn: 'SCOUT', blurb: 'Counts the holders and keeps digging for new ones.' },
  RECORDER: { team: 'miner', fn: 'COURIER', blurb: 'Writes down the coin’s best days, so the all-time highs are on file.' },
  WATCHMAN: { team: 'trader', fn: 'SENTRY', blurb: 'Keeps an eye on the dev wallet and the top ten holders.' },
  TICKER: { team: 'trader', fn: 'ANALYST', blurb: 'Tracks the market cap against where it started and where it peaked.' },
  ESCROW: { team: 'trader', fn: 'WARDEN', blurb: 'Works out exactly what a big sale would do to the price.' },
  NOTARY: { team: 'trader', fn: 'AUDITOR', blurb: 'Checks that the mint and freeze authority are revoked before anything else.' },
};
const ABILITIES = {
  SCANNER: { name: 'Launch Block Scan', fn: 'HUNTER', does: 'Finds the wallets that bought in the same block as the launch or the next, and how much of the supply they hold now.' },
  BOOKKEEPER: { name: 'Milestone Log', fn: 'ARCHIVIST', does: 'Writes down the moment the coin first passes 25%, 50%, 75% and 90% of the curve, and when it graduates.' },
  PROSPECTOR: { name: 'Holder Radar', fn: 'SCOUT', does: 'Tracks how many wallets hold the coin and how that count has changed since it first looked.' },
  RECORDER: { name: 'Record Board', fn: 'COURIER', does: 'Keeps the coin’s records: its highest market cap, most holders and furthest curve progress, with when each was seen.' },
  WATCHMAN: { name: 'Dev Watch', fn: 'SENTRY', does: 'Watches the dev wallet and the top ten holders, and raises a flag if the dev’s share drops.' },
  TICKER: { name: 'Cap Tracker', fn: 'ANALYST', does: 'Follows market cap against where it started and where it peaked, and shows how far it is from the high.' },
  ESCROW: { name: 'Sell Impact', fn: 'WARDEN', does: 'Uses the curve’s real reserves to work out what would happen if the dev or the biggest holder sold everything right now.' },
  NOTARY: { name: 'Authority Audit', fn: 'AUDITOR', does: 'Reads the token itself and says whether its mint authority and freeze authority are revoked.' },
  FLAGSHIP: { name: 'Command Sweep', fn: 'FLAGSHIP', does: 'Runs every other coin’s ability on the coin at once and reports the headline from each.' },
};
const TEAM_ROLES = { miner: Object.keys(ROLES).filter((k) => ROLES[k].team === 'miner'), trader: Object.keys(ROLES).filter((k) => ROLES[k].team === 'trader') };

function prng(seedBytes) {
  let a = seedBytes.readUInt32LE(0) ^ seedBytes.readUInt32LE(4);
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pickW(list, r) { const tot = list.reduce((a, x) => a + x[1], 0); let t = r * tot; for (const x of list) { t -= x[1]; if (t < 0) return x; } return list[list.length - 1]; }

// ---- traits: the same look is never handed out twice in one set ----
const traitCache = new Map();
function traitsFor(slot, secret) {
  const ck = String(secret);
  let list = traitCache.get(ck);
  if (!list) { list = { rnd: prng(crypto.createHmac('sha256', ck).update('ogbit').digest()), items: [], seen: new Set(), names: new Set(), kinds: new Set() }; traitCache.set(ck, list); }
  while (list.items.length <= slot) {
    const idx = list.items.length, team = idx % 2 === 0 ? 'miner' : 'trader', sp = SPECIES[team], keys = Object.keys(sp);
    let t, key, tries = 0;
    do {
      const k = pickW(keys.map((x) => [x, sp[x].w]), list.rnd())[0], look = Math.floor(list.rnd() * sp[k].looks.length);
      t = { team, species: k, look, edge: pickW(EDGES, list.rnd())[0], bg: Math.floor(list.rnd() * BGS.length), seed: Math.floor(list.rnd() * 1e9) };
      key = [k, look, t.edge].join('|');
      tries++;
    } while ((list.seen.has(key) || (tries < 120 && list.kinds.has(t.species + t.look) && list.kinds.size < keys.length * 4)) && tries < 200);
    list.seen.add(key); list.kinds.add(t.species + t.look);
    let nm, nt = 0;
    do { nm = NAMES[team][Math.floor(list.rnd() * NAMES[team].length)]; nt++; } while (list.names.has(nm) && nt < 200);
    list.names.add(nm);
    t.name = nm; t.role = TEAM_ROLES[team][Math.floor(list.rnd() * TEAM_ROLES[team].length)];
    list.items.push(t);
  }
  return list.items[slot];
}
function agentFor(slot, secret) {
  const t = traitsFor(slot, secret), sp = SPECIES[t.team][t.species];
  return { name: t.name, role: t.role, team: t.team === 'miner' ? 'MINER' : 'TRADER', blurb: ROLES[t.role].blurb, ability: ABILITIES[t.role], chassis: sp.looks[t.look].n, breed: sp.name, accessory: t.edge === 'plain' ? null : t.edge };
}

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
function modelFor(slot, secret) {
  const t = traitsFor(slot, secret), look = SPECIES[t.team][t.species].looks[t.look], bg = BGS[t.bg];
  return { p: { a: hex3(look.a), b: hex3(look.b), c: hex3(look.c), hi: hex3(look.hi) }, glyph: GLYPHS[t.species], edge: t.edge, bgTop: hex3(bg[0]), bgBot: hex3(bg[1]) };
}
const FLAG = { p: { a: hex3('#e8a317'), b: hex3('#ffd45e'), c: hex3('#8f5f04'), hi: hex3('#fff0a8') }, glyph: GLYPHS.genesis, edge: 'beaded', bgTop: hex3('#eef3fa'), bgBot: hex3('#b9cde4') };

// ---- flat pictures for logos and tiles, cached because drawing one takes a moment ----
const picCache = new Map();
function cached(key, size, draw) {
  const k = key + ':' + size; let b = picCache.get(k);
  if (!b) { b = draw(); picCache.set(k, b); if (picCache.size > 120) picCache.delete(picCache.keys().next().value); }
  return b;
}
const png = (slot, secret, size) => cached('a' + secret + ':' + slot, size || 512, () => render(modelFor(slot, secret), size || 512));
const founderPng = (size) => cached('flag', size || 512, () => render(FLAG, size || 512));

// a coin outline, as runs of cells on a 64 x 64 grid, kept for the pages' small icon
function silhouette() {
  const runs = [];
  for (let y = 0; y < 64; y++) { let x = 0; while (x < 64) { const on = (px) => Math.hypot(px - 31.5, y - 31.5) <= 29.5; if (!on(x)) { x++; continue; } let n = 1; while (x + n < 64 && on(x + n)) n++; runs.push([y, x, n]); x += n; } }
  return runs;
}

module.exports = { png, founderPng, silhouette, traitsFor, agentFor, ROLES, ABILITIES, SPECIES };
