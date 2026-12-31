import test from 'node:test';
import assert from 'node:assert/strict';
import { reaction, productIndex } from '../calc/reactions.js';
import { json, prices, adjusted } from './helpers.js';

const { formulas, names } = json('data/reactions.json'), byId = new Map(formulas.map(f => [f.id, f])), byProduct = productIndex(formulas);
const options = s => ({ buyAt: s.inputPricingMode, sellAt: s.outputPricingMode, rig: s.meRig === 'None' ? 'none' : s.meRig, security: s.securityStatus, costIndex: s.systemCostIndex, facilityTax: s.facilityTaxPercent, salesTax: s.taxRatePercent });
const pairs = a => a.map(x => [x.id, x.qty]).sort((a, b) => a[0] - b[0]);

test('matches Triff.Tools for one run of every formula', () => {
  let n = 0;
  for (const { settings, rows } of json('tests/fixtures/reactions.json')) for (const r of rows) {
    const f = byId.get(r.id), x = reaction(f, byProduct, prices, adjusted, { ...options(settings), chain: r.chain }), at = `${names[f.output[0]]} (${r.section}, ${settings.meRig})`;
    assert.equal(r.section.replace(/-chain$/, ''), f.section, at);
    assert.ok(Math.abs(x.mult - r.mult) < 1e-12, at);
    assert.deepEqual(pairs(x.inputs), r.inputs.sort((a, b) => a[0] - b[0]), at);
    assert.deepEqual(pairs(x.extra), r.extra.sort((a, b) => a[0] - b[0]), at);
    for (const [a, b] of [[x.inputCost, r.inputCost], [x.output.total, r.output], [x.feeTotal, r.taxes], [x.profit, r.profit], [x.itemValue, r.eiv]]) assert.equal(Math.round(a), b, at);
    n++;
  }
  assert.equal(n, 432);
});
