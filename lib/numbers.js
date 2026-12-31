// Reads numbers the way people type and paste them.
const SCALE = { k: 1e3, m: 1e6, b: 1e9 };
export const AMOUNT = /(\d[\d_,.'’]*(?:[ \u00a0\u2009\u202f]\d{3}(?!\d)[\d_,.'’]*)*)(?:[ \u00a0]?([kmb])(?![\p{L}\p{N}]))?/iu;
// digits: a number with any separators, as matched above. letter: k, m or b, if there was one
export function readNumber(digits, letter) {
  const t = digits.replace(/[^\d.,]/g, '').replace(/[.,]+$/, ''), seps = t.match(/[.,]/g) || [], last = seps.at(-1), after = t.length - 1 - t.lastIndexOf(last);
  // The last separator marks decimals if it differs from the others. On its own it does too, unless three digits follow, but "1.234m" is always 1.234 million.
  const decimal = seps.length > 1 ? seps[0] !== last && seps.indexOf(last) === seps.length - 1 : seps.length === 1 && (after < 3 || (letter && last === '.'));
  const whole = decimal ? t.slice(0, t.lastIndexOf(last)) : t, v = Number(whole.replace(/\D/g, '') + (decimal ? '.' + t.slice(-after) : ''));
  return +(v * (SCALE[letter?.toLowerCase()] ?? 1)).toFixed(3);
}
// One typed number, such as "400,000", "400 000", "2.5" or "1.5m". -> the number, or null when it's empty or can't be read
export function parseNumber(text) {
  const t = text.trim(), m = t.match(AMOUNT);
  return m && m[0] === t ? readNumber(m[1], m[2]) : null;
}
// The same for a box that shows whole numbers with separators. -> whole units, 0 when empty, or null when it can't be read
// group: the thousands separator the box shows. Deleting a digit from "50,000" leaves "50,00", which means 5,000 and not 50.
export function parseAmount(text, group = ',') {
  const t = /\s/.test(group) ? text.replace(/\s/g, '') : text.trim(), parts = t.split(group);
  if (!t) return 0;
  const n = parseNumber(parts.length === 2 && parts[0].length <= 3 && /^\d*$/.test(parts[1]) ? parts.join('') : t);
  return n == null ? null : Math.floor(n);
}
// A percentage, such as "3.6", "3,6" or "3.6%". -> the number, 0 when empty, or null when it can't be read
export function parsePercent(text) {
  const t = text.replace(/[\s%]/g, '').replace(',', '.');
  return !t ? 0 : /^(\d+\.?\d*|\.\d+)$/.test(t) ? +t : null;
}
