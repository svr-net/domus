// Builds docs/entrance-path.html and .pdf from config/entrance.json: the coloured render on the rock, the concrete driveway, the planters and the solar lamps on the entrance side.
import fs from 'node:fs';
import path from 'node:path';
import { STYLE, euro, link, publish, table } from './page.js';

const { checked, rock, path: paving, gate, slab, planters, lamps, parking, house, wing, terrace, asDrawn, rates, groups, perSquareMetre } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', 'entrance.json'), 'utf8'));
const sum = (list) => list.reduce((a, b) => a + b, 0);
const hundred = (v) => euro(Math.round(v / 100) * 100);
const groupSum = ([, rows]) => sum(rows.map(([, count, price]) => count * price));
const [render, driveway, extras] = groups.map(groupSum);
const total = render + driveway + extras;
const area = paving.front + gate.area + paving.stairs;
const rate = groups[1][1][0][2];
if (Math.abs(sum(perSquareMetre.map((r) => r[1])) - rate) > 0.05) throw new Error('The price per m² does not match its parts');
if (area !== sum(groups[1][1].map((r) => r[1]))) throw new Error('The driveway areas do not match the cost');
if (render < rock.low || render > rock.high) throw new Error('The render cost is outside its range');
const [planterRow, , , , spotRow, lampRow] = groups[2][1];
if (planterRow[1] !== planters.at.length || spotRow[1] !== planters.at.length || lampRow[1] !== lamps.length) throw new Error('The plan and the cost show different planters or lamps');
const [long, wide, high] = planters.size;
const cm = (m) => Math.round(m * 100);

// Plan in metres, with the pool side up. The house comes from the SketchUp model, the rock and the gate from the drone photo.
const Y = (y) => (12.9 - y).toFixed(2);
const box = (x0, x1, y0, y1, cls, more = '') => `<rect class="${cls}" x="${x0}" y="${Y(y1)}" width="${(x1 - x0).toFixed(2)}" height="${(y1 - y0).toFixed(2)}"${more}/>`;
const [hx0, hx1, front, back] = house;
const [wx0, wx1] = wing;
const foot = front - paving.width, end = rock.start + rock.length;
const shape = (points, cls) => `<polygon class="${cls}" points="${points.map(([x, y]) => `${x},${Y(y)}`).join(' ')}"/>`;
const plan = `<svg class="plan ground" viewBox="-17.5 -0.4 63 18" role="img" aria-label="Plan of the rendered rock, the concrete driveway, the planters and the solar lamps on the entrance side">
${shape([[-12.4, foot], [terrace, foot], [terrace, 11.9], [hx1, 11.9], [hx1, back], [wx1, back], [wx1, front], [wx0, front], [wx0, back], [hx0, back], [hx0, 11.9], [-15.3, 11.9], [-15.3, 4.6], [-13.9, 4.3]], 'slab')}
${box(hx0, hx1, back, 12.9, 'block')}${box(wx0, wx1, front, back, 'block')}${box(hx1, terrace, 11.9, 12.9, 'stairs')}
${[-10.04, -7.14].map((x) => box(x, x + 1.8, -0.5, 3.9, 'car', ' rx="0.5"')).join('')}${box(...parking, 'canopy')}
<path class="wall" d="M-15.3 ${Y(8.7)} V${Y(13.3)}"/><path class="leaf" d="M-15.3 ${Y(4.6)} V${Y(8.7)}"/>
<path class="rock" d="M${rock.start} ${Y(foot - 0.25)} H${end}"/><path class="rock side" d="M${end} ${Y(foot - 0.25)} V${Y(foot + rock.side)}"/>
${planters.at.map((x) => `<rect class="tub" x="${x - long / 2}" y="${Y(foot + 0.1 + wide)}" width="${long}" height="${wide}"/>`).join('')}${lamps.map(([x, y]) => `<circle class="sun" cx="${x}" cy="${Y(y)}" r="0.32"/>`).join('')}
<path class="dim" d="M28.6 ${Y(foot)} V${Y(front)} M28.4 ${Y(foot)} h.4 M28.4 ${Y(front)} h.4 M${rock.start} ${Y(foot - 1.4)} H${end} M${rock.start} ${Y(foot - 1.2)} v.4 M${end} ${Y(foot - 1.2)} v.4 M20.4 ${Y(front - 0.2)} v.9"/>
<text x="18.8" y="${Y(8.4)}">House</text><text x="-7.7" y="${Y(8.6)}">Gate side, ${gate.area} m²</text><text x="-7.7" y="${Y(4.95)}">Parking roof</text><text x="10.6" y="${Y(0.45)}">${paving.front} m²</text><text x="20.4" y="${Y(0.7)}">Front door</text><text x="30.6" y="${Y(0.45)}">${paving.width.toFixed(1)} m</text><text x="-15.9" y="${Y(6.65)}" transform="rotate(-90 -15.9 ${Y(6.65)})">Gate</text><text x="36.7" y="${Y(9.4)}" style="text-anchor:start">Path, ${paving.stairs} m²</text><text x="36.7" y="${Y(12)}" style="text-anchor:start">Small stairs</text><text x="14" y="${Y(foot - 2.9)}">Rock with render, ${rock.length} m</text><text x="${end - 0.6}" y="${Y(4)}" style="text-anchor:end">Side</text>
</svg>`;

