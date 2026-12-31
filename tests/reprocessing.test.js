import test from 'node:test';
import assert from 'node:assert/strict';
import { planOres, overpriced, parseRate, parseNeeds, refineRate, MINERALS } from '../calc/reprocessing.js';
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
  assert.deepEqual(parseNeeds('100,000 Tritanium\nPyerite\t2.500.000\nnocxium x5000\nIsogen 2.5\nZydrine 1,234.00\nTritanium 1\nTotal 5'), { Tritanium: 100001, Pyerite: 2500000, Nocxium: 5000, Isogen: 2, Zydrine: 1234 });
});

const mine = json('data/ores.json'), sell5 = o => prices[o.typeId]?.sell5 ?? null;
const NEED = { Tritanium: 32e6, Pyerite: 8e6, Mexallon: 2.5e6, Isogen: 5e5, Nocxium: 120000, Zydrine: 25000, Megacyte: 12000, Morphite: 3000 };
const spend = x => x.rows.reduce((s, r) => s + r.batches * 100 * sell5(r.ore), 0);

test('every plan covers what was asked for, or says what is short', () => {
  const grades = [['I'], ['I', 'II', 'III', 'IV'], ['IV']];
  for (const g of grades) for (const strategy of ['cost', 'm3', 'batches', 'blend']) for (const need of [NEED, { Isogen: 1 }, { Tritanium: 7e9 }, { Megacyte: 99999, Morphite: 12345 }]) {
    const x = planOres(mine.filter(o => g.includes(o.grade)), need, sell5, { rate: 0.86, strategy, weight: 0.5 }, solver);
    for (const m of MINERALS) assert.ok(x.rows.reduce((s, r) => s + r.yields[m], 0) + (x.short[m] || 0) >= (need[m] || 0), `${m}, ${strategy}, grades ${g}`);
    if (g[0] === 'I') assert.deepEqual(x.short, {}, `${strategy}, grades ${g}`); else assert.ok(Object.keys(x.short).every(m => m === 'Morphite'), 'only Mercoxit has no IV-Grade');
  }
});
test('ores nobody is selling are left out and reported', () => {
  const x = planOres(mine, NEED, o => o.base === 'Veldspar' ? null : sell5(o), { rate: 0.86, strategy: 'cost' }, solver);
  assert.ok(x.rows.every(r => sell5(r.ore) != null && r.ore.base !== 'Veldspar')); assert.ok(x.unpriced.some(o => o.name === 'Veldspar IV-Grade'));
  const none = planOres(mine, { Isogen: 5 }, () => null, { rate: 0.86, strategy: 'cost' }, solver);
  assert.deepEqual([none.rows, none.short], [[], { Isogen: 5 }]);
});
test('allowing more grades never costs noticeably more', () => {
  const cost = g => spend(planOres(mine.filter(o => g.includes(o.grade)), NEED, sell5, { rate: 0.86, strategy: 'cost' }, solver));
  assert.ok(cost(['I', 'II', 'III', 'IV']) <= cost(['I']) * 1.001);
});
test('ore yields that Triff.Tools had wrong are current', () => {
  const o = n => mine.find(x => x.name === n);
  assert.ok(o('Crokite').perBatch.Nocxium > 0); assert.equal(o('Ueganite').typeId, 82308);
  for (const base of new Set(mine.map(x => x.base))) assert.ok(o(base), `${base} has a base grade`);
  assert.ok(ores.every(t => o(t.name)), 'every ore Triff.Tools offered is still here');
});
test('a mineral nothing can make does not spoil the plan for the rest', () => {
  const some = mine.filter(o => o.base !== 'Mercoxit'), go = need => planOres(some, need, sell5, { rate: 0.86, strategy: 'cost' }, solver), { Morphite, ...rest } = NEED;
  const x = go(NEED), y = go(rest);
  assert.deepEqual(x.short, { Morphite }); assert.deepEqual(x.rows, y.rows);
});

const units = (x, name) => (x.rows.find(r => r.ore.name === name)?.batches || 0) * 100;
test('when a grade runs out, the plan falls back to the next one', () => {
  const veld = mine.filter(o => o.base === 'Veldspar'), price = { IV: 10, III: 11, II: 12, I: 13 }, need = { Tritanium: 1e6 };
  const go = stock => planOres(veld, need, o => price[o.grade], { rate: 0.86, strategy: 'cost', stock }, solver);
  assert.deepEqual(go().rows.map(r => r.ore.grade), ['IV'], 'only the best value when there is plenty');
  const x = go(o => ({ IV: 100050, III: 50000 }[o.grade] ?? 1e9));
  assert.equal(units(x, 'Veldspar IV-Grade'), 100000, 'whole batches only'); assert.equal(units(x, 'Veldspar III-Grade'), 50000); assert.ok(units(x, 'Veldspar II-Grade') > 0); assert.deepEqual(x.short, {});
});
test('plans never use more than is on sale, and still get all they can', () => {
  for (const strategy of ['cost', 'm3', 'batches', 'blend']) for (const each of [0, 900, 50000, 2e6, 1e8]) for (const need of [NEED, { Tritanium: 7e9, Megacyte: 1 }]) {
    const at = `${strategy}, ${each} of each`, x = planOres(mine, need, sell5, { rate: 0.86, strategy, weight: 0.5, stock: () => each }, solver);
    for (const r of x.rows) assert.ok(r.batches * 100 <= each, at);
    for (const m in x.short) { const spare = mine.filter(o => o.perBatch[m] && !x.unpriced.includes(o) && units(x, o.name) + 100 <= each); assert.deepEqual(spare.map(o => o.name), [], `${at}: short of ${m} with ore still on sale`); }
  }
});
test('overpriced ore is judged against the minerals it refines into', () => {
  const ore = { perBatch: { Tritanium: 400, Pyerite: 0 } }, at = (p, limit, trit = 5) => overpriced(ore, () => p, m => m === 'Tritanium' ? trit : null, 0.5, limit);     // refines into 1,000 ISK
  assert.deepEqual([at(20, 2), at(20.01, 2), at(20.01, 3), at(1e9, Infinity)], [false, true, false, false]);
  assert.deepEqual([at(null, 2), at(1e9, 2, null)], [false, false], 'unknown prices are not called overpriced');
});
