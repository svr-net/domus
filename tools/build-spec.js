// Builds docs/lighting-spec.html and .pdf from config/house.json, so quantities always match the app.
import fs from 'node:fs';
import path from 'node:path';
import { circuitLabel, planSvg } from '../public/plan.js';
import { ASSUMED, illuminance, stripLumens } from './illuminance.js';
import { defaults } from '../server/store.js';
import { STYLE, euro, link, publish, table } from './page.js';

const root = path.join(import.meta.dirname, '..');
const house = JSON.parse(fs.readFileSync(path.join(root, 'config/house.json'), 'utf8'));
const outdoorIds = new Set(house.rooms.filter((r) => r.outdoor).map((r) => r.id));
const rooms = house.rooms.filter((r) => !r.outdoor);
const circuits = house.circuits.filter((c) => !outdoorIds.has(c.room));
const outside = house.circuits.filter((c) => outdoorIds.has(c.room));
const fans = circuits.filter((c) => c.kind === 'fan');
const outdoorDevices = house.devices.filter((d) => outside.some((c) => c.device === d.id));
const devices = house.devices.filter((d) => !outdoorDevices.includes(d));
const tiling = JSON.parse(fs.readFileSync(path.join(root, 'config/tiling.json'), 'utf8'));
const prices = JSON.parse(fs.readFileSync(path.join(root, 'config/prices.json'), 'utf8'));

const RATING = { 'Pro RGBWW PM': { ch: 6, total: 16 }, 'Plus RGBW PM': { ch: 4, total: 10 } };
const DRIVER_W = { 'XLG-75-24': 74.4, 'XLG-100-24': 96, 'XLG-150-24': 150, 'XLG-200-24': 199.2, 'HLG-480H-24': 480 };

const n = (v, d = 1) => v.toFixed(d);
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const room = (id) => rooms.find((r) => r.id === id);
const linear = circuits.filter((c) => c.kind === 'linear');
const added = linear.filter((c) => !c.existing);
const lampsIn = circuits.filter((c) => c.kind === 'lamp');
const watts = (c) => (c.kind === 'lamp' ? c.wattsEach * c.fixtures.length : c.length * c.wattsPerMetre);
const inRecess = (c) => c.recess || c.mount === 'cove';
const controllers = devices.filter((d) => d.driver);
const count = (model) => devices.filter((d) => d.model === model).length;
const drivers = (model) => controllers.filter((d) => d.driver === model).length;

const outlineArea = ({ outline: p }) =>
  (Math.abs(sum(p.map((a, i) => [a, p[(i + 1) % p.length]]), ([a, b]) => a[0] * b[1] - b[0] * a[1])) / 2) * house.plan.metresPerUnit ** 2;
// The drawing gives one area for living space and kitchen together, so those two are measured.
const measured = (r) => !r.area || r.id === 'living';
const areaOf = (r) => (measured(r) ? outlineArea(r) : r.area);
const plural = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
const lineLength = (f) => sum(f.slice(1), (p) => { const q = f[f.indexOf(p) - 1]; return Math.hypot(p[0] - q[0], p[1] - q[1]); }) * house.plan.metresPerUnit;
const light = illuminance(house);
const allLight = illuminance(house, () => true);
// Living space without the kitchen strips, which belong to another activity.
allLight.living = illuminance(house, (c) => c.general || c.room === 'living').living;
const round = (v, to) => Math.round(v / to) * to;

const suites = rooms.map((r) => {
  const list = added.filter((c) => c.room === r.id);
  const layout = list.map((c) => {
    const lengths = c.fixtures.map((f) => n(lineLength(f)));
    const same = new Set(lengths).size === 1;
    if (c.recess) return `${c.name}: ${n(c.length)} m around the edge`;
    if (c.fixtures[0].length > 2) return `${c.name}: ${n(c.length)} m`;
    return `${c.name}: ${same ? `${lengths.length > 1 ? `${lengths.length} × ` : ''}${lengths[0]} m` : `${lengths.join(' m + ')} m`}`;
  }).join('; ');
  const old = [sum(list, (c) => c.replacesSpots ?? 0) && plural(sum(list, (c) => c.replacesSpots ?? 0), 'spot'), sum(list, (c) => c.replacesCeiling ?? 0) && plural(sum(list, (c) => c.replacesCeiling ?? 0), 'ceiling light')].filter(Boolean).join(', ');
  return { r, layout, list, old, metres: sum(list, (c) => c.length), w: sum(list, watts), lumens: sum(list.filter((c) => c.general), (c) => (stripLumens(c) * c.length) / ASSUMED.maintenance), lux: light[r.id].lux };
});

const walls = circuits.filter((c) => c.kind === 'wall');
const outdoorPoint = house.switchPoints.find((p) => p.buttons.flat().some((id) => outside.some((c) => c.id === id)));
const points = house.switchPoints.filter((p) => p !== outdoorPoint);
const isWall = (b) => circuits.find((c) => c.id === b[0]).kind === 'wall';
const byDevice = (model) => points.filter((p) => p.by === model);
const i4 = byDevice('i4 Gen4');
const blu = byDevice('BLU Wall Switch 4');
const modules230 = sum(points.filter((p) => p.by !== 'BLU Wall Switch 4'), (p) => Math.ceil(p.buttons.length / 2));
const metresOf = (ip) => sum(linear.filter((c) => c.ip === ip), (c) => c.length);
const ringMetres = sum(linear.filter((c) => c.recess), (c) => c.length);
const order = (m) => Math.ceil(m * 1.1);
const totalSpots = sum(linear, (c) => c.replacesSpots ?? 0);
const totalCeiling = sum(linear, (c) => c.replacesCeiling ?? 0);
const capital = (s) => s[0].toUpperCase() + s.slice(1);
const buttonText = (p) => p.buttons.map((b) => b.join(' and ')).join(', ') + (p.hold ? `. Hold for fan ${p.hold.join(', ')}` : '');
const wifi = devices.length + i4.length;

const roomRows = rooms.map((r) => {
  const list = circuits.filter((c) => c.room === r.id);
  const suite = suites.find((s) => s.r.id === r.id);
  const wallCount = sum(list.filter((c) => c.kind === 'wall'), (c) => c.fixtures.length);
  const strips = sum(list.filter((c) => c.kind === 'linear' && !added.includes(c)), (c) => c.length);
  const before = [suite.old, wallCount && plural(wallCount, 'outdoor wall light'), strips && `${n(strips, 2)} m of LED strip`].filter(Boolean);
  const after = list.map((c) => {
    if (c.kind === 'lamp') return `<strong>new</strong> ${circuitLabel(c.id)} ${c.name.toLowerCase()}: ${c.fixtures.length > 1 ? `${c.fixtures.length} × ` : ''}${c.wattsEach} W (${c.device})`;
    if (c.kind === 'fan') return `<strong>new</strong> ${c.id} ${c.name.toLowerCase()} (${c.device})`;
    const what = c.kind === 'linear' ? `${added.includes(c) ? '<strong>new</strong> ' : ''}${n(c.length, 2)} m, ${n(watts(c), 0)} W` : `${c.fixtures.length} × 230 V, on/off`;
    return `A.${c.id} ${c.name.toLowerCase()}: ${what} (${c.device})`;
  });
  const places = points.filter((p) => p.room === r.id).map((p) => `${capital(p.place)}: ${buttonText(p)}${p.new ? ' (new)' : ''}`);
  return [`<strong>${r.name}</strong><br>${r.ref ? `${r.ref}, ` : ''}${n(areaOf(r), measured(r) ? 1 : 2)} m²${measured(r) ? '*' : ''}`, before.join('<br>'), after.join('<br>'), places.join('<br>'), `${round(suite.lux, 10)} lx`];
});

// Nudges for labels that would sit on top of something: [dx, dy, anchor].
const NUDGE = { '51.2': [0, 13, 'middle'], '53.8': [8, 38, 'start'], '55.3': [-18, 15, 'middle'], '55.7': [14, 15, 'middle'], '56.3': [-18, 15, 'middle'], '56.7': [16, 15, 'middle'], '51.3': [0, -6, 'middle'], E11: [0, 19, 'middle'], E12: [-6, 0, 'end'], 52.9: [0, 14, 'middle'], 51.1: [0, 88, 'middle'], 51.4: [34, 19, 'middle'], 51.5: [-7, 0, 'end'], 52.2: [0, -8, 'middle'], 52.3: [0, -8, 'middle'], 52.6: [-7, 60, 'end'], 52.7: [-8, 4, 'end'], 52.8: [8, 24, 'start'], L1: [12, 5, 'start'], E9: [12, -14, 'middle'], E1: [0, 18, 'middle'], E2: [0, 18, 'middle'], E3: [0, -8, 'middle'], E7: [0, -8, 'middle'], E6: [-8, 4, 'end'], E8: [0, -10, 'middle'], E4: [-34, 4, 'end'], E5: [-36, 24, 'end'] };
const idLabels = (list) => list
  .map((c) => {
    const f = c.kind === 'linear' ? c.fixtures[0] : c.fixtures;
    const k = c.id === '52.3' ? 1 : 0;
    const [x, y] = c.kind === 'linear' ? [(f[k][0] + f[k + 1][0]) / 2, (f[k][1] + f[k + 1][1]) / 2] : f[0];
    const vertical = c.kind === 'linear' && f[0][0] === f[1][0];
    const [dx, dy, anchor] = NUDGE[c.id] ?? (c.kind === 'fan' ? [9, 5, 'start'] : vertical ? [8, 4, 'start'] : c.kind === 'wall' ? [0, -13, 'middle'] : [0, 15, 'middle']);
    return `<text class="cid${added.includes(c) || c.kind === 'fan' || c.kind === 'lamp' || outside.includes(c) ? ' cnew' : ''}" x="${x + dx}" y="${y + dy}" style="text-anchor:${anchor}">${c.id}</text>`;
  })
  .join('');
