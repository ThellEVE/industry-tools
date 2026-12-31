// Live market prices, fetched straight from public sources by the browser.
import { get, pool } from './net.js';
import { store } from './store.js';

const FUZZWORK = 'https://market.fuzzwork.co.uk/aggregates/', ESI = 'https://esi.evetech.net/latest';
export const HUBS = [
  { id: 60003760, region: 10000002, name: 'Jita' },
  { id: 60008494, region: 10000043, name: 'Amarr' },
  { id: 60011866, region: 10000032, name: 'Dodixie' },
  { id: 60005686, region: 10000042, name: 'Hek' },
  { id: 60004588, region: 10000030, name: 'Rens' },
];
const MAX_AGE = 5 * 60e3, ADJUSTED_MAX_AGE = 60 * 60e3;
const price = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };     // both sources use 0 for "no orders"

// Average price of the best 5% of the volume, as Triff.Tools worked it out. best: -1 cheapest first, 1 dearest first
export function best5pct(orders, best) {
  const total = orders.reduce((s, o) => s + o.volume_remain, 0);
  if (!total) return null;
  const want = Math.max(1, Math.floor(total * 0.05));
  let got = 0, sum = 0;
  for (const o of [...orders].sort((a, b) => best * (b.price - a.price))) {
    const take = Math.min(o.volume_remain, want - got);
    got += take; sum += o.price * take;
    if (got >= want) break;
  }
  return sum / got;
}
export function fromOrders(orders) {
  const sell = orders.filter(o => !o.is_buy_order), buy = orders.filter(o => o.is_buy_order);
  return { sell: price(Math.min(...sell.map(o => o.price))), buy: price(Math.max(...buy.map(o => o.price))), sell5: price(best5pct(sell, -1)), buy5: price(best5pct(buy, 1)), stock: sell.reduce((s, o) => s + o.volume_remain, 0) };
}

async function fromFuzzwork(hub, ids) {
  const r = await get(`${FUZZWORK}?station=${hub.id}&types=${ids.join(',')}`);
  if (!r.ok) throw Error('Fuzzwork returned ' + r.status);
  const d = await r.json(), out = {};
  for (const id of ids) { const x = d[id]; if (!x) throw Error('Fuzzwork left out type ' + id); out[id] = { sell: price(x.sell.min), buy: price(x.buy.max), sell5: price(x.sell.percentile), buy5: price(x.buy.percentile), stock: Number(x.sell.volume) || 0 }; }
  return out;
}
async function fromEsi(hub, ids) {
  const out = {};
  await pool(ids, 12, async id => {
    const orders = [];
    for (let p = 1, n = 1; p <= n; p++) {
      const r = await get(`${ESI}/markets/${hub.region}/orders/?order_type=all&type_id=${id}&page=${p}`);
      if (!r.ok) throw Error('ESI returned ' + r.status);
      n = +(r.headers.get('x-pages') || 1); orders.push(...await r.json());
    }
    out[id] = fromOrders(orders.filter(o => o.location_id === hub.id));
  });
  return out;
}

// -> { prices: {typeId: {sell, buy, sell5, buy5, stock}}, at: ms, source }. A null price means nobody is trading it there; stock is the units on sale.
export async function loadPrices(hubId, ids) {
  const hub = HUBS.find(h => h.id === hubId) || HUBS[0], key = 'prices.' + hub.id, list = [...new Set(ids)].sort((a, b) => a - b);
  const old = store.get(key, null);
  if (old && Date.now() - old.at < MAX_AGE && list.every(i => i in old.prices)) return old;
  let prices, source = 'Fuzzwork';
  try { prices = await fromFuzzwork(hub, list); }
  catch (e) { console.warn('Fuzzwork is unavailable, reading orders from ESI instead.', e); prices = await fromEsi(hub, list); source = 'ESI'; }
  const now = { prices, at: Date.now(), source };
  store.set(key, now);
  return now;
}

// CCP's adjusted prices, which industry job fees are based on. -> {typeId: price}
export async function loadAdjusted(ids) {
  const old = store.get('adjusted', null);
  if (old && Date.now() - old.at < ADJUSTED_MAX_AGE && ids.every(i => i in old.prices)) return old.prices;
  const r = await get(`${ESI}/markets/prices/`);
  if (!r.ok) throw Error('ESI returned ' + r.status);
  const all = new Map((await r.json()).map(p => [p.type_id, p.adjusted_price ?? 0]));
  const prices = Object.fromEntries(ids.map(i => [i, all.get(i) ?? 0]));
  store.set('adjusted', { at: Date.now(), prices });
  return prices;
}
