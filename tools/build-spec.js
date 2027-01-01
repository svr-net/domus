// Builds docs/lighting-spec.html and .pdf from config/house.json, so quantities always match the app.
import fs from 'node:fs';
import path from 'node:path';
import { circuitLabel, planSvg } from '../public/plan.js';
import { ASSUMED, illuminance, stripLumens } from './illuminance.js';
import { defaults } from '../server/store.js';
import { budget, prices, priceTable, unitEuro } from './costs.js';
import { STYLE, euro, link, publish, table, terraceCheck } from './page.js';

const root = path.join(import.meta.dirname, '..');
const house = JSON.parse(fs.readFileSync(path.join(root, 'config/house.json'), 'utf8'));
const outdoorIds = new Set(house.rooms.filter((r) => r.outdoor).map((r) => r.id));
const rooms = house.rooms.filter((r) => !r.outdoor);
const circuits = house.circuits.filter((c) => !outdoorIds.has(c.room));
const outside = house.circuits.filter((c) => outdoorIds.has(c.room));
const fans = circuits.filter((c) => c.kind === 'fan');
const outdoorDevices = house.devices.filter((d) => outside.some((c) => c.device === d.id));
const cabinets = outdoorDevices.filter((d) => d.driver);
const airUnits = JSON.parse(fs.readFileSync(path.join(root, 'config/hvac.json'), 'utf8')).units.filter((u) => u.type === 'concealed');
const devices = house.devices.filter((d) => !outdoorDevices.includes(d));

const RATING = { 'Pro RGBWW PM': { ch: 6, total: 16 }, 'Plus RGBW PM': { ch: 4, total: 10 } };
const DRIVER_W = { 'XLG-75-24': 74.4, 'XLG-100-24': 96, 'XLG-150-24': 150, 'XLG-200-24': 199.2, 'HLG-480H-24': 480 };

const n = (v, d = 1) => v.toFixed(d);
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const room = (id) => rooms.find((r) => r.id === id);
const linear = circuits.filter((c) => c.kind === 'linear');
const added = linear.filter((c) => !c.existing);
const mirrors = circuits.filter((c) => c.mount === 'mirror');
const lampsIn = circuits.filter((c) => c.kind === 'lamp' && !mirrors.includes(c));
const watts = (c) => (c.kind === 'linear' ? c.length * c.wattsPerMetre : c.wattsEach * c.fixtures.length);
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
const windowLux = round(illuminance(house, (c) => c.general || c.mount === 'pendant').kitchen.spot, 10); // the worktop at the window
/** A room with only some of its lines on. */
const linesLux = (id, ...ids) => round(illuminance(house, (c) => ids.includes(c.id))[id].lux, 5);
const strong = (c) => c.wattsPerMetre / (c.strips ?? 1) > 12; // 14.4 W/m strip
const { sensors } = house;

// Rooms whose lines switch one by one, and where the switch for that is.
const SEPARATE = [
  ['bed1', ['55.1', '55.7', '55.8'], 'Both sides of the bed, and the room door'], ['bed2', ['56.1', '56.7', '56.8'], 'Both sides of the bed, and the room door'],
  ['living', ['52.2', '52.3', '52.6'], 'Beside the sofa, and at the corner by the corridor'], ['kitchen', ['51.1', '51.6', '51.7'], 'Column by the pantry'],
  ['learning', ['54.1', '54.3', '54.4'], 'Both sides of the door'], ['bath1', ['55.4', '55.5'], 'Bedroom side of the door'], ['bath2', ['56.4', '56.5'], 'Bedroom side of the door'],
];

