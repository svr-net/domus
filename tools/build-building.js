// Builds docs/building-work.html and .pdf from config/building.json and the totals of the other documents. Run it last.
import fs from 'node:fs';
import path from 'node:path';
import { building, groupCost, rowCost, wholeBudget } from './budget.js';
import { priceFrom } from './costs.js';
import { STYLE, euro, link, publish, table, terraceCheck } from './page.js';

const { checked, rate, groups } = building;
const read = (name) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', `${name}.json`), 'utf8'));
const hundred = (v) => euro(Math.round(v / 100) * 100);
const budget = wholeBudget();
const total = budget.reduce((sum, [, cost]) => sum + cost, 0);
const parking = groups.find((g) => g.name === 'Parking roof with screens');
const pergola = groups.find((g) => g.name === 'Pergola at bedroom 1');
const bathrooms = groups.find((g) => g.name === 'Bathrooms and toilets');
const work = groups.reduce((sum, g) => sum + groupCost(g), 0);

/** Cost of single rows in another document, found by the start of their name. */
const cost = (rows, ...names) => names.reduce((sum, name) => {
  const row = rows.find(([item]) => item.startsWith(name));
  if (!row) throw new Error(`No cost row ${name}`);
  return sum + row[1] * row[2];
}, 0);
const here = (name) => {
  const row = groups.flatMap((g) => g.rows).find(([item]) => item === name);
  if (!row) throw new Error(`No building row ${name}`);
  return rowCost(row);
};
const pool = read('pool').costs, car = read('solar').costs.car, water = read('hot-water').costs;
const air = read('hvac').finish.toPay;
const airPart = (start) => air.find(([name]) => name.startsWith(start))[1].reduce((sum, [, count, price]) => sum + count * price, 0);
const about = (v) => euro(Math.round(v / 10) * 10);
const HERE = 'This document';

