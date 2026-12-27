// Builds docs/air-conditioning.html and .pdf from config/hvac.json: the units, how they fit above a flat ceiling, and cost.
import fs from 'node:fs';
import path from 'node:path';
import { airconUse } from './heat.js';
import { STYLE, euro, link, publish, table } from './page.js';

const read = (name) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', name), 'utf8'));
const { units, ceiling, air, load, pipes, costs } = read('hvac.json');
const { plan, rooms, circuits } = read('house.json');
const { use, tariff, loads, devices } = read('solar.json');
const sum = (list) => list.reduce((a, b) => a + b, 0);
const U = plan.metresPerUnit;
const hundred = (v) => euro(Math.round(v / 100) * 100);
const tens = (v) => euro(Math.round(v / 10) * 10);
const kwh = (v) => (Math.round(v / 50) * 50).toLocaleString('en-GB');
const f1 = (v) => v.toFixed(1);
const cm = (v) => Math.round(v * 100);
const ducted = units.filter((u) => u.type === 'concealed');
const [big] = units;
const small = units.find((u) => u.indoor.startsWith('FBA50'));
const wall = units.find((u) => u.type === 'wall');
const height = small.size[1];

// Money.
const middle = ([x0, y0, x1, y1]) => [(x0 + x1) / 2, (y0 + y1) / 2];
const run = (u) => { const [x, y] = middle(u.box); return (Math.abs(x - u.outside[0]) + Math.abs(y - u.outside[1])) * U + pipes.rise; };
const metres = Math.ceil(sum(units.map(run)));
const GROUPS = [['units', 'Units'], ['air', 'Air outlets and ducts'], ['pipes', 'Pipes and drains'], ['electrical', 'Electrical'], ['labour', 'Labour']];
const count = ([, n]) => n ?? metres;
const groupSum = (key) => sum(costs[key].map((row) => count(row) * row[2]));
const net = sum(GROUPS.map(([key]) => groupSum(key)));
const total = net * (1 + costs.contingency);
const range = `${hundred(total * 0.8)} to ${hundred(total * 1.25)}`;
const costRows = GROUPS.flatMap(([key, name]) => [
  ...costs[key].map((row) => [row[0], count(row), `€${row[2].toLocaleString('en-GB', { minimumFractionDigits: 2 })}`, euro(count(row) * row[2]), row[3].replace(' ', '&nbsp;'), row[4]]),
  [`<strong>${name}</strong>`, '', '', `<strong>${euro(groupSum(key))}</strong>`, '', ''],
]);

// Size check: a rough peak for each room on a hot, sunny day.
const areaOf = (id) => { const o = rooms.find((r) => r.id === id).outline; return (Math.abs(sum(o.map((p, i) => p[0] * o[(i + 1) % o.length][1] - o[(i + 1) % o.length][0] * p[1]))) / 2) * U * U; };
const check = units.map((u) => {
  const floor = sum(u.areas.map(areaOf));
  const peak = (u.load.front * load.front + u.load.glass * load.glass + floor * load.floor + u.load.people * load.person + u.load.equipment) / 1000;
  return { u, floor, peak, ratio: u.cooling / peak };
});
const installed = sum(units.map((u) => u.cooling));
const peak = sum(check.map((c) => c.peak));
const input = sum(units.map((u) => u.input));

// Air outlets.
const outlet = (u) => {
  const flow = u.air / 60;
  const slot = flow / air.supplySpeed / (air.slots * air.slotWidth);
  const grille = [u.size[0] + 0.06, 0.68];
  if (flow / air.returnSpeed > grille[0] * grille[1] * air.grilleOpen) throw new Error(`The return grille of ${u.id} is too small`);
  const drawn = sum(u.slots.map(([x0, y0, x1, y1]) => Math.hypot(x1 - x0, y1 - y0) * U));
  if (drawn < slot - 0.1) throw new Error(`The slots of ${u.id} are drawn too short`);
  return { slot, grille };
};
const slotMetres = Math.ceil(sum(ducted.map((u) => outlet(u).slot)));
if (costs.air[0][1] !== slotMetres) throw new Error(`Expected ${slotMetres} m of slots in the cost`);

