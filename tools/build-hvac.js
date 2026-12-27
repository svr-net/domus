// Builds docs/air-conditioning.html and .pdf from config/hvac.json: a record of the installed units and what depends on them.
import fs from 'node:fs';
import path from 'node:path';
import { airconUse } from './heat.js';
import { STYLE, euro, link, publish, table } from './page.js';

const read = (name) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', name), 'utf8'));
const { units, ceiling, checked } = read('hvac.json');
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
const control = Math.round(sum(costs.aircon.map(([, n, each]) => n * each)) * (1 + (costs.contingency ?? 0)) / 100) * 100;

// The bedroom fans are not fixed yet. A blade under the service opening would stop the grille from opening.
const REACH = 0.34; // the opening goes this far past the back of the unit, metres
const fans = circuits.filter((c) => c.kind === 'fan').flatMap((c) => c.fixtures.map((at) => ({ at, r: c.diameter / 2 / U })));
const middle = ([x0, y0, x1, y1]) => [(x0 + x1) / 2, (y0 + y1) / 2];
const clash = ducted.flatMap((u) => fans.filter(({ at: [x, y], r }) => {
  const [x0, y0, x1, y1] = [u.box[0], u.box[1], u.box[2], u.box[3] + REACH / U];
  return Math.hypot(x - Math.max(x0, Math.min(x, x1)), y - Math.max(y0, Math.min(y, y1))) < r;
}).map(({ at: [, y], r }) => ({ u, move: (u.box[3] + REACH / U + r - y) * U })));
if (clash.map((c) => c.u.id).join() !== 'AC3,AC4') throw new Error('The text about the bedroom fans no longer fits');
const move = Math.ceil(Math.max(...clash.map((c) => c.move)) * 10) * 10;

// Plan.
const poly = (list, cls = '') => `<polygon class="${cls}" points="${list.map((p) => p.join(',')).join(' ')}"/>`;
const inside = rooms.filter((r) => !r.outdoor);
const served = new Set(units.flatMap((u) => u.areas));
const rect = ([x0, y0, x1, y1], cls) => `<rect class="${cls}" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>`;
const NAMES = { bed1: [190, 600], bath1: [234, 760], utility: [585, 690], learning: [584, 560], living: [1000, 612], kitchen: [1078, 760], bath2: [1406, 760], bed2: [1450, 600], bath3: [748, 712] };
const layout = `<svg class="plan" viewBox="85 400 1470 450" role="img" aria-label="Plan with the five installed air conditioners and the ceiling fans">
${inside.map((r) => poly(r.outline, served.has(r.id) ? 'served' : '')).join('')}
${fans.map(({ at, r }) => `<circle class="fanring" cx="${at[0]}" cy="${at[1]}" r="${r}"/>`).join('')}
${ducted.map((u) => rect(u.box, 'unit')).join('')}
${ducted.map((u) => rect([u.box[0] - 1, u.box[3] - REACH / U, u.box[2] + 1, u.box[3] + REACH / U], 'hatch')).join('')}
${Object.entries(NAMES).map(([id, [x, y]]) => `<text class="spot" x="${x}" y="${y}">${rooms.find((r) => r.id === id).name}</text>`).join('')}
${ducted.map((u) => `<text class="spot strong" x="${middle(u.box)[0]}" y="424">${u.id}</text>`).join('')}<text class="spot strong" x="585" y="716">${wall.id}</text><text class="spot small" x="585" y="738">place not on the plan</text>
<text class="spot small" x="790" y="440">Pool side</text></svg>`;

