// Builds docs/solar-extension.html and .pdf from config/solar.json. An optional extension of the lighting specification.
import fs from 'node:fs';
import path from 'node:path';
import { planSvg } from '../public/plan.js';
import { priceFrom } from './costs.js';
import { STYLE, WIRING, euro, link, publish, table } from './page.js';
import { airconUse, poolHeat } from './heat.js';
import { DAYS, monthlyYield, simulateYear, yearlySaving } from './solar.js';

const read = (name) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', name), 'utf8'));
const house = read('house.json');
const solar = read('solar.json');
const hvac = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', 'hvac.json'), 'utf8'));
const { system, layout, costs, tariff, use } = solar;
const sum = (list) => list.reduce((a, b) => a + b, 0);
const kwh = (v, to = 10) => (Math.round(v / to) * to).toLocaleString('en-GB');
const hundred = (v) => euro(Math.round(v / 100) * 100);
const kwp = (system.panels * system.panelWatts) / 1000;

// Money.
const lines = (list, panels) => list.map(([item, quantity, price, basis, note, shop]) => {
  const count = quantity === 'panels' ? panels : quantity;
  return { item, count, price, basis, note, shop, total: count * price };
});
const totalOf = (list, panels = system.panels) => sum(lines(list, panels).map((x) => x.total));
const priceOf = ({ panels = system.panels, battery = system.batterySize } = {}) => {
  const [other, extra] = costs.otherBattery;
  if (![0, other, system.batterySize].includes(battery)) throw new Error(`No price for a ${battery} kWh battery`);
  const change = battery === 0 ? -costs.batteryPart : battery === other ? extra : 0;
  return totalOf(costs.solar, panels) + change;
};
const total = priceOf();
const airconCost = totalOf(costs.aircon);
const poolCost = totalOf(costs.pool);
const carCost = totalOf(costs.car);
const all = total + airconCost + poolCost + carCost;
const base = simulateYear(solar);
const saving = yearlySaving(base, tariff);
const noBattery = simulateYear(solar, { batterySize: 0 });
const years = (cost, gain) => Math.round(cost / gain);
const plainTimer = simulateYear(solar, { followSun: false });
const [smaller] = costs.otherBattery;
const smallBattery = simulateYear(solar, { batterySize: smaller });
const noCar = simulateYear(solar, { car: false });
const tens = (v) => euro(Math.round(v / 10) * 10);
const followGain = saving - yearlySaving(plainTimer, tariff);
const followGainNoCar = yearlySaving(noCar, tariff) - yearlySaving(simulateYear(solar, { car: false, followSun: false }), tariff);
const carYear = use.car.km * use.car.kwhPerKm;
const air = airconUse(use.aircon);
const heated = poolHeat(use.poolHeat, solar.climate);
const open = poolHeat(use.poolHeat, solar.climate, { covered: false });
const electricity = (list) => sum(list.map((x) => x.electricity));
const skip = 18;
const noPool = simulateYear(solar, { panels: skip, poolHeating: false });
const perKwp = sum(monthlyYield(solar.climate, system));

// Roof drawing.
const m = 1 / house.plan.metresPerUnit;
const [long, short] = system.panelSize;
const deep = short * Math.cos((system.tilt * Math.PI) / 180);
const step = long + 0.02;
const pitch = deep + layout.gap;
const placed = layout.groups.flatMap(({ corner, offset, columns, rows }) => Array.from({ length: columns * rows }, (_, i) =>
  [corner[0] + (offset[0] + (i % columns) * step) * m, corner[1] + (offset[1] + Math.floor(i / columns) * pitch) * m]));