// The fans hang below the ceiling. Keep the service openings clear of their blades.
const fans = circuits.filter((c) => c.kind === 'fan').flatMap((c) => c.fixtures.map((at) => ({ at, r: c.diameter / 2 / U })));
const clash = ([x0, y0, x1, y1]) => fans.some(({ at: [x, y], r }) => Math.hypot(x - Math.max(x0, Math.min(x, x1)), y - Math.max(y0, Math.min(y, y1))) < r);
for (const u of ducted) {
  if (clash([u.box[0], u.box[1], u.box[2], u.box[3] + 0.34 / U])) throw new Error(`A fan turns under the service opening of ${u.id}`);
}
const moved = ducted.filter((u) => clash(u.drawn));

// Plan.
const poly = (list, cls = '') => `<polygon class="${cls}" points="${list.map((p) => p.join(',')).join(' ')}"/>`;
const inside = rooms.filter((r) => !r.outdoor);
const served = new Set(units.flatMap((u) => u.areas));
const rect = ([x0, y0, x1, y1], cls) => `<rect class="${cls}" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>`;
const NAMES = { bed1: [190, 600], bath1: [234, 760], utility: [470, 712], learning: [642, 540], living: [925, 600], kitchen: [1078, 760], bath2: [1406, 760], bed2: [1450, 600], bath3: [736, 712] };
const tag = (u, [x, y], cls = '') => `<text class="spot strong ${cls}" x="${x}" y="${y}">${u.id}</text>`;
const LINE = { AC1: 630, AC2: 622, AC3: 630, AC4: 630 };
const route = (u) => { const [x, y] = [middle(u.box)[0], u.box[3]]; const [ox, oy] = u.outside; return u.type === 'wall' ? `M${x} ${y} V${oy} H${ox}` : `M${x} ${y} V${LINE[u.id]} H${ox} V${oy}`; };
const layout = `<svg class="plan" viewBox="85 396 1470 486" role="img" aria-label="Plan with the five air conditioners, their air slots and outdoor units">
${inside.map((r) => poly(r.outline, served.has(r.id) ? 'served' : '')).join('')}
${fans.map(({ at, r }) => `<circle class="fanring" cx="${at[0]}" cy="${at[1]}" r="${r}"/>`).join('')}
${ducted.map((u) => rect(u.drawn, 'before')).join('')}
${units.map((u) => `<path class="copper" d="${route(u)}"/>`).join('')}
<path class="channel" d="M${big.duct.map((p) => p.join(' ')).join(' L')}"/>
${ducted.map((u) => u.slots.map(([x0, y0, x1, y1]) => `<path class="slot" d="M${x0} ${y0} L${x1} ${y1}"/>`).join('')).join('')}
${units.map((u) => rect(u.box, 'unit')).join('')}
${ducted.map((u) => rect([u.box[0] - 1, u.box[3] - 0.34 / U, u.box[2] + 1, u.box[3] + 0.34 / U], 'hatch')).join('')}
${units.map((u) => `<rect class="out" x="${u.outside[0] - 20}" y="${u.outside[1] - 9}" width="40" height="18"/>`).join('')}
${Object.entries(NAMES).map(([id, [x, y]]) => `<text class="spot" x="${x}" y="${y}">${id === 'living' ? 'Living' : rooms.find((r) => r.id === id).name.replace(' space', '')}</text>`).join('')}
${ducted.map((u) => tag(u, [middle(u.box)[0], 424])).join('')}${tag(wall, [617, 730])}
${units.map((u) => tag(u, [u.outside[0], u.outside[1] + 30], 'small')).join('')}
<text class="spot small" x="790" y="440">Pool side</text></svg>`;

