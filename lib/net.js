// Fetch with retries and ESI rate-limit handling, from capital-finder.
const ESI = 'https://esi.evetech.net/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let esiPause = 0;

function retryMs(r) {
  const ra = r.headers.get('retry-after'), rl = r.headers.get('x-esi-error-limit-reset');
  const s = Number(ra) || ((ra && !Number.isNaN(Date.parse(ra))) ? Math.max(1, (Date.parse(ra) - Date.now()) / 1000) : 0) || Number(rl) || 15;
  return 1000 * Math.min(60, s) + Math.random() * 1200;
}
export async function get(url, opt) {
  for (let i = 0; ; i++) {
    const esi = url.startsWith(ESI);
    if (esi && esiPause > Date.now()) await sleep(esiPause - Date.now() + Math.random() * 500);
    let r;
    try { r = await fetch(url, opt); } catch (e) { if (i > 1) throw e; await sleep(700 * (i + 1)); continue; }
    if (esi) {
      const rem = r.headers.get('x-esi-error-limit-remain');
      if (rem !== null && +rem < 15) esiPause = Math.max(esiPause, Date.now() + 1000 * Math.min(60, Number(r.headers.get('x-esi-error-limit-reset')) || 5));
    }
    if ((r.status === 420 || r.status === 429) && i < 4) { const ms = retryMs(r); if (esi) esiPause = Math.max(esiPause, Date.now() + ms); await sleep(ms); continue; }
    if (r.status >= 500 && i < 3) { await sleep(700 * (i + 1)); continue; }
    return r;
  }
}
export async function pool(items, n, fn) { const q = items.slice(); await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }
