// Budgets and price tables shared by the lighting and tiling specifications.
import fs from 'node:fs';
import path from 'node:path';
import { euro, link, table } from './page.js';

export const prices = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config/prices.json'), 'utf8'));
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
/** Where a price comes from: the shop with a link, or an estimate. A shop is [name, address]. */
export const priceFrom = (basis, shop) => (shop ? link(shop[1], shop[0].replaceAll(' ', '&nbsp;')) : basis.replaceAll(' ', '&nbsp;'));
export const unitEuro = (v) => `€${v.toFixed(2)}`;
/** Adds up materials, work and extras, with contingency and the margin on everything that is not a shop price. */
export const budget = (items, tasks, extras) => {
  const b = { materials: sum(items, (x) => x.total), listed: sum(items.filter((x) => x.listed), (x) => x.total), labour: sum(tasks, (x) => x.total), extras };
  b.contingency = (b.materials + b.labour + b.extras) * prices.contingency;
  b.total = b.materials + b.labour + b.extras + b.contingency;
  b.margin = (b.total - b.listed) * prices.estimateMargin;
  return b;
};

/** The items of a budget, with their prices. */
export const priceTable = (items, b) => table(['Item', 'Quantity', 'Unit price', 'Total', 'Price from', 'Note'], [
  ...items.map((x) => [x.item, `${x.quantity}${x.unit ? ` ${x.unit}` : ''}`, unitEuro(x.price), euro(x.total), priceFrom(x.listed ? 'Shop price' : 'Estimate', x.shop), x.note]),
  { total: ['Materials', '', '', euro(b.materials), '', `${euro(b.listed)} at shop prices, ${euro(b.materials - b.listed)} estimated`] },
], 'tight dense');
