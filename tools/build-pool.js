// Builds docs/pool-plant-room.html and .pdf from config/pool.json, so the settings always match the app.
import fs from 'node:fs';
import path from 'node:path';
import { priceFrom } from './costs.js';
import { STYLE, WIRING, euro, link, publish, table } from './page.js';

const config = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config/pool.json'), 'utf8'));
const { speeds, hours, control, water, room, costs } = config;
const { plan } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config/house.json'), 'utf8'));
const GROUPS = [['water', 'Water circuit'], ['treatment', 'Water treatment'], ['room', 'Room and panel'], ['control', 'App control'], ['robot', 'Pool robot'], ['labour', 'Labour']];
const sum = (list) => list.reduce((a, [, count, price]) => a + count * price, 0);
const hundred = (v) => euro(Math.round(v / 100) * 100);
const total = GROUPS.reduce((a, [key]) => a + sum(costs[key]), 0);
const range = `${hundred(total * 0.8)} to ${hundred(total * 1.25)}`;

const span = ([from, to]) => { const [a, b] = [from, to].map((t) => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60); return (b - a + 24) % 24; };
const daily = Object.fromEntries(Object.keys(speeds).map((s) => [s, span(hours[s])]));
const moved = Object.entries(speeds).reduce((a, [s, x]) => a + daily[s] * x.flow, 0);
const energy = Object.entries(speeds).reduce((a, [s, x]) => a + (daily[s] * x.watts) / 1000, 0);
const backwash = (water.backwashFlow * water.backwashMinutes) / 60;

const costRows = GROUPS.flatMap(([key, name]) => [
  ...costs[key].map(([item, count, price, basis, note, shop]) => [item, count, `€${price.toFixed(2)}`, euro(count * price), priceFrom(basis, shop), note]),
  [`<strong>${name}</strong>`, '', '', `<strong>${euro(sum(costs[key]))}</strong>`, '', ''],
]);

const box = (x, y, w, title, lines, cls = '') => `<g class="${cls}"><rect x="${x}" y="${y}" width="${w}" height="${24 + lines.length * 14}" rx="4"/><text class="t" x="${x + 9}" y="${y + 17}">${title}</text>${lines.map((l, i) => `<text x="${x + 9}" y="${y + 32 + i * 14}">${l}</text>`).join('')}</g>`;
const diagram = `<svg class="wiring" viewBox="0 0 960 372" role="img" aria-label="Water circuit and control of the pool plant room">
<path class="pipe" d="M140 41 H178 M318 41 H356 M496 41 H534 M674 41 H712 M852 41 H930 V8 H70 V14"/>
<path class="data" d="M426 170 V66 M248 170 V66 M782 170 V66 M604 284 V236 M604 170 V66"/>
<path class="ac" d="M318 192 H356"/>
${box(0, 14, 140, 'Pool', ['About 105 m³', 'Water runs over the edge'], 'strong')}
${box(178, 14, 140, 'Balance tank', ['Catches the overflow', 'Fills by itself'], 'strong')}
${box(356, 14, 140, 'Circulation pump', ['12 or 24 m³ an hour', 'Strainer in front'], 'strong')}
${box(534, 14, 140, 'Filter', ['90 cm, glass', '6-way valve, by hand'], 'strong')}
${box(712, 14, 140, 'Heating, then salt', ['Heat pump on a bypass', 'Salt unit, then pH dosing'], 'strong')}
${box(178, 170, 140, 'Level controller', ['Probes in the tank', 'Opens the filling valve', 'Stops the pump if low'])}
${box(356, 170, 140, 'PP1: Shelly Pro 2', ['Contact 1: Filter', 'Contact 2: Overflow', 'No voltage on them'])}
${box(534, 170, 140, 'Flow switch', ['After the filter', 'Closed when water', 'is moving'])}
${box(712, 170, 140, 'PP2: Shelly Pro 2PM', ['Output 1: salt unit', 'Output 2: room fan', '230 V'])}
${box(480, 284, 248, 'PP3: Shelly Plus i4 DC with Plus Add-on', ['Flow, tank low, tank too full, wet floor', 'Water and room temperature'])}
${box(178, 290, 248, 'Domus app', ['Reads and controls PP1, PP2 and PP3', 'over the home network'], 'app')}
<path class="data" d="M426 319 H480"/>
</svg>`;

