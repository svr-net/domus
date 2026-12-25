// Builds docs/lighting-spec.html and .pdf from config/house.json, so quantities always match the app.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { planSvg } from '../public/plan.js';

const root = path.join(import.meta.dirname, '..');
const house = JSON.parse(fs.readFileSync(path.join(root, 'config/house.json'), 'utf8'));
const { circuits, devices, rooms } = house;

// Design figures. Change these if a different strip, profile or cable is chosen.
const SOURCE_LM_PER_W = 100;
const DIFFUSER = 0.65;
const ROOM_FACTOR = 0.5 * 0.8; // utilisation x maintenance
const CABLE_MM2 = 2.5;
const OHM_PER_M_LOOP = (2 * 0.01851) / CABLE_MM2; // copper at about 30 C
const VERTICAL_ALLOWANCE = 4; // metres of drops and slack per run
const RATING = { 'Pro RGBWW PM': { ch: 6, total: 16 }, 'Plus RGBW PM': { ch: 4, total: 10 } };
const DRIVER_W = { 'HLG-240H-24': 240, 'HLG-100H-24': 96 };

const n = (v, d = 1) => v.toFixed(d);
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const room = (id) => rooms.find((r) => r.id === id);
const linear = circuits.filter((c) => c.kind === 'linear');
const added = linear.filter((c) => c.replacesSpots > 0);
const watts = (c) => c.length * c.wattsPerMetre;
const controllers = devices.filter((d) => d.driver);
const count = (model) => devices.filter((d) => d.model === model).length;
const drivers = (model) => controllers.filter((d) => d.driver === model).length;

function drop(c) {
  const lp = house.plan.enclosures[devices.find((d) => d.id === c.device).location.slice(-3)];
  const far = Math.max(...c.fixtures.flat().map(([x, y]) => Math.abs(x - lp[0]) + Math.abs(y - lp[1])));
  const metres = far * house.plan.metresPerUnit + VERTICAL_ALLOWANCE;
  const amps = watts(c) / 24 / (c.feeds ?? 1);
  return { metres, percent: (metres * amps * OHM_PER_M_LOOP * 100) / 24 };
}

