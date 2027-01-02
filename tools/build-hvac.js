// Builds docs/air-conditioning.html and .pdf from config/hvac.json: the units, what is left to do to finish them, and its cost.
import fs from 'node:fs';
import path from 'node:path';
import { priceFrom } from './costs.js';
import { airconUse } from './heat.js';
import { STYLE, euro, link, publish, table } from './page.js';

const read = (name) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', name), 'utf8'));
const { units, ceiling, finish, checked, photos } = read('hvac.json');
const { plan, rooms, circuits } = read('house.json');
const { use, tariff, loads, devices, costs } = read('solar.json');
const sum = (list) => list.reduce((a, b) => a + b, 0);
const U = plan.metresPerUnit;
const tens = (v) => euro(Math.round(v / 10) * 10);
const kwh = (v) => (Math.round(v / 50) * 50).toLocaleString('en-GB');
const f1 = (v) => v.toFixed(1);
const cm = (v) => Math.round(v * 100);
const ducted = units.filter((u) => u.type === 'concealed');
const small = units.find((u) => u.indoor.startsWith('FBA50'));
const wall = units.find((u) => u.type === 'wall');
const height = small.size[1];
const input = sum(units.map((u) => u.input));
const control = Math.round(sum(costs.aircon.map(([, n, each]) => n * each)) / 100) * 100;

// Cost of finishing the work: what is still to pay, and what the installer's contract covers.
const money = (rows) => sum(rows.map(([, n, each]) => n * each));
const net = (groups) => sum(groups.map(([, rows]) => money(rows)));
const finishCost = net(finish.toPay);
const hundreds = (v) => euro(Math.round(v / 100) * 100);
const thousands = (v) => euro(Math.round(v / 1000) * 1000);
const price = (v) => (Number.isInteger(v) ? euro(v) : `€${v.toFixed(2)}`);
const line = ([name, n, each, basis, note, shop]) => [name, n, price(each), euro(n * each), priceFrom(basis, shop), note];
const HEAD = ['Item', 'Quantity', 'Each', 'Cost', 'Price from', 'Note'];
const costTable = (groups, label, cls) => table(HEAD, [
  ...groups.flatMap(([name, rows]) => [...rows.map(line), { total: [name, '', '', euro(money(rows)), '', ''] }]),
  { total: [label, '', '', euro(net(groups)), '', ''] },
], cls);

// Plan. Unit positions are read from the site photos, the rest is a proposal.
const poly = (list, cls = '') => `<polygon class="${cls}" points="${list.map((p) => p.join(',')).join(' ')}"/>`;
const inside = rooms.filter((r) => !r.outdoor);
const served = new Set(units.flatMap((u) => u.areas));
const rect = ([x0, y0, x1, y1], cls) => `<rect class="${cls}" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>`;
const path2 = (list, cls) => `<path class="${cls}" d="M${list.map((p) => p.join(' ')).join(' L')}"/>`;
const fans = circuits.filter((c) => c.kind === 'fan').flatMap((c) => c.fixtures.map((at) => ({ at, r: c.diameter / 2 / U })));
const NAMES = { bed1: [168, 590], utility: [635, 737], learning: [628, 480], living: [915, 700], kitchen: [1130, 780], bed2: [1472, 590], bath3: [748, 712], corridor: [730, 645] };
const LABELS = { AC1: [694, 588], AC2: [600, 574], AC3: [530, 732], AC4: [1206, 600], AC5: [464, 737] };
const layout = `<svg class="plan" viewBox="85 425 1470 400" role="img" aria-label="Plan with the five air conditioners where the photos show them, and proposed ducts and outlets">
${inside.map((r) => poly(r.outline, served.has(r.id) ? 'served' : '')).join('')}
${fans.map(({ at, r }) => `<circle class="fanring" cx="${at[0]}" cy="${at[1]}" r="${r}"/>`).join('')}
${ducted.flatMap((u) => u.back.map((l) => path2(l, 'back'))).join('')}${ducted.flatMap((u) => u.ducts.map((l) => path2(l, 'supply'))).join('')}
${ducted.flatMap((u) => u.returns.map((b) => rect(b, 'grille2'))).join('')}
${units.map((u) => rect(u.box, 'unit')).join('')}${ducted.flatMap((u) => u.hatches.map((b) => rect(b, 'hatch'))).join('')}
${ducted.flatMap((u) => u.slots.map(([x0, y0, x1, y1]) => `<path class="slot" d="M${x0} ${y0} L${x1} ${y1}"/>`)).join('')}
${Object.entries(NAMES).map(([id, [x, y]]) => `<text class="spot" x="${x}" y="${y}">${rooms.find((r) => r.id === id).name}</text>`).join('')}
${units.map((u) => `<text class="spot strong" x="${LABELS[u.id][0]}" y="${LABELS[u.id][1]}">${u.id}</text>`).join('')}</svg>`;

