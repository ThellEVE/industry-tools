// Freezes current Jita prices and adjusted prices for every item the tools use, into tests/fixtures/prices.json.
// Only needed when regenerating the reference results with generate.cjs.
import { readFile, writeFile } from 'node:fs/promises';
const data = async f => JSON.parse(await readFile(new URL(`../../data/${f}.json`, import.meta.url)));
const [rx, pi, ores] = await Promise.all(['reactions', 'pi', 'ores'].map(data));
const ids = [...new Set([...Object.keys(rx.names), ...pi.map(i => i.id), ...ores.map(o => o.typeId), 34, 35, 36, 37, 38, 39, 40, 11399].map(Number))].sort((a, b) => a - b);
const get = async u => (await fetch(u)).json();
const f = await get(`https://market.fuzzwork.co.uk/aggregates/?station=60003760&types=${ids}`), a = new Map((await get('https://esi.evetech.net/latest/markets/prices/')).map(p => [p.type_id, p.adjusted_price]));
const n = v => +v || null;
const prices = Object.fromEntries(ids.map(i => [i, { sell: n(f[i].sell.min), buy: n(f[i].buy.max), sell5: n(f[i].sell.percentile), buy5: n(f[i].buy.percentile) }]));
await writeFile(new URL('../fixtures/prices.json', import.meta.url), JSON.stringify({ prices, adjusted: Object.fromEntries(ids.map(i => [i, a.get(i) ?? 0])) }) + '\n');
console.log(ids.length, 'items', Object.values(prices).filter(p => !p.sell).length, 'without a sell price');