const feeds = linear.filter((c) => c.feed).map((c) => `<circle class="feed" cx="${c.feed[0]}" cy="${c.feed[1]}" r="5"/>`).join('');
const drawing = planSvg({ ...house, rooms, circuits }, { extra: idLabels(circuits) + feeds, view: house.plan.indoor });
const outdoorDrawing = planSvg({ ...house, circuits: outside }, { extra: idLabels(outside), view: house.plan.outdoor }).replace('class="plan"', 'class="plan large"');
const unitEuro = (v) => `€${v.toFixed(2)}`;

const wiredCount = points.filter((p) => p.by !== 'BLU Wall Switch 4').length;
// Bill of materials: [item, quantity, unit, price key, note].
const boxes = (pattern) => controllers.filter((d) => pattern.test(d.location)).length;
const existing = linear.filter((c) => c.existing);
const hidden = added.filter((c) => ['cove', 'wash', 'low'].includes(c.mount));
const recessUnits = controllers.filter((d) => linear.some((c) => c.device === d.id && c.recess)).length;
const plainUnits = boxes(/^Ceiling box/) - recessUnits;
const surface = added.filter((c) => !c.recess && !hidden.includes(c));
const priced = (list) => list.map(([item, quantity, unit, key, note]) => {
  const listed = key in prices.listed;
  const price = listed ? prices.listed[key] : prices.estimated[key];
  if (price === undefined) throw new Error(`No price for ${key}`);
  return { item, quantity, unit, note, listed, price, total: quantity * price };
});
const lightItems = priced([
  ['Shelly Plus RGBW PM', count('Plus RGBW PM'), '', 'Plus RGBW PM', 'One per light unit'],
  ['Shelly Pro RGBWW PM', count('Pro RGBWW PM'), '', 'Pro RGBWW PM', 'Island'],
  ['Shelly Dimmer Gen3', count('Dimmer Gen3'), '', 'Dimmer Gen3', 'Island pendants'],
  ['Shelly Plug S Gen3', count('Plug S Gen3'), '', 'Plug S Gen3', 'Arc lamp'],
  ['Shelly 1L Gen4', count('1L Gen4'), '', '1L Gen4', 'Outdoor wall lights. Shelly Bypass included'],
  ['Shelly i4 Gen4', i4.length, '', 'i4 Gen4', 'Behind the button plates'],
  ['Shelly BLU Wall Switch 4', blu.length, '', 'BLU Wall Switch 4', `${blu.filter((p) => p.new).length} of them at new positions`],
  ...['XLG-75-24', 'XLG-150-24', 'XLG-200-24'].map((d) => [`MEAN WELL ${d}`, drivers(d), '', d, '24 V driver']),
  ...[['IP20', 'Recesses and dry rooms'], ['IP44', 'Laundry, worktop and island'], ['IP65', 'Mirrors, bathroom lines and toilets'], ['IP67', 'Showers, bathroom 3 and front porch']].map(([ip, where]) => [`COB strip, ${ip}`, order(metresOf(ip)), 'm', `strip ${ip}`, `${where}, ${n(metresOf(ip))} m net`]),
  ['45° corner profile, opal cover', order(ringMetres), 'm', 'profile corner', `Four ceiling recesses, ${n(ringMetres)} m net`],
  ['Surface profile, opal cover', order(sum(surface, (c) => c.length)), 'm', 'profile', `Other new lines, ${n(sum(surface, (c) => c.length))} m net`],
  ['Flat aluminium strip, no cover', order(sum(hidden, (c) => c.length)), 'm', 'profile small', `Hidden light in the living space, ${n(sum(hidden, (c) => c.length))} m net`],
  ['Profile for mirrors, worktop, island', order(sum(existing, (c) => c.length)), 'm', 'profile small', 'Reuse what is installed where possible'],
  ['Ceiling boxes for recesses', recessUnits, '', 'box recess', 'With flat trunking'],
  ['Ceiling boxes, dry rooms', plainUnits, '', 'box', ''],
  ['Ceiling boxes, IP65', boxes(/^Sealed/), '', 'box IP65', 'Bathrooms and toilets'],
  ['Double push buttons, 250 V', modules230, '', 'button module', 'Insert and rocker, two buttons each'],
  ['Frames', wiredCount, '', 'frame', ''],
  ['Wi-Fi access points', 3, '', 'access point', 'Two may be enough'],
  ['Small UPS for the network', 1, '', 'ups', ''],
  ['Raspberry Pi or similar', 1, '', 'app computer', 'Runs the Domus app'],
  ['Wire, connectors, blank plates', 1, 'set', 'sundries', ''],
]);
const fanItems = priced([
  ['Ceiling fan, 132 cm, DC motor', fans.length, '', 'ceiling fan', 'Example: Lineme Alessa'],
  ['Shelly 1 Mini Gen4', fans.length, '', '1 Mini Gen4', 'One per fan'],
  ['Trunking, fixings', fans.length, 'set', 'fan sundries', ''],
]);
const { hours } = prices.work;
const work = (list) => list.map(([task, quantity, each]) => ({ task, quantity, each, hours: quantity * each, total: quantity * each * prices.work['hourly rate'] }));
// Pendants, lamp and building work for the living space and kitchen.
const coveMetres = sum(linear.filter((c) => c.mount === 'cove'), (c) => c.length);
const tvWall = circuits.find((c) => c.id === '52.6').length;
const pendants = circuits.find((c) => c.id === '51.4');
const styleItems = priced([
  ['Pendants, slim white, about 20 cm wide', pendants.fixtures.length, '', 'pendant', 'With 8 W dimmable bulbs, 2700 K'],
  ['Arc lamp with a white shade', 1, '', 'arc lamp', 'With a 12 W bulb, 2700 K'],
  ['Plaster lip for the hidden light, fitted', Math.ceil(coveMetres), 'm', 'plaster lip', 'By a plasterer, painted'],
  ['Plaster pelmet above the television wall, fitted', Math.ceil(tvWall), 'm', 'pelmet', '9 cm high, painted'],
]);
const styleTasks = work([['Fit the pendants and arc lamp', 1, prices.work.hours.pendants]]);
const strips5 = outside.filter((c) => c.wattsPerMetre === 5);
const strips12 = outside.filter((c) => c.wattsPerMetre === 12);
const pool = outside.find((c) => c.id === 'E8');
const outMetres = sum([...strips5, ...strips12], (c) => c.length);
const trees = outside.find((c) => c.id === 'E9');
const verandaMetres = sum(outside.filter((c) => c.room === 'veranda'), (c) => c.length);
const poolLip = 10.7; // the two wall parts; over the bench the strip sits under the bench edge
const outdoorItems = priced([
  ['Shelly Pro RGBWW PM', outdoorDevices.length, '', 'Pro RGBWW PM', 'One per cabinet'],
  ['Shelly BLU Wall Switch 4', 1, '', 'BLU Wall Switch 4', ''],
  ['MEAN WELL HLG-480H-24', 2, '', 'HLG-480H-24', 'Veranda and pool cabinets'],
  ['MEAN WELL XLG-150-24', 2, '', 'XLG-150-24', 'BBQ and west terrace cabinets'],
  ['COB strip 12 W/m, IP67', order(sum(strips12, (c) => c.length)), 'm', 'strip IP67', 'Veranda and BBQ'],
  ['COB strip 5 W/m, IP67', order(sum(strips5, (c) => c.length)), 'm', 'strip steps', 'Steps, garden stairs, terrace edges and shower'],
  ['Ledge for the veranda strips, fitted', Math.ceil(verandaMetres), 'm', 'veranda ledge', 'Painted metal angle under the front beam'],
  ['Garden spotlights, 24 V, 6 W, IP67', trees.fixtures.length, '', 'garden spot', 'Two at each of two olive trees'],
  ['Rechargeable lanterns', 4, '', 'lantern', 'Portable, not controlled by the app'],
  ['Outdoor profile, opal cover', order(outMetres), 'm', 'profile outdoor', ''],
  ['Outdoor cabinets, IP65', outdoorDevices.length, '', 'outdoor cabinet', ''],
  ['Cable and duct', 125, 'm', 'outdoor cable', 'Length assumed'],
  ['Breakers, 30 mA RCD, surge protection', 1, 'set', 'outdoor breakers', ''],
  ['Pool strip 15 W/m, IP68, warm white', Math.ceil(pool.length), 'm', 'pool strip', 'XPRO POOL L Series, price taken as per metre'],
  ['Stone lip in the pool, fitted', Math.ceil(poolLip), 'm', 'pool lip', 'By the pool contractor, before tiling'],
  ['Aluminium mounting profile for the pool strip', Math.ceil(pool.length), 'm', 'pool profile', ''],
  ['Underwater connectors, wall seals, 4 mm² cable', 1, 'set', 'pool sundries', ''],
]);

