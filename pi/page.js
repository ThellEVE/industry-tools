import { $, esc, num, isk, profit, pct, icon, options, list, head, sortBy, sortMenu, numberField, pinHeadings, compare, data, footer, priceNote, priceError } from '../lib/ui.js';
import { store, settings } from '../lib/store.js';
import { loadPrices, HUBS } from '../lib/prices.js';
import { parseNumber } from '../lib/numbers.js';
import { piProducts, findSystem, suggestSystems, systemPlanets, planetList, PLANETS, MODES } from '../calc/pi.js';
import { colonyPlan } from '../calc/colony.js';

const MODE_NAMES = [['sell', 'Buy and sell at Jita sell'], ['buy', 'Buy and sell at Jita buy'], ['impatient', 'Buy at sell, sell at buy (instant)'], ['patient', 'Buy at buy, sell at sell (patient)']];
const TIERS = [['all', 'All tiers'], ['P1', 'P1'], ['P2', 'P2'], ['P3', 'P3'], ['P4', 'P4']];
const SUPPLY = { full: 'All yours', part: 'Partly yours', none: 'All bought in', unpriced: 'No price' };
const COLS = [['name', 'Product'], ['missing', 'P1 to buy'], ['chain', 'Your planets'], ['all', 'Buying all P1'], ['step', 'Gain from last step'], ['margin', 'Margin']];
const TEXT = ['name', 'missing'], SUPPLY_ORDER = Object.keys(SUPPLY);

const SLOTS = [1, 2, 3, 4, 5, 6], CLOSE = 0.05, TABS = ['products', 'colony'];     // one character can run six planets at most
const st = settings('pi', { tab: 'products', slots: 5, rate: 10000, system: '', planets: [], mode: 'sell', tier: 'all', supply: 'all', q: '', sort: 'chain', dir: -1 },
  { tab: TABS, slots: SLOTS, rate: v => v > 0, planets: v => v.every(p => PLANETS.includes(p)), mode: Object.keys(MODES), tier: TIERS.map(t => t[0]), supply: ['all', ...SUPPLY_ORDER], sort: COLS.map(c => c[0]), dir: [1, -1] });
let items = [], systems = null, market = null, error = '', open = 0, openPlanet = '', yieldTimer = 0, planTitle = '', editing = null;
const yields = store.get('pi.yields', {});     // {system: {planet: {resourceId: P0 per hour}}}
const slips = new Map();     // yields that can't be read, kept as typed: {"system planet resourceId": text}
const slipKey = d => `${st.system} ${d.planet} ${d.yield}`, slipNote = n => `Can’t read this. Still using ${num(n ?? st.rate)}.`;

