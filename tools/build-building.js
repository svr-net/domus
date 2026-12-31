// Builds docs/building-work.html and .pdf from config/building.json and the totals of the other documents. Run it last.
import fs from 'node:fs';
import path from 'node:path';
import { building, groupCost, rowCost, wholeBudget } from './budget.js';
import { priceFrom } from './costs.js';
import { STYLE, euro, link, publish, table } from './page.js';

const { checked, rate, groups } = building;
const read = (name) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', `${name}.json`), 'utf8'));
const hundred = (v) => euro(Math.round(v / 100) * 100);
const budget = wholeBudget();
const total = budget.reduce((sum, [, cost]) => sum + cost, 0);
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
  ['Alarm and cameras', 'Buy a set and connect it to the cables', here('Alarm') + here('Cameras with recorder'), HERE],
  ['Door video', 'Buy a set. The electrician only brings the power', here('Door video'), HERE],
  ['Internet and TV', 'Cabinet, router, plugs and aerial', here('Network cabinet, router and data plugs') + here('TV aerial and plugs'), HERE],
  ['Set-up of the Shelly devices', 'The electrician wires them in. If you set them up yourselves, about €500 falls away', '', 'Indoor lighting'],
];
const dropped = [
  ['Ceiling spots', 'Replaced by the light lines'],
  ['Low garden lamps, and lamps on the engine room stairs', 'Replaced by light lines and solar lamps'],
  ['Emergency lights', 'No rule found that asks for them in a private house. Ask the electrician to confirm'],
  ['Smart switches of another make', 'Replaced by the Shelly devices'],
];
const plumber = [
  ['Water and drain pipes in the house', 'In place, and connected to the sewer', '', 'Nothing to pay'],
  ['Drains of the air conditioning', 'Still to do, before the ceilings close', airPart('Drains'), 'Air conditioning'],
  ['Baths, basins, toilets, showers, sinks, tank', 'Connect them after tiling', here('Connect the fittings'), HERE],
  ['Solar water heater', 'Fit and connect the tank and the collectors', cost(water.labour, 'Plumber'), 'Hot water'],
  ['Water tank, pressure pump, softener', 'Buy them. Needed for the house, because there is no town water yet', here('Water tank') + here('Pressure pump') + here('Water softener'), HERE],
  ['BBQ basin and tap', 'Buy them and connect them to the pipes that are there', here('BBQ basin, tap and top'), HERE],
  ['Pool pipes in the engine room', 'Pipes and valves. The pool technician connects the equipment', cost(pool.water, 'Pipes, valves'), 'Pool plant'],
  ['Rain pipes, main sewer, pipe for a water meter', 'Taken as in place. Check them before the driveway is poured', '', 'Nothing to pay'],
];
const split = (title, rows) => [[`<strong>${title}</strong>`, '', '', ''], ...rows.map(([name, what, value = '', where = '']) => [name, what, value === '' ? '' : about(value), where])];
const basis = ([, , parts, hours, shop]) => [hours ? [parts ? euro(parts) : '', `${hours} h`].filter(Boolean).join(' + ') : '', priceFrom('Estimate', shop)];
const groupTable = (g) => table(['Work', 'What is counted', 'Parts and hours', 'Price from', 'Cost'], [
  ...g.rows.map((row) => [row[0], row[1], ...basis(row), euro(rowCost(row))]),
  { total: ['Total, VAT included', '', '', '', euro(groupCost(g))] },
], 'dense work');