const suites = rooms.map((r) => {
  const list = added.filter((c) => c.room === r.id);
  const layout = list.map((c) => {
    const lengths = c.fixtures.map((f) => n(lineLength(f)));
    const same = new Set(lengths).size === 1;
    if (c.fixtures[0].length === 3) return `${c.name}: ${c.fixtures.length > 1 ? `two, ${n(c.length)} m together` : `${n(c.length)} m round one corner`}`;
    if (c.fixtures[0].length > 2) return `${c.name}: ${n(c.length)} m`;
    return `${c.name}: ${same ? `${lengths.length > 1 ? `${lengths.length} × ` : ''}${lengths[0]} m` : `${lengths.join(' m + ')} m`}${c.strips ? ', two strips side by side' : ''}`;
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
const stripOf = (c) => c.length * (c.strips ?? 1); // the laundry and toilet lines have two strips side by side
const metresOf = (ip, high = false) => sum(linear.filter((c) => c.ip === ip && strong(c) === high), stripOf);
const order = (m) => Math.ceil(m - 1e-9);
const totalSpots = sum(linear, (c) => c.replacesSpots ?? 0);
const totalCeiling = sum(linear, (c) => c.replacesCeiling ?? 0);
const capital = (s) => s[0].toUpperCase() + s.slice(1);
// A button that repeats every other button of its switch is called “all”.
const everything = (p, b) => p.buttons.length > 2 && b.length === p.buttons.length - 1 && p.buttons.every((x) => x === b || (x.length === 1 && b.includes(x[0])));
const buttonText = (p) => p.buttons.map((b) => (everything(p, b) ? ['both', 'all three'][b.length - 2] : b.join(' + '))).join(', ') + (p.hold ? `. Hold for fan ${p.hold.join(', ')}` : '');
const wifi = devices.length + i4.length;

const roomRows = rooms.map((r) => {
  const list = circuits.filter((c) => c.room === r.id);
  const suite = suites.find((s) => s.r.id === r.id);
  const wallCount = sum(list.filter((c) => c.kind === 'wall'), (c) => c.drawn ?? c.fixtures.length);
  const strips = sum(list.filter((c) => c.kind === 'linear' && !added.includes(c)), (c) => c.length);
  const oldMirror = sum(list, (c) => c.replacesStrip ?? 0);
  const before = [suite.old, oldMirror && `${n(oldMirror, 2)} m of mirror strip`, wallCount && plural(wallCount, 'outdoor wall light'), strips && `${n(strips, 2)} m of LED strip`, r.leftOut && `${n(r.leftOut, 2)} m of strip at the window (A.51.2), left out`].filter(Boolean);
  const after = list.map((c) => {
    if (c.kind === 'lamp') return `<strong>new</strong> ${circuitLabel(c.id)} ${c.name.toLowerCase()}: ${c.fixtures.length > 1 ? `${c.fixtures.length} × ` : ''}${c.wattsEach} W (${c.device})`;
    if (c.kind === 'fan') return `<strong>new</strong> ${c.id} ${c.name.toLowerCase()} (${c.device})`;
    const what = c.kind === 'linear' ? `${added.includes(c) ? '<strong>new</strong> ' : ''}${n(c.length, 2)} m, ${n(watts(c), 0)} W` : `${plural(c.fixtures.length, 'lamp')}, ${n(watts(c), 0)} W, ${/^DM/.test(c.device) ? 'dimmable' : 'on and off'}`;
    return `A.${c.id} ${c.name.toLowerCase()}: ${what} (${c.device})`;
  });
  const places = points.filter((p) => p.room === r.id).map((p) => `${capital(p.place)}: ${buttonText(p)}${p.new ? ' (new)' : ''}`);
  return [`<strong>${r.name}</strong><br>${r.ref ? `${r.ref}, ` : ''}${n(areaOf(r), measured(r) ? 1 : 2)} m²${measured(r) ? '*' : ''}`, before.join('<br>'), after.join('<br>'), places.join('<br>'), `${round(suite.lux, 5)} lx`];
});

// Nudges for labels that would sit on top of something: [dx, dy, anchor].
const NUDGE = { 53.1: [70, 15, 'middle'], 53.2: [-42, 14, 'middle'], '53.8': [-10, -12, 'end'], '55.3': [34, 5, 'start'], '56.3': [34, 5, 'start'], '53.9': [26, 4, 'start'], '53.11': [9, 38, 'middle'], '53.4': [14, 17, 'middle'], '55.4': [0, 16, 'middle'], '56.4': [0, 16, 'middle'], '54.1': [-70, 15, 'middle'], '54.3': [8, 4, 'start'], '54.4': [40, -7, 'middle'], '51.3': [0, -6, 'middle'], E11: [0, 19, 'middle'], E12: [-6, 0, 'end'], 51.1: [-40, -7, 'middle'], 51.6: [6, -30, 'start'], 51.7: [50, -7, 'middle'], 53.3: [0, 33, 'middle'], 53.7: [26, 29, 'middle'], 55.6: [0, -6, 'middle'], 56.6: [0, -6, 'middle'], 55.8: [0, -7, 'middle'], 56.8: [0, -7, 'middle'], 51.4: [34, 19, 'middle'], 51.5: [-7, 0, 'end'], 52.2: [0, 16, 'middle'], 52.3: [8, -30, 'start'], 52.6: [-7, 44, 'end'], 52.7: [-16, 4, 'end'], 52.8: [8, 24, 'start'], L1: [12, 5, 'start'], E3: [0, -8, 'middle'], E7: [0, -8, 'middle'], E6: [-8, 4, 'end'], E8: [0, -10, 'middle'], E4: [-34, 4, 'end'], E5: [-36, 24, 'end'] };
const idLabels = (list) => list
  .map((c) => {
    if (c.mount === 'pillar') return c.fixtures.map(([x, y]) => `<text class="cid cnew" x="${x}" y="${y - 12}" style="text-anchor:middle">${c.id}</text>`).join('');
    const f = c.kind === 'linear' ? c.fixtures[0] : c.fixtures;
    const [x, y] = c.kind === 'linear' ? [(f[0][0] + f[1][0]) / 2, (f[0][1] + f[1][1]) / 2] : f[0];
    const vertical = c.kind === 'linear' && f[0][0] === f[1][0];
    const [dx, dy, anchor] = NUDGE[c.id] ?? (c.kind === 'fan' ? [9, 5, 'start'] : vertical ? [8, 4, 'start'] : c.kind === 'wall' ? [0, -13, 'middle'] : [0, 15, 'middle']);
    return `<text class="cid${added.includes(c) || c.kind === 'fan' || c.kind === 'lamp' || outside.includes(c) ? ' cnew' : ''}" x="${x + dx}" y="${y + dy}" style="text-anchor:${anchor}">${c.id}</text>`;
  })
  .join('');
const feeds = linear.filter((c) => c.feed).map((c) => `<circle class="feed" cx="${c.feed[0]}" cy="${c.feed[1]}" r="5"/>`).join('');
const drawing = planSvg({ ...house, rooms, circuits }, { extra: idLabels(circuits) + feeds, view: house.plan.indoor });
const outdoorDrawing = planSvg({ ...house, circuits: outside }, { extra: idLabels(outside), view: house.plan.outdoor }).replace('class="plan"', 'class="plan large"');

const wiredCount = points.filter((p) => p.by !== 'BLU Wall Switch 4').length;
// Bill of materials: [item, quantity, unit, price key, note].
const above = controllers.filter((d) => /^Above the ceiling/.test(d.location));
const hatches = above.filter((d) => d.hatch);
const edge = above.filter((d) => ['51.1', '52.2', '54.1', '55.1', '56.1'].includes(linear.find((c) => c.device === d.id && c.feed)?.id)); // lines round the main rooms
const damp = above.filter((d) => ['bath1', 'bath2', 'bath3', 'wc1', 'wc2'].includes(linear.find((c) => c.device === d.id).room));
const existing = linear.filter((c) => c.existing);
const flush = added.filter((c) => !c.mount);
const [narrowLines, wideLines] = [false, true].map((two) => flush.filter((c) => Boolean(c.strips) === two));
const basins = added.filter((c) => c.mount === 'basin'); // under the bathroom units, out of sight
const grooved = added.filter((c) => c.mount && !basins.includes(c)); // set in a groove in furniture
const doorLamps = walls.filter((c) => /^DM/.test(c.device));
const pillarLamps = outside.filter((c) => c.kind === 'wall');
const allLamps = [...walls, ...pillarLamps];
const lampCount = sum(allLamps, (c) => c.fixtures.length);
const bulbs = (lampCount + house.sensorLamps.flatMap((x) => x.fixtures).length) * 2;
const { sensorLamps } = house; // entrance side and short ends: lamps with their own motion sensor, on the cables seen in the site photos
const sensorCount = sum(sensorLamps, (s) => s.fixtures.length);
const openDoors = sum(doorLamps.filter((c) => ['bed1', 'bed2'].includes(c.room)), (c) => c.fixtures.length); // open beams above
const narrow = 2 * sum(pillarLamps, (c) => c.fixtures.length) + sensorCount + openDoors; // on the pillars, and upwards where there is no ceiling
const priced = (list) => list.map(([item, quantity, unit, key, note]) => {
  const listed = key in prices.listed;
  const price = listed ? prices.listed[key] : prices.estimated[key];
  if (price === undefined) throw new Error(`No price for ${key}`);
  const shop = prices.shops[key];
  if (listed && !shop) throw new Error(`No shop for ${key}`);
  return { item, quantity, unit, note, listed, price, shop, total: quantity * price };
});
// Light cables above the plasterboard: from each light point to its box, 3 m down to the pantry shelf, 9 m to the motion sensors, and 8 m from the living room driver to the television side. The fan cables are already there.
const lightCable = Math.ceil(sum(linear, (c) => c.hiddenCable ?? 0) + 3 + 9 + 8);
const lightItems = priced([
  ['Shelly Plus RGBW PM', count('Plus RGBW PM'), '', 'Plus RGBW PM', 'One per light unit'],
  ['Shelly Pro RGBWW PM', count('Pro RGBWW PM'), '', 'Pro RGBWW PM', 'Island'],
  ['Shelly Dimmer Gen3', count('Dimmer Gen3'), '', 'Dimmer Gen3', `Island pendants, and the lamps beside the terrace doors`],
  ['Shelly Bypass for Dimmer', doorLamps.length, '', 'Dimmer bypass', 'At the door lamps, where the switch box has no neutral'],
  ['Shelly Plug S Gen3', count('Plug S Gen3'), '', 'Plug S Gen3', 'Arc lamp'],
  ['Shelly 1 Mini Gen4', mirrors.length, '', '1 Mini Gen4', 'One per bathroom, for the mirror lights'],
  ['Shelly i4 Gen4', i4.length, '', 'i4 Gen4', 'Behind the button plates'],
  ['Shelly BLU Wall Switch 4', blu.length, '', 'BLU Wall Switch 4', `${blu.filter((p) => p.new).length} of them at new positions`],
  ['Motion sensor, 24 V, recessed, with daylight setting', sensors.length, '', 'motion sensor', 'Corridor (2), bedroom 2 hall and pantry'],
  ['Small 24 V relay with a dry contact', new Set(sensors.map((x) => x.controls.join())).size, '', 'sensor relay', 'One per light with a sensor'],
  ...['XLG-75-24', 'XLG-150-24', 'XLG-200-24'].map((d) => [`MEAN WELL ${d}`, drivers(d), '', d, '24 V driver']),
  ...[['IP20', 'Dry rooms, 2700 K and 4000 K. Similar strip, 1200 lm/m'], ['IP44', 'Wall cabinets 3000 K, island 2700 K'], ['IP65', 'Bathrooms 1 and 2 and toilets, 3000 K'], ['IP67', 'Showers, bathroom 3 and under the basins, 3000 K']].map(([ip, where]) => [`COB strip, ${ip}`, order(metresOf(ip)), 'm', `strip ${ip}`, `${where}, ${n(metresOf(ip))} m net`]),
  ...[['IP20', 'Kitchen, learning space, pantry ceiling and bedroom 2 hall'], ['IP44', 'Laundry, two strips side by side']].map(([ip, where]) => [`COB strip, 14.4 W/m, ${ip}`, order(metresOf(ip, true)), 'm', `strip ${ip} strong`, `${where}, ${n(metresOf(ip, true))} m net`]),
  ['Flush plasterboard profile with opal cover', order(sum(narrowLines, (c) => c.length)), 'm', 'flush profile', `All ceiling lines but the laundry and toilets, ${n(sum(narrowLines, (c) => c.length))} m net. €9.00 and €1.00 per 2 m`],
  ['The same, wide enough for two strips', order(sum(wideLines, (c) => c.length)), 'm', 'flush profile wide', `Laundry and toilets, ${n(sum(wideLines, (c) => c.length))} m net`],
  ['Fitting the profile: cut, fix and fill', Math.ceil(sum(flush, (c) => c.length)), 'm', 'flush fitting', 'By the ceiling builder, before painting'],
  ['Recessed profile with opal cover', order(sum(grooved, (c) => c.length)), 'm', 'profile recessed', `Wall cabinets, sideboard, hall shelf and pantry shelf, ${n(sum(grooved, (c) => c.length))} m net`],
  ['Cutting the grooves for it', Math.ceil(sum(grooved, (c) => c.length)), 'm', 'flush fitting', 'By the joiner'],
  ['Small profile, island and under the basins', order(sum([...existing, ...basins], (c) => c.length)), 'm', 'profile small', `${n(sum(basins, (c) => c.length))} m net for the basins. At the island, reuse what is installed where possible`],
  ['Short new cable, from light point to driver', lightCable, 'm', 'ceiling cable', `With ${n(sum(basins, (c) => c.hiddenCable))} m in the walls to the basins, 8 m to the television side, 9 m to the sensors`],
  ['Plastic boxes for the controllers, above the ceiling', above.length - damp.length, '', 'box', 'Dry rooms'],
  ['The same, IP65', damp.length, '', 'box IP65', 'Bathrooms and toilets'],
  ['Service hatches, 30 × 30 cm', hatches.length - damp.length, '', 'hatch', 'Aluminium frame, plasterboard door'],
  ['The same, moisture-resistant', damp.length, '', 'hatch damp', 'Bathrooms and toilets'],
  ['Fitting the hatches', hatches.length, '', 'hatch fitting', 'By the ceiling builder'],
  ['Double push buttons, 250 V', modules230, '', 'button module', `Insert €17.28 and ${link('https://www.elektro-wandelt.de/GIRA-329503-Wippe-2f-System-55-Reinweiss.html', 'rocker')} €4.98, two buttons each`],
  ['Frames', wiredCount, '', 'frame', ''],
  ['Wi-Fi access points', 3, '', 'access point', 'Two may be enough'],
  ['Small UPS for the network', 1, '', 'ups', ''],
  ['Raspberry Pi or similar', 1, '', 'app computer', 'Runs the Domus app'],
  ['Wire, connectors, blank plates', 1, 'set', 'sundries', ''],
]);
const fanItems = priced([
  ['Lucci Air Climate IV, 132 cm, white, no light', fans.filter((f) => f.diameter === 1.32).length, '', 'fan Climate IV 132', 'Bedrooms. Remote control included'],
  ['Lucci Air Whitehaven, 142 cm, white, no light', fans.filter((f) => f.diameter === 1.42).length, '', 'fan Whitehaven 142', 'Living room. Remote control included'],
  ['Shelly 1 Mini Gen4', fans.length, '', '1 Mini Gen4', 'One per fan'],
  ['Concrete anchors and fixings', fans.length, 'set', 'fan sundries', 'Anchors approved for ceilings. The cables are already there'],
  ['Steel support, from the concrete to the ceiling board', fans.length, '', 'fan support', 'About 48 cm high and stiff, for 30 kg'],
]);
const { hours } = prices.work;
const work = (list) => list.map(([task, quantity, each]) => ({ task, quantity, each, hours: quantity * each, total: quantity * each * prices.work['hourly rate'] }));
// Pendants and lamp for the living space and kitchen.
const pendants = circuits.find((c) => c.id === '51.4');
const styleItems = priced([
  ['Pendants, slim white, about 20 cm wide', pendants.fixtures.length, '', 'pendant', 'With 8 W dimmable bulbs, 2700 K'],
  ['Arc lamp with a white shade', 1, '', 'arc lamp', 'With a 12 W bulb, 2700 K'],
]);
const styleTasks = work([['Fit the pendants and arc lamp', 1, prices.work.hours.pendants]]);
const strips5 = outside.filter((c) => c.wattsPerMetre === 5);
const strips12 = outside.filter((c) => c.wattsPerMetre === 12);
const pool = outside.find((c) => c.id === 'E8');
const outMetres = sum([...strips5, ...strips12], (c) => c.length);
// Garden stairs: the lines as budgeted, against one sensor lamp (€22) with a box (€5) per lit step and 12 m of cable.
const stairs = outside.find((c) => c.id === 'E11');
const lit = (upper) => stairs.fixtures.filter(([a, b]) => (a[1] === b[1]) === upper).length;
const stairLines = stairs.length * ((prices.estimated['strip steps'] + prices.estimated['profile outdoor']) + prices.estimated['outdoor groove'] + prices.work.hours['outdoor strip metre'] * prices.work['hourly rate']);
const stairLamps = (k) => k * (22 + 5 + prices.work.hours['wall lamp'] * prices.work['hourly rate']) + 12 * prices.estimated['outdoor cable'];
const poolLip = 10.7; // the two wall parts; over the bench the strip sits under the bench edge
const outdoorItems = priced([
  ['Shelly Pro RGBWW PM', cabinets.length, '', 'Pro RGBWW PM', 'One per cabinet'],
  ['Shelly Dimmer Gen3', outdoorDevices.length - cabinets.length, '', 'Dimmer Gen3', 'Middle and outer pillars'],
  ['Up and down lamp, IP65, for two GU10 bulbs', lampCount, '', 'up and down lamp', `${sum(pillarLamps, (c) => c.fixtures.length)} on the pillars, ${sum(doorLamps, (c) => c.fixtures.length)} beside the terrace doors`],
  ['The same type with its own motion and darkness sensor', sensorCount, '', 'sensor lamp', 'Entrance side and short ends of the house, on the cables that are there'],
  ['GU10 LED, 6.5 W, 575 lm, 2700 K, dimmable, 120°', bulbs - narrow, '', 'GU10 wide', 'Beside the terrace doors, and downwards on the entrance side'],
  ['The same bulb, 36°', narrow, '', 'GU10 narrow', 'On the pillars, and upwards where the sky is open'],
  ['Shelly BLU Wall Switch 4', 1, '', 'BLU Wall Switch 4', ''],
  ['MEAN WELL HLG-480H-24', 2, '', 'HLG-480H-24', 'Veranda and pool cabinets'],
  ['MEAN WELL XLG-150-24', 1, '', 'XLG-150-24', 'BBQ cabinet'],
  ['MEAN WELL XLG-200-24', 1, '', 'XLG-200-24', 'West terrace cabinet'],
  ['COB strip 12 W/m, IP67', order(sum(strips12, (c) => c.length)), 'm', 'strip IP67', 'BBQ and shower'],
  ['COB strip 5 W/m, IP67', order(sum(strips5, (c) => c.length)), 'm', 'strip steps', 'Steps, garden stairs, terrace edges and shower'],
  ['Outdoor profile for a groove, opal cover', order(outMetres), 'm', 'profile outdoor', ''],
  ['Setting the profile flush in the edges', Math.ceil(outMetres), 'm', 'outdoor groove', 'By the tiler, while the steps and edges are laid'],
  ['Outdoor cabinets, IP65', cabinets.length, '', 'outdoor cabinet', ''],
  ['Short cables from the cable ends to the cabinets', 20, 'm', 'outdoor cable', 'The long cables are taken as in place'],
  ['Breakers, 30 mA RCD, surge protection', 1, 'set', 'outdoor breakers', ''],
  ['Pool strip 15 W/m, IP68, warm white', Math.ceil(pool.length), 'm', 'pool strip', 'XPRO POOL L Series, price taken as per metre'],
  ['Stone lip in the pool, fitted', Math.ceil(poolLip), 'm', 'pool lip', 'By the pool contractor, before tiling'],
  ['Aluminium mounting profile for the pool strip', Math.ceil(pool.length), 'm', 'pool profile', ''],
  ['Underwater connectors, wall seals, 4 mm² cable', 1, 'set', 'pool sundries', ''],
]);

const lightTasks = work([
  ['Site survey and checks', 1, hours.survey],
  ['Lines in the bedrooms, living room, kitchen and learning space: cable, driver, controller and strip', edge.length, hours['recess unit']],
  ['Other ceiling lines: the same', above.length - edge.length, hours['ceiling unit']],
  ['Mirror relays, and connecting the lit mirrors', mirrors.length, hours['mirror relay']],
  ['Drivers and controllers at kitchen wall cabinet, island, sideboard and hall shelving', controllers.length - above.length, hours['other unit']],
  ['Lights under the basins: cable in the wall, profile and strip', sum(basins, (c) => c.fixtures.length), hours['basin light']],
  ['Convert wired switch positions', wiredCount, hours['wired switch position']],
  ['Fit battery switches and blank plates', blu.length, hours['battery switch position']],
  ['Fit, wire and set up the motion sensors', sensors.length, hours['motion sensor']],
  ['Set up and test the Wi-Fi devices', wifi - fans.length, hours['set-up per Wi-Fi device']],
]);
const fanTasks = work([['Anchor the fans to the concrete, wire and set up', fans.length, hours.fan]]);
const outdoorTasks = work([
  ['Find and test the outdoor cables, connect the supply', 1, hours['outdoor supply']],
  ['Fit and wire the cabinets', cabinets.length, hours['outdoor cabinet']],
  ['Fit strip and profile, per metre', round(outMetres, 1), hours['outdoor strip metre']],
  ['Trace the lamp cables of the entrance side and give them a permanent supply', 1, hours['permanent supply']],
  ['Fit the up and down lamps', lampCount + sensorCount, hours['wall lamp']],
  ['Fit the pool line, with the pool empty', 1, hours['pool line']],
]);
const certificate = prices.work['electrical certificate'];
const cost = { light: budget(lightItems, lightTasks, certificate), style: budget(styleItems, styleTasks, 0), fan: budget(fanItems, fanTasks, 0), outdoor: budget(outdoorItems, outdoorTasks, certificate) };
const hundred = (v) => euro(round(v, 100));
const rangeOf = (b) => `${hundred(b.total - b.margin)} to ${hundred(b.total + b.margin)}`;
const indoorTotal = cost.light.total + cost.style.total + cost.fan.total;
const indoorMargin = cost.light.margin + cost.style.margin + cost.fan.margin;
const existingSaving = sum(existing, (c) => c.length * (prices.estimated[`strip ${c.ip}`] + prices.estimated['profile small']));

// Light level per room: lumens needed scale with the target, because the room and fittings stay the same.
const COLOURS = { 2700: ['Warm', '#ffb765'], 3000: ['Soft white', '#ffd59c'], 4000: ['Neutral white', '#fff1da'] };
const chip = (k) => `<span class="kelvin" style="background:${COLOURS[k][1]}">${k} K</span>`;
const kelvins = (list) => [...new Set(list.filter((c) => c.kelvin).map((c) => c.kelvin))].sort();
const colourOf = (id) => kelvins(circuits.filter((c) => c.room === id)).map(chip).join(' ');
// The purpose of a room decides its light colour and level.
const PURPOSES = [
  ['Rest and dressing', ['bed1', 'bed2'], 'Warm and low. Full level for dressing and cleaning, about 30% in the evening. Reading in bed: 300 lx from the bedside lamps'],
  ['Relaxing and dining', ['living'], 'Two open corners of light and lit walls, dimmed to about 25% in the evening'],
  ['Cooking and meeting', ['kitchen'], 'Warm like the living room, because they are one view. The strip under the wall cabinets is 3000 K, to see food clearly'],
  ['Study and play', ['learning'], 'Neutral and brighter, to stay alert. Add a desk lamp for 500 lx on the desk. Dim it before bedtime'],
  ['Washing and grooming', ['bath1', 'bath2', 'bath3'], 'Soft white with CRI 90 for natural skin colours. Turn on the mirror lights for shaving and make-up. At night, the strip under the basins is enough'],
  ['Laundry and storage', ['utility', 'pantry'], 'Neutral white shows stains and labels best. The pantry also has a strip under its middle shelf'],
  ['Short visits', ['wc1', 'wc2'], 'The same colour as the bathrooms. The night scene dims them to 10%'],
  ['Passing through', ['corridor', 'hall2'], 'Warm, so that it joins the living room. Motion sensors turn it on when it is dark, and dim it at night'],
];
const colourPlan = `<svg class="plan" viewBox="${house.plan.indoor.join(' ')}" role="img" aria-label="Floor plan with the light colour and target of each room">${rooms.map((r) => {
  const general = circuits.find((c) => c.room === r.id && c.general);
  const [x, y] = r.id === 'corridor' ? [520, 632] : r.id === 'pantry' ? [1245, 706] : r.id === 'kitchen' ? [1078, 740] : r.id === 'living' ? [1010, 540] : [0, 1].map((k) => (Math.min(...r.outline.map((p) => p[k])) + Math.max(...r.outline.map((p) => p[k]))) / 2);
  const wide = Math.max(...r.outline.map((p) => p[0])) - Math.min(...r.outline.map((p) => p[0]));
  const words = wide < 110 && r.name.includes(' ') ? r.name.split(/ (?=\S+$)/) : [r.name];
  return `<polygon points="${r.outline.map((p) => p.join(',')).join(' ')}" style="fill:${COLOURS[general.kelvin][1]}"/><text class="tone" x="${x}" y="${y - 6 * words.length}">${words.map((w, i) => `<tspan x="${x}" dy="${i ? 13 : 0}">${w}</tspan>`).join('')}<tspan class="big" x="${x}" dy="16">${r.target} lx</tspan></text>`;
}).join('')}</svg>`;
const lightRows = suites.map((s) => {
  const installed = s.lumens;
  const { lux, lowest } = light[s.r.id];
  const full = allLight[s.r.id].lux;
  const { target } = s.r;
  const need = (installed * target) / lux;
  const extra = [...existing, ...mirrors].some((c) => c.room === s.r.id) || s.r.id === 'living';
  const ok = lux >= target ? target / lux > 0.97 ? 'Yes' : `Yes. Dim to about ${round((target / lux) * 100, 5)}%` : extra && full >= target ? 'Yes, with the wall light and lamp on' : lux >= target * 0.9 ? 'Close enough' : 'No';
  if (ok === 'No') throw new Error(`${s.r.name} is too dark`);
  return [s.r.name, colourOf(s.r.id), `${target} lx`, `${round(need, 50)} lm`, `${round(installed, 50)} lm`, `${round(lux, 5)} lx`, `${round(lowest, 5)} lx`, extra ? `${round(full, 5)} lx` : '', ok];
});

// Photos, renders (tools/render-rooms.py) and the numbered parts of the ceiling box.
const PRODUCTS = [
  ['cob-strip', 'COB LED strip, 24 V', `${n(sum(linear, stripOf))} m in the house. 12 W/m, or 14.4 W/m where more light is needed. Example: Ledtek, 12 W/m, CRI 90, 1248 lm/m in 3000 K, the version in the photo`],
  ['flush-profile', 'Flush plasterboard profile', `${n(sum(flush, (c) => c.length))} m, for all ceiling lines. The laundry and toilets need a wider one. The wings disappear under the filler. Example: Cubalux 160058`],
  ['plus-rgbw-pm', 'Shelly Plus RGBW PM', `Dims the strips. ${count('Plus RGBW PM')} pieces, 42 × 37 × 12 mm`],
  ['pro-rgbww-pm', 'Shelly Pro RGBWW PM', `Dims the island strip. ${count('Pro RGBWW PM')} piece, and ${cabinets.length} more outdoors`],
  ['xlg-75-24', 'MEAN WELL XLG driver, 24 V', `${drivers('XLG-75-24')} × XLG-75 (photo, 140 mm long), ${drivers('XLG-150-24')} × XLG-150 (180 mm) and ${drivers('XLG-200-24')} × XLG-200 (199 mm)`],
  ['1-mini-gen4', 'Shelly 1 Mini Gen4', `Switches a ceiling fan or the mirror lights of a bathroom. ${count('1 Mini Gen4')} pieces`],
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
  ['Living, dining and kitchen', 'lead', [
    ['living', 'Living and dining in the evening', 'The ceiling is flat, and the lines of warm light lie flush in it as two open corners that face each other. Here is the first one: along the sliding doors (A.52.2) and in front of the green television wall (A.52.6). The thin dark lines beside it are the air slot of the air conditioning. There is a glow under the sideboard (A.52.7). The arc lamp (L1) hangs over the dining table, and the fans are over the sofa (F4) and the dining table (F5).'],
    ['dining', 'Dining, kitchen and both entrances', 'The second corner (A.52.3) runs beside the dining table and towards the island. The kitchen repeats the same shape around its pendants. Behind are the pairs of short lines at the main entrance (A.52.1) and the pool-side entrance (A.53.9). The walnut hall shelving has its own light under the top shelf (A.52.8).'],
    ['kitchen', 'Kitchen', 'Two open corners surround the three pendants (A.51.4) over the island: the window side (A.51.1) with the cabinet side (A.51.6), and the living room side (A.51.7), which turns towards the entrance and stops before the air slot. There is a strip under the wall cabinets (A.51.5) and none at the window. The island strip (A.51.3) is under the top.'],
  ]],
  ['Entrances', 'pair', [
    ['entry', 'Main entrance', 'Two short lines (A.52.1), 1.2 m each and slightly offset, lead in from the front door. They have their own button beside the door.'],
    ['hall', 'Pool-side entrance and bathroom 3', 'The same two lines (A.53.9) mark the second entrance, between the pool-side door on the right and the door of bathroom 3 on the left. They have their own button and motion sensor. The corridor line (A.53.1) ends where the corridor ends.'],
  ]],
  ['Bedrooms and learning space', 'lead', [
    ['bedroom', 'Bedroom 2', 'Three separate flush lines of warm light (2700 K) switch one by one: 50 cm from the sliding doors (A.56.1), 50 cm in front of the wardrobe (A.56.7), and 50 cm from the dressing table wall (A.56.8). The wall with the mural has none. The fan (F2) hangs over the end of the bed, on the middle line of the room. Air comes out of the slot at the sliding doors and goes back through the slot at the bathroom wall. Bedroom 1 mirrors this room.'],
    ['wardrobe', 'Bedroom 2: wardrobe and door', 'The lines do not touch: about 70 cm of plain ceiling is left between them at each corner. The wardrobe line (A.56.7) lights the doors and the clothes behind them. The wardrobe is 65 cm deep and 3.2 m long. It starts 30 cm from the sliding door wall, for the air slot and a curtain, and ends before the light switch beside the room door.'],
    ['learning', 'Learning space', 'Two open corners of neutral white light (4000 K): along the window (A.54.1) and the palm wall (A.54.3), and opposite them along the glass wall (A.54.4). Each of the three has its own button, so you can use one, two or all three. Here all three are on. The air slots of the air conditioning lie between the lines and the walls.'],
  ]],
  ['Bathrooms', 'lead', [
    ['bathroom', 'Bathroom 2', 'Two open corners of light (A.56.4), flush with the closed ceiling, are used instead of spots. There is no skylight. Both round mirrors have LED built in (A.56.3). The shower line (A.56.5) is behind the half-height wall, which carries clear glass up to the ceiling. Bathroom 1 mirrors this room.'],
    ['night', 'Bathroom 2 at night', 'Only the strip under the two basins is on (A.56.9). It lights the floor softly, so that you do not need the ceiling light at night. It has its own button and dimmer. Bathrooms 1 and 3 have the same.'],
    ['bathroom3', 'Bathroom 3', 'A rectangular frame of light (A.53.4), flush with the ceiling, reaches over the shower screen. The round mirror has LED built in (A.53.8), and there is a night light under the basin (A.53.11).'],
  ]],
];
const OUTDOOR_RENDERS = [
  ['House from the pool', 'one', [
    ['pool', 'House from the pool', 'The pool line (E8) leads. Steps (E3 and E4) and the veranda seat (E7) stay faint. The lamps on the front of the pillars (E1 and E2) draw narrow beams up and down, and those beside the doors light the veranda behind.'],
  ]],
  ['Veranda and pool deck', 'pair', [
    ['terrace', 'Living veranda and main steps', 'The lamps are only where the cables are: on the front of the pillars (E1 and E2) and on each side of the sliding door (A.52.4). There is no light in the veranda ceiling. Strips under every second step edge (E3) are dimmed to a trace.'],
    ['deck', 'Pool deck from the west terrace', 'From the house the pool reads as a sheet of lit water, because the strip is hidden under the stone lip. The line under the veranda seat (E7) is at the right. The thin lines in the floor are the two rain channels, under covers of the same tile.'],
  ]],
  ['Entrance side and garden stairs', 'pair', [
    ['front', 'Entrance side', 'The lamps are only where the cables are: four on the laundry terrace, two in the entrance recess, two beside the kitchen window and one at toilet 2 and at each bathroom. Each has its own motion sensor, and here all are on. Stone walls and beams follow your site photos. The concrete driveway, the earth-coloured rock, and the planters with solar spots are the ones in the entrance document.'],
    ['west', 'West terrace and garden stairs', 'A faint line at the foot of the glass railing (E10) marks the edge of the terrace. Every second step of the garden stairs is lit (E11), on both flights down to the plant room. The lower flight is seen from above here, so only the glow of its lights shows. The concrete box beside the pool is empty. The dark pergola at bedroom 1 is in the building document.'],
  ]],
];
// The entrance side, with the openings of the model.
const entrancePlan = (() => {
  const wall = 'M119 670 V837.7 H351 V767.7 H822 V837.7 H843 V790 M945 790 V837.7 H1526 V670';
  const openings = [[162, 181], [290, 308], [1021, 1116], [1259, 1277], [1336, 1354], [1463, 1481]].map((x) => [...x, 834]).concat([[376, 397], [494, 540], [568, 587], [613, 634], [737, 757]].map((x) => [...x, 764]), [[843, 945, 788]]);
  const names = [[235, 800, 'Bathroom 1'], [586, 748, 'Laundry'], [775, 748, 'Bathroom 3'], [378, 748, 'Toilet 1'], [1068, 800, 'Kitchen'], [1250, 800, 'Toilet 2'], [1425, 800, 'Bathroom 2'], [894, 765, 'Entrance'], [586, 812, 'Open laundry terrace'], [820, 893, 'Path']];
  const lamp = ([x, y, dx, dy]) => `<circle class="fresh" cx="${x + 7 * dx}" cy="${y + 8 * dy}" r="8"/>`;
  return `<svg class="plan entrance" viewBox="65 662 1515 288" role="img" aria-label="Plan of the sensor lamps on the entrance side, the laundry terrace and the short ends of the house"><path class="shell" d="${wall}"/>${openings.map(([a, b, y]) => `<path class="gap" d="M${a} ${y + 3.7} H${b}"/>`).join('')}<path class="gap" d="M119 696 V724 M1526 696 V724"/><path class="beam" d="M351 831 H822 M467 772 V831 M716 772 V831"/>${[309, 687, 1065, 1443].map((x) => `<rect class="patio" x="${x - 42.5}" y="930" width="85" height="14"/>`).join('')}<path class="fence" d="M85 948 H1560"/>${names.map(([x, y, t]) => `<text x="${x}" y="${y}">${t}</text>`).join('')}<text x="820" y="924">Four long planters in front of the rock</text>${sensorLamps.flatMap((x) => x.fixtures).map(lamp).join('')}<circle class="old" cx="894" cy="796" r="7"/></svg>`;
})();
// One evening picture per flight, with its circuit.
const STAIRS = [
  ['main', 'E3', 'Main steps', 'living veranda to pool deck'],
  ['west', 'E4', 'West terrace steps', 'west terrace to pool deck'],
  ['small', 'E5', 'Small stairs, bedroom 2', 'bedroom 2 terrace to pool deck'],
  ['upper', 'E11', 'Garden stairs, upper flight', 'west side to the landing'],
  ['lower', 'E11', 'Garden stairs, lower flight', 'landing to the plant room', 1],
].map(([file, id, name, where, flight = 0]) => {
  const all = house.circuits.find((c) => c.id === id).flights[flight];
  return { file, id, name, where, all, lit: Math.ceil(all / 2) }; // the test checks this against the drawn lines
});
// Renders in groups, one page each. In a 'lead' group the first is large and the details are small beside it.
const figures = (groups, note) => groups.map(([title, layout, list], g) => `<h2 class="page">${title}</h2>
<div class="views ${layout}">${list.map(([file, name, text], i) => `<figure class="render"><img src="images/render-${file}.jpg" alt="Computer render in the evening: ${name.toLowerCase()}"><figcaption>${name === title ? '' : `<strong>${name}</strong>`}${text}${g || i ? '' : `<span class="meta">${note}</span>`}</figcaption></figure>`).join('')}</div>`).join('\n');
const BOX_PARTS = [
  ['Existing light point', 'The 230 V cable comes out of the concrete here'],
  ['Driver', 'MEAN WELL XLG, 230 V to 24 V, screwed to the concrete'],
  ['Controller', 'Shelly Plus RGBW PM in a plastic box, shown with the lid off'],
  ['Hatch', '30 × 30 cm. Its door is plasterboard and is painted with the ceiling'],
  ['LED line', 'Flush with the board, fed with 24 V from above'],
];
const BOX_POINTS = [[0.66, 0.10], [0.545, 0.245], [0.37, 0.245], [0.80, 0.47], [0.35, 0.935]];
const boxPicture = `<svg class="box" viewBox="0 0 144 90" role="img" aria-label="View up through an open service hatch, with numbered parts"><image href="images/render-box.jpg" width="144" height="90"/>${BOX_POINTS.map(([x, y], i) => `<circle cx="${x * 144}" cy="${y * 90}" r="4.2"/><text x="${x * 144}" y="${y * 90 + 1.7}">${i + 1}</text>`).join('')}</svg>`;

const driverTable = (units, lights) => table(['Unit', 'Location', 'Shelly', 'Driver', 'Outputs', 'Load', 'Driver used', 'Current per output', 'Limit per output'], units.map((d) => {
  const list = lights.filter((c) => c.device === d.id).sort((a, b) => a.channels[0] - b.channels[0]);
  const w = sum(list, watts);
  return [`<strong>${d.id}</strong>`, d.location, d.model, d.driver, list.map((c) => `O${c.channels.map((x) => x + 1).join('+')}: ${circuitLabel(c.id)}`).join(', '), `${n(w)} W`, `${Math.round((w / DRIVER_W[d.driver]) * 100)}%`, list.map((c) => `${n(watts(c) / 24 / c.channels.length)} A`).join(', '), `${RATING[d.model].ch} A`];
}), 'tight dense');
const OUTDOOR_TEXT = {
  E1: 'One up and down lamp on the front of each of the four middle pillars, with narrow beams along the pillar',
  E2: 'The same on the four outer pillars, in front of the bedroom terraces',
  E3: 'Under every second step, 3 of 6, from the living veranda to the pool deck',
  E4: 'Under every second step, 3 of 6, from the west terrace to the pool deck',
  E5: 'Under every second step, 3 of 6, on the small stairs at bedroom 2',
  E6: 'In a groove under the shelf above the BBQ worktop',
  E7: 'In a groove under the front edge of the veranda seat, as a faint line',
  E8: 'Under water, in one straight line along the house side of the pool and under the bench edge',
  E10: 'In a groove at the foot of the glass railing, along two sides of the west terrace',
  E11: `Under every second step from the west side down to the plant room: ${lit(true)} on the upper flight and ${lit(false)} of 15 on the lower one`,
  E12: 'In a groove under the cap of the outdoor shower wall',
};
// Largest differences from the independent ray-tracing check, in percent.
const CHECK = [1, 15];
// Cross-section of a bedroom from the headboard wall to the wardrobe, in centimetres: 1 unit = 1 cm.
const BED_MOVE = 68; // 32 units of the plan
const edgeSection = `<svg class="section" viewBox="-12 -72 470 400" role="img" aria-label="Section through a bedroom with the flush line in front of the wardrobe, and the fan over the end of the bed on a steel support above the ceiling">
<path class="slab" d="M-12,-66 H458 V-50 H-12 z M-12,-50 H0 V300 H-12 z M-12,300 H458 V312 H-12 z"/><path class="board" d="M413,0 H458 V300 H413 z"/><path class="plaster" d="M0,-1.6 H458 V0 H0 z"/><path class="wire" d="M211,-49 V-3 M221,-49 V-3 M202,-49 H230 M205,-3 H227"/>
<path class="glow" d="M363.5,0 L413,45 V300 H60 L0,60 z"/><path class="lamp" d="M362,-1.6 h3 v1.6 h-3 z"/><path class="boxy" d="M256,-50 h18 v3.4 h-18 z M280,-50 h9 v4 h-9 z"/><path class="wire" d="M289,-48 C320,-46 350,-18 363,-2"/>
<rect class="hub" x="209" y="0" width="14" height="20" rx="2"/><path class="blade" d="M150,20 L209,18 L209,23 z M282,20 L223,18 L223,23 z"/>
<path class="plaster" d="M6,244 H205 V282 H6 z M0,195 H9 V282 H0 z"/>
<g class="lab mid"><path d="M361,3 L336,34 M265,-46 L262,-36 M363.5,66 H413 M363.5,60 V72 M413,60 V72"/><text x="330" y="46" text-anchor="middle">Flush line</text><text x="388" y="84" text-anchor="middle">50 cm</text><text x="262" y="-24" text-anchor="middle">Driver</text><text x="196" y="42" text-anchor="middle">Fan on a steel support</text><path d="M268,24 V300 M262,24 H274 M262,300 H274"/><text x="278" y="170">about 2.8 m</text><text x="438" y="160" text-anchor="middle" transform="rotate(-90 438 160)" style="fill:#fff">Wardrobe</text><text x="105" y="268" text-anchor="middle">Bed</text><text x="40" y="-54" text-anchor="middle">Concrete</text><text x="120" y="-21" text-anchor="middle">50 cm space</text></g></svg>`;

// The profile in the board, 4 units to the millimetre, room side down.
const detail = `<svg class="section" viewBox="0 0 400 150" role="img" aria-label="Section through the flush profile in the plasterboard">
<path class="slab" d="M20,8 H150 V24 H20 z"/><path class="plaster" d="M0,40 H168 V90 H0 z M232,40 H400 V90 H232 z"/><path class="plaster" d="M0,90 H169 V104 H0 z M231,90 H400 V104 H231 z" opacity=".5"/>
<path class="boxy" d="M90,90 h80 v-37 h60 v37 h80 v4 h-80 v10 h-4 v-46 h-52 v46 h-4 v-10 h-80 z"/><path class="lamp" d="M178,58 h44 v5 h-44 z"/><path class="glow" d="M174,63 h52 v41 h-52 z M174,104 L120,146 H280 L226,104 z"/>
<g class="lab big"><text x="28" y="21">Steel channel</text><text x="12" y="70">Board 12.5 mm</text><text x="12" y="120">Filler over the wing</text><text x="250" y="70">Slot 16 mm</text><text x="236" y="34">LED strip</text><path d="M234,36 L212,58"/><text x="286" y="124">Opal cover, 15 mm</text><path d="M284,120 L222,102"/></g></svg>`;

// Ceiling plan of the living room.
// Setting-out: distance from each line to the walls of its room, looking along the plan.
const SIDES = [['Left', -1, 0], ['Right', 1, 0], ['Terrace side', 0, -1], ['Back', 0, 1]];
const OPEN = { 51.1: ['Left', 'Terrace side'], 51.6: ['Left', 'Terrace side'], 51.7: ['Left', 'Terrace side'], 52.1: ['Terrace side'], 52.2: ['Back'], 52.3: ['Back'], 52.6: ['Back'], 53.1: ['Right'], 53.9: ['Right'] };
const LINES = ['52.2', '52.6', '52.3', '52.1', '51.1', '51.6', '51.7', '54.1', '54.3', '54.4', '55.1', '55.7', '55.8', '56.1', '56.7', '56.8', '53.1', '53.9', '53.2', '53.3', '53.5', '55.4', '55.5', '56.4', '56.5', '53.4', '55.6', '56.6'];
if (LINES.toSorted().join() !== flush.map((c) => c.id).sort().join()) throw new Error('The setting-out table does not list every flush line');
const setting = LINES.map((id) => circuits.find((c) => c.id === id)).flatMap((c) => c.fixtures.map((f, i) => {
  const { outline, name } = room(c.room);
  const [x0, x1, y0, y1] = [0, 1].flatMap((k) => [Math.min(...f.map((p) => p[k])), Math.max(...f.map((p) => p[k]))]);
  const gap = ([side, dx, dy]) => {
    if (OPEN[c.id]?.includes(side)) return 'open';
    // From both ends and the middle of that side to the nearest wall in that direction.
    const hits = [0, 0.5, 1].flatMap((k) => {
      const [px, py] = [dx < 0 ? x0 : dx > 0 ? x1 : x0 + (x1 - x0) * k, dy < 0 ? y0 : dy > 0 ? y1 : y0 + (y1 - y0) * k];
      return outline.map((a, m) => [a, outline[(m + 1) % outline.length]]).flatMap(([[ax, ay], [bx, by]]) => {
        if (dx && ax === bx && (ax - px) * dx >= 0 && (py - ay) * (py - by) <= 0) return [Math.abs(ax - px)];
        return dy && ay === by && (ay - py) * dy >= 0 && (px - ax) * (px - bx) <= 0 ? [Math.abs(ay - py)] : [];
      });
    });
    return `${n(Math.min(...hits) * house.plan.metresPerUnit, 2)} m`;
  };
  const [w, h] = [x1 - x0, y1 - y0].map((v) => n(v * house.plan.metresPerUnit, 2));
  // A corner is named by the walls it is nearest to.
  const at = f.length === 3 && [f[1][1] === y0 ? 'terrace' : 'back', f[1][0] === x0 ? 'left' : 'right'].join(' ');
  const shape = f.length === 5 ? `Frame, ${w} × ${h} m` : at ? `Corner, ${w} × ${h} m, at the ${at}` : `Line, ${n(Math.max(w, h), 2)} m, ${w > h ? 'left to right' : 'terrace to back'}`;
  return [`<strong>${name}</strong> A.${c.id}${c.fixtures.length > 1 ? ` (${i + 1})` : ''}`, shape, ...SIDES.map(gap)];
}));
const square = ([x, y]) => `<rect class="hatch" x="${x - 7}" y="${y - 7}" width="14" height="14"/>`;
const flushPlan = planSvg({ ...house, rooms, circuits: [...flush, ...fans] }, { extra: airUnits.map((u) => [u.box, ...u.returns, ...u.hatches].map(([x0, y0, x1, y1], i) => `<rect class="hatch air${i ? '' : ' unit'}" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>`).join('') + u.slots.map(([x0, y0, x1, y1]) => `<path class="airslot" d="M${x0} ${y0} L${x1} ${y1}"/>`).join('')).join('') + idLabels([...flush, ...fans]) + hatches.map((d) => square(d.hatch)).join('') + sensors.map(({ at }) => `<circle class="sensor" cx="${at[0]}" cy="${at[1]}" r="5"/>`).join(''), view: house.plan.indoor });

// Section through the pantry, 1 unit to the centimetre, looking at the back wall. Light on the goods, from a separate calculation with solid shelves:
// [height of the shelf in cm, lux from the square alone, with the strip, with the strip and a person in front].
const SHELVES = [[170, 125, 125, 125], [130, 65, 65, 65], [90, 40, 550, 475], [50, 25, 160, 75], [10, 15, 105, 45]];
const pantrySection = `<svg class="section" viewBox="-14 -40 206 362" role="img" aria-label="Section through the pantry: shelves on both sides, the square of light on the ceiling, and a strip under the middle shelf that also lights the lower shelves across the room">
<path class="plaster" d="M-8,-2 H186 V0 H-8 z M-8,0 H0 V305 H-8 z M178,0 H186 V305 H178 z"/><path class="slab" d="M-8,305 H186 V313 H-8 z"/>
<path class="glow" d="M49,0 L20,95 H78 z M129,0 L100,95 H158 z"/><path class="glow" d="M34,178 L143,215 V296 L34,296 z" style="opacity:.55"/><path class="glow" d="M144,178 L35,215 V296 L144,296 z" style="opacity:.55"/>
${[10, 50, 90, 130, 170, 210].flatMap((h) => [0, 143].map((x) => `<rect class="boxy" x="${x}" y="${305 - h}" width="35" height="2.4"/>`)).join('')}
<path class="lamp" d="M46,-1.4 h6 v1.6 h-6 z M126,-1.4 h6 v1.6 h-6 z M31,177.6 h4 v2 h-4 z M143,177.6 h4 v2 h-4 z"/>
<g class="lab mid"><text x="89" y="-10" text-anchor="middle">Square on the ceiling</text><text x="89" y="150" text-anchor="middle">Strip under the</text><text x="89" y="163" text-anchor="middle">middle shelf</text><path d="M62,166 L38,177 M116,166 L140,177 M60,176 V304 M55,176 H65 M55,304 H65"/><text x="68" y="272">1.30 m</text></g></svg>`;
// Wiring of a motion sensor: everything runs on the 24 V of the light line.
const sensorWiring = `<svg class="section" viewBox="0 0 420 176" role="img" aria-label="Wiring: driver, controller, relay and sensor on the same 24 V">
<path class="wire" style="stroke:#1d2630;fill:none;stroke-width:2" d="M70,28 H395 M70,150 H395 M150,28 V52 M150,112 V150 M385,28 V52 M385,112 V150 M345,82 H318 M290,112 V150 M190,70 H222 M222,96 H206 V150"/>
<rect style="fill:#cfe1f5;stroke:#1d2630;stroke-width:1.5" x="6" y="18" width="64" height="142" rx="3"/><rect style="fill:#cfe1f5;stroke:#1d2630;stroke-width:1.5" x="110" y="52" width="80" height="60" rx="3"/><rect style="fill:#cfe1f5;stroke:#1d2630;stroke-width:1.5" x="222" y="52" width="96" height="60" rx="3"/><rect style="fill:#cfe1f5;stroke:#1d2630;stroke-width:1.5" x="345" y="52" width="68" height="60" rx="3"/>
<g class="lab big"><text x="38" y="84" text-anchor="middle">Driver</text><text x="38" y="100" text-anchor="middle">24 V</text><text x="150" y="78" text-anchor="middle">Shelly</text><text x="150" y="94" text-anchor="middle">controller</text><text x="270" y="78" text-anchor="middle">Relay</text><text x="270" y="94" text-anchor="middle">contact | coil</text><text x="379" y="86" text-anchor="middle">Sensor</text><text x="80" y="22">+</text><text x="80" y="167">−</text><text x="196" y="64">I1</text></g></svg>`;

const bathPlan = planSvg({ ...house, rooms, circuits }, { extra: idLabels(circuits) + feeds, view: [128, 655, 212, 172] });
const livingPlan = planSvg({ ...house, rooms, circuits }, { extra: idLabels(circuits) + feeds, view: [826, 398, 356, 274] });

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Lighting specification</title>
<style>${STYLE}
.plan .step { stroke: #7d8a97; } .plan .patio.open { fill: none; stroke: #8a97a5; stroke-width: 1.5; }
.views { display: grid; gap: 4mm 9mm; align-items: start; } .views.lead { grid-template-columns: 178mm 1fr; } .lead figure:first-child { grid-row: 1 / span 2; } .views.pair { grid-template-columns: 1fr 1fr; }
.views figcaption { font-size: 9pt; line-height: 1.35; } .views strong { display: block; font-size: 10pt; } .views.lead figure:not(:first-child) figcaption { font-size: 8.4pt; margin-top: 3pt; } .views .meta { display: block; margin-top: 4pt; }
.products.stairs { gap: 5mm 8mm; } .products.stairs img { height: auto; } .stairs table { margin: 0; }
.plan.entrance text { font-size: 17px; fill: #1d2630; text-anchor: middle; } .plan.entrance .shell { fill: none; stroke: #8a97a5; stroke-width: 7; } .plan.entrance .gap { stroke: #bcdde6; stroke-width: 4; } .plan.entrance .fence { stroke: #c8a56e; stroke-width: 4; } .plan.entrance .beam { fill: none; stroke: #8a97a5; stroke-width: 2; stroke-dasharray: 9 7;} .plan.entrance .fresh { fill: #d9480f; } .plan.entrance .old { fill: #1d2630; } .packed td { padding-top: .5pt; padding-bottom: .5pt; } .boxed.pantry { grid-template-columns: 62mm 1fr; } .plan .sensor { fill: #0b7285; stroke: #fff; stroke-width: 1.5; } .hatchview { margin-bottom: 3mm; } .hatchview .box { width: 82%; } .plan .hatch { fill: #fff; stroke: #1d2630; stroke-width: 2.5; } .plan .hatch.air { fill: none; stroke: #257de0; stroke-dasharray: 5 4; } .plan .hatch.unit { fill: #cfe1f5; fill-opacity: .55; stroke-dasharray: none; } .plan .airslot { fill: none; stroke: #257de0; stroke-width: 5; }</style></head><body>
<h1>Lighting specification</h1>
<p class="meta">Ground floor, veranda and pool area. Based on electrical drawing ΗΛ02 (2022), the architect’s drawings (January 2026) and your SketchUp model (December 2026), which decides where they differ. For pricing and for the electrical engineer’s review.</p>

<h2>What changes</h2>
<ul style="margin-bottom:4pt">
<li>${n(sum(suites, (s) => s.metres))} m of COB linear LED and three pendants, instead of the ${totalSpots} spots and ${totalCeiling} ceiling lights on the drawing.</li>
<li><strong>Light for the purpose of each room.</strong> Warm where you rest, neutral white where you study and work. It works from wall buttons and the Domus web app, without a cloud account.</li>
<li><strong>All ceilings are flat, and every line of light is flush.</strong> Only a 15 mm line of light shows. The bathrooms have no skylights, and their mirrors have LED built in.</li>
<li><strong>Every line has its own button and dimmer.</strong> In the bedrooms, living room, kitchen and learning space, use one line, two or all three. In bathrooms 1 and 2, the ceiling light, the shower line and the light under the basins are separate.</li>
<li><strong>Motion sensors</strong> in the corridor, bedroom 2 hall and pantry, and in the lamps of the entrance side.</li>
<li><strong>Four Lucci Air fans without lights:</strong> two in the living room and one in each bedroom, hung from the concrete.</li>
<li><strong>No boxes show in the rooms.</strong> Drivers and controllers sit above the ceiling, behind ${hatches.length} small hatches and the openings of the air conditioners.</li>
</ul>
${table(['Function', 'Recommended product', 'Quantity'], [
  ['Light source', 'COB LED strip, 24 V, mostly 12 W/m, CRI 90, in 2700 K, 3000 K or 4000 K by room', `${n(sum(linear, stripOf))} m`],
  ['Dimming', 'Shelly Plus RGBW PM (4 A per channel). Shelly Pro RGBWW PM for the island, which takes 4.1 A', `${count('Plus RGBW PM')} + ${count('Pro RGBWW PM')}`],
  ['24 V drivers', 'MEAN WELL XLG-75-24, XLG-150-24 and XLG-200-24', `${drivers('XLG-75-24')} + ${drivers('XLG-150-24')} + ${drivers('XLG-200-24')}`],
  ['Pendants and lamp', '3 pendants on a Shelly Dimmer Gen3 and an arc lamp on a Shelly Plug S Gen3', sum(lampsIn, (c) => c.fixtures.length)],
  ['Ceiling fans', 'Lucci Air, no lights: 2 Whitehaven 142 cm and 2 Climate IV 132 cm. Shelly 1 Mini Gen4 for on and off', fans.length],
  ['Outside lamps', 'Up and down, where the cables are. Dimmable on the pool side, with motion sensors on the entrance side', lampCount + sensorCount],
  ['Wall buttons', '250 V push buttons with a Shelly i4 Gen4 next to a socket. Battery-powered Shelly BLU Wall Switch 4 elsewhere', `${i4.length} + ${blu.length}`],
], 'tight')}
<p class="note"><strong>Indoor budget: about ${hundred(indoorTotal)} including VAT and installation</strong>, of which ${hundred(cost.fan.total)} is for the fans and ${hundred(cost.style.total)} for the pendants and arc lamp. Likely range ${hundred(indoorTotal - indoorMargin)} to ${hundred(indoorTotal + indoorMargin)}. The outdoor proposal adds about ${hundred(cost.outdoor.total)}. The tiling has its own specification.</p>

<h2 class="page">Indoor layout</h2>
${drawing}
<p class="key"><b style="background:#d9480f"></b>New linear LED<b style="background:#3d7fb8"></b>LED strip already drawn<b class="dot" style="background:#1d2630"></b>Existing light point<b style="background:#7a3e9d"></b>Ceiling fan<b style="background:#5b6b7c"></b>Outside wall light<b class="dot" style="background:#d9480f"></b>Pendant, lamp or lit mirror</p>
<p class="meta">Schematic, not for setting out. Numbers are circuit numbers without the “A.” prefix. 51.4 to 51.7, 52.6 to 52.8, 53.7 to 53.9, 53.11, 54.3, 54.4, 55.5 to 55.9 and 56.5 to 56.9 are new names, for new lights or for parts of the original circuits. F1, F2, F4 and F5 are the fans. L1 is the plug-in arc lamp.</p>

${figures(RENDERS, 'These are computer renders, not photos. Tiles follow your SketchUp model, and furniture your interior design images. Brightness is approximate. The living and dining views are dimmed for the evening.')}

<h2 class="page">Light for each purpose</h2>
${colourPlan}
<p class="key"><b class="dot" style="background:#ffb765"></b>2700 K, warm: rest, meals and moving around<b class="dot" style="background:#ffd59c"></b>3000 K, soft white: washing and grooming<b class="dot" style="background:#fff1da;outline:.5pt solid #8a97a5"></b>4000 K, neutral white: study and work</p>
<p class="meta">Colour and target level of the general light. Real light is much less coloured than these tints.</p>
${table(['Purpose', 'Rooms', 'Colour', 'Target', 'Why, and what to add'], PURPOSES.map(([purpose, ids, why]) => [`<strong>${purpose}</strong>`, ids.map((id) => room(id).name).join(', '), colourOf(ids[0]), [...new Set(ids.map((id) => `${room(id).target} lx`))].join(', '), why]), 'tight dense')}

<h2 class="page">Light needed in each room</h2>
${table(['Room', 'Colour', 'Target', 'Light needed', 'Light installed', 'Average level', 'Lowest point', 'With all lights in the room', 'Target met?'], lightRows, 'tight')}
<div class="cols"><div><h3>Targets</h3>
<p>These are design choices for general light. Published advice for homes varies a lot, and no legal minimum for homes was found. Reading, cooking and desk work need more light on the task itself:</p>
<ul>
<li><strong>Kitchen worktop:</strong> 300 to 500 lx is advised. The strip under the wall cabinets, 0.55 m above the worktop, gives about ${round((12 * ASSUMED.lumensPerWatt * ASSUMED.cover * ASSUMED.maintenance) / (2 * 0.55), 50)} lx directly below. The worktop at the window has no strip, so work there gets about ${windowLux} lx from the ceiling lines and pendants, less when you stand in front of it. Do the fine work at the island. Leave the cable for A.51.2 capped behind the wall, so that a light can be added later.</li>
<li><strong>Desks in the bedrooms and learning space:</strong> add a desk lamp to reach 500 lx.</li>
<li><strong>Colour and output:</strong> the same output is assumed for all colours, although 2700 K usually gives a little less.</li>
</ul></div>
<div><h3>Method</h3>
<p>Direct light is added up from every 10 cm of strip at points 15 cm apart, at table height (floor level in the corridor and hall). Light reflected from the surfaces is added as an even amount. Assumed: ${ASSUMED.lumensPerWatt} lm/W, ${ASSUMED.cover * 100}% through the cover, ${ASSUMED.maintenance * 100}% left after ageing and dust, reflectance ${ASSUMED.reflect.ceiling * 100}% ceiling, ${ASSUMED.reflect.wall * 100}% walls and ${ASSUMED.reflect.floor * 100}% floor, no furniture. Share of light that reaches the room: from a pendant ${ASSUMED.dome * 100}% and from a lampshade ${ASSUMED.shade * 100}%. Light near the floor is not counted. A lit mirror gives 2,000 lm.</p>
<p>An earlier ray-tracing check of ceiling lights gave results ${CHECK[0]}% lower to ${CHECK[1]}% higher. The open corners, frames and mirrors were not checked, so test them on site. The lumens are at the cover, when new.</p></div></div>

<h2 class="page">Every line on its own button</h2>
${table(['Room', 'Line', 'Length', 'Average level alone', 'All together', 'Switch with a button for each'], SEPARATE.map(([id, ids, where]) => {
  const list = ids.map((x) => circuits.find((c) => c.id === x));
  const each = (f) => list.map(f).join('<br>');
  return [`<strong>${room(id).name}</strong>`, each((c) => `A.${c.id} ${c.name}`), each((c) => `${n(c.length)} m`), each((c) => `${linesLux(id, c.id)} lx`), `${linesLux(id, ...ids)} lx`, where];
}), 'tight')}
<p class="meta">Each line has its own output on the controller, so the app can also dim it on its own. The other switches in these rooms work all lines together. The level in the bathrooms is without the mirrors, and in the living room and kitchen without the light that comes in from the other lines.</p>
<div class="boxed"><div>${edgeSection}
<p class="meta">Bedroom, from the bed to the wardrobe.</p></div><div>
<h3>Bedrooms: three warm, flush lines</h3>
<ul>
<li>They run 50 cm from the sliding doors, 50 cm in front of the wardrobe and 50 cm from the dressing table wall, and do not touch. The mural wall has none.</li>
<li><strong>Wardrobe:</strong> at most 65 cm deep and about 3.2 m long. It starts 30 cm from the sliding door wall, where the air slot is, and ends before the light switch beside the room door. There is no television. The sockets drawn on that wall are behind the wardrobe, so close them or use one for a light inside.</li>
<li><strong>Bed:</strong> it moves ${BED_MOVE} cm away from the sliding doors, so it stands in the middle of the room, 1.35 m from each side wall. </li>
<li><strong>Fan:</strong> over the end of the bed and not over the pillows, 2.16 m from the mural wall. Its cable is already there. Check that it reaches, because the fan is about 0.9 m from the light point on the electrical plan. Keep the air duct behind it at least 30 cm from the steel support.</li>
</ul></div></div>
<div class="cols"><div>
<h3>Kitchen: two open corners round the island</h3>
<ul>
<li>The window line is 60 cm from the window wall, above the front edge of the worktop. It gives the worktop about ${windowLux} lx together with the others and the pendants.</li>
<li>The corner on the living room side (A.51.7) stops 28 cm before the air slot.</li>
</ul></div><div>
<h3>Learning space: two open corners</h3>
<ul>
<li>They are about 50 cm from the walls, because the air slots are along the window and the glass wall. The strip is stronger to make up for the shorter lines.</li>
<li>One line is enough for play, two for homework. Add a desk lamp for reading and writing.</li>
</ul></div></div>
<p class="note"><strong>All ceilings are flat plasterboard at 3.20 m,</strong> not in this budget. Leave out the channel that section A2.4 shows along the bedroom walls.</p>

<h2 class="page">Bathrooms</h2>
<div class="boxed"><div>${bathPlan}
<h3 style="margin-top:4mm">What to ask for when you buy the mirrors</h3>
<ul>
<li><strong>Light:</strong> 3000 K or adjustable to it, CRI 90, about 2,000 lm. Many are cooler and would not match the ceiling.</li>
<li><strong>Switching:</strong> the light must come on with the power. One with a touch button may stay off until touched.</li>
<li><strong>Safety:</strong> at least IP44, made for bathrooms.</li>
</ul></div><div>
<h3>Open corners on a closed ceiling</h3>
<ul>
<li><strong>Bathrooms 1 and 2:</strong> two open corners around the bath, and the shower line behind the half-height wall. <strong>Each has its own button and dimmer.</strong></li>
<li><strong>Glass up to the ceiling:</strong> the corner at the half-height wall is 14 cm in front of the glass, so that the slot for the glass fits beside it.</li>
<li><strong>Bathroom 3:</strong> a closed rectangle of 1.5 × 0.9 m. The room is only 1.8 m wide, so open corners would be too short and too dark.</li>
<li>Flush in moisture-resistant board. The strip itself is sealed (IP65 or IP67), and the driver is above the ceiling.</li>
<li><strong>No skylights.</strong> The ceilings are flat and closed. The architect’s roof plan shows two, so ask for them to be removed.</li>
</ul>
<h3>Night light under the basins</h3>
<ul>
<li>A sealed strip (IP67, 24 V, 5 W/m) in a small profile under each floating unit, about 15 cm from the wall, so that you see the light and not the strip.</li>
<li>It has its own button and dimmer. The night scene sets it to 20%.</li>
<li><strong>Lay its cable in the wall before tiling,</strong> from above the ceiling to about 45 cm above the floor.</li>
</ul>
<h3>Mirrors with LED built in</h3>
<ul>
<li>Each mirror takes 230 V from the drawn mirror cable.</li>
<li>One Shelly 1 Mini Gen4 per bathroom switches them on and off. It sits in a switch box outside, away from moisture. They do not dim from the app.</li>
<li><strong>The mirrors themselves are not in this budget.</strong> The relays and their connection are.</li>
</ul></div></div>
${table(['Room', 'Ceiling light', 'Load', 'Under the basins', 'Lit mirrors', 'Relay', 'Light level'], ['bath1', 'bath2', 'bath3'].map((id) => {
  const f = circuits.find((c) => c.room === id && /^Ceiling (corners|frame)$/.test(c.name));
  const b = basins.find((c) => c.room === id);
  const m = mirrors.find((c) => c.room === id);
  return [room(id).name, `A.${f.id}, ${n(f.length)} m, ${f.ip}`, `${n(watts(f), 0)} W`, `A.${b.id}, ${b.fixtures.length} × ${n(lineLength(b.fixtures[0]))} m, ${n(watts(b), 0)} W`, `A.${m.id}, ${m.fixtures.length} × about ${m.wattsEach} W`, m.device, `${round(light[id].lux, 5)} lx, target ${room(id).target} lx`];
}), 'tight')}

<h2 class="page">Pantry and toilets</h2>
<div class="boxed pantry"><div>${pantrySection}</div><div>
<h3>Pantry: a square on the ceiling and one strip under the middle shelf</h3>
<ul>
<li><strong>Square (A.53.3),</strong> 80 × 80 cm, above the middle of the free floor, so that light reaches the shelves past you on both sides.</li>
<li><strong>Shelf strip (A.53.7),</strong> ${n(circuits.find((c) => c.id === '53.7').length)} m, in a groove at the front edge, under the shelf that is 1.30 m above the finished floor. It lights the shelf below it, and shines across the room onto the lower shelves opposite.</li>
<li><strong>One strip is enough.</strong> The top shelves get their light from the square. The dimmest is the shelf at 1.30 m. If it is too dark for you, add a second strip under the shelf above it later. The controller has a free output.</li>
<li>Both come on together. The app can dim each one. Run the 24 V cable down in the corner before the shelves go up.</li>
<li>Assumed: solid shelves, 35 cm deep, at the heights shown. For other heights, put the strip under the shelf nearest to 1.30 m.</li>
</ul>
${table(['Shelf height', 'Square alone', 'With the strip', 'With you in front'], SHELVES.map(([h, a, b, c]) => [`${n(h / 100, 2)} m`, `${a} lx`, `<strong>${b} lx</strong>`, `${c} lx`]), 'tight')}
<p class="meta">Direct light on the front of the goods, on average. Reflected light comes on top.</p></div></div>
<h3>Toilets: one line each</h3>
<p style="max-width:none">One flush line across the middle, ${n(circuits.find((c) => c.id === '55.6').length)} m in toilet 1 (A.55.6) and ${n(circuits.find((c) => c.id === '56.6').length)} m in toilet 2 (A.56.6), with two strips side by side. The levels are about ${round(light.wc1.lux, 5)} and ${round(light.wc2.lux, 5)} lx, for a target of 150 lx.</p>
<h2 class="page">Motion sensors on the 24 V of the lights</h2>
<div class="boxed"><div>${sensorWiring}
<p class="meta">The sensor switches the relay, and the relay closes the controller’s input to minus. The driver always has power, also when the light is off.</p></div><div>
<ul>
<li><strong>No batteries.</strong> The sensors are recessed in the ceiling and take their power from the driver of the light line.</li>
<li><strong>Corridor (2) and bedroom 2 hall:</strong> in the corridor, the sensor at the bedroom 1 end switches the corridor line, and the one by bathroom 3 switches the two short lines there. Set the daylight setting to 25 lx, so that nothing comes on while it is bright. When it is dark: 40%, and 10% from 23:00 to 7:00. Off one minute after the last movement.</li>
<li><strong>Pantry:</strong> no daylight limit, because it has no window. Full light, day and night. Off after three minutes.</li>
<li><strong>The wall buttons still work,</strong> also by day.</li>
<li><strong>Pool plant room:</strong> it has its own 230 V sensor and two closed lights, which work day and night. They are in the pool plant room specification, and in its cost.</li>
</ul></div></div>
${table(['Sensor', 'Place on the ceiling', 'Switches', 'By day'], sensors.map((x) => [room(x.room).name, capital(x.place), x.controls.map((id) => `A.${id}`).join(', '), x.daylight ? 'Off' : 'On']), 'tight')}
<p class="meta">Example: Rayzeek RZ038 for 12 or 24 V, white, 106 mm wide, daylight setting 15, 25 or 35 lx, range 8 to 12 m across. Its shop page shows $10 and does not state delivery to Greece, so €25 is budgeted. It puts out 24 V instead of a dry contact, so it needs the relay. Test the first one before cutting the other holes. Keep the sensors at least 1 m from the air slots.</p>

<h2 class="page">Living and dining room</h2>
<div class="boxed">${livingPlan}<div>
<h3>Two open corners, and two fans</h3>
<ul>
<li>Two corners of light face each other, 50 cm from the walls: sliding doors with television wall, and dining side with the kitchen side. They leave the middle of the ceiling to the fans.</li>
<li>There are three outputs: sliding doors (A.52.2), television wall (A.52.6) and the whole dining side corner (A.52.3). One driver and controller (CU523) serve all three, behind a small hatch on the corridor side.</li>
<li>One fan (F4) hangs over the sofa and one (F5) over the dining table, ${n(lineLength([fans.find((f) => f.id === 'F4').fixtures[0], fans.find((f) => f.id === 'F5').fixtures[0]]))} m apart. Both stand on the middle line of the light, with their blades 60 cm from it, so that they do not make it flicker. Place the foot of the arc lamp so that its arm stays at least 30 cm from the blades.</li>
<li>Two switches have a button for each line: beside the sofa, and a new one at the corner by the corridor. For a film, leave only the television side on. The other two can show in the screen.</li>
<li>Use 2700 K for every light in this room. The kitchen ceiling, pendants and island are part of the same view, so they are 2700 K too.</li>
</ul></div></div>
${table(['Light', 'What it does', 'Size', 'Load', 'Evening scene'], [
  ['A.52.3', 'Flush corner beside the dining table and towards the island'], ['A.52.2', 'Flush line along the sliding doors'],
  ['A.52.6', 'Flush line in front of the television wall'], ['A.52.7', 'In a groove under the sideboard, facing the floor'], ['A.52.8', 'In a groove under the top shelf of the walnut hall shelving'], ['L1', 'Over the dining table, on a switched plug'],
].map(([label, text]) => {
  const c = circuits.find((x) => circuitLabel(x.id) === label);
  const s = defaults.scenes.find((x) => x.id === 'evening').settings[c.id];
  return [`<strong>${label}</strong> ${c.name}`, text, c.kind === 'lamp' ? `${c.fixtures.length} × ${c.lumensEach} lm` : `${n(c.length)} m`, `${n(watts(c), 0)} W`, s.brightness ? `${s.brightness}%` : 'On'];
}), 'tight')}
<p class="note"><strong>The ceiling light alone gives about ${round(light.living.lux, 5)} lx, against a target of 150 lx.</strong> With the arc lamp on it is about ${round(allLight.living.lux, 5)} lx. For cleaning, turn on the kitchen lights as well.</p>

<h2 class="page">Ceiling fans</h2>
<div class="cols"><div>
<div class="products fans"><figure><img src="images/product-fan-climate-iv.jpg" alt="White three-blade fan with straight blades"><figcaption><strong>Climate IV, 132 cm: bedrooms (F1, F2)</strong>White NL (no light), 35 W DC, 6 speeds, 4.4 kg, 31.5 cm high. €259 each</figcaption></figure><figure><img src="images/product-fan-whitehaven.jpg" alt="White three-blade fan with a short neck"><figcaption><strong>Whitehaven, 142 cm: living room (F4, F5)</strong>White, no light, 35 W DC, 6 speeds, 4.8 kg, 30 cm high. ${euro(prices.listed['fan Whitehaven 142'])} each</figcaption></figure></div>
${table(['Item', 'Requirement'], [
  ['Where', 'Living room, over the sofa and over the dining table. Both bedrooms, over the end of the bed'],
  ['Height', 'Lucci Air asks for blades at least 2.3 m above the floor. Here they are at about 2.7 m or more'],
  ['Space', 'At least 0.3 m from the blade tips to any wall or object. This plan leaves 0.6 m or more'],
  ['Control', 'Remote control for speed and direction, included. A Shelly 1 Mini Gen4 switches the power, from the app or by holding the light button. <strong>No dimmer</strong>'],
  ['After a power cut', '<strong>Ask whether the fan restarts at its last speed.</strong> The manuals we found do not say. If it does not, the wall button and app can only stop it, and the remote must start it. Test one before buying the rest'],
], 'tight')}
</div><div>
<h3>For the electrician to check</h3>
<ul>
<li><strong>Fixing: to the concrete, on a steel support.</strong> The concrete is 50 cm above the ceiling, and a fan is only about 30 cm high, so bolted straight to it the fan would disappear. Bolt a stiff steel support to the concrete, with its plate level with the back of the board. Bolt the fan bracket to that plate. Lucci Air asks for 30 kg. Never hang a fan from plasterboard or its steel channels.</li>
<li><strong>Drilling.</strong> First find the steel, cables and pipes in the slab with a detector, and drill beside them. Use metal anchors approved for ceilings, not the supplied screws, which are for wood only. The support must not swing or turn.</li>
<li><strong>Supply.</strong> There must be a permanent live, a neutral and an earth at the light point. The light and the fan share it.</li>
<li><strong>Isolation.</strong> The manual asks for a switch that cuts all poles, and for a separate one per fan, so that each remote can be paired on its own. The Shelly switches only the live wire, so the breaker must provide the full cut.</li>
<li><strong>Shelly.</strong> Place it above the ceiling, in the box with the light controller, not inside the fan. In the living room, one box serves both fans.</li>
<li><strong>Hidden cables.</strong> The fan cables are already there. They stay above the board and come out under the fan’s own cover. Check that each one reaches, and fit the supports, before the ceiling is closed.</li>
</ul></div></div>
<p class="meta">The 2.3 m, 0.3 m, 30 kg and isolation rules come from Lucci Air manuals for similar DC fans. Follow the booklet in the box. Order the “NL” (no light) versions. The Climate IV with a light looks the same and has a different code. Greek shops list the Climate IV white NL as 8021610330, and the Whitehaven white NL as 9333509136439.</p>

<h2 class="page">Wall switches</h2>
<div class="products five">${gallery(SWITCHES).replace(/^<div class="products">|<\/div>$/g, '')}</div>
<p class="note" style="margin-top:5mm"><strong>Do not use the Shelly Wall Switch on the i4 Gen4 without written confirmation from Shelly.</strong> Shelly rates its own Wall Switch 1, 2 and 4 for at most 12 V DC or 18 V AC. The i4 Gen4 inputs are at mains voltage. Shelly also sells the two together, so ask which rating applies. Until then, use push buttons rated for 250 V.</p>
<div class="cols"><div><h3>How the buttons work</h3>
<ul>
<li><strong>Press</strong> to turn the light on or off. <strong>Hold</strong> a ceiling light button in the living room or a bedroom to start or stop its fan.</li>
<li><strong>Rooms with three lines</strong> have a switch with a button for each line and one for all three. </li>
<li>Every switch position on the electrical drawing stays, with push buttons in place of switches. The first step is to join the wires in each box so that the ceiling points are always live.</li>
<li>The new plan moves both beds to the side walls, so the drawn bedside buttons are in the wrong place. Close them, and use battery switches beside the beds.</li>
</ul></div><div><h3>Wiring</h3>
<ul>
<li><strong>i4 Gen4:</strong> needs a neutral. Take its live and neutral from the socket in the same plate, never one from each circuit.</li>
<li><strong>BLU Wall Switch 4:</strong> pair it with the nearest i4 Gen4, and close the old switch box with a blank plate.</li>
<li><strong>Dimmer Gen3</strong> (terrace doors): goes in the switch box with the button on the input. Fit a Shelly Bypass at the lamp, because there is no neutral. Hold the button to dim.</li>
<li><strong>Back door of the laundry:</strong> keep an ordinary switch, always on. Off stops the sensor lamps of the laundry terrace.</li>
</ul></div></div>

<h2 class="page">Wall switch schedule</h2>
${table(['Position', 'Buttons', 'Method'], points.filter((p) => p.place !== 'right of bed').map((p) => [`${room(p.room).name}: ${p.place.replace('left of bed', 'both sides of the bed')}${p.new ? ' <strong>(new)</strong>' : ''}`, buttonText(p), [p.by && `Shelly ${p.by}`, p.buttons.some(isWall) && `${p.by ? '' : 'Shelly '}${devices.find((d) => d.id === circuits.find((c) => c.id === p.buttons.find(isWall)[0]).device).model}`].filter(Boolean).join(', ')]).concat([['Laundry: back door', 'Sensor lamps of the laundry terrace (A.53.6), always on', 'Ordinary switch']]), 'tight dense')}
<p class="note"><strong>The buttons for the LED lines and fans need the Wi-Fi</strong>, but not the internet or the app. The lamps beside the terrace doors and the sensor lamps on the entrance side work without it. Put the router and access points on a small battery backup (UPS).</p>

<h2 class="page">Lighting products</h2>
${gallery(PRODUCTS)}
<p class="meta" style="margin-top:6mm">Photos: Shelly, Ledtek, ledokosmos.gr, LongLife LED, Lucci Air (fans) and Elektro Wandelt (Gira). Not to the same scale. MEAN WELL supplies the 24 V power and Shelly does the dimming.</p>

<h2 class="page">Room by room</h2>
<p>Circuit numbers in the button column are without the “A.” prefix.</p>
${table(['Room', 'On the electrical drawing', 'To install (Shelly device)', 'Wall buttons', 'Light level'], roomRows, 'rooms')}
<p>* Measured from the plan. The drawings give 55.92 m² (ΙΣ.07) for the living space, entrance and kitchen together, and no area for the corridor or the bedroom 2 hall.</p>

<h2 class="page">New linear LED</h2>
${table(['Room', 'Instead of', 'Install', 'Circuits', 'Length', 'Load'], [
  ...suites.map((s) => [s.r.name, s.old, s.layout, s.list.map((c) => `A.${c.id}`).join(', '), `${n(s.metres)} m`, `${n(s.w)} W`]),
  { total: ['Total', `${totalSpots} spots, ${totalCeiling} ceiling lights`, '', '', `${n(sum(suites, (s) => s.metres))} m`, `${n(sum(suites, (s) => s.w))} W`] },
])}

<h2 class="page">For the ceiling builder: lines and hatches</h2>
${flushPlan}
<p class="key"><b style="background:#d9480f"></b>Flush line of light<b style="background:#7a3e9d"></b>Fan, on a steel support<b class="dot" style="background:#fff;outline:1.5pt solid #1d2630"></b>Service hatch, 30 × 30 cm<b style="background:#cfe1f5;height:8pt"></b>Air conditioner<b style="background:#257de0"></b>Its air slots, out and back. Dashed: grille and hatches, proposed<b class="dot" style="background:#0b7285"></b>Motion sensor</p>
<p class="note"><strong>Mark every line, air slot and hatch on site and approve them together before the steel channels go up.</strong> Run the channels so that none crosses a hatch, and keep pipes and ducts out of the space above it.</p>
<ul class="tight">
<li>The numbers are circuit numbers. The table that follows has the distances to the walls.</li>
<li><strong>Air conditioning:</strong> the units are drawn where the site photos show them. The slots are where the installer’s drawing has them, and they do not move. Every line of light is at least 27 cm from them. Grille, hatches and ducts are still to be confirmed, so see the air conditioning specification before you close a ceiling.</li>
<li><strong>Heights:</strong> all ceilings are at 3.20 m from the bare concrete floor. The concrete above is at 3.70 m, so there is a 50 cm space for units, ducts and drivers.</li>
<li>Three light drivers sit beside air conditioners and are reached through their hatches. If one is out of reach, add a hatch there too.</li>
<li><strong>Under the air conditioners:</strong> A.53.9 and A.54.4 run partly below a unit. The profile is no deeper than the board, so it fits, but keep the steel channels and unit hangers clear of the slots you cut.</li>
</ul>

<h2 class="page">For the ceiling builder: distances to the walls</h2>
<div class="packed">${table(['Line', 'Shape', ...SIDES.map(([t]) => t)], setting, 'tight dense')}</div>
<p class="meta">From the line to the finished wall, with left and right as on the plan. Taken from the drawings, so measure the finished rooms first and keep the lines centred or parallel as shown. For a corner, they are to its outer sides and its ends. “Open” means that there is no wall on that side. In the bedrooms, 1.15 m leaves 50 cm in front of a 65 cm deep wardrobe.</p>

<h2 class="page">Flush lines, drivers and hatches</h2>
<div class="boxed hatchview"><div>${detail}${boxPicture}</div><div>
<h3>How the flush line is made</h3>
<ol>
<li>Cut a 16 mm slot in the 12.5 mm board. The profile is no deeper than the board, so the steel channels behind it stay whole.</li>
<li>Screw the perforated wings to the face of the board. Join lengths with the matching connectors and cut corners to 45°.</li>
<li>Put the protective insert or tape in the profile. Fill over the wings with joint tape, sand and paint.</li>
<li>The electrician clicks in the strip and cover after painting.</li>
</ol>
<h3>Above the hatch (render, seen from below)</h3><ol>${BOX_PARTS.map(([a, b]) => `<li><strong>${a}.</strong> ${b}</li>`).join('')}</ol></div></div>
${table(['Item', 'Requirement'], [
  ['Strip', 'COB type, 24 V DC, single colour, 12 W/m with at least 1200 lm/m. In the kitchen, learning space, laundry, bedroom 2 hall and pantry ceiling: 14.4 W/m with at least 1440 lm/m. At most 12 mm wide with its seal. No dots show behind the cover'],
  ['Colour', '2700, 3000 or 4000 K as listed for each room, CRI 90 or higher, R9 50 or higher, one production batch per room (3-step MacAdam)'],
  ['Protection', 'IP67 in showers, bathroom 3 and under the basins, IP65 in the other bathrooms and toilets, IP44 or better in the laundry, at the wall cabinets and on the island, IP20 in the other rooms'],
  ['Flush profile', 'Aluminium with wings for plasterboard and an opal cover, no deeper than the board, inside width at least 12.5 mm, rated for 14.4 W/m. In the laundry and toilets: inside width at least 25 mm, for two strips side by side, rated for 28.8 W/m'],
  ['Other profiles', 'Recessed aluminium with an opal cover, set in a groove so that nothing sticks out: under the wall cabinets, sideboard, hall shelf and middle pantry shelf, and at the island. A small one under the basins'],
  ['Feeding', 'No strip piece longer than 5 m from one feed point. Feed the island strip, the corridor line and the dining side corner (A.52.3) in two parts'],
  ['Above the ceiling', 'Driver on the concrete or a steel bracket, never lying on the board, with free air around it. Controller and joints in a closed plastic box, IP65 in bathrooms and toilets. Within arm’s reach of the opening'],
  ['Hatch', '30 × 30 cm clear opening, plasterboard door, no metal sheet, so that the Wi-Fi signal gets out. Moisture-resistant in bathrooms and toilets'],
], 'tight dense')}

<h2 class="page">Drivers and Shelly controllers</h2>
<p>The driver, controller and strip are close together, so voltage drop in the 24 V wiring is negligible. Where one driver feeds two lines, lay the cable between them before the boards go up.</p>
${driverTable(controllers, linear)}

<h2 class="page">Outdoor proposal: layout</h2>
${outdoorDrawing}
<p class="key"><b style="background:#d9480f"></b>New COB strip, IP67<b style="background:#0b7285"></b>Underwater pool strip, IP68<b style="background:#7d8a97"></b>Step without a light</p>
<p class="meta">Schematic. The proposal is optional and priced separately. E1 and E2 are lamps on the existing pillar cables. The lamps beside the sliding doors are on the indoor plan. The pool deck is 0.90 m below the veranda.</p>
${terraceCheck(`The line at the foot of the glass railing (E10) is ${n(house.circuits.find((c) => c.id === 'E10').length)} m long here. That uses about 4.4 m from the corner pillar to the end wall, as measured in three drone photos, to within about 20 cm. The SketchUp file has 3.82 m. The garden stairs (E11) move with the wall. Measure with a tape before you order the strip.`)}

<h2 class="page">Outdoor proposal: a light on every second step</h2>
<p style="max-width:none">All five flights follow one rule: <strong>the top step has a light under its edge, and then every second step going down.</strong> The steps in between stay dark.</p>
<div class="products three stairs">${STAIRS.map((s) => `<figure><img src="images/render-stairs-${s.file}.jpg" alt="Computer render in the evening: ${s.name.toLowerCase()}, with a light on every second step"><figcaption><strong>${s.name} (${s.id})</strong>${s.lit} of ${s.all} steps lit, ${s.where}</figcaption></figure>`).join('')}
<div>${table(['Flight', 'Steps', 'Lit'], [...STAIRS.map((s) => [`${s.name} (${s.id})`, String(s.all), String(s.lit)]), { total: ['All stairs', String(sum(STAIRS, (s) => s.all)), String(sum(STAIRS, (s) => s.lit))] }], 'tight')}</div></div>
<p class="meta" style="max-width:none;margin-top:4mm">The steps were counted in the SketchUp model and your drone photos, so count them on site before you order the strips. If a flight has one step more or less, keep the rule and start again from the top step.</p>

${figures(OUTDOOR_RENDERS, 'Shown dimmed for the evening. Shape, levels, steps and heights follow your SketchUp model. The small stairs at bedroom 2 (6 steps), the lower garden stairs (15 steps) and the end of the west terrace follow your drone photos instead.')}

<h2 class="page">Outdoor proposal: equipment</h2>
${table(['Light', 'What it does', 'Length', 'Load'], outside.map((c) => [`<strong>${c.id}</strong> ${c.name}`, OUTDOOR_TEXT[c.id], c.kind === 'lamp' ? `${c.fixtures.length} spots` : c.kind === 'wall' ? `${c.fixtures.length} lamps` : `${n(c.length)} m`, `${n(watts(c), 0)} W`]), 'tight')}
${driverTable(cabinets, outside)}
<ul class="tight">
<li><strong>Control:</strong> one new Shelly BLU Wall Switch 4 indoors, beside the terrace window. Its buttons switch the pillar lamps (E1, E2), steps and edges (E3, E4, E5, E7, E10, E11), BBQ and shower (E6, E12), and the pool (E8). The “Evening outside” scene sets the steps to 10%.</li>
<li><strong>Supply:</strong> a new circuit with its own 30 mA RCD and surge protection. The long cables are taken as in place. <strong>Test every one before the paving is laid,</strong> because a missing cable needs a duct below it. Protect the cable ends.</li>
<li><strong>Light cables already in place:</strong> in the veranda seat wall and along the house side of the pool. Use the first for the seat line (E7) and the second for the pool line (E8). Both lines run on 24 V, so each cable must be connected only to its 24 V driver at the other end, and never share a cable with the 230 V lamps. Test the length and thickness of each first.</li>
<li><strong>Cabinets:</strong> IP65, plastic, in the shade: one near the living veranda, one behind the BBQ wall, one at the west terrace and one in the pool plant room. Check the Wi-Fi signal inside each.</li>
<li><strong>Cable:</strong> 2.5 mm² for the 24 V side, with runs of at most 15 m from cabinet to strip. The pool has its own rule.</li>
<li><strong>All flush:</strong> every strip lies in a groove. The tiler makes the grooves while the steps and edges are laid.</li>
<li><strong>Colour:</strong> 2700 K everywhere outside.</li>
</ul>

<h2 class="page">Outdoor proposal: lamps on the pillars and beside the doors</h2>
<div class="cols"><div>
<div class="products fans lamps"><figure><img src="images/product-wall-lamp.jpg" alt="Black half-round wall lamp that shines up and down"><figcaption><strong>Up and down lamp, IP65</strong>ACA SL8211GU10B, black, for two GU10 bulbs. €10.60, or €9.32 on offer</figcaption></figure><figure><img src="images/product-gu10.jpg" alt="GU10 LED bulb with a glass body"><figcaption><strong>GU10 LED bulb, 2700 K, dimmable</strong>Radium, 6.5 W, 575 lm, 120° or 36°. €5.28, or €3.30 on offer</figcaption></figure></div>
<h3>Why this lamp</h3>
<ul>
<li><strong>More light for less money.</strong> A complete lamp gives about 1,150 lm for about €21. The branded up and down lamps we compared cost €71 to €95, with a lower protection class (IP55).</li>
<li><strong>Bulbs you can change.</strong> You choose the beam, colour and brightness, and a failed bulb costs a few euros.</li>
<li><strong>Plastic body.</strong> It does not rust in salty air. Black plastic can fade in strong sun, so approve one sample first. Similar lamps exist in white.</li>
<li><strong>One look.</strong> The same lamp on every pillar and beside every terrace door, and the same shape on the entrance side.</li>
<li><strong>Safety.</strong> The lamps must be on a circuit with a 30 mA RCD. Seal the cable entry and the top edge against the wall.</li>
</ul></div><div>
${table(['Place', 'Lamps', 'Bulb up', 'Bulb down', 'Why'], [
  ['Front of the pillars (E1, E2)', '8', '36°', '36°', 'A slim beam up and down each pillar, and light at the top of the steps. The narrow bulbs dazzle less from the pool'],
  ['Doors of the living room and learning space', String(sum(doorLamps, (c) => c.fixtures.length) - openDoors), '120°', '120°', 'Wide beams, for the veranda floor and its ceiling'],
  ['Doors of the bedrooms', String(openDoors), '36°', '120°', 'The beams above are open, so a wide bulb would light the sky'],
  ['Entrance side and short ends, with sensor', String(sensorCount), '36°', '120°', 'Wide light on the floor, and a slim beam up the stone. See the next page'],
], 'tight')}
<h3>Fitting</h3>
<ul>
<li>On the pool side all cables are already there: one on each pillar and one on each side of every sliding door. On the pillars they come out on the front, towards the pool, about 1.7 m above the present floor. That is judged from a site photo, so measure it. The lamp covers the cable hole.</li>
<li><strong>No light in the veranda ceiling.</strong> There is no cable for it.</li>
<li>The door lamps give the covered part of the veranda roughly 30 lx on average, and less in front of the bedrooms. That is enough to sit and walk. For a meal, add a table lamp. This is a simple calculation, so try two lamps first.</li>
<li>Two Shelly Dimmer Gen3 dim the middle and the outer pillars separately. If all eight cables are joined, one dimmer is enough (104 W, limit 150 W). <strong>The cables are taken to be 230 V, like the rest of the house. Measure one, and find out where they start.</strong></li>
</ul></div></div>
<h2 class="page">Outdoor proposal: entrance side with sensors, and garden stairs</h2>
${entrancePlan}
<p class="key"><b class="dot" style="background:#d9480f"></b>Lamp with its own sensor, on a cable that is there<b class="dot" style="background:#1d2630"></b>Cable above the front door, spare</p>
${table(['Place', 'Lamps', 'Where the cables are', 'Light on the floor, all lamps on'], [
  ['Laundry terrace (A.53.6)', '4', 'Two on the stone wall and one on each side wall', 'About 30 lx'],
  ['Entrance recess', '2', 'One on each side wall', 'About 50 lx'],
  ['Front wall', '5', 'One on each side of the kitchen window, one at toilet 2 and one at each bathroom', 'About 30 lx beside the wall'],
  ['Short ends of the house', '2', 'Beside the bathroom window', 'Not calculated'],
], 'tight')}
<ul class="tight" style="max-width:none">
<li><strong>No new cables and no new places.</strong> All ${sensorCount} cables come out about 1.95 m above the floor, judged from your site photos. There may be one more on the stone wall beside the veranda of bedroom 2.</li>
<li><strong>Each lamp has its own motion and darkness sensor,</strong> so it needs only 230 V. No battery, Wi-Fi or app. Set it to work in the dark only, for about two minutes. It must allow both settings, and be at least IP54.</li>
<li><strong>The cables need a permanent supply,</strong> behind a 30 mA RCD. The electrician finds where they start, and checks that they are 230 V and have an earth.</li>
<li><strong>If one sensor should light a whole group,</strong> lamps such as the Steinel L 810 SC join by radio. They cost about €150 each, instead of about €55 with bulbs.</li>
<li><strong>Spare cables:</strong> the one above the front door, 2.85 m high, can serve a camera. The black cables in the entrance recess look like the doorbell or intercom, so ask the electrician.</li>
</ul>
<h3>Garden stairs (E11): lines or sensor lamps?</h3>
<p style="max-width:none"><strong>They cost about the same, so keep the lines.</strong> Both flights have a line under every second step, like the main steps: ${lit(true)} lines on the upper flight and ${lit(false)} on the lower one, which has 15 steps down to the plant room. Together they cost about ${euro(round(stairLines, 10))} fitted. Sensor lamps in the side walls, one at each of the same ${stairs.fixtures.length} steps, would cost about ${euro(round(stairLamps(stairs.fixtures.length), 10))}, because each needs a hole in the wall and a 230 V cable. Five lamps would cost about ${euro(round(stairLamps(5), 10))}, but leave dark steps between them. The lines use only about ${n(watts(stairs) * 0.1, 0)} W in the evening, so a sensor saves almost nothing.</p>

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
  ['Cable', 'At least 4 mm² from the plant room, with runs of at most 20 m. Joints above water in sealed boxes, outside the pool. The light cables already at the pool edge can serve if they meet this and end in the plant room. <strong>Never connect them to 230 V</strong>'],
], 'tight')}
</div></div>
<p class="note"><strong>The pool contractor and electrical engineer must approve this design</strong> to ELOT HD 60364-7-702. Published summaries of the standard give a limit of 30 V DC inside the pool, with the power supply outside all pool zones. The current text was not checked. Every hole through the pool’s waterproof layer needs the contractor’s own sealing detail, and the line must be fitted with the pool empty. The planter step nearest the pool (E4) is about 1.4 m from the water, so treat its strip as inside the pool zones too.</p>

<h2 class="page">Installation requirements</h2>
<ul>
<li>A licensed electrician must install and certify the work to ELOT HD 60364, including part 7-701 for bathrooms. Isolate the supply before opening any box.</li>
<li>Before ordering, open one switch box and one light point of each type. Confirm that the cables are as drawn, that there is a neutral and an earth at the light points, and that the boxes have room for an i4 (15 mm deep) behind the buttons.</li>
<li>A plate with an i4 contains two circuits, one for the socket and one for the light. Label it, and isolate both before work.</li>
<li>In the bathrooms and toilets, keep all 230 V parts outside the protection zones and away from the showers. The Shelly controllers are rated for 30 to 70% humidity, so their boxes must be sealed. If the electrician does not accept a box there, place it on the bedroom side, where the switch cable passes.</li>
<li>Confirm that the supplied drivers are certified as SELV before using them for bathroom strips.</li>
<li>Earth the metal driver housings and the fans. Keep the space around the Shelly devices below 40 °C, their limit. Do not cover drivers with insulation. Test the kitchen and learning space first, because the 200 W drivers give off the most heat.</li>
<li>Protect the circuits with breakers of 16 A at most, type B or C. Check the breaker type against the inrush current at 230 V, 50 A for each XLG-75 or XLG-150 and 65 A for each XLG-200. Circuits A.52, A.53, A.55 and A.56 have several drivers each.</li>
<li>The Plus RGBW PM accepts wires up to 1 mm².</li>
<li>Lay every cable that runs above a ceiling before the boards go up, and the cables to the basins before the bathroom walls are tiled. Photograph the cables, drivers and channels before it is closed. Cut no spot holes. Use moisture-resistant board in the bathrooms and toilets.</li>
</ul>

<h2 class="page">Network and app</h2>
<ul>
<li>${wifi} Shelly devices indoors join the home network on 2.4 GHz Wi-Fi, and ${outdoorDevices.length} more with the outdoor proposal. That is too many for some home routers, so use access points rated for at least 100 devices. The data sockets on the drawing can feed them without new cables. Two or three should cover the house.</li>
<li>Give each device a fixed address in the router, update its firmware and set the same password on all of them.</li>
<li>Set the controllers to the “light” profile before connecting the strips.</li>
<li>In each i4, add an action per button that toggles the light, such as <code>http://admin:password@address/rpc/Light.Toggle?id=0</code>. The lights that use outputs 1 and 2 together need the same action for both. For a button that controls several lines, use one press for all on and two quick presses for all off, so that they cannot get out of step. For a fan, use a long-press action with <code>Switch.Toggle?id=0</code>. Test this on the first i4, because Shelly documents passwords in addresses but not for actions specifically.</li>
<li>For the motion sensors, set the controller’s input to “detached” and add actions: light on when the input closes, off when it opens. Limit each action to its hours to get 40% in the evening and 10% at night. In the corridor, each sensor has its own input and light.</li>
<li>Run the Domus app on a small computer that stays on, such as a Raspberry Pi. Enter the address of each unit on the Devices page, using the codes in this document. The i4 and BLU buttons are not entered in the app.</li>
<li>The app’s “all lights off” button leaves the fans running.</li>
</ul>

<div class="keep"><h3>Acceptance checks</h3>
<ol>
<li>Every button controls the right light or fan, with the internet disconnected and the app switched off.</li>
<li>Every light and fan responds in the app, and the app shows changes made at the wall within a few seconds.</li>
<li>The three lines in each bedroom, the living room, kitchen and learning space switch and dim one by one, and so do the ceiling light, the shower line and the light under the basins in the bathrooms.</li>
<li>The motion sensors leave the corridor and hall dark in daylight, turn the light on dimmed at night, and always turn it on in the pantry.</li>
<li>Every line dims to its lowest level without visible flicker, by eye and through a phone camera, with the fans running.</li>
<li>The fans run without wobble or noise at every speed, and behave as agreed after the power has been off.</li>
<li>Every driver and controller can be taken out through its hatch or opening.</li>
<li>After one hour at full power, with the hatches closed, the drivers and controllers are within their temperature limits and still on the Wi-Fi.</li>
<li>A light meter at table height shows the levels in this document within about 20%.</li>
<li>After a power cut, the lights return in the agreed state (recommended: off).</li>
</ol></div>

<h2 class="page">Materials and prices: indoor lighting</h2>
<div class="packed">${priceTable(lightItems, cost.light)}</div>
<h2 class="page">Materials and prices: fans and pendants</h2>
<h3>Ceiling fans</h3>
${priceTable(fanItems, cost.fan)}
<h3>Pendants and arc lamp</h3>
${priceTable(styleItems, cost.style)}
<h2 class="page">Materials and prices: outdoor proposal</h2>
${priceTable(outdoorItems, cost.outdoor)}

<h2 class="page">Cost</h2>
${table(['Work', 'Quantity', 'Hours each', 'Hours', 'Cost'], [
  ...[['Indoor lighting', lightTasks], ['Pendants and lamp', styleTasks], ['Fans', fanTasks], ['Outdoor', outdoorTasks]].flatMap(([group, list]) => list.map((x) => [`${group}: ${x.task[0].toLowerCase()}${x.task.slice(1)}`, x.quantity, x.each, n(x.hours), euro(x.total)])),
], 'tight dense')}
${table(['Summary', 'Indoor lighting', 'Pendants and lamp', 'Fans', 'Outdoor proposal', 'Basis'], [
  ['Materials', euro(cost.light.materials), euro(cost.style.materials), euro(cost.fan.materials), euro(cost.outdoor.materials), 'From the price tables'],
  ['Electrician', euro(cost.light.labour), euro(cost.style.labour), euro(cost.fan.labour), euro(cost.outdoor.labour), `Estimated hours at ${unitEuro(prices.work['hourly rate'])} with VAT`],
  ['Electrical certificates', euro(cost.light.extras), '', '', euro(cost.outdoor.extras), 'Estimate'],
  { total: ['Total, VAT included', euro(cost.light.total), euro(cost.style.total), euro(cost.fan.total), euro(cost.outdoor.total), ''] },
  ['Likely range', rangeOf(cost.light), rangeOf(cost.style), rangeOf(cost.fan), rangeOf(cost.outdoor), `${prices.estimateMargin * 100}% either way, except on shop prices`],
], 'tight')}
<ul class="tight" style="max-width:none">
<li>This is a budget, not a quote. A shop’s name under “Price from” is a link to the price seen online between 25 and 29 December 2026, with VAT and without delivery. Lamps and bulbs are at their normal prices, not the offer. “Estimate” is an assumption to replace with real quotes. Electricians: a published Greek rate of about €40 plus VAT.</li>
<li>If the island strip is already installed and can stay, materials cost about ${hundred(existingSaving)} less.</li>
<li>The long outdoor cables are taken as in place, so only 20 m of short cable is counted. Each metre that turns out to be missing costs about ${euro(prices.estimated['outdoor cable'])} for cable and duct, plus the work.</li>
<li>Quantities have nothing extra for waste, so round up to whole rolls and lengths when you order. Not included: a reserve, the plasterboard ceilings, mirrors, furniture, trees, repainting, lifting paving, emptying the pool, design fees and hidden problems.</li>
</ul>

<h2 class="page">Confirm before ordering</h2>
<ol class="tight">
<li><strong>Ceilings and fan fixings.</strong> That all ceilings are flat, the living room included. Whether the concrete at the four fan positions can carry 30 kg each. That the fans are clear of the air ducts, which now run to the slots at the sliding doors. The finished room height. About 3.05 m is expected, and the light levels are calculated for 3.00 m.</li>
<li><strong>What is installed.</strong> This assumes the cables and switch boxes follow the 2022 electrical drawing. Check them now, while the ceilings are open.</li>
<li><strong>Cupboards.</strong> Wardrobes at most 65 cm deep, starting 30 cm from the sliding door wall and ending before the switch. Pantry shelves 35 cm deep on three walls, with the middle one at 1.30 m. The laundry cupboard on the corridor wall at most 40 cm deep, and starting about 25 cm further from the door than drawn, clear of the air conditioner’s hatch.</li>
<li><strong>SketchUp model.</strong> The beams over the bedroom terraces are on the architect’s plan but not in the model.</li>
<li><strong>Cables for the outside lamps.</strong> Cables are in place on every pillar and on both sides of every sliding door. Confirm where they start, their height, and that they are 230 V.</li>
<li><strong>Outdoor work.</strong> Where each outdoor cable starts and ends, and its thickness, above all in the veranda seat wall and at the pool edge. There must be one to each of the four cabinets.</li>
<li><strong>Island strip.</strong> If installed, sound and 24 V, keep it and replace only the driver.</li>
<li><strong>Flush lines and hatches.</strong> Order the profiles now, because they go in with the boards. Agree the positions with the ceiling builder and the air conditioning installer, and approve one bedroom before the rest.</li>
<li><strong>Bathroom 3.</strong> Its ceiling frame crosses above the shower screen, so the screen must stop below the ceiling.</li>
<li><strong>Colour.</strong> Compare samples of the three light colours in the evening, above all 4000 K in the learning space.</li>
<li><strong>Mirrors and skylights.</strong> That the mirrors light up as soon as they get power. Whether the roof has openings for the two skylights on the plan. Closing them is not in this budget.</li>
<li><strong>Scope.</strong> Shutters and towel radiators are not included. The other systems have their own specifications.</li>
</ol>

<h2 class="page">Sources</h2>
<p>Checked on 25 to 29 December 2026. The shops of all prices are linked in the price tables.</p>
<ul class="tight dense">
<li>Shelly: ${[['Plus RGBW PM', 'shelly-plus-rgbw-pm'], ['Pro RGBWW PM', 'shelly-pro-rgbww-pm'], ['i4 Gen4', 'shelly-i4-gen4'], ['BLU Wall Switch 4', 'shelly-blu-wall-switch-4']].map(([t, u]) => link(`https://www.shelly.com/blogs/documentation/${u}`, t)).join(', ')}, ${link('https://kb.shelly.cloud/knowledge-base/shelly-wall-switch-1-2-and-4', 'Wall Switch 1, 2 and 4 rating')}, ${link('https://www.shelly.com/de/products/shelly-dimmer-gen3', 'Dimmer Gen3')}, ${link('https://www.shelly.com/es/products/shelly-plug-s-gen3-2', 'Plug S Gen3')}, ${link('https://www.shelly.com/', 'prices')}</li>
<li>Shelly guides: ${link('https://shelly.guide/en/application-guide/led-strip-control/', 'LED strip control')}, ${link('https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/HTTP', 'passwords in addresses')}</li>
<li>Motion sensors: ${link('https://www.rayzeek.com/products/rz038-12v-24v', 'Rayzeek RZ038')}, ${link('https://shelly.pt/wp-content/uploads/2024/06/Shelly-Plus-RGBW-PM-multilingual-printed-user-and-safety-guide.pdf', 'Shelly guide with the input wiring')}, ${link('https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Webhook', 'actions with hours')}</li>
<li>Strip and profiles: ${link('https://ledtek.fi/en/product/cri90-cob-led-nauha-3000k-12w-24v-luxus-2/', 'Ledtek COB strip')}, ${link('https://ledokosmos.gr/profil-alouminiou/trimless-choneeta/profil-yepsosanithas-2m-cubalux.html', 'Cubalux flush profile')}, ${link('https://www.kanlux.com/en/product/39136/EXIN-LED-PIR-O-B-NW', 'Kanlux sensor stair lamp')} and ${link('https://www.led-lumino.sk/produkt/svietidla/interierove/nastenne-interierove/schodiskove-svietidlo-exin-led-pir-230v-2-5w-50lm-4000k-cierne', 'its price')}</li>
<li>Push buttons: ${link('https://www.elektro-wandelt.de/GIRA-315500-Wipptaster-Wechsler-2f-Einsatz.html', 'Gira 315500 insert')}, ${link('https://www.elektro-wandelt.de/GIRA-329503-Wippe-2f-System-55-Reinweiss.html', 'Gira 329503 rocker')}. Fans: ${link(prices.shops['fan Climate IV 132'][1], 'Climate IV price')}, ${link('https://pyrostia.gr/anemistiras-orofis-climate-iv-white-lucci-air', 'Climate IV data')}, ${link(prices.shops['fan Whitehaven 142'][1], 'Whitehaven price')}, ${link('https://www.beacon.gr/en/xoris-fota/lucci-air-Whitehaven%20-dc-white-nl.html', 'the same fan at another shop, €329')}, ${link('https://beaconlighting-europe.com/collections/lucci-air-deckenventilator', 'Beacon Lighting Europe')}, ${link('https://www.meerdanlicht.nl/media/user_manuals/510523_IM.pdf', 'Lucci Air DC manual')}</li>
<li>Drivers: ${['XLG-75', 'XLG-150', 'XLG-200', 'HLG-480H'].map((w) => link(`https://www.meanwell.com/Upload/PDF/${w}/${w}-SPEC.PDF`, w)).join(', ')}, ${link('https://www.longlife-led.de/Mean-Well-XLG-75-24-A-LED-Netzteil-74.4W-24V-3.1A-IP67-Schaltnetzteil-CV/4336', 'XLG-75-24-A price')}</li>
<li>Outside lamps: ${link('https://toled.gr/shop/aplika-up-down-2xgu10-exoterikou-xorou-mavro-plastiko-ip65-sl8211gu10b/', 'ACA SL8211GU10B')}, ${link('https://toled.gr/shop/laba-led-gu10-dimmable-65w-120-2700k-575lm-44122573/', 'Radium GU10, 120°')}, ${link('https://toled.gr/shop/laba-led-gu10-dimmable-65w-36-2700k-575lm-43922570/', 'Radium GU10, 36°')}, ${link('https://www.shelly.com/products/shelly-dimmer-gen3', 'Dimmer Gen3 and Bypass')}</li>
<li>Lamps with a sensor, read as search summaries: ${link('https://www.hornbach.de/p/prios-tetje-mit-bewegungsmelder-modern-in-schwarz-aus-aluminium-2-flammig-gu10/12340775/', 'Prios Tetje')}, ${link('https://into-led.com/en/blenda-with-sensor-black-2700k-5446276.html', 'Blenda')}, ${link('https://www.obi.de/p/7213598/steinel-led-aussenleuchte-l-810-sc-anthrazit', 'Steinel L 810 SC')} and ${link('https://www.galaxus.de/en/s14/product/steinel-l-810-sc-679-lm-ip44-outdoor-wall-lamp-37314786', 'its wireless groups')}</li>
<li>Pool strip: ${link('https://www.xpropool.com/en/neon-swimming-pool-strip/proline-ip68-l-series-24v-neon-led-strip-for-swimming-pools', 'XPRO POOL PROLINE L Series')}. Pool rules: ${link('https://standards.iteh.ai/catalog/standards/iec/cfce5465-be96-4923-8e6b-807179069cd1/iec-60364-7-702-1997', 'summary of IEC 60364-7-702, 1997 edition')}</li>
<li>Light colour and level: ${link('https://www.homebuilding.co.uk/advice/cool-light-vs-warm-light', 'Homebuilding')}, ${link('https://www.loxone.com/enen/blog/guide-to-lighting-basics/', 'Loxone')}, ${link('https://www.ledyilighting.com/residential-recommended-lighting-levels/', 'LEDYi')}</li>
<li>Electrician rates: ${link('https://electrologos365.gr/ilektrologikes-ergasies-times/', 'Electrologos365')}</li>
</ul>
</body></html>`;

await publish('lighting-spec', html);
