// What to make on each planet of a system, when every planet works alone and sells what it makes.
import { FOUND_ON, MODES, expand } from './pi.js';

// Everything one planet can make by itself, best first. yields: {resourceId: P0 per hour with every extractor head on it}
function planetOptions(planet, items, byId, prices, { rate, yields, sellAt }) {
  const own = yields[planet.at] || {};
  return items.filter(i => i.tier === 'P1' || i.tier === 'P2').flatMap(item => {
    const raw = [...expand(byId, item, item.quantity, 'P0')].map(([id, qty]) => ({ id, name: byId.get(id).name, qty, yield: own[id] ?? rate }));
    if (!raw.every(r => FOUND_ON[r.id]?.includes(planet.type))) return [];
    // The heads are shared out so that no resource piles up: hours of extraction for one cycle's worth, added together
    const hours = raw.reduce((t, r) => t + r.qty / r.yield, 0), units = item.quantity / hours, price = prices[item.id]?.[sellAt] ?? null;
    return [{ id: item.id, name: item.name, tier: item.tier, units, isk: price == null ? null : units * price, raw: raw.map(r => ({ ...r, share: r.yield > 0 ? r.qty / r.yield / hours : null })) }];
  }).sort((a, b) => (a.isk == null) - (b.isk == null) || b.isk - a.isk || a.name.localeCompare(b.name));
}

// items: data/pi.json. planets: from planetList. yields: {planet: {resourceId: P0 per hour}}, over the shared rate. Units and ISK are per hour.
// Taking each planet's best product and then the best planets is the best plan only because no planet supplies another.
export function colonyPlan(items, prices, planets, { slots, rate, yields = {}, mode }) {
  const byId = new Map(items.map(i => [i.id, i])), { sellAt } = MODES[mode];
  const ranked = planets.filter(p => p.type).map(p => {
    const options = planetOptions(p, items, byId, prices, { rate, yields, sellAt }), paying = options.filter(o => o.isk > 0);
    return { ...p, options, best: paying[0] ?? null, next: paying[1] ?? null };
  }).sort((a, b) => (b.best?.isk ?? 0) - (a.best?.isk ?? 0));     // ties stay in orbit order
  const chosen = ranked.filter(p => p.best).slice(0, slots), last = chosen.at(-1)?.best.isk;
  const left = ranked.filter(p => !chosen.includes(p)).map(p => ({ ...p, behind: p.best ? 1 - p.best.isk / last : null }));
  return { chosen, left, total: chosen.reduce((t, p) => t + p.best.isk, 0) };
}