const ceilingUnits = boxes(/^Ceiling box|^Sealed/);
const lightTasks = work([
  ['Site survey and checks', 1, hours.survey],
  ['Recess lights: remove old light, fit strip, driver and controller', recessUnits + 1, hours['recess unit']],
  ['Other ceiling lines: the same', ceilingUnits - recessUnits, hours['ceiling unit']],
  ['Drivers and controllers at mirrors, worktop, island, sideboard and hall shelving', controllers.length - ceilingUnits - 1, hours['other unit']],
  ['Convert wired switch positions', wiredCount, hours['wired switch position']],
  ['Fit battery switches and blank plates', blu.length, hours['battery switch position']],
  ['Set up and test the Wi-Fi devices', wifi - fans.length, hours['set-up per Wi-Fi device']],
]);
const fanTasks = work([['Fix, wire and set up the fans', fans.length, hours.fan]]);
const outdoorTasks = work([
  ['New supply, ducts and cables', 1, hours['outdoor supply']],
  ['Fit and wire the cabinets', outdoorDevices.length, hours['outdoor cabinet']],
  ['Fit strip and profile, per metre', round(outMetres, 1), hours['outdoor strip metre']],
  ['Fit the garden spotlights', trees.fixtures.length, hours['garden spot']],
  ['Fit the pool line, with the pool empty', 1, hours['pool line']],
]);
const budget = (items, tasks, extras) => {
  const b = { materials: sum(items, (x) => x.total), listed: sum(items.filter((x) => x.listed), (x) => x.total), labour: sum(tasks, (x) => x.total), extras };
  b.contingency = (b.materials + b.labour + b.extras) * prices.contingency;
  b.total = b.materials + b.labour + b.extras + b.contingency;
  b.margin = (b.total - b.listed) * prices.estimateMargin;
  return b;
};
const repairs = totalSpots * prices.work['spot hole repair'];
const certificate = prices.work['electrical certificate'];
const cost = { light: budget(lightItems, lightTasks, repairs + certificate), style: budget(styleItems, styleTasks, 0), fan: budget(fanItems, fanTasks, 0), outdoor: budget(outdoorItems, outdoorTasks, certificate) };
// Tiling: tiles with waste, then laying, adhesive and waterproofing per square metre.
const TILE_GROUPS = [['indoor', 'Indoor tiles'], ['terraces', 'Terrace tiles'], ['pool', 'Pool tiles']];
const tileCost = Object.fromEntries(TILE_GROUPS.map(([group]) => {
  const rows = tiling.areas.filter((a) => a.group === group);
  const items = [...new Set(rows.map((a) => a.tile))].map((name) => {
    const tile = tiling.tiles[name];
    if (!tile) throw new Error(`No tile ${name}`);
    const net = sum(rows.filter((a) => a.tile === name), (a) => a.area);
    const quantity = Math.ceil(net * (1 + tiling.waste));
    return { item: name, quantity, unit: 'm²', price: tile.price, listed: tile.listed, total: quantity * tile.price, note: `${n(net)} m² net${tile.note ? `. ${tile.note}` : ''}` };
  });
  const area = sum(rows, (a) => a.area);
  const tasks = [...new Set(rows.map((a) => a.laying))].map((key) => {
    const { name, price } = tiling.laying[key];
    const metres2 = sum(rows.filter((a) => a.laying === key), (a) => a.area);
    return { task: name, quantity: metres2, each: price, total: metres2 * price };
  });
  const glue = tiling[group === 'pool' ? 'pool adhesive' : 'adhesive'];
  tasks.push({ task: 'Adhesive and grout', quantity: area, each: glue, total: area * glue });
  if (group === 'indoor') tasks.push({ task: 'Waterproofing of bathroom floors and showers', quantity: tiling.waterproofing.area, each: tiling.waterproofing.price, total: tiling.waterproofing.area * tiling.waterproofing.price });
  return [group, { area, items, tasks, ...budget(items, tasks, 0) }];
}));
const tileTotal = sum(Object.values(tileCost), (b) => b.total);
const tileMargin = sum(Object.values(tileCost), (b) => b.margin);
const hundred = (v) => euro(round(v, 100));
const rangeOf = (b) => `${hundred(b.total - b.margin)} to ${hundred(b.total + b.margin)}`;
const indoorTotal = cost.light.total + cost.style.total + cost.fan.total;
const indoorMargin = cost.light.margin + cost.style.margin + cost.fan.margin;
const existingSaving = sum(existing, (c) => c.length * 1.1 * (prices.estimated[`strip ${c.ip}`] + prices.estimated['profile small']));

// Light level per room: lumens needed scale with the target, because the room and fittings stay the same.
const lightRows = suites.map((s) => {
  const installed = s.lumens;
  const { lux, lowest } = light[s.r.id];
  const full = allLight[s.r.id].lux;
  const { target } = s.r;
  const need = (installed * target) / lux;
  const extra = existing.some((c) => c.room === s.r.id) || s.r.id === 'living';
  const ok = lux >= target ? target / lux > 0.97 ? 'Yes' : `Yes. Dim to about ${round((target / lux) * 100, 5)}%` : extra && full >= target ? s.r.id === 'living' ? 'Yes, with the wall light and lamp on' : 'Yes, with the mirror strips on' : lux >= target * 0.9 ? 'Close enough' : 'No';
  if (ok === 'No') throw new Error(`${s.r.name} is too dark`);
  return [s.r.name, `${n(areaOf(s.r))} m²`, `${target} lx`, `${round(need, 50)} lm`, `${round(installed, 50)} lm`, `${round(lux, 5)} lx`, `${round(lowest, 5)} lx`, extra ? `${round(full, 5)} lx` : '', ok];
});

// Photos, renders (tools/render-rooms.py) and the numbered parts of the ceiling box.
const PRODUCTS = [
  ['cob-strip', 'COB LED strip, 24 V', `${n(sum(linear, (c) => c.length))} m in the house. Example: Ledtek, 12 W/m, CRI 90, 1248 lm/m. The photo is the 3000 K version`],
  ['corner-profile', '45° corner profile', `${n(ringMetres)} m, for the recesses in the bedrooms, learning space and kitchen. Example of the type`],
  ['profile-example', 'Surface profile, opal cover', `${n(sum(surface, (c) => c.length))} m, for the other rooms. Example of the type`],
  ['plus-rgbw-pm', 'Shelly Plus RGBW PM', `Dims the strips. ${count('Plus RGBW PM')} pieces, 42 × 37 × 12 mm`],
  ['pro-rgbww-pm', 'Shelly Pro RGBWW PM', `Dims the island strip. ${count('Pro RGBWW PM')} piece, and ${outdoorDevices.length} more outdoors`],
  ['xlg-75-24', 'MEAN WELL XLG driver, 24 V', `${drivers('XLG-75-24')} × XLG-75 (photo, 140 mm long), ${drivers('XLG-150-24')} × XLG-150 (180 mm) and ${drivers('XLG-200-24')} × XLG-200 (199 mm)`],
  ['1l-gen4', 'Shelly 1L Gen4', `Switches the terrace wall lights. ${count('1L Gen4')} pieces`],
  ['1-mini-gen4', 'Shelly 1 Mini Gen4', `Switches a ceiling fan. ${count('1 Mini Gen4')} pieces`],
];
const SWITCHES = [
  ['push-button', 'Push button, 250 V', `Recommended for the wired positions. ${modules230} double buttons. Example: Gira 315500 insert with 329503 rocker, frame not shown`],
  ['i4-gen4', 'Shelly i4 Gen4', `Sits in the wall box behind the push buttons. ${i4.length} pieces`],
  ['blu-wall-switch-4', 'Shelly BLU Wall Switch 4', `Battery switch with four buttons, for positions without a socket. ${blu.length} pieces`],
  ['blu-in-use', 'BLU Wall Switch 4, for size', 'It sticks or screws to the wall and needs no cable'],
  ['shelly-wall-switch', 'Shelly Wall Switch 4', '<strong style="color:#a8280a">Not for this job as rated.</strong> See the note'],
];
const gallery = (list) => `<div class="products">${list.map(([file, name, text]) => `<figure><img src="images/product-${file}.jpg" alt="${name}"><figcaption><strong>${name}</strong>${text}</figcaption></figure>`).join('')}</div>`;
const RENDERS = [
  ['living', 'Living and dining in the evening', 'The ceiling light (A.52.2 and A.52.3) is hidden behind a lip on two sides of the recess. The green television wall is lit from above (A.52.6), with a glow under the sideboard (A.52.7). The arc lamp (L1) hangs over the dining table, and the fan (F4) is over the sofa.'],
  ['dining', 'Dining table and hall', 'The hidden light (A.52.3) runs above the dining table. The walnut hall shelving has its own light under the top shelf (A.52.8), and the corridor line (A.53.1) is dimmed.'],
  ['kitchen', 'Kitchen', 'Three pendants (A.51.4) hang over the island inside the lit recess (A.51.1). The worktop is lit from under the window sill (A.51.2) and under the wall cabinets (A.51.5). The island strip (A.51.3) is under the top.'],
  ['bedroom', 'Bedroom 2', 'The recess light (A.56.1) runs around the fan (F2). Bedroom 1 mirrors this room.'],
  ['bathroom', 'Bathroom 2', 'A ceiling line (A.56.4) on each side replaces the spots, and each round mirror has a strip above it (A.56.3 and A.56.7). The shower line (A.56.5) is behind the half-height wall. Bathroom 1 mirrors this room.'],
  ['learning', 'Learning space', 'The recess light (A.54.1) runs around the fan (F3) and lights the wall picture evenly.'],
  ['bathroom3', 'Bathroom 3', 'Two ceiling lines (A.53.4) cross above the shower screen, and the round mirror has a strip above it (A.53.8).'],
];
const OUTDOOR_RENDERS = [
  ['terrace', 'Living veranda and main steps', 'The veranda strip (E1) is hidden on a ledge under the front beam and lights the ceiling. Strips under every second step edge (E3) are dimmed to a trace.'],
  ['pool', 'House from the pool', 'The pool line (E8) leads, and the olive tree in the planter is lit from the ground (E9). Steps (E3 and E4) and terrace wall (E7) stay faint. The lanterns are portable.'],
  ['deck', 'Pool deck from the side terrace', 'From the house the pool reads as a sheet of lit water, because the strip is hidden under the stone lip. The terrace wall line (E7) is at the right.'],
  ['west', 'West terrace and garden stairs', 'A faint line at the foot of the glass railing (E10) marks the edge of the terrace. Every second step of the garden stairs is lit (E11), so that they are safe to use at night.'],
];
const figures = (list, first, note) => list.map(([file, name, text], i) => `<h2 class="page">${i ? '' : first}${i ? name : name.toLowerCase()}</h2>
<figure class="render"><img src="images/render-${file}.jpg" alt="Computer render in the evening: ${name.toLowerCase()}"><figcaption>${text}${i ? '' : ` <span class="meta">${note}</span>`}</figcaption></figure>`).join('\n');
const BOX_PARTS = [
  ['Existing light point', 'The 230 V cable comes out of the ceiling here'],
  ['Driver', 'MEAN WELL XLG, 230 V to 24 V'],
  ['Controller', 'Shelly Plus RGBW PM'],
  ['LED line', 'Fed with 24 V from the controller, through the side of the box'],
];
const BOX_POINTS = [[0.748, 0.24], [0.52, 0.455], [0.245, 0.482], [0.812, 0.69]];
const boxPicture = `<svg class="box" viewBox="0 0 144 90" role="img" aria-label="Open ceiling box seen from below, with numbered parts"><image href="images/render-box.jpg" width="144" height="90"/>${BOX_POINTS.map(([x, y], i) => `<circle cx="${x * 144}" cy="${y * 90}" r="4.2"/><text x="${x * 144}" y="${y * 90 + 1.7}">${i + 1}</text>`).join('')}</svg>`;

