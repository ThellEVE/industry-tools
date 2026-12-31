import { $, esc, num, isk, profit, pct, icon, options, list, head, sortBy, sortMenu, numberField, pinHeadings, foldWhenNarrow, compare, data, footer, priceNote, priceError } from '../lib/ui.js';
import { store, settings } from '../lib/store.js';
import { loadPrices, loadAdjusted, HUBS } from '../lib/prices.js';
import { parseNumber, parsePercent } from '../lib/numbers.js';
import { reaction, productIndex, RIGS, SECURITY } from '../calc/reactions.js';

const SECTIONS = [
  ['hybrid', 'Hybrid', 'Hybrid'],
  ['composite-simple', 'Composite', 'Simple'], ['composite-complex', 'Composite', 'Complex', true],
  ['composite-unrefined', 'Composite', 'Unrefined, before reprocessing'], ['unrefined-mineral', 'Composite', 'Unrefined minerals, before reprocessing'],
  ['booster-synth', 'Biochemical', 'Synth boosters'], ['booster-standard', 'Biochemical', 'Standard boosters'],
  ['booster-improved', 'Biochemical', 'Improved boosters', true], ['booster-strong', 'Biochemical', 'Strong boosters', true],
  ['molecular-forging', 'Biochemical', 'Molecular-forged'], ['other', 'Other', 'Other reactions'],
].flatMap(([key, family, title, chains]) => [{ key, family, title, chain: false }, ...(chains ? [{ key, family, title: title + ', making the intermediates too', chain: true }] : [])]);
const SIDES = [['sell', 'Jita sell price'], ['buy', 'Jita buy price']];
const RIG_NAMES = [['none', 'None'], ['T1', 'T1 (2%)'], ['T2', 'T2 (2.4%)']], SPACE = [['low', 'Lowsec'], ['null', 'Nullsec'], ['wh', 'Wormhole']];
const COLS = [['name', 'Reaction'], ['input', 'Inputs'], ['fees', 'Fees and tax'], ['output', 'Output'], ['profit', 'Profit'], ['margin', 'Profit %']];
const TEXT = ['name'];

const percent = v => v >= 0 && v <= 100, okNumber = { runs: v => Number.isInteger(v) && v >= 1 && v <= 100000, costIndex: percent, facilityTax: percent, salesTax: percent };
const st = settings('reactions', { family: 'Hybrid', runs: 100, buyAt: 'sell', sellAt: 'buy', rig: 'none', security: 'wh', costIndex: 0, facilityTax: 0, salesTax: 0, sort: 'margin', dir: -1 },
  { family: ['All', 'Hybrid', 'Composite', 'Biochemical'], buyAt: ['sell', 'buy'], sellAt: ['sell', 'buy'], rig: Object.keys(RIGS), security: Object.keys(SECURITY), sort: COLS.map(c => c[0]), dir: [1, -1], ...okNumber });
let formulas = [], names = {}, byProduct, market = null, adjusted = null, error = '', open = '';

const value = { name: x => names[x.output.id], input: x => x.inputCost, fees: x => x.feeTotal, output: x => x.output.total, profit: x => x.profit, margin: x => x.margin };
const keyOf = x => x.formula.id + (x.chain ? 'c' : '');
const line = x => `<li><span>${num(x.qty)} x ${esc(names[x.id])}${x.unit == null ? '' : `<small>${isk(x.unit)} each</small>`}</span><span>${isk(x.total)}</span></li>`;
const sumLine = (label, v) => `<li><span>${label}</span><span>${isk(v)}</span></li>`;

function detail(x) {
  const steps = x.jobs.slice(1).sort((a, b) => b.depth - a.depth);
  return `<tr class="more"><td colspan="${COLS.length}">${x.unpriced.length ? `<p class="warn">No Jita price for ${esc(list(x.unpriced.map(i => names[i])))}, so the profit is unknown.</p>` : ""}<div class="cols">
<div><h4>Buy for ${num(x.runs)} run${x.runs > 1 ? 's' : ''}</h4><ul class="lines">${x.inputs.map(line).join('')}</ul></div>
${steps.length ? `<div><h4>Make first</h4><ul class="lines">${steps.map(j => `<li><span>${num(j.runs)} run${j.runs > 1 ? 's' : ''} of ${esc(names[j.formula.output[0]])}<small>${j.inputs.map(i => `${num(i.qty)} x ${esc(names[i.id])}`).join(', ')}</small></span></li>`).join('')}</ul></div>` : ''}
${x.extra.length ? `<div><h4>Left over, not counted in the profit</h4><ul class="lines">${x.extra.map(line).join('')}</ul></div>` : ''}
<div><h4>Result</h4><ul class="lines">${line(x.output)}${sumLine('Inputs', x.inputCost)}${sumLine('System cost', x.fees.system)}${sumLine('Facility tax', x.fees.facility)}${sumLine('SCC surcharge (4%)', x.fees.scc)}${sumLine('Sales tax', x.fees.sales)}<li class="sum"><span>Profit</span><span>${profit(x.profit)}</span></li></ul>
<p>Job fees are based on an estimated item value of ${isk(x.itemValue)}. Materials used: ${(x.mult * 100).toFixed(2)}%.</p></div></div></td></tr>`;
}
const row = x => `<tr><td><div class="item">${icon(x.output.id)}<button type="button" class="name" data-open="${keyOf(x)}" aria-expanded="${open === keyOf(x)}">${esc(names[x.output.id])}</button></div></td>
<td data-l="Inputs">${isk(x.inputCost)}</td><td data-l="Fees and tax">${isk(x.feeTotal)}</td><td data-l="Output">${isk(x.output.total)}</td><td data-l="Profit">${profit(x.profit)}</td><td data-l="Profit %">${pct(x.margin)}</td></tr>${open === keyOf(x) ? detail(x) : ''}`;

