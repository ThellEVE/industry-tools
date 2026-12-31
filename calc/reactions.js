// Reaction profit. Ported from Triff.Tools, backend/routes/reactionCalc.js (GPL-3.0-or-later).
export const SCC_SURCHARGE = 0.04;
export const RIGS = { none: 0, T1: 0.02, T2: 0.024 };
export const SECURITY = { low: 1, null: 1.1, wh: 1.1 };     // how much of the rig bonus applies
export const materialMult = (rig, security) => 1 - RIGS[rig] * SECURITY[security];

const materials = (base, runs, mult) => Math.ceil(base * runs * mult);

// Works out every job needed. With chain, inputs that are themselves reaction products are made, not bought.
function plan(formula, byProduct, { chain, mult, runs, depth = 0, seen = [] }) {
  const job = { formula, depth, runs, inputs: formula.inputs.map(([id, q]) => ({ id, base: q * runs, qty: materials(q, runs, mult) })) };
  const jobs = [job], buy = new Map(), extra = new Map();
  const add = (m, id, q) => m.set(id, (m.get(id) || 0) + q);
  for (const { id, qty } of job.inputs) {
    const f = chain && byProduct.get(id);
    if (!f || f === formula || seen.includes(f)) { add(buy, id, qty); continue; }
    const r = Math.ceil(qty / f.output[1]), sub = plan(f, byProduct, { chain, mult, runs: r, depth: depth + 1, seen: [...seen, formula] });
    jobs.push(...sub.jobs);
    for (const [i, q] of sub.buy) add(buy, i, q);
    for (const [i, q] of sub.extra) add(extra, i, q);
    add(extra, id, f.output[1] * r - qty);
  }
  return { jobs, buy, extra };
}

// formulas: data/reactions.json. prices: {typeId: {sell, buy}}. adjusted: {typeId: adjusted price}
// opt: { chain, runs, buyAt, sellAt, rig, security, costIndex, facilityTax, salesTax }, the last three in percent
export function reaction(formula, byProduct, prices, adjusted, opt) {
  const mult = materialMult(opt.rig, opt.security), runs = opt.runs ?? 1;
  const { jobs, buy, extra } = plan(formula, byProduct, { chain: opt.chain, mult, runs });
  const priced = (id, qty, side) => { const unit = prices[id]?.[side] ?? 0; return { id, qty, unit, total: unit * qty }; };
  const inputs = [...buy].map(([id, q]) => priced(id, q, opt.buyAt)), output = priced(formula.output[0], formula.output[1] * runs, opt.sellAt);
  const inputCost = inputs.reduce((s, x) => s + x.total, 0);
  const itemValue = jobs.reduce((s, j) => s + j.inputs.reduce((t, i) => t + (adjusted[i.id] ?? 0) * i.base, 0), 0);
  const fees = { system: itemValue * opt.costIndex / 100, facility: itemValue * opt.facilityTax / 100, scc: itemValue * SCC_SURCHARGE, sales: output.total * opt.salesTax / 100 };
  const feeTotal = fees.system + fees.facility + fees.scc + fees.sales, profit = output.total - inputCost - feeTotal;
  return { formula, chain: opt.chain, mult, runs, jobs, inputs, output, inputCost, itemValue, fees, feeTotal, profit, margin: inputCost > 0 ? profit / inputCost : null,
    extra: [...extra].filter(([, q]) => q > 0).map(([id, q]) => priced(id, q, opt.sellAt)) };
}
export const productIndex = formulas => new Map(formulas.map(f => [f.output[0], f]));
