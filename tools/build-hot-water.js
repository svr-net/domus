// Builds docs/hot-water.html and .pdf from config/hot-water.json: solar hot water with a tank in the laundry.
import fs from 'node:fs';
import path from 'node:path';
import { priceFrom } from './costs.js';
import { STYLE, WIRING, euro, link, publish, table } from './page.js';
import { hotWater } from './hotwater.js';

const read = (name) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', name), 'utf8'));
const { system, place, pipes, costs } = read('hot-water.json');
const { plan, rooms } = read('house.json');
const { climate, layout, tariff, system: panels } = read('solar.json');
const sum = (list) => list.reduce((a, b) => a + b, 0);
const U = plan.metresPerUnit;
const m = 1 / U;
const kwh = (v) => (Math.round(v / 10) * 10).toLocaleString('en-GB');
const tens = (v) => euro(Math.round(v / 10) * 10);
const hundred = (v) => euro(Math.round(v / 100) * 100);
const percent = (v) => `${Math.round(v * 100)}%`;

// Money.
const GROUPS = [['kit', 'Solar kit'], ['house', 'Hot water in the house'], ['roof', 'Roof'], ['electrical', 'Electrical'], ['labour', 'Labour']];
const groupSum = (key) => sum(costs[key].map(([, count, price]) => count * price));
const total = sum(GROUPS.map(([key]) => groupSum(key)));
const range = `${hundred(total * 0.8)} to ${hundred(total * 1.25)}`;
const costRows = GROUPS.flatMap(([key, name]) => [
  ...costs[key].map(([item, count, price, basis, note, shop]) => [item, count, `€${price.toFixed(2)}`, euro(count * price), priceFrom(basis, shop), note]),
  [`<strong>${name}</strong>`, '', '', `<strong>${euro(groupSum(key))}</strong>`, '', ''],
]);

// Sun and water.
const base = hotWater(climate, system);
const six = hotWater(climate, system, { people: 6 });
const smallTank = hotWater(climate, system, { tank: 200 });
const PUMPS = 60; // kWh a year for both small pumps
const saving = (base.solar - PUMPS) * tariff.buy;
const showers = (tank) => Math.floor((tank * 0.8 * (60 - 15)) / (40 - 15) / 48); // 6 minutes at 8 L a minute, water at 40 °C
const fullKg = system.tankWeight + system.tank;
const area = system.collectors * system.collectorSize[0] * system.collectorSize[1];

// Pipe lengths from the tank, along the corridor.
const name = (id) => rooms.find((r) => r.id === id).name;
const taps = pipes.taps.map((t) => {
  const metres = (Math.abs(t.at[0] - place.tank[0]) + Math.abs(t.at[1] - place.tank[1])) * U + pipes.rise;
  const litres = metres * pipes.litresPerMetre;
  return { ...t, metres, litres, seconds: (litres / pipes.litresPerMinute) * 60 };
}).sort((a, b) => a.metres - b.metres);
const far = taps.at(-1);

// Pictures with numbers. The points come from the renderer.
const numbered = (file, label, points) => `<svg class="box" viewBox="0 0 240 150" role="img" aria-label="${label}"><image href="images/render-${file}.jpg" width="240" height="150"/>${points.map(([x, y], i) => `<circle cx="${(x * 240).toFixed(1)}" cy="${(y * 150).toFixed(1)}" r="4.6"/><text x="${(x * 240).toFixed(1)}" y="${(y * 150 + 1.8).toFixed(1)}">${i + 1}</text>`).join('')}</svg>`;
const TANK_POINTS = [[0.5383, 0.3634], [0.6554, 0.4723], [0.6885, 0.2128], [0.415, 0.2176], [0.3735, 0.4286], [0.3594, 0.6197], [0.5272, 0.5888], [0.3347, 0.7813], [0.3162, 0.2083]];
const ROOF_POINTS = [[0.5455, 0.3828], [0.3499, 0.4608], [0.1504, 0.6604]];

