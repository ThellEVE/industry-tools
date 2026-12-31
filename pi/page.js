import { $, esc, num, isk, profit, pct, icon, options, list, head, sortBy, compare, data, footer, priceNote, priceError } from '../lib/ui.js';
import { store, settings } from '../lib/store.js';
import { loadPrices, HUBS } from '../lib/prices.js';
import { piProducts, findSystem, suggestSystems, systemPlanets, PLANETS, MODES } from '../calc/pi.js';

const MODE_NAMES = [['sell', 'Buy and sell at Jita sell'], ['buy', 'Buy and sell at Jita buy'], ['impatient', 'Buy at sell, sell at buy (instant)'], ['patient', 'Buy at buy, sell at sell (patient)']];
const TIERS = [['all', 'All tiers'], ['P1', 'P1'], ['P2', 'P2'], ['P3', 'P3'], ['P4', 'P4']];
const SUPPLY = { full: 'All yours', part: 'Partly yours', none: 'All bought in', unpriced: 'No price' };
const COLS = [['name', 'Product'], ['tier', 'Tier'], ['supply', 'P1 supply'], ['missing', 'P1 to buy'], ['chain', 'Profit from your planets'], ['all', 'Profit buying all P1'], ['step', 'Profit on the last step'], ['margin', 'Margin']];
const TEXT = ['name', 'tier', 'supply', 'missing'], SUPPLY_ORDER = Object.keys(SUPPLY);

const st = settings('pi', { system: '', planets: [], mode: 'sell', tier: 'all', supply: 'all', q: '', sort: 'chain', dir: -1 },
  { planets: v => v.every(p => PLANETS.includes(p)), mode: Object.keys(MODES), tier: TIERS.map(t => t[0]), supply: ['all', ...SUPPLY_ORDER], sort: COLS.map(c => c[0]), dir: [1, -1] });
let items = [], systems = null, market = null, error = '', open = 0;

// Buying a P1 to sell the same P1 isn't making anything, so those profits are left blank.
const isP1 = p => p.tier === 'P1', cantMake = p => isP1(p) && p.bought.length > 0, NA = '<span class="mut">–</span>';
const value = { name: p => p.name, tier: p => p.tier, supply: p => SUPPLY_ORDER.indexOf(p.supply), missing: p => isP1(p) ? null : p.bought.length, chain: p => cantMake(p) ? null : p.profit.chain, all: p => isP1(p) ? null : p.profit.all, step: p => p.profit.step, margin: p => cantMake(p) ? null : p.margin };
const words = p => [p.name, p.tier, ...p.direct.map(x => x.name), ...p.bought.map(x => x.name), ...p.grown.map(x => x.name)].join(' ').toLowerCase();
const lines = (rows, cost, empty) => rows.length ? `<ul class="lines">${rows.map(x => `<li><span>${num(x.qty, 2)} x ${esc(x.name)}</span><span>${cost(x)}</span></li>`).join('')}</ul>` : `<p>${empty}</p>`;

function tree(n) {
  const tag = n.tier === 'P0' ? (n.local ? '<span class="ok">yours</span>' : `<span class="mut">found on ${n.planets.join(', ')}</span>`)
    : n.tier === 'P1' ? (n.local ? '<span class="ok">make it</span>' : '<span class="warn">buy it</span>') : '';
  return `<li>${icon(n.id, 20)}${num(n.qty, 2)} x ${esc(n.name)} <span class="mut">${n.tier}</span> ${tag}${n.inputs.length ? `<ul>${n.inputs.map(tree).join('')}</ul>` : ''}</li>`;
}
function detail(p) {
  return `<tr class="more"><td colspan="${COLS.length}"><div class="cols">
<div><h4>One factory cycle, ${num(p.quantity)} made</h4><ul class="lines"><li><span>Sells for</span><span>${isk(p.value)}</span></li>${isP1(p) ? '' : `<li><span>P1 you buy in</span><span>${isk(p.costs.chain)}</span></li>`}<li class="sum"><span>Profit from your planets</span><span>${cantMake(p) ? NA : profit(p.profit.chain)}</span></li></ul>
${p.unpriced.length ? `<p class="warn">No Jita price for ${esc(list(p.unpriced))}.</p>` : ''}</div>
${isP1(p) ? `<div><h4>Where it can be made</h4><p>${p.direct.map(x => `Needs ${esc(x.name)}, found on ${list(x.planets)} planets.`).join(' ')}${cantMake(p) && st.planets.length ? ' You have none of these, so your planets can’t make it.' : ''}</p></div>`
  : `<div><h4>P1 to buy in</h4>${lines(p.bought, x => isk(x.cost), 'None. Your planets make all of it.')}</div>`}
<div><h4>Raw resources from your planets</h4>${lines(p.grown, x => `<span class="mut">${x.planets.filter(q => st.planets.includes(q)).join(', ')}</span>`, st.planets.length ? 'None.' : 'None. Pick your planets above.')}</div>
<div><h4>Last step only, buying every input</h4>${lines(p.direct, x => isk(x.cost), '')}</div>
<div><h4>Whole chain</h4><ul class="tree">${tree(p.tree())}</ul></div></div></td></tr>`;
}
const row = p => `<tr><td><div class="item">${icon(p.id)}<button type="button" class="name" data-open="${p.id}" aria-expanded="${open === p.id}">${esc(p.name)}</button></div></td><td data-l="Tier">${p.tier}</td>
<td data-l="P1 supply"><span class="${{ full: 'ok', unpriced: 'warn' }[p.supply] || ''}">${isP1(p) && p.supply === 'none' ? 'Not yours' : SUPPLY[p.supply]}</span></td>
<td data-l="P1 to buy">${isP1(p) ? NA : p.bought.length ? `${p.bought.length}<small>${esc(p.bought.slice(0, 3).map(x => x.name).join(', '))}${p.bought.length > 3 ? ', …' : ''}</small>` : '<span class="mut">None</span>'}</td>
<td data-l="Your planets">${cantMake(p) ? NA : profit(p.profit.chain)}</td><td data-l="Buying all P1">${isP1(p) ? NA : profit(p.profit.all)}</td><td data-l="Last step">${profit(p.profit.step)}</td><td data-l="Margin">${pct(value.margin(p))}</td></tr>${open === p.id ? detail(p) : ''}`;

