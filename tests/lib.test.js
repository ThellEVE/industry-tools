import test from 'node:test';
import assert from 'node:assert/strict';
import { best5pct, fromOrders } from '../lib/prices.js';
import { compare } from '../lib/ui.js';
import { settings, store } from '../lib/store.js';

const order = (price, volume_remain, is_buy_order = false) => ({ price, volume_remain, is_buy_order });
test('5% price averages the best orders by volume', () => {
  assert.equal(best5pct([order(20, 50), order(10, 4), order(12, 46)], -1), (10 * 4 + 12) / 5);
  assert.equal(best5pct([order(20, 50), order(10, 50)], 1), 20);
  assert.equal(best5pct([], 1), null);
});
test('no orders on one side means no price, never zero or infinity', () => {
  assert.deepEqual(fromOrders([order(5, 10)]), { sell: 5, buy: null, sell5: 5, buy5: null, stock: 10 });
  assert.deepEqual(fromOrders([]), { sell: null, buy: null, sell5: null, buy5: null, stock: 0 });
});
test('rows without a price sort last in both directions', () => {
  for (const dir of [1, -1]) assert.equal([3, null, 1].sort((a, b) => compare(a, b, dir)).at(-1), null);
});
test('saved settings that no longer fit fall back to the default', () => {
  const mem = {}; globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  store.set('t', { a: 'gone', b: 7, c: 'text', d: ['x'], junk: 1 });
  assert.deepEqual(settings('t', { a: 'one', b: 1, c: 2, d: [] }, { a: ['one', 'two'] }), { a: 'one', b: 7, c: 2, d: ['x'] });
});