const electrician = [
  ['Main switch board', 'Not fitted yet. Build and connect it, with RCDs and surge protection', here('Main switch board'), HERE],
  ['Supply from the road', 'The line from the pole to the building-site meter is there. Bring the power from the meter to the main board', here('Supply from the road'), HERE],
  ['Sockets, about 50', 'Buy and connect them. The boxes and cables are there', here('Sockets, about 50'), HERE],
  ['Light switches', 'Fit the double buttons and the battery switches', '', 'Indoor lighting'],
  ['Light lines, pendants and fans', 'Connect them to the cables that are there. Only short cables above the ceiling are new', '', 'Indoor lighting'],
  ['Lamps on the pillars, beside the doors and on the entrance side', 'Fit them on the cables that are there', '', 'Outdoor lighting'],
  ['Lines on steps, terraces and BBQ, and the pool light', 'Connect the four outdoor cabinets, fit the strips', '', 'Outdoor lighting'],
  ['Kitchen, bathroom floor heating, gate motor', 'Connect them', here('Kitchen, floor heating and gate motor'), HERE],
  ['Air conditioning', 'Breakers, roof switches and wall controllers', airPart('Electrical'), 'Air conditioning'],
  ['Water heater', 'Breaker, contactor and timer', cost(water.electrical, 'Breaker') + cost(water.labour, 'Electrician'), 'Hot water'],
  ['Engine room', 'Control panel, pumps, lights, earthing of the pool, certificate', cost(pool.room, 'Control panel') + cost(pool.labour, 'Electrician', 'Electrical certificate'), 'Pool plant'],
  ['Outdoor socket for the pool robot', 'Fit it on an outdoor cable that is there', cost(pool.robot, 'Outdoor socket'), 'Pool plant'],
  ['Car charging', 'Breaker, connection and certificate', cost(car, 'Own breaker', 'Electrician', 'Certificate'), 'Solar and heating'],
  ['Test all cables, earthing, papers', 'Label every cable, measure the earthing, papers for the grid connection', here('Find, label and test all cables') + here('Tests, drawings and papers'), HERE],
];
const yourselves = [
  ['Burglar alarm and cameras', 'Buy a set of each and connect them to the cables', here('Burglar alarm') + here('Cameras with recorder'), HERE],
  ['Smoke and heat alarms, fire extinguisher', 'Screw them on after painting. They need no cables', here('Smoke and heat alarms') + here('Fire extinguisher'), HERE],
  ['Door video', 'Buy a set. The electrician only brings the power', here('Door video'), HERE],
  ['Internet and TV', 'Cabinet, router, plugs and aerial', here('Network cabinet, router and data plugs') + here('TV aerial and plugs'), HERE],
  ['Set-up of the Shelly devices', 'The electrician wires them in. If you set them up yourselves, about €500 falls away', '', 'Indoor lighting'],
];
const dropped = [
  ['Ceiling spots', 'Replaced by the light lines'],
  ['Low garden lamps, and lamps on the engine room stairs', 'Replaced by light lines and solar lamps'],
  ['Emergency lights', 'The fire rule asks for them in blocks of flats, not in a private house'],
  ['Smart switches of another make', 'Replaced by the Shelly devices'],
];
const plumber = [
  ['Water and drain pipes in the house', 'In place, and connected to the sewer', '', 'Nothing to pay'],
  ['Drains of the air conditioning', 'Still to do, before the ceilings close', airPart('Drains'), 'Air conditioning'],
  ['Baths, basins, toilets, showers, sinks, tank', 'Close the floor holes in the toilets before tiling. Connect everything after it', here('Connect the fittings'), HERE],
  ['Solar water heater', 'Fit and connect the tank and the collectors', cost(water.labour, 'Plumber'), 'Hot water'],
  ['Water tank, pressure pump, softener', 'Buy them. Needed for the house, because there is no town water yet', here('Water tank') + here('Pressure pump') + here('Water softener'), HERE],
  ['BBQ basin and tap', 'Buy them and connect them to the pipes that are there', here('BBQ basin, tap and top'), HERE],
  ['Pool pipes in the engine room', 'Pipes and valves. The pool technician connects the equipment', cost(pool.water, 'Pipes, valves'), 'Pool plant'],
  ['Rain pipes, main sewer, pipe for a water meter', 'Taken as in place. Check them before the driveway is poured', '', 'Nothing to pay'],
];
// The plot with the pool side up, in metres, from the same points as the wall in tools/boundary.py. The old walls are only a sketch.
const sitePlan = `<svg class="plan site" style="min-width:0" viewBox="-33.5 -31 67.5 62" role="img" aria-label="Plan of the plot: the new stone wall along the road, round the corner and up the lane, the car gate, the parking and the house">
<path class="way" d="M-34 -28.5 L-30 -28 L-24 -26 L-16 -21.5 L-8 -18.5 L0 -16.8 L12 -16 L34 -17.3"/><path class="way" d="M-32.6 -24 L-31.8 -9 L-29.6 5 L-28 24"/>
<path class="old" d="M31 -13.5 L30 28 L-24.6 28 L-24.9 24.5"/>
<rect class="deck" x="-2" y="1" width="26.3" height="8.9"/><rect class="block" x="-8.8" y="12.8" width="30.5" height="8.6"/><rect class="canopy" x="-22.7" y="19.7" width="6.1" height="5.5"/>
<path class="new" d="M31 -13.5 L23.8 -12.75 L15.2 -12.4 L4.4 -12.7 L0.13 -13.04 L-6.31 -14.24 L-9.06 -15.22 L-17.22 -18.1 L-25.66 -22.56 L-28.6 -23.65 Q-30.6 -24.3 -30.78 -20.8 L-30.46 -16.4 L-29.24 -8.91 L-28.5 -2.72 L-27.57 5.01 L-26.94 9.55 L-25.85 17.37"/><path class="leaf" d="M-25.85 17.37 L-25.3 21.34"/>
<text x="14" y="-19.4">Road</text><text x="-29.4" y="2" transform="rotate(-82 -29.4 2)">Lane</text><text x="6.5" y="18.1">House</text><text x="11.2" y="6.4">Pool deck</text><text x="6" y="-9.2" class="b">New stone wall, 1.5 m high</text><text x="-15.6" y="24.2" style="text-anchor:start">Parking</text><text x="-23.9" y="17.4" style="text-anchor:start">Gate</text><text x="8" y="26.6">Old stone walls stay</text></svg>`;
// The pergola from above, in plan units, with the pool side up. The same sizes as in tools/pergola.py.
const pergolaPlan = (() => {
  const [outer, right, front, back] = [-64.5, 340, 92, 322.1];
  const rafters = [-68, ...Array.from({ length: 6 }, (_, k) => outer + (194.3 / 7) * (k + 1)), ...Array.from({ length: 8 }, (_, k) => 129.8 + (210.2 / 7) * k)];
  const rect = (cls, x0, y0, x1, y1) => `<rect class="${cls}" x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${(x1 - x0).toFixed(1)}" height="${(y1 - y0).toFixed(1)}"/>`;
  const wide = (cls, y, a, b, text, up = -5) => `<path class="${cls}" d="M${a} ${y}H${b}M${a} ${y - 5}v10M${b} ${y - 5}v10"/><text class="${cls}" x="${(a + b) / 2}" y="${y + up}">${text}</text>`;
  return `<svg class="plan perg" style="min-width:0" viewBox="-104 36 540 404" role="img" aria-label="Plan of the pergola: front beam on two posts, back beam in two pieces on the concrete pillars, 15 rafters and six strips of cloth">
<path class="floor" d="M-85 71H418V414H124V411H-85z"/>${rect('solid', -94, 71, -85, 411)}${rect('solid', 84, 414, 436, 440)}${rect('slide', 153, 414, 297, 421)}<path class="channel" d="M-85 173.65H418"/>
${Array.from({ length: 6 }, (_, k) => rect('cloth', -71, 97 + k * 36.2, 344, 131.3 + k * 36.2)).join('')}${rafters.map((x, k) => rect('rafter', x - 1.65, 95.3, x + 1.65, k === 7 || k === 14 ? 316 : back - 3.3)).join('')}
${rect('beam', -72, front - 3.3, 345, front + 3.3)}${rect('beam', -72, back - 3.3, 123.6, back + 3.3)}${rect('beam', 136, back - 3.3, 333.8, back + 3.3)}
${[[123.6, 136], [333.8, 346.2]].map(([a, b]) => rect('pillar', a, 316, b, 344)).join('')}${[[outer, front], [right, front], [outer, back]].map(([x, y]) => rect('post', x - 6, y - 6, x + 6, y + 6)).join('')}
${wide('dim', 60, -72, 345, '8.8 m')}${wide('dim', 352, 136, 333.8, 'Piece 1: 4.2 m', 15)}${wide('dim', 340, -72, 123.6, 'Piece 2: 4.1 m', 15)}<path class="dim" d="M364 88.7V325.4M359 88.7h10M359 325.4h10"/><text class="dim" x="385" y="212">5.0 m</text>
${wide('ask', 386, -85, 123.6, 'About 4.4 m: measure it', 16)}<text x="225" y="434">Bedroom 1, sliding door</text><text x="396" y="168" class="blue">Channel</text></svg>`;
})();
// The same from the outer end, in centimetres, with the pool side on the left.
const pergolaSide = (() => {
  const at = (y) => (y - 92) * 2.1167;
  const box = (cls, y0, y1, z0, z1) => `<rect class="${cls}" x="${at(y0).toFixed(1)}" y="${-z1}" width="${(at(y1) - at(y0)).toFixed(1)}" height="${z1 - z0}"/>`;
  const height = (y, z, text) => `<path class="dim" d="M${y} 0V${-z}M${y - 9} 0h18M${y - 9} ${-z}h18"/><text class="dim" x="${y - 14}" y="${-z / 2}" style="text-anchor:end">${text}</text>`;
  return `<svg class="plan perg side" style="min-width:0" viewBox="-130 -400 970 440" role="img" aria-label="Side view of the pergola: 2.50 m high in front, 3.17 m at the back, where the beam touches the concrete beam of the house">
<rect class="floor" x="-130" y="0" width="970" height="40"/>${box('solid', 414, 500, 0, 372)}${box('slide', 411, 415, 0, 249)}${box('pillar', 316, 344, 0, 342)}${box('solid', 316, 414, 342, 372)}
<path class="rafter" d="M${at(95.3)} -285.5L${at(318.8)} -341V-325L${at(95.3)} -269.5z"/><path class="weave" d="M${at(97)} -278L${at(314)} -333"/>
${box('beam', 88.7, 95.3, 250, 286)}${box('beam', 318.8, 325.4, 317.5, 341.5)}${box('wood', 88.7, 95.3, 0, 250)}${box('wood', 318.8, 325.4, 0, 317.5)}
${height(-32, 250, '2.50 m')}${height(440, 317.5, '3.17 m')}<text x="${at(457)}" y="-110">Bedroom 1</text><text x="${at(379)}" y="-352" class="in">Concrete</text><text x="-60" y="27">Pool side</text></svg>`;
})();
// Alarms, in plan units. The openings are those of the electrical plan. Windows that do not open have no contact.
const guard = {
  smoke: [[280, 610], [1360, 610], [584, 540], [560, 630], [1005, 552]],
  heat: [[1078, 735], [553, 705]],
  motion: [[118, 445], [1522, 445], [483, 446], [1156, 446], [853, 776], [351, 617], [1290, 617]],
  doors: [[233, 426, 1], [583, 426, 1], [1005, 426, 1], [1407, 426, 1], [893, 794, 1], [516, 753, 1]],
  windows: [[340, 470], [129, 711], [385, 753, 1], [574, 753, 1], [619, 753, 1], [742, 753, 1], [464, 550], [768, 540, 1], [1175, 553], [1300, 470], [1064, 819, 1], [1262, 828, 1], [1511, 715]],
};
const { rooms } = read('house');
const guardPlan = (() => {
  const inside = rooms.filter((r) => !['veranda', 'westterrace', 'pooldeck'].includes(r.id));
  const dot = (cls, letter) => ([x, y]) => `<circle class="${cls}" cx="${x}" cy="${y}" r="11.5"/><text class="in" x="${x}" y="${y + 5}">${letter}</text>`;
  const contact = ([x, y, flat]) => `<rect class="contact" x="${x - (flat ? 9 : 4)}" y="${y - (flat ? 4 : 9)}" width="${flat ? 18 : 8}" height="${flat ? 8 : 18}"/>`;
  const names = { bed1: [200, 520], bath1: [234, 745], learning: [584, 500], utility: [610, 690], bath3: [748, 710], living: [1005, 500], kitchen: [1140, 700], bed2: [1440, 520], bath2: [1406, 745], wc1: [378, 716], wc2: [1254, 792], pantry: [1245, 710] };
  return `<svg class="plan guard" viewBox="85 408 1470 430" role="img" aria-label="Plan of the house with the smoke and heat alarms, the motion detectors, and the contacts on doors and windows">
${inside.map((r) => `<polygon points="${r.outline.map((p) => p.join(',')).join(' ')}"/>`).join('')}
${[...guard.doors, ...guard.windows].map(contact).join('')}${guard.smoke.map(dot('smoke', 'S')).join('')}${guard.heat.map(dot('heat', 'H')).join('')}${guard.motion.map(dot('motion', 'M')).join('')}
<rect class="panel" x="352" y="655" width="46" height="13"/><text x="404" y="650" style="text-anchor:start">Panel</text><rect class="panel" x="843" y="712" width="8" height="18"/><text x="856" y="726" style="text-anchor:start">Keypad</text><rect class="out" x="962" y="664" width="18" height="22"/><text x="986" y="681" style="text-anchor:start">Extinguisher</text>
${Object.entries(names).map(([id, [x, y]]) => `<text x="${x}" y="${y}">${id === 'living' ? 'Living space' : rooms.find((r) => r.id === id).name}</text>`).join('')}</svg>`;
})();
const split = (title, rows) => [[`<strong>${title}</strong>`, '', '', ''], ...rows.map(([name, what, value = '', where = '']) => [name, what, value === '' ? '' : about(value), where])];
const basis = ([, , parts, hours, shop]) => [hours ? [parts ? euro(parts) : '', `${hours} h`].filter(Boolean).join(' + ') : '', priceFrom('Estimate', shop)];
const groupTable = (g) => table(['Work', 'What is counted', 'Parts and hours', 'Price from', 'Cost'], [
  ...g.rows.map((row) => [row[0], row[1], ...basis(row), euro(rowCost(row))]),
  { total: ['Total, VAT included', '', '', '', euro(groupCost(g))] },
], 'dense work');