const priceTable = (items, b) => table(['Item', 'Quantity', 'Unit price', 'Total', 'Price basis', 'Note'], [
  ...items.map((x) => [x.item, `${x.quantity}${x.unit ? ` ${x.unit}` : ''}`, unitEuro(x.price), euro(x.total), x.listed ? 'Shop price' : 'Estimate', x.note]),
  { total: ['Materials', '', '', euro(b.materials), '', `${euro(b.listed)} at shop prices, ${euro(b.materials - b.listed)} estimated`] },
], 'tight dense');
const driverTable = (units, lights) => table(['Unit', 'Location', 'Shelly', 'Driver', 'Outputs', 'Load', 'Driver used', 'Current per output', 'Limit per output'], units.map((d) => {
  const list = lights.filter((c) => c.device === d.id).sort((a, b) => a.channels[0] - b.channels[0]);
  const w = sum(list, watts);
  return [`<strong>${d.id}</strong>`, d.location, d.model, d.driver, list.map((c) => `O${c.channels.map((x) => x + 1).join('+')}: ${circuitLabel(c.id)}`).join(', '), `${n(w)} W`, `${Math.round((w / DRIVER_W[d.driver]) * 100)}%`, list.map((c) => `${n(watts(c) / 24 / c.channels.length)} A`).join(', '), `${RATING[d.model].ch} A`];
}), 'tight dense');
const metres = (v) => n(v * house.plan.metresPerUnit, 1);
const RECESSES = rooms.filter((r) => r.recess).map((r) => {
  const list = circuits.filter((c) => c.room === r.id && inRecess(c));
  const [[x0, y0], , [x1, y1]] = r.recess;
  return [r.name, `${metres(x1 - x0)} × ${metres(y1 - y0)} m`, `${n(sum(list, (c) => c.length))} m`, `${n(sum(list, watts), 0)} W`, sum(list, (c) => c.replacesCeiling), r.id === 'kitchen' ? 'Pendants A.51.4' : `Fan ${fans.find((f) => f.room === r.id).id}`];
});
const OUTDOOR_TEXT = {
  E1: 'Hidden on a small ledge under the front beam, lighting the ceiling of the living veranda',
  E2: 'The same for the learning space veranda',
  E3: 'Under the edge of alternate steps, from the living veranda to the pool deck',
  E4: 'Under the edge of alternate steps, from the side terrace to the pool deck',
  E5: 'Under the edge of alternate steps at the BBQ end',
  E6: 'Under the shelf above the BBQ worktop',
  E7: 'Under the cap of the terrace wall, as a faint line',
  E8: 'Under water, in one straight line along the house side of the pool and under the bench edge',
  E9: 'Four spotlights in the ground, two at each of two olive trees in the planter',
  E10: 'At the foot of the glass railing, along two sides of the west terrace',
  E11: 'Under the edge of alternate steps, from the west side of the house down to the garden',
  E12: 'Under the cap of the outdoor shower wall',
};
// Largest differences from the independent ray-tracing check, in percent.
const CHECK = [1, 15];
// Cross-section of a recess, in centimetres: 1 unit = 1 cm.
const recessSection = `<svg class="section" viewBox="0 -28 300 150" role="img" aria-label="Section through a ceiling recess with corner profile, driver box and fan">
<path class="slab" d="M0,-14 H300 V0 H0 z"/><path class="board" d="M0,0 H60 V13 H0 z M240,0 H300 V13 H240 z"/><path class="lamp" d="M60,0 h7 l-7,7 z M240,0 h-7 l7,7 z"/><path class="glow" d="M66,6 L150,70 L100,110 z M234,6 L150,70 L200,110 z"/>
<rect class="boxy" x="74" y="0" width="30" height="6"/><path class="wire" d="M104,4 H150"/>
<path class="rod" d="M150,3 V32"/><rect class="hub" x="143" y="28" width="14" height="10" rx="2"/><path class="blade" d="M84,37 L143,34 L143,37 z M216,37 L157,34 L157,37 z"/>
<g class="lab"><path d="M65,8 L52,40"/><text x="50" y="47" text-anchor="middle">COB strip in</text><text x="50" y="54" text-anchor="middle">45° profile</text><path d="M89,8 L92,58"/><text x="92" y="65" text-anchor="middle">Driver box</text><text x="150" y="50" text-anchor="middle">Fan</text><path d="M232,0 V13 M229,0 H235 M229,13 H235 M234,7 L250,24"/><text x="298" y="32" text-anchor="end">Recess about 10 cm</text><path d="M0,86 H60 M0,83 V89 M60,83 V89"/><text x="30" y="95" text-anchor="middle">0.60 m</text><text x="150" y="-18" text-anchor="middle">Existing ceiling and slab. Not to scale.</text></g></svg>`;

// Cross-section of the hidden light in the living space: 1 unit = 1 mm.
const coveSection = `<svg class="section" viewBox="-70 -40 470 260" role="img" aria-label="Section through the hidden light in the living space">
<path class="slab" d="M-70,-40 H400 V0 H-70 z"/><path class="board" d="M-70,0 H0 V100 H-70 z"/><path class="plaster" d="M0,90 H150 V35 H140 V80 H0 z"/><path class="glow" style="opacity:.35" d="M50,78 L-0,0 H330 L145,36 z"/><rect class="lamp" x="45" y="76" width="12" height="4"/>
<g class="lab big"><text x="170" y="60">Lip, 55 mm high</text><text x="66" y="112">Shelf, 150 mm deep, level with the ceiling</text><path d="M51,80 L30,150"/><text x="-60" y="166">COB strip on flat aluminium</text><text x="250" y="22" text-anchor="middle">Light on the recess ceiling</text><text x="-60" y="-14">Recess ceiling</text><path d="M360,0 V100 M350,0 H370 M350,100 H370"/><text x="352" y="118" text-anchor="end">Recess 100 mm</text><text x="-60" y="196">Not to scale for the finishes. Measure the recess first.</text></g></svg>`;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Lighting and tiling specification</title>
<style>${STYLE}</style></head><body>
<h1>Lighting and tiling specification</h1>
<p class="meta">Ground floor, veranda and pool area. Based on electrical drawing ΗΛ02 (2022), the architect’s drawings (January 2026) and your SketchUp model (December 2026), which decides where they differ. For pricing and for the electrical engineer’s review.</p>