await publish('building-work', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Building work and whole budget</title><style>${STYLE}
.who td:nth-child(3), .who th:nth-child(3), .sum td:nth-child(3), .sum th:nth-child(3), .work td:last-child, .work th:last-child { text-align: right; } .work { table-layout: fixed; } .work th:nth-child(1) { width: 24%; } .work th:nth-child(3) { width: 12%; } .work th:nth-child(4) { width: 10%; } .work th:nth-child(5) { width: 8%; } .who th:nth-child(1) { width: 25%; } .who th:nth-child(4), .sum th:nth-child(4) { width: 15%; padding-left: 14pt; } .who td:nth-child(4), .sum td:nth-child(4) { padding-left: 14pt; } .sum th:nth-child(1) { width: 25%; }
.keep h3 { margin-top: 8pt; }
.edge { grid-template-columns: repeat(3, 1fr); gap: 6mm; }
</style></head><body>
<h1>Building work and whole budget</h1>
<p class="meta">Every part of the house that is counted, what it includes, and in which document the details are. Furniture and fittings come later.</p>

<h2>What is counted: about ${hundred(total)}</h2>
${table(['Part', 'What it includes', 'Cost', 'Details in'], [...budget.map(([name, value, , where, what]) => [name, what, euro(value), where]), { total: ['Together', '', euro(total), ''] }], 'dense sum')}
<p class="meta">VAT and installation are included. All amounts are budgets, not quotes. There is no reserve, except 10% spare tiles.</p>

<h2 class="page">Electrical work: who does what</h2>
<p style="max-width:none">The long cables are taken as in place. The switch board, the supply from the road, the sockets and the switches are still to do. An amount is shown where the electrician’s part can be separated. The rest is inside the document named beside it.</p>
${table(['Work', 'What is left', 'Cost', 'Counted in'], [...split('Electrician', electrician), ...split('You can do this yourselves', yourselves), ...split('Not needed', dropped)], 'dense who')}
<p class="note"><strong>Before the ceilings and the paving are closed,</strong> have every cable found, labelled and tested. Photos show empty conduits at the roof openings for the air conditioning, so check those first.</p>

<h2 class="page">Plumbing: what is left</h2>
${table(['Work', 'What is left', 'Cost', 'Counted in'], split('', plumber).slice(1), 'dense who')}

<h2>Cost of the building work: about ${hundred(work)}</h2>
<p class="meta" style="max-width:none">Only work that is in no other document. Hours are at €${rate.toFixed(2)} with VAT. A shop’s name links to the price seen online on ${checked}, without delivery to Crete. Estimates are rounded and have to be replaced with quotes.</p>
${groups.map((g) => `<div class="keep"><h3>${g.name}</h3>\n${groupTable(g)}</div>`).join('\n')}

<h2 class="page">How the gate and the fence are built</h2>
<div class="cols edge"><figure class="render"><img src="images/render-fence.jpg" alt="Computer render from the road, with the stone wall and four rows of grey slats, and the house above"><figcaption><strong>From the road.</strong> The stones of the plot, with grey slats on top.</figcaption></figure><figure class="render"><img src="images/render-corner.jpg" alt="Computer render of the round corner with the tree, slats along the road and stones only up the lane"><figcaption><strong>The corner.</strong> The tree stays. Stones only go up the lane to the gate.</figcaption></figure><figure class="render"><img src="images/render-gate.jpg" alt="Computer render of the closed grey car gate beside the stone wall and the meter box"><figcaption><strong>The gate.</strong> Closed grey aluminium, beside a wall of the same stones.</figcaption></figure></div>
<div class="cols"><div>
<h3>What goes where</h3>
<ul class="tight">
<li><strong>Along the road:</strong> the stones of the plot, without cement, 1.3 m high. Grey slats on top, 1.8 m in all.</li>
<li><strong>At the corner:</strong> the wall goes round in a curve, inside the boundary. For the last 3 m there are no slats and the stones are 1 m high, so that a driver leaving the lane sees the road.</li>
<li><strong>Up the lane:</strong> stones only, 1.3 m high. The top follows the slope.</li>
<li><strong>At the gate:</strong> 8 m of the same stone wall, then the sliding gate. The gate opens behind the wall.</li>
<li><strong>The other two sides:</strong> the old stone walls stay as they are.</li>
</ul>
</div><div>
<h3>Posts and slats</h3>
<ul class="tight">
<li><strong>28 galvanised steel posts, one every 2 m,</strong> hidden between the stones. The wall has to be about 60 cm thick.</li>
<li><strong>Foot:</strong> concrete, 65 × 100 cm and 35 cm deep, under the wall. The stones on it help to hold the post. No concrete pillar is needed above the ground.</li>
<li><strong>Slats:</strong> four rows of 100 mm aluminium, about 2 cm thick, with gaps of 2.5 cm.</li>
<li><strong>Wind:</strong> sized for gusts of 155 km/h in a first calculation. The engineer has to confirm it.</li>
<li><strong>To save more:</strong> pour the feet on the same day as the driveway, so that one concrete truck serves both.</li>
</ul>
</div></div>
<p class="meta" style="max-width:none">The pictures are computer renders, not photos. The walls need about 32 m³ of loose stones, and the photos suggest about 35 m³ on the plot. If they run short, the wall stays lower and gets one more row of slats.</p>
<p class="meta" style="max-width:none">The prices were compared with official Greek price lists: ${link('https://www.crete.gov.gr/wp-content/uploads/2025/06/%CE%A4%CE%99%CE%9C%CE%9F%CE%9B%CE%8C%CE%93%CE%99%CE%9F-%CE%9C%CE%95%CE%9B%CE%95%CE%A4%CE%97%CE%A3-1.pdf', 'concrete, Region of Crete, 2025')}, ${link('https://softwaypro.gr/%CF%84%CE%B9%CE%BC%CE%AD%CF%82-%CE%B1%CE%BD%CE%B1%CE%B8%CE%B5%CF%89%CF%81%CE%AE%CF%83%CE%B5%CE%B9%CF%82/%CF%84%CE%B9%CE%BC%CE%AD%CF%82-%CE%AC%CF%81%CE%B8%CF%81%CF%89%CE%BD-%CE%BD%CE%B5%CF%84/', 'steel and digging, national list')} and ${link('https://egnatia.eu/wp-content/uploads/2023/08/05_6060_promel.pdf', 'stones without cement, road works, 2023')}. 18% for the contractor and VAT were added.</p>

<h2 class="page">Not counted</h2>
<div class="cols"><div>
<h3>Later, with the furniture</h3>
<ul class="tight">
<li>Furniture, wardrobes and kitchen</li>
<li>Baths, basins, toilets, showers, mirrors and bathroom furniture</li>
<li>Inside doors</li>
<li>Pergolas</li>
</ul>
<h3>Not wanted</h3>
<ul class="tight">
<li>Outside sun screens</li>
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
<h3>Taken as done</h3>
<ul class="tight">
<li>Concrete, stairs, plaster, insulated outside walls, windows and front door</li>
<li>Waterproofing of the roof, the pool, the bathrooms and showers</li>
<li>The cement layer under the tiles, in the whole house and outside</li>
<li>The air conditioning units, without the work listed above</li>
<li>The line from the pole to the meter, with a connection fee</li>
</ul>
</div></div>

<h2>To confirm</h2>
<ol class="tight" style="max-width:none">
<li><strong>Cables:</strong> that every outdoor cable, the supply of the air conditioning on the roof and the cables of its wall controllers are really in place.</li>
<li><strong>House water:</strong> how the tank is filled until there is town water, by truck or from a well. 10,000 litres last a family of four about two weeks, at 150 litres a person a day.</li>
<li><strong>Final meter:</strong> whether it stays in the pillar that is there. The engineer applies for it, with a new certificate from the electrician. The paid connection needs enough power (kVA) for the car charger and the heat pumps.</li>
<li><strong>Floor height:</strong> about 2 cm from the cement layer to the door frames, for tile and glue. If more, another layer is needed.</li>
<li><strong>Car gate:</strong> its place and width against the approved plan, with the engineer, before it is ordered. Ask the shop about the wind it can take, delivery to Crete, and whether the price has the full Greek VAT.</li>
<li><strong>Fence:</strong> its height, approval, posts and feet, with the engineer. Measure how thick the old wall is, and ask a mason how far the stones go and for a price. ${link('https://landcheck.gr/el/odigos/perifraxi-oikopedou', 'A guide to the rules')} gives 3 m in total, of which at most 1.5 m may be solid. This fence has 1.8 m, with 1.3 m of stone.</li>
<li><strong>Glass railings:</strong> the length on site, and the height that the engineer asks for.</li>
<li><strong>Roof insulation:</strong> proof that the 10 cm boards lie under the waterproof coat. The height of the low walls fits, but no photo shows them. If they are missing, add about €5,000.</li>
<li><strong>A fixed price for each line</strong> from the electrician, the plumber, the painter and the ceiling builder.</li>
</ol>
</body></html>`);