if (placed.length !== system.panels || sum(layout.strings) !== system.panels) throw new Error('The roof layout does not hold the chosen number of panels');
const poly = (list, cls) => list.map((p) => `<polygon class="${cls}" points="${p.join(' ')}"/>`).join('');
const compass = '<g class="compass" transform="translate(48,372)"><circle r="26"/><path d="M0,0 L-18,18"/><path class="thin" d="M0,0 L18,-18"/><text x="-28" y="38">N</text><text x="28" y="-26">S</text></g>';
const label = ([x, y], text) => `<text x="${x}" y="${y}">${text}</text>`;
const [living, learning, corridor] = layout.groups.map(({ corner }) => corner);
const roof = `<svg class="roof" viewBox="10 296 1560 588" role="img" aria-label="Roof plan with the solar panels">
${poly([layout.outline], 'wall')}${poly(layout.areas, 'gravel')}${poly(layout.open, 'void')}
<g class="panels">${placed.map(([x, y]) => `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(long * m).toFixed(1)}" height="${(deep * m).toFixed(1)}"/>`).join('')}</g>
<g class="lab">${label([800, 310], 'Pool side, south-east')}${label([800, 864], 'Entrance side, north-west')}${label([240, 560], 'Bedroom 1')}${label([1405, 560], 'Bedroom 2')}${label([living[0] + 130, living[1] - 40], 'Living space: 15')}${label([learning[0] + 114, learning[1] - 40], 'Learning space: 8')}${label([corridor[0] + 57, corridor[1] + 130], 'Corridor: 1')}</g>${compass}</svg>`;

// Chart: where each month's electricity goes.
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (x) => [x.bought, x.use - x.bought, x.sold];
const SERIES = [['Bought from the grid', '#257de0'], ['Solar used in the house', '#f47230'], ['Solar sold to the grid', '#00b894']];
function chart() {
  const top = 2300;
  const scale = 190 / top;
  const y = (v) => 205 - v * scale;
  const grid = [0, 500, 1000, 1500, 2000].map((v) => `<path class="grid" d="M48,${y(v)} H740"/><text x="42" y="${y(v) + 3.5}" text-anchor="end">${v.toLocaleString('en-GB')}</text>`).join('');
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
const diagram = `<svg class="wiring" viewBox="0 0 800 268" role="img" aria-label="How the panels, inverter, battery, meters, car charger, heat pumps and app are connected">
<path class="dc" d="M130,46 H160 M280,46 H310 M385,64 V100"/><path class="ac" d="M460,46 H490 M590,64 V100 M590,151 V190 M690,46 H720 M706,46 V205 H720 M706,120 H720"/>
<path class="data" d="M310,58 H296 V236 M490,126 H475 V236 H270 M296,236 H270 M608,236 H475 M700,224 H720"/>
${box(10, 14, 120, `${system.panels} panels`, [`${kwp.toFixed(1)} kWp, two`, `strings, ${layout.strings.join(' and ')}`])}
${box(160, 14, 120, 'DC protection', ['Isolator, surge', 'protection'])}
${box(310, 14, 150, 'Hybrid inverter (INV1)', [`Deye SUN-10K, ${system.inverterKw} kW,`, 'three-phase'], 'strong')}
${box(310, 100, 150, 'Battery', [`${system.batterySize} kWh, 48 V`])}
${box(490, 14, 200, 'Main switch panel', ['Breakers, RCDs, surge protection.', 'Feeds house and lighting'], 'strong')}
${box(490, 100, 200, 'Meters on the supply', ['Shelly Pro 3EM (SM1), for the app', 'Current clamps, for the inverter'])}
${box(490, 190, 112, 'Grid', ['HEDNO meter'])}
${box(720, 14, 78, 'Car', ['go-e, CAR1,', 'meter SM2'])}
${box(720, 100, 78, 'Air con', ['4 units'])}
${box(720, 190, 78, 'Pool heat', ['pump, 26T'])}
${box(608, 190, 92, 'Shelly relays', ['AC1 to AC4,', 'PH1 and PH2'], 'app')}
${box(100, 212, 170, 'Domus app', ['Over the home network,', 'also to the car charger'], 'app')}
</svg>`;

// Size options.
const option = (count, battery) => {
  const run = simulateYear(solar, { panels: count, batterySize: battery });
  const cost = priceOf({ panels: count, battery });
  const gain = yearlySaving(run, tariff);
  return [`${count} panels, ${run.kwp.toFixed(1)} kWp`, battery ? `${battery} kWh` : 'None', `${kwh(run.year.solar)} kWh`, `${Math.round(run.covered * 100)}%`, `${kwh(run.year.sold)} kWh`, hundred(cost), `${euro(Math.round(gain / 10) * 10)}`, `${years(cost, gain)} years`];
};
const bold = (row) => row.map((c) => `<strong>${c}</strong>`);
const cases = [
  [`Expected: ${kwh(base.year.use, 100)} kWh a year, buying at €0.24 and selling at €0.04`, {}, tariff],
  ['Lower use: 25% less in the house, selling at €0.025', { houseKwh: use.house * 0.75, pumpKwh: use.pool * 0.75 }, { buy: 0.24, sell: 0.025 }],
  ['No pool heating', { poolHeating: false }, tariff],
  ['No electric car yet', { car: false }, tariff],
  ['Buying price rises to €0.30', {}, { buy: 0.3, sell: 0.04 }],
].map(([name, changes, prices]) => {
  const gain = yearlySaving(simulateYear(solar, changes), prices);
  return [name, euro(Math.round(gain / 10) * 10), `${years(total, gain)} years`];
});
const priced = (list) => lines(list, system.panels).map((x) => [x.item, x.count, `€${x.price.toFixed(2)}`, euro(x.total), priceFrom(x.basis, x.shop), x.note]);
const costTable = (list) => table(['Item', 'Quantity', 'Each', 'Cost', 'Price from', 'Note'], [
  ...priced(list),
  { total: ['Total, VAT included', '', '', euro(totalOf(list)), '', ''] },
], 'tight');
const cable = (count) => count * 52.9;
const DC_LIMIT = 800; // volts, from the inverter's data sheet
const coldest = Math.round((cable(Math.max(...layout.strings)) * 1.06) / 10) * 10;
if (coldest > DC_LIMIT * 0.95) throw new Error('A string of panels is too long for the inverter');

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Solar extension</title><style>${STYLE}
.panels rect { fill: #1f3f66; stroke: #fff; stroke-width: 1; } .dim path { fill: none; stroke: #1d2630; stroke-width: 1.3; } .dim text { font-size: 15px; text-anchor: middle; }
.roof { width: 100%; display: block; } .roof .wall { fill: #d9d6cc; stroke: #1d2630; stroke-width: 2; } .roof .gravel { fill: #f7f6f2; stroke: #8a97a5; } .roof .void { fill: #e2ecdf; stroke: #8a97a5; } .roof .lab text { font-size: 15px; fill: #1d2630; text-anchor: middle; }
.compass circle { fill: #fff; stroke: #1d2630; stroke-width: 2; } .compass path { stroke: #c92a2a; stroke-width: 6; } .compass .thin { stroke: #8a97a5; stroke-width: 1.5; } .compass text { font-size: 16px; text-anchor: middle; }
.chart { width: 100%; display: block; } .chart text { font-size: 10px; fill: #566372; } .chart .grid { stroke: #d5dade; stroke-width: .6; }
${WIRING}
</style></head><body>
<h1>Solar extension: panels, battery, car charging and pool heating</h1>
<p class="meta">Optional. An addition to the lighting specification, which does not depend on it. For pricing, and for review by the electrical and structural engineers before anything is ordered.</p>

<h2>What it adds</h2>
<ul class="tight">
<li><strong>${system.panels} panels on the rear roof, ${kwp.toFixed(1)} kWp, and a ${system.batterySize} kWh battery.</strong> The panels lie almost flat, away from the pool side. This is the largest size the simplified home procedure allows.</li>
<li><strong>A charging point for an electric car, 11 kW.</strong> It charges on spare sun when the car is at home, and from the grid when you need it sooner.</li>
<li><strong>Solar control for the four concealed air conditioners,</strong> which are already hung. The air conditioning specification lists them, and what is left to do.</li>
<li><strong>A heat pump that keeps the pool at ${use.poolHeat.target} °C from April to October.</strong> It needs a cover on the pool when nobody is swimming. The cover is not in the budget for now.</li>
<li><strong>The app runs the heat pumps on spare sun.</strong> Each room and the pool has three settings: Off, Solar and On.</li>
<li><strong>About ${Math.round(base.covered * 100)}% of all this electricity comes from the roof</strong> over a year. That assumes ${kwh(base.year.use, 100)} kWh a year for the house, pool, heat pumps and car.</li>
</ul>
${table(['Part', 'Proposal', 'Quantity'], [
  ['Panels', `${system.panelWatts} W class, ${system.panelSize.map((v) => v.toFixed(2)).join(' × ')} m, on ballasted frames, ${system.tilt}° tilt`, system.panels],
  ['Inverter and battery', `Deye SUN-10K-SG05LP3-EU-SM2, three-phase, and Deye SE-F16 Max, ${system.batterySize} kWh`, '1 + 1'],
  ['Car charging point', 'go-e Charger Gemini 2.0, 11 kW, with a Type 2 cable of 5 to 7 m', 1],
  ['Meters', 'Shelly Pro 3EM for the app, on the supply and on the car charger. The inverter has its own current clamps', 2],
  ['Pool heat pump', 'Norsup ProX 26T, three-phase, up to 18.5 kW of heat at 15 °C outside, with an input for solar control', 1],
  ['Heat pump control', 'Shelly 1 Gen4 relays: one for each concealed air conditioner and two for the pool', 6],
], 'tight')}
${table(['Budget, VAT and installation included', 'Expected', 'Likely range'], [
  ['Solar panels and battery', hundred(total), `${hundred(total * 0.8)} to ${hundred(total * 1.25)}`],
  ['Control of the air conditioning', hundred(airconCost), `${hundred(airconCost * 0.8)} to ${hundred(airconCost * 1.25)}`],
  ['Pool heating, without a cover', hundred(poolCost), `${hundred(poolCost * 0.8)} to ${hundred(poolCost * 1.25)}`],
  ['Car charging point', hundred(carCost), `${hundred(carCost * 0.8)} to ${hundred(carCost * 1.25)}`],
  { total: ['All four', hundred(all), `${hundred(all * 0.8)} to ${hundred(all * 1.25)}`] },
], 'tight')}
<p>You can order each part alone, but charging on spare sun needs the inverter and the app. The panels and battery save about ${hundred(saving)} a year and pay back in about ${years(total, saving)} years. No subsidy is assumed.</p>

<h2 class="page">Roof layout</h2>
${roof}
<p class="key"><b style="background:#1f3f66"></b>Solar panel<b style="background:#d9d6cc"></b>Low roof wall<b style="background:#e2ecdf"></b>Open to below</p>
<ul class="tight">
<li><strong>Drawn on roof plan A2.2.</strong> Low walls divide the roof into separate areas, so the panels sit in three groups: ${layout.groups.map((g) => g.columns * g.rows).join(', ')}. All of them fit without using the bedroom roofs.</li>
<li><strong>The permit drawing shows 10 panels, not ${system.panels}.</strong> They have no label or power on them, and are turned to face due south on the living space roof. The engineer must say whether ${system.panels} panels need a change to the permit.</li>
<li><strong>Direction.</strong> The elevations confirm that the pool side faces south-east. The panels follow the building and tilt that way. Turning them due south, as drawn, would fit fewer panels.</li>
<li><strong>Height.</strong> The walls stand about 30 cm above the gravel. At ${system.tilt}° the panels rise about 20 cm above their frames, so the walls mostly hide them. A frame base about 10 cm high also keeps the panels out of the wall’s shade.</li>
<li><strong>Spacing.</strong> Rows are ${Math.round(layout.gap * 100)} cm apart, and the front row starts 50 cm from the wall. The wall shades it only when the sun is low. A free strip beside the living space group gives access.</li>
<li><strong>Size limit.</strong> The panels take about ${Math.round(system.panels * long * short)} m². This is exactly the 10.8 kWp limit of the simplified home procedure, so do not swap in stronger panels without using fewer.</li>
</ul>

<h2 class="page">Choosing the size</h2>
${table(['Size', 'Battery', 'Solar a year', 'House covered', 'Sold a year', 'Budget', 'Saved a year', 'Pays back in'], [
  option(14, smaller), option(18, smaller), option(24, 0), option(24, smaller), bold(option(24, system.batterySize)),
])}
<ul>
<li><strong>With air conditioning, a heated pool and a car, the largest home size is worth it.</strong> Going from 18 to 24 panels adds about ${hundred(priceOf() - priceOf({ panels: 18 }))} and saves about ${hundred(saving - yearlySaving(simulateYear(solar, { panels: 18 }), tariff))} a year more.</li>
<li><strong>The battery is worth it too.</strong> With it the system covers ${Math.round(base.covered * 100)}% instead of ${Math.round(noBattery.covered * 100)}%. It costs about ${hundred(costs.batteryPart)} and saves about ${hundred(saving - yearlySaving(noBattery, tariff))} a year, so it pays for itself in about ${years(costs.batteryPart, saving - yearlySaving(noBattery, tariff))} years. It has 10 years of warranty.</li>
<li><strong>Why ${system.batterySize} kWh and not ${smaller} kWh.</strong> The larger one costs only about ${hundred(total - priceOf({ battery: smaller }))} more and saves about ${tens(saving - yearlySaving(smallBattery, tariff))} a year more. About ${Math.round(system.batterySize * system.batteryDepth)} kWh of it can be used. It is still much smaller than a car’s battery, so do not use it to fill the car.</li>
<li><strong>If you skip the heated pool,</strong> ${skip} panels are enough. They would cover ${Math.round(noPool.covered * 100)}% of the remaining use.</li>
<li><strong>Run the pool’s circulation pump from ${use.poolHours[0]}:00 to ${use.poolHours[1]}:00.</strong> The heat pump needs the water moving, and the pump then runs mostly on sun.</li>
</ul>
<h3>If the assumptions change, for the recommended size</h3>
${table(['Case', 'Saved a year', 'Pays back in'], cases)}
<p class="meta">Payback is for the solar part only, and ignores repairs, ageing and interest. All rows use the 10 kW inverter’s price, so the smaller sizes could cost a little less.</p>

<h2 class="page">Electricity through the year</h2>
<p class="key">${SERIES.map(([name, colour]) => `<b style="background:${colour}"></b>${name}`).join('')}<span class="meta" style="margin-left:14pt">kWh in each month</span></p>
${chart()}
${table(['kWh', ...NAMES, 'Year'], [
  ['Solar produced', ...base.months.map((x) => kwh(x.solar)), kwh(base.year.solar)],
  ['House and pool pump', ...base.months.map((x) => kwh(x.house)), kwh(base.year.house)],
  ['Air conditioning', ...base.months.map((x) => kwh(x.aircon)), kwh(base.year.aircon)],
  ['Pool heat pump', ...base.months.map((x) => kwh(x.pool)), kwh(base.year.pool)],
  ['Car', ...base.months.map((x) => kwh(x.car)), kwh(base.year.car)],
  ['Bought', ...base.months.map((x) => kwh(x.bought)), kwh(base.year.bought)],
  ['Sold', ...base.months.map((x) => kwh(x.sold)), kwh(base.year.sold)],
], 'tight')}
<ul class="tight">
<li>Each kWp gives about ${kwh(perKwp)} kWh a year. This uses 25 years of NASA data for Heraklion and ${Math.round(system.losses * 100)}% losses. The method gives about 5% less than the Global Solar Atlas.</li>
<li>The EU’s calculator, PVGIS, is offline until 4 January 2027. The installer should repeat the figure there, with any shade.</li>
<li>The house is assumed to take ${kwh(use.house)} kWh, or ${kwh(use.house + base.year.aircon, 100)} kWh with air conditioning, close to a Greek industry example of 8,500 kWh.</li>
<li>The car is assumed to drive ${use.car.km.toLocaleString('en-GB')} km a year and be at home three days a week.</li>
</ul>

<h2 class="page">Air conditioning on spare sun</h2>
<p>The air conditioning specification lists the five Daikin units and the work left to finish them. This extension adds a way for the app to switch the four concealed ones on and off. The laundry unit keeps its own remote control.</p>
${table(['Relay', 'Room', 'Indoor unit', 'Cooling', 'Electricity assumed when running'], solar.loads.filter((l) => l.kind === 'aircon').map((l) => [l.id, l.name, `Daikin ${hvac.units.find((u) => u.id === l.id).indoor}`, `${l.kw.toFixed(1)} kW`, `about ${l.levels[1].watts} W, half of full power`]), 'tight')}
<h3>Connecting a unit</h3>
<ul>
<li><strong>The contact is built in.</strong> A Shelly 1 Gen4 closes terminals T1 and T2 of the indoor unit. No extra interface is needed.</li>
<li><strong>Setting.</strong> On the wall controller, set 12(22)-1 to 02, “ON/OFF operation”. The factory setting 01 would stop the unit when the contact closes.</li>
<li><strong>The relay</strong> sits in a small box beside the unit, reached through the return grille, and needs its own 230 V supply.</li>
<li><strong>Never switch the unit’s power supply with a relay.</strong> Cutting the power while it runs can damage the compressor.</li>
<li><strong>Check</strong> that the wall controller still works while the contact is in use, and that the relay switches this small signal reliably (15 V, 10 mA).</li>
</ul>
<h3>Electricity</h3>
<p>The calculation takes about ${kwh(sum(air.map((x) => x.cooling)), 50)} kWh a year for cooling and ${kwh(sum(air.map((x) => x.heating)), 50)} kWh for heating, from ten years of hourly temperatures and a well-insulated house with shaded glass. Use your electricity bills to check it.</p>

<h2 class="page">Car charging point</h2>
<p>The charger is at the parking beside the house. The car’s use is assumed. In this calculation ${Math.round((base.year.carSun / base.year.car) * 100)}% of the car’s electricity is spare sun. The rest is bought at night, because the car is out on most days.</p>
${table(['Item', 'Requirement'], [
  ['Charger', 'go-e Charger Gemini 2.0 or equal: 11 kW, three-phase, 16 A, with a Type 2 socket. The cable of 5 to 7 m is bought separately, unless the car comes with one. Chosen because the app can tell it over the home network how much sun is spare'],
  ['Charging on sun', 'It starts at about 1.4 kW on one phase and changes to three phases by itself. Most cars cannot charge more slowly than this, so on dull days they wait'],
  ['Position', 'On the front post of the parking, away from the afternoon sun. It is rated IP65, but a charger in direct sun gets hot and slows down. Keep it away from the pool heat pump’s gas distances, and safe from being hit by the car'],
  ['Circuit', 'Its own circuit from the main switch panel, with its own breaker and a 30 mA type A RCD. The charger detects DC faults of 6 mA itself. The engineer sizes the cable. The cable to the parking is taken as in place. If it is too thick for the charger’s terminals, end it in a small box beside the charger'],
  ['Standard', 'ELOT HD 60364, part 7-722 for vehicle charging. The engineer must confirm the edition and the earthing'],
  ['Network', 'Wi-Fi at the parking place, on 2.4 GHz. Put an empty conduit beside the supply cable, in case the signal is too weak there and needs its own access point'],
  ['Meter SM2', 'A second Shelly Pro 3EM on the charger’s circuit. It lets the app show the car, and count its power as spare sun for the heat pumps'],
], 'tight')}
<h3>Settings in the go-e app</h3>
<ul class="tight">
<li><strong>Eco mode for normal days, with solar surplus on.</strong> The car charges on spare sun only, once the house battery is above ${solar.control.batteryFirst}%. The car never empties the house battery in this mode.</li>
<li><strong>Daily Trip or Basic mode when you need the car.</strong> It then takes power from the grid too.</li>
<li><strong>A highest current that is safe for the supply.</strong> For example 10 A, about 7 kW. The engineer gives the figure for the kitchen, pool, air conditioning and car running together. Automatic load balancing needs a second go-e device, the Controller, which is not in the budget.</li>
<li><strong>Local HTTP API v2 on.</strong> The app needs it to pass on the spare sun.</li>
</ul>
<div class="note"><strong>An 11 kW charger can draw as much as the rest of the house together.</strong> The breaker still protects the cables, but the limit in the charger is what stops the supply from tripping. Have the engineer check the agreed supply power before ordering.</div>
<h3>If you want something else</h3>
<ul class="tight">
<li><strong>No car yet?</strong> Install only the conduits and leave the wall point for later. It costs little while the ground is open.</li>
<li><strong>A different charger.</strong> The Fronius Wattpilot follows the sun only with a Fronius inverter or meter, so it does not suit this system. With the go-e Controller the car can follow the sun without our app.</li>
</ul>

<h2 class="page">Pool heating</h2>
${table(['Electricity for the pool heat pump, kWh', ...use.poolHeat.months.map((i) => NAMES[i]), 'Year'], [
  ['Covered when nobody swims', ...use.poolHeat.months.map((i) => kwh(heated[i].electricity)), kwh(electricity(heated))],
  ['Never covered', ...use.poolHeat.months.map((i) => kwh(open[i].electricity)), kwh(electricity(open))],
  ['Heat lost a day with the cover', ...use.poolHeat.months.map((i) => kwh(heated[i].daily)), ''],
  ['Heat lost a day without it', ...use.poolHeat.months.map((i) => kwh(open[i].daily)), ''],
], 'tight')}
<div class="note"><strong>No cover is in the budget for now, but the heating needs one.</strong> The other energy figures in this document assume that you add it, for about €1,800. Without it the pool needs about ${(electricity(open) / electricity(heated)).toFixed(1)} times the electricity. In April and October this heat pump could not hold ${use.poolHeat.target} °C at all, because it can give about ${Math.round((use.poolHeat.heatCapacity * (use.poolHeat.hours[1] - use.poolHeat.hours[0])) / 10) * 10} kWh of heat in a day.</div>
${table(['Item', 'Requirement'], [
  ['Pool', `About ${use.poolHeat.area} m² of water and ${use.poolHeat.volume} m³ with the overflow channel and tank, from the pool drawings. The water is 1.45 m deep, and 0.35 m over the bench. Kept at ${use.poolHeat.target} °C from April to October. The first warm-up in spring takes about two weeks`],
  ['Heat pump', 'Norsup ProX 26T or equal: inverter type, 400 V three-phase, made for 75 to 130 m³. The budget has a cheaper one from a Greek shop, the Inverpac 25T. Order it only if the seller confirms contacts for outside control. The Norsup gives up to 25 kW of heat at 27 °C outside and 18.5 kW at 15 °C. For each kWh of electricity it moves about 5 to 8 kWh of heat in spring and autumn'],
  ['Solar input', 'Two plain contacts, called SW1 and SW2 in the manual, set to “Dual Contact PV control” (EM02 = 2). They select off, 50%, 75% or full power. At full power it also heats the water 3 °C above the target, which stores spare sun. Set this to 2 °C or less if the pool gets too warm'],
  ['Position', 'Outdoors only, with free air around it, on a concrete base. It contains propane (R290), so keep it out of the underground plant room and its sunken entrance, where leaking gas would collect, and away from openings, drains, pits and anything that can spark, at the distances in its manual. Up to 51 dB at 1 m, so not beside a bedroom or the veranda'],
  ['Pipes', 'After the filter and before the chlorine or salt unit, with a bypass and three valves. Water flow about 10.7 m³ an hour, which the plant room’s circulation pump gives at its quiet speed'],
  ['Electrical', 'Own circuit with the breaker and RCD given in the manual, at least 14.25 A per phase. Outside the pool’s electrical zones, with the metal parts bonded, to ELOT HD 60364-7-702'],
  ['Cover, if you add one', 'Insulating bubble cover, 500 micron, on a roller. An automatic slatted cover looks better and is safer, but costs far more. The pool has an overflow edge, so stop the overflow at night: falling water loses heat quickly. The cover does not reach the overflow channel, about 12 m² more water. Neither type replaces a safety fence'],
], 'tight')}

<h2 class="page">How the app follows the sun</h2>
<div class="cols"><div>
<p>Each air conditioner and the pool heat pump has three settings on the app’s Energy page:</p>
<ul>
<li><strong>Off.</strong></li>
<li><strong>Solar.</strong> Runs only on spare power from the roof.</li>
<li><strong>On.</strong> Runs whenever the unit needs to, from the battery or the grid too. Use it in the evening, and for the pool’s first warm-up.</li>
</ul>
<p>The temperature, and heating or cooling, are set on the unit itself.</p>
<h3>Who gets the sun first</h3>
<ol>
<li>The house and its lights.</li>
<li>The battery, up to ${solar.control.batteryFirst}%.</li>
<li>Rooms set to Solar, in the order AC1 to AC4.</li>
<li>The pool, at low, medium or full power.</li>
<li>The car, in Eco mode.</li>
<li>The rest of the battery, then the grid.</li>
</ol></div><div>
${table(['Rule', 'Value'], [
  ['A unit starts when the spare power covers it, plus', `${solar.control.margin} W`],
  ['One stops when the house draws more than', `${solar.control.tolerance} W from grid or battery`],
  ['Wait after each change', `${solar.control.settleSeconds / 60} minutes`],
  ['Shortest time on or off, to protect the compressor', `${solar.control.holdSeconds / 60} minutes`],
  ['If the meter readings stop, Solar units turn off after', `${solar.control.staleSeconds / 60} minutes`],
], 'tight')}
${table(['Pool setting', 'PH1 (SW1)', 'PH2 (SW2)', 'Takes about'], solar.loads.find((l) => l.kind === 'pool').levels.map((l) => [l.name, l.set[0] ? 'closed' : 'open', l.set[1] ? 'closed' : 'open', `${l.watts} W`]), 'tight')}
</div></div>
<ul class="tight">
<li><strong>What it is worth.</strong> In this calculation, following the sun saves about ${tens(followGain)} a year compared with fixed hours and charging the car at night. About ${tens(followGain - followGainNoCar)} of that is the car.</li>
<li><strong>The car gets what is left.</strong> Every few seconds the app tells the charger how much power is spare, and the charger sets its own speed. It slows down when the app starts a heat pump. The app counts the car’s power as spare, so a charging car does not keep the heat pumps off.</li>
<li><strong>If the app stops.</strong> The car stops charging on spare sun. It can still charge from the grid in Basic mode. An air conditioner started by Solar turns off within 15 minutes. The pool heat pump stays at its last setting, or runs at low power if its relays lose power, so also set its own timer to ${use.poolHeat.hours[0]}:00 to ${use.poolHeat.hours[1]}:00.</li>
<li><strong>Peak power.</strong> The app does not protect the supply from overload. The highest current set in the car charger limits the car only. The engineer must size the supply for the air conditioning, pool, kitchen and lights together.</li>
<li><strong>With the pool plant room in the app,</strong> the pool heat pump waits until the circulation pump moves water, and stops two minutes before it.</li>
<li>The power figures for each setting are estimates. Correct them in <code>config/solar.json</code> after the first week.</li>
</ul>

<h2 class="page">How it connects</h2>
${diagram}
<p class="key"><b style="background:#d9480f"></b>DC from panels and battery<b style="background:#1d2630"></b>230/400 V AC<b style="background:#257de0"></b>Data and control contacts</p>
<h3>Equipment requirements</h3>
${table(['Part', 'Requirement'], [
  ['Panels', `At least ${system.panelWatts} W each with a power loss of 0.30% per °C or less, and a salt-mist certificate. Example: Trina Vertex S+. Two strings of ${layout.strings[0]}: one on the living space roof, the other with the 3 left there and the 9 on the rest. Each is ${Math.round(cable(layout.strings[0]) / 10) * 10} V open, ${coldest} V at 0 °C, and the inverter’s limit is ${DC_LIMIT} V. So never 15 in one string`],
  ['Inverter', 'Deye SUN-10K-SG05LP3-EU-SM2 or equal: three-phase hybrid, 48 V battery, IP65. The installer confirms in writing that HEDNO accepts this model, who repairs it on Crete, and 10 years of warranty (the maker gives 5 to 10, depending on the country)'],
  ['Battery', `Deye SE-F16 Max, ${system.batterySize} kWh, 0.91 m high, 0.46 m wide, about 118 kg. It stands right beside the inverter, because the cables between them carry up to 210 A`],
  ['Clamps, gateway', 'The inverter’s three current clamps go on the supply cables, so that it fills the battery with spare power only. A gateway (RS485 to network, Modbus TCP, port 502, speed 9600, 8N1) goes on its socket marked Modbus, not Meter or BMS'],
  ['SM1, SM2', 'Two Shelly Pro 3EM, one 120 A clamp per phase: SM1 on the supply, SM2 on the car charger’s circuit. Three-phase profile. Selling must show as negative'],
  ['Relays', 'Plain contacts. No 230 V on a heat pump’s control input. The pool pair goes in a sealed box'],
], 'tight')}

<h2 class="page">Installation requirements</h2>
<ul class="tight">
<li><strong>Roof load.</strong> The panels weigh about ${system.panels * system.panelKg} kg in total, before frames and ballast. Published ballast figures range from 10 to 100 kg/m². The roof insulation lies on top of the concrete, so the weight must be spread so that it does not crush. A structural engineer must approve the load.</li>
<li><strong>Wind.</strong> The Greek rules give 33 m/s for the islands, the highest value in the country. That means gusts of about 160 km/h at this roof, and more if the hillside speeds up the wind. Frames held by weights are right here only if the supplier signs a calculation for that wind. Ask for closed plates behind the panels, all frames joined together, and more weight at the edges. If the weight gets too high, tie the frames to the roof walls, still without holes in the roof.</li>
<li><strong>Waterproofing.</strong> Use protective mats under every frame and drill no holes. Do not block the roof drains. Repair the roof membrane first if it is near the end of its life.</li>
<li><strong>Standard.</strong> A licensed electrician must install and certify the work to ELOT HD 60364, including part 7-712 for solar systems. The engineer must confirm which edition applies.</li>
<li><strong>DC side.</strong> Fit an isolator near the inverter, and surge protection as the engineer’s calculation requires. Run the cables in UV-resistant conduit, both poles side by side, and label them “live in daylight”. Use plugs of one make only.</li>
<li><strong>AC side.</strong> Use a separate breaker and RCD in the main switch panel, of the type given in the inverter manual, with surge protection. Connect the frames to the building’s earth. The engineer decides about lightning protection.</li>
<li><strong>Inverter and battery place.</strong> Proposed: on a shaded outside wall by the laundry door, close to the main switch panel, which plan A2.1 shows in the corridor by toilet 1. This wall faces north-west. Keep them out of the sun, off escape routes and away from bedrooms, because the inverter’s fans make up to 55 dB. The utility room is the second choice. No Greek rule for home batteries was found. The British guide PAS 63100 prefers outdoors, and asks for 30-minute fire separation indoors.</li>
<li><strong>Cable route.</strong> The route from the roof to the inverter is not on any drawing. Agree on it before work starts, and use an existing shaft if there is one.</li>
</ul>
<h3>Power cuts</h3>
<p>A normal solar system switches off in a power cut, even in full sun. This inverter has a second output that keeps working on the battery and the panels. Only what is wired to it stays on, such as the lights, Wi-Fi, fridge and some sockets. That needs a small extra switch panel, about ${hundred(costs.backupOption)} (estimate, not in the budget). Leave the car charger, the pool heat pump and the air conditioning on the normal side. Decide before installation, because it changes the wiring.</p>

<h2 class="page">Rules and application in Greece</h2>
<p>The current rules are in a ministerial decision of 14 September 2026 (ΦΕΚ Β’ 5573/2026). Many websites still describe the 2024 rules.</p>
${table(['Topic', 'Rule', 'This proposal'], [
  ['Size', 'Simplified home procedure: up to 10.8 kWp and 10 kW output on a three-phase supply, or 5 kWp on a single-phase one', `${kwp.toFixed(1)} kWp. It needs a <strong>three-phase supply</strong>, to be confirmed. The drawing’s key includes one`],
  ['Supply', 'Panel power may not exceed the agreed supply power', 'At least 10.8 kVA. The heat pumps, kitchen and car may need more than that anyway'],
  ['Payment', 'Net billing: power you use at the same moment is free, and the rest is sold at a market price. The bill is settled monthly', 'Sale price taken as €0.04 per kWh. The evidence for Crete runs from €0.025 to €0.065'],
  ['Battery', 'Allowed. If the system sells to the grid, a battery on the same inverter <strong>may not charge from the grid</strong>', 'The battery charges from the panels only. Set this in the inverter'],
  ['Heat pumps', 'Work on the refrigerant circuit needs a licensed technician. Adding the control contacts does not open it', 'Check whether the pool heat pump needs approval on this building'],
  ['Car charger', 'Law 4710/2020: charging points must be declared to HEDNO, on its website. The electrician adds the circuit to the installation certificate', 'The rule was found in news reports that do not say how it applies to a private house. Ask HEDNO. A separate meter for the car is only offered on supplies above 55 kVA'],
  ['Building permit', 'Law 4495/2017, article 30: none for roof systems up to 100 kW, but an engineer files a certificate first', 'Check local rules on height and appearance, and any change in 2026'],
  ['Subsidy', 'None found for solar in Crete. For the charger, “Kinoumai Ilektrika 3” gives €400, but only together with a new electric car. Open to the end of 2027 while the money lasts', 'None counted'],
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
<li>The Energy page shows live power for the panels, house, battery, car and grid, the setting of each heat pump, and the energy bought and sold since the meter was installed.</li>
<li>The app talks to the Shelly devices, the inverter and the car charger directly on the home network. It only reads the inverter, and never changes its settings.</li>
<li>“Turn all lights off” does not touch the heat pumps.</li>
<li>The page stays hidden until the extension is switched on, so nothing changes for the lighting-only version.</li>
</ul>
<h3>To switch it on</h3>
<ol>
<li>Connect the gateway to the inverter. In the go-e app, turn on the local HTTP API v2 and solar surplus.</li>
<li>Reserve a fixed address for the gateway, the charger and the meters in the router. Use network cables if possible.</li>
<li>In <code>config/solar.json</code>, set <code>enabled</code> to <code>true</code> and restart the app.</li>
<li>Enter the addresses of SM1, SM2, INV1 (the gateway), CAR1 and the six relays on the Devices page. Leave out what you do not install, and delete it from <code>loads</code> and <code>devices</code> in the same file.</li>
<li>Every heat pump starts as Off.</li>
</ol></div></div>
<h3 class="page">Acceptance checks</h3>
<ol class="tight">
<li>The app shows the same solar power and battery level as the inverter’s screen, within about 5%, and “charging” when the battery fills. Check this first: the app reads the inverter with a public list that the maker does not guarantee, and it has not been tried on a real one yet.</li>
<li>On a sunny day the app shows the grid as “being sold”.</li>
<li>The battery fills from spare solar only. It does not charge at night.</li>
<li>With the main switch off, the panels stop feeding the house, or the power-cut output keeps its circuits on, if it was wired.</li>
<li>Each heat pump follows Off, Solar and On. The pool shows the right mode on its own screen at all four settings.</li>
<li>On Solar, a unit starts within about 10 minutes of enough sun, and stops after the sun goes. With the app stopped, an air conditioner on Solar turns off within 15 minutes.</li>
<li>In Eco mode the car charges only on spare sun, and slows down when a heat pump starts. With the oven, pool, air conditioning and a car on full power, the supply does not trip.</li>
<li>The lights, wall buttons and scenes work as before, with the inverter off and with the internet disconnected.</li>
<li>The installer hands over the string test results, the electrical certificate, the wind and ballast calculation, warranties and the inverter and charger passwords.</li>
</ol>

<h2 class="page">Cost: solar panels and battery</h2>
${costTable(costs.solar)}
<ul class="tight">
<li>This is a budget, not a quote. A shop’s name links to the price seen online on ${costs.checked}, in Greece where we found one, or in another EU country. Delivery to Crete is not included.</li>
<li>As a check, Greek price guides for 2026 give about €1,100 to €1,800 per kWp installed, and €450 to €900 per kWh of battery. For this size that is ${hundred(kwp * 1100 + system.batterySize * 450)} to ${hundred(kwp * 1800 + system.batterySize * 900)}. This budget is lower, mainly because the battery costs about ${euro(Math.round(costs.batteryPart / system.batterySize / 10) * 10)} per kWh in the shop.</li>
<li>Not included: a reserve, roof repairs, a stronger grid supply, a new switch panel, the power-cut option, a slatted cover, chasing cables into walls, missing cables and insurance. An inverter often needs replacing once in the life of the panels.</li>
<li>All costs here and on the next pages are separate from the lighting budget. The work can be done later, but if the ceilings or walls are open for the lighting, at the same time put in empty conduits from the main switch panel to the roof and the parking place, and control cables to the air conditioners.</li>
</ul>
<h2 class="page">Cost: air conditioning control, and pool heating</h2>
<h3>Control of the air conditioning</h3>
${costTable(costs.aircon)}
<h3>Pool heating, without a cover</h3>
${costTable(costs.pool)}

<h2 class="page">Cost: car charging point</h2>
${costTable(costs.car)}
<ul class="tight">
<li>With the panels in place, about ${kwh(base.year.carSun, 100)} kWh a year of the car’s charging is spare sun. This is already in the savings of the solar part.</li>
<li>Digging a trench, a stronger supply and the car’s own purchase are not included. The €400 subsidy is not taken off.</li>
</ul>

<h2 class="page">Confirm before ordering</h2>
<ol>
<li><strong>A year of electricity bills.</strong> The size and savings depend on the real use, by month.</li>
<li><strong>Supply.</strong> Whether it is three-phase, and the agreed power in kVA. A single-phase supply is limited to 5 kWp and needs a different inverter, and the car then charges at 3.7 kW at most.</li>
<li><strong>Grid.</strong> Whether HEDNO accepts a new system at this address, and which sale price applies in Crete now.</li>
<li><strong>Roof.</strong> What it can carry, the waterproofing and drains, and whether ${system.panels} panels need a change to the permit, which shows 10.</li>
<li><strong>Shade.</strong> From trees and hills, mainly in the morning and in winter.</li>
<li><strong>Air conditioning.</strong> That the four concealed units are the Daikin models in the air conditioning specification. Also how the house and hot water are heated.</li>
<li><strong>Pool.</strong> The circulation pump, which has its own plant room specification, a place for the heat pump, and which cover you would accept.</li>
<li><strong>Car.</strong> Whether you have or plan an electric car, its model, the most it can take in AC, the kilometres a year, and how many days it is at home. Also the distance from the parking to the main switch panel.</li>
<li><strong>Battery place.</strong> Agreed with the engineer and the insurer.</li>
<li><strong>Power cuts.</strong> Whether you want the power-cut output wired, and what stays on.</li>
<li><strong>Inverter.</strong> The installer’s written answer on HEDNO, the 10-year warranty and repairs on Crete.</li>
<li><strong>Three quotes</strong> from installers who work in Crete, with the same panel count and battery size.</li>
</ol>

<h2>Sources</h2>
<p>Checked on ${costs.checked}. Items marked * were read only as a search summary, so check them first.</p>
<ul class="tight dense">
<li>Rules: ${link('https://www.forin.gr/downloads/download/120682/fek-b-5573-14092026?get=1', 'ΦΕΚ Β’ 5573/14.09.2026')}, ${link('https://anoixtodikaio.gr/domp/arthro-30/', 'Law 4495/2017, article 30')}, ${link('https://www.energymag.gr/energeia/ape/126889_o-neos-odigos-toy-sef-gia-aytokatanalosi-ti-allazei-sto-net-billing-pos', 'industry guide to net billing, with the house example')}</li>
<li>Sunshine: ${link('https://power.larc.nasa.gov/', 'NASA POWER')}, ${link('https://open-meteo.com/', 'Open-Meteo')}, ${link('https://api.globalsolaratlas.info/data/lta?loc=35.34,25.13', 'Global Solar Atlas')}</li>
<li>Prices of electricity: ${link('https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nrg_pc_204?geo=EL', 'Eurostat, first half of 2026')}, ${link('https://news.b2green.gr/75728/', 'special market price for solar*')}. Installed prices: ${link('https://www.dropfix.gr/net-metering-2026-ellada-fotovoltaika-kostos-el/', 'Dropfix')}, ${link('https://selectra.gr/energeia/timologia-reymatos/programmata-paroxon-fotovoltaikon-gia-to-2026', 'Selectra')}</li>
<li>Inverter: ${link('https://www.deyeinverter.com/deyeinverter/2026/09/14/BDatasheetSUN-3-12K-SG05LP3-EU-SM220260911en.pdf', 'Deye data sheet')}, ${link('https://www.photovoltaikshop.eu/mediafiles/Sonstiges/Deye/Deye%20SUN%20Series%20Hybrid%20inverter%2010-Year%20Limited%20Warranty%20for%20Installation%20in%20Europe(1).pdf', '10-year warranty paper for Europe')}, how to read it ${link('https://marklabs.pl/en/deye-modbus-complete-register-list/', '1')}, ${link('https://svitgrid.app/deye/modbus', '2')} and ${link('https://www.wattuneed.com/en/deye-modbus-rs485-ethernet-gateway-waveshare.htm', 'which socket')}. Battery: ${link('https://www.smart-cover.gr/product/bataria-lithiou-lv-deye-se-f16-max-51-2v-314ah-16kwh-lifepo4-ip65/', 'size, weight and warranty')}, ${link('https://www.smart-cover.gr/en/product/deye-lv-lithium-battery-se-f12-max-51-2v-230ah-11-8kwh-lifepo4-ip65/', '11.8 kWh*')}</li>
<li>Car charger: ${link('https://go-e.com/da-dk/produkter/go-e-charger-gemini-2-0', 'go-e Gemini 2.0*')}, ${link('https://github.com/goecharger/go-eCharger-API-v2/blob/main/API_KEYS_FIRMWARE/apikeys-en.md', 'its interface')}, ${link('https://taphome.com/en/compatibility/go-e-wallbox/', 'example')}, ${link('https://manuals.fronius.com/html/4204260546/en-US.html', 'Wattpilot manual')}. Rules: ${link('https://www.newmoney.gr/roh/palmos-oikonomias/energeia/ilektrika-ochimata-odigos-gia-to-pos-egkathistante-fortistes-se-polikatikies/', 'declaration to HEDNO, 2024')}, ${link('https://www.deddie.gr/wp-content/uploads/2026/04/Anatheorisi-2026-Enimerotiko-Simeioma-gia-tin-Egkatastasi-Metritikis-Diataxis-YEHO-stin-EHE-me-parartima.pdf', 'HEDNO note on meters, April 2026')}, ${link('https://www.autotriti.gr/auto/eidiseis/kinoumai-ilektrika-3-pliromes-22-ekat-paratasi-2027_11371', 'subsidy*')}</li>
<li>Panels: ${link('https://www.trinasolar.com/eu/NEG9R.28/', 'Trina Vertex S+*')}, ${link('https://www.wattuneed.com/en/traditional-solar-panels/27881-ht-saae-jupiter-455w-bifacial-n-type-topcon-full-black-premium-high-performance-solar-panel.html', '460 W panel price')}. Ballast: ${link('https://solarsurveys.co.uk/solar-panel-roof-load', 'Solar Surveys*')}, ${link('https://www.solaracks.com/ballasted-pv-mounting-system/', 'Solaracks*')}. Wind: ${link('https://archive.opengov.gr/yme/?p=1732', 'Greek annex*')}, ${link('https://buildinggreen.gr/draseis-tou-anemou-epi-ton-kataskeuon-2/', 'explanation*')}</li>
<li>Pool: ${link('https://catalog.bosta.com/Norsup/Manuals/Norsup_manual_heat_pump_ProX.pdf', 'Norsup ProX manual')}, ${link('https://cdn.asp.events/CLIENT_SPATEX_L_553EFCE2_5056_B733_49AC478C762C1298/sites/spatex-2026/media/libraries/exhibitor-brochures/24842-Norsup-flyer-heat-pump-ProX.pdf', 'data')}, distributor prices ${link('https://www.bevo.com/en-fi/norsup-heat-pump-inverter-abs-prox-black-horizontal-7042915m', '1')} and ${link('https://www.bevo.com/en/norsup-heat-pump-inverter-abs-50-mm-9a-400vac-black-tuev-sued-type-prox-26t-r290-horizontal-7042920', '2')}, shop prices ${link('https://www.dezwembadspecialist.nl/products/warmtepomp-norsup-prox-26-r290-horizontaal-230-volt', '26')} and ${link('https://www.dezwembadspecialist.nl/products/warmtepomp-norsup-prox-35t-r290-horizontaal-400-volt', '35T')}. Cover: ${link('https://www.todoenpiscinas.com/energy-guard-black-pool-cover', 'price per m²*')}. Relay: ${link('https://www.shelly.com/products/shelly-1-gen4', 'Shelly 1 Gen4*')}</li>
<li>Meter: ${link('https://www.shelly.com/products/shelly-pro-3em-1', 'Shelly Pro 3EM')}, ${link('https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/EM', 'its local interface')}. Battery safety: ${link('https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/General/Compliance/PAS63100-2024andTeslaPowerwallSafety/en/GUID-1EEEC905-EB2C-4EB6-B1DC-B2F16C2D4D74.html', 'summary of PAS 63100')}. Air conditioning control: ${link('https://www.daikin.fr/content/dam/document-library/Installer-reference-guide/ac/sky-air/adea-a/ADEA-A.FBA-A.FBA-A(9)_Installer%20reference%20guide_4PEN550955-2D_English.pdf', 'Daikin installer guide for FBA-A')}</li>
</ul>
</body></html>`;

await publish('solar-extension', html);