// The best row, by profit when that's the order and otherwise by profit %.
function best(rows) {
  const by = st.sort === 'profit' ? 'profit' : 'margin', x = rows.filter(x => x.profit > 0).sort((a, b) => b[by] - a[by])[0];
  return x ? `Best: ${esc(names[x.output.id])}, ${by === 'profit' ? `${isk(x.profit)} ISK` : `${pct(x.margin)} profit`}${x.chain ? ', making the intermediates' : ''}` : 'None of these make a profit';
}
const nameOf = (l, v) => l.find(x => x[0] === v)[1];
function render() {
  store.set('reactions', st);
  $('status').textContent = error || (market ? priceNote(market) : 'Loading prices');
  $('structureNote').textContent = `${st.rig === 'none' ? 'No rig' : `${st.rig} rig, ${nameOf(SPACE, st.security).toLowerCase()}`}, ${num(st.costIndex, 4)}% cost index, ${num(st.facilityTax, 4)}% facility tax, ${num(st.salesTax, 4)}% sales tax`;
  sortMenu(COLS, st, TEXT, render);
  if (!market || !adjusted) { $('headline').textContent = error ? 'No prices to work with' : 'Loading prices'; $('out').innerHTML = error ? `<p>${error}</p>` : ''; return; }
  const groups = SECTIONS.filter(s => st.family === 'All' || s.family === st.family).map(s => ({ ...s,
    rows: formulas.filter(f => f.section === s.key).map(f => reaction(f, byProduct, market.prices, adjusted, { ...st, chain: s.chain }))
      .sort((a, b) => compare(value[st.sort](a), value[st.sort](b), st.dir) || names[a.output.id].localeCompare(names[b.output.id])) })).filter(s => s.rows.length);
  const all = groups.flatMap(g => g.rows), good = all.filter(x => x.profit > 0).length, blank = all.filter(x => x.profit == null).length;
  $('headline').innerHTML = best(all);
  $('out').innerHTML = `<p>${good} of ${all.length} make a profit at ${num(st.runs)} run${st.runs > 1 ? 's' : ''}.${blank ? ` ${blank} can’t be worked out, because something in them has no Jita price right now.` : ''}</p>
${groups.map(g => `<h3>${g.title}</h3><table>${head(COLS, st)}<tbody>${g.rows.map(row).join('')}</tbody></table>`).join('')}`;
}
async function refresh(force) {
  if (force) { store.set('prices.' + HUBS[0].id, null); store.set('adjusted', null); }
  $('refresh').disabled = true; error = '';
  const ids = Object.keys(names).map(Number);
  try { [market, adjusted] = await Promise.all([loadPrices(HUBS[0].id, ids), loadAdjusted(ids)]); } catch (e) { console.error(e); error = priceError; }
  $('refresh').disabled = false; render();
}

const choices = { family: ['Hybrid', 'Composite', 'Biochemical', 'All'].map(f => [f, f]), buyAt: SIDES, sellAt: SIDES, rig: RIG_NAMES, security: SPACE };
for (const [k, l] of Object.entries(choices)) { $(k).innerHTML = options(l, st[k]); $(k).addEventListener('change', e => { st[k] = e.target.value; render(); }); }
for (const [k, ok] of Object.entries(okNumber)) numberField(k, { ok, read: k === 'runs' ? parseNumber : parsePercent, get: () => st[k], set: v => { st[k] = v; render(); }, hint: k === 'runs' ? 'Use a whole number from 1 to 100,000.' : 'Use a percentage from 0 to 100.' });
foldWhenNarrow($('structureBox')); pinHeadings();
$('out').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const { sort, open: o } = b.dataset;
  const at = [...$('out').querySelectorAll('button')].indexOf(b);
  if (sort) sortBy(st, sort, TEXT); if (o) open = open === o ? '' : o; render();
  (o ? $('out').querySelector(`[data-open="${o}"]`) : $('out').querySelectorAll('button')[at])?.focus({ preventScroll: true }); });
$('refresh').addEventListener('click', () => refresh(true));

const [r, meta] = await Promise.all([data('reactions'), data('meta')]);
({ formulas, names } = r); byProduct = productIndex(formulas); footer(meta); render(); refresh();