// Section through the driveway, in centimetres
const layers = [['Concrete C25/30, brushed on top', cm(slab.thick), '#cfccc5'], ['Plastic sheet', 0.8, '#2b6f9e'], ['Crushed stone, rolled', cm(slab.base), '#a9a094'], ['Firm, level ground', 9, '#8a5f45']];
let depth = 1;
const section = `<svg class="plan ground layers" style="min-width:0" viewBox="0 0 118 36" role="img" aria-label="Section through the driveway: concrete with steel mesh, plastic sheet, crushed stone and firm ground">${layers.map(([name, h, color]) => {
  const y = depth;
  depth += h;
  return `<rect x="1" y="${y}" width="52" height="${h}" fill="${color}"/><path d="M53 ${y + h / 2} H57" stroke="#566372" stroke-width=".25"/><text x="58" y="${y + h / 2 + 1}">${name}${h > 1 && h !== 9 ? `, ${h} cm` : ''}</text>`;
}).join('')}<path d="M3 7 H51" stroke="#1d2630" stroke-width=".5"/>${[6, 14, 22, 30, 38, 46].map((x) => `<circle cx="${x}" cy="7" r=".7" fill="#1d2630"/>`).join('')}<path d="M27 1 v3.6" stroke="#1d2630" stroke-width=".5"/><text x="58" y="3.4">Cut joint, 4 cm deep. Mesh in the middle</text></svg>`;