// Buying a P1 to sell the same P1 isn't making anything, so those profits are left blank.
const isP1 = p => p.tier === 'P1', cantMake = p => isP1(p) && p.bought.length > 0, NA = '<span class="mut">–</span>';
const value = { name: p => p.name, missing: p => isP1(p) ? null : p.bought.length, chain: p => cantMake(p) ? null : p.profit.chain, all: p => isP1(p) ? null : p.profit.all, step: p => p.profit.step, margin: p => cantMake(p) ? null : p.margin };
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
<div><h4>Raw resources from your planets</h4>${lines(p.grown, x => `<span class="mut">${x.planets.filter(q => st.planets.includes(q)).join(', ')}</span>`, st.planets.length ? 'None.' : 'None. Pick your planets first.')}</div>
<div><h4>Last step only, buying every input</h4>${lines(p.direct, x => isk(x.cost), '')}</div>
<div><h4>Whole chain</h4><ul class="tree">${tree(p.tree())}</ul></div></div></td></tr>`;
}
const supplyText = p => p.supply === 'unpriced' ? `<span class="warn">${SUPPLY.unpriced}</span>` : isP1(p) ? p.supply === 'full' ? '<span class="ok">Yours</span>' : '<span class="mut">Not yours</span>' : p.bought.length ? num(p.bought.length) : '<span class="ok">None</span>';
const row = p => `<tr><td><div class="item">${icon(p.id)}<div><button type="button" class="name" data-open="${p.id}" aria-expanded="${open === p.id}">${esc(p.name)}</button><small>${p.tier}</small></div></div></td>
<td data-l="P1 to buy">${supplyText(p)}</td>
<td data-l="Your planets">${cantMake(p) ? NA : profit(p.profit.chain)}</td><td data-l="Buying all P1">${isP1(p) ? NA : profit(p.profit.all)}</td><td data-l="Last step gain">${profit(p.profit.step)}</td><td data-l="Margin">${pct(value.margin(p))}</td></tr>${open === p.id ? detail(p) : ''}`;

// Says what is in the chosen system, or what went wrong.
function showSystem(problem = '') {
  const found = st.system && systems ? systemPlanets(systems[st.system]) : [], n = found.reduce((t, p) => t + p.at.length, 0);
  const usable = found.filter(p => p.type).map(p => `${p.type} ${list(p.at)}`).join('; '), dead = found.find(p => !p.type)?.at;
  const text = problem || (n && `${st.system} has ${n} planet${n > 1 ? 's' : ''}.${usable && ` ${usable}.`}${dead ? ` You can’t put a colony on ${list(dead)}.` : ''}`);
  $('systeminfo').textContent = text || 'Name a system to pick its planets for you.'; $('systeminfo').className = problem ? 'note warn' : 'note';
}
// Naming a system picks its planet types, which can then be changed by hand. done: typing has finished
function pickSystem(done) {
  const text = $('system').value.trim(), name = systems && findSystem(systems, text), near = systems ? suggestSystems(systems, text) : [];
  $('systems').innerHTML = near.length === 1 && name ? '' : options(near.map(n => [n, n]));
  if (name && name !== st.system) st.planets = systemPlanets(systems[name]).map(p => p.type).filter(Boolean);
  if (name && done) $('system').value = name;
  if (name !== st.system) openPlanet = '';
  st.system = name || '';
  if (systems) showInAddress(st.system);
  if (name && done) remember(name);     // not while typing, as a longer name can start with a whole shorter one
  showSystem(done && systems && text && !name ? `No system called “${text}” has planets. Check the spelling.` : ''); render();
}

// Keeps ?system= in the address in step, so the page can be bookmarked or shared.
function showInAddress(name) {
  const url = new URL(location.href);
  if ((url.searchParams.get('system') ?? '') === name) return;
  if (name) url.searchParams.set('system', name); else url.searchParams.delete('system');
  history.replaceState(null, '', url);
}
// The last few systems looked at, newest first, as in capital-finder.
const RECENT = 6;
function showRecent() {
  const names = systems ? store.get('pi.recent', []).filter(n => Object.hasOwn(systems, n)) : [];
  $('recent').innerHTML = names.length ? 'Recent: ' + names.map(n => `<button type="button" data-system="${esc(n)}">${esc(n)}</button>`).join('') : '';
}
function remember(name) { store.set('pi.recent', [name, ...store.get('pi.recent', []).filter(n => n !== name)].slice(0, RECENT)); showRecent(); }

// ---------- Colony plan ----------
const PLAN_COLS = ['Planet', 'Make', 'Units a day', 'ISK a day', 'Next best'].map(l => ['', l]);
const less = n => n < 0.0005 ? 'about the same' : `${pct(n)} less`;
function planetDetail(p) {
  const raw = [...new Map(p.options.flatMap(o => o.raw).map(r => [r.id, r])).values()].sort((a, b) => a.name.localeCompare(b.name)), own = yields[st.system]?.[p.at] || {};
  const split = p.best?.raw.length > 1 ? `<p>For ${esc(p.best.name)}, put ${list(p.best.raw.map(r => `${pct(r.share)} of your extractor heads on ${esc(r.name)}`))}. It needs two extractors and advanced factories, so check that they fit your command center.</p>` : '';
  return `<tr class="more"><td colspan="${PLAN_COLS.length}"><div class="cols"><div><h4>What ${p.type} ${p.at} can make by itself, ISK a day</h4><ul class="lines">${p.options.map(o => `<li><span>${esc(o.name)} <span class="mut">${o.tier}</span></span><span>${isk(o.isk == null ? null : o.isk * 24)}</span></li>`).join('')}</ul></div>