// Section through the ceiling, 3 units to the centimetre. Heights as measured on site.
const S = 3;
const space = ceiling.concrete - ceiling.finished;
const lowest = ceiling.finished + ceiling.boards;
const spare = space - height - ceiling.boards;
if (spare < 0) throw new Error('The units do not fit above the planned ceiling');
const cut = (x0, title, insulated) => {
  const slab = 26, foam = slab + ceiling.slab * 100 * S, under = foam + (insulated ? ceiling.insulation * 100 * S : 0);
  const board = foam + space * 100 * S;
  const left = x0 + 26, right = x0 + 452, unitX = left + 126, unitW = small.size[2] * 100 * S * 0.72;
  const unitTop = under + 4, unitBottom = unitTop + height * 100 * S;
  const glass = foam + (ceiling.drawnConcrete - ceiling.floorBuildUp - ceiling.glassTop) * 100 * S;
  const arrow = (x, y, dy) => `<path class="flow" d="M${x} ${y} v${dy} m-6 ${dy > 0 ? -8 : 8} l6 ${dy > 0 ? 8 : -8} l6 ${dy > 0 ? -8 : 8}"/>`;
  const slotX = left + 62, grille0 = unitX + unitW - 70, grille1 = unitX + unitW + 70;
  return `<g><text class="head" x="${x0 + 4}" y="15">${title}</text>
<rect class="slab" x="${x0}" y="${slab}" width="${right - x0}" height="${foam - slab}"/>${insulated ? `<rect class="foam" x="${left}" y="${foam}" width="${right - left}" height="${under - foam}"/><text x="${left + 8}" y="${foam + 20}">Insulation, ${cm(ceiling.insulation)} cm</text>` : ''}
<rect class="slab" x="${x0}" y="${foam}" width="26" height="${glass - foam}"/><path class="glassline" d="M${x0 + 13} ${glass} V322"/>
<path class="bolt" d="M${unitX + 24} ${foam - 14} V${unitTop + 8} M${unitX + unitW - 24} ${foam - 14} V${unitTop + 8}"/>
${insulated ? '' : `<rect class="box2" x="${slotX - 26}" y="${unitTop + 6}" width="52" height="${board - unitTop - 8}"/><rect class="box2" x="${slotX + 26}" y="${unitTop + 10}" width="${unitX - slotX - 26}" height="42"/>`}
<rect class="unit${insulated ? ' wrong' : ''}" x="${unitX}" y="${unitTop}" width="${unitW}" height="${unitBottom - unitTop}"/><text class="in" x="${unitX + unitW / 2}" y="${(unitTop + unitBottom) / 2 + 5}">${cm(height * 10) / 10} cm high</text>
${insulated ? `<path class="board" d="M${left} ${board} H${right}"/><text class="bad" x="${unitX}" y="${unitBottom + 20}">Comes through the ceiling</text>` : `<path class="board" d="M${left} ${board} H${slotX - 8} M${slotX + 8} ${board} H${grille0} M${grille1} ${board} H${right}"/><path class="grille" d="M${grille0} ${board} H${grille1}"/>${arrow(slotX, board + 4, 34)}${arrow(grille1 - 34, board + 40, -34)}
<text x="${slotX + 14}" y="${board + 34}">Air out</text><text x="${right}" y="${board + 58}" text-anchor="end">Air back in, and service opening</text>`}
<path class="dimline" d="M${right - 26} ${under} V${board} M${right - 32} ${under} h12 M${right - 32} ${board} h12"/><text class="dimtext" x="${right - 38}" y="${(under + board) / 2 + 5}">${cm(space) - (insulated ? cm(ceiling.insulation) : 0)} cm</text>
<text x="${left + 8}" y="${slab + 42}">Concrete</text><text x="${x0 + 34}" y="318">Terrace window</text></g>`;
};
const section = `<svg class="plan cutaway" viewBox="0 0 960 330" role="img" aria-label="Two sections through the ceiling: the unit fits when it hangs right under the concrete, and does not fit below insulation">
${cut(0, 'Fits: unit right under the concrete', false)}${cut(494, 'Does not fit: insulation above the unit', true)}</svg>`;

