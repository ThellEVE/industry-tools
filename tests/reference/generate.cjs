// Records what Triff.Tools' own backend code returns, for the port to be tested against.
// Usage: node tests/reference/generate.cjs <Triff.Tools-Source checkout> <javascript-lp-solver 0.4.24 package>
// The database, web server and market API are replaced by the frozen prices in tests/fixtures/prices.json.
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
const [triff, lp] = process.argv.slice(2).map(p => path.resolve(p));
const FIX = path.join(__dirname, '../fixtures');
const { prices, adjusted } = JSON.parse(fs.readFileSync(path.join(FIX, 'prices.json'), 'utf8'));

const row = id => prices[id] && { type_id: +id, sell_min: prices[id].sell, buy_max: prices[id].buy, sell_5pct: prices[id].sell5, buy_5pct: prices[id].buy5, last_updated: '2026-12-31T00:00:00Z' };
const rowsFor = ids => ids.map(row).filter(Boolean);
const db = { query: async (_sql, [ids]) => ({ rows: rowsFor(ids).map(r => ({ ...r, sell_price: r.sell_min, buy_price: r.buy_max, avg_price: null })) }) };
const express = () => ({}); express.Router = () => { const h = {}; return { h, get: (p, f) => { h['GET ' + p] = f; }, post: (p, f) => { h['POST ' + p] = f; } }; };
const idsIn = url => new URL(url).searchParams.get('type_ids').split(',').map(Number);
const stubs = {
  express, pg: { Pool: class {} }, '../db': db, '../db/pool': db,
  axios: { get: async url => ({ data: { rows: rowsFor(idsIn(url)) } }) },
};
const load = Module._load;
Module._load = function (req, ...a) { return req in stubs ? stubs[req] : load.call(this, req === 'javascript-lp-solver' ? lp : req, ...a); };
const read = fs.readFileSync;
fs.readFileSync = (p, ...a) => String(p).endsWith('adjusted_prices.json') ? JSON.stringify({ prices: Object.fromEntries(Object.entries(adjusted).map(([k, v]) => [k, { adjusted: v }])) }) : read(p, ...a);
globalThis.fetch = async url => ({ ok: true, json: async () => ({ rows: rowsFor(idsIn(url)) }) });
const call = (router, route, body) => new Promise((ok, no) => {
  const res = { status(c) { this.code = c; return this; }, setHeader() {}, json(d) { this.code >= 400 ? no(Error(JSON.stringify(d))) : ok(d); } };
  router.h[route]({ body, query: {} }, res);
});
const save = (name, data) => { fs.writeFileSync(path.join(FIX, name), JSON.stringify(data) + '\n'); console.log(name, fs.statSync(path.join(FIX, name)).size); };

(async () => {
  // Planetary industry
  const pi = require(path.join(triff, 'backend/routes/piCalc.js')), piOut = [];
  for (const selectedPlanets of [[], ['Barren', 'Gas'], ['Lava', 'Plasma', 'Temperate', 'Oceanic'], ['Barren', 'Gas', 'Ice', 'Lava', 'Oceanic', 'Plasma', 'Storm', 'Temperate']])
    for (const marketMode of ['sell', 'buy', 'impatient', 'patient']) {
      const r = await call(pi, 'POST /api/pi/calc', { selectedPlanets, marketMode });
      piOut.push({ selectedPlanets, marketMode, products: r.products.map(p => ({
        id: p.typeID, viability: p.viability, output: p.outputValue, chainCost: p.localPlanetInputCost, importCost: p.p1MarketInputCost, stepCost: p.directInputCost,
        chain: p.profitLocalPlanetChain, all: p.profitFullMarketChain, step: p.profitFinalStep, margin: p.marginLocalPlanetChain,
        p0: p.localP0.map(x => [x.typeID, x.qty]), buy: p.importedP1.map(x => [x.typeID, x.qty]) })) });
    }
  save('pi.json', piOut);

  // Reactions
  const rx = require(path.join(triff, 'backend/routes/reactionCalc.js')), page = fs.readFileSync(path.join(triff, 'frontend/src/pages/ReactionCalc.tsx'), 'utf8');
  const src = page.slice(page.indexOf('const range ='), page.indexOf('const reactionFamilies')).replace(/\(start: number, end: number\)/, '(start, end)');
  const sections = Function(src + ';return reactionSections')(), rxOut = [];
  const settings = [
    { inputPricingMode: 'sell', outputPricingMode: 'buy', structureType: 'Station', meRig: 'None', securityStatus: 'wh', systemCostIndex: 0, facilityTaxPercent: 0, taxRatePercent: 0 },
    { inputPricingMode: 'buy', outputPricingMode: 'sell', structureType: 'Tatara', meRig: 'T2', securityStatus: 'null', systemCostIndex: 3.5, facilityTaxPercent: 1, taxRatePercent: 3.6 },
    { inputPricingMode: 'buy', outputPricingMode: 'buy', structureType: 'Athanor', meRig: 'T1', securityStatus: 'low', systemCostIndex: 1.25, facilityTaxPercent: 0.5, taxRatePercent: 8 },
  ];
  for (const s of settings) {
    const rows = [];
    for (const sec of sections) for (const blueprintID of sec.blueprintIDs) {
      const r = await call(rx, 'POST /reaction-calc', { blueprintID, chain: Boolean(sec.chain), ...s });
      rows.push({ id: blueprintID, section: sec.key, chain: Boolean(sec.chain), mult: r.materialMult, inputCost: r.inputCost, taxes: r.totalTaxes, output: r.outputValue, profit: r.profit, eiv: r.estimatedItemValue,
        inputs: r.inputs.map(i => [i.typeID, i.effectiveQuantity ?? i.quantity]), extra: r.extraOutputs.map(i => [i.typeID, i.quantity]) });
    }
    rxOut.push({ settings: s, rows });
  }
  save('reactions.json', rxOut);

  // Reprocessing planner, with Triff's own ore table
  const op = require(path.join(triff, 'backend/routes/orePlanner.js')), { ORE_DATA } = require(path.join(triff, 'backend/data/oreData.js')), plans = [];
  const ores = ORE_DATA.map(o => ({ name: o.name, typeId: o.compressedTypeId, m3: o.compressedM3, perBatch: o.perBatch }));
  const targets = [
    { Tritanium: 1e6 }, { Megacyte: 5000, Zydrine: 9000 },
    { Tritanium: 32e6, Pyerite: 8e6, Mexallon: 2.5e6, Isogen: 5e5, Nocxium: 120000, Zydrine: 25000, Megacyte: 12000, Morphite: 3000 },
    { Pyerite: 123456, Isogen: 777, Morphite: 1 }, { Tritanium: 6e9, Mexallon: 1e8 },
  ];
  const how = [{ strategy: 'min_cost', price_field: 'sell_5pct' }, { strategy: 'min_cost', price_field: 'buy_max' }, { strategy: 'min_haul', haul_mode: 'm3' }, { strategy: 'min_haul', haul_mode: 'batches' }, { strategy: 'blend', price_field: 'sell_min', blend_weight: 0.5 }, { strategy: 'blend', price_field: 'sell_5pct', blend_weight: 0.9 }];
  for (const t of targets) for (const h of how) for (const refineRate of ['86.0284', '0.5']) {
    const r = await call(op, 'POST /plan', { targets: t, refineRate, ...h });
    plans.push({ targets: t, refineRate, ...h, rows: r.rows.map(x => [x.name, x.batches]), unmet: r.unmet, lp: r.summary.used_lp, warnings: r.warnings });
  }
  save('reprocessing.json', { ores, plans });
})();
