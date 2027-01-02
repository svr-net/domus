// Builds the tiling specification from config/: docs/tiling-spec.html and .pdf.
import fs from 'node:fs';
import path from 'node:path';
import { budget, prices, priceTable, unitEuro } from './costs.js';
import { STYLE, euro, link, publish, table, terraceCheck } from './page.js';

const read = (file) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'config', file), 'utf8'));
const [tiling, model, house] = ['tiling.json', 'tiles.json', 'house.json'].map(read);
const n = (v, d = 1) => v.toFixed(d);
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);

// Adhesive, grout, clips and sealant per square metre of each system.
const { products, systems } = tiling;
const perKg = (name) => products[name].price / products[name].pack;
const systemOf = (a) => systems[a.system] ?? (() => { throw new Error(`No system for ${a.place}`); })();
const heated = (a) => a.area - (a['no heating'] ?? 0);
const fixing = (s) => [s.adhesive, s.grout].reduce((v, [name, kg]) => v + kg * perKg(name), s.extras);

// What to buy of a tile, in whole tiles: those laid or cut, with offcuts reused, then the extra on top, in whole boxes.
const share = (v) => `${n(v * 100, 0)}%`;
// The covers of the rain channels carry strips of the terrace tile. They end where the tiles of the row on the pool side end.
const { channel } = tiling;
const channelLength = sum(channel.metres, (m) => m);
const coverJoints = channel.lines.map(({ to, joint, step }) => Array.from({ length: 40 }, (_, k) => joint + k * step).filter((v) => (to - v) * Math.sign(step) > 1));
const coverLengths = channel.lines.flatMap(({ from, to }, i) => [from, ...coverJoints[i], to].map((v, k, all) => Math.abs(v - all[k - 1]) * house.plan.metresPerUnit).slice(1));
const covers = coverLengths.length;
const cutCovers = coverLengths.filter((m) => m < 1.21).sort((x, y) => y - x);
const wholeCovers = covers - cutCovers.length;
// Short covers share a strip where they fit.
const rests = cutCovers.reduce((list, m) => {
  const i = list.findIndex((rest) => rest >= m);
  return i < 0 ? [...list, 1.222 - m] : list.with(i, list[i] - m);
}, []);
const stripTiles = Math.ceil((wholeCovers + rests.length) / channel['strips per tile']);
const orders = Object.fromEntries(Object.entries(tiling.tiles).map(([name, { cuts, size, 'more boxes': more = 0 }]) => {
  const net = sum(tiling.areas.filter((a) => a.tile === name), (a) => a.area);
  const pack = tiling.packing[size];
  if (!pack) throw new Error(`No packing for ${size}`);
  const each = size.split(' × ').reduce((a, v) => a * v / 100, 1);
  const need = Math.ceil(net * (1 + cuts) / each) + (name === channel.tile ? stripTiles : 0);
  const boxes = Math.ceil((need + Math.ceil(need * tiling.extra)) / pack.tiles) + more;
  const breakage = Math.ceil(need * tiling.breakage);
  const tiles = boxes * pack.tiles;
  return [name, { net, pack, need, breakage, tiles, spare: tiles - need - breakage, boxes, quantity: Number((boxes * pack.area).toFixed(1)), kg: boxes * pack.kg }];
}));
const allTiles = (f) => sum(Object.values(orders), f);

// Tiling: tiles with waste, then laying, adhesive and levelling per square metre.
const TILE_GROUPS = [['indoor', 'Indoor tiles'], ['terraces', 'Terrace tiles'], ['pool', 'Pool tiles']];
const tileCost = Object.fromEntries(TILE_GROUPS.map(([group]) => {
  const rows = tiling.areas.filter((a) => a.group === group);
  const items = [...new Set(rows.map((a) => a.tile))].map((name) => {
    const tile = tiling.tiles[name];
    if (!tile) throw new Error(`No tile ${name}`);
    const net = sum(rows.filter((a) => a.tile === name), (a) => a.area);
    const { quantity, boxes } = orders[name];
    return { item: name, quantity, unit: 'm²', price: tile.price, listed: tile.listed, total: quantity * tile.price, note: `${n(net)} m² net, ${boxes} boxes${tile.note ? `. ${tile.note}` : ''}` };
  });
  if (group === 'terraces') {
    items.push({ item: 'Steel for the channel covers', other: true, quantity: n(channelLength), unit: 'm', price: channel.steel, listed: false, total: channelLength * channel.steel, note: `${covers} covers for a strip of tile, AISI 316. Needs a workshop quote` });
    const { name, price, packs, shop } = channel.glue;
    items.push({ item: name, other: true, quantity: packs, unit: packs === 1 ? 'pack' : 'packs', price, listed: true, shop, total: packs * price, note: 'Adhesive that holds tile on steel, for the covers' });
  }
  const area = sum(rows, (a) => a.area);
  const tasks = [...new Set(rows.map((a) => a.laying))].map((key) => {
    const { name, price } = tiling.laying[key];
    const metres2 = sum(rows.filter((a) => a.laying === key), (a) => a.area);
    return { task: name, quantity: metres2, each: price, total: metres2 * price };
  });
  for (const [task, metres, each] of tiling.edges[group]) tasks.push({ task, quantity: metres, unit: 'm', each, total: metres * each });
  const glue = sum(rows, (a) => a.area * fixing(systemOf(a)));
  tasks.push({ task: 'Adhesive, grout, clips and sealant', quantity: area, each: glue / area, total: glue });
  const levelled = sum(rows.filter((a) => systemOf(a).level), heated);
  if (levelled) tasks.push({ task: 'Levelling the bathroom floors over the heating', quantity: levelled, each: tiling.level.price, total: levelled * tiling.level.price });
  return [group, { area, items, tasks, ...budget(items, tasks, 0) }];
}));
const tileTotal = sum(Object.values(tileCost), (b) => b.total);
const tileMargin = sum(Object.values(tileCost), (b) => b.margin);
const hundred = (v) => euro(Math.round(v / 100) * 100);
const rangeOf = (b) => `${hundred(b.total - b.margin)} to ${hundred(b.total + b.margin)}`;

// Quantities of each product, in whole packs.
const amounts = {};
for (const a of tiling.areas) {
  const s = systemOf(a);
  for (const [name, kg] of [s.adhesive, s.grout]) amounts[name] = (amounts[name] ?? 0) + a.area * kg;
  if (s.level) amounts[tiling.level.product] = (amounts[tiling.level.product] ?? 0) + heated(a) * tiling.level.kg;
}
// Leveller goes only over the new floor heating, and the toilets have none.
const areaOf = (key) => sum(tiling.areas.filter((a) => a.system === key), (a) => a.area);

// The layers under the tiles, from the top down.
const LAYER = { tile: '#c9b08a', epoxy: '#d9774a', cement: '#b9b2a6', glue: '#8fb0c9', fast: '#5f8fb8', membrane: '#4fa39a', level: '#cdbfe0', base: '#a7adb5' };
const stack = (title, layers) => `<div class="tile-stack"><strong>${title}</strong>${layers.map(([kind, name, note]) => `<div class="tile-layer" style="background:${LAYER[kind]}"><b>${name}</b><br>${note}</div>`).join('')}</div>`;
const stacks = [
  stack('Dry floors', [['cement', 'Fugabella Color', 'Cement grout, 2 or 3 mm joints'], ['tile', 'Tile', 'Wood look or pale stone'], ['glue', 'Durostick Gold', 'About 5 mm, on floor and tile'], ['level', 'Planogel Rheo', 'Only where the floor is not flat'], ['base', 'Screed', 'Dry and cured']]),
  stack('Bathroom floors and showers', [['epoxy', 'Fugalite Color', 'Epoxy grout, 2 or 3 mm joints'], ['tile', 'Tile', 'Ivory stone, patterned in showers'], ['glue', 'H40 Gel', 'About 5 mm, 4 mm on walls'], ['level', 'Planogel Rheo', 'Only over new heating, not in showers'], ['membrane', 'Existing waterproofing', 'Already done, check before tiling'], ['base', 'Screed or cement plaster', 'With the fall to the drain']]),
  stack('Terraces and steps', [['cement', 'Fugabella Color', 'Cement grout, 5 mm joints'], ['tile', 'Tile', 'Beige or pale stone'], ['glue', 'Durostick Gold', 'About 6 mm, no gaps'], ['level', 'Keralevel', 'If needed. Outdoor type, up to 10 mm'], ['base', 'Concrete or screed', 'With a fall of 1.5 to 2%']]),
  stack('Pool, coping and bench', [['epoxy', 'Fugalite Color', 'Epoxy grout, 5 mm joints'], ['tile', 'Tile', 'Grey floor, pale walls'], ['fast', 'H40 Advanced', 'About 6 mm, no gaps'], ['membrane', 'Existing waterproofing', 'Already done, water-test it first'], ['base', 'Concrete shell', 'Already prepared']]),
];

// Each category is a part of the house, and each colour a collection. The code of a tile is its place in this list.
const COLOURS = { Skyline: '#d29a5f', 'Limestone Ice': '#a9c6d6', 'Limestone Beige': '#ecd08f', 'Limestone Ash': '#7f8b96', 'Cortina Stone Avorio': '#e8c4d2', 'Cortina Stone Millerighe': '#b4467a', 'Universal Provence': '#2563a8' };
const CATEGORIES = [
  ['Bedrooms and learning space', 'Warm wood look, laid as long planks.', ['Skyline Native 20×120']],
  ['Hall, living, kitchen and laundry', 'One pale veined stone through all open rooms, in three sizes.', ['Limestone Ice 120×120', 'Limestone Ice 60×120', 'Limestone Ice 60×60']],
  ['Bathrooms and toilets', 'Ivory stone on the floor, fine ribs and one patterned accent on the walls. The side walls of bathrooms 1 and 2 are painted.', ['Cortina Stone Avorio 120×120', 'Cortina Stone Avorio 60×60', 'Cortina Stone Millerighe Avorio 60×120', 'Universal Provence 60×120']],
  ['Terraces and porch', 'Beige stone around the house and pool. The porch continues the indoor floor.', ['Limestone Beige 120×120', 'Limestone Beige 60×120 outdoor', 'Limestone Ice 60×120 outdoor']],
  ['Pool', 'Grey floor and pale walls.', ['Limestone Ash 80×160', 'Limestone Ice 80×160']],
];
const order = CATEGORIES.flatMap(([, , names]) => names);
const missing = Object.keys(tiling.tiles).filter((name) => !order.includes(name));
if (missing.length) throw new Error(`Tiles without a category: ${missing}`);
const codeOf = (name) => `T${order.indexOf(name) + 1}`;
const colourOf = (name) => Object.entries(COLOURS).find(([start]) => name.startsWith(start))[1];
const dark = (name) => /Ash|Millerighe|Provence/.test(name);
const badge = (name) => `<span class="tile-code" style="background:${colourOf(name)}${dark(name) ? ';color:#fff' : ''}">${codeOf(name)}</span>`;

