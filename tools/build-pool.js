// Builds docs/pool-plant-room.html and .pdf from config/pool.json, so the settings always match the app.
import fs from 'node:fs';
import path from 'node:path';
import { STYLE, WIRING, euro, link, publish, table } from './page.js';

const config = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config/pool.json'), 'utf8'));
const { speeds, hours, control, water, room, costs } = config;
const GROUPS = [['water', 'Water circuit'], ['treatment', 'Water treatment'], ['room', 'Room and panel'], ['control', 'App control'], ['labour', 'Labour']];
const sum = (list) => list.reduce((a, [, count, price]) => a + count * price, 0);
const hundred = (v) => euro(Math.round(v / 100) * 100);
const net = GROUPS.reduce((a, [key]) => a + sum(costs[key]), 0);
const total = net * (1 + costs.contingency);
const range = `${hundred(total * 0.8)} to ${hundred(total * 1.25)}`;

const span = ([from, to]) => { const [a, b] = [from, to].map((t) => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60); return (b - a + 24) % 24; };
const daily = Object.fromEntries(Object.keys(speeds).map((s) => [s, span(hours[s])]));
const moved = Object.entries(speeds).reduce((a, [s, x]) => a + daily[s] * x.flow, 0);
const energy = Object.entries(speeds).reduce((a, [s, x]) => a + (daily[s] * x.watts) / 1000, 0);
const backwash = (water.backwashFlow * water.backwashMinutes) / 60;

const costRows = GROUPS.flatMap(([key, name]) => [
  ...costs[key].map(([item, count, price, basis, note]) => [item, count, `€${price.toFixed(2)}`, euro(count * price), basis.replace(' ', '&nbsp;'), note]),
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

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Pool plant room</title><style>${STYLE}
${WIRING}
.wiring .pipe { stroke: #0b7285; stroke-width: 4; }
</style></head><body>
<h1>Pool plant room: equipment, control and cost</h1>
<p class="meta">Equipment that keeps the pool clean, and how the Domus app runs it. For pricing by a pool contractor, and for review by the electrical engineer before anything is ordered.</p>

<h2>What it includes</h2>
<ul class="tight">
<li><strong>A complete new set of equipment.</strong> The drawings show the plant room but list no equipment. If some is already installed, keep what is good and take it off the cost.</li>
<li><strong>One quiet variable-speed pump</strong> with two settings: Filter for the day, and Overflow for a full sheet of water over the pool edge in the evening.</li>
<li><strong>Chlorine made from salt,</strong> with automatic pH, so there is no chlorine to store or pour.</li>
<li><strong>Control and alarms in the app:</strong> pump, hours, chlorine, fan, water temperature, tank level, and water on the floor.</li>
<li><strong>Safety without the app.</strong> Contacts in the plant room stop the pump if the tank is low, stop the chlorine if the water stops, and start the drain pump.</li>
</ul>
${table(['Part', 'Proposal', 'Quantity'], [
  ['Circulation pump', 'Speck BADU Delta Eco VS, 230 V, up to about 28 m³ an hour, with inputs for outside control', 1],
  ['Filter', 'W’eau SPO-900, 90 cm wide, 32 m³ an hour, filled with 400 kg of filter glass', 1],
  ['Chlorine and pH', 'Innowater SMC 30 salt unit, rated for 150 m³, with a pH and redox controller', '1 + 1'],
  ['Balance tank', 'Level controller, filling valve, low-water stop', 1],
  ['Room', 'Extractor fan, drain pump, control panel', '1 of each'],
  ['App control', 'Shelly Pro 2, Pro 2PM, and Plus i4 DC with Plus Add-on', '1 of each'],
], 'tight')}
<p class="note"><strong>Budget: about ${hundred(total)} including VAT and installation.</strong> Likely range ${range}. It is separate from pool heating, the cover, the pool light and the tiles.</p>

<h2 class="page">Water circuit and control</h2>
${diagram}
<p class="key"><b style="background:#0b7285"></b>Pool water<b style="background:#1d2630"></b>Fixed safety wiring<b style="background:#257de0"></b>Control and sensors</p>
<div class="cols"><div>
<h3>Size</h3>
${table(['Setting', 'Flow', 'Hours in Auto', 'Water a day', 'Pump power'], Object.entries(speeds).map(([s, x]) => [x.name, `${x.flow} m³/h`, `${hours[s].join(' to ')}`, `${Math.round(daily[s] * x.flow)} m³`, `about ${x.watts} W`]), 'tight')}
<p>Together that is ${Math.round(moved)} m³ a day, about ${(moved / water.volume).toFixed(1)} times the pool, for about ${energy.toFixed(0)} kWh. At the Overflow setting the whole pool passes the filter in about ${(water.volume / speeds.overflow.flow).toFixed(1)} hours. The power figures are estimates to correct after the first week. Use shorter hours in winter.</p>
</div><div>
<h3>What the edge needs</h3>
<p>Any flow runs over the edge, and it stops when the pump stops. A narrow slot edge needs about 1.5 m³ an hour for each metre, and a thin falling sheet about 3.6 m³. So ${speeds.overflow.flow} m³ an hour covers about ${Math.round(speeds.overflow.flow / 1.5)} m of slot, or ${(speeds.overflow.flow / 3.6).toFixed(1)} m of falling sheet. <strong>Measure the edge first.</strong> A longer one needs a second pump just for the edge.</p>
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
  ['Pool light', 'The cabinet of the pool light line (E8) from the lighting specification also goes in this room. Keep it away from the salt unit and chemicals. Confirm that the strip accepts salt water'],
], 'tight')}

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
  ['PP2, Pro 2PM', 'Output 2', 'Extractor fan, 230 V', 'Add a wall switch at the door that also turns it on'],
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
<li><strong>Air.</strong> The room is underground, ${room.area} m² and ${room.height} m high. Salt units make a little hydrogen, and pool chemicals give off fumes. Exhaust from the ceiling to the open air, and fresh air at floor level. About 10 air changes an hour is proposed, about 450 m³ an hour, to be confirmed by the engineer.</li>
<li><strong>Chemicals.</strong> Keep pH reducer in a spill tray, away from metal and electrics. <strong>Never let acid touch any chlorine product</strong>, because this makes toxic gas. Gloves, eye protection and eyewash by the door.</li>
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
</ol>
</div></div>

