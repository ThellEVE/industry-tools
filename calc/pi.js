// Planetary industry profit. Ported from Triff.Tools, backend/routes/piCalc.js (GPL-3.0-or-later).
export const PLANETS = ['Barren', 'Gas', 'Ice', 'Lava', 'Oceanic', 'Plasma', 'Storm', 'Temperate'];
// EVE's static data doesn't say which planets have which raw resource.
export const FOUND_ON = {     // by item ID, as names can change
  2268: ['Barren', 'Gas', 'Ice', 'Oceanic', 'Storm', 'Temperate'], // Aqueous Liquids
  2305: ['Temperate'], // Autotrophs
  2267: ['Barren', 'Gas', 'Lava', 'Plasma', 'Storm'], // Base Metals
  2288: ['Barren', 'Oceanic', 'Temperate'], // Carbon Compounds
  2287: ['Oceanic', 'Temperate'], // Complex Organisms
  2307: ['Lava'], // Felsic Magma
  2272: ['Ice', 'Lava', 'Plasma'], // Heavy Metals
  2309: ['Gas', 'Storm'], // Ionic Solutions
  2073: ['Barren', 'Ice', 'Oceanic', 'Temperate'], // Microorganisms
  2310: ['Gas', 'Ice', 'Storm'], // Noble Gas
  2270: ['Barren', 'Plasma'], // Noble Metals
  2306: ['Lava', 'Plasma'], // Non-CS Crystals
  2286: ['Ice', 'Oceanic'], // Planktic Colonies
  2311: ['Gas'], // Reactive Gas
  2308: ['Lava', 'Plasma', 'Storm'], // Suspended Plasma
};
// systems: data/systems.json. Both ignore case, as names are typed in by hand.
export function findSystem(systems, text) {
  const q = text.trim().toLowerCase();
  return q ? Object.keys(systems).find(n => n.toLowerCase() === q) ?? null : null;
}
export function suggestSystems(systems, text, max = 12) {
  const q = text.trim().toLowerCase(), out = [];
  if (q) for (const n of Object.keys(systems)) if (n.toLowerCase().startsWith(q) && out.push(n) === max) break;
  return out;
}
const roman = n => [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
// orbits: one letter per planet, such as 'BBTG'. A null type can't have a colony.
export const planetList = orbits => [...orbits].map((c, i) => ({ type: PLANETS.find(p => p[0] === c) ?? null, at: roman(i + 1) }));
// The same by type: [{type, at: ['I', 'II']}]
export const systemPlanets = orbits => { const all = planetList(orbits); return [...PLANETS, null].map(type => ({ type, at: all.filter(p => p.type === type).map(p => p.at) })).filter(p => p.at.length); };

// Which side of the market inputs are bought at and products sold at.
export const MODES = {
  sell: { buyAt: 'sell', sellAt: 'sell' }, buy: { buyAt: 'buy', sellAt: 'buy' },
  impatient: { buyAt: 'sell', sellAt: 'buy' }, patient: { buyAt: 'buy', sellAt: 'sell' },
};

const sum = values => values.reduce((t, v) => t == null || v == null ? null : t + v, 0);     // one missing price makes the total unknown
const minus = (a, b) => a == null || b == null ? null : a - b;

// How much of each item of one tier goes into qty of an item. byId: Map of the items by ID
export function expand(byId, item, qty, tier, into = new Map()) {
  if (item.tier === tier) into.set(item.id, (into.get(item.id) || 0) + qty);
  else for (const r of item.recipe) expand(byId, byId.get(r.id), r.amt * qty / item.quantity, tier, into);
  return into;
}

// items: data/pi.json. prices: {typeId: {sell, buy}}. -> one entry per P1 to P4 product, for one factory cycle's output
export function piProducts(items, prices, planets, mode) {
  const byId = new Map(items.map(i => [i.id, i])), have = new Set(planets), { buyAt, sellAt } = MODES[mode];
  const planetsFor = i => FOUND_ON[i.id] || [];
  const local = i => i.tier === 'P0' ? planetsFor(i).some(p => have.has(p)) : i.tier === 'P1' && i.recipe.every(r => local(byId.get(r.id)));
  const cost = (id, qty) => { const p = prices[id]?.[buyAt]; return p == null ? null : p * qty; };

  const line = ([id, qty]) => { const i = byId.get(id); return { id, name: i.name, tier: i.tier, qty, cost: cost(id, qty), local: local(i), planets: planetsFor(i) }; };
  const byName = (a, b) => a.name.localeCompare(b.name);
  const chain = (item, qty) => ({ ...line([item.id, qty]), inputs: item.recipe.map(r => chain(byId.get(r.id), r.amt * qty / item.quantity)) });

  return items.filter(i => i.tier !== 'P0').map(item => {
    const unit = prices[item.id]?.[sellAt] ?? null, value = unit == null ? null : unit * item.quantity;
    const direct = item.recipe.map(r => line([r.id, r.amt]));
    const p1 = [...expand(byId, item, item.quantity, 'P1')].map(line).sort(byName), bought = p1.filter(x => !x.local);
    const p0 = [...expand(byId, item, item.quantity, 'P0')];
    const grown = new Map(); for (const x of p1) if (x.local) expand(byId, byId.get(x.id), x.qty, 'P0', grown);
    const costs = { chain: sum(p1.map(x => x.local ? 0 : x.cost)), all: sum(p1.map(x => x.cost)), step: sum(direct.map(x => x.cost)) };
    const chainProfit = minus(value, costs.chain);
    return {
      id: item.id, name: item.name, tier: item.tier, quantity: item.quantity, value, costs, direct, bought,
      grown: [...grown].map(line).sort(byName), rawTypes: p0.length,
      profit: { chain: chainProfit, all: minus(value, costs.all), step: minus(value, costs.step) },
      margin: chainProfit == null || !(value > 0) ? null : chainProfit / value,
      supply: value == null || costs.chain == null ? 'unpriced' : !grown.size ? 'none' : grown.size === p0.length ? 'full' : 'part',
      unpriced: [...new Set([value == null && item.name, ...[...direct, ...p1].map(x => x.cost == null && x.name)].filter(Boolean))],
      tree: () => chain(item, item.quantity),
    };
  });
}