const card = (name) => {
  const tile = tiling.tiles[name];
  const [w, h] = tile.size.split(' × ').map(Number).sort((a, b) => b - a);
  const areas = tiling.areas.filter((a) => a.tile === name);
  const patterns = [...new Set(areas.map((a) => a.pattern).filter((p) => p !== 'The same'))];
  return `<figure class="tile-card"><img src="images/${tile.image}.jpg" alt="Computer render of ${name.replace(' outdoor', '')} as laid"><figcaption>
<strong>${badge(name)} ${name.replace(' outdoor', '')}</strong>
<div class="tile-size"><svg class="tile-shape" viewBox="0 0 162 126" role="img" aria-label="${w} by ${h} centimetres"><rect x="1" y="${n((126 - h) / 2)}" width="${w}" height="${h}" style="fill:${colourOf(name)}"/></svg><span>${tile.size} cm<br>${tile.finish}</span></div>
<p>${tile.look}. ${patterns.join('. ')}.</p>
<ul>${areas.map((a) => `<li>${a.place}: <b>${n(a.area)}&nbsp;m²</b></li>`).join('')}</ul>
<p class="tile-price"><b>${unitEuro(tile.price)}</b> per m², ${tile.listed ? 'shop price' : 'estimate'}</p></figcaption></figure>`;
};

// The plans show every tile of the model, coloured by collection.
const KINDS = { plank: 'Skyline', stone120: 'Limestone Ice', stone120x60: 'Limestone Ice', grip60: 'Limestone Ice', steps: 'Limestone Ice', sand120: 'Limestone Beige', poolgrey: 'Limestone Ash', marblefloor: 'Cortina Stone Avorio' };
const floors = {};
for (const [kind, axis, , , points] of model.tiles) {
  if (axis !== 2 || !KINDS[kind]) continue;
  (floors[KINDS[kind]] ??= []).push(`M${points.map(([x, y]) => `${n(x)},${n(y)}`).join('L')}z`);
}
// Tiled walls, seen from above as lines.
const wallLines = [['marblewall', 'Cortina Stone Millerighe'], ['pattern', 'Universal Provence']].map(([kind, name]) => {
  const lines = new Set(model.tiles.filter(([k, axis]) => k === kind && axis < 2).map(([, axis, , at, points]) => {
    const along = points.map((p) => p[0]);
    const [a, b] = [Math.min(...along), Math.max(...along)].map((v) => n(v, 0));
    return axis === 0 ? `M${n(at, 0)},${a}V${b}` : `M${a},${n(at, 0)}H${b}`;
  }));
  return `<path d="${[...lines].join('')}" style="fill:none;stroke:${COLOURS[name]};stroke-width:6"/>`;
}).join('');
const mark = (name, x, y) => `<g transform="translate(${x} ${y})"><rect x="-19" y="-12" width="38" height="24" rx="12" style="fill:${colourOf(name)};stroke:#1d2630;stroke-width:1.2"/><text class="tile-mark" y="6" style="fill:${dark(name) ? '#fff' : '#1d2630'}">${codeOf(name)}</text></g>`;
const middle = (id) => {
  const { outline } = house.rooms.find((r) => r.id === id);
  return [0, 1].map((k) => (Math.min(...outline.map((p) => p[k])) + Math.max(...outline.map((p) => p[k]))) / 2);
};
const [WOOD, ICE120, ICE60120, ICE60, AVORIO120, AVORIO60, RIBS, PATTERN, BEIGE120, BEIGE60, ICEOUT, ASH, ICE80] = order;
const row = (names, x, y) => names.map((name, i) => mark(name, x + (i - (names.length - 1) / 2) * 42, y)).join('');
const marks = [
  ...['bed1', 'learning', 'bed2'].map((id) => row([WOOD], ...middle(id))),
  row([ICE120, ICE60120, ICE60], 1000, 560), row([ICE120, ICE60120, ICE60], 1060, 735), row([ICE120, ICE60120, ICE60], 560, 627),
  ...['utility', 'pantry'].map((id) => row([ICE60], ...middle(id))),
  row([ICEOUT], 560, 818), row([ICEOUT], 900, 818),
  ...['bath1', 'bath2'].map((id) => row([AVORIO120], ...middle(id))),
  ...['bath3', 'wc1', 'wc2'].map((id) => row([AVORIO60], ...middle(id))),
];
const plan = (view, extra, label) => `<svg class="plan" viewBox="${view.join(' ')}" role="img" aria-label="${label}">${Object.entries(floors).map(([name, d]) => `<path d="${d.join('')}" style="fill:${COLOURS[name]};stroke:#fff;stroke-width:1"/>`).join('')}${house.rooms.map((r) => `<polygon points="${r.outline.map((p) => p.join(',')).join(' ')}" style="fill:none;stroke:#1d2630;stroke-width:2"/>`).join('')}${wallLines}${extra}</svg>`;
const key = (names) => `<p class="key">${names.map((name) => `<b class="${/Millerighe|Provence/.test(name) ? '' : 'dot'}" style="background:${COLOURS[name]}"></b>${name}${/Millerighe|Provence/.test(name) ? ' on walls' : ''}`).join('')}</p>`;
const housePlan = plan([85, 374, 1470, 466], marks.join(''), 'Floor plan with every floor tile, coloured by collection');
// The strip of the west terrace that the SketchUp model does not have: 0.593 m wide, in square metres.
const extraEnd = (28 * (405.2 - 71.1)) * house.plan.metresPerUnit ** 2;
// The open rain channels in the concrete of the pool deck and the west terrace, placed from the aerial photos: about 10 cm accurate.
const line = (d, colour, width) => `<path d="${d}" style="fill:none;stroke:${colour};stroke-width:${width}"/>`;
const CHANNELS = ['M514,173.1 H1536.35 V-133', `M${channel.lines[2].from},173.65 H419.3`].map((d) => line(d, '#fff', 9) + line(d, '#1668c7', 5)).join('');
// The same, measured from edges of the model, for SketchUp and the tiler.
const say = (text, x, y, anchor = 'start') => `<text x="${x}" y="${y}" style="font-size:25px;font-weight:700;fill:#1d2630;stroke:#fff;stroke-width:7;paint-order:stroke;text-anchor:${anchor}">${text}</text>`;
const upright = (x, a, b) => line(`M${x},${a} V${b} M${x - 9},${a} h18 M${x - 9},${b} h18`, '#c92a2a', 3.5);
const across = (y, a, b) => line(`M${a},${y} H${b} M${a},${y - 9} v18 M${b},${y - 9} v18`, '#c92a2a', 3.5);
const tick = ([a, b], [c, d]) => line(`M${n(a)},${n(b)} L${n(c)},${n(d)}`, '#1d2630', 2.5);
const coverMarks = coverJoints.flatMap((list, i) => list.map((v) => (i === 1 ? tick([1529, v], [1544, v]) : tick([v, 166], [v, 181])))).join('');
const channelPlan = plan([-103, -145, 1828, 480], [
  CHANNELS, coverMarks, upright(130, 71.1, 173.65), upright(1300, 68.8, 173.1), across(-60, 1428.1, 1536.35),
  say('2.17 m', 142, 132), say('2.21 m', 1288, 132, 'end'), say('2.29 m', 1482, -72, 'middle'),
  say(`West terrace: ${n(tiling.channel.metres[2])} m`, 167, 212, 'middle'), say(`Long part: ${n(tiling.channel.metres[0])} m`, 640, 212, 'middle'), say(`Short: ${n(tiling.channel.metres[1])} m`, 1550, 60),
].join(''), 'Plan of the two rain channels, measured from the tile edges');
// The cover of the channels: a section in millimetres, and the steel from below.
const box = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" style="fill:${fill};stroke:#1d2630;stroke-width:0.6"/>`;
const word = (text, x, y, anchor = 'start') => `<text x="${x}" y="${y}" style="font-size:8px;fill:#1d2630;text-anchor:${anchor}">${text}</text>`;
const lead = (d) => `<path d="${d}" style="fill:none;stroke:#1d2630;stroke-width:0.6"/>`;
const span = (d) => `<path d="${d}" style="fill:none;stroke:#c92a2a;stroke-width:0.9"/>`;
const [CONCRETE, MORTAR, STEEL, STONE, GLUE] = ['#c3c8ce', '#a08f7c', '#5c7fa3', COLOURS['Limestone Beige'], '#8fb0c9'];
const [C, TOP] = [160, 40]; // middle of the channel and the finished floor
const section = `<svg viewBox="0 0 320 150" role="img" aria-label="Section of the rain channel with its tile cover">
<rect width="320" height="150" style="fill:#fff"/>
<path d="M10,${TOP + 15} H${C - 60} V135 H${C + 60} V${TOP + 15} H310 V148 H10 z" style="fill:${CONCRETE};stroke:#1d2630;stroke-width:0.6"/>
${[[C - 60, 1], [C + 60, -1]].map(([x, s]) => `<path d="M${x},${TOP + 25} h${s * 8} v10 l${-s * 8},9 z" style="fill:${MORTAR};stroke:#1d2630;stroke-width:0.6"/>`).join('')}
${[[10, C - 64], [C + 64, 310]].map(([a, b]) => box(a, TOP + 9, b - a, 6, GLUE) + box(a, TOP, b - a, 9, STONE)).join('')}
${box(C - 59, TOP + 15, 118, 10, STEEL)}${box(C - 50, TOP + 11, 100, 4, STEEL)}${box(C - 50, TOP + 9, 100, 2, GLUE)}${box(C - 55, TOP, 110, 9, STONE)}
${[-59.5, 59.5].map((x) => `<path d="M${C + x},${TOP - 9} v5 m-2.5,-3 l2.5,3.5 l2.5,-3.5" style="fill:none;stroke:#1668c7;stroke-width:1.4"/>`).join('')}
${span(`M${C - 55},24 h110 M${C - 55},20 v8 M${C + 55},20 v8`)}${word('Tile strip 11 cm', C, 18, 'middle')}
${word('Water runs in,', 8, 14)}${word('gap 9 mm each side', 8, 24)}${lead(`M82,21 L${C - 63},${TOP - 7}`)}
${word('Floor tile', 268, 34)}
${word('Steel plate 100 × 4 mm,', C, 84, 'middle')}${lead(`M${C},76 V${TOP + 13}`)}
${word('on feet of 10 × 10 mm', C, 95, 'middle')}
${word('Channel in the concrete', C, 126, 'middle')}
${word('Mortar edge', 30, 88)}${lead(`M75,85 L${C - 56},${TOP + 32}`)}
</svg>`;
const below = `<svg viewBox="0 0 320 62" role="img" aria-label="Steel of one cover seen from below">
<rect width="320" height="62" style="fill:#fff"/>
${box(20, 16, 280, 23.3, '#9db6cf')}${[0, 1, 2, 3, 4, 5].map((i) => box(20 + 23.3 + i * 46.7 - 1.6, 13.7, 3.2, 28, STEEL)).join('')}
${span('M43.3,8 h46.7 M43.3,5 v6 M90,5 v6')}${word('20 cm', 95, 11)}
${span('M20,50 h280 M20,47 v6 M300,47 v6')}${word('1.22 m, like the tile', 160, 60, 'middle')}
</svg>`;
const wallEnd = channel.lines[2].from;
const outsidePlan = plan([-145, -190, 1880, 790], [across(232, wallEnd, 123.6), say('4.4 m?', (wallEnd + 123.6) / 2, 268, 'middle'), row([BEIGE60], 240, 130), row([BEIGE60], 1560, 0), row([BEIGE120], 584, 370), row([BEIGE120], 1240, 480), row([BEIGE120], 404, 480), row([BEIGE120], 765, 470), row([ASH, ICE80], 988, -40), CHANNELS].join(''), 'Plan of the terraces and pool with every floor tile, coloured by collection');

