// Builds docs/solar-extension.html and .pdf from config/solar.json. An optional extension of the lighting specification.
import fs from 'node:fs';
import path from 'node:path';
import { planSvg } from '../public/plan.js';
import { STYLE, euro, link, publish, table } from './page.js';
import { monthlyYield, simulateYear, yearlySaving } from './solar.js';

const read = (name) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', name), 'utf8'));
const house = read('house.json');
const solar = read('solar.json');
const { system, layout, costs, tariff, use } = solar;
const sum = (list) => list.reduce((a, b) => a + b, 0);
const kwh = (v, to = 10) => (Math.round(v / to) * to).toLocaleString('en-GB');
const hundred = (v) => euro(Math.round(v / 100) * 100);
const kwp = (system.panels * system.panelWatts) / 1000;

// Money.
const lines = (list, panels) => list.map(([item, quantity, price, basis, note]) => {
  const count = quantity === 'panels' ? panels : quantity;
  return { item, count, price, basis, note, total: count * price };
});
const priceOf = ({ panels = system.panels, battery = true } = {}) => {
  const net = sum([...costs.materials, ...costs.work, ...costs.fees].map((x) => lines([x], panels)[0].total)) - (battery ? 0 : costs.batteryPart);
  return net * (1 + costs.contingency);
};
const total = priceOf();
const base = simulateYear(solar);
const saving = yearlySaving(base, tariff);
const noBattery = simulateYear(solar, { batteryKwh: 0 });
const years = (cost, gain) => Math.round(cost / gain);
const perKwp = sum(monthlyYield(solar.climate, system));

// Roof drawing.
const m = 1 / house.plan.metresPerUnit;
const [long, short] = system.panelSize;
const deep = short * Math.cos((system.tilt * Math.PI) / 180);
const perRow = system.panels / layout.rows;
const step = (long + 0.02) * m;
const [x0, y0] = layout.corner;
const panels = Array.from({ length: system.panels }, (_, i) => {
  const row = Math.floor(i / perRow);
  return `<rect x="${(x0 + (i % perRow) * step).toFixed(1)}" y="${(y0 + row * (deep + layout.gap) * m).toFixed(1)}" width="${(long * m).toFixed(1)}" height="${(deep * m).toFixed(1)}"/>`;
}).join('');
const width = perRow * step;
const depth = (layout.rows * deep + (layout.rows - 1) * layout.gap) * m;
const compass = `<g class="compass" transform="translate(1610,520)"><circle r="30"/><path d="M0,0 L-20,21"/><path class="thin" d="M0,0 L20,-21"/><text x="-32" y="42">N</text><text x="32" y="-28">S</text></g>`;
const rooms = house.rooms.filter((r) => !r.outdoor || r.id === 'veranda');
const roof = planSvg({ ...house, rooms, circuits: [], plan: { ...house.plan, steps: [], water: [], planters: [] } }, {
  view: [85, 270, 1610, 580],
  extra: `<g class="panels">${panels}</g><g class="dim"><path d="M${x0},${y0 + depth + 16} h${width.toFixed(1)} M${x0},${y0 + depth + 10} v12 M${(x0 + width).toFixed(1)},${y0 + depth + 10} v12"/><text x="${x0 + width / 2}" y="${y0 + depth + 34}">${(perRow * (long + 0.02)).toFixed(1)} m</text><path d="M${x0 - 14},${y0} v${depth.toFixed(1)} M${x0 - 20},${y0} h12 M${x0 - 20},${(y0 + depth).toFixed(1)} h12"/><text x="${x0 - 46}" y="${y0 + depth / 2 + 5}">${(depth / m).toFixed(1)} m</text></g>${compass}`,
});