<h2>What changes</h2>
<ul style="margin-bottom:4pt">
<li>All ${totalSpots} spots and ${totalCeiling} ceiling lights on the electrical drawing are replaced by COB linear LED, ${n(sum(suites, (s) => s.metres))} m in total, in all ${rooms.length} indoor spaces, and by three pendants over the kitchen island.</li>
<li><strong>Recessed ceilings.</strong> In the bedrooms, learning space and kitchen, the strip runs around the inside edge of the ceiling recess. A fan hangs in the middle, except in the kitchen, where the pendants take its place. There are ${fans.length} fans.</li>
<li><strong>Living and dining room.</strong> The strip is hidden on two sides of the recess. Softer lights follow your interior design.</li>
<li><strong>No new cables inside the ceilings or walls.</strong> Lights and fans use the existing light points. The sideboard, television wall and hall shelving lights need a socket near by.</li>
<li>All lights and fans work from the wall buttons and from the Domus web app, without a cloud account.</li>
<li><strong>Outdoor lighting is a separate proposal</strong> for the terraces, stairs, BBQ, shower and pool. It needs a new supply, because the electrical drawing shows none there.</li>
</ul>
${table(['Function', 'Recommended product', 'Quantity'], [
  ['Light source', 'COB LED strip, 24 V, mostly 12 W/m, CRI 90. 2700 K in the living and dining room, 3000 K elsewhere', `${n(sum(linear, (c) => c.length))} m`],
  ['Dimming', 'Shelly Plus RGBW PM (4 A per channel). Shelly Pro RGBWW PM for the island, which takes 4.1 A', `${count('Plus RGBW PM')} + ${count('Pro RGBWW PM')}`],
  ['24 V drivers', 'MEAN WELL XLG-75-24, XLG-150-24 and XLG-200-24', `${drivers('XLG-75-24')} + ${drivers('XLG-150-24')} + ${drivers('XLG-200-24')}`],
  ['Pendants and lamp', '3 pendants on a Shelly Dimmer Gen3 and an arc lamp on a Shelly Plug S Gen3', sum(lampsIn, (c) => c.fixtures.length)],
  ['Ceiling fans', '132 cm DC fan without a light, switched by a Shelly 1 Mini Gen4', fans.length],
  ['Terrace wall lights', 'Existing fittings, switched by a Shelly 1L Gen4, which needs no neutral wire', count('1L Gen4')],
  ['Wall buttons', '250 V push buttons with a Shelly i4 Gen4 next to a socket. Battery-powered Shelly BLU Wall Switch 4 elsewhere', `${i4.length} + ${blu.length}`],
], 'tight')}
<p class="note"><strong>Indoor budget: about ${hundred(indoorTotal)} including VAT and installation</strong>, of which ${hundred(cost.fan.total)} is for the fans and ${hundred(cost.style.total)} for the pendants, arc lamp and plasterwork. Likely range ${hundred(indoorTotal - indoorMargin)} to ${hundred(indoorTotal + indoorMargin)}. The outdoor proposal adds about ${hundred(cost.outdoor.total)}. <strong>Tiling is a separate budget of about ${hundred(tileTotal)}</strong>: ${hundred(tileCost.indoor.total)} indoors, ${hundred(tileCost.terraces.total)} for the terraces and ${hundred(tileCost.pool.total)} for the pool.</p>

<h2 class="page">Indoor layout</h2>
${drawing}
<p class="key"><b style="background:#d9480f"></b>New linear LED<b style="background:#3d7fb8"></b>LED strip already drawn<b class="dot" style="background:#1d2630"></b>Existing light point<b style="background:#7a3e9d"></b>Ceiling fan<b style="background:#5b6b7c"></b>Terrace wall light<b class="dot" style="background:#d9480f"></b>Pendant or lamp</p>
<p class="meta">Schematic, not for setting out. Numbers are circuit numbers without the “A.” prefix. 51.4, 51.5, 52.6 to 52.9, 53.8, 53.9, 55.5, 55.6, 55.7, 56.5, 56.6 and 56.7 are new names, for new lights or for parts of the original circuits. F1 to F4 are the fans. L1 is the plug-in arc lamp.</p>

${figures(RENDERS, 'How it could look: ', 'These are computer renders, not photos. Rooms and windows follow the plan, and furniture and finishes follow your interior design images. Tiles, sizes and laying patterns follow your SketchUp model. Wallpaper patterns are stand-ins. The size of the ceiling recesses is assumed, and brightness is approximate. The living and dining views show evening dimming, so they look darker than full light.')}

<h2 class="page">Light needed in each room</h2>
${table(['Room', 'Area', 'Target', 'Light needed', 'Light installed', 'Average level', 'Lowest point', 'With all lights in the room', 'Target met?'], lightRows, 'tight')}
<div class="cols"><div><h3>Targets</h3>
<p>These are design choices for general light, in line with common guidance for homes. No legal minimum for homes was found. Reading, cooking and desk work need more light on the task itself:</p>
<ul>
<li><strong>Kitchen worktop:</strong> 300 to 500 lx is advised. The strip under the wall cabinets, 0.55 m above the worktop, gives about ${round((12 * ASSUMED.lumensPerWatt * ASSUMED.cover * ASSUMED.maintenance) / (2 * 0.55), 50)} lx directly below. The strip under the window sill lights the back half of its worktop, and the recess light adds to it.</li>
<li><strong>Desks in the bedrooms and learning space:</strong> add a desk lamp to reach 500 lx.</li>
</ul></div>
<div><h3>Method</h3>
<p>Direct light is added up from every 10 cm of strip at points 15 cm apart, at table height (floor level in the corridor and hall). Light reflected from the surfaces is added as an even amount. Assumed: ${ASSUMED.lumensPerWatt} lm/W, ${ASSUMED.cover * 100}% through the cover, ${ASSUMED.maintenance * 100}% left after ageing and dust, reflectance ${ASSUMED.reflect.ceiling * 100}% ceiling, ${ASSUMED.reflect.wall * 100}% walls and ${ASSUMED.reflect.floor * 100}% floor, no furniture. Of the light from a hidden strip, ${ASSUMED.cove * 100}% is taken to reach the room, from the lit television wall ${ASSUMED.wash * 100}%, from a pendant ${ASSUMED.dome * 100}% and from a lampshade ${ASSUMED.shade * 100}%. Light near the floor is not counted.</p>
<p>A separate ray-tracing check of the lines in six rooms gave results between ${CHECK[0]}% lower and ${CHECK[1]}% higher than this method. The hidden light was not checked this way, so test it on site. The lumens are at the cover, when new.</p></div></div>

<h2 class="page">Recessed ceilings</h2>
<div class="boxed">${recessSection}<div>
<h3>Bedrooms, learning space and kitchen: light around the edge, fan or pendants in the middle</h3>
<ul>
<li>The strip sits in a 45° profile in the top inner corner of the recess. It lights the recess and the room, and the edge of the recess hides it from most seats.</li>
<li>With light coming from all sides, each fan blade blocks only a small part of it, so the moving shadows should be faint. A lamp above the blades would flicker much more. Check this in the first bedroom.</li>
<li>The controller drives each ring as two halves on separate outputs, which always dim together. Cut each half in the middle and feed it there, so that no piece is longer than 5 m.</li>
<li>The driver box sits at the edge of the recess next to the light point. Flat trunking on the recess ceiling takes power to the fan, or a cable is pulled through the void above.</li>
</ul></div></div>
${table(['Recess', 'Assumed size', 'Strip', 'Load', 'Existing light points', 'In the middle'], RECESSES, 'tight')}
<p>The living space has hidden light on two sides only. See the next page.</p>
<p class="note"><strong>Measure each recess before ordering.</strong> You confirmed that the ceilings are recessed in the middle. This document assumes a recess 0.60 m from the walls and wardrobes and 10 cm deep. The strip lengths, light levels and driver sizes follow from its size. Show this page to the builder too, because section A2.4 has no recess in the middle: it gives a flat ceiling at 3.00 m, with a channel about 15 cm wide along the bedroom side walls. The SketchUp model has no ceilings yet.</p>

<h2 class="page">Living and dining room</h2>
<div class="boxed">${coveSection}<div>
<h3>Light the surfaces, hide the source</h3>
<ul>
<li>The strip lies on a plaster shelf along two sides of the recess, the corridor side and the kitchen side, behind a lip. It lights the ceiling, and nobody sits where they can see it.</li>
<li>One driver and one controller (CU523) serve both parts. They sit on the shelf behind the lip, out of sight. If the shelf is too tight for them, use a cabinet near by.</li>
<li>The two light points on the television side feed the fan, over the sofa. The third light point feeds CU523. Nothing hangs from the ceiling over the dining table, because the arc lamp reaches over it.</li>
<li>The pelmet hides the strip above the television wall. The light falls down the wall behind the screen, so it does not shine on the picture.</li>
<li>Use 2700 K for every light in this room. The kitchen recess and island are part of the same view, so consider 2700 K there too.</li>
</ul></div></div>
${table(['Light', 'What it does', 'Size', 'Load', 'Evening scene'], [
  ['A.52.3', 'Over the dining table, and half of the kitchen side'], ['A.52.2', 'The other half of the kitchen side'],
  ['A.52.6', 'Strip behind a 9 cm pelmet at the top of the television wall'], ['A.52.7', 'Under the sideboard, facing the floor'], ['A.52.8', 'Under the top shelf of the walnut hall shelving'], ['L1', 'Over the dining table, on a switched plug'],
].map(([label, text]) => {
  const c = circuits.find((x) => circuitLabel(x.id) === label);
  const s = defaults.scenes.find((x) => x.id === 'evening').settings[c.id];
  return [`<strong>${label}</strong> ${c.name}`, text, c.kind === 'lamp' ? `${c.fixtures.length} × ${c.lumensEach} lm` : `${n(c.length)} m`, `${n(watts(c), 0)} W`, s.brightness ? `${s.brightness}%` : 'On'];
}), 'tight')}
<p class="note"><strong>The ceiling light alone gives about ${round(light.living.lux, 5)} lx, against a target of 150 lx.</strong> With the television wall and arc lamp on it is about ${round(allLight.living.lux, 5)} lx. For cleaning, turn on the kitchen lights as well.</p>