// Rows of planks along a wall of 4.75 m, by the position of the first joint.
const PLANK = 1.224;
// The plank rows of a room, counted from the door and measured in cm from the model, with the new cuts.
const CM = 2.1167;
const plankRows = ({ name, between: [lo, hi], start, mirror, strip, corners }) => {
  const { length, joint, repeat } = tiling.planks;
  const planks = model.tiles.filter(([kind, axis, , at]) => kind === 'plank' && axis === 2 && at > -0.05).map(([, , , , points]) => {
    const [x, y] = [0, 1].map((k) => points.map((p) => p[k] * CM));
    return { left: Math.min(...x), right: Math.max(...x), window: Math.min(...y), wall: Math.max(...y) };
  }).filter((p) => p.left > lo && p.right < hi);
  const byRow = Object.values(Object.groupBy(planks, (p) => Math.round(p.left))).map((list) => ({
    left: Math.min(...list.map((p) => p.left)), right: Math.max(...list.map((p) => p.right)), window: Math.min(...list.map((p) => p.window)), wall: Math.max(...list.map((p) => p.wall)), planks: list,
  })).sort((a, b) => (mirror ? 1 : -1) * (a.left - b.left));
  const beside = strip ? byRow.shift().planks.sort((a, b) => b.wall - a.wall) : [];
  if (byRow.length !== 24) throw new Error(`${name}: ${byRow.length} rows`);
  // Rows a few millimetres out of line start level with the others. A row that stops one small piece short of its neighbours runs on to their line.
  const startAt = (own) => Math.min(...byRow.map((r) => r.wall).filter((v) => Math.abs(v - own) < 1));
  const endAt = (own) => {
    const further = byRow.map((r) => r.window).filter((v) => own - v > 2 && own - v < 6);
    return further.length ? Math.min(...further) : Math.max(...byRow.map((r) => r.window).filter((v) => Math.abs(v - own) < 0.3));
  };
  let before;
  const rows = byRow.map((r, i) => {
    const wall = startAt(r.wall);
    const window = endAt(r.window);
    const first = start[i] ?? repeat[(i - start.length) % repeat.length];
    const pieces = [];
    for (let at = wall; at - window > 0.05; at -= pieces.at(-1).size + joint) pieces.push({ from: at, size: Math.min(pieces.length ? length : first, at - window) });
    // The maker allows shifts of 6, 15 or 20 cm between neighbouring rows
    const place = (wall - first) % (length + joint);
    const apart = Math.abs(place - before);
    const shift = Math.min(apart, length + joint - apart);
    if (i && ![6, 15, 20].some((allowed) => Math.abs(shift - allowed) < 0.3)) throw new Error(`${name}, row ${i + 1}: shifted by ${n(shift)} cm`);
    before = place;
    const last = pieces.at(-1).size;
    if (Math.min(first, last) < 20) throw new Error(`${name}, row ${i + 1}: end piece of ${n(Math.min(first, last))} cm`);
    if (pieces.length - 2 !== (strip ? 2 : 3) - (i === 0)) throw new Error(`${name}, row ${i + 1}: ${pieces.length} planks`);
    return { ...r, wall, window, first, last, pieces };
  });
  // A wall corner inside a row leaves an L-shaped piece, whose short side ends level with the next row on that side
  for (const { row, piece, side, width } of corners) {
    const own = rows[row - 1];
    const next = rows[row - 1 + (side === 'door' ? -1 : 1)];
    const depth = piece === 'first' ? own.wall - next.wall : next.window - own.window;
    if (depth < 5) throw new Error(`${name}, row ${row}: no wall corner`);
    own.corner = { piece, side, width, depth, short: own[piece] - depth };
  }
  return { rows, beside };
};
const plankRooms = tiling.planks.rooms.map((room) => ({ ...room, ...plankRows(room) }));
const inCm = (v) => n(v).replace('.0', '');
const pieceSize = (row, piece) => inCm(row[piece]) + (row.corner?.piece === piece ? ` / ${inCm(row.corner.short)}` : '');

// Plan of a plank floor, window at the top and entry door on the side of row 1.
const plankPlan = ({ name, rows, beside, door, mirror }) => {
  const all = [...rows, ...beside];
  const [left, right] = [Math.min(...all.map((r) => r.left)), Math.max(...all.map((r) => r.right))];
  const [top, wall] = [Math.min(...rows.map((r) => r.window)) - 26, Math.max(...rows.map((r) => r.wall))];
  const box = (r, from, size, colour) => `<rect x="${n(r.left - left)}" y="${n(from - size - top)}" width="${n(r.right - r.left)}" height="${n(size)}" style="fill:${colour}"/>`;
  const around = (r, { from, size }, colour) => {
    const { piece, side: at, width, depth } = r.corner;
    const [a, b, inner] = (at === 'door') !== Boolean(mirror) ? [r.left, r.right, r.right - width] : [r.right, r.left, r.left + width];
    const [full, cut, end] = piece === 'last' ? [from - size, from - size + depth, from] : [from, from - depth, from - size];
    return `<path d="M${[[a, full], [inner, full], [inner, cut], [b, cut], [b, end], [a, end]].map(([x, y]) => `${n(x - left)},${n(y - top)}`).join('L')}z" style="fill:${colour};stroke:#fff;stroke-width:1.5"/>`;
  };
  const label = (r, y, text) => `<text transform="translate(${n((r.left + r.right) / 2 - left + 5)} ${n(y - top)}) rotate(-90)">${text}</text>`;
  const parts = rows.map((r, i) => r.pieces.map((p, k) => {
    const colour = ['#dba66e', '#d29a5f', '#e2b27d'][(i * 2 + k) % 3];
    return r.corner && k === (r.corner.piece === 'last' ? r.pieces.length - 1 : 0) ? around(r, p, colour) : box(r, p.from, p.size, colour);
  }).join('')
    + (r.right - r.left > 19 ? label(r, r.wall - 3 - (r.corner?.piece === 'first' ? r.corner.depth : 0), inCm(r.first)) + label(r, r.window + 36 + (r.corner?.piece === 'last' ? r.corner.depth : 0), inCm(r.last)) : ''));
  const strip = beside.map((p) => box(p, p.wall, p.wall - p.window, '#c9c2b8') + label(p, p.wall - 3, inCm(p.wall - p.window)));
  const y = wall - top;
  const side = right - left;
  const middle = (r) => n((r.left + r.right) / 2 - left);
  return `<div><p><strong>${name}</strong></p><svg class="plank-plan" viewBox="${mirror ? -24 : -1} 0 ${n(side + 25)} ${n(y + 24)}" role="img" aria-label="${name}: plank rows with the length of the first and last piece">${parts.join('')}${strip.join('')}
<text class="side" x="${n(side / 2)}" y="16">Window</text><text class="side" x="${n(side / 2)}" y="${n(y + 19)}">Start here</text>
<text class="side" x="${n(Number(middle(rows[0])) + (mirror ? 10 : -8))}" y="${n(y + 19)}">Row 1</text><text class="side" x="${n(mirror ? side - 26 : 26)}" y="${n(y + 19)}">Row 24</text>
<rect class="door" x="${n(mirror ? -8 : side + 3)}" y="${n(y - door[1])}" width="5" height="${n(door[1] - door[0])}"/><text class="side" transform="translate(${n(mirror ? -12 : side + 21)} ${n(y - (door[0] + door[1]) / 2)}) rotate(-90)">Entry door</text></svg></div>`;
};

