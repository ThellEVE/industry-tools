import { readFileSync } from 'node:fs';
export const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
export const json = p => JSON.parse(read(p));
export const { prices, adjusted } = json('tests/fixtures/prices.json');
