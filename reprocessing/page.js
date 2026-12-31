import { $, esc, num, isk, icon, options, list, copy, data, footer, priceNote, priceError } from '../lib/ui.js';
import { store, settings } from '../lib/store.js';
import { loadPrices, HUBS } from '../lib/prices.js';
import { planOres, overpriced, refineRate, parseRate, parseNeeds, MINERALS, MINERAL_IDS, MINERAL_M3, BATCH } from '../calc/reprocessing.js';

const FAMILIES = [
  ['Simple', ['Veldspar', 'Scordite', 'Pyroxeres', 'Plagioclase', 'Mordunium']],
  ['Coherent', ['Omber', 'Kernite', 'Jaspet', 'Hemorphite', 'Hedbergite', 'Ytirium', 'Nocxite', 'Griemeer']],
  ['Variegated', ['Gneiss', 'Dark Ochre', 'Crokite', 'Kylixium']],
  ['Complex', ['Bistot', 'Arkonor', 'Spodumain', 'Eifyrium', 'Ducinium', 'Ueganite', 'Hezorime']],
  ['Abyssal', ['Bezdnacine', 'Rakovene', 'Talassonite']], ['Mercoxit', ['Mercoxit']],
];
const RARELY_SOLD = ['Spodumain', 'Bezdnacine', 'Rakovene', 'Talassonite'];
const GRADES = [['I', 'Base'], ['II', 'II-Grade'], ['III', 'III-Grade'], ['IV', 'IV-Grade']];
const GOALS = [['cost', 'Lowest cost'], ['m3', 'Least to haul'], ['blend', 'A mix of both'], ['batches', 'Fewest batches']];
const FIELDS = [['sell5', 'Sell, cheapest 5%'], ['sell', 'Lowest sell'], ['buy', 'Highest buy']];
const LIMITS = [[1.25, '1.25x mineral value'], [1.5, '1.5x mineral value'], [2, '2x mineral value'], [3, '3x mineral value'], [0, 'Any price']];
const LEVELS = [5, 4, 3, 2, 1, 0].map(n => [n, n]);
const BUILDER = {
  structure: ['Structure', [[0, 'No bonus'], [0.02, 'Athanor (2%)'], [0.055, 'Tatara (5.5%)']]],
  rig: ['Rig', [[0, 'None'], [0.01, 'T1'], [0.03, 'T2']]],
  security: ['Space', [[0, 'Highsec'], [0.06, 'Lowsec'], [0.12, 'Null or wormhole']]],
  implant: ['Implant', [[0, 'None'], [0.01, 'RX-801 (1%)'], [0.02, 'RX-802 (2%)'], [0.04, 'RX-804 (4%)']]],
  reprocessing: ['Reprocessing', LEVELS], efficiency: ['Reprocessing Efficiency', LEVELS], ore: ['Ore Processing skill', LEVELS],
};
const defaults = { rate: '86.0284', build: false, goal: 'cost', hub: HUBS[0].id, field: 'sell5', weight: 0.5, limit: 2, off: [], grades: ['I'],
  structure: 0, rig: 0, security: 0, implant: 0, reprocessing: 5, efficiency: 5, ore: 4, ...Object.fromEntries(MINERALS.map(m => [m, 0])) };
const firsts = l => l.map(x => x[0]);
const st = settings('reprocessing', defaults, { goal: firsts(GOALS), hub: HUBS.map(h => h.id), field: firsts(FIELDS), limit: firsts(LIMITS), weight: v => v >= 0 && v <= 1, grades: v => v.every(g => firsts(GRADES).includes(g)),
  ...Object.fromEntries(Object.entries(BUILDER).map(([k, [, l]]) => [k, firsts(l)])), ...Object.fromEntries(MINERALS.map(m => [m, v => Number.isSafeInteger(v) && v >= 0])) });
let ores = [], market = null, error = '', rows = [];

const priceOf = id => market?.prices[id]?.[st.field] ?? null;
const total = (l, f) => l.reduce((s, x) => { const v = f(x); return s == null || v == null ? null : s + v; }, 0);
const m3 = n => `${num(n, n < 100 ? 2 : 0)} m³`;

