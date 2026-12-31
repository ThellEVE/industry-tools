// Compressed ore buying plans. Ported from Triff.Tools, backend/routes/orePlanner.js and
// frontend/src/pages/CompressedOrePlanner.tsx (GPL-3.0-or-later).
export const MINERALS = ['Tritanium', 'Pyerite', 'Mexallon', 'Isogen', 'Nocxium', 'Zydrine', 'Megacyte', 'Morphite'];
export const MINERAL_IDS = { Tritanium: 34, Pyerite: 35, Mexallon: 36, Isogen: 37, Nocxium: 38, Zydrine: 39, Megacyte: 40, Morphite: 11399 };
export const BATCH = 100;     // units of compressed ore per reprocessing batch
export const MINERAL_M3 = 0.01;
const LP_LIMIT = 5e9, MAX_STEPS = 10000;

// b: { rig: 0|0.01|0.03, security: 0|0.06|0.12, structure: 0|0.02|0.055, implant, reprocessing, efficiency, ore }, skills as levels
export const refineRate = b => Math.min(1, (0.5 + b.rig) * (b.rig ? 1 + b.security : 1) * (1 + b.structure) * (1 + 0.03 * b.reprocessing) * (1 + 0.02 * b.efficiency) * (1 + 0.02 * b.ore) * (1 + b.implant));

// Accepts "89.6", "89,6", "89.6%" or "0.896". 0 means it isn't a rate, which includes anything over 100.
export function parseRate(text) {
  const t = String(text).replace(/[\s%]/g, '').replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return 0;
  const v = +t >= 1 ? +t / 100 : +t;
  return v > 1 ? 0 : v;
}

const SCALE = { k: 1e3, m: 1e6, b: 1e9 };
const AMOUNT = /(\d[\d_,.'’]*(?:[ \u00a0\u2009\u202f]\d{3}(?!\d)[\d_,.'’]*)*)(?:[ \u00a0]?([kmb])(?![\p{L}\p{N}]))?/iu;
// digits: a number with any separators, as matched above. letter: k, m or b, if there was one
function readAmount(digits, letter) {
  const t = digits.replace(/[^\d.,]/g, '').replace(/[.,]+$/, ''), seps = t.match(/[.,]/g) || [], last = seps.at(-1), after = t.length - 1 - t.lastIndexOf(last);
  // The last separator marks decimals if it differs from the others. On its own it does too, unless three digits follow, but "1.234m" is always 1.234 million.
  const decimal = seps.length > 1 ? seps[0] !== last && seps.indexOf(last) === seps.length - 1 : seps.length === 1 && (after < 3 || (letter && last === '.'));
  const whole = decimal ? t.slice(0, t.lastIndexOf(last)) : t, v = Number(whole.replace(/\D/g, '') + (decimal ? '.' + t.slice(-after) : ''));
  return Math.floor(+(v * (SCALE[letter?.toLowerCase()] ?? 1)).toFixed(3));
}
// One typed amount, such as "400,000", "400 000" or "1.5m". -> whole units, 0 when empty, or null when it can't be read
// group: the thousands separator the field itself shows. Deleting a digit from "50,000" leaves "50,00", which means 5,000 and not 50.
export function parseAmount(text, group = ',') {
  const t = /\s/.test(group) ? text.replace(/\s/g, '') : text.trim();
  if (!t) return 0;
  const m = t.match(AMOUNT);
  if (m?.[0] !== t) return null;
  const parts = m[1].split(group);
  return readAmount(!m[2] && parts.length === 2 && parts[0].length <= 3 ? parts.join('') : m[1], m[2]);
}
// One mineral per line, name and amount in either order.
export function parseNeeds(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = MINERALS.find(m => line.toLowerCase().includes(m.toLowerCase())), n = line.match(AMOUNT);
    if (m && n) out[m] = (out[m] || 0) + readAmount(n[1], n[2]);
  }
  return out;
}

const yields = (ore, batches, rate) => Object.fromEntries(MINERALS.map(m => [m, Math.floor(batches * (ore.perBatch[m] || 0) * rate)]));
const total = (rows, m) => rows.reduce((s, r) => s + r.yields[m], 0);

// What the minerals in one batch are worth, or null when any of them has no price.
const batchWorth = (ore, mineralPrice, rate) => Object.entries(ore.perBatch).filter(([, q]) => q).reduce((s, [m, q]) => { const v = mineralPrice(m); return s == null || v == null ? null : s + v * q * rate; }, 0);
// Whether an ore costs more than limit times the minerals it refines into. False when any price needed to tell is missing.
export function overpriced(ore, unitPrice, mineralPrice, rate, limit) {
  const p = unitPrice(ore), worth = batchWorth(ore, mineralPrice, rate);
  return p != null && worth != null && p * BATCH > limit * worth;
}
// Whether the best buy order pays so little that nobody would sell to it. Real orders pay over 40% of the mineral value, and most of the rest under 5%.
export const LOWBALL = 0.4;
export function lowball(ore, unitPrice, mineralPrice, rate) {
  const p = unitPrice(ore), worth = batchWorth(ore, mineralPrice, rate);
  return p != null && worth != null && p * BATCH < LOWBALL * worth;
}