<h2 class="page">Ceiling fans</h2>
<div class="boxed"><figure class="plain"><img src="images/product-ceiling-fan.jpg" alt="White ceiling fan with three wooden blades"><figcaption class="meta">Example: Lineme Alessa, 132 cm, 30 W DC motor, remote control, €160. Other models that meet the requirements are fine.</figcaption></figure><div>
${table(['Item', 'Requirement'], [
  ['Size', '132 cm across, which leaves 0.4 m or more to the edge of the recess'],
  ['Height', 'Blades about 2.85 m above the floor, and never below 2.30 m. Choose the rod length to suit'],
  ['Type', 'DC motor, no built-in light, speed set by its own remote control'],
  ['After a power cut', '<strong>Must restart at its last speed when power returns.</strong> Many DC fans do not. Without this, the wall button and the app can only stop the fan, and the remote is needed to start it. Test one before buying the rest'],
  ['Control', 'Shelly 1 Mini Gen4 in the driver box switches the power, from the app or by holding the light button. Speed stays on the remote control. Do not use a dimmer on the fan'],
])}
<h3>For the electrician to check</h3>
<ul>
<li><strong>Fixing.</strong> Each fan must hang from the slab or a joist, not from plasterboard. Check what is above the middle of each recess, and use the load in the fan’s instructions.</li>
<li><strong>Supply.</strong> There must be a permanent live, a neutral and an earth at the light point. The fan and light share it.</li>
<li><strong>Kitchen.</strong> There is no fan here. The three pendants in your design hang where its blades would turn, and moving air would also disturb the extractor in the island hob.</li>
</ul></div></div>

<h2 class="page">Wall switches</h2>
<div class="products five">${gallery(SWITCHES).replace(/^<div class="products">|<\/div>$/g, '')}</div>
<p class="note" style="margin-top:5mm"><strong>Do not use the Shelly Wall Switch on the i4 Gen4 without written confirmation from Shelly.</strong> Shelly rates its own Wall Switch 1, 2 and 4 for at most 12 V DC or 18 V AC. The i4 Gen4 inputs are at mains voltage. Shelly also sells the two together, so ask which rating applies. Until then, use push buttons rated for 250 V.</p>
<div class="cols"><div><h3>How the buttons work</h3>
<ul>
<li><strong>Press</strong> to turn the light on or off. <strong>Hold</strong> the button of a recess light to start or stop its fan.</li>
<li>Every switch position on the electrical drawing stays, with push buttons in place of switches. The first step is to join the wires in each box so that the ceiling points are always live.</li>
<li>The new plan moves both beds to the side walls, so the drawn bedside buttons are in the wrong place. Close them, and use battery switches beside the beds.</li>
</ul></div><div><h3>Wiring</h3>
<ul>
<li><strong>i4 Gen4:</strong> needs a neutral. Take its live and neutral from the socket in the same plate, never one from each circuit.</li>
<li><strong>BLU Wall Switch 4:</strong> pair it with the nearest i4 Gen4, and close the old switch box with a blank plate.</li>
<li><strong>1L Gen4:</strong> goes in the switch box with the button on its input. Fit the supplied Shelly Bypass at the wall light.</li>
</ul></div></div>

<h2 class="page">Wall switch schedule</h2>
${table(['Position', 'Controls', 'Method'], points.map((p) => [`${room(p.room).name}: ${p.place}${p.new ? ' <strong>(new)</strong>' : ''}`, buttonText(p), [p.by && `Shelly ${p.by}`, p.buttons.some(isWall) && 'Shelly 1L Gen4 for the wall light'].filter(Boolean).join(', ')]), 'tight dense')}
<p class="note"><strong>The buttons for the LED lines and fans need the Wi-Fi</strong>, but not the internet or the app. Only the terrace wall lights work without it. Put the router and access points on a small battery backup (UPS).</p>

<h2 class="page">Lighting products</h2>
${gallery(PRODUCTS)}
<p class="meta" style="margin-top:6mm">Photos: Shelly, Ledtek, Simple Lighting, toLED, LongLife LED, Meidanis (fan) and Elektro Wandelt (Gira). Not to the same scale. Shelly does not appear to sell a 24 V LED power supply, so MEAN WELL supplies the power and Shelly does the dimming.</p>

<h2 class="page">Room by room</h2>
<p>Circuit numbers in the button column are without the “A.” prefix.</p>
${table(['Room', 'On the electrical drawing', 'To install (Shelly device)', 'Wall buttons', 'Light level'], roomRows, 'rooms')}
<p>* Measured from the plan. The drawings give 55.92 m² (ΙΣ.07) for the living space, entrance and kitchen together, and no area for the corridor or the bedroom 2 hall.</p>

<h2 class="page">New linear LED</h2>
${table(['Room', 'Remove', 'Install', 'Circuits', 'Length', 'Load'], [
  ...suites.map((s) => [s.r.name, s.old, s.layout, s.list.map((c) => `A.${c.id}`).join(', '), `${n(s.metres)} m`, `${n(s.w)} W`]),
  { total: ['Total', `${totalSpots} spots, ${totalCeiling} ceiling lights`, '', '', `${n(sum(suites, (s) => s.metres))} m`, `${n(sum(suites, (s) => s.w))} W`] },
])}

<h2 class="page">Strip, profile and boxes</h2>
${table(['Item', 'Requirement'], [
  ['Strip', 'COB type, 24 V DC, single colour, 12 W/m, at least 1200 lm/m. COB strips have a continuous line of light, so no dots show behind the cover'],
  ['Colour', '2700 K in the living and dining room, 3000 K in the other rooms, CRI 90 or higher, R9 50 or higher, one production batch per room (3-step MacAdam)'],
  ['Protection', 'IP67 in showers and bathroom 3, IP65 in the other bathrooms, toilets and mirrors, IP44 or better in the laundry and on the worktop and island, IP20 in the other rooms'],
  ['Recess profile', '45° aluminium corner profile with opal cover, rated for at least 12 W/m, with matching corner pieces or mitred corners'],
  ['Hidden strip', 'On a flat aluminium strip for cooling, without a cover. 12 W/m in the recess and above the television wall, 5 W/m under the sideboard and in the hall shelving. Mark it so that later painters do not paint over it'],
  ['Surface profile', 'Aluminium with opal cover, screwed or clipped to the ceiling, rated for at least 12 W/m. Sealed end caps in bathrooms'],
  ['Feeding', 'No strip piece longer than 5 m from one feed point. Feed the island strip as two halves, and the lounge strip at its corner'],
  ['Ceiling box, recess', 'White plastic, about 320 × 100 × 55 mm inside, lower than the recess is deep. Holds the driver, the light controller and the fan relay'],
  ['Ceiling box, other rooms', 'White plastic, at least 260 × 110 × 60 mm, or 300 mm long for an XLG-150. Fixed over the light point. Sealed IP65 in bathrooms and toilets'],
  ['All boxes', 'Plastic, so that the Wi-Fi signal gets out, and they must open for service'],
])}
<div class="boxed">${boxPicture}<div><h3>Inside a ceiling box (render, seen from below, cover off)</h3><ol>${BOX_PARTS.map(([a, b]) => `<li><strong>${a}.</strong> ${b}</li>`).join('')}</ol></div></div>

<h2 class="page">Drivers and Shelly controllers</h2>
<p>The driver, controller and strip are close together, so voltage drop in the 24 V wiring is negligible. In the bathrooms and toilets, pull the short cable between two lines through the old spot holes before closing them.</p>
${driverTable(controllers, linear)}

<h2 class="page">Outdoor proposal: layout</h2>
${outdoorDrawing}
<p class="key"><b style="background:#d9480f"></b>New COB strip, IP67<b style="background:#0b7285"></b>Underwater pool strip, IP68</p>
<p class="meta">Schematic. The proposal is optional and priced separately. The existing terrace wall lights stay. The pool deck is 0.90 m below the veranda.</p>

${figures(OUTDOOR_RENDERS, 'Outdoor render: ', 'Shown dimmed for the evening. Shape, levels, steps and heights follow your SketchUp model. The planting is invented.')}

<h2 class="page">Outdoor proposal: equipment</h2>
${table(['Light', 'What it does', 'Length', 'Load'], outside.map((c) => [`<strong>${c.id}</strong> ${c.name}`, OUTDOOR_TEXT[c.id], c.kind === 'lamp' ? `${c.fixtures.length} spots` : `${n(c.length)} m`, `${n(watts(c), 0)} W`]), 'tight')}
${driverTable(outdoorDevices.filter((d) => d.driver), outside)}
<ul class="tight">
<li><strong>Control:</strong> one new Shelly BLU Wall Switch 4 indoors, beside the terrace window. Its four buttons switch the veranda (E1 and E2), steps and terrace edges (E3, E4, E5, E7, E10 and E11), BBQ and shower (E6 and E12), and pool and trees (E8 and E9). The app also has an “Evening outside” scene with the step lights at 10%.</li>
<li><strong>Supply:</strong> a new circuit with its own 30 mA RCD and surge protection. The cables run in ducts along the walls and under the paving. <strong>If the paving is not finished, lay the ducts first.</strong></li>
<li><strong>Cabinets:</strong> IP65, plastic, in the shade: one near the living veranda, one behind the BBQ wall, one at the west terrace and one in the pool plant room. Check the Wi-Fi signal inside each.</li>
<li><strong>Cable:</strong> 2.5 mm² for the 24 V side, with runs of at most 15 m from cabinet to strip. The pool line has its own rule on the next page.</li>
<li><strong>Colour:</strong> 2700 K everywhere outside. Place the tree spotlights (E9) when the trees on the plan are planted.</li>
<li><strong>Planter steps:</strong> the edge of E4 nearest the pool is about 1.4 m from the water, so treat that strip as inside the pool zones too.</li>
</ul>