// Section through the hall and bedroom 2, 2.4 units to the centimetre in height.
const S = 2.4;
const DUCT = 0.18; // outside diameter of a 150 mm duct with insulation, metres
const speed = (u) => (u.air / 60 / (sum(u.outlets) * Math.PI * 0.075 ** 2)); // air in the ducts at full speed, m/s
const slotMetres = finish.installer[0][1].find(([name]) => name.startsWith('Slot outlet'))[1];
const space = ceiling.concrete - ceiling.finished;
const lowest = ceiling.finished + ceiling.boards;
const seen = ceiling.concrete - ceiling.hang - height;
const above = space - ceiling.boards; // height above the boards
if (seen < lowest || above < 2 * DUCT + 0.05 || above > 3 * DUCT) throw new Error('The text about the heights no longer fits');
const section = (() => {
  const foam = 6, slab = foam + 26, under = slab + 40;
  const level = (v) => under + (ceiling.concrete - v) * 100 * S;
  const [x0, w0, w1, x1] = [225, 470, 492, 735], bottom = 268;
  const u0 = 285, u1 = 425, top = level(ceiling.concrete - ceiling.hang), foot = level(seen);
  const room = level(ceiling.finished);
  const d0 = top + 2, d1 = d0 + DUCT * 100 * S, mid = (d0 + d1) / 2 + 12;
  const arrow = (x, y, dy, cls) => `<path class="flow ${cls}" d="M${x} ${y} v${dy} m-6 ${dy > 0 ? -8 : 8} l6 ${dy > 0 ? 8 : -8} l6 ${dy > 0 ? -8 : 8}"/>`;
  const left = (v, y, bold, text) => `<path class="dimline" d="M${x0 - 6} ${level(v)} H${x0 - 26} L${x0 - 40} ${y} H${x0 - 48}"/><text text-anchor="end" x="${x0 - 53}" y="${y + 5}"><tspan font-weight="700">${bold}</tspan> ${text}</text>`;
  const right = (v, y, bold, text) => `<path class="dimline" d="M${x1 + 6} ${level(v)} H${x1 + 26} L${x1 + 40} ${y} H${x1 + 48}"/><text x="${x1 + 53}" y="${y + 5}"><tspan font-weight="700">${bold}</tspan> ${text}</text>`;
  return `<svg class="plan cutaway" viewBox="0 0 960 280" role="img" aria-label="Section through the bedroom 2 hall and the bedroom: the unit hangs in the hall, ducts take air to the slot at the sliding doors and bring it back from the slot at the bathroom wall">
<rect class="foam" x="${x0}" y="${foam}" width="${x1 - x0}" height="26"/><rect class="slab" x="${x0}" y="${slab}" width="${x1 - x0}" height="40"/><rect class="slab" x="${w0}" y="${under}" width="${w1 - w0}" height="${bottom - under}"/>
<path class="bolt" d="M${u0 + 14} ${under - 14} V${top + 10} M${u1 - 14} ${under - 14} V${top + 10}"/>${[320, 335, 350, 365].map((x) => `<circle class="pipe2" cx="${x}" cy="${under + 7}" r="5.5"/>`).join('')}
<rect class="box2" x="${u1}" y="${d0}" width="125" height="${d1 - d0}"/><rect class="box2" x="550" y="${d0}" width="42" height="${room - d0}"/>
<rect class="unit" x="${u0}" y="${top}" width="${u1 - u0}" height="${foot - top}"/><text class="in" x="${(u0 + u1) / 2}" y="${top + 24}">Unit</text>
<path class="back" d="M672 ${room - 4} V${mid} H255 V${mid - 26} H${u0 - 3}"/>
<path class="board" d="M${x0} ${room} H${u0 + 8} M${u1 - 8} ${room} H${w0} M${w1} ${room} H564 M578 ${room} H640 M704 ${room} H${x1}"/><path class="grille" d="M${u0 + 8} ${room} H${u1 - 8} M640 ${room} H704"/>
${arrow(571, room + 5, 32, '')}${arrow(672, room + 40, -32, 'in2')}
<text x="${(u0 + u1) / 2}" y="${room + 20}" text-anchor="middle">Service hatch</text><text x="571" y="${room + 56}" text-anchor="middle">Slot, air out</text><text x="672" y="${room + 56}" text-anchor="middle">Slot, air back</text><text class="head" x="${x0 + 4}" y="${bottom + 8}">Hall</text><text class="head" x="${w1 + 8}" y="${bottom + 8}">Bedroom 2</text><text x="${x0 + 8}" y="${slab + 26}">Concrete, with the roof insulation on top</text>
${left(ceiling.concrete, under - 14, `${ceiling.concrete.toFixed(2)} m`, 'concrete')}${left(seen, level(seen) - 4, `≈ ${seen.toFixed(2)} m`, 'underside of unit')}
${right(ceiling.finished, room, `${ceiling.finished.toFixed(2)} m`, 'ceiling everywhere')}</svg>`;
})();