// Picture with numbers. The points come from the renderer.
const POINTS = [[0.4466, 0.3425], [0.3413, 0.2685], [0.4585, 0.5479], [0.9054, 0.3678], [0.9302, 0.4672], [0.6168, 0.4787], [0.2815, 0.5646], [0.0517, 0.4031]];
const picture = `<svg class="box" viewBox="0 0 240 150" role="img" aria-label="Computer render of the space above the bedroom ceiling, with numbered parts"><image href="images/render-aircon.jpg" width="240" height="150"/>${POINTS.map(([x, y], i) => `<circle cx="${(x * 240).toFixed(1)}" cy="${(y * 150).toFixed(1)}" r="4.6"/><text x="${(x * 240).toFixed(1)}" y="${(y * 150 + 1.8).toFixed(1)}">${i + 1}</text>`).join('')}</svg>`;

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
.plan .served { fill: #e6f1f8; } .plan .unit { fill: #1d5f96; stroke: #1d2630; stroke-width: 1.2; } .plan .hatch { fill: none; stroke: #1d2630; stroke-width: 1.4; } .plan .fanring { fill: none; stroke: #7a3e9d; stroke-width: 2; }
.plan .slab { fill: #d5dade; } .plan .foam { fill: #cfe3c0; } .plan .bolt { fill: none; stroke: #1d2630; stroke-width: 2; } .plan .board { fill: none; stroke: #1d2630; stroke-width: 4; } .plan .grille { fill: none; stroke: #1d2630; stroke-width: 4; stroke-dasharray: 5 4; } .plan .box2 { fill: #9fc3e8; stroke: #1d5f96; } .plan .glassline { fill: none; stroke: #257de0; stroke-width: 3; }
.plan .wrong { fill: #b02525; } .plan .bad { fill: #c92a2a; font-weight: 700; } .plan .flow { fill: none; stroke: #257de0; stroke-width: 2.4; } .plan .dimline { fill: none; stroke: #1d2630; stroke-width: 1.4; } .plan .dimtext { font-weight: 700; text-anchor: end; } .cutaway text { font-size: 13.5px; } .plan .head { font-size: 15px; font-weight: 700; } .plan .in { fill: #fff; font-weight: 700; text-anchor: middle; } .plan text { fill: #1d2630; }
.boxed.big { grid-template-columns: 172mm 1fr; }
</style></head><body>
<h1>Air conditioning: the installed system</h1>
<p class="meta">Five Daikin systems for cooling and heating, already installed. A record of the units, and what the ceilings, fans and app must respect.</p>

<h2>What is installed</h2>
${table(['Unit', 'Room', 'Indoor unit', 'Outdoor unit', 'Cooling', 'Heating', 'Supply'], units.map((u) => [u.id, u.name, `Daikin ${u.indoor}, ${u.type === 'wall' ? 'on the wall' : 'above the ceiling'}`, u.outdoor, `${f1(u.cooling)} kW`, `${f1(u.heating)} kW`, u.supply]), 'tight')}
<p class="note"><strong>Nothing to buy.</strong> The units and their installation are not in the project budget. The only extra is control by the app, about ${euro(control)}, in the solar specification.</p>
<h3>What still depends on these units</h3>
<ul class="tight">
<li><strong>Ceiling at ${ceiling.finished.toFixed(2)} m.</strong> It works if no unit hangs lower than ${lowest.toFixed(2)} m, both from the bare concrete floor. Check this before the steel channels go up.</li>
<li><strong>Bedroom fans.</strong> Check their place against the units before the anchors are drilled.</li>
<li><strong>Service openings.</strong> Each concealed unit needs one large enough to repair it.</li>
<li><strong>Control cable.</strong> Add it now, while the ceilings are open.</li>
</ul>

<h2 class="page">Where the units are</h2>
<figure class="plain">${layout}<figcaption class="meta">Blue: indoor units, where the electrical plan shows them. Outlined squares: service openings. Purple: planned ceiling fans. Correct this plan if a unit was installed somewhere else.</figcaption></figure>
<ul class="tight">
<li><strong>Bedroom fans.</strong> On this plan the blades turn under the edge of the service opening, so the grille could not open fully. If the units are really here, fix each fan about ${move} cm further from the window.</li>
<li><strong>Living space fans.</strong> Both are clear of the unit.</li>
<li><strong>Not on the electrical plan:</strong> the laundry unit, the outdoor units and the wall controllers. Photograph and measure them, so they can be added here.</li>
<li><strong>Laundry.</strong> The hot water tank and the electrical panels must not stand below the wall unit, so a leak cannot reach them.</li>
</ul>

<h2 class="page">The ceiling below the units</h2>
<figure class="plain">${section}<figcaption class="meta">Vertical sizes to scale, from the site measurements, the architect’s section and Daikin’s data. Heights are from the bare concrete floor.</figcaption></figure>
<ul class="tight">
<li><strong>Measured on site from the bare concrete floor:</strong> ${ceiling.concrete.toFixed(2)} m to the concrete above, with the finished ceiling planned at ${ceiling.finished.toFixed(2)} m. That leaves ${cm(space)} cm. A unit needs ${cm(height * 10) / 10} cm, and the steel channel and plasterboard about ${cm(ceiling.boards)} cm. Only ${f1(spare * 100)} cm is left over.</li>
<li><strong>Check now:</strong> the underside of every concealed unit must be at ${lowest.toFixed(2)} m or higher, from the bare concrete floor. If one hangs lower, raise it, or lower the whole ceiling of that room by the same amount.</li>
<li><strong>Insulation:</strong> the architect’s section draws ${cm(ceiling.insulation)} cm under the concrete. That does not fit with these units. Confirm that it is on top of the roof. If it must go below, these ceilings come down to ${(ceiling.finished - ceiling.insulation).toFixed(2)} m, and the units must be lowered.</li>
<li><strong>Room height:</strong> insulation, screed and tiles add about ${cm(ceiling.floorBuildUp)} cm to the floor on the drawing. The finished rooms are then about ${(ceiling.finished - ceiling.floorBuildUp).toFixed(2)} m high. The drawing itself has ${ceiling.drawnConcrete.toFixed(2)} m from bare floor to concrete.</li>
<li><strong>Ceiling fans</strong> need a steel support in this space, from the concrete down to the board. See the lighting specification.</li>
</ul>

<h2 class="page">Above a bedroom ceiling</h2>
<div class="boxed big"><figure class="plain">${picture}<figcaption class="meta">Computer render, not a photo of the house. Bedroom 1 from above, with the concrete taken off except on the left. Air box, grille and pipe routes are typical and can differ from the real ones.</figcaption></figure><div>
<ol class="tight">
<li>Concealed unit on four rods from the concrete</li>
<li>Air box above the slot by the window</li>
<li>Hinged grille with filter, also the service opening</li>
<li>Insulated copper pipes to the outdoor unit</li>
<li>Drain pipe, falling at least 1 cm a metre</li>
<li>Relay for the app</li>
<li>Plasterboard on steel channels</li>
<li>Concrete</li>
</ol>
<h3>Service opening</h3>
<p>Daikin asks for an opening 68 cm deep and as wide as the unit, and 50 cm free on the pipe side. A 40 × 40 cm hatch is too small.</p>
</div></div>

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
<li>The labels on all units match the list on page 1.</li>
<li>The underside of each concealed unit is at ${lowest.toFixed(2)} m or higher, from the bare concrete floor.</li>
<li>Pour 1 L of water into each drain pan. It leaves by itself.</li>
<li>Each unit cools and heats, without a rattle.</li>
<li>All copper pipes and drains are insulated, with no gaps.</li>
<li>The filter, drain pan and electrical box can be reached.</li>
<li>Air slots and grilles are marked on the ceiling plan, clear of the edge lights and curtains.</li>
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
<li>Service opening, drains, contact T1 and T2: ${link('https://www.daikin.fr/content/dam/document-library/Installer-reference-guide/ac/sky-air/adea-a/ADEA-A.FBA-A.FBA-A(9)_Installer%20reference%20guide_4PEN550955-2D_English.pdf', 'Daikin installer guide for FBA-A')}</li>
<li>Full power of the large set: about ${f1(units[0].input)} kW, from a similar 14 kW Daikin set*</li>
<li>Weather: ${use.aircon.source.replace('Degree-hours', 'degree-hours')}</li>
</ul>
</body></html>`;

await publish('air-conditioning', html);