function results() {
  const need = Object.fromEntries(MINERALS.map(m => [m, st[m]])), rate = st.build ? refineRate(st) : parseRate(st.rate);
  if (!MINERALS.some(m => need[m])) return '<h2>How much of each mineral do you need?</h2><p>Enter amounts above, or paste a list.</p>';
  if (!rate) return '<h2>Enter a refine rate</h2><p>For example 86 for 86%.</p>';
  const use = ores.filter(o => !st.off.includes(o.base) && st.grades.includes(o.grade));
  if (!use.length) return '<h2>Pick at least one ore and one grade</h2>';
  if (!market && ['cost', 'blend'].includes(st.goal)) return error ? `<h2>No prices to work with</h2><p>${error} “Least to haul” works without prices.</p>` : '<h2>Loading prices</h2>';
  const stock = o => st.field === 'buy' ? Infinity : market?.prices[o.typeId]?.stock ?? Infinity;     // buying from sell orders is limited to what is on sale
  const dear = st.limit ? use.filter(o => overpriced(o, x => priceOf(x.typeId), m => priceOf(MINERAL_IDS[m]), rate, st.limit)) : [];
  const plan = planOres(use.filter(o => !dear.includes(o)), need, o => priceOf(o.typeId), { rate, strategy: st.goal, weight: st.weight, stock }, window.solver);
  rows = plan.rows;
  const cost = r => { const p = priceOf(r.ore.typeId); return p == null ? null : p * r.batches * BATCH; }, volume = r => r.batches * BATCH * r.ore.m3;
  const worth = r => total(MINERALS.filter(m => r.yields[m]), m => { const p = priceOf(MINERAL_IDS[m]); return p == null ? null : p * r.yields[m]; });
  const hub = HUBS.find(h => h.id === st.hub).name, made = m => rows.reduce((s, r) => s + r.yields[m], 0), short = Object.entries(plan.short);
  const [soldOut, noOre] = [true, false].map(k => short.filter(([m]) => use.some(o => o.perBatch[m]) === k)), tooDear = soldOut.some(([m]) => dear.some(o => o.perBatch[m])) ? ' within your price limit' : '', amounts = l => esc(list(l.map(([m, n]) => `${num(n)} ${m}`)));
  const allCost = total(rows, cost), allM3 = total(rows, volume), allWorth = total(rows, worth), left = plan.unpriced.map(o => o.name);
  const spare = total(MINERALS.filter(m => made(m) > need[m]), m => { const p = priceOf(MINERAL_IDS[m]); return p == null ? null : p * (made(m) - need[m]); });
  return `<h2>${!rows.length ? short.length === noOre.length ? 'Nothing you allow can make these' : `${hub} has none of the ore you need on sale${tooDear}` : `${allCost == null ? '' : `${isk(allCost)} ISK of ore, `}${m3(allM3)} to haul`}</h2>
${soldOut.length ? `<p class="warn">Still short of ${amounts(soldOut)}. ${hub} doesn’t have enough of the ores you allow on sale${tooDear}.</p>` : ''}
${noOre.length ? `<p class="warn">Still short of ${amounts(noOre)}. None of the ores you allow make ${noOre.length > 1 ? 'them' : 'it'}.</p>` : ''}
${rows.length ? `<p>At a ${(rate * 100).toFixed(2)}% refine rate. The minerals are worth ${isk(allWorth)} at ${hub}, of which ${isk(spare)} is more than you asked for. <button type="button" class="sm" id="copy">Copy shopping list</button></p>
<table><thead><tr><th>Compressed ore</th><th>Units</th><th>Volume</th><th>Cost</th><th>Refines into</th><th>Mineral value</th></tr></thead><tbody>${rows.map(r => `<tr><td><div class="item">${icon(r.ore.typeId)}<b>${esc(r.ore.name)}</b></div></td>
<td data-l="Units">${num(r.batches * BATCH)}${stock(r.ore) < r.batches * BATCH * 2 ? `<small class="warn">${num(stock(r.ore))} on sale, so expect to pay more</small>` : ''}</td><td data-l="Volume">${m3(volume(r))}</td><td data-l="Cost">${isk(cost(r))}</td><td data-l="Refines into">${MINERALS.filter(m => r.yields[m]).map(m => `${num(r.yields[m])} ${m}`).join(', ')}</td><td data-l="Mineral value">${isk(worth(r))}</td></tr>`).join('')}</tbody></table>
<h3>What you end up with</h3><table><thead><tr><th>Mineral</th><th>Needed</th><th>Made</th><th>Spare</th><th>Volume</th></tr></thead><tbody>${MINERALS.filter(m => need[m] || made(m)).map(m => `<tr><td><div class="item">${icon(MINERAL_IDS[m])}<b>${m}</b></div></td>
<td data-l="Needed">${num(need[m])}</td><td data-l="Made">${num(made(m))}</td><td data-l="Spare">${made(m) < need[m] ? `<span class="warn">${num(need[m] - made(m))} short</span>` : num(made(m) - need[m])}</td><td data-l="Volume">${m3(made(m) * MINERAL_M3)}</td></tr>`).join('')}</tbody></table>` : ''}
${dear.length ? `<details><summary>${dear.length} ore${dear.length > 1 ? 's cost' : ' costs'} more than ${st.limit}x ${dear.length > 1 ? 'their' : 'its'} mineral value at ${hub}, so the plan leaves ${dear.length > 1 ? 'them' : 'it'} out</summary><p>${esc(list(dear.map(o => o.name)))}.</p></details>` : ''}
${left.length ? `<details><summary>${left.length} ore${left.length > 1 ? 's have' : ' has'} no ${st.field === 'buy' ? 'buy' : 'sell'} orders at ${hub}, so the plan leaves ${left.length > 1 ? 'them' : 'it'} out</summary><p>${esc(list(left))}.</p></details>` : ''}`;
}
function oreList() {
  const known = FAMILIES.flatMap(f => f[1]), bases = [...new Set(ores.map(o => o.base))], fams = [...FAMILIES, ['Other', bases.filter(b => !known.includes(b))]];
  $('ores').innerHTML = fams.map(([f, names]) => [f, names.filter(n => bases.includes(n))]).filter(f => f[1].length).map(([f, names]) => `<fieldset><legend>${f}</legend><div class="checks">${names.map(n => `<label class="check"><input type="checkbox" value="${esc(n)}"${st.off.includes(n) ? '' : ' checked'}>${esc(n)}</label>`).join('')}</div></fieldset>`).join('');
}
function render() {
  store.set('reprocessing', st);
  $('grades').innerHTML = GRADES.map(([g, l]) => `<button type="button" value="${g}" aria-pressed="${st.grades.includes(g)}">${l}</button>`).join('');
  $('builder').hidden = !st.build; $('rate').disabled = st.build; $('rate').value = st.build ? (refineRate(st) * 100).toFixed(4) : st.rate;
  $('security').disabled = !st.rig; $('weightBox').hidden = st.goal !== 'blend';
  $('weightText').textContent = `${Math.round(st.weight * 100)}% cost, ${Math.round((1 - st.weight) * 100)}% volume`;
  $('status').textContent = error || (market ? priceNote(market) : 'Loading prices');
  $('out').innerHTML = results();
}
let asked = 0;
async function refresh(force) {
  const n = ++asked, hub = st.hub;
  if (force) store.set('prices.' + hub, null);
  $('refresh').disabled = true; error = ''; market = null; render();
  try { const m = await loadPrices(hub, [...ores.map(o => o.typeId), ...Object.values(MINERAL_IDS)]); if (n !== asked) return; market = m; }     // ignore a hub that is no longer selected
  catch (e) { if (n !== asked) return; console.error(e); error = priceError; }
  $('refresh').disabled = false; render();
}

