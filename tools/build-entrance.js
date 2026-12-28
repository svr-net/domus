// Builds docs/entrance-path.html and .pdf from config/entrance.json: the screen in front of the rock, the pebble path and the pots on the entrance side.
import fs from 'node:fs';
import path from 'node:path';
import { STYLE, euro, link, publish, table } from './page.js';

const { checked, contingency, screen, path: paving, parking, yards, house, asDrawn, rates, groups } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', 'entrance.json'), 'utf8'));
const sum = (list) => list.reduce((a, b) => a + b, 0);
const hundred = (v) => euro(Math.round(v / 100) * 100);
const groupSum = ([, rows]) => sum(rows.map(([, count, price]) => count * price));
const [rock, floor] = groups.map(groupSum);
const net = rock + floor;
const total = net * (1 + contingency);
const reserve = `Reserve, ${Math.round(contingency * 100)}%`;
const [kerbWide, kerbHigh] = screen.kerb;
// Ways to spend less, with the reserve
const digging = groups[0][1][0];
const perMetre = ((rock - digging[1] * digging[2]) / screen.length) * (1 + contingency);
const SMALL = 40, SHORT = 35; // m² of pebbles at the front door, m of screen opposite the house
const fewerPebbles = (paving.front - SMALL) * (rates.washed - rates.brushed) * (1 + contingency);
const shorter = (screen.length - SHORT) * perMetre;
const softParking = parking.area * (rates.brushed - rates.crushed) * (1 + contingency);

// Plan in metres, with the pool side up. Taken from the SketchUp model.
const Y = (y) => (12.6 - y).toFixed(2);
const box = (x0, x1, y0, y1, cls) => `<rect class="${cls}" x="${x0}" y="${Y(y1)}" width="${(x1 - x0).toFixed(2)}" height="${(y1 - y0).toFixed(2)}"/>`;
const [hx0, hx1, front, back] = house;
const foot = front - paving.width, end = screen.start + screen.length;
const door = 20.4;
const plan = `<svg class="plan ground" viewBox="-15 -0.4 69 17.4" role="img" aria-label="Plan of the screen, the pebble path and the parking on the entrance side">
${yards.map(([a, b]) => box(a, b, foot, 11.9, 'earth')).join('')}${box(yards[0][1], yards[1][0], foot, front, 'pebble')}${box(yards[0][1] - parking.size[0], yards[0][1], foot, foot + parking.size[1], 'brushed')}
${box(hx0, hx1, back, 12.6, 'block')}${box(yards[0][1], yards[1][0], front, back, 'block')}
<path class="screen" d="M${screen.start} ${Y(foot - 0.2)} H${end}"/>
${[[door - 1.3, front - 0.4], [door + 1.3, front - 0.4], [door + 1.9, foot + 0.4]].map(([x, y]) => `<circle class="tub" cx="${x.toFixed(2)}" cy="${Y(y)}" r="0.36"/>`).join('')}
<path class="dim" d="M28.6 ${Y(foot)} V${Y(front)} M28.4 ${Y(foot)} h.4 M28.4 ${Y(front)} h.4 M${screen.start} ${Y(foot - 1.4)} H${end} M${screen.start} ${Y(foot - 1.2)} v.4 M${end} ${Y(foot - 1.2)} v.4"/>
<text x="18.8" y="${Y(7.6)}">House</text><text x="-5.2" y="${Y(8)}">Left as it is</text><text x="43.4" y="${Y(8)}">Left as it is</text><text x="${(yards[0][1] - parking.size[0] / 2).toFixed(1)}" y="${Y(foot + 2.1)}">2 cars, ${parking.area} m²</text><text x="10" y="${Y(0.45)}">Pebbles, ${paving.front} m²</text><text x="30.7" y="${Y(0.45)}">${paving.width.toFixed(1)} m</text><text x="22" y="${Y(foot - 2.9)}">Screen, ${screen.length} m. The rock is behind it</text>
</svg>`;