<h2 class="page">Cost of the plant room</h2>
${table(['Item', 'Number', 'Each', 'Cost', 'Basis', 'Note'], [
  ...costRows,
  [`Contingency, ${costs.contingency * 100}%`, '', '', euro(net * costs.contingency), '', ''],
  { total: ['Total, VAT included', '', '', euro(total), '', ''] },
], 'dense')}
<ul class="tight">
<li>This is a budget, not a quote. Likely range ${range}. “Shop price” was seen online on ${costs.checked}, mostly at shops in other EU countries, without delivery. The rest are assumptions to replace with quotes.</li>
<li>Not included: pipes and channels between the pool, tank and plant room, building work, waterproofing the tank, the power cable to the room, a second pump for a long edge, UV treatment, automatic filter rinsing, heating and yearly service.</li>
</ul>

<h2 class="page">Confirm before ordering</h2>
<ol class="tight">
<li><strong>What is there now.</strong> Send photos of the plant room, or the contractor’s equipment list. This is the biggest open point in the cost.</li>
<li><strong>The overflow edge.</strong> Its length, and whether it is a slot or a falling sheet.</li>
<li><strong>Pipes.</strong> Their sizes and routes, and whether they carry ${speeds.overflow.flow} m³ an hour. The drawings do not show them.</li>
<li><strong>Balance tank.</strong> Its depth and useful volume, its overflow drain, and whether it is waterproofed.</li>
<li><strong>Salt water.</strong> Whether the tiles, grout, metal parts and pool light accept it. The alternative is a chlorine dosing pump, but then chlorine is stored in the room.</li>
<li><strong>Air and drain.</strong> A route for the air duct, and where drain and rinse water may go.</li>
<li><strong>Signal.</strong> Wi-Fi or a network cable in the underground room.</li>
<li><strong>Two or three quotes</strong> from pool contractors who work in Crete.</li>
</ol>

<h2>Sources</h2>
<p>Checked on ${costs.checked}. Items marked * were read only as a search summary, so check them before relying on them.</p>
<ul class="tight">
<li>Pump: ${link('https://poolriese.de/shop/mediafiles/Pooltechnik/Pumpen/2025-11293_Poolriese_BADU_Delta_Eco_VS_Betriebsanleitung.pdf', 'Delta Eco VS manual')}, ${link('https://www.pooldigital.de/filterpumpen/filterpumpen-speck-badu/67/speck-badu-delta-eco-vs-1349', 'price')}, ${link('https://poolstark.de/en/products/badu-prime-eco-vs', 'flow compared with the smaller model')}</li>
<li>Filter: ${link('https://www.pool.shop/p/weau-spo-900-polyester-side-mount-sand-filter/', 'W’eau SPO-900')}, ${link('https://www.pool.shop/product/filter-glass-fine-20kg/', 'filter glass')}</li>
<li>Treatment: ${link('https://poolbros.gr/shop/eksoplismos-pisinas/automatismoi-pisinas/innowater-smc-30-30gr-h-150m3/', 'Innowater SMC 30*')}, ${link('https://poolbros.gr/shop/eksoplismos-pisinas/automatismoi-pisinas/microdos-mp2-ht-ph-redox/', 'Microdos MP2-HT*')}, ${link('https://www.piscinarium.com/en/swimming-pool-water-treatment/1412-salt-for-swimming-pools-25-kg-bag-gre-90365-8427370903656.html', 'salt*')}</li>
<li>Overflow and balance tank: ${link('https://buildahottub.com/infinity-pool-design-considerations/', 'flow over the edge')}, ${link('https://www.artemispool.com/blog/en/pool/balance-tank-what-is.aspx', 'balance tank size*')}</li>
<li>Shelly: ${link('https://www.shelly.com/products/shelly-pro-2', 'Pro 2*')}, ${link('https://www.shelly.com/products/shelly-pro-2pm', 'Pro 2PM*')}, ${link('https://www.galaxus.de/en/s4/product/shelly-plus-i4-dc-actuator-24119748', 'Plus i4 DC price*')}, ${link('https://shelly-api-docs.shelly.cloud/gen2/Addons/ShellySensorAddon', 'Plus Add-on and the devices that accept it')}, ${link('https://arvutitark.ee/en/smart-devices/smart-home/home-shelly-accessories-plus-add-on-zubehor-plus-relais-1255992', 'its price*')}, ${link('https://poolcomet.com/en/swimming-pool-salt-chlorinators/', 'flow switch*')}</li>
</ul>
</body></html>`;

await publish('pool-plant-room', html);
