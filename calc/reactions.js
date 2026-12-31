// Reaction profit. Ported from Triff.Tools, backend/routes/reactionCalc.js (GPL-3.0-or-later).
export const SCC_SURCHARGE = 0.04;
export const RIGS = { none: 0, T1: 0.02, T2: 0.024 };
export const SECURITY = { low: 1, null: 1.1, wh: 1.1 };     // how much of the rig bonus applies
export const materialMult = (rig, security) => 1 - RIGS[rig] * SECURITY[security];

const sum = values => values.reduce((t, v) => t == null || v == null ? null : t + v, 0);     // one missing price makes the total unknown
// The game rounds to two decimals, then up, and never uses less than one of an input per run.
const materials = (base, runs, mult) => Math.max(runs, Math.ceil(Math.round(base * runs * mult * 100) / 100));

// Works out every job needed. With chain, inputs that are themselves reaction products are made, not bought.
// An intermediate used in several places is made in one job, so its runs are only rounded up once.
function plan(root, byProduct, { chain, mult, runs }) {
  const level = new Map();     // formula -> longest distance from the root, so each is planned after everything that uses it
  const visit = (f, depth, path) => {
    if (path.includes(f) || depth <= (level.get(f) ?? -1)) return;
    level.set(f, depth);
    if (chain) for (const [id] of f.inputs) if (byProduct.has(id)) visit(byProduct.get(id), depth + 1, [...path, f]);
  };
  visit(root, 0, []);
  const need = new Map(), buy = new Map(), extra = new Map(), jobs = [], add = (m, id, q) => m.set(id, (m.get(id) || 0) + q);
  for (const [formula, depth] of [...level].sort((a, b) => a[1] - b[1])) {
    const [made, per] = formula.output, r = formula === root ? runs : Math.ceil(need.get(made) / per);
    if (formula !== root) add(extra, made, per * r - need.get(made));
    const inputs = formula.inputs.map(([id, q]) => ({ id, base: q * r, qty: materials(q, r, mult) }));
    for (const { id, qty } of inputs) add(chain && level.get(byProduct.get(id)) > depth ? need : buy, id, qty);
    jobs.push({ formula, depth, runs: r, inputs });
  }
  return { jobs, buy, extra };
}

// formulas: data/reactions.json. prices: {typeId: {sell, buy}}. adjusted: {typeId: adjusted price}
// opt: { chain, runs, buyAt, sellAt, rig, security, costIndex, facilityTax, salesTax }, the last three in percent
export function reaction(formula, byProduct, prices, adjusted, opt) {
  const mult = materialMult(opt.rig, opt.security), { runs } = opt;
  const { jobs, buy, extra } = plan(formula, byProduct, { chain: opt.chain, mult, runs });
  const priced = (id, qty, side) => { const unit = prices[id]?.[side] ?? null; return { id, qty, unit, total: unit == null ? null : unit * qty }; };
  const inputs = [...buy].map(([id, q]) => priced(id, q, opt.buyAt)), output = priced(formula.output[0], formula.output[1] * runs, opt.sellAt);
  const inputCost = sum(inputs.map(x => x.total));
  const itemValue = jobs.reduce((s, j) => s + j.inputs.reduce((t, i) => t + (adjusted[i.id] ?? 0) * i.base, 0), 0);
  const fees = { system: itemValue * opt.costIndex / 100, facility: itemValue * opt.facilityTax / 100, scc: itemValue * SCC_SURCHARGE, sales: output.total == null ? null : output.total * opt.salesTax / 100 };
  const feeTotal = sum(Object.values(fees)), profit = output.total == null || inputCost == null ? null : output.total - inputCost - feeTotal;
  return { formula, chain: opt.chain, mult, runs, jobs, inputs, output, inputCost, itemValue, fees, feeTotal, profit, margin: profit != null && inputCost > 0 ? profit / inputCost : null, unpriced: [...inputs, output].filter(x => x.total == null).map(x => x.id),
    extra: [...extra].filter(([, q]) => q > 0).map(([id, q]) => priced(id, q, opt.sellAt)) };
}
export const productIndex = formulas => new Map(formulas.map(f => [f.output[0], f]));
