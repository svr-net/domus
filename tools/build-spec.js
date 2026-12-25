// Builds docs/lighting-spec.html and .pdf from config/house.json, so quantities always match the app.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { planSvg } from '../public/plan.js';

const root = path.join(import.meta.dirname, '..');
const house = JSON.parse(fs.readFileSync(path.join(root, 'config/house.json'), 'utf8'));
const { circuits, devices, rooms } = house;
const prices = JSON.parse(fs.readFileSync(path.join(root, 'config/prices.json'), 'utf8'));

// Design figures. Change these if a different strip, profile or cable is chosen.
const SOURCE_LM_PER_W = 100;
const DIFFUSER = 0.65;
const ROOM_FACTOR = 0.5 * 0.8; // utilisation x maintenance
const RATING = { 'Pro RGBWW PM': { ch: 6, total: 16 }, 'Plus RGBW PM': { ch: 4, total: 10 } };
const DRIVER_W = { 'XLG-75-24': 74.4, 'XLG-100-24': 96, 'XLG-150-24': 150 };

const n = (v, d = 1) => v.toFixed(d);
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const room = (id) => rooms.find((r) => r.id === id);
const linear = circuits.filter((c) => c.kind === 'linear');
const added = linear.filter((c) => c.replacesSpots > 0 || c.replacesCeiling > 0);
const watts = (c) => c.length * c.wattsPerMetre;
const controllers = devices.filter((d) => d.driver);
const count = (model) => devices.filter((d) => d.model === model).length;
const drivers = (model) => controllers.filter((d) => d.driver === model).length;

