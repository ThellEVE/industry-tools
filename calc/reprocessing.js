// Compressed ore buying plans. Ported from Triff.Tools, backend/routes/orePlanner.js and
// frontend/src/pages/CompressedOrePlanner.tsx (GPL-3.0-or-later).
export const MINERALS = ['Tritanium', 'Pyerite', 'Mexallon', 'Isogen', 'Nocxium', 'Zydrine', 'Megacyte', 'Morphite'];
export const MINERAL_IDS = { Tritanium: 34, Pyerite: 35, Mexallon: 36, Isogen: 37, Nocxium: 38, Zydrine: 39, Megacyte: 40, Morphite: 11399 };
export const BATCH = 100;     // units of compressed ore per reprocessing batch
export const MINERAL_M3 = 0.01;
const LP_LIMIT = 5e9, MAX_STEPS = 10000;

// b: { rig: 0|0.01|0.03, security: 0|0.06|0.12, structure: 0|0.02|0.055, implant, reprocessing, efficiency, ore }, skills as levels
export const refineRate = b => Math.min(1, (0.5 + b.rig) * (b.rig ? 1 + b.security : 1) * (1 + b.structure) * (1 + 0.03 * b.reprocessing) * (1 + 0.02 * b.efficiency) * (1 + 0.02 * b.ore) * (1 + b.implant));

// Accepts "89.6", "89.6%" or "0.896"
export function parseRate(text) {
  const v = parseFloat(String(text).replace(/[\s%]/g, ''));
  return Number.isNaN(v) ? 0 : Math.min(1, Math.max(0, v > 1 ? v / 100 : v));
}
// One mineral per line, name and amount in either order. Commas and dots before three digits are thousands, otherwise decimals.
export function parseNeeds(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = MINERALS.find(m => line.toLowerCase().includes(m.toLowerCase())), n = line.match(/\d[\d_,.]*/);
    if (m && n) out[m] = (out[m] || 0) + parseInt(n[0].replace(/[.,]\d{0,2}$/, '').replace(/\D/g, ''), 10);
  }
  return out;
}

const yields = (ore, batches, rate) => Object.fromEntries(MINERALS.map(m => [m, Math.floor(batches * (ore.perBatch[m] || 0) * rate)]));
const total = (rows, m) => rows.reduce((s, r) => s + r.yields[m], 0);

function blend(ores, cost, weight) {
  const scale = f => { const v = ores.map(f), lo = Math.min(...v), span = Math.max(...v) - lo || 1; return o => (f(o) - lo) / span; };
  const c = scale(cost), v = scale(o => BATCH * o.m3);
  return o => weight * c(o) + (1 - weight) * v(o);
}

// ores: [{name, typeId, m3, perBatch}]. need: {mineral: units}. unitPrice: ore => price or null
// opt: { rate, strategy: 'cost'|'m3'|'batches'|'blend', weight }. -> { rows: [{ore, batches, yields}], short: {mineral: units}, unpriced: [ore] }
// When cost matters, ores nobody is selling are left out of the plan and returned in unpriced.
export function planOres(offered, need, unitPrice, opt, solver) {
  const cost = o => BATCH * unitPrice(o), byCost = opt.strategy === 'cost' || opt.strategy === 'blend';
  const ores = byCost ? offered.filter(o => unitPrice(o) != null) : offered, unpriced = offered.filter(o => !ores.includes(o));
  const score = { cost, m3: o => BATCH * o.m3, batches: () => 1, blend: opt.strategy === 'blend' ? blend(ores, cost, opt.weight) : null }[opt.strategy];
  const bought = new Map(), makeable = m => ores.some(o => o.perBatch[m] > 0);     // asking for one nothing makes would sink the whole plan
  if (MINERALS.reduce((s, m) => s + (need[m] || 0), 0) <= LP_LIMIT) {
    // The linear program gives the best mix in fractions of a batch. Rounding can leave it slightly short, which the loop below makes up.
    const variables = Object.fromEntries(ores.map((o, i) => ['x' + i, { obj: score(o), ...Object.fromEntries(MINERALS.map(m => [m, (o.perBatch[m] || 0) * opt.rate])) }]));
    const s = solver.Solve({ optimize: 'obj', opType: 'min', constraints: Object.fromEntries(MINERALS.map(m => [m, { min: makeable(m) ? need[m] || 0 : 0 }])), variables });
    if (s?.feasible !== false) ores.forEach((o, i) => { const b = Math.round(s['x' + i] || 0); if (b > 0) bought.set(o, b); });
  }
  const left = Object.fromEntries(MINERALS.filter(makeable).map(m => [m, Math.max(0, (need[m] || 0) - [...bought].reduce((s, [o, b]) => s + yields(o, b, opt.rate)[m], 0))]));
  for (let i = 0; i < MAX_STEPS; i++) {
    const main = Object.keys(left).reduce((a, m) => a && left[a] >= left[m] ? a : m, null);
    if (!main || left[main] <= 0) break;
    const each = o => (o.perBatch[main] || 0) * opt.rate, useful = ores.filter(o => each(o) > 0);
    const worth = o => score(o) / each(o), best = useful.reduce((a, o) => worth(o) < worth(a) ? o : a);
    const batches = Math.max(1, Math.ceil(left[main] / each(best))), got = yields(best, batches, opt.rate);
    bought.set(best, (bought.get(best) || 0) + batches);
    for (const m in left) left[m] = Math.max(0, left[m] - got[m]);
  }
  const rows = [...bought].map(([ore, batches]) => ({ ore, batches, yields: yields(ore, batches, opt.rate) })).sort((a, b) => b.batches - a.batches);
  return { rows, short: Object.fromEntries(MINERALS.map(m => [m, Math.max(0, (need[m] || 0) - total(rows, m))]).filter(([, n]) => n > 0)), unpriced };
}