const table = (head, rows, cls = '') =>
  `<table class="${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${r.total ? ' class="total"' : ''}>${(r.total ?? r).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

const suites = [
  ['bath1', '2 lines beside the bath, 2.0 m each; 1 line over the showers, 2.0 m'],
  ['wc1', '1 line across the room, 1.2 m'],
  ['bath2', '2 lines beside the bath, 2.0 m each; 1 line over the showers, 2.0 m'],
  ['wc2', '1 line across the room, 1.5 m'],
  ['bath3', '1 line over the dry area, 1.4 m; 1 line in the shower, 1.2 m'],
].map(([id, layout]) => {
  const list = added.filter((c) => c.room === id);
  const lumens = sum(list, watts) * SOURCE_LM_PER_W * DIFFUSER;
  return { r: room(id), layout, list, spots: sum(list, (c) => c.replacesSpots), metres: sum(list, (c) => c.length), w: sum(list, watts), lumens, lux: (lumens * ROOM_FACTOR) / room(id).area };
});

const buttons = (c) => c.switchPositions || 1;
const lvButtons = sum(linear, buttons);
const lvNew = linear.filter((c) => !c.switchPositions).length;
const mains = circuits.filter((c) => c.kind !== 'linear');
const mainsButtons = sum(mains, (c) => c.switchPositions);
const metresOf = (w, ip) => sum(linear.filter((c) => c.wattsPerMetre === w && (!ip || c.ip === ip)), (c) => c.length);
const metresIn = (kitchen, w) => sum(linear.filter((c) => (c.room === 'kitchen') === kitchen && c.wattsPerMetre === w), (c) => c.length);
const order = (m) => Math.ceil(m * 1.1);

// Proposed average light level, in lux, for rooms lit by 230 V fittings.
const TARGET_LUX = { bed1: 100, bed2: 100, learning: 200, living: 100, kitchen: 100, corridor: 100, hall2: 100, pantry: 100, utility: 200 };

const outlineArea = ({ outline: p }) =>
  (Math.abs(sum(p.map((a, i) => [a, p[(i + 1) % p.length]]), ([a, b]) => a[0] * b[1] - b[0] * a[1])) / 2) * house.plan.metresPerUnit ** 2;
// The drawing gives one area for living space and kitchen together, so those two are measured.
const measured = (r) => !r.area || r.id === 'living';
const areaOf = (r) => (measured(r) ? outlineArea(r) : r.area);
const plural = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;

const roomRows = rooms.map((r) => {
  const list = circuits.filter((c) => c.room === r.id);
  const spots = sum(list, (c) => c.replacesSpots ?? 0);
  const points = (kind) => sum(list.filter((c) => c.kind === kind), (c) => c.fixtures.length);
  const strips = sum(list.filter((c) => c.kind === 'linear' && !added.includes(c)), (c) => c.length);
  const before = [
    spots && plural(spots, 'spot'),
    points('ceiling') && plural(points('ceiling'), 'ceiling light'),
    points('wall') && plural(points('wall'), 'outdoor wall light'),
    strips && `${n(strips, 2)} m of LED strip`,
  ].filter(Boolean);
  const after = list.map((c) => {
    const what = c.kind === 'linear'
      ? `${c.replacesSpots > 0 ? '<strong>new</strong> ' : ''}${n(c.length, 2)} m, ${n(watts(c), 0)} W`
      : `${c.fixtures.length} × 230 V, ${devices.find((d) => d.id === c.device).component === 'light' ? 'dimmed' : 'on/off'}`;
    return `A.${c.id} ${c.name.toLowerCase()}: ${what} (${c.device})`;
  });
  const places = house.switchPoints.filter((p) => p.room === r.id).map((p) => `${p.place[0].toUpperCase()}${p.place.slice(1)}: ${p.circuits.join(', ')}${p.new ? ' (new)' : ''}`);
  const suite = suites.find((s) => s.r.id === r.id);
  const need = TARGET_LUX[r.id] && (TARGET_LUX[r.id] * areaOf(r)) / ROOM_FACTOR;
  const light = suite
    ? `About ${Math.round(suite.lux / 10) * 10} lx from the new lines`
    : `${TARGET_LUX[r.id]} lx: choose ${points('ceiling') > 1 ? 'ceiling lights' : 'a ceiling light'} giving about ${Math.round(need / 100) * 100} lm${points('ceiling') > 1 ? ' in total' : ''}`;
  return [`<strong>${r.name}</strong><br>${r.ref ? `${r.ref}, ` : ''}${n(areaOf(r), measured(r) ? 1 : 2)} m²${measured(r) ? '*' : ''}`, before.join('<br>'), after.join('<br>'), places.join('<br>'), light];
});

const idLabels = circuits
  .map((c) => {
    const f = c.kind === 'linear' ? c.fixtures[0] : c.fixtures;
    let [x, y] = c.kind === 'linear' ? [(f[0][0] + f[1][0]) / 2, (f[0][1] + f[1][1]) / 2] : f[0];
    const vertical = c.kind === 'linear' && f[0][0] === f[1][0];
    const [dx, dy, anchor] = vertical ? (c.id === '53.7' ? [-7, -18, 'end'] : [8, c.id === '53.8' ? -18 : 4, 'start']) : c.kind === 'wall' ? [0, -13, 'middle'] : c.kind === 'ceiling' ? [13, 4, 'start'] : [c.wattsPerMetre === 19.9 && c.id !== '51.2' ? 24 : 0, c.id === '51.2' ? -8 : 15, 'middle'];
    return `<text class="cid${c.replacesSpots > 0 ? ' cnew' : ''}" x="${x + dx}" y="${y + dy}" style="text-anchor:${anchor}">${c.id}</text>`;
  })
  .join('');
const enclosures = Object.entries(house.plan.enclosures)
  .map(([k, [x, y]]) => `<g class="lp"><rect x="${x - 11}" y="${y - 8}" width="22" height="16"/><text x="${x}" y="${y + 4}">${k}</text></g>`)
  .join('');
const drawing = planSvg(house, { extra: idLabels + enclosures });

const link = (href, text) => `<a href="${href}">${text}</a>`;
const totalSpots = sum(suites, (s) => s.spots);
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Lighting specification: linear LED and Shelly control</title>
<style>
@page { size: A4 landscape; margin: 11mm 15mm 11mm; }
body { font: 10.5pt/1.45 "Helvetica Neue", Arial, sans-serif; color: #1d2630; max-width: 267mm; margin: 0 auto; }
@media screen { body { padding: 24px; } }
h1 { font-size: 21pt; line-height: 1.15; margin: 0 0 4pt; font-weight: 600; }
h2 { font-size: 14pt; margin: 20pt 0 6pt; break-after: avoid; font-weight: 600; }
h3 { font-size: 11pt; margin: 12pt 0 3pt; break-after: avoid; }
p, ul, ol { margin: 0 0 7pt; max-width: 190mm; } li { margin-bottom: 3pt; }
.meta { color: #566372; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 9.5pt; font-variant-numeric: tabular-nums; }
th { text-align: left; font-weight: 600; border-bottom: 1.2pt solid #1d2630; vertical-align: bottom; }
th, td { padding: 2.5pt 8pt 2.5pt 0; } td { border-bottom: .5pt solid #c9d1d9; vertical-align: top; }
.keep { break-inside: avoid; } tr { break-inside: avoid; } thead { display: table-header-group; } .total td { font-weight: 600; border-bottom: 0; }
.note { background: #fff3dc; padding: 8pt 11pt; max-width: none; border-radius: 3pt; }
.rooms td:first-child { white-space: nowrap; } .rooms th:nth-child(2) { width: 15%; } .rooms th:nth-child(5) { width: 17%; }
.page { break-before: page; }
.plan { width: 100%; display: block; } .plan polygon { fill: #f7f8f9; stroke: #8a97a5; stroke-width: 1.5; } .plan .patio { fill: #e2ecdf; stroke: none; }
.light { fill: none; stroke: #5b6b7c; stroke-width: 2; } .light.linear { stroke: #3d7fb8; stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; } .light.linear.new { stroke: #d9480f; }
.plan .room text { font-size: 11px; fill: #6b7885; text-anchor: middle; } .plan .cid { font-size: 12px; fill: #1d2630; } .plan .cnew { fill: #b83a08; font-weight: 700; }
.lp rect { fill: #1d2630; } .lp text { fill: #fff; font-size: 10px; text-anchor: middle; }
.key { max-width: none; } .key b { display: inline-block; width: 18pt; height: 4pt; border-radius: 2pt; vertical-align: middle; margin: 0 4pt 0 14pt; } .key b:first-child { margin-left: 0; }
a { color: #1d5f96; }
</style></head><body>
<h1>Lighting specification: linear LED and Shelly control</h1>
<p class="meta">Ground floor. Based on electrical drawing ΗΛ02, scale 1:50, October 2022. For pricing and for review by the electrical engineer before installation.</p>

<h2>What changes</h2>
<ul>
<li>The specification covers all ${rooms.length} spaces on the ground floor plan, listed room by room.</li>
<li>All ${totalSpots} recessed spots on the drawing are removed. They are only in the three bathrooms and two toilets.</li>
<li>${sum(added, (c) => c.fixtures.length)} linear LED runs replace them, ${n(sum(suites, (s) => s.metres))} m in total, in recessed aluminium profiles with opal covers.</li>
<li>The linear LEDs already on the drawing (mirrors, worktop and island) stay, and move to the same 24 V system.</li>
<li>The ${sum(mains, (c) => c.fixtures.length)} ceiling and wall light points stay where they are and get Shelly dimmers or relays.</li>
<li>All ${circuits.length} circuits work from wall buttons and from the Domus web app over the home Wi-Fi. No cloud account is needed.</li>
</ul>
<p class="note"><strong>Shelly does not appear to sell a 24 V LED power supply.</strong> In this specification the “driver” is therefore two parts: a fixed 24 V MEAN WELL HLG power supply, and a Shelly controller after it that does the dimming. Shelly recommends this arrangement for LED strip, rather than a mains dimmer in front of a dimmable driver.</p>
${table(['Function', 'Recommended product', 'Quantity'], [
  ['Dimming, suites 1 and 2 and kitchen', 'Shelly Pro RGBWW PM, “light” profile (5 channels, 6 A each, 16 A total)', count('Pro RGBWW PM')],
  ['Dimming, bathroom 3', 'Shelly Plus RGBW PM, “light” profile (4 channels, 4 A each, 10 A total)', count('Plus RGBW PM')],
  ['24 V power', 'MEAN WELL HLG-240H-24 (240 W) and HLG-100H-24 (96 W)', `${drivers('HLG-240H-24')} + ${drivers('HLG-100H-24')}`],
  ['Dimming, 230 V ceiling lights', 'Shelly Dimmer Gen4', count('Dimmer Gen4')],
  ['Switching, 230 V lights', 'Shelly 1PM Gen4 and Shelly 2PM Gen4', `${count('1PM Gen4')} + ${count('2PM Gen4')}`],
  ['Wall switches', 'Momentary push buttons in the chosen switch range, wired to the Shelly inputs', `${lvButtons + mainsButtons} gangs`],
])}

<h2 class="page">Proposed layout</h2>
${drawing}
<p class="key"><b style="background:#d9480f"></b>New linear LED replacing spots<b style="background:#3d7fb8"></b>Linear LED already on the drawing<b style="background:#5b6b7c"></b>Ceiling light (circle) or wall light (half circle)<b style="background:#1d2630"></b>LP1, LP2: enclosures for drivers and controllers</p>
<p class="meta">Schematic, not for setting out. Numbers are circuit numbers without the “A.” prefix. 55.5, 55.6, 56.5, 56.6, 53.7 and 53.8 are new: they split the original bathroom circuits so each area dims separately.</p>

<h2 class="page">Room by room</h2>
<p>Every space on the drawing. Circuit numbers in the button column are without the “A.” prefix.</p>
${table(['Room', 'On the drawing', 'To install (Shelly device)', 'Wall buttons', 'Light level'], roomRows, 'rooms')}
<p>* Measured from the plan. The drawing gives 55.92 m² (ΙΣ.07) for the living space, entrance and kitchen together, and no area for the corridor or the bedroom 2 hall. The light levels are proposals for general lighting, using the same rough estimate as the bathrooms. A bedroom with one ceiling light needs a bright fitting or extra lamps to reach its level. The kitchen figure leaves out the worktop and island strips, which add to it.</p>

<h2 class="page">Spot replacement</h2>
<p>Only these five rooms have spots on the drawing.</p>
${table(['Room', 'Remove', 'Install', 'Circuits', 'Length', 'Load', 'Light output', 'Average level'], [
  ...suites.map((s) => [`${s.r.name} (${s.r.ref})`, `${s.spots} spots`, s.layout, s.list.map((c) => `A.${c.id}`).join(', '), `${n(s.metres)} m`, `${n(s.w)} W`, `${Math.round(s.lumens / 10) * 10} lm`, `about ${Math.round(s.lux / 10) * 10} lx`]),
  { total: ['Total', `${totalSpots} spots`, '', '', `${n(sum(suites, (s) => s.metres))} m`, `${n(sum(suites, (s) => s.w))} W`, `${Math.round(sum(suites, (s) => s.lumens) / 10) * 10} lm`, ''] },
])}
<p>Light output assumes ${SOURCE_LM_PER_W} lm/W strip and ${DIFFUSER * 100}% through the opal cover. Average level is a rough estimate at full power without the mirror strips. The drawing gives no wattage for the spots, so a like-for-like comparison is not possible. All runs dim from 1 to 100%.</p>

<h2>Strip and profile</h2>
${table(['Item', 'Requirement'], [
  ['Strip, ceiling lines and island', '24 V DC, single colour, 14.4 W/m, at least 1400 lm/m, no visible dots behind the cover'],
  ['Strip, mirrors and worktop', '24 V DC, single colour, 19.9 W/m as on the drawing'],
  ['Colour', '3000 K, CRI 90 or higher, R9 50 or higher, one production batch per room (3-step MacAdam)'],
  ['Protection', 'IP67 in showers, IP65 in the rest of the bathrooms and toilets, IP44 or better in the kitchen'],
  ['Profile', 'Recessed, trimless or thin flange, aluminium with opal cover. Full-length aluminium contact for cooling, sealed end caps in bathrooms'],
  ['Feeding', 'No strip section longer than 5 m from one feed point. Feed the 8.26 m island strip as two halves, each with its own cable'],
], 'two')}

<h2 class="page">Drivers and Shelly controllers</h2>
<p>LP1 is in the laundry and LP2 is in the pantry. Both are dry rooms next to the bathrooms they feed. Do not put controllers in the bathrooms: Shelly rates these controllers for 30 to 70% humidity and up to 40 °C.</p>
${table(['Controller', 'Location', 'Supply from', 'Driver', 'Load', 'Driver used', 'Current', 'Controller limit'], controllers.map((d) => {
  const w = sum(linear.filter((c) => c.device === d.id), watts);
  return [`<strong>${d.id}</strong> Shelly ${d.model}`, d.location.replace(' enclosure', ','), `A.${linear.find((c) => c.device === d.id).id.split('.')[0]}`, d.driver, `${n(w)} W`, `${Math.round((w / DRIVER_W[d.driver]) * 100)}%`, `${n(w / 24)} A`, `${RATING[d.model].total} A`];
}))}
<h3>Channel schedule</h3>
${table(['Output', 'Circuit', 'Light', 'Length', 'Load', 'Current', 'Channel limit', 'Cable run', 'Voltage drop'], controllers.flatMap((d) => linear.filter((c) => c.device === d.id).sort((a, b) => a.channel - b.channel).map((c) => {
  const { metres, percent } = drop(c);
  return [`${d.id} O${c.channel + 1}`, `A.${c.id}`, `${room(c.room).name}: ${c.name.toLowerCase()}`, `${n(c.length, 2)} m`, `${n(watts(c))} W`, `${n(watts(c) / 24, 2)} A`, `${RATING[d.model].ch} A`, `${n(metres, 0)} m${c.feeds ? ` × ${c.feeds}` : ''}`, `${n(percent)}%`];
})))}
<p>Voltage drop uses 2 × ${CABLE_MM2} mm² copper and cable lengths estimated from the plan plus ${VERTICAL_ALLOWANCE} m per run. Keep it under 3%. Outputs not listed are spare.</p>

<h2 class="page">All lighting circuits</h2>
${table(['Circuit', 'Room', 'Light', 'Fixtures', 'Controlled by', 'Dimming', 'Button gangs'], circuits.map((c) => {
  const d = devices.find((x) => x.id === c.device);
  return [`A.${c.id}`, room(c.room).name, c.name, c.kind === 'linear' ? `${n(c.length, 2)} m strip` : `${c.fixtures.length} ${c.kind}`, `${d.id} (${d.model})`, d.component === 'light' ? 'Yes' : 'On/off', c.switchPositions || '1 new'];
}))}
<p>The 230 V dimmers need dimmable lamps, 200 W at most per dimmer. If a chosen ceiling fitting is not dimmable, replace its dimmer with a 1PM Gen4 and change the device in the app’s configuration file.</p>

<h2>Wall switches</h2>
<p>Keep every switch position on the drawing, but fit momentary push buttons instead of the single and two-way switches. A short press turns the light on or off, and holding it dims. Several buttons for one light are wired in parallel, so two-way wiring is no longer needed.</p>
${table(['Type', 'Gangs', 'Wiring'], [
  ['24 V circuits (strips)', `${lvButtons}, of which ${lvNew} are new`, 'To inputs SW1 to SW5 on the Pro or I1 to I4 on the Plus, as in the Shelly wiring diagram. Extra-low voltage: use separate cable and a separate back box, never shared with 230 V'],
  ['230 V circuits', String(mainsButtons), 'To the S or SW input of the Dimmer, 1PM or 2PM. These inputs are at mains voltage, so use 230 V rated buttons and cable'],
  ['Optional, no cable', 'As wanted', 'Shelly BLU Wall Switch 4: four battery buttons over Bluetooth, for example at a bedside. A nearby Shelly must act as the Bluetooth receiver'],
])}
<p>The buttons are wired to the controllers, so they keep working if the Wi-Fi or the app server is down.</p>
<p>The new buttons are for the three shower lines, the two toilets and the bathroom 3 mirror. If separate extra-low-voltage boxes are not possible, use a Shelly i4 Gen4 behind the 230 V plate. It sends commands over Wi-Fi, so those buttons stop working when the Wi-Fi is down.</p>

<h2>Installation requirements</h2>
<ul>
<li>A licensed electrician must install and certify the work to ELOT HD 60364, including part 7-701 for bathrooms. Isolate the supply before opening any box.</li>
<li>The drivers, controllers and all 230 V parts stay outside the bathroom zones. Confirm that the supplied driver is certified as SELV before using it for the bathroom strips.</li>
<li>Keep the drivers permanently powered. No wall switch may cut power to a driver or a Shelly.</li>
<li>Protect each Shelly as its manual requires, with a 16 A breaker at most, type B or C. Check the breaker type against the driver’s inrush current: 75 A for the HLG-240H and 60 A for the HLG-100H, at 230 V.</li>
<li>Earth the metal driver housings (class I). Leave access and ventilation, and check that LP1 and LP2 stay below 40 °C in summer. The laundry also holds the water heater and the inverter.</li>
<li>The Pro accepts cable up to 2.5 mm² and the Plus up to 1 mm². Use DIN terminal blocks to split and step down cables.</li>
<li>Bring a neutral to every dimmer, relay and i4. The Dimmer Gen4 can run without one only above 20 W.</li>
<li>Do not feed the strips through a mains dimmer.</li>
</ul>

<h2>Network and app</h2>
<ul>
<li>${devices.length} Shelly devices join the home network on 2.4 GHz Wi-Fi. Check for a good signal at LP1, LP2 and every wall box before closing the ceilings. The Pro controllers can also use an Ethernet cable, which is better if one can be run.</li>
<li>Give each device a fixed address in the router, update its firmware and set a password. Use the same password on all of them.</li>
<li>Set the RGBWW and RGBW controllers to the “light” profile before connecting the strips.</li>
<li>Run the Domus app on a small computer that stays on, such as a Raspberry Pi. Enter each address on the Devices page, using the codes in this document.</li>
</ul>

<h3>Acceptance checks</h3>
<ol class="keep">
<li>Every button turns its own light on, off, up and down with the Wi-Fi switched off.</li>
<li>Every circuit responds in the app, and the app shows changes made at the wall within a few seconds.</li>
<li>Every strip dims to its lowest level without visible flicker, by eye and through a phone camera.</li>
<li>Voltage at the far end of each strip is at least 23.3 V at full power.</li>
<li>After one hour at full power, the drivers and controllers are within their temperature limits.</li>
<li>After a power cut, the lights return in the agreed state (recommended: off).</li>
</ol>

<h2 class="page">Bill of materials</h2>
${table(['Item', 'Quantity', 'Note'], [
  ['Shelly Pro RGBWW PM', count('Pro RGBWW PM'), 'LC1, LC2, LC4'],
  ['Shelly Plus RGBW PM', count('Plus RGBW PM'), 'LC3'],
  ['Shelly Dimmer Gen4', count('Dimmer Gen4'), 'Indoor 230 V ceiling lights'],
  ['Shelly 1PM Gen4', count('1PM Gen4'), 'Terrace wall lights and pantry'],
  ['Shelly 2PM Gen4', count('2PM Gen4'), 'Laundry ceiling and back door lights'],
  ['MEAN WELL HLG-240H-24', drivers('HLG-240H-24'), '24 V, 10 A'],
  ['MEAN WELL HLG-100H-24', drivers('HLG-100H-24'), '24 V, 4 A'],
  ['LED strip 14.4 W/m, IP67', `${order(metresOf(14.4, 'IP67'))} m`, `Showers, ${n(metresOf(14.4, 'IP67'))} m net`],
  ['LED strip 14.4 W/m, IP65', `${order(metresOf(14.4, 'IP65'))} m`, `Bathrooms and toilets, ${n(metresOf(14.4, 'IP65'))} m net`],
  ['LED strip 14.4 W/m, IP44 or better', `${order(metresIn(true, 14.4))} m`, `Island, ${n(metresIn(true, 14.4), 2)} m net`],
  ['LED strip 19.9 W/m, IP65', `${order(metresIn(false, 19.9))} m`, `Mirrors, ${n(metresIn(false, 19.9), 2)} m net`],
  ['LED strip 19.9 W/m, IP44 or better', `${order(metresIn(true, 19.9))} m`, `Worktop, ${n(metresIn(true, 19.9), 2)} m net`],
  ['Recessed profile with opal cover', `${order(sum(added, (c) => c.length))} m`, `New ceiling lines, ${n(sum(added, (c) => c.length))} m net, plus ${sum(added, (c) => c.fixtures.length) * 2} end caps`],
  ['Profile for mirrors, worktop and island', `${order(sum(linear.filter((c) => !c.replacesSpots), (c) => c.length))} m`, 'Type depends on the joinery'],
  ['Push button gangs, extra-low voltage', lvButtons, 'In separate back boxes'],
  ['Push button gangs, 230 V', mainsButtons, 'In the chosen switch range'],
  ['Ventilated enclosure with DIN rail and terminal blocks', 2, 'LP1 and LP2. The HLG drivers mount on a backplate, not on the rail'],
  ['Cable 2 × 2.5 mm², 24 V circuits', `${Math.ceil(sum(linear, (c) => drop(c).metres * (c.feeds ?? 1)) / 10) * 10} m`, 'Estimate. Allow more for pairs of lines wired separately'],
  ['Raspberry Pi or similar', 1, 'Runs the Domus app'],
])}
<p>Strip and profile quantities include 10% waste. Prices are not included.</p>

<h2>Confirm before ordering</h2>
<ol>
<li><strong>Construction stage.</strong> This assumes the ceilings are open. If they are closed, the old spot holes need repair, and cable routes to LP1 and LP2 must be found.</li>
<li><strong>Lengths.</strong> The mirror, worktop and island lengths were measured from the drawing. Measure them on site.</li>
<li><strong>Island strip.</strong> The drawing shows it around the whole island (8.26 m) but not whether it is under the worktop or at the plinth. This decides the profile and the protection rating.</li>
<li><strong>Colour.</strong> 3000 K is a proposal. Tunable white is possible, but uses two channels per zone, so it needs more controllers.</li>
<li><strong>Ceiling void.</strong> Check the depth for the profiles, and that the lines clear the skylights and structure.</li>
<li><strong>Room for LP1 and LP2.</strong> Agree the exact positions in the laundry and pantry.</li>
<li><strong>Sensors.</strong> The legend lists motion and light sensors, but none are placed on the plan, so none are included.</li>
<li><strong>Scope.</strong> Shutters, skylights and towel radiators are not part of this specification. Outdoor and pool lighting is not on this drawing.</li>
</ol>

<h2>Sources</h2>
<p>Checked on 25 December 2026. Check current versions and availability when ordering.</p>
<ul>
<li>Shelly: ${[['Pro RGBWW PM', 'shelly-pro-rgbww-pm'], ['Plus RGBW PM', 'shelly-plus-rgbw-pm'], ['Dimmer Gen4', 'shelly-dimmer-gen4'], ['1PM Gen4', 'shelly-1pm-gen4'], ['2PM Gen4', 'shelly-2pm-gen4'], ['i4 Gen4', 'shelly-i4-gen4'], ['BLU Wall Switch 4', 'shelly-blu-wall-switch-4']].map(([t, u]) => link(`https://www.shelly.com/blogs/documentation/${u}`, t)).join(', ')}</li>
<li>Shelly application guide: ${link('https://shelly.guide/en/application-guide/led-strip-control/', 'LED strip control')}</li>
<li>MEAN WELL data sheets: ${link('https://www.meanwell.com/Upload/PDF/HLG-240H/HLG-240H-spec.pdf', 'HLG-240H')}, ${link('https://www.meanwell.com/Upload/PDF/HLG-100H/HLG-100H-spec.pdf', 'HLG-100H')}</li>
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
