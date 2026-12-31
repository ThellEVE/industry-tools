import test from 'node:test';
import assert from 'node:assert/strict';
import { planOres, parseRate, parseNeeds, refineRate, MINERALS } from '../calc/reprocessing.js';
import { json, read, prices } from './helpers.js';

const self = {}; Function('self', 'window', read('vendor/solver.js'))(self, undefined);
const { solver } = self, { ores, plans } = json('tests/fixtures/reprocessing.json');
const FIELD = { sell_5pct: 'sell5', sell_min: 'sell', buy_max: 'buy' };

test('matches the Triff.Tools buying plans, using its own ore table', () => {
  for (const p of plans) {
    const unit = o => prices[o.typeId]?.[FIELD[p.price_field]] ?? null, strategy = { min_cost: 'cost', min_haul: p.haul_mode, blend: 'blend' }[p.strategy];
    const x = planOres(ores, p.targets, unit, { rate: parseRate(p.refineRate), strategy, weight: p.blend_weight }, solver);
    assert.deepEqual(x.rows.map(r => [r.ore.name, r.batches]), p.rows, JSON.stringify([p.targets, p.strategy, p.price_field ?? p.haul_mode, p.refineRate]));
    assert.deepEqual(Object.keys(x.short), p.unmet);
  }
  assert.equal(plans.length, 60);
});
test('the best possible setup refines 90.63%', () => {
  assert.equal((100 * refineRate({ rig: 0.03, security: 0.12, structure: 0.055, implant: 0.04, reprocessing: 5, efficiency: 5, ore: 5 })).toFixed(2), '90.63');
  assert.equal(refineRate({ rig: 0, security: 0.12, structure: 0, implant: 0, reprocessing: 0, efficiency: 0, ore: 0 }), 0.5, 'security only boosts a rig');
});
test('reads rates and pasted minerals the way people write them', () => {
  assert.deepEqual(['89.6', '89.6 %', '0.896', '250', 'x'].map(v => +parseRate(v).toFixed(6)), [0.896, 0.896, 0.896, 1, 0]);
  assert.deepEqual(parseNeeds('100,000 Tritanium\nPyerite\t2.500.000\nnocxium x5000\nTritanium 1\nTotal 5'), { Tritanium: 100001, Pyerite: 2500000, Nocxium: 5000 });
});