// Section through the ceiling, 3 units to the centimetre.
const S = 3;
const cut = (x0, title, top, fits) => {
  const slab = 26, foam = slab + ceiling.slab * 100 * S, under = foam + ceiling.insulation * 100 * S;
  const board = under + top * 100 * S;
  const left = x0 + 26, right = x0 + 452, unitX = left + 126, unitW = small.size[2] * 100 * S * 0.72;
  const unitTop = under + 6, unitBottom = unitTop + height * 100 * S;
  const glass = under + (ceiling.drawn + ceiling.free - ceiling.glassTop) * 100 * S;
  const arrow = (x, y, dy) => `<path class="flow" d="M${x} ${y} v${dy} m-6 ${dy > 0 ? -8 : 8} l6 ${dy > 0 ? 8 : -8} l6 ${dy > 0 ? -8 : 8}"/>`;
  const slotX = left + 62, grille0 = unitX + unitW - 70, grille1 = unitX + unitW + 70;
  return `<g><text class="head" x="${x0 + 4}" y="15">${title}</text>
<rect class="slab" x="${x0}" y="${slab}" width="${right - x0}" height="${foam - slab}"/><rect class="foam" x="${left}" y="${foam}" width="${right - left}" height="${under - foam}"/>
<rect class="slab" x="${x0}" y="${foam}" width="26" height="${glass - foam}"/><path class="glassline" d="M${x0 + 13} ${glass} V322"/>
<path class="bolt" d="M${unitX + 24} ${foam - 14} V${unitTop + 8} M${unitX + unitW - 24} ${foam - 14} V${unitTop + 8}"/>
${fits ? `<rect class="box2" x="${slotX - 26}" y="${unitTop + 6}" width="52" height="${board - unitTop - 8}"/><rect class="box2" x="${slotX + 26}" y="${unitTop + 10}" width="${unitX - slotX - 26}" height="42"/>` : ''}
<rect class="${fits ? 'unit' : 'unit wrong'}" x="${unitX}" y="${unitTop}" width="${unitW}" height="${unitBottom - unitTop}"/><text class="in" x="${unitX + unitW / 2}" y="${(unitTop + unitBottom) / 2 + 5}">${cm(height * 10) / 10} cm high</text>
${fits ? `<path class="board" d="M${left} ${board} H${slotX - 8} M${slotX + 8} ${board} H${grille0} M${grille1} ${board} H${right}"/><path class="grille" d="M${grille0} ${board} H${grille1}"/>${arrow(slotX, board + 4, 34)}${arrow(grille1 - 34, board + 40, -34)}
<text x="${slotX + 14}" y="${board + 34}">Air out, by the window</text><text x="${right}" y="${board + 58}" text-anchor="end">Return grille, also the service opening</text>`
    : `<path class="board" d="M${left} ${board} H${right}"/><text class="bad" x="${unitX}" y="${unitBottom + 20}">Comes through the ceiling</text>`}
<path class="dimline" d="M${right - 26} ${under} V${board} M${right - 32} ${under} h12 M${right - 32} ${board} h12"/><text class="dimtext" x="${right - 38}" y="${(under + board) / 2 + 5}">${cm(top)} cm</text>
<text x="${left + 8}" y="${slab + 42}">Concrete</text><text x="${left + 8}" y="${foam + 20}">Insulation, ${cm(ceiling.insulation)} cm</text><text x="${x0 + 34}" y="318">Terrace window</text></g>`;
};
const section = `<svg class="plan cutaway" viewBox="0 0 960 330" role="img" aria-label="Two sections through the ceiling: the unit does not fit above a ceiling at 3.00 m under insulation, and fits above one at 2.90 m">
${cut(0, `As drawn: ceiling at ${ceiling.drawn.toFixed(2)} m`, ceiling.free, false)}${cut(494, `Proposal: whole ceiling at ${ceiling.proposed.toFixed(2)} m`, ceiling.drawn - ceiling.proposed + ceiling.free, true)}</svg>`;
if (ceiling.drawn - ceiling.proposed + ceiling.free < ceiling.needed - 1e-9) throw new Error('The proposed ceiling is too high for the units');

