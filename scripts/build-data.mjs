// Builds data/*.json from EVE's static data export. Run: node scripts/build-data.mjs
// The export's item list is over 150 MB, so the pages load these small extracts instead.
import { writeFile } from 'node:fs/promises';
import { PLANETS } from '../calc/pi.js';

const SDE = 'https://sde.evetech.net/tranquility/latest';
const OUT = new URL('../data/', import.meta.url);
const MINERALS = new Map([[34, 'Tritanium'], [35, 'Pyerite'], [36, 'Mexallon'], [37, 'Isogen'], [38, 'Nocxium'], [39, 'Zydrine'], [40, 'Megacyte'], [11399, 'Morphite']]);
const ASTEROID_CATEGORY = 25;

const lines = async url => {
  const r = await fetch(url);
  if (!r.ok) throw Error(`${url} returned ${r.status}`);
  return (await r.text()).trim().split('\n').map(l => JSON.parse(l));
};
const table = async (file, key) => new Map((await lines(`${SDE}/${file}.jsonl`)).map(r => [r[key], r]));

const [meta] = await lines('https://developers.eveonline.com/static-data/tranquility/latest.jsonl');
const [types, groups, blueprints, materials, schematics, solarSystems, planets] = await Promise.all([
  table('types', 'typeID'), table('groups', 'groupID'), table('blueprints', 'blueprintTypeID'),
  table('typeMaterials', 'typeID'), table('planetSchematics', 'schematicID'),
  table('mapSolarSystems', 'solarSystemID'), table('mapPlanets', 'planetID'),
]);

const nameOf = id => { const n = types.get(id)?.name?.en; if (!n) throw Error(`No name for type ${id}`); return n; };
const groupOf = id => { const n = groups.get(types.get(id)?.groupID)?.name?.en; if (!n) throw Error(`No group for type ${id}`); return n; };

// ---------- Reactions ----------
function sectionOf(formula, product) {
  const g = groupOf(formula), p = groupOf(product), n = nameOf(product);
  if (g === 'Polymer Reaction Formulas') return 'hybrid';
  if (g === 'Molecular-Forged Reaction Formulas') return 'molecular-forging';
  if (g === 'Biochemical Reaction Formulas') return ['synth', 'standard', 'improved', 'strong'].filter(k => n.toLowerCase().includes(k)).map(k => 'booster-' + k)[0] || 'other';
  if (p === 'Unrefined Mineral') return 'unrefined-mineral';
  if (n.startsWith('Unrefined ')) return 'composite-unrefined';
  if (p === 'Composite') return 'composite-complex';
  if (p === 'Intermediate Materials') return 'composite-simple';
  return 'other';
}
const formulas = [], names = {};
for (const [id, b] of [...blueprints].sort((a, b) => a[0] - b[0])) {
  const a = b.activities?.reaction;
  if (!a?.products?.length || !a.materials?.length || !types.get(id)?.published) continue;
  if (a.products.length !== 1) throw Error(`Formula ${id} makes ${a.products.length} products`);
  const [out] = a.products;
  formulas.push({ id, section: sectionOf(id, out.typeID), output: [out.typeID, out.quantity], inputs: a.materials.map(m => [m.typeID, m.quantity]) });
  for (const t of [out.typeID, ...a.materials.map(m => m.typeID)]) names[t] = nameOf(t);
}

// ---------- Planetary industry ----------
const recipes = new Map();
for (const s of schematics.values()) {
  const out = s.types.filter(t => !t.isInput);
  if (out.length !== 1) throw Error(`Schematic ${s.schematicID} makes ${out.length} products`);
  recipes.set(out[0].typeID, { quantity: out[0].quantity, recipe: s.types.filter(t => t.isInput).map(t => ({ id: t.typeID, amt: t.quantity })) });
}
const tierOf = id => { const r = recipes.get(id); return r ? 1 + Math.max(...r.recipe.map(i => tierOf(i.id))) : 0; };
const piIds = new Set([...recipes].flatMap(([id, r]) => [id, ...r.recipe.map(i => i.id)]));
const pi = [...piIds].map(id => ({ id, name: nameOf(id), tier: 'P' + tierOf(id), quantity: 1, recipe: [], ...recipes.get(id) }))
  .sort((a, b) => a.tier.localeCompare(b.tier) || a.name.localeCompare(b.name));