// Roof plan, left half.
const poly = (list, cls) => list.map((p) => `<polygon class="${cls}" points="${p.join(' ')}"/>`).join('');
const [w, long] = system.collectorSize;
const tilt = (system.tilt * Math.PI) / 180;
const deep = long * Math.cos(tilt);
const [cx, cy] = place.collectors;
const step = (w + system.collectorGap) * m;
const right = cx + (system.collectors * w + (system.collectors - 1) * system.collectorGap) * m;
const back = cy + deep * m;
const run = back + 0.45 * m;
const [tx, ty] = place.tank;
if (back + 0.6 * m > place.skylight[1] || right > 333 - 0.4 * m) throw new Error('The collectors do not fit on the roof of bedroom 1');
const pv = (() => {
  const { corner, offset, columns, rows } = layout.groups[1];
  const [pl, ps] = panels.panelSize;
  const pd = ps * Math.cos((panels.tilt * Math.PI) / 180);
  return Array.from({ length: columns * rows }, (_, i) => `<rect class="pv" x="${corner[0] + (offset[0] + (i % columns) * (pl + 0.02)) * m}" y="${corner[1] + (offset[1] + Math.floor(i / columns) * (pd + layout.gap)) * m}" width="${pl * m}" height="${pd * m}"/>`).join('');
})();
const label = ([x, y], text, cls = '') => `<text class="${cls}" x="${x}" y="${y}">${text}</text>`;
const roof = `<svg class="roof" viewBox="70 296 640 560" role="img" aria-label="Roof plan with the two collectors and the pipe route">
${poly([layout.outline], 'wall')}${poly(layout.areas, 'gravel')}${poly(layout.open, 'void')}${pv}
<rect class="sky" x="${place.skylight[0]}" y="${place.skylight[1]}" width="${place.skylight[2] - place.skylight[0]}" height="${place.skylight[3] - place.skylight[1]}"/>
<g class="panels">${Array.from({ length: system.collectors }, (_, i) => `<rect x="${cx + i * step}" y="${cy}" width="${w * m}" height="${deep * m}"/>`).join('')}</g>
<path class="tube" d="M${right} ${back - 4} H${right + 5} V${run - 3} H${tx}"/><path class="tube" d="M${cx} ${cy + 4} H${cx - 6} V${run + 3} H${tx}"/>
<circle class="tankmark" cx="${tx}" cy="${ty}" r="${(system.tankDiameter / 2) * m}"/><rect class="collar" x="${tx - 7}" y="${run - 7}" width="14" height="14"/>
<g class="lab">${label([234, 480], 'Bedroom 1 roof')}${label([402, 625], 'Corridor')}${label([402, 641], 'and toilet 1')}${label([584, 412], 'Learning space roof')}${label([390, 312], 'Pool side, south-east')}${label([234, 806], 'Skylight')}</g></svg>`;