await publish('building-work', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Building work and whole budget</title><style>${STYLE}
.who td:nth-child(3), .who th:nth-child(3), .sum td:nth-child(3), .sum th:nth-child(3), .work td:last-child, .work th:last-child { text-align: right; } .work { table-layout: fixed; } .work th:nth-child(1) { width: 24%; } .work th:nth-child(3) { width: 12%; } .work th:nth-child(4) { width: 10%; } .work th:nth-child(5) { width: 8%; } .who th:nth-child(1) { width: 25%; } .who th:nth-child(4), .sum th:nth-child(4) { width: 15%; padding-left: 14pt; } .who td:nth-child(4), .sum td:nth-child(4) { padding-left: 14pt; } .sum th:nth-child(1) { width: 25%; }
.keep h3 { margin-top: 8pt; }
.edge { grid-template-columns: repeat(3, 1fr); gap: 6mm; } .edge.four { grid-template-columns: 1.45fr repeat(3, 1fr); align-items: start; }
.plan.site path { fill: none; stroke-linejoin: round; } .plan.site .way { stroke: #c9d1d9; stroke-width: 5; } .plan.site .old { stroke: #a99a88; stroke-width: .5; stroke-dasharray: 1.4 .9; } .plan.site .new { stroke: #b5824a; stroke-width: 1.1; } .plan.site .leaf { stroke: #1d2630; stroke-width: .9; } .plan.site .deck { fill: #e6f1f8; stroke: #8a97a5; stroke-width: .15; } .plan.site .block { fill: #fbfaf6; stroke: #8a97a5; stroke-width: .25; } .plan.site .canopy { fill: #6b7885; } .plan.site text { font-size: 2.5px; fill: #1d2630; text-anchor: middle; } .plan.site .b { font-weight: 700; }
.plan.perg text { font-size: 12.5px; fill: #1d2630; text-anchor: middle; } .plan.perg .floor { fill: #f7f8f9; stroke: #c9d1d9; } .plan.perg .solid { fill: #d5dade; } .plan.perg .slide { fill: #e6f1f8; } .plan.perg .channel { fill: none; stroke: #257de0; stroke-width: 2.5; } .plan.perg text.blue { fill: #257de0; } .plan.perg .cloth { fill: #e9dfc8; } .plan.perg .rafter { fill: #b5824a; } .plan.perg .beam { fill: #8a4f2a; } .plan.perg .pillar { fill: #55616d; } .plan.perg .post { fill: #d9480f; } .cols.sketch { grid-template-columns: 1fr 1.9fr; margin-bottom: 2mm; } .cols.sketch svg.side { max-height: 56mm; } .cols.sketch .plan.perg:not(.side) text { font-size: 15.5px; } .plan.perg .wood { fill: #d9480f; } .plan.perg .weave { stroke: #e9dfc8; stroke-width: 7; } .plan.perg.side text { font-size: 23px; } .plan.perg.side path.dim { stroke-width: 2; }
.plan.perg path.dim { fill: none; stroke: #1d2630; stroke-width: 1.2; } .plan.perg path.ask { fill: none; stroke: #c92a2a; stroke-width: 2; } .plan.perg text.ask { fill: #c92a2a; font-weight: 700; }
.plan.guard text { font-size: 15px; fill: #1d2630; text-anchor: middle; } .plan.guard text.in { fill: white; font-weight: 700; } .plan.guard .smoke { fill: #257de0; } .plan.guard .heat { fill: #d9480f; } .plan.guard .motion { fill: #2b8a3e; } .plan.guard .contact { fill: #2b8a3e; } .plan.guard .panel { fill: #1d2630; } .plan.guard .out { fill: #c92a2a; }
.key { display: inline-block; min-width: 11pt; padding: 0 2pt; border-radius: 6pt; color: #fff; font-weight: 700; text-align: center; } .key.smoke { background: #257de0; } .key.heat { background: #d9480f; } .key.motion, .key.contact { background: #2b8a3e; }
.check.big { font-size: 11pt; padding: 9pt 13pt; margin-bottom: 8pt; } .check.big > strong:first-child { font-size: 13.5pt; }
.park { grid-template-columns: 1.2fr 1fr; gap: 8mm; margin-bottom: 4mm; } .park h3:first-child { margin-top: 0; }
</style></head><body>
<h1>Building work and whole budget</h1>
<p class="meta">Every part of the house that is counted, what it includes, and in which document the details are. Furniture, kitchen and inside doors come later.</p>

<h2>What is counted: about ${hundred(total)}</h2>
${table(['Part', 'What it includes', 'Cost', 'Details in'], [...budget.map(([name, value, , where, what]) => [name, what, euro(value), where]), { total: ['Together', '', euro(total), ''] }], 'dense sum')}
<p class="meta">VAT and installation are included. All amounts are budgets, not quotes. There is no reserve, except 10% spare tiles.</p>

<h2 class="page">Electrical work: who does what</h2>
<p style="max-width:none">The long cables are taken as in place. The switch board, the supply from the road, the sockets and the switches are still to do. An amount is shown where the electrician’s part can be separated. The rest is inside the document named beside it.</p>
${table(['Work', 'What is left', 'Cost', 'Counted in'], [...split('Electrician', electrician), ...split('You can do this yourselves', yourselves), ...split('Not needed', dropped)], 'dense who')}
<p class="note"><strong>Before the ceilings and the paving are closed,</strong> have every cable found, labelled and tested. Photos show empty conduits at the roof openings for the air conditioning, so check those first.</p>

<h2 class="page">Plumbing: what is left</h2>
<div class="check big"><strong>For the plumber: close the floor holes in the two toilets before tiling</strong>
<div class="cols edge" style="grid-template-columns: 1fr 1fr; margin-top: 4pt"><ul class="tight">
<li><strong>Where:</strong> in the floor of the toilet of bathroom 1 and the toilet of bathroom 2, just in front of the wall with the hanging frame.</li>
<li><strong>Why:</strong> the bowl drains through the wall, and there is no basin or shower. A drain without water dries out, and smells and insects come up.</li>
<li><strong>Until then</strong> keep them covered, so that nothing falls in.</li>
</ul><ul class="tight">
<li><strong>First check</strong> that no other drain runs through them.</li>
<li><strong>Then</strong> close the pipe with a sealed plug, fill the hole, and repair the waterproofing over it with the same product.</li>
<li><strong>Bathroom 3</strong> has the same hole beside the shower. Close it too, unless the basin drains through it. Then fit a siphon that also closes when dry.</li>
</ul></div></div>
${table(['Work', 'What is left', 'Cost', 'Counted in'], split('', plumber).slice(1), 'dense who')}

<h2>Cost of the building work: about ${hundred(work)}</h2>
<p class="meta" style="max-width:none">Only work that is in no other document. Hours are at €${rate.toFixed(2)} with VAT. A shop’s name links to the price seen online from ${checked}, without delivery to Crete. Estimates have to be replaced with quotes. The parking roof, the pergola and the bathrooms are in this sum, with their own tables further on.</p>
${groups.filter((g) => ![parking, pergola, bathrooms].includes(g)).map((g) => `<div class="keep"><h3>${g.name}</h3>\n${groupTable(g)}</div>`).join('\n')}

<div class="keep"><h2>The parasol at the BBQ</h2>
<div class="cols edge" style="grid-template-columns: .84fr 1fr 1fr"><figure class="render" style="margin:0"><img src="images/render-parasol.jpg" alt="Computer render of the BBQ on the pool deck, with a white eight-sided parasol on a side post beside it"></figure><ul class="tight" style="margin-top:0">
<li><strong>It moves:</strong> the base has wheels, so it can also shade the sunbeds. The parasol turns all the way round and tilts up to 45°, left and right.</li>
<li><strong>No post in the way:</strong> the post stands at the side.</li>
<li><strong>The cloth</strong> lets air and water through, and has a guarantee of 5 years.</li>
</ul><ul class="tight" style="margin-top:0">
<li><strong>Base:</strong> before you buy, ask the shop if 90 kg is enough for this parasol.</li>
<li><strong>Wind:</strong> the shop gives no limit. Close it when it blows, or when nobody is there.</li>
<li><strong>Fire:</strong> turn the cloth away from the grill while it burns.</li>
</ul></div>

<h2 class="page">How the gate and the stone wall are built</h2>
<div class="cols edge four"><figure class="render">${sitePlan}<figcaption><strong>The plan.</strong> The pool side is up. The old walls are not measured.</figcaption></figure><figure class="render"><img src="images/render-fence.jpg" alt="Computer render from the road, with the stone wall and the house above"><figcaption><strong>From the road.</strong> Only the stones of the plot, 1.5 m high.</figcaption></figure><figure class="render"><img src="images/render-corner.jpg" alt="Computer render of the round corner with the tree and the stone wall on both sides"><figcaption><strong>The corner.</strong> The tree stays. The same wall goes up the lane to the gate.</figcaption></figure><figure class="render"><img src="images/render-gate.jpg" alt="Computer render of the closed grey car gate beside the stone wall and the meter box"><figcaption><strong>The gate.</strong> Closed grey aluminium, beside a wall of the same stones.</figcaption></figure></div>
<div class="cols"><div>
<h3>What goes where</h3>
<ul class="tight">
<li><strong>Along the road:</strong> the stones of the plot, without cement, 1.5 m high.</li>
<li><strong>At the corner:</strong> the wall goes round in a curve, inside the boundary. It is 1.5 m high there too, so a driver leaving the lane sees the road late. A mirror across the road helps.</li>
<li><strong>Up the lane:</strong> the same wall, 1.5 m high. The top follows the slope.</li>
<li><strong>At the gate:</strong> 8 m of the same stone wall, then the sliding gate. The gate opens behind the wall. Cars come in here and park beside the house. Ask the shop about wind, delivery to Crete and full Greek VAT.</li>
<li><strong>The other two sides:</strong> the old stone walls stay as they are.</li>
</ul>
</div><div>
<h3>How the wall is built</h3>
<ul class="tight">
<li><strong>Taken down and built again:</strong> the old walls are low and partly fallen. A 1.5 m wall without cement has to start from the ground.</li>
<li><strong>Thickness:</strong> about 75 cm at the bottom and 45 cm at the top, with both faces leaning in a little. The engineer has to confirm it, also for earthquakes.</li>
<li><strong>Long stones</strong> go through from one face to the other, and the biggest ones go to the bottom and the ends.</li>
<li><strong>Gaps:</strong> fill them with small stones on the garden side, so that fewer animals live in the wall.</li>
<li><strong>No care needed:</strong> nothing to paint, oil or water.</li>
</ul>
</div></div>
<p class="meta" style="max-width:none">The pictures are computer renders, not photos. Besides the stones of the old walls, about 44 m³ of loose stones are needed, and the photos suggest about 35 m³ on the plot. If they run short, 9 m³ more cost about €600 to €800.</p>
<p class="meta" style="max-width:none">The price of the wall is an estimate: 24 days for a mason and a helper at €280 a day for both, a small digger, and VAT. That is about €93 a metre. ${link('https://anemosananeosis.gr/el/xerolithies23/', 'A Greek article of 2023')} gives up to €10,000 for repairing 100 m of such walls. Ask two local masons for a fixed price a metre.</p>

<h2 class="page">The parking for two cars</h2>
<div class="cols park"><figure class="render"><img src="images/render-parking.jpg" alt="Computer render of the parking with a solid roof, three screens down, one front screen up, and the car charger on a post"><figcaption>Solid roof, 6.1 × 5.5 m, with screens on all four sides. One front screen is up. The charger is on the front post.</figcaption></figure><div>
<h3>What it is</h3>
<ul class="tight">
<li><strong>Roof:</strong> insulated panels on a steel frame. It keeps off sun, rain and hail.</li>
<li><strong>Screens:</strong> mesh fabric in side rails. They stop the low sun and most of the dust, and roll up into a box under the roof.</li>
<li><strong>When to use them:</strong> in July the roof alone keeps the sun off until about 16:30. Then low sun comes in from the house side. The front gets sun until about 9:00.</li>
<li><strong>Charger:</strong> on the front post, away from the afternoon sun. It is counted once, under “Car charging point”.</li>
</ul>
<h3>Wind</h3>
<ul class="tight">
<li><strong>Roll the screens up in strong wind.</strong> ${link('https://www.metaform.gr/proionta/katheta-systimata-skiasis/zip-screen-mf/', 'One Greek maker')} gives 50 km/h, or 6 Beaufort, as the limit of its screen. Ask for the limit in writing.</li>
<li><strong>Strong posts:</strong> at 100 km/h the wind pushes one lowered side screen with about 650 kg. The engineer has to size the posts, their feet and the roof for this.</li>
</ul>
</div></div>
${groupTable(parking)}
<p class="meta" style="max-width:none">The roof is an estimate for a local steel workshop. For comparison, ${link('https://www.kottakis.com/shop/stegastra-fourousia/skiastra-aytokinitoubt/carportpanel/', 'a 6 × 5 m kit')} costs €3,348, with no wind limit given and a red roof.</p>
<p class="meta" style="max-width:none">The screens are ${link('https://www.mytenta.gr/%CF%83%CF%85%CF%83%CF%84%CE%B7%CE%BC%CE%B1%CF%84%CE%B1-%CF%84%CE%B5%CE%BD%CF%84%CF%89%CE%BD/%CF%84%CE%B5%CE%BD%CF%84%CE%B5%CF%82-%CE%BA%CE%B1%CE%B8%CE%B5%CF%84%CE%B5%CF%82-%CF%80%CE%BB%CE%B1%CE%B9%CE%BD%CE%B5%CF%82/tenta-katheti-kasetina-me-odigoys-kai-kasoneto/', 'the crank model of an online shop')}. The shop does not say which size its price is for. Screens locked into the rails with a zip and moved by a motor cost about €2,500 more for all six.</p>

<h2 class="page">The pergola at bedroom 1</h2>
<div class="cols edge"><figure class="render"><img src="images/render-pergola.jpg" alt="Computer render by day from the pool steps: the dark timber pergola with woven cream cloth, in front of the pillars of bedroom 1"><figcaption><strong>From the pool steps.</strong> Dark timber with cream cloth strips. The roof rises towards the house.</figcaption></figure><figure class="render"><img src="images/render-pergola-room.jpg" alt="Computer render by day from the door of bedroom 1: the back beam sits between the pillars and touches the concrete beam, with no post in the middle of the view"><figcaption><strong>From bedroom 1.</strong> The timber closes against the concrete, with no post in the view.</figcaption></figure><figure class="render"><img src="images/render-pergola-under.jpg" alt="Computer render by day under the pergola, with the cloth strips woven over and under the rafters"><figcaption><strong>Under the cloth.</strong> A day in July, at about 15:20. The seats are only an example.</figcaption></figure></div>
<div class="cols"><div>
<h3>How it is built</h3>
<ul class="tight">
<li><strong>Back beam in two pieces:</strong> piece 1 sits between the two pillars, in front of the room. Piece 2 goes on from the corner pillar to the outer end, at the same height. Steel shoes on the pillars carry them.</li>
<li><strong>No gap at the top:</strong> piece 1 touches the concrete beam. Close the 5 mm joint with dark sealing tape, so that no water stays in it.</li>
<li><strong>Three posts only:</strong> two in front, and one at the outer end of the back beam.</li>
<li><strong>One deep front beam:</strong> 14 × 36 cm, 8.8 m long, with no post in the middle.</li>
<li><strong>Height:</strong> 2.50 m to walk under in front, and 3.17 m at the house. The roof slopes down to the pool side by about 7°.</li>
<li><strong>Cloth:</strong> six strips, woven over and under the rafters. They stay on all year. Stainless pins through metal eyelets hold them: five at each end, and one at every third rafter.</li>
</ul>
</div><div>
<h3>What makes it safe</h3>
<ul class="tight">
<li><strong>Feet:</strong> steel feet with four anchors in the concrete, not in the tiles or in the cement layer. Fix them before tiling, clear of the rain channel. The posts stand 1 to 2 cm above the floor, so that the timber stays dry.</li>
<li><strong>Shoes on the pillars:</strong> four anchors each, in the concrete behind the render, at least 10 cm from its edges. Find the steel bars with a detector before drilling, because there are many near the top of a pillar.</li>
<li><strong>Care:</strong> check the pins every autumn and after a storm. New stain about every two to three years. The shop gives five years of guarantee on the fabric.</li>
</ul>
</div></div>
${terraceCheck('The pergola uses about 4.4 m from the corner pillar to the end wall. That comes from drone photos, to within about 20 cm. The SketchUp file has 3.82 m, and the plan about 6.1 m. Measure it before the timber is cut. Measure the height too, from the finished floor to the underside of the concrete beam: 3.42 m is used here.')}

<h2 class="page">The pergola: plan, strength and cost</h2>
<div class="cols sketch"><figure class="render">${pergolaPlan}<figcaption>The plan. Orange: the three posts.</figcaption></figure><figure class="render">${pergolaSide}<figcaption>From the outer end. The back beam touches the concrete beam.</figcaption></figure></div>
<p style="max-width:none"><strong>Is it strong enough?</strong> By a first calculation, yes, with the cloth on all year. The engineer has to check and sign it before you order.</p>
<div class="cols"><ul class="tight">
<li><strong>Gusts up to 120 km/h:</strong> the frame holds with the full safety margin and the cloth on.</li>
<li><strong>Feet and anchors:</strong> these matter most. In such a gust the wind can pull up with about 2,200 kg on each front post and on the corner pillar, and push the frame sideways with about 2,100 kg. Safety is included in these weights.</li>
</ul><ul class="tight">
<li><strong>Stronger storms:</strong> the pins and the cloth should give way before the timber. They are the cheapest parts to replace.</li>
<li><strong>Against moving sideways:</strong> two crosses of thin steel rods on top of the rafters, one in each half.</li>
<li><strong>Front beam:</strong> it sinks by 6 mm, and by about 2 cm after many years.</li>
<li><strong>Wind figures:</strong> from ${link('https://structuraldynamics.ulb.be/DOS/en.1991.1.4.2005.pdf', 'the European standard')}, table 7.6.</li>
</ul></div>
${groupTable(pergola)}
<p class="meta" style="max-width:none">The estimates are to be replaced with a quote from a local carpenter. For comparison, ${link('https://ctx.gr/xsilines-pergkoles-kioskia/ksulines-pergkoles/pergkola-me-tentopano/', 'a 4 × 6 m kit with cloth strips')} costs €1,799, without stain and fitting, but this pergola is almost twice as large.</p>

<h2 class="page">The bathrooms and toilets</h2>
<div class="cols edge" style="grid-template-columns: 1.75fr 1.4fr"><div>
<div class="cols edge" style="grid-template-columns: 1fr 1fr"><figure class="render"><img src="images/render-bathroom.jpg" alt="Computer render of bathroom 2: oval white bath beside the small wall, and clear glass on that wall up to the ceiling"><figcaption><strong>Bathrooms 1 and 2.</strong> The bath, and clear glass from the small wall to the ceiling.</figcaption></figure><figure class="render"><img src="images/render-bathroom3.jpg" alt="Computer render of bathroom 3 with fixed glass beside the shower"><figcaption><strong>Bathroom 3.</strong> Fixed glass, 1.10 m wide and about 2.15 m high.</figcaption></figure></div>
<div class="cols edge" style="grid-template-columns: 1fr 1fr"><div>
<h3>Basins and taps</h3>
<ul class="tight">
<li><strong>Two each in bathrooms 1 and 2, one in 3.</strong> The left pipe is the middle, 62 cm or more from the side wall.</li>
<li><strong>Taps:</strong> Grohe BauEdge, from the wall. Order tops without a tap hole.</li>
</ul>
</div><div>
<h3>Fans and toilets</h3>
<ul class="tight">
<li><strong>Fans:</strong> one in each room. Plan the pipe to the outside and check the cable before the ceilings are closed.</li>
<li><strong>Toilets:</strong> no rim inside, and the water turns round the whole bowl. The seat lifts off for cleaning. Check that the bolts are 18 cm apart.</li>
</ul>
</div></div>
</div><div>
<h3 style="margin-top:0">The bath</h3>
<ul class="tight">
<li><strong>Size:</strong> 165 × 85 cm, 55 cm high, with the drain in the middle.</li>
<li><strong>Place:</strong> over the drain pipe in the floor, so about 40 cm from the middle of the small wall, towards the tap. The door passes it by about 15 cm.</li>
<li><strong>Measure on site.</strong> From photos, the tap pipes are 12 cm past the small wall’s end and 12 cm out. The drain is 44 cm along and 55 cm out.</li>
</ul>
<div class="check"><strong>To check with the shop before paying for the baths</strong>
<ol class="tight" style="margin: 2pt 0 0">
<li><strong>Material:</strong> solid surface all through, code CUS16585-301. The page says cast marble, whose coat wears with scrubbing. ${link('https://goldenbath.gr/product/baniera-sirene-cusco-cast-marble/', 'Another shop')} has solid surface at €2,220, €1,220 more for two.</li>
<li><strong>VAT</strong> inside the €1,610, and the price of <strong>delivery</strong>.</li>
<li><strong>Guarantee:</strong> 10 years in writing, and which company gives it.</li>
<li><strong>Drain:</strong> get a drawing of the underside and the weight. The plumber must confirm that it fits the pipe in the floor.</li>
</ol></div>
</div></div>
<h3>Glass without metal</h3>
<div class="cols edge" style="grid-template-columns: 1fr 1fr"><ul class="tight">
<li><strong>On the small wall:</strong> two panes, together 1.95 m wide and about 1.85 m high.</li>
<li><strong>Cheaper:</strong> glass that ends at about 2 m needs no slot, and saves roughly €350.</li>
</ul><ul class="tight">
<li><strong>Before the ceilings are closed:</strong> leave a slot for the glass above the wall.</li>
<li><strong>Measure</strong> only after the tiles and the ceiling are finished.</li>
</ul></div>
${groupTable(bathrooms)}
<p class="meta" style="max-width:none">Prices seen on 1 January 2027, without delivery to Crete. ${link('https://www.melidisglass.gr/showerglasspanel/', 'One glass of 95 × 210 cm')} costs €150 plus VAT.</p>

<h2 class="page">Smoke, fire and burglar alarms</h2>
${guardPlan}
<div class="cols edge" style="margin-top: 5pt"><div>
<h3 style="margin-top:0">What the rule asks</h3>
<ul class="tight">
<li><strong>Fire alarms</strong> in every new house. Up to three floors, separate alarms are enough, in each bedroom and the kitchen at least.</li>
<li><strong>One fire extinguisher</strong> in every private house. Here it hangs in the engine room.</li>
<li>Source: ${link('https://osh.demokritos.gr/wp-content/uploads/2026/02/PD-41_2018_80A_18.pdf', 'Presidential Decree 41/2018')}, chapter B, article 1.7. The engineer should confirm it for this house.</li>
<li><strong>A burglar alarm</strong> is your choice. No rule asks for it.</li>
</ul>
</div><div>
<h3 style="margin-top:0">Smoke and heat</h3>
<ul class="tight">
<li><span class="key smoke">S</span> <strong>Five smoke alarms,</strong> X-Sense XS01-M Link+ Pro.</li>
<li><span class="key heat">H</span> <strong>Two ${link('https://www.skroutz.gr/c/1394/fire_detection/f/1277426/anichneytis-thermokrasias.html', 'heat alarms')},</strong> XH02-M Link+ Pro. In the kitchen and laundry, steam would set off a smoke alarm.</li>
<li><strong>All sound together</strong> by radio, so you hear the kitchen in the bedroom. A message on the phone needs the maker’s hub, not counted.</li>
<li><strong>Place:</strong> on the ceiling, 30 cm or more from walls and lamps, 1 m from fans and air slots.</li>
</ul>
</div><div>
<h3 style="margin-top:0">Burglar alarm</h3>
<ul class="tight">
<li><span class="key contact">&nbsp;</span> <strong>19 contacts:</strong> 6 outside doors and 13 windows that open. The set has 20.</li>
<li><span class="key motion">M</span> <strong>7 motion detectors.</strong> They also cover the large panes that do not open.</li>
<li><strong>Cables:</strong> the film of the house shows one at the top corner of the windows and doors. Count them and find where they end before you buy.</li>
<li><strong>At night</strong> only the contacts are on. When you leave, all of it.</li>
<li><strong>On the phone</strong> with the ${link('https://psihogios.com/product/paradox-ip150/', 'internet module')}. Ask the shop if it fits this panel.</li>
</ul>
</div></div>

<h2 class="page">Not counted</h2>
<div class="cols edge"><div>
<h3>Later, with the furniture</h3>
<ul class="tight">
<li>Furniture, wardrobes, kitchen, inside doors</li>
<li>Bathroom mirrors and tall cupboards</li>
<li>Planters at the driveway, and a pool cover</li>
<li>Flush plates, €60 to €90 each, if none came with the frames in the wall</li>
</ul>
<h3>Not wanted</h3>
<ul class="tight">
<li>Outside sun screens on the windows</li>
<li>A separate room for the low-voltage equipment</li>
<li>Tiles in the engine room and on its stairs</li>
<li>Render on the low garden walls</li>
</ul>
</div><div>
<h3>Not in any amount</h3>
<ul class="tight">
<li>Floor insulation. None was seen, so ask if the energy papers need it</li>
<li>${link('https://timesrevmatos.gr/odigos/ergotaxiako-revma/', 'Changing the building-site meter')} to the final one, if there is a fee for it</li>
<li>Water by truck. The first fill of the pool alone is about ${Math.round(read('pool').water.volume)} m³</li>
<li>Engineers, permits and social insurance</li>
<li>Delivery to Crete, where a shop price is shown</li>
<li>A reserve for surprises</li>
</ul>
</div><div>
<h3>Taken as done</h3>
<ul class="tight">
<li>Concrete, stairs, plaster, insulated outside walls, windows and front door</li>
<li>Waterproofing of the roof, the pool, the bathrooms and showers</li>
<li>The cement layer under the tiles, in the whole house and outside</li>
<li>The air conditioning units, without the work listed above</li>
<li>The line from the pole to the meter, with a connection fee</li>
<li>Showers, taps, toilet frames, insect screens</li>
</ul>
</div></div>

<h2>To confirm</h2>
<ol class="tight" style="max-width:none">
<li><strong>Cables:</strong> that every outdoor cable, the supply of the air conditioning on the roof and the cables of its wall controllers are really in place.</li>
<li><strong>House water:</strong> how the tank is filled until there is town water, by truck or from a well. 10,000 litres last a family of four about two weeks, at 150 litres a person a day.</li>
<li><strong>Final meter:</strong> whether it stays in the pillar that is there. The engineer applies for it, with a new certificate from the electrician. The paid connection needs enough power (kVA) for the car charger and the heat pumps.</li>
<li><strong>Floor height:</strong> about 2 cm from the cement layer to the door frames, for tile and glue. If more, another layer is needed.</li>
<li><strong>Car gate:</strong> the approved plan has an opening of only 1.5 m on the lane. The engineer has to widen it to 4 m before the gate is ordered, and say whether the approved entrance from the road can be left out.</li>
<li><strong>Parking roof:</strong> the approved plan has a pergola of this size here. By law a ${link('https://www.cityengineering.gr/texnikes_eidhseis/%CE%BF%CF%81%CE%B9%CF%83%CE%BC%CF%8C%CF%82-%CF%84%CE%B7%CF%82-%CF%80%CE%AD%CF%81%CE%B3%CE%BA%CE%BF%CE%BB%CE%B1%CF%82-%CE%AC%CF%81%CE%B8%CF%81%CE%BF-2-%CF%80%CE%B1%CF%81-60-%CF%84%CE%BF%CF%85/', 'pergola has no solid roof')}, so the engineer has to change the licence and agree to the screens.</li>
<li><strong>Stone wall:</strong> the approval for the car entrance allows a fence of up to 1.5 m along the road, and the approved plan shows the wall there and up the first 6 m of the lane. The engineer has to confirm 1.5 m for the rest of the lane, because a stone wall above 1 m needs a building permit here (${link('https://landcheck.gr/el/odigos/perifraxi-oikopedou', 'a guide to the rules')}). Also ask about the thickness and the view at the corner.</li>
<li><strong>Terrace at bedroom 1:</strong> the 4.4 m from the corner pillar to the end wall. The pergola, tiles, channel covers, glass railing and a light line depend on it.</li>
<li><strong>Pergola at bedroom 1:</strong> the approved plan shows none in this place. The engineer has to add it, 44 m², confirm its strength, and say which wind the official calculation needs.</li>
<li><strong>Glass railings:</strong> the length on site, and the height that the engineer asks for.</li>
<li><strong>Roof insulation:</strong> proof that the 10 cm boards lie under the waterproof coat. No photo shows them. If they are missing, add about €5,000.</li>
<li><strong>A fixed price for each line</strong> from the electrician, the plumber, the painter and the ceiling builder.</li>
</ol>
</body></html>`);