// Keeps a number and its unit on one line.
const cell = (c) => String(c).replace(/(\d) (m|W|A|lm|lx)\b/g, '$1&nbsp;$2');
const table = (head, rows, cls = '') =>
  `<table class="${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${r.total ? ' class="total"' : ''}>${(r.total ?? r).map((c) => `<td>${cell(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

const outlineArea = ({ outline: p }) =>
  (Math.abs(sum(p.map((a, i) => [a, p[(i + 1) % p.length]]), ([a, b]) => a[0] * b[1] - b[0] * a[1])) / 2) * house.plan.metresPerUnit ** 2;
// The drawing gives one area for living space and kitchen together, so those two are measured.
const measured = (r) => !r.area || r.id === 'living';
const areaOf = (r) => (measured(r) ? outlineArea(r) : r.area);
const plural = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
const lineLength = (f) => Math.hypot(f[1][0] - f[0][0], f[1][1] - f[0][1]) * house.plan.metresPerUnit;

const suites = rooms.map((r) => {
  const list = added.filter((c) => c.room === r.id);
  const lumens = sum(list, watts) * SOURCE_LM_PER_W * DIFFUSER;
  const layout = list.map((c) => {
    const lengths = c.fixtures.map((f) => n(lineLength(f)));
    const same = new Set(lengths).size === 1;
    return `${c.name}: ${same ? `${lengths.length > 1 ? `${lengths.length} × ` : ''}${lengths[0]} m` : `${lengths.join(' m + ')} m`}`;
  }).join('; ');
  const old = [sum(list, (c) => c.replacesSpots ?? 0) && plural(sum(list, (c) => c.replacesSpots ?? 0), 'spot'), sum(list, (c) => c.replacesCeiling ?? 0) && plural(sum(list, (c) => c.replacesCeiling ?? 0), 'ceiling light')].filter(Boolean).join(', ');
  return { r, layout, list, old, metres: sum(list, (c) => c.length), w: sum(list, watts), lumens, lux: (lumens * ROOM_FACTOR) / areaOf(r) };
});

const walls = circuits.filter((c) => c.kind === 'wall');
const points = house.switchPoints;
const isWall = (b) => circuits.find((c) => c.id === b[0]).kind === 'wall';
const byDevice = (model) => points.filter((p) => p.by === model);
const i4 = byDevice('i4 Gen4');
const blu = byDevice('BLU Wall Switch 4');
const gangs230 = sum(points.filter((p) => p.by !== 'BLU Wall Switch 4'), (p) => p.buttons.length);
const metresOf = (w, ip) => sum(linear.filter((c) => c.wattsPerMetre === w && c.ip === ip), (c) => c.length);
const order = (m) => Math.ceil(m * 1.1);
const totalSpots = sum(linear, (c) => c.replacesSpots ?? 0);
const totalCeiling = sum(linear, (c) => c.replacesCeiling ?? 0);
const capital = (s) => s[0].toUpperCase() + s.slice(1);
const buttonText = (p) => p.buttons.map((b) => b.join(' and ')).join(', ');
const wifi = devices.length + i4.length;

const roomRows = rooms.map((r) => {
  const list = circuits.filter((c) => c.room === r.id);
  const suite = suites.find((s) => s.r.id === r.id);
  const wallCount = sum(list.filter((c) => c.kind === 'wall'), (c) => c.fixtures.length);
  const strips = sum(list.filter((c) => c.kind === 'linear' && !added.includes(c)), (c) => c.length);
  const before = [suite.old, wallCount && plural(wallCount, 'outdoor wall light'), strips && `${n(strips, 2)} m of LED strip`].filter(Boolean);
  const after = list.map((c) => {
    const what = c.kind === 'linear' ? `${added.includes(c) ? '<strong>new</strong> ' : ''}${n(c.length, 2)} m, ${n(watts(c), 0)} W` : `${c.fixtures.length} × 230 V, on/off`;
    return `A.${c.id} ${c.name.toLowerCase()}: ${what} (${c.device})`;
  });
  const places = points.filter((p) => p.room === r.id).map((p) => `${capital(p.place)}: ${buttonText(p)}${p.new ? ' (new)' : ''}`);
  return [`<strong>${r.name}</strong><br>${r.ref ? `${r.ref}, ` : ''}${n(areaOf(r), measured(r) ? 1 : 2)} m²${measured(r) ? '*' : ''}`, before.join('<br>'), after.join('<br>'), places.join('<br>'), `About ${Math.round(suite.lux / 10) * 10} lx`];
});

const idLabels = circuits
  .map((c) => {
    const f = c.kind === 'linear' ? c.fixtures[0] : c.fixtures;
    const [x, y] = c.kind === 'linear' ? [(f[0][0] + f[1][0]) / 2, (f[0][1] + f[1][1]) / 2] : f[0];
    const vertical = c.kind === 'linear' && f[0][0] === f[1][0];
    const mirror = c.wattsPerMetre === 19.9 && c.ip === 'IP65';
    const [dx, dy, anchor] = vertical ? [8, c.id === '53.8' ? 38 : 4, 'start'] : c.kind === 'wall' ? [0, -13, 'middle'] : [mirror ? (c.id.endsWith('.3') ? 24 : -20) : 0, c.id === '51.2' ? -8 : 15, 'middle'];
    return `<text class="cid${added.includes(c) ? ' cnew' : ''}" x="${x + dx}" y="${y + dy}" style="text-anchor:${anchor}">${c.id}</text>`;
  })
  .join('');
const feeds = linear.filter((c) => c.feed).map((c) => `<circle class="feed" cx="${c.feed[0]}" cy="${c.feed[1]}" r="5"/>`).join('');
const drawing = planSvg(house, { extra: idLabels + feeds });
const link = (href, text) => `<a href="${href}">${text}</a>`;
const euro = (v) => `€${Math.round(v).toLocaleString('en-GB')}`;
const unitEuro = (v) => `€${v.toFixed(2)}`;

// Bill of materials: [item, quantity, unit, price key, note].
const boxes = (pattern) => controllers.filter((d) => pattern.test(d.location)).length;
const strip = ([w, ip, where]) => [`LED strip ${w} W/m, ${ip}`, order(metresOf(w, ip)), 'm', `strip ${w} ${ip}`, `${where}, ${n(metresOf(w, ip), 2)} m net`];
const existing = linear.filter((c) => !added.includes(c));
const items = [
  ['Shelly Plus RGBW PM', count('Plus RGBW PM'), '', 'Plus RGBW PM', 'One per light unit'],
  ['Shelly Pro RGBWW PM', count('Pro RGBWW PM'), '', 'Pro RGBWW PM', 'Island'],
  ['Shelly 1L Gen4', count('1L Gen4'), '', '1L Gen4', 'Outdoor wall lights. Shelly Bypass included'],
  ['Shelly i4 Gen4', i4.length, '', 'i4 Gen4', 'Behind the button plates'],
  ['Shelly BLU Wall Switch 4', blu.length, '', 'BLU Wall Switch 4', `${blu.filter((p) => p.new).length} of them at new positions`],
  ['MEAN WELL XLG-75-24', drivers('XLG-75-24'), '', 'XLG-75-24', '24 V, 3.1 A'],
  ['MEAN WELL XLG-100-24', drivers('XLG-100-24'), '', 'XLG-100-24', '24 V, 4 A'],
  ['MEAN WELL XLG-150-24', drivers('XLG-150-24'), '', 'XLG-150-24', '24 V, 6.25 A'],
  ...[[19.9, 'IP20', 'Dry rooms'], [19.9, 'IP44', 'Laundry and worktop'], [19.9, 'IP65', 'Mirrors'], [14.4, 'IP65', 'Bathrooms 1 and 2, toilets'], [14.4, 'IP67', 'Showers and bathroom 3'], [14.4, 'IP44', 'Island']].map(strip),
  ['Surface profile with opal cover', order(sum(added, (c) => c.length)), 'm', 'profile', `New lines, ${n(sum(added, (c) => c.length))} m net, with ${sum(added, (c) => c.fixtures.length) * 2} end caps`],
  ['Profile for mirrors, worktop and island', order(sum(existing, (c) => c.length)), 'm', 'profile small', 'Reuse what is installed where possible'],
  ['Plastic ceiling boxes', boxes(/^Ceiling box/), '', 'box', 'Dry rooms'],
  ['Plastic ceiling boxes, IP65', boxes(/^Sealed/), '', 'box IP65', 'Bathrooms and toilets'],
  ['Push button gangs, 230 V', gangs230, '', 'button gang', 'With a share of the plates'],
  ['Wi-Fi access points', 3, '', 'access point', 'Two may be enough'],
  ['Small UPS for the network', 1, '', 'ups', ''],
  ['Raspberry Pi or similar', 1, '', 'app computer', 'Runs the Domus app'],
  ['Wire, connectors, blank plates', 1, 'set', 'sundries', ''],
].map(([item, quantity, unit, key, note]) => {
  const listed = key in prices.listed;
  const price = listed ? prices.listed[key] : prices.estimated[key];
  if (price === undefined) throw new Error(`No price for ${key}`);
  return { item, quantity, unit, note, listed, price, total: quantity * price };
});

const ceilingUnits = boxes(/eiling box/);
const wiredPoints = points.filter((p) => p.by !== 'BLU Wall Switch 4').length;
const { hours } = prices.work;
const tasks = [
  ['Site survey and checks', 1, hours.survey],
  ['Remove old lights, fit profile, driver and controller', ceilingUnits, hours['ceiling unit']],
  ['Fit drivers and controllers at mirrors, worktop and island', controllers.length - ceilingUnits, hours['other unit']],
  ['Convert wired switch positions', wiredPoints, hours['wired switch position']],
  ['Fit battery switches and blank plates', blu.length, hours['battery switch position']],
  ['Set up and test the Wi-Fi devices', wifi, hours['set-up per Wi-Fi device']],
].map(([task, quantity, each]) => ({ task, quantity, each, hours: quantity * each, total: quantity * each * prices.work['hourly rate'] }));

const cost = { listed: sum(items.filter((x) => x.listed), (x) => x.total), estimated: sum(items.filter((x) => !x.listed), (x) => x.total), labour: sum(tasks, (x) => x.total) };
cost.materials = cost.listed + cost.estimated;
cost.repairs = totalSpots * prices.work['spot hole repair'];
cost.certificate = prices.work['electrical certificate'];
cost.before = cost.materials + cost.labour + cost.repairs + cost.certificate;
cost.contingency = cost.before * prices.contingency;
cost.total = cost.before + cost.contingency;
const margin = (cost.total - cost.listed) * prices.estimateMargin;
const hundred = (v) => euro(Math.round(v / 100) * 100);
const range = `${hundred(cost.total - margin)} to ${hundred(cost.total + margin)}`;
const existingSaving = sum(items.filter((x) => /mirrors, worktop|IP65$/.test(x.item) && /Reuse|Mirrors/.test(x.note)), (x) => x.total)
  + metresOf(14.4, 'IP44') * 1.1 * prices.estimated['strip 14.4 IP44'] + circuits.find((c) => c.id === '51.2').length * 1.1 * prices.estimated['strip 19.9 IP44'];

// Photos, renders (tools/render-rooms.py) and the numbered parts of the ceiling box.
const PRODUCTS = [
  ['plus-rgbw-pm', 'Shelly Plus RGBW PM', () => `Dims the lines and strips. ${count('Plus RGBW PM')} pieces, 42 × 37 × 12 mm`],
  ['pro-rgbww-pm', 'Shelly Pro RGBWW PM', () => `Dims the island strip. ${count('Pro RGBWW PM')} piece`],
  ['xlg-75-24', 'MEAN WELL XLG-75-24', () => `24 V driver, 140 × 63 × 32 mm. ${drivers('XLG-75-24')} pieces, plus ${drivers('XLG-100-24')} XLG-100-24 (same size) and ${drivers('XLG-150-24')} XLG-150-24 (180 mm long)`],
  ['1l-gen4', 'Shelly 1L Gen4', () => `Switches the outdoor wall lights. ${count('1L Gen4')} pieces`],
  ['i4-gen4', 'Shelly i4 Gen4', () => `Goes behind the wall buttons. ${i4.length} pieces`],
  ['blu-wall-switch-4', 'Shelly BLU Wall Switch 4', () => `Battery wall switch with four buttons. ${blu.length} pieces`],
  ['strip-example', 'LED strip, 24 V', () => 'Example of the type: 3000 K, 19.2 W/m. Final product to be chosen to the requirements in this document'],
  ['profile-example', 'Surface profile, opal cover', () => 'Example of the type. This one is 15 × 10 mm. Choose a larger one, rated for 20 W/m'],
];
const RENDERS = [
  ['living', 'Living and dining', 'The dining line (A.52.2) runs along the table and the lounge line (A.52.3) crosses the seating area. The entrance line (A.52.1) is at the left. Each has its driver box beside it.'],
  ['kitchen', 'Kitchen', 'The ceiling line (A.51.1) runs between the island and the worktop. The worktop strip (A.51.2) and island strip (A.51.3) are the ones on the drawing.'],
  ['bedroom', 'Bedroom 1', 'One line (A.55.1) crosses the room over the foot of the bed. The opening behind the bed is the bathroom door. Bedroom 2 is similar.'],
  ['bathroom', 'Bathroom 1', 'A ceiling line (A.55.4) on each side replaces the spots, and the mirrors keep their strips (A.55.3 and A.55.7). The shower line (A.55.5) is behind the screen.'],
];
const BOX_PARTS = [
  ['Existing light point', 'The 230 V cable comes out of the ceiling here'],
  ['Driver', 'MEAN WELL XLG, 230 V to 24 V'],
  ['Controller', 'Shelly Plus RGBW PM'],
  ['LED line', 'Fed with 24 V from the controller, through the side of the box'],
];
const BOX_POINTS = [[0.748, 0.24], [0.52, 0.455], [0.245, 0.482], [0.812, 0.69]];
const boxPicture = `<svg class="box" viewBox="0 0 144 90" role="img" aria-label="Open ceiling box seen from below, with numbered parts"><image href="images/render-box.jpg" width="144" height="90"/>${BOX_POINTS.map(([x, y], i) => `<circle cx="${x * 144}" cy="${y * 90}" r="4.2"/><text x="${x * 144}" y="${y * 90 + 1.7}">${i + 1}</text>`).join('')}</svg>`;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Lighting specification: linear LED and Shelly control</title>
<style>
@page { size: A4 landscape; margin: 11mm 15mm 11mm; }
body { font: 10.5pt/1.45 "Helvetica Neue", Arial, sans-serif; color: #1d2630; max-width: 267mm; margin: 0 auto; }
@media screen { body { padding: 24px; } }
h1 { font-size: 21pt; line-height: 1.15; margin: 0 0 4pt; font-weight: 600; }
h2 { font-size: 14pt; margin: 18pt 0 6pt; break-after: avoid; font-weight: 600; }
h3 { font-size: 11pt; margin: 12pt 0 3pt; break-after: avoid; }
p, ul, ol { margin: 0 0 7pt; max-width: 190mm; } li { margin-bottom: 3pt; }
.meta { color: #566372; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 9.5pt; font-variant-numeric: tabular-nums; }
th { text-align: left; font-weight: 600; border-bottom: 1.2pt solid #1d2630; vertical-align: bottom; }
th, td { padding: 2.5pt 8pt 2.5pt 0; } td { border-bottom: .5pt solid #c9d1d9; vertical-align: top; }
.keep, tr { break-inside: avoid; } thead { display: table-header-group; } .total td { font-weight: 600; border-bottom: 0; }
.note { background: #fff3dc; padding: 8pt 11pt; max-width: none; border-radius: 3pt; }
.rooms td:first-child { white-space: nowrap; } .rooms th:nth-child(2) { width: 15%; }
.tight { font-size: 9pt; } .tight th, .tight td { padding-top: 1.6pt; padding-bottom: 1.6pt; } .rooms th:last-child { width: 10%; }
.page { break-before: page; }
.plan { width: 100%; display: block; } .plan polygon { fill: #f7f8f9; stroke: #8a97a5; stroke-width: 1.5; } .plan .patio { fill: #e2ecdf; stroke: none; }
.light { fill: none; stroke: #5b6b7c; stroke-width: 2; } .light.linear { stroke: #3d7fb8; stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; } .light.linear.new { stroke: #d9480f; }
.plan .room text { font-size: 11px; fill: #6b7885; text-anchor: middle; } .plan .cid { font-size: 12px; fill: #1d2630; } .plan .cnew { fill: #b83a08; font-weight: 700; }
.feed { fill: #1d2630; stroke: #fff; stroke-width: 1.5; }
.key { max-width: none; } .key b { display: inline-block; width: 18pt; height: 4pt; border-radius: 2pt; vertical-align: middle; margin: 0 4pt 0 14pt; } .key b:first-child { margin-left: 0; } .key b.dot { width: 7pt; height: 7pt; border-radius: 50%; }
a { color: #1d5f96; }
.products { display: grid; grid-template-columns: repeat(4, 1fr); gap: 7mm 8mm; } .products figure, .render { margin: 0; break-inside: avoid; }
.products img { display: block; width: 100%; height: 50mm; object-fit: contain; } .products figcaption { font-size: 9pt; margin-top: 4pt; } .products strong { display: block; font-size: 10pt; }
.render img { display: block; width: 100%; max-width: 228mm; } .render figcaption { margin-top: 5pt; max-width: 228mm; }
.boxed { display: grid; grid-template-columns: 118mm 1fr; gap: 9mm; align-items: start; break-inside: avoid; } .boxed h3 { margin-top: 0; }
.box { width: 100%; display: block; } .box circle { fill: #1d2630; stroke: #fff; stroke-width: .6; } .box text { fill: #fff; font-size: 5px; font-weight: 600; text-anchor: middle; }
</style></head><body>
<h1>Lighting specification: linear LED and Shelly control</h1>
<p class="meta">Ground floor, for finished ceilings and walls. Based on electrical drawing ΗΛ02, scale 1:50, October 2022. For pricing and for review by the electrical engineer before installation.</p>

<h2>What changes</h2>
<ul>
<li>All ${totalSpots} spots and all ${totalCeiling} ceiling lights on the drawing are replaced by ${sum(added, (c) => c.fixtures.length)} linear LED lines, ${n(sum(suites, (s) => s.metres))} m in total, in all ${rooms.length} spaces.</li>
<li><strong>No new cables in the ceilings or walls.</strong> The profiles are mounted on the ceiling surface. Each new line passes over an existing light point and takes its power there.</li>
<li>Each light has its own small 24 V driver and Shelly controller, in a box at the light point.</li>
<li>The mirror, worktop and island strips on the drawing stay, with the same type of driver and controller.</li>
<li>The ${sum(walls, (c) => c.fixtures.length)} outdoor wall lights stay as 230 V fittings, switched by Shelly relays.</li>
<li>All ${circuits.length} lights work from wall buttons and from the Domus web app over the home Wi-Fi. No cloud account is needed.</li>
</ul>
${table(['Function', 'Recommended product', 'Quantity'], [
  ['Dimming the lines and strips', 'Shelly Plus RGBW PM, “light” profile (4 A per channel, 10 A total, 42 × 37 × 12 mm)', count('Plus RGBW PM')],
  ['Dimming the island strip', 'Shelly Pro RGBWW PM, “light” profile (6 A per channel). The island takes 5 A, too much for one Plus channel', count('Pro RGBWW PM')],
  ['24 V drivers', 'MEAN WELL XLG-75-24, XLG-100-24 and XLG-150-24', `${drivers('XLG-75-24')} + ${drivers('XLG-100-24')} + ${drivers('XLG-150-24')}`],
  ['Outdoor wall lights', 'Shelly 1L Gen4 relay, which needs no neutral wire', count('1L Gen4')],
  ['Wall buttons next to a socket', 'Push buttons with a Shelly i4 Gen4 behind the plate', i4.length],
  ['Other wall buttons', 'Shelly BLU Wall Switch 4, battery powered', blu.length],
])}
<p>Shelly does not appear to sell a 24 V LED power supply, so MEAN WELL supplies the power and Shelly does the dimming.</p>
<p class="note"><strong>Budget: about ${hundred(cost.total)} including VAT and installation</strong>, with a likely range of ${range}. Materials are about ${hundred(cost.materials)} of this. See the Cost page for what is estimated.</p>

<h2 class="page">Proposed layout</h2>
${drawing}
<p class="key"><b style="background:#d9480f"></b>New linear LED<b style="background:#3d7fb8"></b>Linear LED already on the drawing<b class="dot" style="background:#1d2630"></b>Existing light point that feeds the line<b style="background:#5b6b7c"></b>Outdoor wall light</p>
<p class="meta">Schematic, not for setting out. Numbers are circuit numbers without the “A.” prefix. 53.8, 53.9, 55.5, 55.6, 55.7, 56.5, 56.6 and 56.7 are new names for parts of the original circuits, so that each part can be controlled separately. They need no new breaker.</p>

${RENDERS.map(([file, name, text], i) => `<h2 class="page">${i ? '' : 'How it could look: '}${i ? name : name.toLowerCase()}</h2>
<figure class="render"><img src="images/render-${file}.jpg" alt="Computer render of the ${name.toLowerCase()} in the evening with the new linear lights on"><figcaption>${text}${i ? '' : ' <span class="meta">These are computer renders, not photos. Rooms, windows, light positions and furniture layout follow the drawing. Finishes and furniture styles are invented, the 3.10 m ceiling height is taken from the window openings, and brightness is approximate.</span>'}</figcaption></figure>`).join('\n')}

<h2 class="page">Recommended products</h2>
<div class="products">${PRODUCTS.map(([file, name, text]) => `<figure><img src="images/product-${file}.jpg" alt="${name}"><figcaption><strong>${name}</strong>${text()}</figcaption></figure>`).join('')}</div>
<p class="meta" style="margin-top:6mm">Photos: Shelly, LongLife LED, LED24 and toLED. Not to the same scale.</p>

<h2 class="page">Room by room</h2>
<p>Every space on the drawing. Circuit numbers in the button column are without the “A.” prefix.</p>
${table(['Room', 'On the drawing', 'To install (Shelly device)', 'Wall buttons', 'Light level'], roomRows, 'rooms')}
<p>* Measured from the plan. The drawing gives 55.92 m² (ΙΣ.07) for the living space, entrance and kitchen together, and no area for the corridor or the bedroom 2 hall. Light levels are rough averages at full power from the new lines only. Mirror, worktop and island strips add to them.</p>

<h2 class="page">New linear LED</h2>
${table(['Room', 'Remove', 'Install', 'Circuits', 'Length', 'Load', 'Light output', 'Average level'], [
  ...suites.map((s) => [s.r.name, s.old, s.layout, s.list.map((c) => `A.${c.id}`).join(', '), `${n(s.metres)} m`, `${n(s.w)} W`, `${Math.round(s.lumens / 10) * 10} lm`, `about ${Math.round(s.lux / 10) * 10} lx`]),
  { total: ['Total', `${totalSpots} spots, ${totalCeiling} ceiling lights`, '', '', `${n(sum(suites, (s) => s.metres))} m`, `${n(sum(suites, (s) => s.w))} W`, `${Math.round(sum(suites, (s) => s.lumens) / 10) * 10} lm`, ''] },
])}
<p>Light output assumes ${SOURCE_LM_PER_W} lm/W strip and ${DIFFUSER * 100}% through the opal cover. The drawing gives no wattage for the old lights, so a like-for-like comparison is not possible. All lines dim from 1 to 100%.</p>

<h2 class="page">Strip, profile and boxes</h2>
${table(['Item', 'Requirement'], [
  ['Strip, dry rooms, mirrors and worktop', '24 V DC, single colour, 19.9 W/m, at least 1950 lm/m, no visible dots behind the cover'],
  ['Strip, bathrooms, toilets and island', '24 V DC, single colour, 14.4 W/m, at least 1400 lm/m, no visible dots behind the cover'],
  ['Colour', '3000 K, CRI 90 or higher, R9 50 or higher, one production batch per room (3-step MacAdam)'],
  ['Protection', 'IP67 in showers and bathroom 3, IP65 in the other bathrooms, toilets and mirrors, IP44 or better in the laundry and on the worktop and island, IP20 in the other rooms'],
  ['Profile', 'Surface-mounted aluminium with opal cover, screwed or clipped to the ceiling, rated for 20 W/m. Sealed end caps in bathrooms'],
  ['Feeding', 'No strip section longer than 5 m from one feed point. Feed the 8.26 m island strip as two halves'],
  ['Ceiling box', 'Surface-mounted, white, at least 260 × 110 × 60 mm, fixed over the existing light point at the profile. Plastic, so that the Wi-Fi signal gets out. It must open for service. Sealed IP65 in bathrooms and toilets. A linear luminaire with a built-in driver space is an alternative if the Wi-Fi is tested first'],
])}
<div class="boxed">${boxPicture}<div><h3>Inside a ceiling box (render, seen from below, cover off)</h3><ol>${BOX_PARTS.map(([a, b]) => `<li><strong>${a}.</strong> ${b}</li>`).join('')}</ol></div></div>

<h2 class="page">Drivers and Shelly controllers</h2>
<p>The driver, controller and strip are close together, so voltage drop in the 24 V wiring is negligible. Two lines on one unit are joined by a short 24 V cable. In the bathrooms and toilets, pull it through the old spot holes before closing them.</p>
${table(['Unit', 'Location', 'Shelly', 'Driver', 'Channels', 'Load', 'Driver used', 'Current', 'Channel limit'], controllers.map((d) => {
  const list = linear.filter((c) => c.device === d.id).sort((a, b) => a.channel - b.channel);
  const w = sum(list, watts);
  return [`<strong>${d.id}</strong>`, d.location, d.model, d.driver, list.map((c) => `O${c.channel + 1}: A.${c.id}`).join(', '), `${n(w)} W`, `${Math.round((w / DRIVER_W[d.driver]) * 100)}%`, list.map((c) => `${n(watts(c) / 24)} A`).join(' + '), `${RATING[d.model].ch} A`];
}), 'tight')}

<h2 class="page">Wall buttons</h2>
<p>Every switch position on the drawing stays, with push buttons in place of the switches. A short press turns the light on or off. The first step at every switch box is to join the wires so that the light points in the ceiling are always live.</p>
${table(['Position', 'Controls', 'Method'], points.map((p) => [`${room(p.room).name}: ${p.place}${p.new ? ' <strong>(new)</strong>' : ''}`, buttonText(p), [p.by && `Shelly ${p.by}`, p.buttons.some(isWall) && 'Shelly 1L Gen4 for the wall light'].filter(Boolean).join(', ')]))}
<ul>
<li><strong>Shelly i4 Gen4:</strong> fits behind a plate that also has a 230 V socket. It needs a neutral wire, so take both its live and its neutral from that socket’s circuit, never one from each circuit. Its inputs are at mains voltage, so use 230 V rated buttons.</li>
<li><strong>Shelly BLU Wall Switch 4:</strong> used where the plate has no socket, and for the new positions. It sticks or screws to the wall and needs no cable. Pair each one with the nearest i4 Gen4 and close the old switch box with a blank plate.</li>
<li><strong>Shelly 1L Gen4:</strong> goes in the switch box, with the button on its input. Fit the supplied Shelly Bypass at the wall light.</li>
</ul>
<p class="note"><strong>The buttons for the LED lines need the Wi-Fi.</strong> The i4 sends each press over the home network to the controller in the ceiling. The buttons keep working if the internet or the app is down, but not if the router or access point is off. Only the outdoor wall lights work without Wi-Fi. Put the router and access points on a small battery backup (UPS).</p>

<h2 class="page">Installation requirements</h2>
<ul>
<li>A licensed electrician must install and certify the work to ELOT HD 60364, including part 7-701 for bathrooms. Isolate the supply before opening any box.</li>
<li>Before ordering, open one switch box and one light point of each type. Confirm that the cables are as drawn, that there is a neutral and an earth at the light points, and that the boxes have room for an i4 (15 mm deep) behind the buttons.</li>
<li>A plate with an i4 contains two circuits, one for the socket and one for the light. Label it, and isolate both before work.</li>
<li>In the bathrooms and toilets, keep all 230 V parts outside the protection zones and away from the showers. The Shelly controllers are rated for 30 to 70% humidity, so their boxes must be sealed. If the electrician does not accept a box there, place it on the bedroom side, where the switch cable passes.</li>
<li>Confirm that the supplied drivers are certified as SELV before using them for bathroom strips.</li>
<li>Earth the metal driver housings. Keep the boxes below 40 °C, the limit for the Shelly devices.</li>
<li>Protect the circuits with breakers of 16 A at most, and 10 A where a 1L Gen4 is fitted, type B or C. Check the breaker type against the inrush current, 50 A for each driver at 230 V. Circuits A.53, A.55 and A.56 have several drivers each.</li>
<li>The Plus RGBW PM accepts wires up to 1 mm².</li>
<li>Fill and paint the spot holes that the profiles and boxes do not cover, using moisture-resistant board in the bathrooms.</li>
</ul>

<h2>Network and app</h2>
<ul>
<li>${wifi} Shelly devices join the home network on 2.4 GHz Wi-Fi. That is too many for some home routers, so use access points rated for at least 100 devices. The data sockets on the drawing can feed them without new cables. Two or three should cover the house.</li>
<li>Give each device a fixed address in the router, update its firmware and set the same password on all of them.</li>
<li>Set the controllers to the “light” profile before connecting the strips.</li>
<li>In each i4, add an action per button that toggles the light, such as <code>http://admin:password@address/rpc/Light.Toggle?id=0</code>. Test this on the first i4, because Shelly documents passwords in addresses but not for actions specifically.</li>
<li>Run the Domus app on a small computer that stays on, such as a Raspberry Pi. Enter the address of each unit on the Devices page, using the codes in this document. The i4 and BLU buttons are not entered in the app.</li>
</ul>

<div class="keep"><h3>Acceptance checks</h3>
<ol>
<li>Every button controls the right light, with the internet disconnected and the app switched off.</li>
<li>Every light responds in the app, and the app shows changes made at the wall within a few seconds.</li>
<li>Every line dims to its lowest level without visible flicker, by eye and through a phone camera.</li>
<li>After one hour at full power, with the boxes closed, the drivers and controllers are within their temperature limits and still on the Wi-Fi.</li>
<li>After a power cut, the lights return in the agreed state (recommended: off).</li>
</ol></div>

<h2 class="page">Bill of materials and prices</h2>
${table(['Item', 'Quantity', 'Unit price', 'Total', 'Price basis', 'Note'], [
  ...items.map((x) => [x.item, `${x.quantity}${x.unit ? ` ${x.unit}` : ''}`, unitEuro(x.price), euro(x.total), x.listed ? 'Shop price' : 'Estimate', x.note]),
  { total: ['Materials', '', '', euro(cost.materials), '', `${euro(cost.listed)} at shop prices, ${euro(cost.estimated)} estimated`] },
], 'tight')}

<h2 class="page">Cost</h2>
${table(['Work', 'Quantity', 'Hours each', 'Hours', 'Cost'], [
  ...tasks.map((x) => [x.task, x.quantity, x.each, n(x.hours), euro(x.total)]),
  { total: ['Electrician', '', '', n(sum(tasks, (x) => x.hours)), euro(cost.labour)] },
])}
${table(['Summary', 'Cost', 'Basis'], [
  ['Materials', euro(cost.materials), 'From the bill of materials'],
  ['Electrician', euro(cost.labour), `Estimated hours at ${unitEuro(prices.work['hourly rate'])}, from a published Greek starting rate of about €40 with 24% VAT added`],
  ['Fill and paint spot holes', euro(cost.repairs), `Estimate, ${totalSpots} holes at ${euro(prices.work['spot hole repair'])}`],
  ['Electrical certificate', euro(cost.certificate), 'Estimate'],
  ['Contingency', euro(cost.contingency), `${prices.contingency * 100}% of the above`],
  { total: ['Total, VAT included', euro(cost.total), `Likely range ${range}`] },
])}
<ul>
<li>This is a budget, not a quote. “Shop price” is a price seen online on ${prices.checked}, VAT included, without delivery. Everything marked “Estimate” is an assumption to replace with real quotes.</li>
<li>The range allows ${prices.estimateMargin * 100}% either way on everything except the shop prices.</li>
<li>If the mirror, worktop and island strips are already installed and can stay, materials cost about ${hundred(existingSaving)} less.</li>
<li>Strip and profile quantities include 10% waste. Repainting whole ceilings, design fees and problems found behind the walls are not included.</li>
</ul>

<h2 class="page">Confirm before ordering</h2>
<ol>
<li><strong>What is installed.</strong> This assumes the lights, cables and switches were built as on the drawing. Check it on site.</li>
<li><strong>Mirror, worktop and island strips.</strong> If they are already installed, check their voltage and condition. Keep them if they are 24 V, and replace only the driver.</li>
<li><strong>Lengths.</strong> Measured from the drawing. Measure them on site.</li>
<li><strong>Appearance.</strong> Surface profiles and a box at each light point are visible. Approve one sample line before ordering the rest.</li>
<li><strong>Bathroom 3.</strong> Its two lines cross above the shower screen, so the screen must stop below the ceiling.</li>
<li><strong>Colour.</strong> 3000 K is a proposal.</li>
<li><strong>Scope.</strong> Shutters, skylights and towel radiators are not part of this specification. Outdoor and pool lighting is not on this drawing. The legend lists motion and light sensors, but none are placed on the plan.</li>
</ol>

<h2>Sources</h2>
<p>Checked on 25 December 2026. Check current versions and availability when ordering.</p>
<ul>
<li>Shelly: ${[['Plus RGBW PM', 'shelly-plus-rgbw-pm'], ['Pro RGBWW PM', 'shelly-pro-rgbww-pm'], ['1L Gen4', 'shelly-1l-gen4'], ['i4 Gen4', 'shelly-i4-gen4'], ['BLU Wall Switch 4', 'shelly-blu-wall-switch-4']].map(([t, u]) => link(`https://www.shelly.com/blogs/documentation/${u}`, t)).join(', ')}</li>
<li>Shelly prices: ${link('https://www.shelly.com/', 'Shelly Europe store')}. MEAN WELL XLG-75-24-A price: ${link('https://www.longlife-led.de/Mean-Well-XLG-75-24-A-LED-Netzteil-74.4W-24V-3.1A-IP67-Schaltnetzteil-CV/4336', 'LongLife LED')}</li>
<li>Guides for the estimates: ${link('https://www.led24.ee/en/lr01922', 'LED24, 19.2 W/m strip')}, ${link('https://electrologos365.gr/ilektrologikes-ergasies-times/', 'Electrologos365, electrician rates')}</li>
<li>Shelly guides: ${link('https://shelly.guide/en/application-guide/led-strip-control/', 'LED strip control')}, ${link('https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/HTTP', 'passwords in addresses')}</li>
<li>Example photos: ${link('https://www.led24.ee/en/lr01922', 'LED24 strip')}, ${link('https://toled.gr/shop/led-strip-mounting-kit-with-diffuser-surface-20001510mm-v-tac-24296vt/', 'toLED profile')}</li>
<li>MEAN WELL data sheets: ${['75', '100', '150'].map((w) => link(`https://www.meanwell.com/Upload/PDF/XLG-${w}/XLG-${w}-SPEC.PDF`, `XLG-${w}`)).join(', ')}</li>
</ul>
</body></html>`;

const out = path.join(root, 'docs', 'lighting-spec');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(`${out}.html`, html);
console.log(`Wrote ${out}.html`);

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.log('Playwright is not installed, so the PDF was not updated. Open the HTML file and print it to PDF.');
}
if (chromium) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`file://${out}.html`);
  await page.pdf({ path: `${out}.pdf`, preferCSSPageSize: true, printBackground: true });
  await browser.close();
  console.log(`Wrote ${out}.pdf`);
}