// An L-shaped piece at a scale of 3 to the centimetre, lying as in the plan, with the corner to cut away dashed.
const cornerPiece = ({ name, mirror }, row, i) => {
  const { piece, side, width, depth, short } = row.corner;
  const long = row[piece];
  const wide = tiling.planks.width;
  const K = 3;
  const [X, Y, W, H, D] = [32, 22, wide * K, long * K, depth * K];
  const cutRight = (side === 'door') !== Boolean(mirror);
  const last = piece === 'last';
  const inner = cutRight ? X + W - width * K : X + width * K;
  const [keep, cut] = cutRight ? [X, X + W] : [X + W, X];
  const [full, step, end] = last ? [Y, Y + D, Y + H] : [Y + H, Y + H - D, Y];
  const across = (x, y, text) => `<text x="${n(x)}" y="${n(y)}">${text}</text>`;
  const along = (right, y, text) => `<text transform="translate(${n(right ? X + W + 15 : X - 7)} ${n(y)}) rotate(-90)">${text}</text>`;
  const edge = last ? full - 6 : full + 15;
  return `<figure><svg class="corner-piece" viewBox="0 0 ${n(X * 2 + W)} 290" role="img" aria-label="${name}, row ${i + 1}: ${inCm(long)} cm long, ${inCm(short)} cm on the short side"><path d="M${[[keep, full], [inner, full], [inner, step], [cut, step], [cut, end], [keep, end]].map(([x, y]) => `${n(x)},${n(y)}`).join('L')}z" style="fill:#dba66e"/>
<path class="cut" d="M${n(inner)},${n(full)}H${n(cut)}V${n(step)}"/>
${across((keep + inner) / 2, edge, inCm(wide - width))}${across((inner + cut) / 2 + (width < 3 ? (cutRight ? 5 : -5) : 0), edge, inCm(width))}${across(X + W / 2, last ? end + 15 : end - 6, inCm(wide))}
${along(!cutRight, Y + H / 2, inCm(long))}${along(cutRight, (full + step) / 2, inCm(depth))}${along(cutRight, (step + end) / 2, inCm(short))}</svg>
<figcaption><strong>${name}, row ${i + 1}</strong>${last ? 'Last piece, at the window' : 'First piece, at the start line'}</figcaption></figure>`;
};
const cornerPieces = plankRooms.flatMap((room) => room.rows.flatMap((r, i) => (r.corner ? [cornerPiece(room, r, i)] : [])));
if (cornerPieces.length !== 7) throw new Error(`${cornerPieces.length} corner pieces, the text says seven`);

// Joint width and grout colour for each part of the house.
const JOINTS = [
  ['Bedrooms 1 and 2, learning space', '2 mm', 'yes', '#a47a4e', 'Light brown, one shade darker than the planks', 'Long planks with ground edges. A thin joint close to the tile colour keeps the look of wood.'],
  ['Hall, living, dining and kitchen', '3 mm', 'no', '#b9b5aa', 'Warm light grey, one shade darker than the stone', 'Three sizes meet here and each side may be up to 1 mm off, so a 2 mm joint would not stay even. The mid tone hides kitchen dirt.'],
  ['Laundry and pantry', '3 mm', 'no', '#b9b5aa', 'The same warm light grey', 'Continues the living floor without a break.'],
  ['Bathrooms 1, 2 and 3 and toilets, floor', '3 mm', 'no', '#cdc3b1', 'Beige-ivory, one shade darker than the stone', 'Epoxy grout needs the room to fill the full depth. White would show limescale and dirt first.'],
  ['Ribbed walls', '2 mm', 'yes', '#e6dfd0', 'Ivory, the same as the tile', 'Walls carry no weight and move little. The joint disappears between the ribs.'],
  ['Patterned walls', '2 mm', 'yes', '#cfc9bf', 'Light grey-beige', 'The pattern should run on from tile to tile. A white or dark joint would cut it up.'],
  ['Veranda, patios, pool deck, west terrace, steps', '5 mm', 'no', '#c9b48c', 'Sand beige, close to the tile', 'Sun moves the tiles every day. Narrow joints outdoors crack and let water in.'],
  ['Front porch and laundry terrace', '5 mm', 'no', '#b9b5aa', 'Warm light grey, as indoors', 'The same reason. The colour carries the indoor floor outside.'],
  ['Pool floor, coping and bench', '5 mm', 'no', '#8d949a', 'Mid grey, as the tile', 'Epoxy grout must fill the joint fully under water.'],
  ['Pool walls and step fronts', '5 mm', 'no', '#c3c8c8', 'Pale grey, as the tile', 'The same joint, so that the lines meet. Pale grey stays cleaner at the water line than white.'],
];
const swatch = (colour) => `<span class="swatch" style="background:${colour}"></span>`;

// Slip rating of each place: with shoes (R) and with bare wet feet (A to C).
const SLIP = [
  ['Bedrooms, learning space', 'Skyline Native 20×120', 'R10, A+B', 'Dry floor, no special need', 'Good'],
  ['Hall, living, kitchen, laundry, pantry', 'Limestone Ice 120×120', 'R10, A+B', 'Some water and cooking oil', 'Good'],
  ['Bathroom and toilet floors', 'Cortina Stone Avorio 120×120', 'R10, A+B', 'Showers: B', 'Good'],
  ['Bathroom walls, pattern', 'Universal Provence 60×120', 'R9, A', 'Walls only', 'Good on walls. Do not use it on a wet floor'],
  ['Veranda and patios', 'Limestone Beige 120×120', 'R10, A+B', 'Barefoot from the pool: B', 'Good under the roof. For the open parts, the R11 outdoor finish is safer, but only in 60×120'],
  ['Pool deck, west terrace, steps', 'Limestone Beige 60×120 outdoor', 'R11, A+B+C', 'Around a pool: B', 'Very good'],
  ['Front porch, laundry terrace', 'Limestone Ice 60×120 outdoor', 'R11, A+B+C', 'Rain and shoes', 'Very good'],
  ['Pool floor', 'Limestone Ash 80×160', 'R10, A+B', 'Pool floor: A, or B where shallow', 'Good'],
  ['Pool steps and bench, under water', 'Limestone Ash 80×160', 'R10, A+B', 'Steps into water: C, in public pools', 'Your choice: smoother and easier to clean. Add a handrail and a contrasting edge'],
  ['Pool coping, above water', 'Limestone Ash 80×160', 'R10, A+B', 'Pool edge: C, in public pools', 'Kept so that the joints line up. An anti-slip treatment can be added later'],
];

const CSS = `
.tile-code { display: inline-block; min-width: 18pt; padding: 0 5pt; border-radius: 8pt; text-align: center; font-weight: 700; color: #1d2630; white-space: nowrap; }
.tile-mark { font-size: 16px; font-weight: 700; text-anchor: middle; }
.tile-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6mm; margin: 4pt 0 0; } h2.page { margin-top: 0; }
.tile-card { margin: 0; break-inside: avoid; border: .5pt solid #c9d1d9; border-radius: 4pt; overflow: hidden; }
.tile-card img { display: block; width: 100%; height: 24mm; object-fit: cover; }
.tile-card figcaption { margin: 0; padding: 5pt 7pt 6pt; font-size: 8.6pt; line-height: 1.3; }
.tile-card figcaption > strong { display: block; font-size: 9.6pt; margin-bottom: 4pt; }
.tile-card p { margin: 0 0 3pt; } .tile-card ul { margin: 0 0 3pt; padding-left: 11pt; } .tile-card li { margin: 0; }
.tile-stacks { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6mm; margin: 4pt 0 8pt; break-inside: avoid; } .tile-stack > strong { display: block; margin-bottom: 4pt; }
.tile-layer { color: #1d2630; padding: 4pt 7pt; margin-bottom: 1.5pt; font-size: 8.8pt; line-height: 1.3; }
.swatch { display: inline-block; width: 22pt; height: 11pt; border: .5pt solid #55616d; border-radius: 2pt; vertical-align: -1.5pt; margin-right: 5pt; }
.corner-pieces { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4mm; margin: 8pt 0; } .corner-pieces figure { margin: 0; font-size: 9pt; } .corner-pieces strong { display: block; } .corner-piece { display: block; width: 100%; height: auto; } .corner-piece text { font-size: 12px; text-anchor: middle; fill: currentColor; } .corner-piece .cut { fill: none; stroke: currentColor; stroke-dasharray: 3 2; }
.plank-plans { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5mm; margin: 4pt 0 6pt; break-inside: avoid; } .plank-plans p { margin: 0 0 3pt; } .plank-plan { display: block; width: 100%; height: auto; } .plank-plan rect { stroke: #fff; stroke-width: 1.5; } .plank-plan text { font-size: 13px; fill: #2b1c0e; } .plank-plan .side { font-size: 15px; font-weight: 600; text-anchor: middle; fill: currentColor; } .plank-plan .door { fill: currentColor; stroke: none; }
.channel-views figcaption strong, .drawing > strong { display: block; } .drawing svg { width: 100%; height: auto; } .channel-views { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin-bottom: 6pt; } .tile-size { display: flex; gap: 7pt; align-items: center; margin-bottom: 4pt; } .tile-shape { flex: none; width: 52pt; height: 40pt; } .tile-shape rect { stroke: #55616d; stroke-width: 1; }
`;