function blend(ores, cost, weight) {
  const scale = f => { const v = ores.map(f), lo = Math.min(...v), span = Math.max(...v) - lo || 1; return o => (f(o) - lo) / span; };
  const c = scale(cost), v = scale(o => BATCH * o.m3);
  return o => weight * c(o) + (1 - weight) * v(o);
}

// ores: [{name, typeId, m3, perBatch}]. need: {mineral: units}. unitPrice: ore => price or null
// opt: { rate, strategy: 'cost'|'m3'|'batches'|'blend', weight, stock: ore => units on sale, no limit if left out }
// -> { rows: [{ore, batches, yields}], short: {mineral: units}, unpriced: [ore] }
// When cost matters, ores nobody is selling are left out of the plan and returned in unpriced.
export function planOres(offered, need, unitPrice, opt, solver) {
  const cost = o => BATCH * unitPrice(o), byCost = opt.strategy === 'cost' || opt.strategy === 'blend';
  const ores = byCost ? offered.filter(o => unitPrice(o) != null) : offered, unpriced = offered.filter(o => !ores.includes(o));
  const score = { cost, m3: o => BATCH * o.m3, batches: () => 1, blend: opt.strategy === 'blend' ? blend(ores, cost, opt.weight) : null }[opt.strategy];
  const cap = new Map(ores.map(o => [o, Math.floor((opt.stock?.(o) ?? Infinity) / BATCH)])), capped = [...cap.values()].some(Number.isFinite);
  const bought = new Map(), gives = (o, m) => (o.perBatch[m] || 0) * opt.rate;
  if (capped || MINERALS.reduce((s, m) => s + (need[m] || 0), 0) <= LP_LIMIT) {
    // The linear program gives the best mix in fractions of a batch. Rounding can leave it slightly short, which the loop below makes up.
    const variables = {}, constraints = Object.fromEntries(MINERALS.map(m => [m, { min: need[m] || 0 }]));
    ores.forEach((o, i) => {
      variables['x' + i] = { obj: score(o), ...Object.fromEntries(MINERALS.map(m => [m, gives(o, m)])) };
      if (Number.isFinite(cap.get(o))) { variables['x' + i]['cap' + i] = 1; constraints['cap' + i] = { max: cap.get(o) }; }
    });
    const solve = () => solver.Solve({ optimize: 'obj', opType: 'min', constraints, variables });
    let s = solve();
    if (s?.feasible === false) {
      // Not everything can be had. Allow a shortfall, priced above any ore, so the plan still gets as much as it can.
      for (const m of MINERALS) if (need[m]) variables['short' + m] = { obj: 10 * Math.max(0, ...ores.filter(o => gives(o, m)).map(o => score(o) / gives(o, m))) || 1, [m]: 1 };
      s = solve();
    }
    if (s?.feasible !== false) ores.forEach((o, i) => { const b = Math.min(cap.get(o), Math.round(s['x' + i] || 0)); if (b > 0) bought.set(o, b); });
  }
  const left = Object.fromEntries(MINERALS.map(m => [m, Math.max(0, (need[m] || 0) - [...bought].reduce((s, [o, b]) => s + yields(o, b, opt.rate)[m], 0))]));
  const room = o => cap.get(o) - (bought.get(o) || 0);
  for (let i = 0; i < MAX_STEPS; i++) {
    const main = Object.keys(left).reduce((a, m) => a && left[a] >= left[m] ? a : m, null);
    if (!main || left[main] <= 0) break;
    const useful = ores.filter(o => gives(o, main) > 0 && room(o) > 0);
    if (!useful.length) { delete left[main]; continue; }     // nothing left to buy for this one
    const worth = o => score(o) / gives(o, main), best = useful.reduce((a, o) => worth(o) < worth(a) ? o : a);
    const batches = Math.min(room(best), Math.max(1, Math.ceil(left[main] / gives(best, main)))), got = yields(best, batches, opt.rate);
    bought.set(best, (bought.get(best) || 0) + batches);
    for (const m in left) left[m] = Math.max(0, left[m] - got[m]);
  }
  const rows = [...bought].map(([ore, batches]) => ({ ore, batches, yields: yields(ore, batches, opt.rate) })).sort((a, b) => b.batches - a.batches);
  return { rows, short: Object.fromEntries(MINERALS.map(m => [m, Math.max(0, (need[m] || 0) - total(rows, m))]).filter(([, n]) => n > 0)), unpriced };
}
