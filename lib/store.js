// Settings and cached prices, kept in this browser only.
const P = 'industry.';
export const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(P + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch {} },
};
// Saved settings laid over the defaults, dropping anything of the wrong type or no longer offered.
// allowed: {key: [values]} or {key: value => boolean}
export function settings(name, defaults, allowed = {}) {
  const saved = store.get(name, {}), st = { ...defaults };
  for (const [k, d] of Object.entries(defaults)) {
    const v = saved?.[k], a = allowed[k];
    if (v === undefined || v === null || typeof v !== typeof d || Array.isArray(v) !== Array.isArray(d)) continue;
    if (typeof v === 'number' && !Number.isFinite(v)) continue;
    if (Array.isArray(a) ? !a.includes(v) : a && !a(v)) continue;
    st[k] = v;
  }
  return st;
}