// Chart: where each month's electricity goes.
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (x) => [x.bought, x.use - x.bought, x.sold];
const SERIES = [['Bought from the grid', '#257de0'], ['Solar used in the house', '#f47230'], ['Solar sold to the grid', '#00b894']];
function chart() {
  const top = 1500;
  const scale = 190 / top;
  const y = (v) => 205 - v * scale;
  const grid = [0, 500, 1000, 1500].map((v) => `<path class="grid" d="M48,${y(v)} H740"/><text x="42" y="${y(v) + 3.5}" text-anchor="end">${v.toLocaleString('en-GB')}</text>`).join('');
  const bars = base.months.map((month, i) => {
    let from = 0;
    const x = 62 + i * 57;
    const blocks = parts(month).map((v, k) => {
      const block = v * scale > 1 ? `<rect x="${x}" y="${(y(from + v) + (k < 2 ? 1 : 0)).toFixed(1)}" width="30" height="${(v * scale - (k < 2 ? 1 : 0)).toFixed(1)}" fill="${SERIES[k][1]}"/>` : '';
      from += v;
      return block;
    }).join('');
    return `${blocks}<text x="${x + 15}" y="220" text-anchor="middle">${NAMES[i]}</text>`;
  }).join('');
  if (Math.max(...base.months.map((x) => sum(parts(x)))) > top) throw new Error('The chart scale is too small');
  return `<svg class="chart" viewBox="0 0 750 226" role="img" aria-label="Electricity bought, solar used and solar sold in each month">${grid}${bars}</svg>`;
}

// Wiring diagram.
const box = (x, y, w, title, lines2, cls = '') => `<g class="${cls}"><rect x="${x}" y="${y}" width="${w}" height="${24 + lines2.length * 13}" rx="3"/><text class="t" x="${x + 9}" y="${y + 16}">${title}</text>${lines2.map((l, i) => `<text x="${x + 9}" y="${y + 31 + i * 13}">${l}</text>`).join('')}</g>`;
const diagram = `<svg class="wiring" viewBox="0 0 800 262" role="img" aria-label="How the panels, inverter, battery, meters and app are connected">
<path class="dc" d="M150,46 H190 M330,46 H370 M445,64 V128"/><path class="ac" d="M530,46 H580 M655,64 V128 M655,178 V214"/>
<path class="data" d="M370,60 H352 V237 H300 M580,166 H545 V237 H300"/>
${box(10, 14, 140, `${system.panels} panels`, [`${kwp.toFixed(1)} kWp, one string`, 'on the rear roof'])}
${box(190, 14, 140, 'DC protection', ['Isolator and surge', 'protection'])}
${box(370, 14, 160, 'Hybrid inverter (INV1)', ['Fronius GEN24 Plus,', `${system.inverterKw} kW, three-phase`], 'strong')}
${box(370, 128, 150, 'Battery', [`${system.batteryKwh} kWh, high voltage`])}
${box(580, 14, 210, 'Main switch panel', ['Breaker, RCD, surge protection.', 'Feeds the house and the lighting'], 'strong')}
${box(580, 128, 210, 'Meters on the supply', ['Shelly Pro 3EM (SM1), for the app', 'Fronius Smart Meter, for the inverter'])}
${box(580, 214, 210, 'Grid', ['HEDNO meter and supply'])}
${box(130, 214, 170, 'Domus app', ['Over the home network'], 'app')}
</svg>`;

