// Builds docs/entrance-path.html and .pdf from config/entrance.json: path, planters, plants and solar lamps on the entrance side.
import fs from 'node:fs';
import path from 'node:path';
import { STYLE, euro, link, publish, table } from './page.js';

const { checked, contingency, sections, screen, planter, path: paving, yards, house, start, versions } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', 'entrance.json'), 'utf8'));
const sum = (list) => list.reduce((a, b) => a + b, 0);
const hundred = (v) => euro(Math.round(v / 100) * 100);
const groupSum = ([, rows]) => sum(rows.map(([, count, price]) => count * price));
const net = (v) => sum(v.groups.map(groupSum));
const total = (v) => net(v) * (1 + contingency);
const part = (v, name) => groupSum(v.groups.find(([n]) => n === name));
const { drawn, lean } = versions;
const area = paving.front + sum(paving.ends);
const wide = sections * screen[0];
const rate = (v, i) => v.groups.find(([n]) => n === 'Paving')[1][i][2];
const [glued, washed, comb] = [rate(drawn, 0), rate(lean, 0), rate(lean, 1)];
const cover = (v) => net(v) - part(v, 'Paving');

// Plan in metres, with the pool side up. Taken from the SketchUp model.
const Y = (y) => (12.6 - y).toFixed(2);
const box = (x0, x1, y0, y1, cls) => `<rect class="${cls}" x="${x0}" y="${Y(y1)}" width="${(x1 - x0).toFixed(2)}" height="${(y1 - y0).toFixed(2)}"/>`;
const [hx0, hx1, front, back] = house;
const plan = `<svg class="plan ground" viewBox="-15 -0.4 69 17" role="img" aria-label="Plan of the paving, planters and lamps on the entrance side">
${box(yards[0][0], yards[1][1], -1.23, front, 'pebble')}${yards.map(([a, b]) => box(a, b, front, 11.9, 'pebble')).join('')}
${box(hx0, hx1, back, 12.6, 'block')}${box(yards[0][1], yards[1][0], front, back, 'block')}
${Array.from({ length: sections }, (_, i) => box(start + i * screen[0] + 0.03, start + (i + 1) * screen[0] - 0.03, -1.53, -1.23, 'tub') + `<circle class="lamp" cx="${(start + (i + 0.5) * screen[0]).toFixed(2)}" cy="${Y(-1.38)}" r="0.16"/>`).join('')}
<path class="screen" d="M${start} ${Y(-1.6)} H${(start + wide).toFixed(2)}"/>
<path class="dim" d="M18.8 ${Y(-1.23)} V${Y(front)} M18.6 ${Y(-1.23)} h.4 M18.6 ${Y(front)} h.4 M${start} ${Y(-2.5)} H${(start + wide).toFixed(2)} M${start} ${Y(-2.3)} v.4 M${(start + wide).toFixed(2)} ${Y(-2.3)} v.4"/>
<text x="18.8" y="${Y(7.6)}">House</text><text x="-5.2" y="${Y(7)}">${paving.ends[0]} m²</text><text x="43.4" y="${Y(7)}">${paving.ends[1]} m²</text><text x="9" y="${Y(0.45)}">Path, ${paving.front} m²</text><text x="20.9" y="${Y(0.45)}">${paving.width.toFixed(1)} m</text><text x="22" y="${Y(-3.6)}">${sections} sections, ${wide.toFixed(0)} m</text>
</svg>`;

