// Small helpers shared by the three pages.
import { store } from './store.js';
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = (n, d = 0) => n == null ? '–' : n.toLocaleString(undefined, { maximumFractionDigits: d });
export function isk(n) {
  if (n == null) return '<span class="mut">No price</span>';
  const a = Math.abs(n), s = n < 0 ? '-' : '';
  return s + (a >= 1e12 ? (a / 1e12).toFixed(2) + 'T' : a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e4 ? (a / 1e3).toFixed(1) + 'k' : a.toLocaleString(undefined, { maximumFractionDigits: a < 100 ? 2 : 0 }));
}
export const profit = n => n == null ? isk(n) : `<b class="${n < 0 ? 'neg' : 'ok'}" title="${num(n)} ISK">${isk(n)}</b>`;
export const pct = n => n == null ? '<span class="mut">–</span>' : `${(n * 100).toFixed(1).replace(/^-0\.0$/, '0.0')}%`;
export const icon = (id, size = 32) => `<img src="https://images.evetech.net/types/${id}/icon?size=64" alt="" width="${size}" height="${size}" loading="lazy">`;
export const options = (list, now) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(now) ? ' selected' : ''}>${esc(l)}</option>`).join('');
export const list = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);

// Sortable column headings. cols: [key, label]; an empty key can't be sorted
export const head = (cols, st) => `<thead><tr>${cols.map(([k, l]) => `<th${k && k === st.sort ? ` aria-sort="${st.dir > 0 ? 'ascending' : 'descending'}"` : ''}>${k ? `<button type="button" data-sort="${k}">${l}</button>` : l}</th>`).join('')}</tr></thead>`;
// Text columns start A to Z, number columns start with the biggest.
export function sortBy(st, key, textKeys) { if (st.sort === key) st.dir *= -1; else { st.sort = key; st.dir = textKeys.includes(key) ? 1 : -1; } }
// Rows without a value always go last, whichever way the column is sorted.
export const compare = (a, b, dir) => a == null || b == null ? (a == null) - (b == null) : (typeof a === 'string' ? a.localeCompare(b) : a - b) * dir;

// The same choice of order for windows too narrow for column headings. Each column is offered the way round it starts.
export function sortMenu(cols, st, textKeys, on) {
  const way = k => textKeys.includes(k) ? 1 : -1, box = $('sort');
  box.innerHTML = options(cols.filter(c => c[0]).map(([k, l]) => [k, `${l}, ${k === 'name' ? 'A to Z' : way(k) > 0 ? 'lowest first' : 'highest first'}`]), st.sort) + (st.dir === way(st.sort) ? '' : `<option value="" selected>${cols.find(c => c[0] === st.sort)[1]}, reversed</option>`);
  box.onchange = () => { if (!box.value) return; st.sort = box.value; st.dir = way(box.value); on(); };
}
// A box for one number, with a note under it called <id>Note. read: text => number or null. ok: number => whether it's allowed.
// Text it can't use stays put and is flagged, and the value from before the edit stays in use.
export function numberField(id, { read, ok, get, set, hint }) {
  const box = $(id), value = () => { const n = read(box.value); return n != null && ok(n) ? n : null; };
  let before = get();
  box.value = before;
  box.addEventListener('focus', () => { before = get(); });
  box.addEventListener('input', () => { const n = value(); box.setAttribute('aria-invalid', n == null); $(id + 'Note').textContent = n == null ? `${hint} Still using ${num(before, 4)}.` : ''; set(n ?? before); });
  box.addEventListener('change', () => { if (value() != null) box.value = get(); });
}
// Keeps column headings just below the answer line, however tall it is.
export const pinHeadings = () => new ResizeObserver(([e]) => document.documentElement.style.setProperty('--answer', `${Math.floor(e.target.offsetHeight)}px`)).observe(document.querySelector('.answer'));
// Boxes that rarely change start folded unless there's a column for them beside the answer.
export function foldWhenNarrow(box) { const wide = matchMedia('(min-width:1200px)'), set = () => { box.open = wide.matches; }; set(); wide.addEventListener('change', set); }

export async function copy(button, text) {
  const label = button.dataset.label ??= button.textContent; let ok = true;     // a second press must not take "Copied" as the label
  try { await navigator.clipboard.writeText(text); }
  catch { const a = document.createElement('textarea'); a.value = text; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select(); ok = document.execCommand('copy'); a.remove(); }
  button.textContent = ok ? 'Copied' : 'Copy failed'; setTimeout(() => { button.textContent = label; }, 1500);
}
export const data = async name => { const r = await fetch(new URL(`../data/${name}.json`, import.meta.url)); if (!r.ok) throw Error(`${name}.json returned ${r.status}`); return r.json(); };

// Fills the shared footer once the game data version is known.
export function footer(meta) {
  $('foot').innerHTML = `<p>Recipes come from EVE’s static data of ${new Date(meta.released).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. Prices come from <a href="https://market.fuzzwork.co.uk/">Fuzzwork</a> and <a href="https://developers.eveonline.com/">ESI</a>. Your settings stay in this browser.</p>
<p>Based on <a href="https://github.com/NarcisussX/Triff.Tools-Source">Triff.Tools</a> by NarcisussX. Free software under the <a href="../LICENSE">GPL, version 3 or later</a>. <a href="https://github.com/ThellEVE/industry-tools">Source and list of changes</a>.</p>
<p>EVE Online and the EVE logo are the registered trademarks of CCP hf. All rights are reserved worldwide. This is a fan-made tool. CCP hf. does not endorse it and is not affiliated with it.</p>`;
}
export const priceNote = p => `${p.source === 'ESI' ? 'Prices read from ESI' : 'Prices loaded'} at ${new Date(p.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`;
export const priceError = 'Could not load market prices. Check your connection, or EVE may be in downtime (11:00 UTC).';
export { store };