// Picture with numbers. The points come from the renderer.
const POINTS = [[0.6828, 0.3222], [0.3413, 0.2685], [0.7181, 0.5189], [0.9054, 0.3678], [0.9302, 0.4672], [0.839, 0.4554], [0.2815, 0.5646], [0.0431, 0.3648]];
const picture = `<svg class="box" viewBox="0 0 240 150" role="img" aria-label="Computer render of the space above the bedroom ceiling, with numbered parts"><image href="images/render-aircon.jpg" width="240" height="150"/>${POINTS.map(([x, y], i) => `<circle cx="${(x * 240).toFixed(1)}" cy="${(y * 150).toFixed(1)}" r="4.6"/><text x="${(x * 240).toFixed(1)}" y="${(y * 150 + 1.8).toFixed(1)}">${i + 1}</text>`).join('')}</svg>`;

const PHOTOS = [
  ['air-concealed', 'Concealed unit', 'Hidden above the ceiling. FBA50A9. The living space has the wider FBA140A'],
  ['air-controller', 'Wall controller', 'Madoka BRC1H52W, one for each concealed unit'],
  ['air-wall', 'Wall set for the laundry', 'FTXC35E with its outdoor unit RXC35E and remote control'],
  ['air-outdoor', 'Outdoor unit, bedrooms and learning space', 'RXM50R, 73 × 95 × 40 cm, 49 kg'],
  ['air-outdoor-large', 'Outdoor unit, living space', 'AZAS140MY1, 99 × 94 × 32 cm, 77 kg, three-phase'],
  ['air-slot', 'Air slot without a visible frame', 'Before it is plastered into the ceiling. Example, with one slot'],
];