// Says what is in the chosen system, or what went wrong.
function showSystem(problem = '') {
  const found = st.system && systems ? systemPlanets(systems[st.system]) : [], n = found.reduce((t, p) => t + p.at.length, 0);
  const usable = found.filter(p => p.type).map(p => `${p.type} ${list(p.at)}`).join('; '), dead = found.find(p => !p.type)?.at;
  const text = problem || (n && `${st.system} has ${n} planet${n > 1 ? 's' : ''}.${usable && ` ${usable}.`}${dead ? ` You can’t put a colony on ${list(dead)}.` : ''}`);
  $('systeminfo').textContent = text || ''; $('systeminfo').className = problem ? 'warn' : ''; $('systeminfo').hidden = !text;
}
// Naming a system picks its planet types, which can then be changed by hand. done: typing has finished
function pickSystem(done) {
  const text = $('system').value.trim(), name = systems && findSystem(systems, text), near = systems ? suggestSystems(systems, text) : [];
  $('systems').innerHTML = near.length === 1 && name ? '' : options(near.map(n => [n, n]));
  if (name && name !== st.system) st.planets = systemPlanets(systems[name]).map(p => p.type).filter(Boolean);
  if (name && done) $('system').value = name;
  st.system = name || '';
  showSystem(done && systems && text && !name ? `No system called “${text}” has planets. Check the spelling.` : ''); render();
}

function render() {
  store.set('pi', st);
  $('planets').innerHTML = PLANETS.map(p => `<button type="button" value="${p}" aria-pressed="${st.planets.includes(p)}">${p}</button>`).join('') + `<button type="button" value="*">${st.planets.length === PLANETS.length ? 'Clear' : 'All'}</button>`;
  $('status').textContent = error || (market ? `${priceNote(market)} Customs office tax is not included.` : 'Loading prices');
  if (!market) { $('out').innerHTML = error ? `<h2>No prices to work with</h2><p>${error}</p>` : ''; return; }
  const all = piProducts(items, market.prices, st.planets, st.mode), q = st.q.trim().toLowerCase();
  const full = all.filter(p => p.supply === 'full').length;
  const rows = all.filter(p => (st.tier === 'all' || p.tier === st.tier) && (st.supply === 'all' || p.supply === st.supply) && (!q || words(p).includes(q)))
    .sort((a, b) => compare(value[st.sort](a), value[st.sort](b), st.dir) || a.name.localeCompare(b.name));
  $('out').innerHTML = `<h2>${st.planets.length ? `Your planets can fully supply ${full} of ${all.length} products` : 'Pick the planets you have'}</h2>
<p>${st.planets.length ? 'Raw resources from your planets count as free. Any P1 they can’t make is bought in.' : 'Until you do, P2 and above are costed as if you buy all the P1.'} Profit is for one factory cycle.</p>
${rows.length ? `<table>${head(COLS, st)}<tbody>${rows.map(row).join('')}</tbody></table>` : '<p>No products match these filters.</p>'}`;
}
async function refresh(force) {
  if (force) store.set('prices.' + HUBS[0].id, null);
  $('refresh').disabled = true; error = '';
  try { market = await loadPrices(HUBS[0].id, items.map(i => i.id)); } catch (e) { console.error(e); error = priceError; }
  $('refresh').disabled = false; render();
}

$('mode').innerHTML = options(MODE_NAMES, st.mode); $('tier').innerHTML = options(TIERS, st.tier);
$('supply').innerHTML = options([['all', 'Any'], ...Object.entries(SUPPLY)], st.supply); $('q').value = st.q; $('system').value = st.system;
for (const k of ['mode', 'tier', 'supply']) $(k).addEventListener('change', e => { st[k] = e.target.value; render(); });
$('q').addEventListener('input', e => { st.q = e.target.value; render(); });
$('system').addEventListener('input', () => pickSystem(false)); $('system').addEventListener('change', () => pickSystem(true));
$('form').addEventListener('submit', e => e.preventDefault());
$('planets').addEventListener('click', e => { const v = e.target.value; if (!v) return; st.planets = v === '*' ? (st.planets.length === PLANETS.length ? [] : [...PLANETS]) : st.planets.includes(v) ? st.planets.filter(p => p !== v) : [...st.planets, v]; render(); $('planets').querySelector(`[value="${v}"]`).focus(); });
$('out').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.sort) sortBy(st, b.dataset.sort, TEXT); if (b.dataset.open) open = open === +b.dataset.open ? 0 : +b.dataset.open; render(); $('out').querySelector(b.dataset.sort ? `[data-sort="${b.dataset.sort}"]` : `[data-open="${b.dataset.open}"]`)?.focus({ preventScroll: true }); });
$('refresh').addEventListener('click', () => refresh(true));

const [i, meta] = await Promise.all([data('pi'), data('meta')]);
items = i; footer(meta); render(); refresh();
try { systems = await data('systems'); pickSystem(false); }
catch (e) { console.error(e); $('system').disabled = true; showSystem('Could not load the list of systems. Pick your planets by hand, or reload the page.'); }