// The robot: where its socket goes, and how far the cable has to reach.
const ROBOT = { cable: 25, clearance: 3.5, down: 3, socket: [851, 411] };
const metres = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * plan.metresPerUnit;
const pool = plan.water[0];
const toEdge = (p) => Math.min(...pool.map((a, i) => {
  const b = pool[(i + 1) % pool.length];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return metres(p, [a[0] + t * dx, a[1] + t * dy]);
}));
const farthest = pool.reduce((a, b) => (metres(ROBOT.socket, b) > metres(ROBOT.socket, a) ? b : a));
const reach = metres(ROBOT.socket, farthest);
const edge = toEdge(ROBOT.socket);
const [longSide, shortSide] = [[pool[0], pool[1]], [pool[0], pool.at(-1)]].map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) * plan.metresPerUnit);
const edgeLength = longSide + shortSide; // the two sides the water runs over
if (edge < ROBOT.clearance || reach + ROBOT.down > ROBOT.cable - 2) throw new Error(`Robot socket: ${edge.toFixed(1)} m from the water, cable ${(reach + ROBOT.down).toFixed(1)} m`);
const poly = (points) => points.map((p) => p.join(',')).join(' ');
const [sx, sy] = ROBOT.socket;
const robotPlan = `<svg class="plan" viewBox="370 -215 1330 700" role="img" aria-label="Plan of the pool and veranda with the robot socket">
<polygon class="near" points="${poly(pool)}" style="stroke-width:${((2 * ROBOT.clearance) / plan.metresPerUnit).toFixed(0)}"/>
<polygon class="deck" points="124,316 1662,316 1662,414 124,414"/>
${plan.steps.map((s) => `<polyline class="step" points="${poly(s)}"/>`).join('')}
${plan.columns.map((c) => `<polygon class="column" points="${poly(c)}"/>`).join('')}
<polygon class="water" points="${poly(pool)}"/>
<path class="wall" d="M370 418 H872 M1133 418 H1700"/>
<path class="reach" d="M${sx} ${sy} L${farthest.join(' ')}"/>
<circle class="socket" cx="${sx}" cy="${sy}" r="13"/>
<text class="cap" x="960" y="-20">Pool</text><text class="cap" x="1008" y="96">Bench</text><text class="cap" x="1400" y="376">Veranda</text><text class="cap" x="1002" y="462">Living space doors</text><text class="cap" x="584" y="462">Learning space</text>
<text class="cap strong" x="${sx - 22}" y="${sy - 16}" style="text-anchor:end">Socket</text>
</svg>`;

