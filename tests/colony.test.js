import test from 'node:test';
import assert from 'node:assert/strict';
import { colonyPlan } from '../calc/colony.js';
import { planetList, MODES } from '../calc/pi.js';
import { json, prices } from './helpers.js';

const items = json('tests/fixtures/recipes/pi.json'), id = name => items.find(i => i.name === name).id;
const buy = o => Object.fromEntries(Object.entries(o).map(([n, v]) => [id(n), { sell: null, buy: v }]));
const J142247 = planetList('LBBTGGI');
// Jita buy prices on 31 December 2026
const JITA = buy({ Biomass: 825.4, Silicon: 796.9, Proteins: 792, 'Chiral Structures': 750.1, 'Precious Metals': 656.2, 'Industrial Fibers': 640.1, 'Oxidizing Compound': 631, Plasmoids: 576.1, Electrolytes: 525.4, 'Toxic Metals': 499, Oxygen: 455.2, Water: 441.4, Bacteria: 381.1, 'Reactive Metals': 358.3, Biofuels: 341,
  'Supertensile Plastics': 15210, Transmitter: 12890, Livestock: 12320, Coolant: 10890, 'Mechanical Parts': 10700, 'Viral Agent': 12930, 'Test Cultures': 9750 });
const base = { slots: 5, rate: 10000, mode: 'buy' };
const made = p => [p.at, p.best?.name];

test('fills five slots in J142247, repeating products where planets repeat', () => {
  const plan = colonyPlan(items, JITA, J142247, base);
  assert.deepEqual(plan.chosen.map(made), [['VII', 'Supertensile Plastics'], ['I', 'Transmitter'], ['IV', 'Proteins'], ['V', 'Coolant'], ['VI', 'Coolant']]);
  assert.deepEqual(plan.left.map(made), [['II', 'Mechanical Parts'], ['III', 'Mechanical Parts']]);
  assert.ok(Math.abs(plan.chosen[0].best.isk - 10000 / 12000 * 5 * 15210) < 1e-6); assert.ok(Math.abs(plan.chosen[2].best.isk - 10000 / 3000 * 20 * 792) < 1e-6);
  assert.ok(Math.abs(plan.left[0].behind - (1 - 10700 / 10890)) < 1e-9);
  assert.ok(Math.abs(plan.total - plan.chosen.reduce((t, p) => t + p.best.isk, 0)) < 1e-6);
});
test('no other choice of planets and products pays more', () => {
  const planets = planetList('LBGI'), yields = { II: { 2270: 25000, 2267: 4000 }, IV: { 2286: 3000 } };
  for (const mode of Object.keys(MODES)) for (const slots of [1, 2, 3, 6]) {
    const plan = colonyPlan(items, prices, planets, { slots, rate: 8000, yields, mode }), all = [...plan.chosen, ...plan.left];
    const search = (i, free) => i === all.length ? 0 : Math.max(search(i + 1, free), ...(free ? all[i].options.map(o => (o.isk ?? 0) + search(i + 1, free - 1)) : []));
    assert.ok(plan.total > 0 && Math.abs(plan.total - search(0, slots)) < 1e-6 * plan.total, `${mode}, ${slots} slots`);
  }
});
test('a planet’s own yields change the plan', () => {
  const plan = colonyPlan(items, JITA, J142247, { ...base, slots: 1, yields: { III: { [id('Noble Metals')]: 30000 } } });
  assert.deepEqual(plan.chosen.map(made), [['III', 'Precious Metals']]);
  assert.ok(Math.abs(plan.chosen[0].best.units - 200) < 1e-9);
});
test('a P2 shares the extractor heads so both resources run out together', () => {
  const [ice] = colonyPlan(items, JITA, planetList('I'), { ...base, yields: { I: { [id('Planktic Colonies')]: 5000, [id('Noble Gas')]: 20000 } } }).chosen;
  const p2 = ice.options.find(o => o.name === 'Supertensile Plastics'), share = Object.fromEntries(p2.raw.map(r => [r.name, r.share]));
  assert.ok(Math.abs(p2.units - 5 / (6000 / 5000 + 6000 / 20000)) < 1e-9);
  assert.ok(Math.abs(share['Planktic Colonies'] - 0.8) < 1e-9 && Math.abs(share['Noble Gas'] - 0.2) < 1e-9);
  for (const r of p2.raw) assert.ok(Math.abs(r.share * r.yield - p2.units / 5 * r.qty) < 1e-6);
});
test('no price, no yield, no colony and spare slots are all handled', () => {
  assert.deepEqual(colonyPlan(items, {}, J142247, base).chosen, []);
  const none = Object.fromEntries(items.filter(i => i.tier === 'P0').map(i => [i.id, 0]));
  const plan = colonyPlan(items, JITA, planetList('-GG'), { ...base, yields: { II: none } });
  assert.deepEqual(plan.chosen.map(made), [['III', 'Coolant']]); assert.deepEqual(plan.left.map(made), [['II', undefined]]);
  assert.deepEqual(colonyPlan(items, JITA, planetList('---'), base), { chosen: [], left: [], total: 0 });
});