const costRows = groups.flatMap((g) => [...g[1].map(([item, count, price, note]) => [item, count, `€${price.toFixed(2)}`, euro(count * price), note]), [`<strong>${g[0]}</strong>`, '', '', `<strong>${euro(groupSum(g))}</strong>`, '']]);

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Entrance driveway and rock</title><style>${STYLE}
.plan.ground .slab { fill: #d9d6cc; stroke: #8a97a5; stroke-width: .06; } .plan.ground .block { fill: #fbfaf6; stroke: #8a97a5; stroke-width: .08; } .plan.ground .car { fill: #6b7885; stroke: none; } .plan.ground .canopy { fill: #1d2630; fill-opacity: .12; stroke: #1d2630; stroke-width: .1; stroke-dasharray: .5 .3; } .plan.ground .wall { fill: none; stroke: #8d7a66; stroke-width: .55; } .plan.ground .leaf { fill: none; stroke: #1d2630; stroke-width: .3; } .plan.ground .stairs { fill: #aab4be; stroke: none; } .plan.ground .rock { fill: none; stroke: #c9a876; stroke-width: .55; } .plan.ground .rock.side { stroke-dasharray: .7 .5; } .plan.ground .tub { fill: #6f9a66; stroke: #1d2630; stroke-width: .06; } .plan.ground .sun { fill: #f2b233; stroke: #1d2630; stroke-width: .06; } .plan.ground .dim { fill: none; stroke: #566372; stroke-width: .06; } .plan.ground text { font-size: 1.05px; fill: #1d2630; text-anchor: middle; }
.plan.ground.layers text { font-size: 2.9px; text-anchor: start; }
</style></head><body>
<h1>Entrance driveway and rock</h1>
<p class="meta">Earth-coloured render on the bare rock, one brushed concrete surface from the gate to the small stairs at bedroom 2, and a few long planters and solar lamps. Sizes come from the drone photo and the SketchUp model, so check them with a tape. Prices are first estimates, to compare with quotes.</p>

<h2>The cost in short</h2>
${table(['Part', 'What you get', 'Cost'], [
  ['Rock', `Render on steel mesh, with colour and small grains in the last coat, on ${rock.length} m of rock about ${rock.height.toFixed(0)} m high. Expect ${euro(rock.low)} to ${euro(rock.high)}`, hundred(render)],
  ['Driveway', `${area} m² of brushed concrete, ${cm(slab.thick)} cm thick, with steel mesh and the layers below. The whole gate side is covered`, hundred(driveway)],
  ['Planters and solar lamps', `${planters.at.length} long planters with rosemary, agave and a solar spot each, and ${lamps.length} solar lamps on the gate side`, hundred(extras)],
  { total: ['Together, VAT included', '', `about ${hundred(total)}`] },
])}
<p class="note"><strong>There is no reserve in this total.</strong> Surprises in the rock or soft ground come on top. Social insurance for the workers is also not included.</p>
<ul class="tight">
<li><strong>To cover the side of the rock too,</strong> where it turns the corner at bedroom 2: about ${rock.side} m more, for about ${hundred((render / rock.length) * rock.side)}.</li>
<li><strong>As drawn in the SketchUp model,</strong> with laser-cut screens, planters and glued pebbles on ${asDrawn.area} m², this side would cost about ${euro(asDrawn.all)}.</li>
</ul>

<h2 class="page">The plan</h2>
${plan}
<p class="key"><b style="background:#c9a876"></b>Rock with render, dashed where it is optional<b style="background:#d9d6cc"></b>Brushed concrete<b style="background:#6b7885"></b>Car<b style="background:#1d2630"></b>Car gate<b style="background:#8d7a66"></b>Stone wall<b class="dot" style="background:#6f9a66"></b>Planter with solar spot<b class="dot" style="background:#f2b233"></b>Solar lamp</p>
<ul class="tight">
<li><strong>One surface everywhere,</strong> without loose stones.</li>
<li><strong>${paving.width.toFixed(1)} m wide in front of the house.</strong> The drone photo shows about 4.1 to 4.4 m from the wall to the foot of the rock. About ${(paving.width - wide - 0.1).toFixed(1)} m stays free beside the planters, enough for a car.</li>
<li><strong>The parking roof</strong> for two cars, ${(parking[1] - parking[0]).toFixed(1)} × ${(parking[3] - parking[2]).toFixed(1)} m, stands against the rock, and the space in front of it is for turning. The roof, the gate and the stone wall are counted in the building document. The concrete floor of the parking is counted here.</li>
<li><strong>At bedroom 2</strong> the path lines up with the small stairs. In the photo a low wall seems to close the top of the stairs, so the path may need an opening there, or a step.</li>
<li><strong>No new cables.</strong> The sensor lamps on the house light the driveway. The solar lamps light the rock and the parking.</li>
</ul>

<h2 class="page">How it could look</h2>
<div class="cols"><figure class="render"><img src="images/render-front-day.jpg" alt="Computer render of the earth-coloured rock, the concrete driveway and the planters by day"><figcaption><strong>By day.</strong> From the kitchen window towards the gate, with the parking at the end. The render follows the rock, so the surface stays uneven. Colours are only a guide. A computer render, not a photo.</figcaption></figure><figure class="render"><img src="images/render-front.jpg" alt="Computer render of the driveway in the evening, with the wall lamps and the solar spots on"><figcaption><strong>In the evening.</strong> The wall lamps come from the lighting specification. The solar spots in the planters light the rock. A computer render, not a photo.</figcaption></figure></div>

<h2 class="page">The rock</h2>
<div class="cols"><div>
<h3>How it is built</h3>
<ol>
<li><strong>Clean by hand.</strong> Take off loose stones, roots and soft soil with hand tools. The large loose block at the top edge must come off, not be covered.</li>
<li><strong>Fill the hollows</strong> with small stones from the plot and mortar.</li>
<li><strong>Drain pipes</strong> at the foot, one every 2 m, with fine mesh inside.</li>
<li><strong>Pins and mesh.</strong> Steel pins every 60 cm, in sound rock and not in soil. Tie galvanised mesh to them.</li>
<li><strong>Two coats of grey cement render,</strong> pressed through the mesh. Leave a joint every 4 m or so, and seal it.</li>
<li><strong>Last coat, rough and coloured,</strong> thrown on and not smoothed. Slope the top so that rain runs off.</li>
<li><strong>Keep it damp</strong> for 2 to 3 days.</li>
</ol>
</div><div>
<h3>Natural colour without paint</h3>
<ul>
<li><strong>Earth colour,</strong> like the soil and the rust-coloured stones of the house. It blends in, and hides dust and red stains.</li>
<li><strong>The mix:</strong> cement, yellow sand, beige marble grit of 3 to 4 mm and a little iron oxide pigment (ochre), which does not fade. Do not use the red soil of the plot. It weakens the render.</li>
<li><strong>Weigh the pigment for every batch,</strong> and finish each section in one go up to a joint.</li>
<li><strong>Samples first:</strong> two or three of 1 m² on the rock. Decide when they are dry, in the sun and next to the house.</li>
</ul>
<h3>No place for insects and snakes</h3>
<ul>
<li>The hollows are filled, nothing grows on it, and mesh closes the drain pipes. Close any other gap wider than 6 mm.</li>
<li>Leave no standing water, because mosquitoes breed in it.</li>
</ul>
</div></div>
<p class="note"><strong>The render is a skin. It does not hold loose rock.</strong> Ask your engineer to look at the rock first, also for earthquakes, and to set the pins. If large pieces or whole pockets of soil come down during the cleaning, stop and ask again.</p>
<p><strong>For the crew, in Greek:</strong> Επίχρισμα στο χέρι πάνω σε γαλβανιζέ πλέγμα, αγκυρωμένο στον υγιή βράχο. Πρώτα αφαιρούνται τα χαλαρά κομμάτια, γεμίζουν τα κενά με κονίαμα και μπαίνουν σωληνάκια αποστράγγισης. Η τελευταία στρώση είναι πεταχτό επίχρισμα σε γήινο χρώμα, με κίτρινη άμμο, μπεζ ψηφίδα μαρμάρου 3–4 mm και χρωστική (ώχρα) μέσα στο μείγμα, χωρίς βαφή. Πρώτα ένα δείγμα 1 m².</p>

<h2 class="page">The concrete driveway</h2>
<div class="cols"><div>
${section}
<ol class="tight">
<li>Dig out soft red soil, level the ground and roll it hard.</li>
<li>Crushed stone (3Α), about ${cm(slab.base)} cm, rolled. Less where the ground is already hard gravel or rock.</li>
<li>Plastic sheet, so that the ground does not draw water from the fresh concrete.</li>
<li>One layer of T131 mesh on spacers. It must not lie on the plastic.</li>
<li>Concrete C25/30, ${cm(slab.thick)} cm thick, brushed across the driving direction.</li>
</ol>
</div><div>
<ul>
<li><strong>Why C25/30:</strong> C16/20 is weaker and wears sooner under tyres. The stronger concrete costs only about €600 more for the whole driveway.</li>
<li><strong>No second concrete layer is needed</strong> under the slab.</li>
<li><strong>Joints:</strong> cut every 3 to 3.5 m within a day of pouring, so that cracks stay in the joints. A soft strip along the house wall.</li>
<li><strong>Rain:</strong> slope it away from the house, 2 cm for every metre, to a shallow channel at the foot of the rock, and along it to the lower end.</li>
<li><strong>After pouring:</strong> keep it damp for a week. No cars for about two weeks.</li>
<li><strong>First:</strong> pipes and cables under the driveway, a spare empty pipe to the gate, the feet of the parking posts and the base of the gate rail.</li>
<li><strong>Colour:</strong> plain light grey is the cheapest, and goes with the earth-coloured rock.</li>
</ul></div></div>
${table(['Paving', 'Per m², fitted', `All ${area} m²`, 'Why or why not'], [
  ['<strong>Brushed concrete, chosen</strong>', `€${Math.round(rate)}`, hundred(area * rate), 'The cheapest here without loose stones. Not slippery. Hose it down now and then'],
  ['Pebbles washed out of the concrete', `€${rates.washed}`, hundred(area * rates.washed), 'Prettier, but much dearer'],
  ['Pebbles glued with resin', `€${rates.glued}`, hundred(area * rates.glued), 'Still needs a slab underneath to carry cars'],
  ['Rolled crushed stone', `€${rates.crushed}`, hundred(area * rates.crushed), 'Cheapest, but stones come loose and dust gets into the house'],
], 'tight')}

<h3>What is in the €${rate.toFixed(2)} per m² of driveway</h3>
${table(['Part', 'Per m², with VAT'], perSquareMetre.map(([name, price]) => [name, `€${price.toFixed(2)}`]), 'tight')}

<h2 class="page">Planters and solar lamps</h2>
<div class="cols"><div>
<h3>Solar lamps</h3>
<ul>
<li><strong>Gate side:</strong> three lamps on the rock, 40 cm above the ground, and one on each front post of the parking. They shine down and have a motion sensor.</li>
<li><strong>In front of the house:</strong> one small spot in the soil of each planter, shining up along the rock, so that the rough surface shows.</li>
<li><strong>What to buy:</strong> warm white (3000 K or less), IP65, and a battery that can be replaced. Cheap batteries often last only 2 to 3 years.</li>
<li><strong>Winter:</strong> the house shades the low part of the rock opposite it. Choose spots with a separate small panel on a cable, and put the panel on top of the rock, where there is sun.</li>
<li><strong>Few and faint.</strong> Light attracts insects, and insects attract spiders.</li>
</ul>
</div><div>
<h3>Planters</h3>
<ul>
<li><strong>${planters.at.length} planters as in the SketchUp model:</strong> ${long.toFixed(2)} m long, ${Math.round(wide * 100)} cm wide and ${Math.round(high * 100)} cm high, about ${planters.at[1] - planters.at[0]} m apart. No fence or screen behind them.</li>
<li><strong>Choose the place first.</strong> Filled with damp soil, each one weighs about half a tonne.</li>
<li><strong>Rosemary</strong> (δεντρολίβανο), two in each. Bees like the flowers, so clip it after flowering, or plant only agave in the planter nearest the front door.</li>
<li><strong>Agave without thorns</strong> (<i>Agave attenuata</i>), two in each. Most other agaves have sharp tips, which are not good beside a path.</li>
<li><strong>Water by hand,</strong> about twice a week in the first summer. There is no watering system in the cost.</li>
<li><strong>Against mosquitoes:</strong> drain holes, and no standing water.</li>
<li><strong>Against hiding places:</strong> stand them flat on the concrete, close to the rock, and fill the gap behind with mortar. Leave the drain pipes of the rock open.</li>
<li><strong>Snakes:</strong> no plant is proven to keep them away. What helps is no gaps, and plants kept open at the bottom.</li>
</ul>
</div></div>

<h2 class="page">Cost in detail</h2>
${table(['Item', 'Quantity', 'Price each', 'Cost', 'Note'], [...costRows, { total: ['Total, VAT included', '', '', euro(total), ''] }], 'tight')}
<p class="meta">All prices are estimates. Not included: a reserve, social insurance for the workers, an engineer, securing the rock if it proves loose, digging deeper than about 20 cm, taking soil away, and the gate.</p>

<h2 class="page">To confirm</h2>
<ol>
<li><strong>The rock:</strong> whether it is firm enough for the pins, also in an earthquake, and how deep and how close the pins must be. Ask your engineer.</li>
<li><strong>Approval:</strong> whether the render and the paving need an approval for small works. Ask your engineer before work starts.</li>
<li><strong>The sizes,</strong> with a tape: the length and height of the rock, and the width from the house every 5 m.</li>
<li><strong>The small stairs at bedroom 2:</strong> whether there is an opening in the low wall.</li>
<li><strong>The rainwater:</strong> where the lower end is, and where the water can leave the plot.</li>
<li><strong>The mesh on the rock:</strong> that it is galvanised. Ordinary mesh can rust and stain the white.</li>
<li><strong>Two or three local quotes,</strong> with the layers of the driveway and the coats of the render written down, and a fixed total.</li>
</ol>
<h2>Sources</h2>
<p>Checked on ${checked}. Some were read only as search summaries, so check them before relying on them. We found no published price on Crete for render on rock.</p>
<ul class="tight">
<li>Concrete and mesh: ${link('https://crete.gov.gr/wp-content/uploads/2025/01/3_-%CE%A4%CE%99%CE%9C%CE%9F%CE%9B%CE%9F%CE%93%CE%99%CE%9F_%CE%9C%CE%91%CE%9B%CE%95%CE%92%CE%99%CE%96%CE%99s.pdf', 'Region of Crete, concreting of local roads, November 2024')}: C20/25 laid for €104 per m³ and mesh for €1.15 per kg, before VAT</li>
<li>C16/20 at €90 and C25/30 at €101 per m³, before VAT: ${link('https://e-patras.gr/sites/default/files/2026-06/timologio%20oikodomikon%2C%20odopoiias.saa_.pdf', 'Municipality of Patras, 2026')}</li>
<li>Joints and layers below a slab: ${link('https://www.designingbuildings.co.uk/wiki/Concrete_Patio_Sub-Bases,_Falls_and_Movement_Joints', 'Designing Buildings')}</li>
<li>Solar lamps: ${link('https://skroutz.mt/s/48905226/Set-of-2-Wall-Solar-Lights-Warm-White-3000K-with-Photocell-IP65-000-230-8926.html', 'pair of simple warm wall lamps, about €3 to €10')}, ${link('https://www.skroutz.gr/s/48704766/Powertech-Steganos-Iliakos-Provoleas-LED-2W-PSychro-Leyko-6500K-me-Aisthitira-Kinisis-IP65-HLL-0128.html', 'cold white spot with sensor, about €11')}. Our price allows for better ones</li>
<li>Pebbles: washed, ${link('https://blog.trustup.be/fr/prix-beton-desactive-m2/', '€50 to €120 per m² fitted in Belgium')}; glued, ${link('https://hausjournal.net/steinteppich-kosten', '€120 to €250 per m² fitted in Germany')}</li>
<li>Closing gaps against snakes: ${link('https://www.maine.gov/DACF/php/gotpests/othercritters/factsheets/snakes-ICWDM.pdf', 'fact sheet')}. ${link('https://cretanbeaches.com/en/fauna-and-animal-species/reptiles/snakes', 'Snakes of Crete')}</li>
</ul>
</body></html>`;

await publish('entrance-path', html);