<div><h4>P0 per hour here, with every extractor head on one resource</h4><div class="yields">${raw.map(r => { const slip = slips.get(slipKey({ planet: p.at, yield: r.id })), id = `yield-${p.at}-${r.id}`; return `<div><label>${esc(r.name)}<input id="${id}" autocomplete="off" data-yield="${r.id}" data-planet="${p.at}" value="${esc(slip ?? own[r.id] ?? '')}" placeholder="${num(st.rate)}" aria-invalid="${slip != null}" aria-describedby="${id}-note"></label><small class="note warn" id="${id}-note" role="status">${slip != null ? slipNote(own[r.id]) : ''}</small></div>`; }).join('')}</div>
<p>Leave a box empty to use the figure for every planet. Enter 0 if the resource isn’t worth extracting.</p>${split}</div></div></td></tr>`;
}
function planetRow(p, note) {
  const b = p.best, on = openPlanet === p.at;
  return `<tr><td><button type="button" class="name" data-planet="${p.at}" aria-expanded="${on}">${p.type} ${p.at}</button></td>
<td data-l="Make">${b ? `<div class="item">${icon(b.id)}<div>${esc(b.name)}<small>${b.tier}${b.raw.length > 1 ? ', needs two extractors' : ''}</small></div></div>` : '<span class="mut">Nothing with a price and a yield</span>'}</td>
<td data-l="Units a day">${b ? num(b.units * 24) : NA}</td><td data-l="ISK a day">${b ? profit(b.isk * 24) : NA}${note ? `<small>${note}</small>` : ''}</td>
<td data-l="Next best">${p.next ? `${esc(p.next.name)}<small>${less(1 - p.next.isk / b.isk)}</small>` : NA}</td></tr>${on ? planetDetail(p) : ''}`;
}
function renderColony() {
  const orbits = st.system && systems?.[st.system];
  const say = (title, body) => { planTitle = title; $('plan').innerHTML = body; if (st.tab === 'colony') $('headline').innerHTML = title; };
  if (!orbits || !market) { if (error) say('No prices to work with', `<p>${error}</p>`); else if (market && systems) say('Name a system to plan its planets', '<p>Type it in the System box. The plan picks what to make on each planet to earn the most.</p>'); else say(market ? 'Loading systems' : 'Loading prices', ''); return; }
  const usable = planetList(orbits).filter(p => p.type), on = usable.filter(p => st.planets.includes(p.type));
  const plan = colonyPlan(items, market.prices, on, { slots: st.slots, rate: st.rate, yields: yields[st.system], mode: st.mode });
  const { chosen, left } = plan, note = p => {
    if (p.behind == null) return '';
    const text = `${p.behind < 0.0005 ? 'about the same as' : `${pct(p.behind)} less than`} the last planet above`;
    return p.behind <= CLOSE ? `<span class="warn">Close call: ${text}</span>` : text;
  };
  const active = document.activeElement, key = active?.dataset?.yield && $('plan').contains(active) ? [active.dataset.yield, active.dataset.planet, active.value, active.selectionStart, active.selectionEnd] : null;
  if (!on.length) { say(`Nothing to plan in ${esc(st.system)}`, `<p>${usable.length ? 'All of its planet types are switched off. Pick some to plan them.' : 'None of its planets can have a colony.'}</p>`); return; }
  say(chosen.length ? `${isk(plan.total * 24)} ISK a day from ${chosen.length} planet${chosen.length > 1 ? 's' : ''} in ${esc(st.system)}` : `Nothing in ${esc(st.system)} has a price and a yield`, `<p>These choices sell for the most at Jita ${MODES[st.mode].sellAt} prices, if every planet works alone.${on.length < st.slots ? ` Only ${on.length} planet${on.length > 1 ? 's are' : ' is'} available, so ${st.slots - on.length} of your ${st.slots} would be spare.` : ''} Pick a planet to enter what it really yields.</p>