const year = airconUse(use.aircon);
const cooling = sum(year.map((x) => x.cooling));
const heating = sum(year.map((x) => x.heating));
const relays = loads.filter((l) => l.kind === 'aircon').map((l) => ({ ...l, where: devices.find((d) => d.id === l.relays[0]).location }));
if (relays.length !== ducted.length || relays.some((l) => units.find((u) => u.id === l.id)?.name !== l.name)) throw new Error('config/solar.json and config/hvac.json name different units');

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Air conditioning</title><style>${STYLE}
.plan .spot { font-size: 19px; fill: #1d2630; text-anchor: middle; } .plan .spot.strong { font-weight: 700; } .plan .spot.small { font-size: 16px; }
.plan .served { fill: #e6f1f8; } .plan .unit { fill: #1d5f96; stroke: #1d2630; stroke-width: 1.2; } .plan .before { fill: none; stroke: #8a97a5; stroke-width: 1.6; stroke-dasharray: 5 4; } .plan .hatch { fill: none; stroke: #1d2630; stroke-width: 1.4; }
.plan .slot { fill: none; stroke: #257de0; stroke-width: 7; } .plan .channel { fill: none; stroke: #9fc3e8; stroke-width: 9; } .plan .copper { fill: none; stroke: #d9480f; stroke-width: 2; } .plan .fanring { fill: none; stroke: #7a3e9d; stroke-width: 2; } .plan .out { fill: #fff3dc; stroke: #d9480f; stroke-width: 2; }
.plan .slab { fill: #d5dade; } .plan .foam { fill: #cfe3c0; } .plan .bolt { fill: none; stroke: #1d2630; stroke-width: 2; } .plan .board { fill: none; stroke: #1d2630; stroke-width: 4; } .plan .grille { fill: none; stroke: #1d2630; stroke-width: 4; stroke-dasharray: 5 4; } .plan .box2 { fill: #9fc3e8; stroke: #1d5f96; } .plan .glassline { fill: none; stroke: #257de0; stroke-width: 3; }
.plan .wrong { fill: #b02525; } .plan .bad { fill: #c92a2a; font-weight: 700; } .plan .flow { fill: none; stroke: #257de0; stroke-width: 2.4; } .plan .dimline { fill: none; stroke: #1d2630; stroke-width: 1.4; } .plan .dimtext { font-weight: 700; text-anchor: end; } .cutaway text { font-size: 13.5px; } .plan .head { font-size: 15px; font-weight: 700; } .plan .in { fill: #fff; font-weight: 700; text-anchor: middle; } .plan text { fill: #1d2630; }
.boxed.big { grid-template-columns: 172mm 1fr; } .names td:first-child { white-space: nowrap; }
</style></head><body>
<h1>Air conditioning: units, ceiling and cost</h1>
<p class="meta">Five Daikin systems for cooling and heating. For pricing and for review by the installer before the ceilings are closed.</p>

<h2>What it includes</h2>
<ul class="tight">
<li><strong>Four units hidden above the ceiling:</strong> bedroom 1, bedroom 2, the learning space, and one large unit for the living space, dining area and kitchen. The electrical plan shows them in these rooms.</li>
<li><strong>One wall unit in the laundry,</strong> where the electrical equipment gives off heat.</li>
<li><strong>Flat ceilings, no boxes or steps.</strong> You see only thin air slots by the windows and one flush grille per room.</li>
<li><strong>A decision is needed first:</strong> as drawn, the free space above the ceiling is ${cm(ceiling.free)} cm, and the units are ${cm(height * 10) / 10} cm high.</li>
</ul>
${table(['Unit', 'Room', 'Indoor unit', 'Outdoor unit', 'Cooling', 'Heating', 'Supply'], units.map((u) => [u.id, u.name, `Daikin ${u.indoor}, ${u.type === 'wall' ? 'on the wall' : 'concealed'}`, u.outdoor, `${f1(u.cooling)} kW`, `${f1(u.heating)} kW`, u.outdoor.endsWith('Y1') ? '400 V, three-phase' : '230 V']), 'tight')}
<p class="note"><strong>Budget: about ${hundred(total)} including VAT and installation.</strong> Likely range ${range}. If the units are already bought, about ${hundred((net - groupSum('units')) * (1 + costs.contingency))} of this remains, for air outlets, pipes, electrical work and labour.</p>

<h2 class="page">Where the units go</h2>
<figure class="plain">${layout}<figcaption class="meta">Blue boxes: indoor units. Thick blue lines: air slots. Outlined squares: return grilles. Orange: pipes and outdoor units. Purple: ceiling fans. Dashed: places on the electrical plan.</figcaption></figure>
<ul class="tight">
<li><strong>${moved.map((u) => u.name).join(' and ').replace('and Bedroom', 'and bedroom')}: move the unit about 1 m to the side.</strong> On the electrical plan it is above the edge of the ceiling fan, so the blades would turn under the service opening.</li>
<li><strong>Outdoor units are not on the drawings.</strong> Proposed on the ground at the back, away from the pool and bedroom windows. The installer checks the free space each one needs and that hot air can escape.</li>
<li><strong>Pipe lengths on this plan:</strong> ${units.map((u) => `${u.id} ${Math.round(run(u))} m`).join(', ')}. Daikin allows 30 m for the concealed sets and 20 m for the laundry.</li>
<li><strong>The laundry unit</strong> must not hang above the hot water tank or the electrical panels, so a leak cannot reach them.</li>
</ul>

<h2 class="page">Fitting the units above a flat ceiling</h2>
<figure class="plain">${section}<figcaption class="meta">Vertical sizes to scale, from the architect’s section and Daikin’s data. The fans hang from the concrete on rods that pass through the ceiling.</figcaption></figure>
${table(['If the site shows', 'Do this', 'Result'], [
  [`<strong>Insulation under the concrete,</strong> as in the section`, `Lower the whole ceiling to ${ceiling.proposed.toFixed(2)} m in both bedrooms, the learning space, and the living space with the kitchen and corridor. The other rooms can stay at ${ceiling.drawn.toFixed(2)} m, because only pipes cross them`, `${cm(ceiling.needed)} cm free, still flat, and still ${cm(ceiling.proposed - ceiling.glassTop)} cm above the glass. <strong>Recommended</strong>`],
  ['<strong>Insulation on top of the roof,</strong> bare concrete below', `Keep the ceiling at ${ceiling.drawn.toFixed(2)} m`, `${cm(ceiling.free + ceiling.insulation)} cm free, just enough`],
  ['Insulation under the concrete, and 2.90 m is too low for you', 'Order slimmer units, such as Daikin FDXM50F, 20 cm high', 'Ceiling at about 2.95 m. The largest is 6 kW, so the living space would need two'],
], 'tight')}
<p><strong>Do not cut away the insulation above a unit.</strong> It leaves a cold patch where water can condense in winter.</p>

<h2 class="page">How a bedroom unit is installed</h2>
<div class="boxed big"><figure class="plain">${picture}<figcaption class="meta">Computer render, to scale, not a photo. Bedroom 1 from above. The concrete is taken off, except on the left.</figcaption></figure><div>
<ol class="tight">
<li>Concealed unit on four rods from the concrete</li>
<li>Air box above the slot by the window</li>
<li>Hinged return grille with filter. It is also the service opening</li>
<li>Insulated copper pipes to the outdoor unit</li>
<li>Drain pipe, falling at least 1 cm a metre</li>
<li>Relay for the app</li>
<li>Plasterboard on steel channels</li>
<li>Concrete, with insulation below</li>
</ol>
<h3>Room to work</h3>
<p>Daikin asks for 50 cm free on the pipe side and an opening 68 cm deep below the back of the unit. A 40 × 40 cm hatch is too small.</p>
</div></div>

<h2 class="page">Photos of the equipment</h2>
<div class="products three">${PHOTOS.map(([file, title, text]) => `<figure><img src="images/product-${file}.jpg" alt="${title}"><figcaption><strong>${title}</strong>${text}</figcaption></figure>`).join('')}</div>
<p class="meta" style="margin-top:5mm">Photos: Daikin, Klimaworld (wall set) and Air Diffusers (slot). Not to the same scale.</p>

<h2 class="page">Is the size right?</h2>
<p>The five units can cool with ${f1(installed)} kW together. A rough check of a hot, sunny day gives about ${Math.round(peak)} kW.</p>
${table(['Unit', 'Room', 'Floor area', 'Rough need', 'Unit chosen', 'Chosen ÷ need'], check.map(({ u, floor, peak: p, ratio }) => [u.id, `${u.name}${u.areas.includes('corridor') ? ', with the corridor' : ''}`, `${Math.round(floor)} m²`, `${f1(p)} kW`, `${f1(u.cooling)} kW`, `${f1(ratio)} times`]), 'tight')}
<ul class="tight">
<li><strong>The units look about twice as large as needed.</strong> They cool a hot house quickly. But a unit that is too large switches on and off more and dries the air less.</li>
<li><strong>Ask the installer for the calculation room by room</strong> before you order. From this rough check, the 3.4 kW FBA35A could suit the bedrooms and learning space, and the 9.5 kW FBA100A the living space.</li>
<li><strong>The ceiling problem stays the same.</strong> The smaller models have the same case, so all of this plan still fits.</li>
<li>Assumed for each square metre: ${load.front} W for terrace glass under the veranda roof, ${load.glass} W for other glass, ${load.floor} W of floor for roof, walls and fresh air. Also ${load.person} W for each person, and heat from equipment.</li>
</ul>
<h3>Air outlets</h3>
${table(['Unit', 'Air at full speed', 'Slots, two of 20 mm side by side', 'Return grille', 'Sound in the room'], ducted.map((u) => { const o = outlet(u); return [`${u.id}, ${u.name.toLowerCase()}`, `${u.air * 60} m³ an hour`, `${f1(o.slot)} m${u.slots.length > 1 ? ', shared between the living space window and the kitchen' : ', by the window'}`, `${o.grille[0].toFixed(2)} × ${o.grille[1].toFixed(2)} m`, `${u.sound[0]} to ${u.sound[1]} dB(A)`]; }), 'tight')}
<p class="meta">Sized for quiet air: ${air.supplySpeed} m/s in the slots and ${air.returnSpeed} m/s in the grille. The slot maker confirms the length. Sound is Daikin’s figure for the unit alone.</p>

<h2 class="page">Equipment requirements</h2>
${table(['Part', 'Requirement'], [
  ['Outdoor units', 'One for each indoor unit, so every room works alone. The RXM50R is marked as archived on Daikin’s site, so ask for the current model and check the match'],
  ['Slots', 'White aluminium without a visible frame, two slots of 20 mm, with an insulated air box behind. Blades that can turn the air away from the bed'],
  ['Return grilles', 'Flush, hinged, with a washable filter you can reach from a ladder. Never above a wardrobe or the bed'],
  ['Ducts', 'Insulated on the outside, with a soft joint at the unit against vibration. Together with the slots and filter, no more resistance than the unit can overcome (30 Pa for FBA50A9, 50 Pa for FBA140A as set at the factory)'],
  ['Pipes', 'Copper for refrigerant, 6.35 and 12.7 mm for the bedrooms and learning space, 9.52 and 15.9 mm for the living space. Each pipe insulated separately, with UV protection outdoors'],
  ['Drains', 'The concealed units have a pump that lifts water up to 62 cm. After it the pipe falls at least 1 cm a metre, to a waste pipe with a trap. Insulated above the ceiling'],
  ['Outdoor bases', 'Rubber feet on a level base. Near the sea, ask for corrosion protection on the coil'],
  ['Wall controllers', `One for each concealed unit, about 1.5 m high, out of the sun and the air stream. The electrical plan does not show them, so each needs a cable to the unit before the walls are closed`],
], 'tight')}

<h2 class="page">Installation requirements</h2>
<ul class="tight">
<li><strong>Order of work.</strong> Units, ducts, pipes, drains and cables first, then tests, then the ceiling boards.</li>
<li><strong>Technician.</strong> Certified for refrigerant R32. Pressure test with nitrogen, then vacuum, then a leak check, with written results.</li>
<li><strong>Electrical.</strong> By a licensed electrician to ELOT HD 60364. Own breaker, RCD and isolator for each outdoor unit, sized from its manual. The large unit is three-phase, with a fuse of at most 16 A.</li>
<li><strong>Supply.</strong> At full power all five take about ${Math.round(input)} kW together. The engineer must include this in the size of the house supply.</li>
<li><strong>Fans and lights.</strong> The fan rods, light cables and air slots share this space. Mark all of them on one ceiling plan before the first board goes up. Keep the slots clear of the edge lights and curtains.</li>
<li><strong>Fresh air.</strong> These units only move the air in the room. The bathrooms, pantry and kitchen hood need their own extraction.</li>
</ul>
<div class="cols"><div>
<h3>Care</h3>
<ol class="tight">
<li><strong>Every month in use:</strong> wash the filters in the return grilles.</li>
<li><strong>Every year:</strong> service, with the drains flushed and the outdoor coils rinsed.</li>
<li><strong>Water on the ceiling:</strong> switch the unit off and call the installer. The drain is blocked.</li>
<li><strong>In winter:</strong> run the ceiling fans slowly to bring the warm air down.</li>
</ol>
</div><div>
<h3>Acceptance checks</h3>
<ol class="tight">
<li>Pour 1 L of water into each drain pan. It leaves by itself.</li>
<li>Each filter and electrical box can be reached through the grille.</li>
<li>No rattle or whistle from the slots at full speed.</li>
<li>Each room reaches 25 °C on a hot day, with even air at the bed and sofa.</li>
<li>No outdoor unit is heard in a bedroom with its windows closed.</li>
<li>You get the manuals, test results, warranty papers and photos of the open ceiling.</li>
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
<li><strong>Put the cable in now,</strong> even without the solar extension. It costs very little while the ceiling is open.</li>
</ul>
<h3>Electricity</h3>
<p>About ${kwh(cooling)} kWh a year for cooling and ${kwh(heating)} kWh for heating, or about ${tens((cooling + heating) * tariff.buy)} a year at €${tariff.buy.toFixed(2)} a kWh. This assumes the house is used all year. It comes from ten years of hourly temperatures, a well-insulated house and shaded glass. With the solar extension, much of the cooling runs on the roof’s own power.</p>

<h2 class="page">Cost of air conditioning</h2>
${table(['Item', 'Number', 'Each', 'Cost', 'Basis', 'Note'], [
  ...costRows,
  [`Contingency, ${costs.contingency * 100}%`, '', '', euro(net * costs.contingency), '', ''],
  { total: ['Total, VAT included', '', '', euro(total), '', ''] },
], 'dense')}
<p class="meta">A budget, not a quote. Likely range ${range}. “Shop price” was seen online on ${costs.checked}, VAT included, without delivery. The rest are assumptions to replace with quotes. Not included: the ceilings themselves, a crane, extraction fans, and the relays for the app, which are in the solar specification.</p>
<h3>Check that every quote includes</h3>
<ul class="tight">
<li>Ducts, slots, air boxes and return grilles, not only the units.</li>
<li>Drains, electrical work and lifting.</li>
<li>Pipes, with the measured length as well as the price a metre.</li>
<li>Start-up, the test results and the length of the warranty on parts and on labour.</li>
</ul>

<h2 class="page">Confirm before ordering</h2>
<ol class="tight">
<li><strong>Insulation.</strong> Is it under the concrete or on top of the roof? Measure the free height in each of the four areas. This decides the ceiling height.</li>
<li><strong>Already ordered?</strong> If the units are bought, only the ceiling, places, outlets and cables are still open.</li>
<li><strong>Size.</strong> The installer’s calculation for each room.</li>
<li><strong>Places.</strong> The two bedroom units moved away from the fans, and the places of the outdoor units, agreed with the architect.</li>
<li><strong>Fans.</strong> Rods long enough to pass through the ceiling, with the blades at least 2.3 m above the floor.</li>
<li><strong>Supply.</strong> Three-phase power, and its size with the kitchen, pool, car and air conditioning.</li>
<li><strong>Laundry.</strong> A wall with room for the unit, clear of the hot water tank and the panels.</li>
</ol>

<h2>Sources</h2>
<p>Checked on ${costs.checked}. Items marked * were read only as a search summary, so check them before relying on them.</p>
<ul class="tight">
<li>Daikin data: ${link('https://www.daikin.eu/en_us/products/product.table.html/FBA-A(9).html', 'concealed units')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/FBA-A(9)---RXM-R.html', 'with RXM50R')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/FBA-A(9)---AZAS-MY1.html', 'with AZAS140')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/RXM-R.html', 'RXM50R')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/AZAS-MY1.html', 'AZAS140')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/FTXC-E.html', 'wall unit')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/RXC-E.html', 'its outdoor unit')}, ${link('https://www.daikin.eu/en_us/products/product.table.html/FDXM-F9.html', 'slim units')}</li>
<li>Service space, drains, contact T1 and T2: ${link('https://www.daikin.fr/content/dam/document-library/Installer-reference-guide/ac/sky-air/adea-a/ADEA-A.FBA-A.FBA-A(9)_Installer%20reference%20guide_4PEN550955-2D_English.pdf', 'Daikin installer guide for FBA-A')}</li>
<li>Prices: ${link('https://caldaiemurali.it/en/products/daikin-climatizzatore-condizionatore-daikin-bluevolution-canalizzato-media-prevalenza-18000-btu-fba50a-monofase-r-32-wi-fi-optional-con-comando-a-filo-garanzia-italiana', 'FBA50A set')}, ${link('https://caldaiemurali.it/en/products/daikin-climatizzatore-condizionatore-daikin-bluevolution-canalizzato-canalizzabile-media-prevalenza-48000-btu-fba140a-azas140my1-trifase-r-32-wi-fi-optional', 'FBA140A set')}, ${link('https://caldaiemurali.it/en/products/daikin-condizionatore-daikin-12000-btu-ftxc35e-r-32-wi-fi-integrato', 'FTXC35E set')}. In France: ${link('https://climaled.fr/en/daikin-fba50a9-rxm50a9-mono-split-ducted', 'FBA50A9*')}, ${link('https://climaled.fr/en/daikin-fba140a-azas140my-ducted-medium-pressure-active-series', 'FBA140A*')}</li>
<li>Full power of the large set: about ${f1(big.input)} kW, from a similar 14 kW Daikin set*. The bedroom sets take ${f1(small.input)} kW each</li>
<li>Weather: ${use.aircon.source.replace('Degree-hours', 'degree-hours')}</li>
</ul>
</body></html>`;

await publish('air-conditioning', html);