const costRows = groups.flatMap((g) => [...g[1].map(([item, count, price, note]) => [item, count, `€${price.toFixed(2)}`, euro(count * price), note]), [`<strong>${g[0]}</strong>`, '', '', `<strong>${euro(groupSum(g))}</strong>`, '']]);

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Entrance path and rock screen</title><style>${STYLE}
.plan.ground .earth { fill: #efe6da; stroke: none; } .plan.ground .pebble { fill: #cfd3d6; stroke: none; } .plan.ground .brushed { fill: #e4ddcf; stroke: #a99d86; stroke-width: .06; } .plan.ground .block { fill: #fbfaf6; stroke: #8a97a5; stroke-width: .08; } .plan.ground .tub { fill: #6f9a66; stroke: #1d2630; stroke-width: .06; } .plan.ground .screen { fill: none; stroke: #b08a55; stroke-width: .4; } .plan.ground .dim { fill: none; stroke: #566372; stroke-width: .06; } .plan.ground text { font-size: 1.05px; fill: #1d2630; text-anchor: middle; }
</style></head><body>
<h1>Entrance path and rock screen</h1>
<p class="meta">A screen that hides the bare rock, a pebble path and parking for two cars, on the side of the entrance and laundry. Lengths come from the SketchUp model of December 2026. Prices are first estimates, to compare with quotes.</p>

<h2>The cost in short</h2>
${table(['Part', 'What you get', 'Cost'], [
  ['Hiding the rock', `A plain steel screen in a sand colour, ${screen.length} m long and ${screen.height.toFixed(1)} m high, on a low concrete kerb`, hundred(rock)],
  ['Path and parking', `${paving.front} m² of pebble concrete in front of the house, ${parking.area} m² of brushed concrete for two cars, three large pots`, hundred(floor)],
  [reserve, 'For surprises', hundred(net * contingency)],
  { total: ['Together, VAT included', '', `about ${hundred(total)}`] },
])}
<p class="note"><strong>Why this costs so much less than the SketchUp model.</strong> As drawn, the model would cost about ${euro(asDrawn.all)}, for two reasons: laser-cut screens with a planter in front of each, and glued pebbles on 576 m², which includes the ground at both ends of the house.</p>
<h3>If the quotes come in higher, save in this order</h3>
<ul class="tight">
<li><strong>Pebbles only at the front door, ${SMALL} m²,</strong> and brushed concrete on the rest of the path: saves about ${hundred(fewerPebbles)}.</li>
<li><strong>Rolled crushed stone for the two cars</strong> instead of concrete: saves about ${hundred(softParking)}. A few stones will come loose.</li>
<li><strong>Screen only opposite the house, ${SHORT} m,</strong> and the rock left bare at both ends: saves about ${hundred(shorter)}.</li>
</ul>

<h2 class="page">The plan</h2>
${plan}
<p class="key"><b style="background:#b08a55"></b>Screen on a kerb<b style="background:#cfd3d6"></b>Washed pebble concrete<b style="background:#e4ddcf"></b>Brushed concrete<b style="background:#efe6da"></b>Ground left as it is<b class="dot" style="background:#6f9a66"></b>Pot</p>
<ul>
<li><strong>Width needed: about ${(paving.width + kerbWide + 0.15).toFixed(1)} m</strong> from the house to the foot of the rock: ${paving.width.toFixed(1)} m of path, ${kerbWide * 100} cm of kerb and a small gap behind it. The drone photo suggests 4 to 5 m. Where the rock comes closer, make the path narrower.</li>
<li><strong>Both ends stay as they are for now.</strong> Rolled crushed stone can follow later, for about €${rates.crushed} per m².</li>
<li><strong>No new lamps or cables.</strong> The sensor lamps on the house light the path.</li>
</ul>

<h2 class="page">How it could look in the evening</h2>
<figure class="render"><img src="images/render-front.jpg" alt="Computer render of the pebble path and the sand-coloured screen in the evening"><figcaption>The screen hides the rock along the whole path, and the wall lamps come from the lighting specification. A computer render, not a photo.</figcaption></figure>

<h2 class="page">Hiding the rock</h2>
<div class="cols"><div>
<h3>How the screen is built</h3>
<ol>
<li><strong>Clean the rock first.</strong> An excavator takes down loose stones, the overhang and the large block at the top edge, and digs a small ditch above, so that rain does not run down the face.</li>
<li><strong>Kerb.</strong> A strip of concrete ${kerbWide * 100} cm wide and ${kerbHigh * 100} cm high. It carries the posts, protects the screen from wheels and lets water out.</li>
<li><strong>Posts</strong> of galvanised steel, one every 2 m.</li>
<li><strong>Painted sheets with the ribs running sideways,</strong> so that they look like long boards. Sheets 6 m long give few joints.</li>
<li><strong>A cap that bends back to the rock.</strong> It closes the gap at the top. Fine metal mesh closes the ends and the drain outlets.</li>
</ol>
</div><div>
<h3>Why this one</h3>
<ul>
<li><strong>Nothing grows on it,</strong> so there is nothing to water or trim, and few places for insects.</li>
<li><strong>Crumbs and red soil stay behind it</strong> and do not reach the path. Make one sheet at each end removable, to look and clean behind.</li>
<li><strong>Sand colour, not dark grey.</strong> It goes with the walls, reflects light to the kitchen, and shows less dust.</li>
<li><strong>It cannot burn.</strong></li>
</ul>
<p class="note"><strong>The screen hides the rock but does not hold it.</strong> Small crumbs are no problem. If large pieces or whole pockets of soil come down during the cleaning, stop and call a geotechnical engineer before building. Securing the rock is not in this cost.</p>
</div></div>
${table(['Other ways', `About, for ${screen.length} m`, 'Why not'], [
  ['Reed or heather mats on posts', '€2,500', 'Last only a few years, burn easily and give insects a home'],
  ['Evergreen shrubs along the foot', '€2,500', 'Need two to three years to close, water, and trimming. They also attract insects'],
  ['Plastered block wall, painted like the house', '€10,000 or more', 'Looks best with the house, but needs a foundation, reinforcement and an engineer, because of earthquakes'],
  ['Laser-cut screens with planters, as in the model', hundred(asDrawn.screens), 'Four times the price. A few single panels can still be added later, opposite the front door'],
], 'tight')}

<h2 class="page">The pebble path</h2>
${table(['Paving', 'Per m², fitted', `All ${paving.front} m²`, 'Good', 'Watch out'], [
  ['<strong>Washed pebble concrete, chosen</strong>', `€${rates.washed}`, hundred(paving.front * rates.washed), 'Real pebbles, held in the concrete. No loose stones. Carries cars. Hose it down now and then', 'Needs a slope away from the house. Ask for small, round pebbles, pleasant to walk on'],
  ['Pebbles glued with resin', `€${rates.glued}`, hundred(paving.front * rates.glued), 'Same look, a little smoother', 'Needs a concrete slab underneath to carry cars, so you pay for two floors'],
  ['Brushed concrete', `€${rates.brushed}`, hundred(paving.front * rates.brushed), 'Cheapest hard floor, not slippery', 'Plain'],
  ['Rolled crushed stone', `€${rates.crushed}`, hundred(paving.front * rates.crushed), 'Very cheap, and rain sinks in', 'Dust and small stones are carried into the house'],
])}
<p style="max-width:none"><strong>Why glued pebbles are not the cheap way:</strong> the resin costs more than the stones, and under cars it still needs concrete below. In washed concrete the pebbles are part of the slab: the top is rinsed before it hardens, and they show.</p>
<ul class="tight">
<li><strong>Order of work:</strong> rock, then pipes and cables under the path, then kerb and screen, and the concrete last.</li>
<li><strong>Joints</strong> every 4 m, so that the concrete does not crack anywhere else.</li>
<li><strong>Rain:</strong> slope the path away from the house towards the kerb, and along the kerb to the lower end.</li>
<li><strong>Sample first:</strong> ask for 1 m² with the chosen pebbles before the whole path is poured.</li>
</ul>

<h2 class="page">Pots, mosquitoes, snakes and spiders</h2>
<div class="cols"><div>
<h3>Plants for the three pots</h3>
${table(['Plant', 'Name for the nursery', 'Notes'], [
  ['Rosemary', '<i>Salvia rosmarinus</i>', 'Evergreen, the easiest choice'],
  ['Greek sage', '<i>Salvia fruticosa</i>', 'Grey evergreen leaves. Cut back once a year'],
  ['Dittany', '<i>Origanum dictamnus</i>', 'Grows wild only on Crete. Hangs over the edge'],
  ['French lavender', '<i>Lavandula stoechas</i>', 'The wild lavender of the region'],
], 'tight')}
<p>All suit dry places and need little water. Bees like them when they flower. If someone is allergic, cut the flowers.</p>
</div><div>
<h3>What really keeps animals away</h3>
<ul>
<li><strong>Close every gap larger than 6 mm.</strong> Snakes and spiders look for hiding places, and the space behind the screen would be ideal. That is why the cap and the mesh matter.</li>
<li><strong>No standing water,</strong> because mosquitoes breed in it. Give the pots drain holes and no saucers, and keep the drain outlets free.</li>
<li><strong>Warm light, only when needed.</strong> Light attracts insects, and insects attract spiders. The lamps are warm white, with sensors.</li>
<li><strong>Plants alone do not keep animals away.</strong> University advisers in the USA found no proof that living plants keep mosquitoes or snakes out of a garden.</li>
<li><strong>The snakes of Crete are considered harmless to people.</strong></li>
</ul></div></div>

<h2 class="page">Cost in detail</h2>
${table(['Item', 'Quantity', 'Price each', 'Cost', 'Note'], [...costRows, [reserve, '', '', euro(net * contingency), ''], { total: ['Total, VAT included', '', '', euro(total), ''] }], 'tight')}
<p class="meta">All prices are estimates. Not included: securing the rock if it proves loose, digging to lower the ground, taking soil away, an engineer, the gate, and the ground at both ends beyond the parking.</p>

<h2 class="page">To confirm</h2>
<ol>
<li><strong>The rock.</strong> See what comes down when the excavator cleans it, before ordering the screen.</li>
<li><strong>The width</strong> from the house to the rock, and the height of the rock, every 5 m. Where the rock is lower, the screen can be lower and cheaper.</li>
<li><strong>Two or three local quotes,</strong> each with a fixed total: one for the concrete work, one for the metalwork.</li>
<li><strong>Whether the screen and the paving need an approval for small works.</strong> Ask your engineer.</li>
<li><strong>Where the cars arrive.</strong> The plan puts the parking at the bedroom 1 end.</li>
<li><strong>The colour,</strong> from a real sheet held against the wall of the house in daylight.</li>
</ol>
<h2>Sources</h2>
<p>Checked on ${checked}. Some were read only as search summaries, so check them before relying on them. We found no published prices for this work on Crete.</p>
<ul class="tight">
<li>Steel sheet with ribs: ${link('https://www.steelprofil.eu/el/kataskeves-kai-chalyvas/trapezoeidis-lamarina-t18-timi-ana-m2-kai-epilogi-fyllon-v-dialogis/', '€6.73 per m² painted, second grade')}, ${link('https://www.e-metalshop.gr/sidera-1/lamarynes/trapezoeideis/trapezoeidis-lamarina-aluzinc', '€6.85 per metre unpainted, 0.40 mm')}. Our price allows for a better grade and delivery</li>
<li>Concrete: ${link('https://myconstructor.gr/katalogos/dapeda-mpetou/stampoto-dapedo-300', 'stamped concrete in Greece, €25 per m² plus VAT for more than 300 m²')}. Washed pebble concrete: ${link('https://blog.trustup.be/fr/prix-beton-desactive-m2/', '€50 to €120 per m² fitted in Belgium')}</li>
<li>Glued pebbles: ${link('https://hausjournal.net/steinteppich-kosten', '€120 to €250 per m² fitted in Germany')}</li>
<li>Mosquitoes: ${link('https://hgic.clemson.edu/can-plants-repel-problematic-insects/', 'Clemson University')}, ${link('https://extension.msstate.edu/blog/can-fragrant-plants-help-repel-insects', 'Mississippi State University')}. Snakes: ${link('https://gardenerspath.com/how-to/animals-and-wildlife/plants-repel-snakes/', 'review of plants')}, ${link('https://www.maine.gov/DACF/php/gotpests/othercritters/factsheets/snakes-ICWDM.pdf', 'closing gaps')}, ${link('https://cretanbeaches.com/en/fauna-and-animal-species/reptiles/snakes', 'snakes of Crete')}</li>
</ul>
</body></html>`;

await publish('entrance-path', html);