<table>${head(PLAN_COLS, {})}<tbody>${chosen.map(p => planetRow(p, '')).join('')}
${chosen.length ? `<tr class="total"><td>Total</td><td></td><td></td><td data-l="ISK a day">${profit(plan.total * 24)}</td><td></td></tr>` : ''}
${left.length ? `<tr class="sub"><td colspan="${PLAN_COLS.length}">Left out</td></tr>${left.map(p => planetRow(p, note(p))).join('')}` : ''}</tbody></table>
<p>This leaves out customs office tax, hauling, and extractors slowing down over time. ${num(st.rate)} P0 an hour is only a starting figure, so change it to match your own planets.</p>`);
  if (!key) return;
  const box = $('plan').querySelector(`[data-yield="${key[0]}"][data-planet="${key[1]}"]`);
  if (box) { box.value = key[2]; box.focus({ preventScroll: true }); box.setSelectionRange(key[3], key[4]); }
}

function showTab() {
  for (const t of TABS) { const on = st.tab === t; $(t).hidden = !on; $('tab-' + t).setAttribute('aria-selected', on); $('tab-' + t).tabIndex = on ? 0 : -1; }
  document.querySelectorAll('[data-for]').forEach(e => { e.hidden = e.dataset.for !== st.tab; });
}
// The best of the products shown, by margin when that's the order and otherwise by profit from your planets.
function best(rows) {
  const by = st.sort === 'margin' ? 'margin' : 'chain', p = rows.filter(p => value.chain(p) > 0).sort((a, b) => value[by](b) - value[by](a))[0];
  return p ? `Best: ${esc(p.name)}, ${by === 'margin' ? `${pct(p.margin)} margin` : `${isk(p.profit.chain)} ISK a cycle`}` : rows.length ? 'None of these make a profit' : 'No products match these filters';
}
function render() {
  store.set('pi', st); showTab(); renderColony();
  $('planets').innerHTML = PLANETS.map(p => `<button type="button" value="${p}" aria-pressed="${st.planets.includes(p)}">${p}</button>`).join('') + `<button type="button" value="*">${st.planets.length === PLANETS.length ? 'Clear' : 'All'}</button>`;
  $('status').textContent = error || (market ? `${priceNote(market)} Customs office tax is not included.` : 'Loading prices');
  sortMenu(COLS, st, TEXT, render);
  const say = (title, body) => { $('headline').innerHTML = st.tab === 'colony' ? planTitle : title; $('out').innerHTML = body; };
  if (!market) { say(error ? 'No prices to work with' : 'Loading prices', error ? `<p>${error}</p>` : ''); return; }
  const all = piProducts(items, market.prices, st.planets, st.mode), q = st.q.trim().toLowerCase();
  const full = all.filter(p => p.supply === 'full').length;
  const rows = all.filter(p => (st.tier === 'all' || p.tier === st.tier) && (st.supply === 'all' || p.supply === st.supply) && (!q || words(p).includes(q)))
    .sort((a, b) => compare(value[st.sort](a), value[st.sort](b), st.dir) || a.name.localeCompare(b.name));
  const { buyAt, sellAt } = MODES[st.mode];
  say(best(rows), `<p>${st.planets.length ? `Your planets can fully supply ${full} of ${all.length} products. The first two ISK columns are profit for one factory cycle, using your own P1 where you can or buying all of it.` : 'Pick the planets you have. Until you do, P2 and above are costed as if you buy all the P1. Profit is for one factory cycle.'}${rows.length < all.length ? ` Showing ${rows.length} of ${all.length}.` : ''}</p>