const PLANTS = [
  ['Rosemary', '<i>Salvia rosmarinus</i>', 'Upright or trailing, evergreen. The safest choice for a narrow box'],
  ['Greek sage', '<i>Salvia fruticosa</i>', 'Grey evergreen leaves. Cut back once a year'],
  ['Pink savory', '<i>Satureja thymbra</i>', 'Low, strong smell'],
  ['Cretan oregano', '<i>Origanum onites</i>', 'Also for the kitchen'],
  ['Dittany', '<i>Origanum dictamnus</i>', 'Grows wild only on Crete. Hangs over the edge'],
  ['French lavender', '<i>Lavandula stoechas</i>', 'The wild lavender of the region, in place of the English lavender in the model'],
];
const costRows = (v) => [
  ...v.groups.flatMap((g) => [...g[1].map(([item, count, price, note]) => [item, count, `€${price.toFixed(2)}`, euro(count * price), note]), [`<strong>${g[0]}</strong>`, '', '', `<strong>${euro(groupSum(g))}</strong>`, '']]),
  [`Reserve, ${Math.round(contingency * 100)}%`, '', '', euro(net(v) * contingency), ''],
];

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Entrance path and planters</title><style>${STYLE}
.plan.ground .pebble { fill: #d5dade; stroke: none; } .plan.ground .block { fill: #fbfaf6; stroke: #8a97a5; stroke-width: .08; } .plan.ground .tub { fill: #cfdccb; stroke: #1d2630; stroke-width: .05; } .plan.ground .lamp { fill: #d9480f; stroke: none; } .plan.ground .screen { stroke: #1d2630; stroke-width: .18; } .plan.ground .dim { fill: none; stroke: #566372; stroke-width: .06; } .plan.ground text { font-size: 1.05px; fill: #1d2630; text-anchor: middle; }
</style></head><body>
<h1>Entrance path and planters</h1>
<p class="meta">Path, planters with screens, plants and solar lamps on the side of the entrance and laundry. Quantities are measured in the SketchUp model of December 2026. Prices are first estimates, for comparing and for asking quotes.</p>

<h2>The cost in short</h2>
${table(['', drawn.name, lean.name], [
  ['Cover for the bare rock, planters, plants and lamps', `${hundred(cover(drawn))}: laser-cut screens`, `${hundred(cover(lean))}: climbing plants on mesh, same planters and lamps`],
  [`Paving, ${area} m²`, `${hundred(part(drawn, 'Paving'))}: small pebbles glued with resin`, `${hundred(part(lean, 'Paving'))}: washed pebble concrete at the house, pebbles in a honeycomb at both ends`],
  [`Reserve, ${Math.round(contingency * 100)}%`, hundred(net(drawn) * contingency), hundred(net(lean) * contingency)],
  { total: ['Together, VAT included', `about ${hundred(total(drawn))}`, `about ${hundred(total(lean))}`] },
])}
<p class="note"><strong>Glued pebbles are the dearest paving here, not the cheapest.</strong> The model paves ${area} m², because it also covers both ends of the house. At about €${glued} per m², that is ${hundred(part(drawn, 'Paving'))}. Pebbles washed out of the surface of a concrete slab look almost the same for about €${washed}, and pebbles in a plastic honeycomb cost about €${comb}.</p>
<p style="max-width:none"><strong>Our advice: take the cheaper version, and keep a few laser-cut screens</strong> where you see them most, opposite the entrance. Each section costs about ${euro(Math.round((420 + 90 + 1.5 * 49.6) / 10) * 10)} fitted, without its planter. The likely range of both totals is 25% lower to 35% higher until you have local quotes.</p>

<h2 class="page">What the model has</h2>
${plan}
<p class="key"><b style="background:#d5dade"></b>Pebble paving<b style="background:#cfdccb"></b>Planter<b style="background:#1d2630"></b>Screen in front of the rock<b class="dot" style="background:#d9480f"></b>Solar lamp</p>
${table(['Part', 'Quantity', 'Size in the model'], [
  ['Screens with a leaf pattern', sections, `${screen[0]} × ${screen[1].toFixed(2)} m each, ${Math.round(wide * screen[1])} m² in all`],
  ['Planters in front of them', sections, `${planter[0].toFixed(2)} × ${planter[1].toFixed(2)} m, ${planter[2]} m high`],
  ['Lamps in the planters', sections, 'One in each planter, about 60 cm high. No cables'],
  ['Pebble paving', `${area} m²`, `${paving.front} m² in front of the house, on a path ${paving.width.toFixed(1)} m wide, and ${paving.ends[0]} and ${paving.ends[1]} m² at the ends`],
  ['Plants', 'Agave and lavender', 'In turn along the planters'],
], 'tight')}

<h2 class="page">How it could look in the evening</h2>
<figure class="render"><img src="images/render-front.jpg" alt="Computer render of the entrance path in the evening"><figcaption>Path, screens and planters as in the SketchUp model, with the wall lamps from the lighting specification. The solar lamps add only a faint glow. A computer render, not a photo.</figcaption></figure>

<h2 class="page">Paving: the choices</h2>
${table(['Paving', 'About, fitted', `All ${area} m²`, 'Good', 'Watch out'], [
  ['Small pebbles glued with resin', `€${glued} per m²`, hundred(area * glued), 'Smooth, clean, no loose stones', 'Needs a sound concrete base and a dry week. Use a resin made for outdoors: epoxy is not suitable outside'],
  ['<strong>Washed pebble concrete</strong>', `€${washed} per m²`, hundred(area * washed), 'Almost the same look. Hard-wearing, carries cars, easy to sweep', 'Needs joints about every 4 m, and a slope away from the house'],
  ['<strong>Pebbles in a plastic honeycomb</strong>', `€${comb} per m²`, hundred(area * comb), 'Rain sinks in. Easy to repair. Carries cars on a good base', 'A few stones come loose, and weeds need removing'],
  ['Loose crushed stone', '€15 per m²', hundred(area * 15), 'Cheapest', 'Moves under wheels and shoes, and is carried into the house'],
])}
<p style="max-width:none"><strong>Suggested:</strong> washed concrete on the ${paving.front} m² in front of the house, where you walk with shoes, shopping and laundry, and the honeycomb at both ends, where cars stand. If you do not need all of the ends paved, each 100 m² less saves about ${euro(comb * 100)}, or ${euro(glued * 100)} with glued pebbles.</p>
<ul class="tight">
<li><strong>Water first.</strong> Rain runs down the rock onto the path. Put a drain channel along the foot of the planters before any paving. It is not in this cost.</li>
<li><strong>Pipes and cables first:</strong> conduits under the path for the gate, watering and any later lights.</li>
</ul>

<h2 class="page">Covering the bare rock</h2>
${table(['Cover', 'About, fitted, with planters and lamps', 'Good', 'Watch out'], [
  ['Laser-cut screens, as drawn', hundred(cover(drawn)), 'Finished on the first day. Looks good with light', 'Most expensive. At 2.50 m high they catch the wind, so the posts and anchors need an engineer. Near the sea, steel must be galvanised before painting'],
  ['<strong>Climbing plants on mesh fixed to the rock</strong>', hundred(cover(lean)), 'About half the price. Cooler and greener. No narrow gap behind it', 'Takes two to three years to close. Needs drip watering in summer'],
  ['Trailing rosemary planted along the top edge', 'about €2,500', 'Very cheap, hangs down over the rock', 'Covers about the upper metre. Needs soil and access at the top'],
])}
<ul>
<li><strong>Have the rock checked first.</strong> An engineer should look for loose stones and say if it needs a net or bolts. This is not in the cost.</li>
<li><strong>Solar lamps</strong> give a soft glow, not enough to light the path. The wall lamps in the lighting specification do that. The house shades the planters for part of the day: we calculate about 4.5 hours of direct sun in December, in clear weather, and nearly 6 in March. Choose lamps with a battery that can be replaced.</li>
</ul>

<h2 class="page">Plants, mosquitoes, snakes and spiders</h2>
<div class="cols"><div>
<h3>Suggested plants</h3>
${table(['Plant', 'Name for the nursery', 'Notes'], PLANTS, 'tight')}
<p class="meta">All suit dry, sunny places, and grow in Greece. Ask a nursery on Crete to confirm them for a box 30 cm wide with some shade.</p>
<p><strong>Leave out the agave.</strong> It comes from Mexico, and its hard, sharp points would stand beside a path. It also outgrows a 30 cm box.</p>
</div><div>
<h3>What really keeps animals away</h3>
<ul>
<li><strong>Plants alone do not.</strong> University advisers in the USA found no field study in which living plants kept mosquitoes out of a garden, and no evidence that any plant keeps snakes away. Strong-smelling herbs do no harm, but do not rely on them.</li>
<li><strong>Mosquitoes need standing water.</strong> Use drip watering, drain holes and no saucers, and drain the foot of the rock.</li>
<li><strong>Snakes and spiders look for gaps.</strong> The space between screens and rock is an ideal hiding place. Close every opening larger than 6 mm with fine metal mesh. Keep plants off the ground, and stones and wood away from the wall.</li>
<li><strong>Light attracts insects, and insects attract spiders.</strong> Choose warm white lamps, 2700 K or less.</li>
<li><strong>The snakes of Crete are considered harmless to people,</strong> including the cat snake, the only one with venom.</li>
<li><strong>Bees like all of these herbs</strong> when they flower. If someone is allergic, cut the flowers.</li>
</ul></div></div>

<h2 class="page">Cost as drawn</h2>
${table(['Item', 'Quantity', 'Price each', 'Cost', 'Note'], [...costRows(drawn), { total: ['Total, VAT included', '', '', euro(total(drawn)), ''] }], 'tight')}
<h2 class="page">Cost of the cheaper version</h2>
${table(['Item', 'Quantity', 'Price each', 'Cost', 'Note'], [...costRows(lean), { total: ['Total of the cheaper version, VAT included', '', '', euro(total(lean)), ''] }], 'tight')}
<p class="meta">All prices are estimates. Not included in either version: drain channel, checking and securing the rock, digging and removing soil, the gate, and the trees and paving on the upper level.</p>

<h2 class="page">To confirm</h2>
<ol>
<li><strong>How much to pave.</strong> The model paves all ${area} m². Is that what you want at both ends?</li>
<li><strong>The rock.</strong> Its real height and shape. The model shows a straight wall of 2.50 m. Where the rock is lower, lower screens or less mesh will do.</li>
<li><strong>The width.</strong> The path, planters and screens need about 4.35 m from the house. The drone photo suggests 4 to 5 m to the foot of the rock, so measure it at several points.</li>
<li><strong>Two or three local quotes</strong> for washed pebble concrete, glued pebbles and laser-cut screens. Ask for a sample of 1 m².</li>
<li><strong>Tests of the soil under the paving</strong> where cars stand.</li>
</ol>
<h2>Sources</h2>
<p>Checked on ${checked}, mostly read as search summaries, so check them before relying on them. The paving prices are from other countries. We found no published prices for Crete.</p>
<ul class="tight">
<li>Glued pebbles: ${link('https://hausjournal.net/steinteppich-kosten', '€120 to €250 per m² fitted in Germany, and no epoxy outdoors')}, ${link('https://www.hornbach.at/p/steinteppich-set-ravello-grob-8-10-mm-1-m2-grau/7921602/', 'material set for 1 m²')}</li>
<li>Washed pebble concrete: ${link('https://blog.trustup.be/fr/prix-beton-desactive-m2/', '€50 to €120 per m² fitted in Belgium')}</li>
<li>Honeycomb: ${link('https://www.hornbach.de/p/kieswabe-76-4x117-6x3-2-cm-grau/6236059/', 'about €17 per m² for the plastic')}, ${link('https://www.bauhaus.info/produkte/aco-self-stabilisierungsmatte-kieswabe-eco/p/28140324', 'base for cars and stone size')}</li>
<li>Screens: ${link('https://www.hornbach.de/c/garten/gartenzaeune-sichtschutz/metallzaeune/metallsichtschutz/S25267', 'leaf-pattern panel, 90 × 180 cm, €139')}. Solar lamps: ${link('https://ledkia.com/uk/buy-led-solar-lights/74659-15w-praslin-solar-led-outdoor-bollard-60cm.html', 'example, 60 cm')}. Pebbles: ${link('https://www.skroutz.gr/s/53757836/Pebbles-1200kg-203472694.html', 'Greek price')}</li>
<li>Mosquitoes: ${link('https://hgic.clemson.edu/can-plants-repel-problematic-insects/', 'Clemson University')}, ${link('https://extension.msstate.edu/blog/can-fragrant-plants-help-repel-insects', 'Mississippi State University')}. Snakes: ${link('https://gardenerspath.com/how-to/animals-and-wildlife/plants-repel-snakes/', 'review of plants')}, ${link('https://www.maine.gov/DACF/php/gotpests/othercritters/factsheets/snakes-ICWDM.pdf', 'closing gaps')}, ${link('https://cretanbeaches.com/en/fauna-and-animal-species/reptiles/snakes', 'snakes of Crete')}</li>
<li>Plants tested on Crete: ${link('https://www.mdpi.com/2073-445X/11/11/2038', 'drought- and salt-tolerant plants')}</li>
</ul>
</body></html>`;

await publish('entrance-path', html);