const state = (v) => (v === 'Missing' ? '<span class="miss">Missing</span>' : v === 'Done' ? '<span class="done">Done</span>' : v);
const lengthOf = (id, key) => sum(units.find((u) => u.id === id)[key].flatMap((l) => l.slice(1).map(([x, y], i) => Math.hypot(x - l[i][0], y - l[i][1])))) * U;

const PHOTOS = [
  ['air-concealed', 'Concealed unit', 'FBA50A9, in both bedrooms and the learning space. The living space has the wider FBA140A'],
  ['air-controller', 'Wall controller', 'Madoka BRC1H52W, one for each concealed unit'],
  ['air-wall', 'Wall set in the laundry', 'FTXC35E with its outdoor unit RXC35E and remote control'],
  ['air-outdoor', 'Outdoor unit, bedrooms and learning space', 'RXM50R, one for each'],
  ['air-outdoor-large', 'Outdoor unit, living space', 'AZAS140MY1, three-phase'],
];

const year = airconUse(use.aircon);
const cooling = sum(year.map((x) => x.cooling));
const heating = sum(year.map((x) => x.heating));
const relays = loads.filter((l) => l.kind === 'aircon').map((l) => ({ ...l, where: devices.find((d) => d.id === l.relays[0]).location }));
if (relays.length !== ducted.length || relays.some((l) => units.find((u) => u.id === l.id)?.name !== l.name)) throw new Error('config/solar.json and config/hvac.json name different units');