<h2 class="page">Outdoor proposal: linear light in the pool</h2>
<div class="boxed"><figure class="plain"><img src="images/product-pool-strip.jpg" alt="White silicone LED strip for swimming pools"><figcaption class="meta">Example: XPRO POOL PROLINE L Series, 16 × 16 mm, 24 V DC, 15 W/m, 480 lm/m in warm white, CRI 90, €43.50. The shop page does not state the unit, so it is taken as one metre here. Photo: XPRO POOL.</figcaption></figure><div>
<p>One straight line of light (E8), ${n(pool.length)} m long, runs under water along the house side of the pool. A stone lip and the bench edge hide the strip, so you see lit water and not a tube. It shines away from the house and dims from the app.</p>
${table(['Item', 'Requirement'], [
  ['Strip', '24 V DC silicone strip made for pools: IP68 for permanent use under water at the fitted depth, resistant to chlorine and salt. Ordinary IP67 or IP68 strip is not suitable'],
  ['Proof', 'Ask the supplier for a declaration to EN 60598-2-18, the standard for pool lights. The example’s web page does not mention it'],
  ['Position', 'Under a stone lip about 6 cm deep and 15 cm below the water on the two wall parts, and under the front edge of the bench between them, where it lights the top of the pool steps, in an aluminium mounting profile tilted 45° down and out. Build the lip before tiling'],
  ['Pieces', 'Three straight runs of about 5.8 m, 7.3 m and 4.9 m, made to length with sealed ends. There are no corners to bend round'],
  ['Controller', 'Shelly Pro RGBWW PM (OC3), one output per run, 3.1 to 4.6 A each against a limit of 6 A. The three outputs dim together'],
  ['Driver', '24 V DC, 480 W, in the plant room. <strong>It must be certified as a safety supply (SELV).</strong> The data sheet of the HLG-480H-24 does not say so, so get this in writing or choose another 24 V DC safety supply'],
  ['Cable', 'At least 4 mm² from the plant room, with runs of at most 20 m. Joints above water in sealed boxes, outside the pool'],
], 'tight')}
</div></div>
<p class="note"><strong>The pool contractor and electrical engineer must approve this design</strong> to ELOT HD 60364-7-702. Published summaries of the standard give a limit of 30 V DC inside the pool, with the power supply outside all pool zones. The current text was not checked. Every hole through the pool’s waterproof layer needs the contractor’s own sealing detail, and the line must be fitted with the pool empty.</p>

<h2 class="page">Installation requirements</h2>
<ul>
<li>A licensed electrician must install and certify the work to ELOT HD 60364, including part 7-701 for bathrooms. Isolate the supply before opening any box.</li>
<li>Before ordering, open one switch box and one light point of each type. Confirm that the cables are as drawn, that there is a neutral and an earth at the light points, and that the boxes have room for an i4 (15 mm deep) behind the buttons.</li>
<li>A plate with an i4 contains two circuits, one for the socket and one for the light. Label it, and isolate both before work.</li>
<li>In the bathrooms and toilets, keep all 230 V parts outside the protection zones and away from the showers. The Shelly controllers are rated for 30 to 70% humidity, so their boxes must be sealed. If the electrician does not accept a box there, place it on the bedroom side, where the switch cable passes.</li>
<li>Confirm that the supplied drivers are certified as SELV before using them for bathroom strips.</li>
<li>Earth the metal driver housings and the fans. Keep the boxes below 40 °C, the limit for the Shelly devices. Test the closed recess boxes first, because the 200 W drivers give off the most heat.</li>
<li>Protect the circuits with breakers of 16 A at most, and 10 A where a 1L Gen4 is fitted, type B or C. Check the breaker type against the inrush current at 230 V, 50 A for each XLG-75 or XLG-150 and 65 A for each XLG-200. Circuits A.52, A.53, A.55 and A.56 have several drivers each.</li>
<li>The Plus RGBW PM accepts wires up to 1 mm².</li>
<li>Fill and paint the spot holes that the profiles and boxes do not cover, using moisture-resistant board in the bathrooms.</li>
</ul>

<h2 class="page">Network and app</h2>
<ul>
<li>${wifi} Shelly devices indoors join the home network on 2.4 GHz Wi-Fi, and ${outdoorDevices.length} more with the outdoor proposal. That is too many for some home routers, so use access points rated for at least 100 devices. The data sockets on the drawing can feed them without new cables. Two or three should cover the house.</li>
<li>Give each device a fixed address in the router, update its firmware and set the same password on all of them.</li>
<li>Set the controllers to the “light” profile before connecting the strips.</li>
<li>In each i4, add an action per button that toggles the light, such as <code>http://admin:password@address/rpc/Light.Toggle?id=0</code>. A recess light uses outputs 0 and 1, so add the same action for both. For a fan, use a long-press action with <code>Switch.Toggle?id=0</code>. Test this on the first i4, because Shelly documents passwords in addresses but not for actions specifically.</li>
<li>Run the Domus app on a small computer that stays on, such as a Raspberry Pi. Enter the address of each unit on the Devices page, using the codes in this document. The i4 and BLU buttons are not entered in the app.</li>
<li>The app’s “all lights off” button leaves the fans running.</li>
</ul>

<div class="keep"><h3>Acceptance checks</h3>
<ol>
<li>Every button controls the right light or fan, with the internet disconnected and the app switched off.</li>
<li>Every light and fan responds in the app, and the app shows changes made at the wall within a few seconds.</li>
<li>Both halves of each recess light switch and dim together.</li>
<li>Every line dims to its lowest level without visible flicker, by eye and through a phone camera, with the fans running.</li>
<li>The fans run without wobble or noise at every speed, and restart at the last speed after the power has been off.</li>
<li>After one hour at full power, with the boxes closed, the drivers and controllers are within their temperature limits and still on the Wi-Fi.</li>
<li>A light meter at table height shows the levels in this document within about 20%.</li>
<li>After a power cut, the lights return in the agreed state (recommended: off).</li>
</ol></div>

<h2 class="page">Materials and prices: indoor lighting</h2>
${priceTable(lightItems, cost.light)}
<h2 class="page">Materials and prices: fans, pendants and plasterwork</h2>
<h3>Ceiling fans</h3>
${priceTable(fanItems, cost.fan)}
<h3>Pendants, arc lamp and plasterwork</h3>
${priceTable(styleItems, cost.style)}
<h2 class="page">Materials and prices: outdoor proposal</h2>
${priceTable(outdoorItems, cost.outdoor)}

<h2 class="page">Cost</h2>
${table(['Work', 'Quantity', 'Hours each', 'Hours', 'Cost'], [
  ...[['Indoor lighting', lightTasks], ['Pendants and lamp', styleTasks], ['Fans', fanTasks], ['Outdoor', outdoorTasks]].flatMap(([group, list]) => list.map((x) => [`${group}: ${x.task[0].toLowerCase()}${x.task.slice(1)}`, x.quantity, x.each, n(x.hours), euro(x.total)])),
], 'tight')}
${table(['Summary', 'Indoor lighting', 'Pendants, lamp and plasterwork', 'Fans', 'Outdoor proposal', 'Basis'], [
  ['Materials', euro(cost.light.materials), euro(cost.style.materials), euro(cost.fan.materials), euro(cost.outdoor.materials), 'From the price tables'],
  ['Electrician', euro(cost.light.labour), euro(cost.style.labour), euro(cost.fan.labour), euro(cost.outdoor.labour), `Estimated hours at ${unitEuro(prices.work['hourly rate'])} with VAT`],
  ['Spot holes and certificate', euro(cost.light.extras), '', '', euro(cost.outdoor.extras), `Estimate, ${totalSpots} holes at ${euro(prices.work['spot hole repair'])}, certificates at ${euro(certificate)}`],
  ['Contingency', euro(cost.light.contingency), euro(cost.style.contingency), euro(cost.fan.contingency), euro(cost.outdoor.contingency), `${prices.contingency * 100}% of the above`],
  { total: ['Total, VAT included', euro(cost.light.total), euro(cost.style.total), euro(cost.fan.total), euro(cost.outdoor.total), ''] },
  ['Likely range', rangeOf(cost.light), rangeOf(cost.style), rangeOf(cost.fan), rangeOf(cost.outdoor), `${prices.estimateMargin * 100}% either way, except on shop prices`],
], 'tight')}
<ul class="tight">
<li>This is a budget, not a quote. “Shop price” is a price seen online on 25 or 26 December 2026, VAT included, without delivery. Everything marked “Estimate” is an assumption to replace with real quotes. The electrician rate starts from a published Greek rate of about €40 with 24% VAT added.</li>
<li>If the mirror, worktop and island strips are already installed and can stay, materials cost about ${hundred(existingSaving)} less.</li>
<li>Strip and profile quantities include 10% waste, except the pool strip, which is made to length. Repainting whole ceilings, lifting paving, emptying the pool, builder’s work for fan fixings, furniture, trees, design fees and hidden problems are not included. The tiling has its own budget below.</li>
</ul>

<h2 class="page">Tiles</h2>
<p>All tiles are porcelain by ${tiling.maker}. The names come from your short list, matched to the tile pictures in your SketchUp model. Sizes are nominal: a 60×120 cm tile measures 61 × 122.2 cm.</p>
${table(['Place', 'Tile', 'Look', 'Finish', 'Pattern', 'Area'], TILE_GROUPS.flatMap(([group]) => [
  ...tiling.areas.filter((a) => a.group === group).map((a) => [a.place, a.tile.replace(' outdoor', ''), tiling.tiles[a.tile].look, tiling.tiles[a.tile].finish, a.pattern, `${n(a.area)} m²`]),
  { total: [{ indoor: 'Indoor', terraces: 'Terraces', pool: 'Pool' }[group], '', '', '', '', `${n(tileCost[group].area)} m²`] },
]), 'tight dense')}
<p class="meta">Areas are measured from the SketchUp model, without waste. Skirting outside the bathrooms, the garden stairs and the side path have no tiles in the model and are not counted.</p>

