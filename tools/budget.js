// The whole budget in one list. Every amount comes from a "Total, VAT included" row in docs/, so build those first.
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
export const building = JSON.parse(fs.readFileSync(path.join(root, 'config/building.json'), 'utf8'));
/** What one row of the building work costs: materials, and hours at the hourly rate. Rounded to €10, unless it is a shop price alone. */
export const rowCost = ([, , parts, hours]) => (hours ? Math.round((parts + hours * building.rate) / 10) * 10 : parts);
export const groupCost = (group) => group.rows.reduce((sum, row) => sum + rowCost(row), 0);

function totals(name, count) {
  const html = fs.readFileSync(path.join(root, 'docs', `${name}.html`), 'utf8');
  const list = [...html.matchAll(/<tr class="total">([\s\S]*?)<\/tr>/g)].filter(([, row]) => row.includes('Total, VAT included')).flatMap(([, row]) => [...row.matchAll(/€([\d,]+)/g)].map((m) => Number(m[1].replaceAll(',', ''))));
  if (list.length !== count) throw new Error(`Expected ${count} totals in ${name}, found ${list.length}`);
  return list;
}

/** Part, cost, colour on the page, document, and what is counted. */
export function wholeBudget() {
  const light = totals('lighting-spec', 4), tiles = totals('tiling-spec', 3), solar = totals('solar-extension', 4);
  const [air] = totals('air-conditioning', 1), [water] = totals('hot-water', 1), [plant] = totals('pool-plant-room', 1), [entrance] = totals('entrance-path', 1);
  return [
    ['Indoor lighting', light[0], '', 'Lighting', 'Light lines, drivers, Shelly devices, wall switches, sensors, network points and the electrician'],
    ['Pendants and lamp', light[1], '', 'Lighting', 'Three pendants over the island and an arc lamp'],
    ['Ceiling fans', light[2], '', 'Lighting', 'Four fans with their steel supports, fitted'],
    ['Outdoor and pool lighting', light[3], '', 'Lighting', 'Lamps on the pillars and beside the doors, lines on the steps and edges, pool line, sensor lamps on the entrance side'],
    ['Tiles indoors', tiles[0], 'tile', 'Tiling', 'Tiles with 10% spare, adhesive, grout and laying'],
    ['Tiles on the terraces', tiles[1], 'tile', 'Tiling', 'The same, with the outdoor steps and the covers of the two rain channels'],
    ['Tiles in the pool', tiles[2], 'tile', 'Tiling', 'The same, for floor, walls, steps and coping'],
    ...building.groups.map((g) => [g.bar, groupCost(g), 'build', 'This document', g.what]),
    ['Air conditioning, drains and power', air, 'air', 'Air conditioning', 'Drains by the plumber. Breakers, roof switches and wall controllers by the electrician. The units and ducts are in the installer’s contract'],
    ['Solar hot water', water, 'water', 'Hot water', 'Tank, two collectors, pumps, fitted'],
    ['Pool plant room and robot', plant, 'plant', 'Pool plant', 'Pump, filter, salt unit, control panel, fans, robot, fitted'],
    ['Entrance driveway and rock', entrance, 'path', 'Entrance', 'Concrete driveway, render on the rock, planters, solar lamps'],
    ['Solar panels and battery', solar[0], 'sun', 'Solar and heating', '24 panels, inverter and 16 kWh battery, fitted'],
    ['Air conditioning control', solar[1], 'sun', 'Solar and heating', 'Relays that let the app run the units on spare sun'],
    ['Pool heating and cover', solar[2], 'sun', 'Solar and heating', 'Heat pump, bubble cover and roller, fitted'],
    ['Car charging point', solar[3], 'sun', 'Solar and heating', 'Charger, its cable, breaker and certificate'],
  ];
}
