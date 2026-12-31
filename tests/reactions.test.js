import test from 'node:test';
import assert from 'node:assert/strict';
import { reaction, productIndex } from '../calc/reactions.js';
import { json, prices, adjusted } from './helpers.js';

// frozen with the reference results, so a recipe change in game doesn't fail the comparison
const { formulas, names } = json('tests/fixtures/recipes/reactions.json'), byId = new Map(formulas.map(f => [f.id, f])), byProduct = productIndex(formulas);
const options = s => ({ buyAt: s.inputPricingMode, sellAt: s.outputPricingMode, rig: s.meRig === 'None' ? 'none' : s.meRig, security: s.securityStatus, costIndex: s.systemCostIndex, facilityTax: s.facilityTaxPercent, salesTax: s.taxRatePercent });
const pairs = a => a.map(x => [x.id, x.qty]).sort((a, b) => a[0] - b[0]);

test('matches Triff.Tools for one run of every formula', () => {
  let n = 0, unpriced = 0;
  for (const { settings, rows } of json('tests/fixtures/reactions.json')) for (const r of rows) {
    const f = byId.get(r.id), x = reaction(f, byProduct, prices, adjusted, { ...options(settings), chain: r.chain, runs: 1 }), at = `${names[f.output[0]]} (${r.section}, ${settings.meRig})`;
    assert.equal(r.section.replace(/-chain$/, ''), f.section, at);
    assert.ok(Math.abs(x.mult - r.mult) < 1e-12, at);
    assert.deepEqual(pairs(x.inputs), r.inputs.sort((a, b) => a[0] - b[0]), at);
    assert.deepEqual(pairs(x.extra), r.extra.sort((a, b) => a[0] - b[0]), at);
    assert.equal(Math.round(x.itemValue), r.eiv, at);
    if (x.unpriced.length) { assert.equal(x.profit, null, at); assert.equal(x.margin, null, at); unpriced++; }     // Triff counted these as free
    else for (const [a, b] of [[x.inputCost, r.inputCost], [x.output.total, r.output], [x.feeTotal, r.taxes], [x.profit, r.profit]]) assert.equal(Math.round(a), b, at);
    n++;
  }
  assert.equal(n, 432); assert.ok(unpriced > 0 && unpriced < n / 2, `${unpriced} without a price`);
  console.log(`${unpriced} of ${n} rows have a missing price`);
});

const base = { buyAt: 'sell', sellAt: 'buy', rig: 'none', security: 'low', costIndex: 0, facilityTax: 0, salesTax: 0, runs: 1, chain: false };
const run = (f, opt) => reaction(f, byProduct, prices, adjusted, { ...base, ...opt });
const chained = formulas.filter(f => f.inputs.some(([id]) => byProduct.has(id)));

test('materials are rounded once for the whole job, with at least one per run', () => {
  const f = formulas.find(f => f.section === 'hybrid' && f.inputs.some(i => i[1] === 5) && f.inputs.some(i => i[1] === 100)), x = run(f, { rig: 'T2', security: 'wh', runs: 100 });
  const qty = q => x.jobs[0].inputs[f.inputs.findIndex(i => i[1] === q)].qty;
  assert.equal(qty(100), 9736); assert.equal(qty(5), 487);
  assert.equal(reaction({ id: 1, section: 'x', output: [34, 1], inputs: [[35, 1]] }, new Map(), prices, adjusted, { ...base, rig: 'T2', runs: 100 }).inputs[0].qty, 100);
});
test('chains balance in the current data: what is made is either used or left over', () => {
  const { formulas, names } = json('data/reactions.json'), byProduct = productIndex(formulas);
  for (const f of formulas) for (const runs of [1, 7, 100]) {
    const x = reaction(f, byProduct, prices, adjusted, { ...base, chain: true, runs, rig: 'T1' }), made = new Map(), used = new Map();
    for (const j of x.jobs) { const [id, q] = j.formula.output; assert.ok(!made.has(id), 'one job per product'); made.set(id, q * j.runs); for (const i of j.inputs) used.set(i.id, (used.get(i.id) || 0) + i.qty); }
    const left = new Map(x.extra.map(e => [e.id, e.qty])), bought = new Map(x.inputs.map(i => [i.id, i.qty]));
    for (const [id, q] of used) assert.equal((made.get(id) || 0) + (bought.get(id) || 0) - (left.get(id) || 0), q, `${names[id]} in ${names[f.output[0]]}`);
    for (const j of x.jobs.slice(1)) assert.ok((left.get(j.formula.output[0]) || 0) < j.formula.output[1], 'never a whole spare run');
  }
});
test('more runs waste less, so chain cost per run falls or holds', () => {
  for (const f of chained) { const one = run(f, { chain: true }), many = run(f, { chain: true, runs: 100 }); if (one.inputCost != null) assert.ok(many.inputCost / 100 <= one.inputCost + 1e-6, names[f.output[0]]); }
});
test('includes the unrefined mineral formulas Triff.Tools lacked', () => {
  const ref = new Set(json('tests/fixtures/reactions.json')[0].rows.map(r => r.id)), added = formulas.filter(f => !ref.has(f.id));
  assert.ok(added.filter(f => f.section === 'unrefined-mineral').length >= 8);
  for (const f of added) assert.ok(run(f, {}).jobs.length === 1);
});