<h2 class="page">Tiling prices</h2>
${TILE_GROUPS.map(([group, name]) => `<h3>${name}</h3>\n${priceTable(tileCost[group].items, tileCost[group])}`).join('\n')}

<h2 class="page">Tiling cost</h2>
${table(['Work', 'Area', 'Per m²', 'Cost'], TILE_GROUPS.flatMap(([group]) => tileCost[group].tasks.map((x) => [`${{ indoor: 'Indoor', terraces: 'Terraces', pool: 'Pool' }[group]}: ${x.task[0].toLowerCase()}${x.task.slice(1)}`, `${n(x.quantity)} m²`, unitEuro(x.each), euro(x.total)])), 'tight')}
${table(['Summary', 'Indoor', 'Terraces', 'Pool', 'Basis'], [
  ['Tiles', ...TILE_GROUPS.map(([g]) => euro(tileCost[g].materials)), `With ${tiling.waste * 100}% waste`],
  ['Laying, adhesive, waterproofing', ...TILE_GROUPS.map(([g]) => euro(tileCost[g].labour)), 'Estimate per m², with 24% VAT'],
  ['Contingency', ...TILE_GROUPS.map(([g]) => euro(tileCost[g].contingency)), `${prices.contingency * 100}% of the above`],
  { total: ['Total, VAT included', ...TILE_GROUPS.map(([g]) => euro(tileCost[g].total)), ''] },
  ['Likely range', ...TILE_GROUPS.map(([g]) => rangeOf(tileCost[g])), `${prices.estimateMargin * 100}% either way, except on shop prices`],
], 'tight')}
<ul class="tight">
<li>Together about <strong>${hundred(tileTotal)}</strong>, likely between ${hundred(tileTotal - tileMargin)} and ${hundred(tileTotal + tileMargin)}. This is a budget, not a quote.</li>
<li>Tile prices are from one Italian online shop on 26 December 2026, with Italian VAT. Delivery to the house is not included, and the load is heavy, so ask a Greek dealer for a delivered price.</li>
<li>Laying rates are assumptions based on published Greek prices. No published price was found for tiling a pool, so that rate is the least certain.</li>
<li>Removing old tiles, levelling or screed, waterproofing the pool shell and terraces, skirting outside the bathrooms, step edges, trims and mosaics are not included.</li>
</ul>

<h2 class="page">Confirm before ordering</h2>
<ol>
<li><strong>Ceiling recesses.</strong> The size and depth of each, and whether these are all of them: both bedrooms, learning space, living space and kitchen.</li>
<li><strong>Fan fixings.</strong> What is above the middle of each recess, and whether it can carry a fan.</li>
<li><strong>What is installed.</strong> This assumes the lights, cables and switches were built as on the 2022 electrical drawing. Later drawings show no electrical points, so check them on site.</li>
<li><strong>SketchUp model.</strong> It has no beams over the bedroom terraces, which the architect’s plan shows, and it does not show the ceilings or their recesses. Confirm the beams.</li>
<li><strong>Tile sizes.</strong> The model shows 80×160 cm tiles in the pool, but your short list has 60×120 cm, which is priced here. It also shows Cortina Stone Avorio floors in 120×120 cm, which are not on the short list.</li>
<li><strong>Tiles without a place.</strong> Limestone Ash 60×60 and Cortina Stone Cenere are on your short list but not in the model. Plain Cortina Stone Avorio is on the list only in the outdoor finish. Say where each goes, for example the shower floors.</li>
<li><strong>Slip resistance and pool use.</strong> Limestone Beige 120×120 is rated R10, not outdoor. Check it for the veranda and patios. Ask the maker which tiles, adhesive and grout suit continuous use under water.</li>
<li><strong>Patterned wall in bathroom 3.</strong> The model has it at the end of the shower. Your picture has it on the window wall.</li>
<li><strong>Outdoor work.</strong> Whether the paving, steps and pool are built and tiled, and where a new outdoor supply can start.</li>
<li><strong>Mirror, worktop and island strips.</strong> If they are already installed, check their voltage and condition. Keep them if they are 24 V, and replace only the driver.</li>
<li><strong>Appearance.</strong> Boxes and profiles are visible. Approve one bedroom before ordering the rest.</li>
<li><strong>Bathroom 3.</strong> Its two lines cross above the shower screen, so the screen must stop below the ceiling.</li>
<li><strong>Colour.</strong> 2700 K and 3000 K are proposals. Compare samples in the evening.</li>
<li><strong>Mirrors.</strong> The straight strips on the electrical drawing are kept above your round mirrors. A light ring behind each mirror is an alternative.</li>
<li><strong>Scope.</strong> Shutters, skylights and towel radiators are not part of this specification. Solar power, pool heating and air conditioning control are in the optional solar extension.</li>
</ol>

<h2>Sources</h2>
<p>Checked on 25 and 26 December 2026. Check current versions and availability when ordering.</p>
<ul class="tight">
<li>Shelly: ${[['Plus RGBW PM', 'shelly-plus-rgbw-pm'], ['Pro RGBWW PM', 'shelly-pro-rgbww-pm'], ['1L Gen4', 'shelly-1l-gen4'], ['i4 Gen4', 'shelly-i4-gen4'], ['BLU Wall Switch 4', 'shelly-blu-wall-switch-4']].map(([t, u]) => link(`https://www.shelly.com/blogs/documentation/${u}`, t)).join(', ')}, ${link('https://kb.shelly.cloud/knowledge-base/shelly-wall-switch-1-2-and-4', 'Wall Switch 1, 2 and 4 rating')}, ${link('https://www.shelly.com/de/products/shelly-dimmer-gen3', 'Dimmer Gen3')}, ${link('https://www.shelly.com/es/products/shelly-plug-s-gen3-2', 'Plug S Gen3')}, ${link('https://www.shelly.com/', 'prices')}</li>
<li>Shelly guides: ${link('https://shelly.guide/en/application-guide/led-strip-control/', 'LED strip control')}, ${link('https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/HTTP', 'passwords in addresses')}</li>
<li>Strip and profiles: ${link('https://ledtek.fi/en/product/cri90-cob-led-nauha-3000k-12w-24v-luxus-2/', 'Ledtek COB strip')}, ${link('https://simplelighting.co.uk/corner-aluminium-led-profile-angled-45-degree', 'Simple Lighting corner profile')}, ${link('https://toled.gr/shop/led-strip-mounting-kit-with-diffuser-surface-20001510mm-v-tac-24296vt/', 'toLED surface profile')}</li>
<li>Push buttons: ${link('https://www.elektro-wandelt.de/GIRA-315500-Wipptaster-Wechsler-2f-Einsatz.html', 'Gira 315500 insert')}, ${link('https://www.elektro-wandelt.de/GIRA-329503-Wippe-2f-System-55-Reinweiss.html', 'Gira 329503 rocker')}. Fan: ${link('https://www.meidanis.gr/', 'Meidanis, code 205.0200317')}</li>
<li>Drivers: ${['XLG-75', 'XLG-150', 'XLG-200', 'HLG-480H'].map((w) => link(`https://www.meanwell.com/Upload/PDF/${w}/${w}-SPEC.PDF`, w)).join(', ')}, ${link('https://www.longlife-led.de/Mean-Well-XLG-75-24-A-LED-Netzteil-74.4W-24V-3.1A-IP67-Schaltnetzteil-CV/4336', 'XLG-75-24-A price')}</li>
<li>Pool strip: ${link('https://www.xpropool.com/en/neon-swimming-pool-strip/proline-ip68-l-series-24v-neon-led-strip-for-swimming-pools', 'XPRO POOL PROLINE L Series')}. Pool rules: ${link('https://standards.iteh.ai/catalog/standards/iec/cfce5465-be96-4923-8e6b-807179069cd1/iec-60364-7-702-1997', 'summary of IEC 60364-7-702, 1997 edition')}</li>
<li>Tiles: ${link('https://tuscaniagres.it/en/collezioni/limestone/', 'Limestone')}, ${link('https://tuscaniagres.it/en/collezioni/cortina-stone/', 'Cortina Stone')}, ${link('https://tuscaniagres.it/en/collezioni/skyline/', 'Skyline')}, ${link('https://tuscaniagres.it/en/collezioni/universal/', 'Universal')}. Tile prices: ${[['limestone', 'Limestone'], ['cortina', 'Cortina Stone'], ['skyline', 'Skyline'], ['universal', 'Universal']].map(([q, t]) => link(`https://www.grexpo.it/?s=${q}+tuscania`, `Grexpo, ${t}`)).join(', ')}</li>
<li>Tiling rates: ${link('https://www.anakainisis-spitiou.gr/topothetisi-plakidion-timi-ana-tetrag/', 'Anakainisis Spitiou')}, ${link('https://www.psaxnwmastora.gr/blog/poso-kostizei-topothetisi-plakidion-2026', 'Psaxnw Mastora')}. Adhesive: ${link('https://youbath.gr/kostos-topothetisis-plakidion/', 'Youbath')}</li>
<li>Electrician rates: ${link('https://electrologos365.gr/ilektrologikes-ergasies-times/', 'Electrologos365')}</li>
</ul>
</body></html>`;

await publish('lighting-spec', html);