${st.tier === 'P1' ? `<p>“Gain from last step” is the P1’s sale price minus what its P0 costs to buy. ${buyAt === sellAt ? 'Below zero, the P0 is worth more sold raw.' : 'Below zero, buying the P0 to make it loses money.'}</p>` : ''}
${rows.length ? `<table>${head(COLS, st)}<tbody>${rows.map(row).join('')}</tbody></table>` : ''}`);
}
async function refresh(force) {
  if (force) store.set('prices.' + HUBS[0].id, null);
  $('refresh').disabled = true; error = '';
  try { market = await loadPrices(HUBS[0].id, items.map(i => i.id)); } catch (e) { console.error(e); error = priceError; }
  $('refresh').disabled = false; render();
}

$('mode').innerHTML = options(MODE_NAMES, st.mode); $('tier').innerHTML = options(TIERS, st.tier);
$('supply').innerHTML = options([['all', 'Any'], ...Object.entries(SUPPLY)], st.supply); $('q').value = st.q; const linked = (new URLSearchParams(location.search).get('system') ?? '').trim(); $('system').value = linked || st.system;     // a link beats the last system used
for (const k of ['mode', 'tier', 'supply']) $(k).addEventListener('change', e => { st[k] = e.target.value; render(); });
$('slots').innerHTML = options(SLOTS.map(n => [n, n]), st.slots);
$('slots').addEventListener('change', e => { st.slots = +e.target.value; render(); });
numberField('rate', { read: parseNumber, ok: n => n > 0, get: () => st.rate, set: n => { st.rate = n; render(); }, hint: 'Use a number above 0, such as 8,000 or 8k.' });
$('plan').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const at = b.dataset.planet; openPlanet = openPlanet === at ? '' : at; renderColony(); $('plan').querySelector(`button[data-planet="${at}"]`)?.focus({ preventScroll: true }); });
// Saved at once, but redrawn after a pause, so planets don't change places at every digit.
$('plan').addEventListener('input', e => {
  const { yield: id, planet } = e.target.dataset, text = e.target.value.trim(), n = parseNumber(text), own = (yields[st.system] ??= {})[planet] ??= {}, bad = !!text && n == null, use = bad ? editing?.before : n;
  if (use == null) delete own[id]; else own[id] = use;     // text it can't read puts back the last figure that was settled on, by a pause or by coming to the box
  if (bad) slips.set(slipKey(e.target.dataset), text); else slips.delete(slipKey(e.target.dataset));
  e.target.setAttribute('aria-invalid', bad); $(e.target.id + '-note').textContent = bad ? slipNote(use) : '';
  store.set('pi.yields', yields); clearTimeout(yieldTimer); yieldTimer = setTimeout(renderColony, 600);
});
$('plan').addEventListener('focusin', e => { const { yield: id, planet } = e.target.dataset; if (id) editing = { before: yields[st.system]?.[planet]?.[id] }; });
$('plan').addEventListener('focusout', e => { const d = e.target.dataset; if (d.yield && !slips.has(slipKey(d))) e.target.value = yields[st.system]?.[d.planet]?.[d.yield] ?? ''; });
$('q').addEventListener('input', e => { st.q = e.target.value; render(); });
$('system').addEventListener('input', () => pickSystem(false)); $('system').addEventListener('change', () => pickSystem(true));
$('tabs').addEventListener('click', e => { const t = e.target.dataset.tab; if (t) { st.tab = t; render(); } });
$('tabs').addEventListener('keydown', e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; st.tab = TABS.find(t => t !== st.tab); render(); $('tab-' + st.tab).focus(); });
$('planets').addEventListener('click', e => { const v = e.target.value; if (!v) return; st.planets = v === '*' ? (st.planets.length === PLANETS.length ? [] : [...PLANETS]) : st.planets.includes(v) ? st.planets.filter(p => p !== v) : [...st.planets, v]; render(); $('planets').querySelector(`[value="${v}"]`).focus(); });
$('out').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.sort) sortBy(st, b.dataset.sort, TEXT); if (b.dataset.open) open = open === +b.dataset.open ? 0 : +b.dataset.open; render(); $('out').querySelector(b.dataset.sort ? `[data-sort="${b.dataset.sort}"]` : `[data-open="${b.dataset.open}"]`)?.focus({ preventScroll: true }); });
$('refresh').addEventListener('click', () => refresh(true));
$('recent').addEventListener('click', e => { const n = e.target.dataset.system; if (!n) return; $('system').value = n; pickSystem(true); $('recent').querySelector('button').focus(); });

showTab(); pinHeadings();
const [i, meta] = await Promise.all([data('pi'), data('meta')]);
items = i; footer(meta); render(); refresh();
try { systems = await data('systems'); pickSystem($('system').value === linked); if (st.system) remember(st.system); showRecent(); }
catch (e) { console.error(e); $('system').disabled = true; showSystem('Could not load the list of systems. Pick your planets by hand, or reload the page.'); }