// Size options.
const option = (count, battery) => {
  const run = simulateYear(solar, { panels: count, batteryKwh: battery ? system.batteryKwh : 0 });
  const cost = priceOf({ panels: count, battery });
  const gain = yearlySaving(run, tariff);
  return [`${count} panels, ${run.kwp.toFixed(1)} kWp`, battery ? `${system.batteryKwh} kWh` : 'None', `${kwh(run.year.solar)} kWh`, `${Math.round(run.covered * 100)}%`, `${kwh(run.year.sold)} kWh`, hundred(cost), `${euro(Math.round(gain / 10) * 10)}`, `${years(cost, gain)} years`];
};
const bold = (row) => row.map((c) => `<strong>${c}</strong>`);
const cases = [
  ['Expected: 10,500 kWh a year, buying at €0.24 and selling at €0.04', {}, tariff],
  ['Lower use: 7,200 kWh a year, selling at €0.025', { houseKwh: 6000, poolKwh: 1200 }, { buy: 0.24, sell: 0.025 }],
  ['Buying price rises to €0.30', {}, { buy: 0.3, sell: 0.04 }],
].map(([name, changes, prices]) => {
  const gain = yearlySaving(simulateYear(solar, changes), prices);
  return [name, euro(Math.round(gain / 10) * 10), `${years(total, gain)} years`];
});
const priced = (list) => lines(list, system.panels).map((x) => [x.item, x.count, `€${x.price.toFixed(2)}`, euro(x.total), x.basis, x.note]);
const subtotal = (list) => sum(lines(list, system.panels).map((x) => x.total));
const net = subtotal(costs.materials) + subtotal(costs.work) + subtotal(costs.fees);
const cable = (count) => count * 52.9;

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Solar extension</title><style>${STYLE}
.panels rect { fill: #1f3f66; stroke: #fff; stroke-width: 1; } .dim path { fill: none; stroke: #1d2630; stroke-width: 1.3; } .dim text { font-size: 15px; text-anchor: middle; }
.compass circle { fill: #fff; stroke: #1d2630; stroke-width: 2; } .compass path { stroke: #c92a2a; stroke-width: 6; } .compass .thin { stroke: #8a97a5; stroke-width: 1.5; } .compass text { font-size: 16px; text-anchor: middle; }
.chart { width: 100%; display: block; } .chart text { font-size: 10px; fill: #566372; } .chart .grid { stroke: #d5dade; stroke-width: .6; }
.wiring { width: 100%; display: block; } .wiring rect { fill: #f7f8f9; stroke: #8a97a5; } .wiring .strong rect { stroke: #1d2630; stroke-width: 1.6; } .wiring .app rect { fill: #fff3dc; stroke: #d9a441; } .wiring text { font-size: 10.5px; fill: #1d2630; } .wiring .t { font-weight: 600; font-size: 11.5px; }
.wiring path { fill: none; stroke-width: 2; } .wiring .dc { stroke: #d9480f; } .wiring .ac { stroke: #1d2630; } .wiring .data { stroke: #257de0; stroke-width: 1.4; stroke-dasharray: 4 3; }
</style></head><body>
<h1>Solar extension: panels, battery and app</h1>
<p class="meta">Optional. An addition to the lighting specification, which does not depend on it. For pricing, and for review by the electrical and structural engineers before anything is ordered.</p>

<h2>What it adds</h2>
<ul>
<li><strong>${system.panels} panels on the rear roof, ${kwp.toFixed(1)} kWp.</strong> They lie almost flat, set back from the edges and away from the pool side.</li>
<li><strong>A ${system.batteryKwh} kWh battery.</strong> It stores the afternoon sun for the evening, when the lights are on.</li>
<li><strong>About ${Math.round(base.covered * 100)}% of the house’s electricity comes from the roof</strong> over a year, if the house and pool use about ${kwh(use.house + use.pool)} kWh. That figure is an assumption, so check it against a year of bills.</li>
<li><strong>The Domus app gets an Energy page.</strong> It shows what the panels, battery, grid and house are doing, with no cloud account.</li>
</ul>
${table(['Part', 'Proposal', 'Quantity'], [
  ['Panels', `${system.panelWatts} W class, ${system.panelSize.map((v) => v.toFixed(2)).join(' × ')} m, glass on both sides`, system.panels],
  ['Inverter', `Fronius Symo GEN24 6.0 Plus: three-phase, ${system.inverterKw} kW, runs the panels and the battery`, 1],
  ['Battery', `Fronius Reserva, ${system.batteryKwh} kWh`, 1],
  ['Meters', 'Shelly Pro 3EM for the app, Fronius Smart Meter for the inverter', '1 + 1'],
  ['Frames', `Flat-roof system with ballast, ${system.tilt}° tilt`, `${layout.rows} rows of ${perRow}`],
])}
<div class="note"><strong>Budget: about ${hundred(total)} including VAT, installation and fees.</strong> Likely range ${hundred(total * 0.8)} to ${hundred(total * 1.25)}. It saves about ${hundred(saving)} a year at today’s prices, so it pays for itself in about ${years(total, saving)} years. No subsidy is assumed.</div>

<h2 class="page">Roof layout</h2>
${roof}
<p class="key"><b style="background:#1f3f66"></b>Solar panel</p>
<ul class="tight">
<li><strong>There is no roof plan.</strong> The layout is drawn over the ground floor. It assumes a flat, clear roof over the rear rooms. The kitchen extractor, pipes, skylights and parapets may move it.</li>
<li><strong>Direction.</strong> The panels follow the building and tilt towards the pool side. From the compass on plan A2.1, that is taken as south-east. The compass symbol has no letters, so check it on site. Facing the opposite way would cost about 8% of the output.</li>
<li><strong>Tilt.</strong> At ${system.tilt}° the panels stand about 20 cm above their frames’ base, catch less wind and are hard to see from the deck. A steeper tilt facing due south would give only about 3% more over the year.</li>
<li><strong>Row gap ${Math.round(layout.gap * 100)} cm.</strong> The front row does not shade the one behind after 10:00, even in December. Keep at least ${layout.edge} m to every roof edge.</li>
<li><strong>Room to grow.</strong> The panels take about ${Math.round((width / m) * (depth / m))} m². The simplified home procedure allows up to 10.8 kWp, or ${Math.floor(10800 / system.panelWatts)} panels, with a larger inverter.</li>
</ul>

<h2 class="page">Choosing the size</h2>
${table(['Size', 'Battery', 'Solar a year', 'House covered', 'Sold a year', 'Budget', 'Saved a year', 'Pays back in'], [
  option(10, false), option(system.panels, false), bold(option(system.panels, true)), option(18, true), option(23, true),
])}
<ul>
<li><strong>The recommended size uses most of its own electricity.</strong> Crete pays little for what you sell, so extra panels earn slowly.</li>
<li><strong>The battery adds independence more than profit.</strong> Without it, the system covers ${Math.round(noBattery.covered * 100)}% of the house instead of ${Math.round(base.covered * 100)}%. It adds about ${hundred(total - priceOf({ battery: false }))} and saves about ${hundred(saving - yearlySaving(noBattery, tariff))} a year more.</li>
<li><strong>Go larger if you plan an electric car, or pool heating.</strong> Neither is counted here.</li>
<li><strong>Run the pool pump from ${use.poolHours[0]}:00 to ${use.poolHours[1]}:00.</strong> It costs nothing to change the timer, and the pump then runs mostly on sun. The figures assume this.</li>
</ul>
<h3>If the assumptions change, for the recommended size</h3>
${table(['Case', 'Saved a year', 'Pays back in'], cases)}
<p class="meta">The 18 and 23 panel rows use the 6 kW inverter’s output and price. A larger inverter would add to both. Payback ignores repairs, ageing and interest.</p>

<h2 class="page">Electricity through the year</h2>
<p class="key">${SERIES.map(([name, colour]) => `<b style="background:${colour}"></b>${name}`).join('')}<span class="meta" style="margin-left:14pt">kWh in each month</span></p>
${chart()}
${table(['kWh', ...NAMES, 'Year'], [
  ['Solar produced', ...base.months.map((x) => kwh(x.solar)), kwh(base.year.solar)],
  ['House and pool use', ...base.months.map((x) => kwh(x.use)), kwh(base.year.use)],
  ['Bought', ...base.months.map((x) => kwh(x.bought)), kwh(base.year.bought)],
  ['Sold', ...base.months.map((x) => kwh(x.sold)), kwh(base.year.sold)],
], 'tight')}
<ul class="tight">
<li>Each kWp gives about ${kwh(perKwp)} kWh a year. This comes from 25 years of NASA sunshine data for Heraklion, with ${Math.round(system.losses * 100)}% losses. For comparison, the Global Solar Atlas gives 1,615 kWh for panels at their best angle, where this method gives about 5% less.</li>
<li>The EU’s own calculator, PVGIS, is offline until 4 January 2027. The installer should repeat the figure there for the exact site, with any shade from trees or hills.</li>
<li>House use is taken as ${kwh(use.house)} kWh, from a Greek industry example of a home heated and cooled by heat pump or air conditioning. The pool pump adds an assumed ${kwh(use.pool)} kWh.</li>
</ul>

<h2 class="page">How it connects</h2>
${diagram}
<p class="key"><b style="background:#d9480f"></b>DC from panels and battery<b style="background:#1d2630"></b>230/400 V AC<b style="background:#257de0"></b>Data</p>
<h3>Equipment requirements</h3>
${table(['Part', 'Requirement'], [
  ['Panels', `At least ${system.panelWatts} W each with a power loss of 0.30% per °C or less, and a salt-mist certificate, because of the sea. Example: Trina Vertex S+ 450 W. One string of ${system.panels}: about ${Math.round(cable(system.panels) / 10) * 10} V open-circuit, or ${Math.round((cable(system.panels) * 1.06) / 10) * 10} V at 0 °C, against the inverter’s limit of 1,000 V. Check with the data sheet of the panel bought`],
  ['Inverter', 'Three-phase hybrid that HEDNO accepts, with a documented way to read it on the home network. The Fronius Solar API does this. Other makes are possible, but the app’s Energy page is written for this one'],
  ['Battery', 'On the inverter maker’s compatibility list. The Reserva and the BYD Battery-Box HVS and HVM are listed for this inverter'],
  ['Fronius Smart Meter', 'On the supply, so that the inverter can fill the battery with spare power only'],
  ['Shelly Pro 3EM (SM1)', 'Clamps for 120 A, one per phase around the supply cables, set to the three-phase profile. Fit them the right way round: selling must show as a negative number'],
], 'tight')}

<h2 class="page">Installation requirements</h2>
<ul class="tight">
<li><strong>Roof load.</strong> The panels weigh about ${system.panels * system.panelKg} kg in total, before frames and ballast. Published ballast figures range from 10 to 100 kg/m², so the frame supplier must calculate it for this roof. A structural engineer must approve the load and the wind force.</li>
<li><strong>Waterproofing.</strong> Use protective mats under every frame and drill no holes. Do not block the roof drains. Repair the roof membrane first if it is near the end of its life.</li>
<li><strong>Standard.</strong> A licensed electrician must install and certify the work to ELOT HD 60364, including part 7-712 for solar systems. The engineer must confirm which edition applies.</li>
<li><strong>DC side.</strong> Fit an isolator near the inverter, and surge protection as the engineer’s calculation requires. Run the cables in UV-resistant conduit, both poles side by side, and label them “live in daylight”. Use plugs of one make only.</li>
<li><strong>AC side.</strong> Use a separate breaker and RCD in the main switch panel, of the type given in the inverter manual, with surge protection. Connect the frames to the building’s earth. The engineer decides about lightning protection.</li>
<li><strong>Inverter and battery place.</strong> Proposed: on a shaded outside wall by the laundry door, close to the main switch panel. Keep them out of the sun, off escape routes and away from bedrooms. The utility room is the second choice. No Greek rule for home batteries was found. The British guide PAS 63100 prefers outdoors, and asks for 30-minute fire separation indoors.</li>
<li><strong>Cable route.</strong> The route from the roof to the inverter is not on any drawing. Agree on it before work starts, and use an existing shaft if there is one.</li>
</ul>
<h3>Power cuts</h3>
<p>A normal solar system switches off in a power cut, even in full sun. As an extra, a switchover unit lets the battery and panels run the house, at about ${hundred(costs.backupOption)} (estimate, not in the budget). Fronius gives a switchover time of about 10 seconds. The battery then holds one evening of lights, Wi-Fi and fridge, but not air conditioning all night. Decide before installation, because it changes the switch panel.</p>

<h2 class="page">Rules and application in Greece</h2>
<p>The current rules are in a ministerial decision of 14 September 2026 (ΦΕΚ Β’ 5573/2026). Many websites still describe the 2024 rules.</p>
${table(['Topic', 'Rule', 'This proposal'], [
  ['Size', 'Simplified home procedure: up to 10.8 kWp and 10 kW output on a three-phase supply, or 5 kWp on a single-phase one', `${kwp.toFixed(1)} kWp. It needs a <strong>three-phase supply</strong>, to be confirmed. The drawing’s key includes one`],
  ['Supply', 'Panel power may not exceed the agreed supply power', 'Agreed power of 8 kVA or more'],
  ['Payment', 'Net billing: power you use at the same moment is free, and the rest is sold at a market price. The bill is settled monthly', 'Sale price taken as €0.04 per kWh. The evidence for Crete runs from €0.025 to €0.065'],
  ['Battery', 'Allowed. If the system sells to the grid, a battery on the same inverter <strong>may not charge from the grid</strong>', 'The battery charges from the panels only. Set this in the inverter'],
  ['Building permit', 'Law 4495/2017, article 30: none for roof systems up to 100 kW, but an engineer files a certificate first', 'Check local rules on height and appearance, and any change in 2026'],
  ['Subsidy', 'No open scheme for Crete was found', 'None counted'],
], 'tight')}
<h3>Steps</h3>
<ol class="tight">
<li>Ask HEDNO (the grid operator) or the engineer whether the local network has room for this address. Do this before paying for anything.</li>
<li>The engineer checks the roof and supply and files the building certificate.</li>
<li>Apply to HEDNO online and pay the €370 connection fee. HEDNO has 5 working days to reply.</li>
<li>Accept the connection contract within 15 days, and sign the net billing contract with your electricity supplier. It runs for 20 years.</li>
<li>Install, certify and connect. HEDNO sets up its meter.</li>
</ol>

<h2 class="page">In the app</h2>
<div class="boxed"><figure class="plain"><img src="images/app-energy.png" alt="The Energy page of the Domus app"><figcaption class="meta">The Energy page with simulated readings.</figcaption></figure><div>
<ul>
<li>The Energy page shows live power for the panels, house, battery and grid. It also shows the energy bought and sold since the meter was installed.</li>
<li>The app reads the Shelly meter and the inverter directly on the home network, every few seconds. It only reads them. It does not change any setting of the inverter or battery.</li>
<li>The page stays hidden until the extension is switched on, so nothing changes for the lighting-only version.</li>
</ul>
<h3>To switch it on</h3>
<ol>
<li>In the inverter’s web page, turn on the Solar API.</li>
<li>Reserve a fixed address for the inverter and the meter in the router. Use a network cable for both if possible.</li>
<li>In <code>config/solar.json</code>, set <code>enabled</code> to <code>true</code> and restart the app.</li>
<li>Enter the addresses of SM1 and INV1 on the Devices page.</li>
</ol></div></div>
<h3>Acceptance checks</h3>
<ol class="tight">
<li>On a sunny day the app shows the grid as “being sold”, and the figure matches the inverter’s own page within about 5%.</li>
<li>The battery fills from spare solar only. It does not charge at night.</li>
<li>With the main switch off, the panels stop feeding the house, or the switchover works if it was ordered.</li>
<li>The lights, wall buttons and scenes work as before, with the inverter off and with the internet disconnected.</li>
<li>The installer hands over the string test results, the electrical certificate, the ballast calculation, warranties and the inverter passwords.</li>
</ol>

<h2 class="page">Cost</h2>
${table(['Item', 'Quantity', 'Each', 'Cost', 'Basis', 'Note'], [
  ...priced(costs.materials), ...priced(costs.work), ...priced(costs.fees),
  [`Contingency, ${costs.contingency * 100}%`, '', '', euro(net * costs.contingency), '', ''],
  { total: ['Total, VAT included', '', '', euro(total), '', ''] },
], 'tight')}
<ul class="tight">
<li>This is a budget, not a quote. “Shop price” was seen online in ${costs.checked.replace('26 ', '')} at a shop in another EU country, or for the Shelly meter in Shelly’s own shop. Greek prices, delivery to Crete and the shop’s VAT rate will differ.</li>
<li>As a check, Greek price guides for 2026 give about €1,100 to €1,800 per kWp installed, and €450 to €900 per kWh of battery. For this size that is ${hundred(kwp * 1100 + system.batteryKwh * 450)} to ${hundred(kwp * 1800 + system.batteryKwh * 900)}.</li>
<li>Not included: roof repairs, a stronger grid supply, a new switch panel, the power-cut option and insurance. An inverter often needs replacing once in the life of the panels.</li>
<li>These costs are separate from the lighting budget. The work can be done later, but if the ceilings or walls are open for the lighting, put in an empty conduit from the roof to the main switch panel at the same time.</li>
</ul>

<h2 class="page">Confirm before ordering</h2>
<ol>
<li><strong>A year of electricity bills.</strong> The size and savings depend on the real use, by month.</li>
<li><strong>Supply.</strong> Whether it is three-phase, and the agreed power in kVA. A single-phase supply is limited to 5 kWp and needs a different inverter.</li>
<li><strong>Grid.</strong> Whether HEDNO accepts a new system at this address, and which sale price applies in Crete now.</li>
<li><strong>Roof.</strong> Size, height, slope, waterproofing, parapets, skylights and what it can carry.</li>
<li><strong>Direction and shade.</strong> A compass reading, and shade from trees, hills and the higher parts of the roof.</li>
<li><strong>Battery place.</strong> Agreed with the engineer and the insurer.</li>
<li><strong>Power cuts.</strong> Whether you want the switchover.</li>
<li><strong>Three quotes</strong> from installers who work in Crete, with the same panel count and battery size.</li>
</ol>

<h2>Sources</h2>
<p>Checked on ${costs.checked}. Items marked * were read only as a search summary, so check them before relying on them.</p>
<ul class="tight">
<li>Rules: ${link('https://www.forin.gr/downloads/download/120682/fek-b-5573-14092026?get=1', 'ΦΕΚ Β’ 5573/14.09.2026')}, ${link('https://anoixtodikaio.gr/domp/arthro-30/', 'Law 4495/2017, article 30')}, ${link('https://www.energymag.gr/energeia/ape/126889_o-neos-odigos-toy-sef-gia-aytokatanalosi-ti-allazei-sto-net-billing-pos', 'industry guide to net billing, with the house example')}</li>
<li>Sunshine: ${link('https://power.larc.nasa.gov/', 'NASA POWER')}, ${link('https://open-meteo.com/', 'Open-Meteo')}, ${link('https://api.globalsolaratlas.info/data/lta?loc=35.34,25.13', 'Global Solar Atlas')}</li>
<li>Prices of electricity: ${link('https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nrg_pc_204?geo=EL', 'Eurostat, first half of 2026')}, ${link('https://news.b2green.gr/75728/', 'special market price for solar*')}. Installed prices: ${link('https://www.dropfix.gr/net-metering-2026-ellada-fotovoltaika-kostos-el/', 'Dropfix')}, ${link('https://selectra.gr/energeia/timologia-reymatos/programmata-paroxon-fotovoltaikon-gia-to-2026', 'Selectra')}</li>
<li>Inverter: ${link('https://www.fronius.com/~/downloads/Solar%20Energy/Operating%20Instructions/42%2C0410%2C2012.pdf', 'Fronius Solar API')}, ${link('https://www.fronius.com/en/help-center/solar-energy/products/solar-inverters/gen24/symo-gen24-plus/fronius-symo-gen24-6-0-plus', 'Symo GEN24 6.0 Plus*')}, prices ${link('https://www.galaxus.be/en/s4/product/fronius-symo-gen24-60-plus-power-inverters-34937393', 'Galaxus*')} and ${link('https://www.hornbach.at/p/solar-wechselrichter-fronius-symo-gen24-6-0-plus-6-kw-w-lan/12710510/', 'Hornbach*')}. Battery price: ${link('https://geizhals.at/fronius-reserva-9-5-a3455008.html', 'Geizhals*')}</li>
<li>Panels: ${link('https://www.trinasolar.com/eu/NEG9R.28/', 'Trina Vertex S+*')}, ${link('https://www.wattuneed.com/en/traditional-solar-panels/27881-ht-saae-jupiter-455w-bifacial-n-type-topcon-full-black-premium-high-performance-solar-panel.html', '460 W panel price')}. Ballast: ${link('https://solarsurveys.co.uk/solar-panel-roof-load', 'Solar Surveys*')}, ${link('https://www.solaracks.com/ballasted-pv-mounting-system/', 'Solaracks*')}</li>
<li>Meter: ${link('https://www.shelly.com/products/shelly-pro-3em-1', 'Shelly Pro 3EM')}, ${link('https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/EM', 'its local interface')}. Battery safety: ${link('https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/General/Compliance/PAS63100-2024andTeslaPowerwallSafety/en/GUID-1EEEC905-EB2C-4EB6-B1DC-B2F16C2D4D74.html', 'summary of PAS 63100')}</li>
</ul>
</body></html>`;

await publish('solar-extension', html);