const size = ([a, b, c]) => `${[a, b, c].map((v) => f1(v * 100).replace('.0', '')).join(' × ')} cm`;
const kinds = [units[0], small, wall];

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Air conditioning</title><style>${STYLE}
.plan .spot { font-size: 19px; fill: #1d2630; text-anchor: middle; } .plan .spot.strong { font-weight: 700; } .plan .spot.small { font-size: 16px; }
.plan .served { fill: #e6f1f8; } .plan .unit { fill: #1d5f96; stroke: #1d2630; stroke-width: 1.2; } .plan .hatch { fill: none; stroke: #1d2630; stroke-width: 2; stroke-dasharray: 5 3; } .plan .supply { fill: none; stroke: #6fa8dc; stroke-width: 9; stroke-linejoin: round; } .plan .back { fill: none; stroke: #2f8f5b; stroke-width: 5; stroke-dasharray: 11 6; stroke-linejoin: round; } .plan .grille2 { fill: #bfe3cd; stroke: #2f8f5b; stroke-width: 2; } .plan .slot { fill: none; stroke: #1d2630; stroke-width: 6; } .plan .pipe2 { fill: #e6c229; stroke: #1d2630; stroke-width: 1; } .plan .flow.in2 { stroke: #2f8f5b; } .plan .cutaway .back { stroke-width: 3; } .state td:nth-child(n+3) { white-space: nowrap; } .miss { color: #b02a1a; font-weight: 700; } .done { color: #1f7a45; font-weight: 700; } .steps li { margin-bottom: 3.2pt; } .plan .fanring { fill: none; stroke: #7a3e9d; stroke-width: 2; }
.plan .slab { fill: #d5dade; } .plan .foam { fill: #cfe3c0; } .plan .bolt { fill: none; stroke: #1d2630; stroke-width: 2; } .plan .board { fill: none; stroke: #1d2630; stroke-width: 4; } .plan .grille { fill: none; stroke: #1d2630; stroke-width: 4; stroke-dasharray: 5 4; } .plan .box2 { fill: #9fc3e8; stroke: #1d5f96; } .plan .glassline { fill: none; stroke: #257de0; stroke-width: 3; }
.plan .flow { fill: none; stroke: #257de0; stroke-width: 2.4; } .plan .dimline { fill: none; stroke: #1d2630; stroke-width: 1.4; } .plan .dimtext { font-weight: 700; text-anchor: end; } .cutaway text { font-size: 13.5px; } .plan .head { font-size: 15px; font-weight: 700; } .plan .in { fill: #fff; font-weight: 700; text-anchor: middle; } .plan text { fill: #1d2630; }
.boxed.big { grid-template-columns: 172mm 1fr; }
</style></head><body>
<h1>Air conditioning: what is left to do</h1>
<p class="meta">Five Daikin systems for cooling and heating. The units are in place, but the system is not finished. Read from eight site photos on ${photos} and the installer’s ceiling drawing.</p>

<h2>Where it stands</h2>
${table(['Unit', 'Hangs in', 'Unit in place', 'Copper pipes at the unit', 'Cable to outdoor unit', 'Drain', 'Air ducts and outlets', 'Wall controller'], units.map((u) => [`${u.id}, ${u.name.toLowerCase().replace(/^./, (x) => x.toUpperCase())}`, u.place, ...u.status.map(state)]), 'tight state')}
<p class="note"><strong>Still to pay: about ${hundreds(finishCost)}, VAT included,</strong> likely ${hundreds(finishCost * 0.8)} to ${hundreds(finishCost * 1.35)}, for the drains and the electrical work. Everything else is taken as covered by the installer’s contract. Get that in writing, above all for the air ducts and grilles. If the contract does not cover them, they would cost about ${thousands(money(finish.installer[0][1]))} more.</p>
<h3>Settle these four before any ceiling is closed</h3>
<ol class="tight">
<li><strong>Air ducts in writing.</strong> The photos show no duct, air box or grille yet. The contract should name them, room by room.</li>
<li><strong>Drains.</strong> Three drain ends hang open, and no drain pipe is visible. Without one, the units would drip onto the plasterboard.</li>
<li><strong>Ducts for the bedrooms.</strong> Their units hang in the laundry and in the hall, not where the drawing has them. The duct sizes must be worked out again for the longer runs.</li>
<li><strong>Power.</strong> The supply cables should be on the roof, but the outdoor units are not connected yet. The photos show empty conduits there, so check that all five supply cables and the four controller cables are in. If none are, add about €630.</li>
</ol>
<p><strong>The height is fine.</strong> With ${ceiling.concrete.toFixed(2)} m between the bare concrete floor and the concrete above, every unit fits above a ceiling at ${ceiling.finished.toFixed(2)} m.</p>

<h2 class="page">Plan: the units, and ducts to add</h2>
<figure class="plain">${layout}<figcaption class="meta">Unit positions are read from the site photos, to about 20 cm. Slots and the grille are where the installer’s drawing has them. Each blue or green line stands for several 150 mm ducts, and their route is a proposal.</figcaption></figure>
<p class="key"><b style="background:#1d5f96;height:8pt"></b>Indoor unit<b style="background:#6fa8dc"></b>Duct to the room<b style="background:#1d2630"></b>Slot, air out<b style="background:#2f8f5b"></b>Duct back, and slot or grille, air back<b style="background:#7a3e9d"></b>Fan</p>
<ul class="tight">
<li><strong>Dashed boxes are service hatches.</strong> Every unit must stay reachable for repair.</li>
<li><strong>The slots do not move.</strong> The lights were moved instead, and every light line is now at least 27 cm from a slot.</li>
<li><strong>Bedrooms and learning space:</strong> air comes out of a slot at the sliding doors and goes back through a slot on the opposite side. The drawing does not say which is which, so confirm it. The bedrooms no longer need a square grille.</li>
<li><strong>AC3 has the longest way:</strong> about ${Math.round(lengthOf('AC3', 'ducts'))} m to the slot in bedroom 1 and ${Math.round(lengthOf('AC3', 'back'))} m back, with three ducts each way.</li>
</ul>

<h2 class="page">The installer’s drawing against the site</h2>
<p style="max-width:none">The drawing shows the slots, grille and outlets. The units hang in other places than it shows, so the lengths and duct sizes on it have to be worked out again.</p>
${table(['Room', 'On the drawing', 'What does not fit yet', 'What to do'], [
  ['<strong>Bedrooms 1 and 2</strong>', 'Two slots of 3 m in each, with three 150 mm outlets', `At full speed, three ducts carry the air at about ${f1(speed(small))} m/s. About 3 m/s is advised for homes, so it could hiss. AC3 also hangs far from bedroom 1`, 'Ask for wider or more ducts, and for the pressure loss of the longest run'],
  ['<strong>Bedroom 2 hall</strong>', 'AC4 is drawn elsewhere', 'Only about 27 cm is free beside the unit. Three return ducts do not fit side by side there', 'Measure it. Ask for a flat duct, or a return box on the unit'],
  ['<strong>Learning space</strong>', 'Two slots of 3 m, with three 150 mm outlets', 'Short ducts, so this is the easiest room. The filter of AC2 is above the ceiling, inside the lines of light', 'Large hatch under the unit, about 80 × 55 cm'],
  ['<strong>Living room and kitchen</strong>', 'One slot of 3.5 m in each, with four 150 mm outlets', `With the corridor, AC1 feeds nine ducts, at about ${f1(speed(units[0]))} m/s. That is acceptable, if a little fast`, 'Keep the ducts clear of the steel supports of both fans'],
  ['<strong>Corridor</strong>', 'One slot of 1 m, and a return grille of 140 × 35 cm for AC1', `The grille is 35 cm deep, and only about 28 cm is free between the unit and the patio window. Ducts can cross in two layers at most: ${cm(2 * DUCT)} cm, with ${cm(above)} cm above the boards`, 'Measure the gap. A grille of 175 × 28 cm has the same area'],
], 'tight')}
<ul class="tight">
<li><strong>Slot type:</strong> the drawing names C2020/30. Ask for its data sheet: length, visible width, air and noise. The slots are drawn 3.5 m long but labelled 3 m, and the corridor slot 2.3 m but labelled 1 m.</li>
<li><strong>Fan pressure:</strong> the small units give 30 Pa as delivered and can be set up to 150 Pa. More pressure helps with long ducts but makes more noise.</li>
<li><strong>Bathrooms:</strong> the drawing also shows electric towel radiators and heating mats. They need their own circuits and thermostats. The mats are in the building work budget. The radiators are in no budget.</li>
</ul>

<h2 class="page">What is missing</h2>
${table(['Work', 'What the photos show', 'What to do', 'Who, and is it paid?'], [
  ['<strong>1. Drains</strong>', 'Open, insulated ends on AC1, AC3 and AC4. An open hose for AC5', `Insulated 32 mm pipe, falling 1 cm a metre, to a waste pipe with a trap: ${ducted.map((u) => `${u.id} to ${u.drainTo}`).join(', ')}, AC5 to ${wall.drainTo}. The four concealed units have a pump that lifts the water up to 62 cm`, 'Plumber. To pay'],
  ['<strong>2. Air to the rooms</strong>', 'No air box, duct or outlet on any unit', `An insulated air box on each unit, insulated ducts, and ${slotMetres} m of slots in the ceiling`, 'Installer. Taken as included'],
  ['<strong>3. Air back to the units</strong>', 'All four suck air straight from the space above the ceiling', 'Daikin does not allow this. The air must come back by duct from the same room, through a slot or grille, with a filter you can reach', 'Installer. Taken as included'],
  ['<strong>4. Power</strong>', 'Empty yellow conduits at the roof openings', 'A breaker with RCD and a roof switch for each outdoor unit, on the cable that is taken as in place. The power goes to the outdoor unit, which feeds the indoor one', 'Electrician. To pay'],
  ['<strong>5. Wall controllers</strong>', 'None visible. The control cable entry on AC1 is empty', 'Connect a controller in each room to its concealed unit. Check that the two-wire cable is there, apart from the power cables, and add the app’s contact cable', 'Electrician. To pay'],
  ['<strong>6. Laundry unit (AC5)</strong>', 'Pipes, cable and hose are left in the wall. No unit', 'Mount it after painting. Keep the hot water tank, inverter and panels out from under it', 'Installer. Included'],
  ['<strong>7. Roof</strong>', 'Five outdoor units stand loose, with pipe loops around them. The roof finish is not complete', 'Raise the units on feet above the finished roof, fix the pipes, cover them against the sun and seal the openings', 'Installer, with the roofer. Taken as included'],
  ['<strong>8. Start-up</strong>', 'It is not visible whether the pipes are joined on the roof', 'Pressure test with nitrogen, vacuum, open the refrigerant, test each unit, settings and papers', 'Installer. Taken as included'],
  ['<strong>9. Dust</strong>', 'The units stand open on a dusty site', 'Cover every open side with film today, and take it off before the first start', 'Builder'],
], 'tight')}
<p class="meta"><strong>Not visible in the photos:</strong> the cable and drain side of AC2, the wall boxes for the controllers, the switch panel, and the pipe ends at the outdoor units.</p>

<h2 class="page">Heights: the units against the ceiling</h2>
<figure class="plain">${section}<figcaption class="meta">Example: AC4. Heights are to scale, from the bare concrete floor. Widths are not. Yellow: conduits between the unit and the concrete. Green: the return ducts, which run beside the unit.</figcaption></figure>
<ul class="tight">
<li><strong>Measured on site:</strong> ${ceiling.concrete.toFixed(2)} m from the bare concrete floor to the concrete above, everywhere. With the ceiling at ${ceiling.finished.toFixed(2)} m, that leaves ${cm(space)} cm, or ${cm(space - ceiling.boards)} cm above the boards.</li>
<li><strong>The units fit.</strong> Each is ${f1(height * 100)} cm high and seems to hang about ${cm(ceiling.hang)} cm below the concrete, so its underside is at about ${seen.toFixed(2)} m. A ceiling at ${ceiling.finished.toFixed(2)} m needs ${lowest.toFixed(2)} m or more. Check one unit with a tape measure.</li>
<li><strong>The ducts fit in two layers.</strong> With insulation, a 150 mm duct is about ${cm(DUCT)} cm thick. Two on top of each other take ${cm(2 * DUCT)} cm of the ${cm(above)} cm. A third layer does not fit.</li>
<li><strong>No lower ceilings are needed.</strong> All rooms can have the same ceiling at ${ceiling.finished.toFixed(2)} m, or about ${(ceiling.finished - ceiling.floorBuildUp).toFixed(2)} m above the finished floor.</li>
<li><strong>Do not raise the ceilings.</strong> Where ducts cross, only about ${cm(above - 2 * DUCT)} cm is left for hangers and cables.</li>
</ul>

<h2 class="page">Order of work</h2>
<div class="cols"><div>
<h3>Now, with the ceilings open</h3>
<ol class="tight steps">
<li><strong>Cover the units</strong> against dust.</li>
<li><strong>Measure</strong> the place and height of each unit, and find where the empty conduits lead.</li>
<li><strong>Get a duct drawing</strong> from the installer, with duct sizes, air pressure and the return air of each room. The structural engineer approves the wall openings.</li>
<li><strong>Move units</strong> only if the drawing asks for it. Do this before the pipes are filled.</li>
<li><strong>Drains.</strong> Fix them first, because they need a steady fall. Pour water into each unit and check that it reaches the waste pipe.</li>
<li><strong>Air boxes and ducts.</strong> Keep them clear of the fan supports, light lines and hatches.</li>
<li><strong>Cables:</strong> check the power to the roof and the wall controllers, and add the app’s contact.</li>
<li><strong>Pressure test</strong> of all copper pipes, with a written result.</li>
<li><strong>Run every unit</strong> in cooling for an hour, and look for drips and noise.</li>
<li><strong>Take photos</strong> of every open ceiling with a tape measure in view. Then close it, with the hatches in place.</li>
</ol>
</div><div>
<h3>After painting</h3>
<ol class="tight steps" start="11">
<li><strong>Fit</strong> the slots, grilles, wall controllers and the laundry unit.</li>
<li><strong>Finish the roof:</strong> feet, pipe covers, sealed openings.</li>
<li><strong>Start and set up</strong> all five systems, and measure the air in each room.</li>
</ol>
<h3>Ask the installer in writing</h3>
<ul class="tight steps">
<li>Does the contract include all air boxes, air ducts, slots, return grilles and their fitting, in every room? “Pipe cover duct” is only a cover for the copper pipes.</li>
<li>Does it include the wall openings and service hatches?</li>
<li>Does it include the laundry unit, the roof work, pressure test and start-up?</li>
<li>How do three ducts pass AC4 in the bedroom 2 hall?</li>
<li>Where does each drain go?</li>
<li>What are the duct sizes, air speed and pressure loss with the units where they hang now?</li>
<li>Which slot is air out and which is air back in each room?</li>
<li>Has any pipe been pressure tested or filled yet?</li>
</ul>
</div></div>

<h2 class="page">Cost still to pay</h2>
${costTable(finish.toPay, 'Total, VAT included', 'tight')}
<ul class="tight">
<li><strong>This is a budget, not a quote.</strong> All figures here are estimates. Ask the plumber and the electrician for prices.</li>
<li><strong>Not included:</strong> a reserve, the units, the work in the installer’s contract, the plasterboard, a crane, and control by the app at about ${euro(control)}, which is in the solar specification.</li>
</ul>

<h2 class="page">Taken as covered by the installer’s contract</h2>
<p style="max-width:none">Use this as a checklist, and ask the installer to confirm each line in writing. The amounts are not in the budget. They show what the work would cost if it is not covered.</p>
${costTable(finish.installer, 'Total, if none of it is covered', 'dense')}
<p class="meta" style="max-width:none">A shop’s name links to the price seen online on ${checked}, in France or Germany. Greek prices and delivery will differ. Air boxes are made to order for each unit, so they should be ordered early.</p>

<h2 class="page">Photos of the equipment</h2>
<div class="products three">${PHOTOS.map(([file, title, text]) => `<figure><img src="images/product-${file}.jpg" alt="${title}"><figcaption><strong>${title}</strong>${text}</figcaption></figure>`).join('')}</div>
<p class="meta" style="margin-top:5mm">Product photos: Daikin and Klimaworld (wall set). Not to the same scale.</p>

<h2 class="page">Technical data</h2>
${table(['', ...kinds.map((u) => `${u.indoor} with ${u.outdoor}`)], [
  ['Rooms', 'Living space, dining area and kitchen', 'Bedroom 1, bedroom 2 and learning space', 'Laundry'],
  ['Cooling and heating', ...kinds.map((u) => `${f1(u.cooling)} kW and ${f1(u.heating)} kW`)],
  ['Electricity at full cooling', ...kinds.map((u) => `about ${f1(u.input)} kW`)],
  ['Seasonal efficiency', ...kinds.map((u) => (u.seer ? `SEER ${u.seer}, SCOP ${u.scop}` : 'On its energy label'))],
  ['Indoor unit, width × height × depth', ...kinds.map((u) => `${size(u.size)}, ${u.weight} kg`)],
  ['Outdoor unit, width × height × depth', ...kinds.map((u) => `${size(u.outdoorSize)}, ${u.outdoorWeight} kg`)],
  ['Air at full speed', ...kinds.map((u) => (u.air ? `${(u.air * 60).toLocaleString('en-GB')} m³ an hour` : 'Set by the remote control'))],
  ['Sound indoors, cooling', ...kinds.map((u) => `${u.sound[0]} to ${u.sound[1]} dB(A)`)],
  ['Sound outdoors, cooling', ...kinds.map((u) => `${u.outdoorSound} dB(A)`)],
  ['Refrigerant pipes', ...kinds.map((u) => `${u.pipes[0]} and ${u.pipes[1]} mm`)],
  ['Refrigerant', 'R32', 'R32', 'R32'],
  ['Supply', ...kinds.map((u) => u.supply)],
], 'tight')}
<p class="meta">Daikin’s figures for these models. Compare them with the labels on the units. The full power of the large set comes from a similar Daikin set.</p>
<p><strong>House supply:</strong> at full power all five take about ${Math.round(input)} kW together. The engineer must include this in the size of the supply, with the kitchen, pool and car.</p>

<h2 class="page">Checks and care</h2>
<div class="cols"><div>
<h3>Before the ceilings are closed</h3>
<ol class="tight">
<li>The labels on all units match the technical data.</li>
<li>The underside of each concealed unit is at least ${cm(ceiling.boards)} cm above its ceiling.</li>
<li>1 L of water poured into each drain pan reaches the waste pipe.</li>
<li>Each unit cools and heats, without a rattle.</li>
<li>All copper pipes and drains are insulated, with no gaps.</li>
<li>The filter, drain pan and electrical box can be reached.</li>
<li>Slots, grilles and hatches are marked on the ceiling plan together with the flush lines of light. Three hatches also give access to light drivers.</li>
<li>The control cable for the app is in place.</li>
<li>Take photos of every open ceiling, with a tape measure in view.</li>
</ol>
</div><div>
<h3>Papers to get from the installer</h3>
<ol class="tight">
<li>Pressure test, vacuum and leak check results.</li>
<li>Warranty papers for parts and labour, with the serial numbers.</li>
<li>Manuals, and the settings made on each unit.</li>
<li>Which breaker feeds which outdoor unit.</li>
</ol>
<h3>Care</h3>
<ol class="tight">
<li><strong>Every month in use:</strong> wash the filters.</li>
<li><strong>Every year:</strong> service, with the drains flushed and the salt rinsed off the outdoor coils.</li>
<li><strong>Water on the ceiling:</strong> switch the unit off and call the installer. The drain is probably blocked.</li>
<li><strong>In winter:</strong> run the ceiling fans slowly to bring the warm air down.</li>
<li><strong>Fresh air:</strong> open a window. These units only move the air in the room.</li>
</ol>
</div></div>

<h2 class="page">Control and electricity</h2>
<h3>At the wall</h3>
<p>Each concealed unit has a round Madoka controller for temperature, fan speed and timer. The laundry unit has its own remote control and Wi-Fi.</p>
<h3>In the Domus app</h3>
<p>With the solar extension, the app can start the four concealed units when there is spare solar power. Each unit already has a contact for this, so no extra interface is needed.</p>
${table(['Relay', 'Unit', 'Place', 'Connection'], relays.map((l) => [l.id, l.name, l.where, 'Dry contact of a Shelly 1 Gen4 to terminals T1 and T2']), 'tight')}
<ul class="tight">
<li><strong>Setting:</strong> on the wall controller set 12(22)-1 to 02, “ON/OFF operation”. The factory setting 01 would stop the unit when the contact closes.</li>
<li><strong>After that</strong> the contact turns the unit on and off, and the wall controller still works. The temperature is always set at the wall.</li>
<li><strong>Cable:</strong> two wires of 0.75 to 1.25 mm², apart from the power cables. Daikin asks for a contact that works at 15 V and 10 mA. Test it, and add a small signal relay if it is not reliable.</li>
<li><strong>Who does it:</strong> the air conditioning installer, so the warranty is not put at risk.</li>
</ul>
<h3>Electricity</h3>
<p>About ${kwh(cooling)} kWh a year for cooling and ${kwh(heating)} kWh for heating, or about ${tens((cooling + heating) * tariff.buy)} a year at €${tariff.buy.toFixed(2)} a kWh. This assumes the house is used all year. It comes from ten years of hourly temperatures, a well-insulated house and shaded glass. With the solar extension, much of the cooling runs on the roof’s own power.</p>

<h2 class="page">Sources</h2>
<p>Checked on ${checked}. Items marked * were read only as a search summary.</p>
<ul class="tight">
<li>Daikin data: ${link('https://www.daikin.eu/en_us/products/product.table.html/FBA-A(9).html', 'concealed units')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/FBA-A(9)---RXM-R.html', 'with RXM50R')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/FBA-A(9)---AZAS-MY1.html', 'with AZAS140')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/RXM-R.html', 'RXM50R')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/AZAS-MY1.html', 'AZAS140')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/FTXC-E.html', 'wall unit')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/RXC-E.html', 'its outdoor unit')}</li>
<li>Air ducts, drains, cables, service opening, contact T1 and T2: ${link('https://www.daikin.fr/content/dam/document-library/Installer-reference-guide/ac/sky-air/adea-a/ADEA-A.FBA-A.FBA-A(9)_Installer%20reference%20guide_4PEN550955-2D_English.pdf', 'Daikin installer guide for FBA-A')}</li>
<li>Prices: ${link('https://www.clim-planete.com/1956-plenum-soufflage-et-reprise-fba35-50-daikin.html', 'air box set for FBA50A')}, ${link('https://www.clim-planete.com/1959-plenum-soufflage-et-reprise-fba140-daikin.html', 'for FBA140A')}, ${link('https://www.growmart.eu/Sonodec-insulated-flexible-ducting-10-metres-diameter-150mm', 'insulated duct 150 mm')}</li>
<li>Air speed in ducts: ${link('https://www.engineeringtoolbox.com/duct-velocity-d_928.html', 'Engineering ToolBox')}*</li>
<li>Full power of the large set: about ${f1(units[0].input)} kW, from a similar 14 kW Daikin set*</li>
<li>Weather: ${use.aircon.source.replace('Degree-hours', 'degree-hours')}</li>
</ul>
</body></html>`;

await publish('air-conditioning', html);