await publish('tiling-spec', `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tiling specification</title>
<style>${STYLE}${CSS}.rooms { grid-template-columns: 1fr 1fr; gap: 3mm 8mm; } .rooms figure { margin: 0; } .rooms img { width: 100%; height: 73mm; object-fit: cover; }
</style></head><body>
<h1>Tiling specification</h1>
<p class="meta">Indoor floors and walls, terraces and pool. Positions, sizes and patterns follow your SketchUp model (December 2026), except the end of the west terrace. For pricing and for the tiler.</p>
<p>All tiles are porcelain by ${tiling.maker}. The names come from your short list, matched to the tile pictures in the model. Tiles on the list but not in the model are left out. Each tile has a code, T1 to T${order.length}, and each collection a colour. The tile pictures are computer renders, not photos, so compare real samples before ordering. All size drawings are at one scale. Areas are net, without waste.</p>
<p class="note"><strong>Budget: about ${hundred(tileTotal)}, tiles, laying and VAT included.</strong> ${hundred(tileCost.indoor.total)} indoors, ${hundred(tileCost.terraces.total)} for the terraces and ${hundred(tileCost.pool.total)} for the pool. Likely range ${hundred(tileTotal - tileMargin)} to ${hundred(tileTotal + tileMargin)}.</p>

<h2>Where each tile goes: the house</h2>
${housePlan}
${key(['Skyline', 'Limestone Ice', 'Limestone Beige', 'Cortina Stone Avorio', 'Cortina Stone Millerighe', 'Universal Provence'])}

<h2 class="page">Where each tile goes: terraces and pool</h2>
${outsidePlan}
${key(['Limestone Beige', 'Limestone Ash', 'Limestone Ice'])}
<p class="meta">T13 is on the pool walls and step fronts, which the plan shows only from above. The house is shown for orientation. <strong style="color:#1668c7">Blue lines: the open rain channels in the pool deck and the west terrace,</strong> ${n(channelLength, 0)} m together. They get loose covers with the same tile on top. Do not tile over the channels themselves.</p>
${terraceCheck(`From the corner pillar to the end wall (red) this plan uses about 4.4 m, as measured in three drone photos, to within about 20 cm. The SketchUp file has 3.82 m. The longer terrace needs ${n(extraEnd)} m² more tiles, and they are in the order. At the wall the rows end with a piece of 1.13 m, and every second row with one of about 30 cm. Measure with a tape, then order, and cut these end pieces last. If the short ones come out under 20 cm, share the cut with the other end of the row.`)}

<h2 class="page">Rain channels: exact position</h2>
${channelPlan}
<p class="meta" style="margin-top:4mm">Red: distance from the tile edge to the middle of the channel. Both long channels are on one line, on a tile joint. Placed from the aerial photos, to about 10 cm, so measure on site before tiling. Small dark marks: joints between the covers, in line with the tiles.</p>
${table(['Channel', 'Measure from', 'To its middle', 'Which joint', 'Length'], [
  ['West terrace', 'Edge of the terrace on the pool side', '2.17 m', 'The fourth joint: after one narrow row and three full rows', `${n(channel.metres[2])} m, from the end wall to the top step. Check it with the terrace`],
  ['Pool deck, long part', 'Line between the grey pool border and the beige tiles, on the house side', '2.21 m', 'The same joint', `${n(channel.metres[0])} m, from the foot of the west steps to the corner`],
  ['Pool deck, short part', 'Line between grey and beige tiles, at the barbecue end of the pool', '2.29 m', 'An upright joint in every second row', `${n(channel.metres[1])} m, from the corner to the outer edge of the deck`],
], 'tight')}
<p style="max-width:none"><strong>In SketchUp:</strong> press T, click the edge in the table, move towards the channel, type the distance (2.21m) and press Enter. That guide is the middle. Draw a rectangle 13 cm wide along it, 6.5 cm on each side, make it a group, raise it 2 mm with Push/Pull and paint it dark grey. Copy it, make the copy 11 cm wide, raise it 1 mm more and paint it with the terrace tile. The two thin dark lines are the gaps for the water. The tiles below need no cutting.</p>
<p style="max-width:none"><strong>Two tiles to change there too:</strong> at the top of the west steps, two pieces of about 58 × 61 cm are Limestone Ice in the model, one of them beside the channel. This plan and the order list use Limestone Beige, as on the rest of the terrace.</p>

<h2 class="page">Rain channels with their tile covers</h2>
<div class="channel-views">
<figure class="render"><img src="images/render-channel-both.jpg" alt="Computer render by day from above the west terrace, with the tile covers of both rain channels in one line"><figcaption><strong>Both rain channels, by day</strong>From above bedroom 1, on one line. The west terrace is in front, and the pool deck is below the steps. The pergola is left out here.</figcaption></figure>
<figure class="render"><img src="images/render-channel.jpg" alt="Computer render by day of the pool deck, with a cover of the same tile over the rain channel and a thin gap on each side"><figcaption><strong>Corner of the rain channel</strong>At the barbecue end of the pool. Only two thin lines show.</figcaption></figure>
</div>
<div class="channel-views"><div class="drawing"><strong>Cut through the channel</strong>${section}</div><div class="drawing"><strong>Steel of one cover, from below</strong>${below}
<ul class="tight">
<li><strong>${covers} covers:</strong> ${wholeCovers} as long as the tile, 1.22 m, and ${cutCovers.length} cut ones, about ${cutCovers.map((m) => n(m, 2)).join(', ')} m.</li>
<li><strong>In line with the floor:</strong> the covers end at the joints of the tile row on the pool side.</li>
<li><strong>Steel:</strong> AISI 316, with a foot every 20 cm so that the tile does not crack.</li>
<li><strong>Tile:</strong> ${channel['strips per tile']} strips from one tile, so ${stripTiles} tiles. They are in the order.</li>
<li><strong>Loose:</strong> each cover weighs about 8 kg and lifts out with two small hooks.</li>
<li><strong>Fitting:</strong> by the tiler, with the terrace tiles. There are no other channels.</li>
</ul></div></div>
${CATEGORIES.map(([title, text, names], i) => `<h2${[1, 4].includes(i) ? '' : ' class="page"'}>${title}</h2>
<p style="margin:0">${text}</p>
<div class="tile-cards">${names.map(card).join('\n')}</div>`).join('\n')}

<h2 class="page">Tiling schedule</h2>
${table(['Code', 'Place', 'Tile', 'Finish', 'Pattern', 'Area'], TILE_GROUPS.flatMap(([group]) => [
  ...tiling.areas.filter((a) => a.group === group).map((a) => [badge(a.tile), a.place, a.tile.replace(' outdoor', ''), tiling.tiles[a.tile].finish, a.pattern, `${n(a.area)} m²`]),
  { total: ['', { indoor: 'Indoor', terraces: 'Terraces', pool: 'Pool' }[group], '', '', '', `${n(tileCost[group].area)} m²`] },
]), 'tight dense')}
<p class="meta">Areas are measured from the SketchUp model, without waste. Only the end of the west terrace comes from the drone photos. Outdoor steps have tiles on the treads only, and the uprights are plaster. The seat in front of the veranda is plaster too. The garden stairs and the side path have no tiles in the model and are not counted. Skirting in the other rooms is counted under building work.</p>

<h2 class="page">Joints and grout colour in each room</h2>
<p><strong>2 mm is right for the bedrooms and indoor walls, but not everywhere.</strong> The maker allows each tile side to be up to 1 mm longer or shorter, so on floors with large or mixed tiles 3 mm looks more even than 2 mm. Outdoors and in the whole pool use 5 mm.</p>
<p class="note"><strong>The SketchUp model has 2 mm joints everywhere.</strong> With the joints below, the tiles need more room: about 9 cm over the 36 m of west terrace and veranda, 3 cm along the pool and 1 cm over ten living room tiles. Keep the starting points and take the difference from the cut tiles at the ends. <strong>In the pool, the floor, steps, bench, coping and walls must all have exactly 5 mm, or the lines will not meet.</strong></p>
${table(['Place', 'Joint', '2\u00a0mm?', 'Grout colour', 'Why'], JOINTS.map(([place, joint, two, colour, name, why]) => [place, `<strong>${joint.replace(' ', '\u00a0')}</strong>`, two === 'yes' ? 'Yes' : 'No', `${swatch(colour)}${name}`, why]), 'tight')}
<p class="meta">The colours are proposals and the swatches only a guide. Pick the nearest shade from the Kerakoll colour card, try it between two tiles, and look at it dry before deciding.</p>

<h2 class="page">Slip resistance, care and life</h2>
<p><strong>The tiles suit every area.</strong> The pool steps and coping are the places to take most care. The R rating is for shoes. A, B and C are for bare wet feet, and C is the safest.</p>
${table(['Place', 'Tile', 'Maker’s rating', 'Need', 'Result'], SLIP.map(([place, tile, rating, need, result]) => [place, `${badge(tile)} ${tile.replace(' outdoor', '')}`, rating, need, result]), 'tight dense')}
<p class="meta">The needs come from German guidance for public pools and showers, used here as a guide. T5 stands for T6 too, and T2 for T3 and T4. The maker gives no floor rating for the ribbed T7, so keep it on walls.</p>
<div class="cols"><div>
<h3>Care</h3>
<ul class="tight">
<li><strong>All tiles:</strong> neutral cleaner and water. No wax or sealer, which makes them slippery. The maker gives the best stain class (5), and the tile never needs sealing.</li>
<li><strong>R11 outdoors:</strong> the rough surface holds dirt. Use a brush or a gentle pressure washer.</li>
<li><strong>Ribbed walls:</strong> in the showers the ribs catch soap and limescale. Rinse after use and brush along the ribs.</li>
</ul></div><div>
<h3>Life</h3>
<ul class="tight">
<li>The maker rates every collection wear class 4 of 5, which is plenty for a house, and frost resistant with low water absorption.</li>
<li>The tile will outlast the joints. Expect to renew the soft silicone joints first, sooner outdoors and in the pool.</li>
<li>Epoxy grout in showers and pool resists stains, salt and chlorine better than cement grout.</li>
</ul></div></div>

<h2 class="page">Where the bedroom planks start</h2>
<p>Only these three rooms change in the model, which now has end pieces of 7 to 16 cm. Start opposite the window, beside the entry door. The numbers are the first and last piece of each row in cm.</p>
<p class="note"><strong>This layout follows the manufacturer’s rule: neighbouring rows are shifted by 6, 15 or 20 cm in an irregular order, never by half a plank, and laid with levelling wedges. The tiler may change the order of the rows, as long as each row stays 6, 15 or 20 cm from the one beside it and no end piece is shorter than 20 cm.</strong></p>
<div class="plank-plans">${plankRooms.map(plankPlan).join('')}</div>
<ul class="tight">
<li><strong>Bedrooms 1 and 2:</strong> a whole plank in row 1, beside the entry door and not the bathroom door, then a row starting with 20 cm. After that repeat ${tiling.planks.repeat.join(', ')} cm. Bedroom 2 is mirrored.</li>
<li><strong>Learning space:</strong> 117.5, 31 and 46 cm, then the same repeat. Row 1 is the first full-width row. The grey strip beside the door stays as it is in the model. The first plank is 1.5 cm longer than in the model because the wall there sits 16 cm further in, and this makes the first shifts exactly 20 and 15 cm.</li>
<li><strong>Why it changes:</strong> in the model every fourth row jumps 41 cm, which is more than the manufacturer recommends.</li>
<li><strong>The order stays the same.</strong> The layout needs 275 planks, still 61 boxes, if rows start with offcuts where they fit.</li>
</ul>

<h2 class="page">Exact plank sizes</h2>
<p class="note"><strong>The sizes are the pieces only, without joints or wall gaps.</strong> A plank is 20.2 × 122.2 cm. Leave 0.2 cm after every piece, so the next plank starts 122.4 cm further on and the next row 20.4 cm to the side. If planks overlap by 2 mm in SketchUp, a joint is missing or 122.2 was rounded to 122.</p>
<ul class="tight">
<li><strong>Start line:</strong> the line where the old planks start, opposite the window. In bedroom 1 it is 0.2 cm from the wall. In bedroom 2 the old rows are up to 5 mm out of line, so start every row level with row 1.</li>
<li><strong>Between the first and last piece:</strong> three whole planks in the bedrooms and two in the learning space. Row 1 has one fewer.</li>
<li><strong>Row 24 is cut lengthwise:</strong> ${plankRooms.map((r) => `${inCm(r.rows[23].right - r.rows[23].left)} cm wide in ${r.name === 'Learning space' ? 'the learning space' : r.name.toLowerCase()}`).join(', ')}.</li>
<li><strong>Learning space:</strong> row 1 starts at the wall that sits 16 cm further in. Leave the strip beside the door as it is: ${plankRooms.at(-1).beside.map((p) => inCm(p.wall - p.window)).join(', ')} cm.</li>
<li><strong>Two sizes, such as ${pieceSize(plankRooms[0].rows[3], 'last')}:</strong> this piece is L-shaped, because it goes round a wall corner. The first size is the long side and the second the short side. All seven are drawn under “Pieces cut round a wall corner”.</li>
<li><strong>On site:</strong> the gap at the walls is at least 6 mm, for the soft joint. Trim the end pieces to suit.</li>
</ul>
${table(['Row from the entry door', 'Bedrooms 1 and 2, first piece', 'Bedroom 1, last piece', 'Bedroom 2, last piece', 'Learning space, first piece', 'Learning space, last piece'], plankRooms[0].rows.map((r, i) => [`${i + 1}`, `<strong>${pieceSize(r, 'first')}</strong>`, pieceSize(r, 'last'), pieceSize(plankRooms[1].rows[i], 'last'), `<strong>${pieceSize(plankRooms[2].rows[i], 'first')}</strong>`, pieceSize(plankRooms[2].rows[i], 'last')]), 'tight dense sizes')}

<h2 class="page">Pieces cut round a wall corner</h2>
<p class="note"><strong>Seven pieces meet a wall corner: two in each bedroom and three in the learning space.</strong> No other plank touches a wall corner. Draw the piece at its full length, then cut away the dashed part. All sizes are in cm, and the 0.2 cm gap to the wall is already taken off.</p>
<div class="corner-pieces">${cornerPieces.join('\n')}</div>
<ul class="tight">
<li>The pieces lie as in the plans, with the window at the top.</li>
<li>In row 4 of the bedrooms the part that runs into the window recess is only ${plankRooms.slice(0, 2).map((r) => inCm(tiling.planks.width - r.rows[3].corner.width)).join(' and ')} cm wide. It breaks easily, so the tiler may lay it as a separate strip.</li>
</ul>

<h2 class="page">Where the other floors start</h2>
${table(['Floor', 'Where it starts in the model', 'Smallest pieces', 'Change'], [
  ['Hall, living, dining, kitchen', 'Whole 122 × 122 cm tile centred in the entry door, 49 and 47 cm beside it', '16 cm at the door of bedroom 2, 8 cm at one kitchen wall corner', 'No'],
  ['Bathrooms 1 and 2', 'Whole tile at the door from the bedroom', '26 to 27 cm along the side walls', 'No'],
  ['Bathroom 3, pantry', 'Whole tile at the door', '34 cm', 'No'],
  ['Laundry', '55 cm row at the hall door, then whole tiles', '42 cm, and 11 cm in the outer doorway', 'No'],
  ['Toilet of bathroom 1', 'Whole tile at the door', '35 cm', 'No'],
  ['Toilet of bathroom 2', 'Whole tile at the door', '13 and 17 cm along two walls', '<strong>Better:</strong> 44, 61 and 44 cm'],
  ['Veranda and terraces', 'Cuts shared between both ends', '23 cm, and 12 cm in one door recess', 'No'],
], 'tight')}
<p class="note">The strip at bedroom 2 comes from centring the pattern on the entry door, which matters more. Run it under the door up to the planks, so that it is about 24 cm wide.</p>

<h2 class="page">Skirting: level with the wall</h2>
<div class="cols" style="grid-template-columns: 1fr 1fr; gap: 6mm"><figure class="render"><img src="images/render-skirting-flush.jpg" alt="Computer render of a room corner with a 7 cm skirting of the floor tile set into the plaster, level with the wall"><figcaption><strong>Chosen: level with the wall.</strong> Only a thin line shows. This is in the budget.</figcaption></figure><figure class="render"><img src="images/render-skirting.jpg" alt="Computer render of the same corner with the skirting on top of the plaster"><figcaption><strong>Not chosen: on the wall.</strong> It stands out about 12 mm, and its cut edge shows.</figcaption></figure></div>
${table(['Skirting', 'How', 'Extra per metre', 'Extra for 85 m'], [
  ['Level with the wall', 'Two straight cuts, plaster removed about 14 mm deep, base primed, tile fixed, edge filled', '€20 to €30', '€1,700 to €2,550'],
], 'tight')}
<div class="cols" style="grid-template-columns: 1fr 1fr; gap: 6mm"><ul class="tight">
<li><strong>Which tile:</strong> strips of about 7 cm, cut from the floor tile of the same room. Order about 6 m² more for them.</li>
<li><strong>To look fine:</strong> long pieces, joints in line with the floor joints, thin grout in the colour of the tile, and corners cut at 45°.</li>
<li><strong>One straight line</strong> along the top. The factory edge of the tile goes up where possible.</li>
<li><strong>Try one wall first.</strong> Go on only when you like it.</li>
</ul><ul class="tight">
<li><strong>When:</strong> after the floor is laid, and before the walls are painted.</li>
<li><strong>Check first:</strong> plaster at least 15 to 20 mm thick, cables and pipes near the floor, and no cutting into concrete columns.</li>
<li><strong>Toilets and bathroom 3</strong> need none, because the wall tiles go down to the floor.</li>
<li><strong>Bathrooms 1 and 2:</strong> only the painted side walls have a strip, on the wall. The waterproofing goes up the foot of the wall, and a cut would open it.</li>
<li>The rate is an estimate, not a quote. It is counted under building work.</li>
</ul></div>

${[['Skirting in each room: bedrooms and living area', [
  ['bedroom', 'Bedrooms 1 and 2', 'Wood-look planks, Skyline Native. The joints follow those of the floor.'],
  ['learning', 'Learning space', 'The same planks, along the green walls.'],
  ['living', 'Living and entrance', 'Limestone Ice, also round the corners of the walls.'],
  ['kitchen', 'Kitchen and the hall to bedroom 2', 'Limestone Ice on the walls you see. None behind the cupboards.'],
]], ['Skirting in each room: corridor, laundry and bathrooms', [
  ['corridor', 'Corridor', 'Limestone Ice on both sides, up to the door frames.'],
  ['laundry', 'Laundry and pantry', 'Limestone Ice with grip, in 60 cm pieces like the floor.'],
  ['bathroom', 'Bathrooms 1 and 2', 'A 15 cm strip of Cortina Stone, on the painted side walls only. It stands out 12 mm.'],
  ['toilet', 'Toilets and bathroom 3', 'No skirting. The wall tiles go down to the floor.'],
]]].map(([title, rooms]) => `<h2 class="page">${title}</h2>
<div class="cols rooms">${rooms.map(([view, room, text]) => `<figure class="render"><img src="images/render-skirting-${view}.jpg" alt="Computer render of the foot of the wall: ${room.toLowerCase()}"><figcaption><strong>${room}.</strong> ${text}</figcaption></figure>`).join('')}</div>`).join('\n\n')}

<h2 class="page">How many tiles to buy</h2>
<p>First come the tiles that are laid or cut, with offcuts reused where they fit. Then <strong>${share(tiling.extra)} more is added in whole tiles</strong> for breakage and spares, and the order is rounded up to whole boxes. Offcuts never count as spares.</p>
${table(['Tile', 'Net area', 'To lay and cut', 'For breakage', 'Whole spares', 'To buy', 'Boxes', 'Area to buy'], [...order.map((name) => {
  const o = orders[name];
  return [`${badge(name)} ${name}`, `${n(o.net)} m²`, `${o.need} tiles`, `${o.breakage} tile${o.breakage > 1 ? 's' : ''}`, `<strong>${o.spare} tiles</strong>`, `<strong>${o.tiles} tiles</strong>`, `${o.boxes} of ${o.pack.area} m²`, `${n(o.quantity)} m²`];
}), { total: ['All tiles', `${n(allTiles((o) => o.net))} m²`, `${allTiles((o) => o.need)} tiles`, `${allTiles((o) => o.breakage)} tiles`, `${allTiles((o) => o.spare)} tiles`, `${allTiles((o) => o.tiles)} tiles`, `${allTiles((o) => o.boxes)}`, `${n(allTiles((o) => o.quantity))} m²`] }], 'tight dense')}
<ul class="tight">
<li><strong>Breakage</strong> is taken as ${share(tiling.breakage)}, an assumption for careful work. If less breaks, more whole spares are left.</li>
<li><strong>Whole spares</strong> are the rest of the ${share(tiling.extra)}, plus the tiles gained by rounding up to whole boxes. Store them flat and dry, with the batch number. T8 has one more box, because its pattern is the hardest to match later.</li>
<li><strong>Offcuts</strong> should be used first wherever they fit. The number to lay and cut already assumes this, so the tiler must sort and keep them.</li>
<li>Buy it all at once, with the same batch and shade number on every box.</li>
</ul>

<h2 class="page">Order list for the shop</h2>
<p>Send this list once the areas are measured on site. The codes, tiles per box and weights are from the maker’s catalogues of April 2026. Every tile is 9 mm thick, with ground edges.</p>
${table(['Tile', 'Maker’s code', 'Size', 'Finish', 'Tiles per box', 'Boxes', 'Area', 'Weight', 'Pallets'], [...order.map((name) => {
  const o = orders[name];
  const { code, size, finish } = tiling.tiles[name];
  const [full, rest] = [Math.floor(o.boxes / o.pack.pallet), o.boxes % o.pack.pallet];
  return [`${badge(name)} ${name.replace(' outdoor', '')}`, `<strong>${code}</strong>`, `${size} cm`, finish, o.pack.tiles, `<strong>${o.boxes}</strong>`, `${n(o.quantity)} m²`, `${n(o.kg, 0)} kg`, [full && `${full} full`, rest && `${rest} boxes`].filter(Boolean).join(' + ')];
}), { total: ['All tiles', '', '', '', '', `${allTiles((o) => o.boxes)}`, `${n(allTiles((o) => o.quantity))} m²`, `${n(allTiles((o) => o.kg) / 1000)} tonnes`, ''] }], 'tight dense')}
<ul class="tight">
<li><strong>Delivery:</strong> about ${n(allTiles((o) => o.kg) / 1000, 0)} tonnes, and a full pallet weighs up to 1.2 tonnes. Ask for a price that includes unloading, and check that the truck can reach the house.</li>
<li><strong>Ask the shop</strong> to put one batch and shade number per tile on the order, and whether unopened boxes can be returned.</li>
<li><strong>Check name and code together</strong> on the order confirmation. Limestone Ice and Beige in 60×120 come in two finishes, R10 and outdoor R11, with different codes.</li>
</ul>

<h2 class="page">Adhesive, grout and levelling</h2>
<p>These are chosen to last: every tile is on flexible adhesive, and bathroom floors, showers and pool have epoxy grout. The pool, bathroom floors and showers are already waterproofed. The terraces need no waterproofing, because there are no rooms below them. Wherever there is waterproofing, adhesive and grout are from one maker, Kerakoll, so that the layers work together. Dry floors, dry walls and terraces have a cheaper adhesive of the same class, Durostick Gold.</p>
<div class="tile-stacks">${stacks.join('\n')}</div>
<p class="meta">Layers from top to bottom, not to scale.</p>
${table(['Area', 'Adhesive', 'Grout', 'Under the tiles', 'Net area'], Object.entries(systems).map(([key, s]) => [s.name, `${s.adhesive[0]}, ${products[s.adhesive[0]].class}`, `${s.grout[0]}, ${products[s.grout[0]].class}`, `${s.waterproofed ? `Existing waterproofing${s.level ? ', leveller over new heating' : ''}` : 'Levelling if needed'}`, `${n(areaOf(key))} m²`]), 'tight')}
<p class="meta">C2 is the strong adhesive class, F sets fast, T does not slip, E stays open longer and S1 is flexible. CG2 WA is improved cement grout with low water absorption. RG is resin grout.</p>

<h2 class="page">Rules for the tiler</h2>
<div class="cols"><div>
<h3>Everywhere</h3>
<ul class="tight">
<li><strong>Flat base.</strong> No more than 3 mm of gap under a 2 m straightedge before tiling. Do not level with adhesive.</li>
<li><strong>Dry base.</strong> Screed moisture 2% or less, measured with a carbide test.</li>
<li><strong>Full bed.</strong> Adhesive on the base and on the back of the tile, with ridges along the short side. Lift one tile now and then to check that the whole back is covered.</li>
<li><strong>Mix tiles from several boxes.</strong> The shade varies from tile to tile by design. The patterned T8 comes in four motifs mixed at random, so lay it out dry before fixing.</li>
<li><strong>Levelling clips</strong> and wedges on all large tiles. They align the edges but do not correct an uneven base.</li>
<li><strong>Soft joints.</strong> Leave a gap at walls and columns, and carry every joint in the base through the tiles. Fill them with Silicone Color over a foam strip, at least 6 mm wide, never with grout.</li>
</ul>
<h3>Indoors</h3>
<ul class="tight">
<li>Soft joint at least every 8 m in the long hall and living floor. Place it at a doorway or tile joint.</li>
<li>Electric heating goes on top of the waterproofing. Ask Kerakoll how to lay it there. The floor then ends about 1 cm higher than in the next room, so plan the edge at the door. Cover it with at least 5 mm of leveller, and keep both out of the showers. Test the heating before and after covering it, and keep it off until the heating maker’s waiting time is over.</li>
<li><strong>Bathroom walls:</strong> the electrician lays the cables for the night lights under the basins before you tile. See the lighting specification.</li>
<li>Try epoxy grout on one ribbed and one patterned tile first. It must be washed off while fresh.</li>
</ul>
<h3>Do not mix</h3>
<ul class="tight">
<li>H40 Extreme is stronger, but its maker does not allow it on cement-based waterproofing.</li>
</ul></div><div>
<h3>Existing waterproofing: pool, bathroom floors and showers</h3>
<ul class="tight">
<li><strong>Ask which product it is.</strong> These adhesives suit a cement-based coating made for tiles (EN 14891, class CM). A resin coating (class RM) needs a resin adhesive. Plastic sheet or bitumen needs a screed on top first.</li>
<li><strong>Test before tiling.</strong> Fill the pool and flood the shower floors, and look for leaks. Let them dry again.</li>
<li><strong>Do not drill, cut or grind it.</strong> Repair any damage with the same product, and check corners, drains, lights and inlets.</li>
</ul>
<h3>Terraces and steps</h3>
<ul class="tight">
<li><strong>Rain channels:</strong> the blue lines on the terrace plan. Stop the tiles at both edges. The floor must fall towards them from both sides, by 1.5 to 2%. Trim the rows beside them, and every second row at the short part.</li>
<li><strong>Channel covers:</strong> make a straight mortar edge on both sides, 25 mm below the finished floor. Glue the strips on the clean, roughened steel with Keralastic T, over the whole face, and round off the sharp tile edges a little. Set out the tile rows first: the joints between the covers continue those of the row on the pool side, and on the short part the lines between the rows. The covers lie loose, level with the floor and never higher, with a gap of 9 mm on each side.</li>
<li><strong>No waterproofing below,</strong> so leave no hollow spots under the tiles.</li>
<li>Soft joint about every 3 × 3 m (10 m²), and at the house wall and pool edge.</li>
<li>Do not use Planogel Rheo outside. Its maker excludes outdoor use and places where water is always present.</li>
<li>Lay in the shade, with the base and tiles between 5 and 35 °C. Keep rain off for at least 24 hours.</li>
</ul>
<h3>Pool</h3>
<ul class="tight">
<li>Use H40 Advanced. Kerakoll suggests it for porcelain with sides over 30 cm in pools. It sets in 30 to 40 minutes, so mix little.</li>
<li><strong>Overflow edge:</strong> only 3 mm of water runs over the long side and the planter side. Lay their top tiles level within 1 mm over all 22 m, with a laser, or parts stay dry.</li>
<li>Silicone Color in soft joints. It must cure first, 2 mm a day.</li>
<li>Fill at least 7 days after the last tile at 23 °C, later when it is colder.</li>
</ul>
</div></div>

<h2 class="page">Adhesive and grout to order</h2>
${table(['Product', 'Use', 'Class', 'Quantity', 'Pack price', 'Price from'], Object.entries(products).map(([name, x]) => [name, x.what, x.class, `${Math.ceil(amounts[name] / x.pack)} ${x.unit}s of ${x.pack} kg`, unitEuro(x.price), link(x.address, x.shop)]), 'tight')}
<p class="meta">Without extra for waste. Keralevel, primer, tape, clips and sealant depend on the site, so the tiler should count them. Planogel Rheo is only for covering new floor heating in the bathrooms, 8 mm on average. The grout is counted from the tile size, the joint width and tiles 9 mm thick, and rounded up because each colour comes in whole packs. The Aggelakis prices were seen on 28 December 2026, the Toolspot price on 1 January 2027. The others come from saved search pages and may have changed. Delivery is not included. Shops: Lemonakis Home, Heraklion, 2810 299217, and Ioannis Aggelakis, Chania, 28210 92108.</p>
${table(['Area', 'Adhesive', 'Grout', 'Clips and sealant', 'Material per m²'], Object.values(systems).map((s) => [s.name, `${s.adhesive[1]} kg/m²`, `${s.grout[1]} kg/m²`, unitEuro(s.extras), unitEuro(fixing(s))]), 'tight')}
<p><strong>If a floor is not flat,</strong> allow about €2 per m² of leveller for each millimetre indoors, plus labour and primer. This is not in the budget, because the floors have not been measured.</p>
<p class="note"><strong>Before ordering for the pool:</strong> ask Kerakoll to confirm in writing that the adhesive and grout suit your existing waterproofing and a salt-water pool with about 4 g of salt per litre. The data sheets cover swimming pools but do not mention salt.</p>

<h2 class="page">Tiling prices</h2>
${TILE_GROUPS.map(([group, name]) => `<h3>${name}</h3>\n${priceTable(tileCost[group].items.map((x) => ({ ...x, item: x.other ? x.item : `${badge(x.item)} ${x.item}` })), tileCost[group])}`).join('\n')}

<h2 class="page">Tiling cost</h2>
${table(['Work', 'Quantity', 'Each', 'Cost'], TILE_GROUPS.flatMap(([group]) => tileCost[group].tasks.map((x) => [`${{ indoor: 'Indoor', terraces: 'Terraces', pool: 'Pool' }[group]}: ${x.task[0].toLowerCase()}${x.task.slice(1)}`, `${n(x.quantity)} ${x.unit ?? 'm²'}`, unitEuro(x.each), euro(x.total)])), 'tight')}
${table(['Summary', 'Indoor', 'Terraces', 'Pool', 'Basis'], [
  ['Tiles', ...TILE_GROUPS.map(([g]) => euro(tileCost[g].materials)), 'With cuts and 10% extra whole tiles. Terraces: with the channel covers'],
  ['Laying, adhesive and levelling', ...TILE_GROUPS.map(([g]) => euro(tileCost[g].labour)), 'Estimate per m², with 24% VAT. Includes fitting the channel covers'],
  { total: ['Total, VAT included', ...TILE_GROUPS.map(([g]) => euro(tileCost[g].total)), ''] },
  ['Likely range', ...TILE_GROUPS.map(([g]) => rangeOf(tileCost[g])), `${prices.estimateMargin * 100}% either way, except on shop prices`],
], 'tight')}
<ul class="tight">
<li>Together about <strong>${hundred(tileTotal)}</strong>, likely between ${hundred(tileTotal - tileMargin)} and ${hundred(tileTotal + tileMargin)}. This is a budget, not a quote, and it has no reserve for surprises.</li>
<li>Tile prices are rounded estimates for one Greek dealer supplying all 13 tiles, with 24% VAT. <strong>The dealer still has to confirm them.</strong> An ${link('https://www.grexpo.it/?s=tuscania', 'Italian online shop')} asks €26 to €50 per m². Delivery is not included, so ask for a delivered price.</li>
<li>Laying rates are rounded estimates with 24% VAT, in the range of a Heraklion price guide. Large tiles often cost more, so agree the rate for 120×120 and 80×160 cm before work starts.</li>
<li>The pool, bathroom floors and showers are already waterproofed, so that is not included. The terraces get none, because there are no rooms below them. Take off the bathroom levelling if the floor heating is already covered.</li>
<li>Removing old tiles, new screed, levelling outside the bathrooms, repair of the existing waterproofing, trims and mosaics are not included.</li>
</ul>

<h2 class="page">Confirm before ordering</h2>
<ul class="tight">
<li><strong>Pool joints.</strong> The whole pool stays in 80×160 cm, R10. Steps, step fronts and bench share one set of joints, centred on the steps. The coping behind the bench is cut in thirds (53 cm) so that every third joint meets them. The other coping and the pool walls follow the pool floor joints. Set these lines out first. The R11 finish comes only in 61×122 cm, which would break them.</li>
<li><strong>Salt water.</strong> The maker’s sheets do not mention it. Ask for written confirmation that the pool tiles suit a salt-water pool.</li>
<li><strong>Side walls of bathrooms 1 and 2.</strong> The shower head is about 2 m from both side walls, so they stay dry. Washable bathroom paint is enough.</li>
<li><strong>Edges of the outdoor steps.</strong> The maker makes step treads of 34 × 122.2 cm with a 4 cm front edge, to order, in at least 20 working days. The treads here are about 39 cm deep, so ask what fits, or use the normal tile with a metal edge strip.</li>
<li><strong>Veranda finish.</strong> Decide whether the open parts should have the R11 finish. Limestone Beige has it only in 60×120.</li>
<li><strong>Bathroom and toilet walls.</strong> The model tiles them to 3.20 m above the finished floor. About 3.05 m is expected on site, so the bottom row is 60 cm high instead of 75, and 4 to 5 m² less is needed. Do not reduce the order until the height is measured from the cement layer that is there. On the patterned walls, then leave out the 15 cm floor strip or cut one row.</li>
<li><strong>Bathroom waterproofing.</strong> It lies on top of the cement layer, with a mesh, and goes a little up the walls. A photo shows the name Kerakoll on it, the maker of the adhesive and grout used on it. Ask for the product name.</li>
<li><strong>End of the west terrace.</strong> Measure from the corner pillar to the end wall. About 4.4 m is used here, and 3.82 m in the SketchUp file. The tiles, the covers of the channel, the pergola and the glass railing depend on it.</li>
<li><strong>Rain channels.</strong> Measure the line, width and depth along the whole length, and check where each one empties. In the photos they look about 12 cm wide, with rough edges. The sizes of the covers are for that width.</li>
<li><strong>Channel covers.</strong> The price is an estimate, so get a quote from a stainless steel workshop. Order one cover first, and the rest when the tile rows are set out, so that the joints line up. Put it in place, stand on it and pour water beside it. Ask for AISI 316, because pool salt can leave rust spots on the usual AISI 304.</li>
<li><strong>Areas and batch.</strong> The areas come from the model, so measure on site first. Order each tile from one production batch, with the spares included.</li>
</ul>

<h2>Sources</h2>
<ul class="tight">
<li>Tiles: ${[['limestone', 'Limestone'], ['cortina-stone', 'Cortina Stone'], ['skyline', 'Skyline'], ['universal', 'Universal']].map(([q, t]) => link(`https://tuscaniagres.it/en/collezioni/${q}/`, t)).join(', ')}</li>
<li>Prices: ${[['limestone', 'Limestone'], ['cortina', 'Cortina Stone'], ['skyline', 'Skyline'], ['universal', 'Universal']].map(([q, t]) => link(`https://www.grexpo.it/?s=${q}+tuscania`, `Grexpo, ${t}`)).join(', ')}</li>
<li>Kerakoll data sheets: ${[['UK_Nordics_NL/KK_UK/Tiling_system/3_Posa_Ceramica/H40%20Gel_UK-EN_2026.pdf', 'H40 Gel'], ['International/3_Posa_ceramica/H40%20Advanced_2025_en.pdf', 'H40 Advanced'], ['International/3_Posa_ceramica/H40%20Extreme_2026_en.pdf', 'H40 Extreme'], ['International/3_Posa_ceramica/Fugabella%20Color_2026_en.pdf', 'Fugabella Color'], ['Apac/KK_India/3_Posa_Ceramica/Fugalite%20Color_IN_2026.pdf', 'Fugalite Color'], ['International/3_Posa_ceramica/Silicone%20Color_2026_en.pdf', 'Silicone Color'], ['International/1_Preparazione_Fondi_di_posa/Planogel%20Rheo_2026_en.pdf', 'Planogel Rheo'], ['International/1_Preparazione_Fondi_di_posa/Keralevel_2026_en.pdf', 'Keralevel']].map(([q, t]) => link(`https://media.kerakoll.com/Sito_Web/techSheet/${q}`, t)).join(', ')}, and the ${link('https://media.kerakoll.com/Sito_Web/techSiteGuide/International/Guida_Posa_2025_EN-pw.pdf', 'laying guide')}. Durostick Gold: ${link(products['Durostick Gold'].address, 'description and price')}</li>
<li>Glue for tile on steel: ${link('https://cdnmedia.mapei.com/docs/librariesprovider12/products-documents/1_02717_keralastic-t_en-gb_b09ef7bb85e443b084f016d5972b54a6.pdf?sfvrsn=965d65b_0', 'Mapei, Keralastic T')}. Steel per kilo: ${link('https://quotebuddy.therness.com/en/blog/stainless-steel-price-per-kg', 'QuoteBuddy')}</li>
<li>Prices in Crete: ${[['https://www.iaggelakis.gr/p/524/kolla-h-40-eco-rapid-kerakoll-25kg.html', 'Aggelakis, adhesives'], ['https://lemonakishome.gr/en/brand/kerakoll-en/', 'Lemonakis, Kerakoll'], ['https://ktizosimera.eu/plakakia-kata-periochi/plakakia-dapedoy-sto-irakleio-topikes-lyseis', 'laying in Heraklion']].map(([q, t]) => link(q, t)).join(', ')}. National: ${link('https://www.anakainisis-spitiou.gr/topothetisi-plakidion-timi-ana-tetrag/', 'laying large tiles')}. Italy: ${link('https://www.comedilgrazioli.it/malte-pronte-sabbie/9054-kerakoll-planogel-rheo-25-kg-gel-autolivellante.html', 'Planogel Rheo')}</li>
<li>Slip and wear ratings: ${[['2026/08/LIMESTONE.pdf', 'Limestone'], ['2026/08/CORTINA-STONE.pdf', 'Cortina Stone'], ['2026/09/SKYLINE.pdf', 'Skyline'], ['2026/09/UNIVERSAL.pdf', 'Universal']].map(([q, t]) => link(`https://tuscaniagres.it/wp-content/uploads/${q}`, t)).join(', ')}. Codes, boxes, weights and stagger: catalogues of ${[['LIMESTONE', 'Limestone'], ['CORTINA_STONE', 'Cortina Stone'], ['SKYLINE', 'Skyline'], ['UNIVERSAL', 'Universal']].map(([q, t]) => link(`https://tuscaniagres.it/wp-content/uploads/2026/05/TUSCANIA_CATALOGO_${q}_04_26.pdf`, t)).join(', ')}. Barefoot classes by area: ${link('https://vorschriften.bgn-branchenwissen.de/daten/dguv/207_006/3.htm', 'DGUV 207-006')}</li>
<li>Joints: ${link('https://www.tubadzin.pl/en/tip/can-rectified-tiles-be-installed-without-joints', 'at least 2 mm')}, ${link('https://www.tilesamples.eu/gerectificeerde-tegels-voegbreedte/', '2 mm on walls, 3 mm on floors')}</li>
<li>Outdoor joint width: ${link('https://www.gomila-ceramica.com/en/porcelanico/laying-porcelain-floor-tiles-guide/', 'Gomila')}</li>
</ul>
</body></html>`);
