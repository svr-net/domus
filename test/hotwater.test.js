import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { hotWater } from '../tools/hotwater.js';
import { sunOn } from '../tools/solar.js';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`../config/${name}`, import.meta.url), 'utf8'));
const { system } = read('hot-water.json');
const { climate } = read('solar.json');

test('a flat surface gets the sunshine in the weather data', () => {
  sunOn(climate, { tilt: 0, azimuth: 0 }).forEach((kwh, m) => assert.ok(Math.abs(kwh / climate.global[m] - 1) < 0.03, `month ${m + 1}: ${kwh}`));
});

test('sun and electricity together make all the hot water', () => {
  for (const { need, solar, backup, share } of hotWater(climate, system).months) {
    assert.ok(share >= 0 && share <= 1);
    assert.ok(Math.abs(solar + backup - need) < 1e-9);
  }
});

test('more people need more electricity, and more collectors need less', () => {
  const covered = (change) => hotWater(climate, system, change).covered;
  assert.ok(covered({ people: 3 }) > covered({ people: 6 }));
  assert.ok(covered({ area: 6.9 }) > covered({ area: 4.6 }));
  assert.ok(covered({ area: 4.6 }) > covered({ area: 2.3 }));
  assert.ok(covered({ tank: 300 }) > covered({ tank: 200 }));
});

test('summer needs almost no electricity, and winter still does', () => {
  const { months } = hotWater(climate, system);
  assert.ok(months[6].share > 0.95);
  assert.ok(months[11].share < 0.6);
});