// ---------- Planets in each system ----------
// One letter per planet, in orbit order: the first letter of its type, or "-" if the type can't have a colony.
const LETTERS = new Map(PLANETS.map(p => [`Planet (${p})`, p[0]])), NO_COLONY = ['Planet (Shattered)', 'Planet (Scorched Barren)'];
const orbits = new Map();
for (const p of planets.values()) {
  const type = nameOf(p.typeID), letter = LETTERS.get(type) ?? (NO_COLONY.includes(type) ? '-' : null);
  if (!letter) throw Error(`New planet type: ${type}`);
  if (!orbits.has(p.solarSystemID)) orbits.set(p.solarSystemID, []);
  orbits.get(p.solarSystemID)[p.celestialIndex - 1] = letter;
}
const systems = [...orbits].map(([id, o]) => {
  const name = solarSystems.get(id)?.name?.en;
  if (!name || [...o].includes(undefined)) throw Error(`System ${id} has no name, or a gap in its planets`);
  return [name, o.join('')];
}).sort((a, b) => a[0] < b[0] ? -1 : 1);

// ---------- Compressed ores ----------
// Only ores that yield nothing but the eight minerals, which leaves out moon ore, ice and event ores.
const ores = [], skipped = [];
for (const [typeId, t] of types) {
  const m = materials.get(typeId)?.materials, full = t.name?.en || '';
  if (!t.published || !m?.length || !full.startsWith('Compressed ') || groups.get(t.groupID)?.categoryID !== ASTEROID_CATEGORY) continue;
  if (!m.every(x => MINERALS.has(x.materialTypeID))) continue;
  const name = full.slice(11), g = name.match(/^(.*) (\S+)-Grade$/), grade = g ? g[2] : 'I';
  if (!['I', 'II', 'III', 'IV'].includes(grade)) { skipped.push(full); continue; }
  if (t.portionSize !== 100) throw Error(`${full} reprocesses in batches of ${t.portionSize}, not 100`);
  ores.push({ name, base: g ? g[1] : name, grade, typeId, m3: t.volume, perBatch: Object.fromEntries(m.map(x => [MINERALS.get(x.materialTypeID), x.quantity])) });
}
ores.sort((a, b) => a.typeId - b.typeId);

// ---------- Check and write ----------
const checks = { formulas: [formulas.length, 111], 'PI items': [pi.length, 83], ores: [ores.length, 28], systems: [systems.length, 8000] };
for (const [k, [n, min]] of Object.entries(checks)) if (n < min) throw Error(`Only ${n} ${k}, expected at least ${min}`);
const rows = a => '[\n' + a.map(r => JSON.stringify(r)).join(',\n') + '\n]';
await writeFile(new URL('reactions.json', OUT), `{"formulas":${rows(formulas)},\n"names":${JSON.stringify(names)}}\n`);
await writeFile(new URL('pi.json', OUT), rows(pi) + '\n');
await writeFile(new URL('systems.json', OUT), `{\n${systems.map(([n, o]) => `${JSON.stringify(n)}:"${o}"`).join(',\n')}\n}\n`);
await writeFile(new URL('ores.json', OUT), rows(ores) + '\n');
await writeFile(new URL('meta.json', OUT), JSON.stringify({ build: meta.buildNumber, released: meta.releaseDate }) + '\n');
const count = (a, k) => Object.entries(Object.groupBy(a, x => x[k])).map(([g, r]) => `${g} ${r.length}`).join(', ');
console.log(`Static data build ${meta.buildNumber}\n${formulas.length} reactions: ${count(formulas, 'section')}\n${pi.length} PI items: ${count(pi, 'tier')}\n${ores.length} ores: ${count(ores, 'grade')}\n${systems.length} systems with planets\nLeft out: ${skipped.join(', ') || 'none'}`);