// House plan with the route of the hot water.
const wet = new Set(taps.map((t) => t.room));
const box = (r) => { const xs = r.outline.map((p) => p[0]); const ys = r.outline.map((p) => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; };
const inside = rooms.filter((r) => !['veranda', 'westterrace', 'pooldeck'].includes(r.id));
const branch = taps.map((t) => `M${t.at[0]} ${pipes.corridor} V${t.at[1]}`).join(' ');
const ends = [Math.min(...taps.map((t) => t.at[0])), Math.max(...taps.map((t) => t.at[0]))];
const routes = `<svg class="plan" viewBox="85 405 1470 430" role="img" aria-label="Plan with the hot water route from the tank to every tap">
${inside.map((r) => `<polygon class="${wet.has(r.id) ? 'wet' : ''}" points="${r.outline.map((p) => p.join(',')).join(' ')}"/>`).join('')}
<path class="hot" d="M${tx} ${ty} V${pipes.corridor} M${ends[0]} ${pipes.corridor} H${ends[1]} ${branch}"/>
<path class="ret" d="M${tx + 14} ${ty} V${pipes.corridor + 11} H${ends[1] - 12} V${far.at[1] - 24}"/>
<circle class="tankmark" cx="${tx}" cy="${ty}" r="${(system.tankDiameter / 2) * m}"/>${taps.map((t) => `<circle class="tap" cx="${t.at[0]}" cy="${t.at[1]}" r="8"/>`).join('')}
${inside.filter((r) => wet.has(r.id) || ['bed1', 'bed2', 'living', 'learning'].includes(r.id)).map((r) => { const [x, y] = box(r); const at = { utility: [560, 734], wc1: [378, 738], wc2: [1255, 812], kitchen: [1078, 790], bath1: [234, 800], bath2: [1406, 800], bath3: [748, 736], living: [1005, 540] }[r.id] ?? [x, y]; return `<text class="spot" x="${at[0]}" y="${at[1]}">${r.id === 'living' ? 'Living space' : r.name}</text>`; }).join('')}
<text class="spot strong" x="${tx + 24}" y="${ty + 26}" style="text-anchor:start">Tank</text></svg>`;

// How it works.
const cell = (x, y, width, title, lines, cls = '') => `<g class="${cls}"><rect x="${x}" y="${y}" width="${width}" height="${24 + lines.length * 14}" rx="4"/><text class="t" x="${x + 9}" y="${y + 17}">${title}</text>${lines.map((l, i) => `<text x="${x + 9}" y="${y + 32 + i * 14}">${l}</text>`).join('')}</g>`;
const diagram = `<svg class="wiring" viewBox="0 0 960 246" role="img" aria-label="How the collectors, tank, mixing valve and return pump work together">
<path class="sol" d="M160 28 H230 M160 46 H230 M380 28 H470 M380 46 H470"/>
<path class="cold" d="M170 206 H440 V106 H470 M440 156 H805 V62"/>
<path class="hot" d="M660 28 H730 M880 28 H915 V130"/>
<path class="back" d="M870 196 V214 H660 M580 192 V118"/>
<path class="data" d="M305 112 V78 M380 138 H410 V88 H470 M230 138 H85 V62"/>
${cell(10, 10, 150, 'Two collectors', ['On the roof of bedroom 1', `${area.toFixed(1)} m², ${system.tilt}° tilt`], 'strong')}
${cell(230, 10, 150, 'Pump unit', ['Moves antifreeze through', 'the coil in the tank.', 'Expansion vessel'], 'strong')}
${cell(230, 112, 150, 'Controller', ['Starts the pump when the', 'roof is hotter than the tank'])}
${cell(470, 10, 190, `Tank, ${system.tank} L`, ['Hot water at the top,', 'solar coil at the bottom.', `Electric element, ${system.elementKw} kW: heats`, 'the upper half when there', 'is not enough sun. Returning', 'water comes in at the middle'], 'strong')}
${cell(10, 180, 160, 'Cold water supply', ['Softener if needed', 'Safety group, 6 bar'])}
${cell(730, 10, 150, 'Mixing valve', ['No more than 50 °C', 'at the taps'], 'strong')}
${cell(790, 130, 160, 'Hot taps', ['Three bathrooms', 'Two toilets', 'Kitchen, laundry'], 'strong')}
${cell(500, 192, 160, 'Return pump', ['With a timer or button'])}
</svg>`;

// Chart: heat from the sun and from electricity in each month.
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const chart = (() => {
  const top = 380;
  const y = (v) => 175 - (v * 160) / top;
  if (Math.max(...base.months.map((x) => x.need)) > top) throw new Error('The chart scale is too small');
  const grid = [0, 100, 200, 300].map((v) => `<path class="grid" d="M40,${y(v)} H560"/><text x="34" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join('');
  const bars = base.months.map((x, i) => {
    const at = 50 + i * 43;
    const parts = [[0, x.solar, '#f47230'], [x.solar, x.need, '#257de0']].filter(([a, b]) => b - a > 3);
    return `${parts.map(([a, b, color], k) => `<rect x="${at}" y="${(y(b) + (k < parts.length - 1 ? 1 : 0)).toFixed(1)}" width="26" height="${(y(a) - y(b) - (k < parts.length - 1 ? 1 : 0)).toFixed(1)}" fill="${color}"/>`).join('')}<text x="${at + 13}" y="190" text-anchor="middle">${NAMES[i]}</text><text class="pc" x="${at + 13}" y="${(y(x.need) - 4).toFixed(1)}" text-anchor="middle">${percent(x.share)}</text>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 570 196" role="img" aria-label="Heat for hot water from the sun and from electricity in each month">${grid}${bars}</svg>`;
})();

const PARTS = [
  ['hot-kit', 'Solar kit', 'Tank, two collectors and the pump unit. The picture shows the version with two coils'],
  ['hot-station', 'Pump unit', 'With thermometers, pressure gauge and safety valve. Similar model'],
  ['hot-vessel', 'Solar expansion vessel', 'Takes up the liquid when it gets hot. Similar model, 25 L'],
  ['hot-element', 'Electric element', 'Screws into the tank. Similar model'],
  ['hot-mixer', 'Mixing valve', 'Adds cold water, so no tap scalds. ESBE VTA322'],
  ['hot-loop', 'Return pump', 'With a timer, for the far bathrooms. Grundfos Comfort'],
];

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Solar hot water</title><style>${STYLE}
${WIRING}
.wiring .sol { stroke: #d9480f; stroke-width: 3.5; } .wiring .hot { stroke: #c92a2a; stroke-width: 3.5; } .wiring .cold { stroke: #257de0; stroke-width: 3.5; } .wiring .back { stroke: #c92a2a; stroke-width: 2.5; stroke-dasharray: 7 5; }
.panels rect { fill: #1f3f66; stroke: #fff; stroke-width: 1; }
.roof { width: 100%; display: block; } .roof .wall { fill: #d9d6cc; stroke: #1d2630; stroke-width: 2; } .roof .gravel { fill: #f7f6f2; stroke: #8a97a5; } .roof .void { fill: #e2ecdf; stroke: #8a97a5; } .roof .lab text { font-size: 14px; fill: #1d2630; text-anchor: middle; }
.roof .pv { fill: none; stroke: #8a97a5; stroke-width: 1.5; stroke-dasharray: 5 4; } .roof .sky { fill: #d5dade; stroke: #8a97a5; } .roof .tube { fill: none; stroke: #d9480f; stroke-width: 3; } .roof .tankmark { fill: none; stroke: #c92a2a; stroke-width: 2.5; stroke-dasharray: 5 3; } .roof .collar { fill: #1d2630; }
.plan .wet { fill: #fff3dc; } .plan .hot { fill: none; stroke: #c92a2a; stroke-width: 5; stroke-linejoin: round; } .plan .ret { fill: none; stroke: #c92a2a; stroke-width: 2.5; stroke-dasharray: 9 7; } .plan .tap { fill: #c92a2a; stroke: #fff; stroke-width: 2; } .plan .tankmark { fill: #fff3dc; stroke: #c92a2a; stroke-width: 4; }
.plan .spot { font-size: 19px; fill: #1d2630; text-anchor: middle; } .plan .spot.strong { font-weight: 700; }
.boxed.big { grid-template-columns: 172mm 1fr; } .boxed.big.roofs { grid-template-columns: 138mm 1fr; }
.names td:first-child { white-space: nowrap; } .chart { width: 100%; display: block; } .chart text { font-size: 10px; fill: #566372; } .chart .grid { stroke: #d5dade; stroke-width: .6; } .chart .pc { font-size: 9px; }
</style></head><body>
<h1>Solar hot water: tank, collectors and cost</h1>
<p class="meta">Hot water for all three bathrooms, both toilets, the kitchen and the laundry. For pricing by a plumber, and for review by the engineers before anything is ordered.</p>

<h2>What it includes</h2>
<ul class="tight">
<li><strong>One ${system.tank} L tank in the laundry,</strong> in the corner by toilet 1. The electrical plan already shows a 200 L hot water boiler there. The larger tank needs about the same floor space.</li>
<li><strong>Two flat collectors on the roof of bedroom 1,</strong> facing the pool side, south-east. No tank on the roof.</li>
<li><strong>About ${percent(base.covered)} of the heat from the sun</strong> with ${system.people} people living here all year, and ${percent(six.covered)} with 6. From May to September almost all of it.</li>
<li><strong>An electric element as backup</strong> for dull days and guests.</li>
<li><strong>A return pump for the far bathrooms.</strong> Without it, ${name(far.room).toLowerCase()} would wait about ${Math.round(far.seconds / 10) * 10} seconds for hot water.</li>
<li><strong>Safe water:</strong> no tap above 50 °C, and the whole tank heated to 60 °C once a week against legionella.</li>
</ul>
${table(['Part', 'Proposal', 'Quantity'], [
  ['Tank', `Helioakmi 300 BL1 or equal, enamelled steel, one coil, ${(system.tankDiameter * 100).toFixed(0)} cm wide and ${system.tankHeight.toFixed(2)} m high`, 1],
  ['Collectors', `Selective, ${system.collectorSize[1].toFixed(2)} × ${system.collectorSize[0].toFixed(3)} m, in the same kit`, system.collectors],
  ['Pump unit and controller', 'In the same kit, with the solar expansion vessel, antifreeze and roof frame', 1],
  ['Electric element', `${system.elementKw} kW, with thermostat, safety cut-out and timer`, 1],
  ['Mixing valve', 'ESBE VTA322 or equal, set to 50 °C', 1],
  ['Return pump', 'Grundfos Comfort 15-14 with timer, or equal', 1],
], 'tight')}
<p class="note"><strong>Budget: about ${hundred(total)} including VAT and installation.</strong> Likely range ${range}. It saves about ${tens(saving)} a year compared with an electric tank, if ${system.people} people live here all year.</p>

<h2 class="page">The tank in the laundry</h2>
<div class="boxed big"><figure class="plain">${numbered('tank', 'Computer render of the hot water tank in the laundry, with numbered parts', TANK_POINTS)}<figcaption class="meta">Computer render, to scale, not a photo. Red: hot. Blue: cold. Orange: return. Black: to the roof. The pipe layout is a proposal.</figcaption></figure><div>
<ol class="tight">
<li>Tank, ${system.tank} L</li>
<li>Pump unit for the solar circuit</li>
<li>Solar controller</li>
<li>Expansion vessel, solar circuit</li>
<li>Mixing valve</li>
<li>Return pump</li>
<li>Electric element</li>
<li>Safety group on the cold water</li>
<li>Expansion vessel, drinking water</li>
</ol>
<h3>Why ${system.tank} L</h3>
<p>One full tank at 60 °C gives about ${showers(system.tank)} showers of 6 minutes, and 200 L gives about ${showers(200)}. The sun covers nearly the same share with either (${percent(base.covered)} or ${percent(smallTank.covered)}), so the larger tank is for guests.</p>
<h3>Fit</h3>
<p>Full, it weighs about ${Math.round(fullKg / 10) * 10} kg. It passes through the 0.90 m door. Leave 60 cm free above it for changing the anode.</p>
</div></div>

<h2 class="page">The collectors on the roof</h2>
<div class="boxed big roofs"><figure class="plain">${numbered('collectors', 'Computer render of the two collectors on the roof of bedroom 1', ROOF_POINTS)}<figcaption class="meta">Computer render, to scale, not a photo. 1: collectors. 2: insulated pipes over the low wall. 3: sealed opening above the laundry.</figcaption></figure>
<figure class="plain">${roof}<figcaption class="meta">Blue: collectors. Orange: pipes. Red circle: the tank below. Dashed: solar electricity panels, if ordered. They do not overlap.</figcaption></figure></div>
<ul class="tight">
<li><strong>Place:</strong> ${((right - cx) * U).toFixed(2)} m wide and ${deep.toFixed(2)} m deep, ${((place.skylight[1] - back) * U).toFixed(1)} m in front of the place where the roof plan draws a skylight over bathroom 1, and ${((cy - 422) * U).toFixed(1)} m behind the front roof wall.</li>
<li><strong>Height:</strong> the top edge is about ${(0.16 + long * Math.sin(tilt)).toFixed(1)} m above the gravel, and the roof wall is about 0.3 m. This far back, the roof edge should hide them from the pool deck. They can be seen from the sides and from higher ground.</li>
<li><strong>Weight:</strong> about ${system.collectors * system.collectorWeight} kg for the collectors, plus about 600 to 900 kg of concrete blocks against the wind, because at ${system.tilt}° they catch more of it than flat panels. The Greek rules give 33 m/s for the islands, or gusts of about 160 km/h at this roof. Bolting the frame to small concrete bases, made before the roof is finished, is the stronger choice. The roof insulation lies on top of the concrete, so the blocks need wide pads that do not crush it. The structural engineer must approve this.</li>
<li><strong>No screws through the waterproofing.</strong> The only opening is the one for the pipes.</li>
</ul>

<h2 class="page">How it works</h2>
${diagram}
<p class="key"><b style="background:#d9480f"></b>Solar circuit with antifreeze<b style="background:#c92a2a"></b>Hot water<b style="background:#257de0"></b>Cold water and sensors<b style="background:#c92a2a;height:2pt"></b>Return, dashed</p>
<div class="cols"><div>
<h3>Heat for hot water, kWh a month</h3>
${chart}
<p class="key"><b style="background:#f47230"></b>From the sun<b style="background:#257de0"></b>From electricity</p>
</div><div>
<h3>What this assumes</h3>
<p>${system.people} people all year, ${system.litresPerPerson} L each a day at ${system.useTemperature} °C, and ${system.lossesPerDay} kWh a day lost from the tank and pipes. That is ${kwh(base.need)} kWh a year: ${kwh(base.solar)} from the sun and ${kwh(base.backup)} from electricity.</p>
${table(['People', 'Heat a year', 'From the sun', 'Electricity'], [3, 4, 6, 8].map((people) => { const r = hotWater(climate, system, { people }); return [people, `${kwh(r.need)} kWh`, percent(r.covered), `${kwh(r.backup)} kWh`]; }), 'tight')}
<p>If the house is used only in summer, the sun covers nearly everything but the yearly saving is smaller. These are estimates from average weather (f-chart method) with typical collector values.</p>
</div></div>

<h2 class="page">Hot water at every tap</h2>
<figure class="plain">${routes}<figcaption class="meta">Red: hot water. Dashed: return. The route is a proposal. If pipes are already in the walls, use those and mark their real route.</figcaption></figure>
<div class="cols" style="margin-top:4mm"><div>
${table(['Room', 'Hot water for', 'Pipe', 'Wait without return'], taps.map((t) => [name(t.room), t.use, `${Math.round(t.metres)} m`, `about ${Math.max(5, Math.round(t.seconds / 5) * 5)} s`]), 'tight names')}
</div><div>
<ul class="tight">
<li><strong>The return pipe</strong> runs beside the hot pipe back to the tank. Its pump fills the hot pipe before you need it, in the morning and evening or when you press a button.</li>
<li><strong>Do not run it all day.</strong> The pipe loses heat whenever it is warm.</li>
<li><strong>If the walls are closed and there is no return pipe,</strong> put a 10 to 15 L electric heater in ${name(far.room).toLowerCase()}, fed from the hot pipe, instead of opening walls.</li>
<li>Pipe length includes ${pipes.rise} m for going up and down. Waiting time is for a 20 mm pipe and a basin tap at ${pipes.litresPerMinute} L a minute.</li>
</ul>
</div></div>

<h2 class="page">Photos of the parts</h2>
<div class="products three">${PARTS.map(([file, title, text]) => `<figure><img src="images/product-${file}.jpg" alt="${title}"><figcaption><strong>${title}</strong>${text}</figcaption></figure>`).join('')}</div>
<p class="meta" style="margin-top:5mm">Photos: Helioakmi (kit), Sorel (pump unit), Varem (vessel), Tesy (element), ESBE and Grundfos, from the makers and their shops. Not to the same scale. “Similar model” means the kit may contain another make.</p>

<h2 class="page">Equipment requirements</h2>
${table(['Part', 'Requirement'], [
  ['Tank', `${system.tank} L, enamelled or stainless steel, for drinking water, up to 95 °C. One coil of at least 1.4 m². Magnesium anode if enamelled. Heat loss about 2.2 kWh a day or less. A stainless tank costs more but needs no anode`],
  ['Collectors', `Two selective flat collectors, about ${area.toFixed(1)} m² in total, with Solar Keymark. Side by side, connected at opposite corners, with the sensor at the hot corner`],
  ['Pump unit', 'Pump, safety valve, pressure gauge, flow meter, filling valves and a non-return valve, so the tank does not cool through the roof at night'],
  ['Controller', 'Compares roof and tank. It limits the tank temperature, protects the collectors when nobody is home, and has a second output for the electric element'],
  ['Electric element', `${system.elementKw} kW, 230 V, at the middle of the tank, so it heats only the upper half. Its own thermostat and a separate safety cut-out. It must be approved for this tank`],
  ['Mixing valve', 'For drinking water, set to 50 °C, and rated for the hottest water the tank can hold. Non-return valves on both inlets. Connect the return pipe to the tank and to the cold side of the valve, as its maker shows, so the loop cannot overheat'],
  ['Return pump', 'Bronze or stainless, for drinking water, with a timer. A non-return valve beside it'],
  ['Expansion vessels', 'One for antifreeze, rated for solar use. One for drinking water, on the cold pipe'],
  ['Safety group', '6 bar, on the cold pipe with no tap between it and the tank. Its outlet runs visibly to a drain'],
  ['Pipes', 'Solar circuit: copper or stainless only, with insulation for 150 °C and sunlight. Never plastic. Hot and return pipes: insulated along their whole length'],
], 'tight')}

<h2 class="page">Installation requirements</h2>
<ul class="tight">
<li><strong>Approval.</strong> The mechanical engineer checks the size against the energy study. Greek rules ask new houses to heat part of their hot water with the sun. The structural engineer approves the roof load and ballast.</li>
<li><strong>Electrical.</strong> The element needs its own breaker, RCD, contactor and timer, by a licensed electrician to ELOT HD 60364. The electrical plan already shows a supply at this place. Bond the tank and pipes.</li>
<li><strong>Legionella.</strong> Once a week the whole tank reaches 60 °C, by the sun or the element. After a long absence, heat it first, then run every tap for a few minutes.</li>
<li><strong>Heat in summer.</strong> The liquid can get far above 100 °C when nobody uses hot water. Switch on the controller’s holiday setting when you leave, or cover the collectors.</li>
<li><strong>Hard water</strong> leaves scale on the element. Measure it, and put a softener before the tank if needed.</li>
<li><strong>Leaks.</strong> The laundry needs a floor drain, or a tray and a water sensor under the tank.</li>
</ul>
<div class="cols"><div>
<h3>Card for the wall</h3>
<ol class="tight">
<li><strong>No hot water:</strong> check the breaker and the timer of the element.</li>
<li><strong>Pressure gauge below 1 bar:</strong> call the plumber. Do not fill the solar circuit with plain water.</li>
<li><strong>Every year:</strong> open the safety group for a moment, look at the anode, and check the pressure.</li>
<li><strong>Every 5 years or so:</strong> have the antifreeze tested.</li>
<li><strong>Leaving for weeks:</strong> element off, holiday setting on.</li>
</ol>
</div><div>
<h3>Acceptance checks</h3>
<ol class="tight">
<li>On a sunny day the pump starts by itself, and the tank warms up.</li>
<li>At night the pump stops, and the pipe to the roof stays cold.</li>
<li>No tap gives more than 50 °C, measured at ${name(taps[0].room).toLowerCase()} with the tank at its hottest.</li>
<li>With the return pump on, ${name(far.room).toLowerCase()} has hot water within about 10 seconds.</li>
<li>The element heats the upper half to 60 °C and stops by itself.</li>
<li>No leaks in the roof opening after a water test.</li>
<li>You get the manuals, the settings and a labelled photo of the finished pipes.</li>
</ol>
</div></div>

<h2 class="page">Cost of solar hot water</h2>
${table(['Item', 'Number', 'Each', 'Cost', 'Price from', 'Note'], [
  ...costRows,
  { total: ['Total, VAT included', '', '', euro(total), '', ''] },
], 'dense')}
<p class="meta">A budget, not a quote. Likely range ${range}. Shop names link to prices seen on ${costs.checked}. Only the kit includes delivery. The rest are assumptions. Not included: a reserve, pipes from the tank to the taps, taps and showers, a softener, a scaffold or crane, and yearly service.</p>
<h3>Other ways to do it</h3>
${table(['System', 'Equipment', 'For', 'Against'], [
  ['<strong>This proposal</strong>', hundred(groupSum('kit')), 'Clean roof line, tank indoors where the plan shows it, sun covers most of the year', 'Highest installation cost, a pump and controller to look after'],
  ['Roof heater with the tank on top, 300 L', '€1,200 to €1,500', 'Cheapest, no pump, and it also needs less space indoors', 'Tank visible on the flat roof, about half a tonne in one place, and scale and heat loss outdoors'],
  ['Heat pump tank, 300 L', 'about €2,100', 'Nothing on the roof. Uses about a quarter to a third of the electricity of an electric tank, and could run on the solar panels if you order them', 'Fan noise, cools the laundry, and the engineer must confirm that it meets the solar rule'],
], 'tight')}

<h2 class="page">Confirm before ordering</h2>
<ol class="tight">
<li><strong>What is already bought or installed.</strong> A solar water heater, a tank, or pipes in the walls would change this plan and its cost.</li>
<li><strong>Return pipe.</strong> Whether one already runs from the far bathrooms to the laundry. It is taken as in place. If there is none, lay it now, before the ceilings are closed: about 25 m, for about €230 plus the work.</li>
<li><strong>Energy study.</strong> The share of hot water it asks from the sun, and the system it names.</li>
<li><strong>Roof.</strong> Its strength, the waterproofing, and whether the collectors need a change to the permit, because the roof plan does not show them.</li>
<li><strong>Laundry.</strong> The real size of the corner, the drain, and that the tank does not block the switch panel in the corridor or the inverter drawn on the wall by toilet 1.</li>
<li><strong>Use.</strong> How many people, and whether the house is lived in all year. This decides the saving.</li>
<li><strong>Water.</strong> Hardness and pressure.</li>
<li><strong>Control.</strong> This system works by itself and is not in the Domus app. The app could heat the tank with spare solar electricity later, through a Shelly in the element’s box.</li>
<li><strong>Two or three quotes</strong> from plumbers who work in Crete, for the same list of parts.</li>
</ol>

<h2>Sources</h2>
<p>Checked on ${costs.checked}. Items marked * were read only as a search summary, so check them before relying on them.</p>
<ul class="tight">
<li>Solar kit: ${link('https://olastore.gr/product/helioakmi-vs300-bl1-black-selective/', 'price, parts and sizes')}, ${link('https://www.coolservice4u.gr/product/168/iliakoi-thermosifones-iliaka-systimata-bebiasmenis-kykloforias-helioakmi-iliako-systima-bebiasmenis-kykloforias-helioakmi-vs300bl2-2-enallaktes-5.24m%C2%B2-epilektikoi-syllektes-', 'the version with two coils')}, ${link('https://mastersol.gr/p/iliako-systima-veviasmenis-kykloforias-mastersol-bl2-300-6-300-litra-triplis-energeias-me-6tm-syllekti-a/', 'a similar kit by Mastersol')}</li>
<li>Weight against the wind: ${link('https://grant.ie/media/1293/grant-solar-thermal-06-10.pdf', 'Grant, 290 kg for each collector*')}, ${link('https://bosch-us.boschhc-documents.com/download/file/file/6720614820.pdf', 'Bosch, up to 450 kg*')}. Wind: ${link('https://archive.opengov.gr/yme/?p=1732', 'Greek annex*')}</li>
<li>Mixing valve: ${link('https://lp-varaosaksi.fi/Esbe-VTA322-35-60C-15-15-G3/4/en', 'ESBE VTA322*')}. Return pump: ${link('https://www.skroutz.gr/c/1411/kykloforites/m/8307/Grundfos.html?keyphrase=15-14', 'Grundfos Comfort 15-14*')}</li>
<li>Other ways: ${link('https://mastersol.gr/p/iliakos-thermosifonas-300lt-mastersol-eco-epilektikos-46t-m-diplis-energeias/', 'roof heater, 300 L*')}, ${link('https://www.bestprice.gr/cat/6257/hliakoi-thermosifones/f/1825_251000-0_1826_42633_1829_42631/300lt-kai-ano-glass-diplhs-energeias.html', 'price comparison*')}, ${link('https://www.thermocity.gr/index.php?product_id=32810&route=product%2Fproduct', 'heat pump tank, 300 L*')}</li>
<li>Rules and use per person: ${link('https://www.kenak.gr/files/TOTEE_20701-1_2017.pdf', 'Technical guideline 20701-1/2017*')}, ${link('https://selectra.gr/energeia/odigoi/iliakos-thermosifonas', 'summary of the solar rule*')}</li>
<li>Weather: ${climate.source}. Electricity at €${tariff.buy.toFixed(2)} a kWh, as in the solar specification</li>
</ul>
</body></html>`;

await publish('hot-water', html);
