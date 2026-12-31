import test from 'node:test';
import assert from 'node:assert/strict';
import { piProducts, findSystem, suggestSystems, systemPlanets, FOUND_ON, PLANETS } from '../calc/pi.js';
import { json, prices } from './helpers.js';

const items = json('tests/fixtures/recipes/pi.json');     // frozen with the reference results, so a recipe change in game doesn't fail the comparison
const near = (a, b, what) => a == null || b == null ? assert.equal(a, b, what) : assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${what}: ${a} is not ${b}`);
const pairs = a => a.map(x => [x.id, x.qty]).sort((a, b) => a[0] - b[0]);

test('matches Triff.Tools for every product, planet choice and price mode', () => {
  const SUPPLY = { fully_local: 'full', partial: 'part', import_required: 'none', not_priced: 'unpriced' };
  let n = 0;
  for (const ref of json('tests/fixtures/pi.json')) {
    const mine = new Map(piProducts(items, prices, ref.selectedPlanets, ref.marketMode).map(p => [p.id, p]));
    for (const r of ref.products) {
      const p = mine.get(r.id), at = `${p?.name} with ${ref.selectedPlanets.join('+') || 'no planets'}, ${ref.marketMode}`;
      assert.equal(p.supply, SUPPLY[r.viability], at);
      near(p.value, r.output, at); near(p.costs.chain, r.chainCost, at); near(p.costs.all, r.importCost, at); near(p.costs.step, r.stepCost, at);
      near(p.profit.chain, r.chain, at); near(p.profit.all, r.all, at); near(p.profit.step, r.step, at); near(p.margin, r.margin, at);
      for (const [a, b] of [[pairs(p.grown), r.p0], [pairs(p.bought), r.buy]]) { b.sort((x, y) => x[0] - y[0]); assert.deepEqual(a.map(x => x[0]), b.map(x => x[0]), at); a.forEach((x, i) => near(x[1], b[i][1], at)); }
      n++;
    }
  }
  assert.equal(n, 16 * 68);
});
test('every raw resource in the current data has at least one planet type', () => {
  for (const i of json('data/pi.json').filter(i => i.tier === 'P0')) assert.ok(FOUND_ON[i.id]?.every(p => PLANETS.includes(p)), i.name);
});
test('a missing price is unknown, not free', () => {
  const p1 = items.find(i => i.tier === 'P1'), p = piProducts(items, { ...prices, [p1.id]: { sell: null, buy: null } }, [], 'sell');
  const user = p.find(x => x.tier === 'P2' && x.bought.some(b => b.id === p1.id));
  assert.equal(user.profit.chain, null); assert.equal(user.supply, 'unpriced'); assert.deepEqual(user.unpriced, [p1.name]);
});
test('a system name finds its planets, whatever the case', () => {
  const systems = json('data/systems.json');
  assert.equal(findSystem(systems, ' jita '), 'Jita');
  assert.equal(findSystem(systems, 'Jit'), null); assert.equal(findSystem(systems, ''), null); assert.equal(findSystem(systems, 'constructor'), null);
  assert.ok(suggestSystems(systems, 'jit').includes('Jita')); assert.equal(suggestSystems(systems, 'a', 5).length, 5); assert.deepEqual(suggestSystems(systems, ' '), []);
  assert.deepEqual(systemPlanets(systems.Jita), [
    { type: 'Barren', at: ['I', 'II', 'VIII'] }, { type: 'Gas', at: ['IV', 'V'] }, { type: 'Ice', at: ['VII'] }, { type: 'Lava', at: ['VI'] }, { type: 'Temperate', at: ['III'] }]);
});
test('planets that cannot have a colony are listed without a type', () => {
  assert.deepEqual(systemPlanets('-GG-'), [{ type: 'Gas', at: ['II', 'III'] }, { type: null, at: ['I', 'IV'] }]);
  assert.deepEqual(systemPlanets('G'.repeat(18))[0].at.slice(-5), ['XIV', 'XV', 'XVI', 'XVII', 'XVIII']);
});
test('every planet in the current data is a known type', () => {
  assert.equal(new Set(PLANETS.map(p => p[0])).size, PLANETS.length);
  for (const [name, orbits] of Object.entries(json('data/systems.json'))) assert.equal(systemPlanets(orbits).reduce((n, p) => n + p.at.length, 0), orbits.length, name);
});