$('need').innerHTML = MINERALS.map(m => `<label>${m}<input id="${m}" inputmode="numeric" placeholder="0"></label>`).join('');
$('builder').innerHTML = Object.entries(BUILDER).map(([k, [l, o]]) => `<label>${l}<select id="${k}">${options(o, st[k])}</select></label>`).join('');
$('goal').innerHTML = options(GOALS, st.goal); $('hub').innerHTML = options(HUBS.map(h => [h.id, h.name]), st.hub); $('field').innerHTML = options(FIELDS, st.field); $('limit').innerHTML = options(LIMITS, st.limit);
$('build').checked = st.build; $('weight').value = st.weight;
const showNeed = () => { for (const m of MINERALS) $(m).value = st[m] ? num(st[m]) : ''; };
showNeed();
for (const m of MINERALS) { $(m).addEventListener('input', e => { st[m] = Math.min(1e12, +e.target.value.replace(/\D/g, '')); render(); }); $(m).addEventListener('change', showNeed); }
for (const k of Object.keys(BUILDER)) $(k).addEventListener('change', e => { st[k] = +e.target.value; render(); });
for (const k of ['goal', 'field']) $(k).addEventListener('change', e => { st[k] = e.target.value; render(); });
$('hub').addEventListener('change', e => { st.hub = +e.target.value; refresh(); });
$('rate').addEventListener('input', e => { st.rate = e.target.value; render(); });
$('limit').addEventListener('change', e => { st.limit = +e.target.value; render(); });
$('weight').addEventListener('input', e => { st.weight = +e.target.value; render(); });
$('build').addEventListener('change', e => { st.build = e.target.checked; render(); });
$('grades').addEventListener('click', e => { const v = e.target.value; if (!v) return; st.grades = st.grades.includes(v) ? st.grades.filter(g => g !== v) : [...st.grades, v]; render(); $('grades').querySelector(`[value="${v}"]`).focus(); });
$('ores').addEventListener('change', e => { const v = e.target.value; st.off = e.target.checked ? st.off.filter(x => x !== v) : [...st.off, v]; render(); });
document.querySelectorAll('[data-ores]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.ores; st.off = k === 'all' ? [] : k === 'none' ? [...new Set(ores.map(o => o.base))] : [...new Set([...st.off, ...RARELY_SOLD])]; oreList(); render(); }));
$('usePaste').addEventListener('click', () => { const p = parseNeeds($('paste').value); for (const m of MINERALS) st[m] = p[m] || 0; showNeed(); $('pasteBox').open = false; render(); });
$('out').addEventListener('click', e => { if (e.target.id === 'copy') copy(e.target, rows.map(r => `Compressed ${r.ore.name}\t${r.batches * BATCH}`).join('\n')); });
$('refresh').addEventListener('click', () => refresh(true));

const [o, meta] = await Promise.all([data('ores'), data('meta')]);
ores = o; oreList(); footer(meta); refresh();