// The room, to scale, with the same part numbers as the render. Metres become 100 drawing units.
const [roomW, roomD] = room.size;
const PLANT_POINTS = [[0.4817, 0.6312], [0.2554, 0.6478], [0.595, 0.4022], [0.5076, 0.3892], [0.6475, 0.352], [0.7019, 0.474], [0.7456, 0.3845], [0.767, 0.745], [0.4742, 0.247], [0.8689, 0.9337]]; // from the renderer
const plantPicture = `<svg class="box" viewBox="0 0 240 150" role="img" aria-label="Computer render of the pool plant room with numbered parts"><image href="images/render-plant.jpg" width="240" height="150"/>${PLANT_POINTS.map(([x, y], i) => `<circle cx="${(x * 240).toFixed(1)}" cy="${(y * 150).toFixed(1)}" r="4.6"/><text x="${(x * 240).toFixed(1)}" y="${(y * 150 + 1.8).toFixed(1)}">${i + 1}</text>`).join('')}</svg>`;
const c100 = (v) => Math.round(v * 100);
const part = Object.fromEntries(room.parts.map((x) => [x.id, x.box.map(c100)]));
const [doorA, doorB] = room.door.map(c100);
const spot = { hatch: [375, -15], fan: [212, 184], level: [296, 24], flow: [423, 132], heating: [423, 75], salt: [423, 174], acid: [396, 241] };
const { lights: LIGHTS, sensor: SENSOR } = room;
const roomPlan = `<svg class="plan room-plan" viewBox="-60 -165 530 560" role="img" aria-label="Plan of the pool plant room with numbered parts">
<rect class="walls" x="-30" y="-160" width="${c100(roomW) + 60}" height="${c100(roomD) + 190}"/>
<rect class="water" x="0" y="-130" width="${c100(roomW)}" height="100"/><rect class="floor" x="0" y="0" width="${c100(roomW)}" height="${c100(roomD)}"/>
<rect class="floor" x="${part.hatch[0]}" y="-30" width="90" height="31"/><rect class="floor" x="-31" y="${doorA}" width="32" height="${doorB - doorA}"/><path class="swing" d="M0 ${doorA} H${doorB - doorA} A${doorB - doorA} ${doorB - doorA} 0 0 1 0 ${doorB}"/>
<path class="duct" d="M-30 172 H390 M-30 196 H390"/>
${LIGHTS.map(([x, y]) => `<rect class="lamp" x="${c100(x) - 60}" y="${c100(y) - 6}" width="120" height="12"/>`).join('')}<circle class="sensor" cx="${c100(SENSOR[0])}" cy="${c100(SENSOR[1])}" r="8"/>
<path class="pvc" d="M292 -30 V50 H266 M239 50 H138 V66 M138 66 V12 H423 V275 H465 M138 90 V138 H-30"/>
${room.parts.map((x) => { const [a, b, c, d] = part[x.id]; return x.id === 'hatch' || x.id === 'heating' || x.id === 'flow' ? '' : x.id === 'filter' ? `<circle class="part" cx="${(a + c) / 2}" cy="${(b + d) / 2}" r="${(c - a) / 2}"/>` : `<rect class="part" x="${a}" y="${b}" width="${c - a}" height="${d - b}"/>`; }).join('')}
${room.parts.map((x, i) => { const [a, b, c, d] = part[x.id]; const [cx, cy] = spot[x.id] ?? [(a + c) / 2, (b + d) / 2]; return `<circle class="mark" cx="${cx}" cy="${cy}" r="10"/><text class="num" x="${cx}" y="${cy + 4.5}">${i + 1}</text>`; }).join('')}
<text class="cap" x="190" y="-76">Balance tank</text><text class="cap" x="60" y="300">Door</text><text class="cap" x="418" y="288" style="text-anchor:end">To the pool</text>
</svg>`;
const PHOTOS = [
  ['pool-pump', 'Circulation pump', 'Speck BADU Delta Eco VS, variable speed'],
  ['pool-filter', 'Filter', '90 cm, with its 6-way valve. Similar model'],
  ['pool-glass', 'Filter glass', '400 kg fill the filter, in place of sand'],
  ['pool-salt', 'Salt unit', 'Makes chlorine from salt. Similar model'],
  ['pool-ph', 'pH and redox controller', 'Microdos MP2-HT, with its dosing pump'],
  ['pool-level', 'Level controller', 'For the balance tank. Example: OSF NR-12-TRS-2'],
  ['pool-flow', 'Flow switch', 'Shows that water is moving. Similar model'],
  ['pool-fan', 'Extractor fans', 'Two S&amp;P TD-350/125. Similar model'],
  ['pool-drain', 'Drain pump', 'Pedrollo VXm 10/50. Starts with its own float'],
  ['pool-robot', 'Pool robot', 'Zodiac Alpha RA 6900 iQ Pro. The photo shows the iQ'],
  ['pro-2', 'Shelly Pro 2 (PP1)', 'Selects the pump speed'],
  ['pro-2pm', 'Shelly Pro 2PM (PP2)', 'Switches the salt unit and the fans'],
  ['plus-i4-dc', 'Shelly Plus i4 DC (PP3)', 'Reads the flow and water levels'],
  ['plus-add-on', 'Shelly Plus Add-on', 'Reads the two temperatures'],
];

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Pool plant room</title><style>${STYLE}
${WIRING}
.wiring .pipe { stroke: #0b7285; stroke-width: 4; }
.plan .near { fill: #fff3dc; stroke: #fff3dc; stroke-linejoin: round; }
.plan .deck { fill: none; stroke: #8a97a5; stroke-width: 1.5; }
.plan .wall { stroke: #1d2630; stroke-width: 9; }
.plan .reach { stroke: #d9480f; stroke-width: 4; stroke-dasharray: 14 9; }
.plan .socket { fill: #d9480f; }
.boxed.big { grid-template-columns: 158mm 1fr; } .dense th, .dense td { padding-top: .5pt; padding-bottom: .5pt; } .two { columns: 2; column-gap: 6mm; } .plan .cap { font-size: 27px; fill: #1d2630; text-anchor: middle; } .plan .cap.strong { font-weight: 700; }
.plan .walls { fill: #d9d6cc; stroke: #8a97a5; } .plan .floor { fill: #f7f8f9; stroke: none; } .plan .swing { fill: none; stroke: #8a97a5; stroke-width: 1.5; } .plan .duct { fill: none; stroke: #c9d1d9; stroke-width: 16; } .plan .pvc { fill: none; stroke: #0b7285; stroke-width: 6; stroke-linejoin: round; } .plan .part { fill: #e2ecdf; stroke: #1d2630; stroke-width: 1.5; }
.plan .lamp { fill: #f2b705; stroke: #1d2630; stroke-width: 1; } .plan .sensor { fill: #0f766e; stroke: #fff; stroke-width: 1.5; } .plan .mark { fill: #0f1b2d; stroke: #fff; stroke-width: 1.2; } .plan .num { font-size: 12px; font-weight: 700; fill: #fff; text-anchor: middle; } .plan.room-plan .cap { font-size: 14px; }
.products.five { gap: 4mm 6mm; } .products.five img { height: 31mm; }
</style></head><body>
<h1>Pool plant room: equipment, control and cost</h1>
<p class="meta">Equipment that keeps the pool clean, and how the Domus app runs it. For pricing by a pool contractor, and for review by the electrical engineer before anything is ordered.</p>

<h2>What it includes</h2>
<ul class="tight">
<li><strong>A complete new set of equipment.</strong> The drawings show the plant room but list no equipment. If some is already installed, keep what is good and take it off the cost.</li>
<li><strong>One quiet variable-speed pump</strong> with two settings: Filter for the day, and Overflow for a thin, quiet film of water over the pool edge in the evening.</li>
<li><strong>Chlorine made from salt,</strong> with automatic pH, so there is no chlorine to store or pour.</li>
<li><strong>Control and alarms in the app:</strong> pump, hours, chlorine, fan, water temperature, tank level, and water on the floor.</li>
<li><strong>Safety without the app.</strong> Contacts in the plant room stop the pump if the tank is low, stop the chlorine if the water stops, and start the drain pump.</li>
<li><strong>A pool robot</strong> for the floor, walls and waterline, with its own outdoor socket. The filter only cleans water that reaches it, and sand and dust settle on the floor.</li>
</ul>
${table(['Part', 'Proposal', 'Quantity'], [
  ['Circulation pump', 'Speck BADU Delta Eco VS, 230 V, up to about 28 m³ an hour, with inputs for outside control', 1],
  ['Filter', 'Astral Ivory or equal, 90 cm wide, at least 30 m³ an hour, filled with 400 kg of filter glass', 1],
  ['Floor inlets', 'Grey plastic covers on the ten pipes in the pool floor, level with the tiles. No steel, because of the salt', 10],
  ['Chlorine and pH', 'AstralPool E-Next 30 salt unit, for pools up to 140 m³, with a pH and redox controller', '1 + 1'],
  ['Balance tank', 'Level controller, filling valve, low-water stop', 1],
  ['Room', 'Two extractor fans, a drain pump, a control panel', '2 + 1 + 1'],
  ['Room lights', 'Two closed lights, 120 cm, about 4,000 lm each, on a motion sensor', '2 + 1'],
  ['App control', 'Shelly Pro 2, Pro 2PM, and Plus i4 DC with Plus Add-on', '1 of each'],
  ['Pool robot', 'Zodiac Alpha RA 6900 iQ Pro, with a 25 m cable, and an outdoor socket on the veranda wall', '1 + 1'],
], 'tight')}
<p class="note"><strong>Budget: about ${hundred(total)} including VAT and installation.</strong> Likely range ${range}. It is separate from pool heating, the cover, the pool light and the tiles.</p>
<p style="max-width:none"><strong>Not included:</strong> pipes and channels between the pool, tank and plant room, building work, waterproofing the tank, the power cable to the room, a second pump for a thicker fall of water, UV treatment, automatic filter rinsing and yearly service.</p>

<h2 class="page">Water circuit and control</h2>
${diagram}
<p class="key"><b style="background:#0b7285"></b>Pool water<b style="background:#1d2630"></b>Fixed safety wiring<b style="background:#257de0"></b>Control and sensors</p>
<div class="cols"><div>
<h3>Size</h3>
${table(['Setting', 'Flow', 'Hours in Auto', 'Water a day', 'Pump power'], Object.entries(speeds).map(([s, x]) => [x.name, `${x.flow} m³/h`, `${hours[s].join(' to ')}`, `${Math.round(daily[s] * x.flow)} m³`, `about ${x.watts} W`]), 'tight')}
<p>Together that is ${Math.round(moved)} m³ a day, about ${(moved / water.volume).toFixed(1)} times the pool, for about ${energy.toFixed(0)} kWh. At the Overflow setting the whole pool passes the filter in about ${(water.volume / speeds.overflow.flow).toFixed(1)} hours. The power figures are estimates to correct after the first week. Use shorter hours in winter.</p>
</div><div>
<h3>What the edge needs</h3>
<p>Any flow runs over the edge, and it stops when the pump stops. A narrow slot edge needs about 1.5 m³ an hour for each metre, and a thin falling sheet about 3.6 m³. Water runs over the long side and one short side, ${longSide.toFixed(0)} + ${shortSide.toFixed(0)} m on the plan, so a falling sheet needs about ${Math.round(edgeLength * 3.6)} m³ an hour. <strong>This pump alone gives a thin film of water, about 3 mm deep, not a thick fall.</strong> The top of the edge must therefore be very level, or parts of it stay dry. A thick fall would need a second pump, and was not chosen.</p>
</div></div>

<h2 class="page">Equipment requirements</h2>
${table(['Part', 'Requirement'], [
  ['Pump', 'Variable speed, for 24-hour use, with dry contact inputs for at least two fixed speeds. Set “External control” to digital inputs, with no stop contact. The pump then runs at speed 1 or 2 while that contact is closed, and stops when both are open or when the common wire is cut. Set the two speeds on site with a flow meter. Shut-off valves on both sides and a non-return valve, because it sits below the water level'],
  ['Filter', `90 cm, side valve, at least 30 m³ an hour. It cleans well at ${speeds.filter.flow} to ${speeds.overflow.flow} m³ an hour. Rinsing it takes about ${water.backwashFlow} m³ an hour for ${water.backwashMinutes} minutes, which is about ${backwash.toFixed(1)} m³ of water`],
  ['Balance tank', `The drawing shows ${water.tankArea} m² of floor. One rinse lowers it by about ${Math.round((backwash / water.tankArea) * 100)} cm, so keep at least that much above the low-water probe, plus room for the water that swimmers push out. The level controller needs a contact for the pump and one for the filling valve`],
  ['Filling', 'Through an air gap above the highest water level, so pool water can never flow back into the drinking water. A strainer and a hand-operated bypass. The rainwater tank next door is not used, because its water is untreated'],
  ['Salt unit', 'At least 25 g of chlorine an hour. Its own flow protection must stop it when the water stops, because it also makes hydrogen gas. Last in line after the filter and heat pump'],
  ['pH and redox controller', 'Measures before the salt unit and doses after it. Only while water is flowing, with a limit on the daily dose. The app does not change any dose'],
  ['Heat pump', 'From the solar extension, if ordered. After the filter, with a bypass. It must have its own flow switch'],
  ['Room lights', 'Closed, at least IP65, plastic, one on each side of the fan ducts: about 180 lx, enough to read valves and labels. The motion sensor works day and night. Set it to stay on for 15 minutes after the last movement, so that it does not go dark while you handle chemicals. A switch by the door keeps the lights on. All on 230 V, without batteries, and without the app'],
  ['Drain pump', 'With its own float. It lifts up to 33 m³ an hour, more than the circulation pump can lose through a broken pipe. Pit at least 50 × 50 cm and 50 cm deep, with a 2 inch pipe. Its body is cast iron, so ask whether it may stand in salt water, and rinse it if pool water gets in'],
  ['Pool light', 'The cabinet of the pool light line (E8) from the lighting specification also goes in this room. Keep it away from the salt unit and chemicals. Confirm that the strip accepts salt water'],
], 'tight')}

<h2 class="page">Photos of the equipment</h2>
<div class="products five">${PHOTOS.map(([file, title, text]) => `<figure><img src="images/product-${file}.jpg" alt="${title}"><figcaption><strong>${title}</strong>${text}</figcaption></figure>`).join('')}</div>
<p class="meta" style="margin-top:4mm">Photos from the makers and their shops: Speck, W’eau, Innowater, Microdos, OSF, Ultimheat, Soler &amp; Palau, Pedrollo (Tomei), Zodiac and Shelly. Not to the same scale. “Example” and “similar model” are not the exact type.</p>

<h2 class="page">How it could be installed</h2>
<div class="boxed big"><figure class="plain">${plantPicture}<figcaption class="meta">Computer render, to scale, not a photo. The wall with the control panel is left out, so 11 and 12 are only on the plan. The second fan is behind the first.</figcaption></figure>
<figure class="plain">${roomPlan}<figcaption class="meta">Plan. The main room is ${roomW.toFixed(2)} × ${roomD.toFixed(2)} m. Yellow: the two room lights. Green dot: the motion sensor.</figcaption></figure></div>
<div class="cols"><div>
<ol class="tight two">${room.parts.map((x) => `<li>${x.name}</li>`).join('')}</ol>
</div><div>
<ul class="tight">
<li><strong>The room comes from the drawings. The places of the parts and pipes are a proposal,</strong> because the drawings do not show them. The contractor decides after seeing the pipes in the walls.</li>
<li>Pump and suction pipe low at the tank wall, so water flows to the pump by itself.</li>
<li>Panel near the door, away from acid and salt. Nothing in front of the tank opening, the door or the filter valve.</li>
</ul>
</div></div>

<h2 class="page">Pool robot</h2>
<div class="boxed"><figure class="plain">${robotPlan}<figcaption class="meta">Orange dot: the socket. Dashed line: the farthest corner of the pool. Shaded: less than ${ROBOT.clearance} m from the water, so no control box here.</figcaption></figure><div>
${table(['Part', 'Requirement'], [
  ['Robot', `Zodiac Alpha RA 6900 iQ Pro or equal. For pools up to 20 m long, because the pool floor is about 18.0 × 4.0 m, plus the bench. It does not clean the overflow channel. It cleans the floor, walls and waterline, or the floor only. About 150 W and 10 kg`],
  ['Socket', `On the veranda wall beside the living space doors, on the learning space side, under the roof. Weatherproof, on its own circuit with a 30 mA RCD. Its place is ${edge.toFixed(1)} m from the water. The maker asks for at least ${ROBOT.clearance} m, shade, and no extension lead`],
  ['Cable reach', `${reach.toFixed(1)} m in a straight line to the farthest corner, and about ${ROBOT.down} m down to the floor: ${(reach + ROBOT.down).toFixed(0)} m of the ${ROBOT.cable} m cable. A socket near an end of the veranda could be too far away`],
  ['Water', '15 to 35 °C, pH 6.8 to 7.6 and chlorine below 3 mg a litre'],
  ['Control', 'Its own timer and phone app. It is not connected to the Domus app on purpose, so nothing starts it while someone is swimming'],
], 'tight')}
</div></div>
<div class="cols"><div>
<h3>Using it</h3>
<ul class="tight">
<li><strong>Nobody in the water</strong> while the robot is in the pool.</li>
<li>Run it in the morning at the Filter setting, not in the evening when the edge overflows most. Start with two cleanings a week in summer.</li>
<li>Someone should be at home. The maker says not to leave it unattended for long.</li>
<li>Not during a shock dose of chlorine.</li>
<li>Afterwards lift it out, rinse its filter, and store the robot and cable dry and in the shade. The cable crosses the veranda and steps, so never leave it lying there.</li>
<li><strong>Brush the bench and steps by hand.</strong> The pool drawings show 35 cm of water over the bench, and the SketchUp model only about 14 cm. Robots of another maker need 40 cm.</li>
</ul>
</div><div>
<h3>Ask the shop before buying</h3>
<ol class="tight">
<li>Is it suitable for a pool with an overflow edge? A robot that climbs to the waterline could lose its grip there. If in doubt, use the floor-only setting.</li>
<li>Which brushes grip smooth porcelain tiles?</li>
<li>Is it approved for salt water at 4 g a litre?</li>
<li>How deep must the water be?</li>
<li>Is it the Pro model, WR000296, with the trolley and 4 years of guarantee?</li>
<li>Can it be tried in the pool, or returned?</li>
</ol>
</div></div>
<p class="note"><strong>Check before the veranda wall is painted that the outdoor cable reaches the place of the socket.</strong> The electrical engineer confirms its position under part 7-702 for pools.</p>

<h2 class="page">In the app</h2>
<div class="boxed"><figure class="plain"><img src="images/app-pool.png" alt="The Pool page of the Domus app"><figcaption class="meta">The Pool page with simulated readings.</figcaption></figure><div>
<ul class="tight">
<li><strong>Circulation pump:</strong> Off, Auto, Filter or Overflow. Auto follows the hours you set. It starts as Off.</li>
<li><strong>Chlorine from salt:</strong> Off or On. It starts ${control.saltDelaySeconds} seconds after the water moves and stops before the pump does.</li>
<li><strong>Fan:</strong> Auto runs with the pump and for ${control.fanMinutesEachHour} minutes each hour. There is no Off.</li>
<li><strong>Pool heating</strong> appears here too, if installed. It waits for the pump, and the pump runs ${control.heatRunOnSeconds / 60} minutes longer to cool it.</li>
<li>“Turn all lights off” does not touch the pool.</li>
</ul>
${table(['The app sees', 'What it does'], [
  ['Water on the floor', 'Stops everything. Someone must restart it'],
  [`Pump on, no flow for ${control.flowWaitSeconds / 60} minutes`, 'Stops everything. Someone must restart it'],
  ['Balance tank low', 'Pauses, and goes on when the tank has filled'],
  ['Balance tank too full', 'Shows a warning'],
  ['A sensor or Shelly that does not answer', 'Shows a warning. Without a flow reading, chlorine and heating stop'],
], 'tight')}
</div></div>
<p class="note"><strong>The app is not the safety system.</strong> If it stops, the pump and salt unit stay as they were, and the contacts in the plant room still protect them. Warnings show inside the app only, and it sends no messages to your phone, so open it once a day while you are at the house. When the house is empty, ask someone to look.</p>

<h2 class="page">Wiring for the electrician</h2>
${table(['Unit', 'Terminal', 'Connect to', 'Note'], [
  ['PP1, Pro 2', 'Output 1 and 2, dry contacts', 'Pump control cable: brown (DI1) and green (DI2)', 'Low voltage only. Nothing at 230 V on these contacts. Colours from the Delta Eco VS manual of August 2025'],
  ['Level controller', 'Low-water contact', 'In series with the pump’s black common wire (GND)', 'Open when the tank is low. This stops the pump without the app'],
  ['Stop button', 'Second contact in series', 'The same black wire, and the supply of the salt unit', 'By the plant room door'],
  ['PP2, Pro 2PM', 'Output 1', 'Supply of the salt unit and dosing controller, 230 V', 'Check in its manual that it may be switched with the pump'],
  ['PP2, Pro 2PM', 'Output 2', 'Both extractor fans, 230 V', 'Add a wall switch at the door that also turns them on'],
  ['PP3, i4 DC', 'Input 1', 'Flow switch', 'Closed when water is moving'],
  ['PP3, i4 DC', 'Input 2', 'Spare contact of the level controller', 'Closed when there is enough water'],
  ['PP3, i4 DC', 'Input 3', 'Float switch at the top of the tank', 'Closed below the top'],
  ['PP3, i4 DC', 'Input 4', 'Float switch on the floor', 'Closed when dry'],
  ['PP3, Add-on', 'Two DS18B20 sensors', 'Water pipe before the heat pump, and room air', 'Component numbers 100 and 101'],
], 'tight')}
<ul class="tight">
<li>All four sensor contacts are closed when all is well, so a broken wire shows as a problem. Set the inputs of PP3 to the “switch” type.</li>
<li>Set the outputs of PP1 and PP2 to “off” after a power cut. The app then starts the pump again.</li>
<li>PP1 and PP2 can use a network cable, which is better in an underground room. PP3 needs Wi-Fi, so check the signal or add an access point.</li>
<li>Switch the pump only through its control contacts. Cut its supply only at the breaker.</li>
</ul>

<h2 class="page">Installation requirements</h2>
<ul class="tight">
<li><strong>Approval.</strong> The pool contractor and electrical engineer must approve the design. Electrical work to ELOT HD 60364, including part 7-702 for pools, by a licensed electrician who certifies it.</li>
<li><strong>Electrical.</strong> A separate breaker and RCD for the pump, of the type its manual gives, and for the salt unit. Bond all metal parts. Panel and devices IP65, or in a sealed box, above any possible water level.</li>
<li><strong>Air.</strong> The room is underground, ${room.area} m² and ${room.height} m high. Salt units make a little hydrogen, and pool chemicals give off fumes. Exhaust from the ceiling to the open air, and fresh air at floor level. About 10 air changes an hour is proposed, about 450 m³ an hour, to be confirmed by the engineer. The two fans move 500 to 660 m³ before the losses in the ducts.</li>
<li><strong>Chemicals.</strong> Keep pH reducer in a spill tray, away from metal and electrics. <strong>Never let acid touch any chlorine product</strong>, because this makes toxic gas. Gloves, eye protection and eyewash by the door.</li>
<li><strong>Fire extinguisher.</strong> The one of the house, 6 kg of powder, hangs beside the door. Its cost is in the building work.</li>
<li><strong>Water in the room.</strong> The pool is higher than the floor, so a broken pipe can flood it. The drain pump works by its own float. Everyone who uses the room must know the main shut-off valves.</li>
<li><strong>Heat pump.</strong> It contains propane, so it must never stand in this room or by its sunken stairs.</li>
<li><strong>Suction.</strong> Water comes from the balance tank. If the pool also has a floor drain, it needs an anti-trap cover, or two drains, to EN 13451-3.</li>
<li><strong>Rinse water.</strong> It is salty and contains chlorine. Agree with the engineer where it may go. Not to the garden or the rainwater tank.</li>
</ul>
<div class="cols"><div>
<h3>Card for the wall: cleaning the filter</h3>
<ol class="tight">
<li>Set the pump to Off in the app.</li>
<li>When it has stopped, turn the filter valve to Backwash. Never turn it while the pump runs.</li>
<li>Run the pump from its own panel at speed 3 for ${water.backwashMinutes} minutes, until the glass is clear.</li>
<li>Stop, turn to Rinse, and run for 30 seconds.</li>
<li>Stop, turn to Filter, give control back to the inputs, and set the pump to Auto in the app.</li>
</ol>
</div><div>
<h3>Acceptance checks</h3>
<ol class="tight">
<li>Each app setting gives the right flow on the flow meter.</li>
<li>With the app off, lifting the low-water probe out of the tank stops the pump.</li>
<li>Closing a valve stops the salt unit at once, and the pump within ${control.flowWaitSeconds / 60} minutes.</li>
<li>Lifting the floor float stops the pump and shows the warning. Water in the drain pit starts the drain pump.</li>
<li>The tank fills to its mark and stops. The overflow drain works.</li>
<li>After a power cut the plant restarts by itself.</li>
<li>pH 7.2 to 7.6 and free chlorine as the salt unit’s maker advises, checked with a hand test.</li>
<li>The robot reaches the farthest corner and stays in the pool at the overflow edge.</li>
</ol>
</div></div>

<h2 class="page">Cost of the plant room and robot</h2>
${table(['Item', 'Number', 'Each', 'Cost', 'Price from', 'Note'], [
  ...costRows,
  { total: ['Total, VAT included', '', '', euro(total), '', 'No reserve is included'] },
], 'dense')}

<h2 class="page">Confirm before ordering</h2>
<p class="meta"><strong>About the cost on the page before:</strong> it is a budget, not a quote. A shop’s name links to the price seen online on ${costs.checked}, in Greece or another EU country, without delivery. The rest are assumptions to replace with quotes. “What it includes” lists what is left out.</p>
<ol class="tight">
<li><strong>What is there now or already bought.</strong> Send photos of the plant room, or the contractor’s equipment list. This is the biggest open point in the cost.</li>
<li><strong>The overflow edge.</strong> Its length, and that its top is level before the tiles go on.</li>
<li><strong>Pipes.</strong> Their sizes and routes, and whether they carry ${speeds.overflow.flow} m³ an hour. The drawings do not show them.</li>
<li><strong>Balance tank.</strong> Its depth and useful volume, its overflow drain, and whether it is waterproofed.</li>
<li><strong>Salt water.</strong> Whether the tiles, grout, metal parts and pool light accept it. The alternative is a chlorine dosing pump, but then chlorine is stored in the room.</li>
<li><strong>Air and drain.</strong> Routes for the two air ducts, the size of the drain pit, and where drain and rinse water may go.</li>
<li><strong>Signal.</strong> Wi-Fi or a network cable in the underground room.</li>
<li><strong>Two or three quotes</strong> from pool contractors who work in Crete.</li>
<li><strong>Pool robot.</strong> The shop’s answers to the questions in its section.</li>
</ol>

<h2>Sources</h2>
<p>Checked on ${costs.checked}. Items marked * were read only as a search summary, so check them before relying on them.</p>
<ul class="tight">
<li>Pump: ${link('https://poolriese.de/shop/mediafiles/Pooltechnik/Pumpen/2025-11293_Poolriese_BADU_Delta_Eco_VS_Betriebsanleitung.pdf', 'Delta Eco VS manual')}, ${link('https://www.pooldigital.de/filterpumpen/filterpumpen-speck-badu/67/speck-badu-delta-eco-vs-1349', 'price')}, ${link('https://poolstark.de/en/products/badu-prime-eco-vs', 'flow compared with the smaller model')}</li>
<li>Filter: ${link('https://pools.gr/en/shop/vasikos-exoplismos-pisinas/filtra-pisinas/astral-pool-filtra/filtro-astral-ivory-diametroy-f-900/', 'Astral Ivory, 90 cm*')}, ${link('https://e-ecopool.gr/home-decor/michanostasio/ammos-filtron/GYALINH-AMMOS-PISINAS-0-5-1MM-25KG-ASTRALPOOL-1902-2', 'filter glass*')}, ${link('https://www.pool.shop/p/weau-spo-900-polyester-side-mount-sand-filter/', 'filter in the photo')}</li>
<li>Treatment: ${link('https://poolcomet.com/en/swimming-pool-salt-chlorinators/salt-chlorinator-astralpool-e-next/', 'AstralPool E-Next*')}, ${link('https://poolbros.gr/shop/eksoplismos-pisinas/automatismoi-pisinas/innowater-smc-30-30gr-h-150m3/', 'salt unit in the photo*')}, ${link('https://poolbros.gr/shop/eksoplismos-pisinas/automatismoi-pisinas/microdos-mp2-ht-ph-redox/', 'Microdos MP2-HT*')}, ${link('https://pisinaspa.gr/pisina/epexergasia-nerou/hlektrolysh-alatos/alati-pisinas-25kg/', 'salt*')}</li>
<li>Overflow and balance tank: ${link('https://buildahottub.com/infinity-pool-design-considerations/', 'flow over the edge')}, ${link('https://www.artemispool.com/blog/en/pool/balance-tank-what-is.aspx', 'balance tank size*')}</li>
<li>Pool robot: ${link('https://pisinaspa.gr/pisina/skoupes-pisinas/hlektrikes-skoupes-pisinas/skoupa-pisinas-zodiac-alpha-ra-6900-iq-pro/', 'price and size')}, ${link('https://eu.iaqualink.com/-/media/zodiac/global/downloads/euonly/h0655700_en_manual_-alpha-iq-_092019_a.pdf', 'maker’s manual of the iQ, 2019')}, ${link('https://www.poolmarket.co.uk/user/products/large/User%20manual%20M550.pdf', 'another maker’s depth limit')}</li>
<li>Examples in the photos: ${link('https://www.osf.de/en/produkte/niveau-regelungen-wasserstandsregler/auffangbehaeltersteuerungen/nr-12-trs-2-auffangbehaeltersteuerung', 'level controller')}, ${link('https://www.ultimheat.com/products/types-r1s-r1f-paddle-flow-switches-reed-switch-contact-1-2-male-thread-long-paddle', 'flow switch')}, ${link('https://www.czvzduchotechnika.cz/td-500-150-t/', 'larger extractor fan')}, ${link('https://www.strefapartnera.pedrollopolska.pl/file/475/_.pdf', 'data sheet of the drain pump')}</li>
<li>Shelly: ${link('https://www.shelly.com/products/shelly-pro-2', 'Pro 2*')}, ${link('https://www.shelly.com/products/shelly-pro-2pm', 'Pro 2PM*')}, ${link('https://www.galaxus.de/en/s4/product/shelly-plus-i4-dc-actuator-24119748', 'Plus i4 DC price*')}, ${link('https://shelly-api-docs.shelly.cloud/gen2/Addons/ShellySensorAddon', 'Plus Add-on and the devices that accept it')}, ${link('https://arvutitark.ee/en/smart-devices/smart-home/home-shelly-accessories-plus-add-on-zubehor-plus-relais-1255992', 'its price*')}, ${link('https://poolcomet.com/en/swimming-pool-salt-chlorinators/', 'flow switch*')}</li>
</ul>
</body></html>`;

await publish('pool-plant-room', html);
