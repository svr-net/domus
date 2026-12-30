// Builds one web page with the renders, the specifications and a working demo of the app: dist/domus.html.
// Everything is inside the one file, so it also opens without a server.
// Run "npm run spec" first, because the specifications come from docs/.
import fs from 'node:fs';
import path from 'node:path';
import { euro } from './page.js';

const root = path.join(import.meta.dirname, '..');
const out = path.join(root, 'dist', 'domus.html');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const need = (value, what) => { if (!value) throw new Error(`Not found: ${what}`); return value; };

// The page is dark and the printed specifications are light, so the drawings change colour.
const DARK = { '#1d2630': '#e6ebf5', '#f7f8f9': '#1a2443', '#e2ecdf': '#1d3a35', '#8a97a5': '#7383a8', '#d5dade': '#33406a', '#566372': '#aab3cf', '#6b7885': '#aab3cf', '#55616d': '#8a96b8', '#fbfaf6': '#141c38', '#c9cfd5': '#33406a', '#c9d1d9': '#33406a', '#aab4be': '#5a688f', '#3d7fb8': '#6db3ec', '#b83a08': '#ffa277', '#d9480f': '#ff8a50', '#7a3e9d': '#c79af0', '#5b6b7c': '#93a1c4', '#fff3dc': '#3a3150', '#d9d6cc': '#3a4670', '#f7f6f2': '#1a2443', '#1f3f66': '#2c5c96', '#0b7285': '#4cc3d6', '#bcdde6': '#1f4f68', '#257de0': '#6aaef5', '#c92a2a': '#ff7a7a', '#e6f1f8': '#1d3557', '#cfe3c0': '#2f5140', '#9fc3e8': '#3f6f9f', '#1d5f96': '#3f86c9' };

/** Splits a specification into its h2 sections, and adapts the print layout to a screen. */
function spec(file, prefix) {
  const html = read(file);
  const body = html.slice(html.indexOf('</h1>') + 5, html.indexOf('</body>') >= 0 ? html.indexOf('</body>') : undefined);
  const [intro, ...parts] = body.split(/<h2[^>]*>/);
  const sections = parts.map((part) => {
    const [title, ...rest] = part.split('</h2>');
    return { title, id: `${prefix}-${title.toLowerCase().normalize('NFKD').replace(/<[^>]+>|[^a-z0-9 ]/g, '').trim().replace(/ +/g, '-')}`, html: screen(rest.join('</h2>')) };
  });
  return { css: need(html.match(/<style>([\s\S]*?)<\/style>/), 'styles')[1], intro, sections };
}

function screen(html) {
  return html
    .replace(/<table class="([^"]*)">([\s\S]*?)<\/table>/g, (_, kind, inner) => {
      const columns = inner.slice(0, inner.indexOf('</thead>')).split('<th>').length - 1;
      const cells = [...inner.matchAll(/<td>([\s\S]*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
      const wordy = columns > 3 && cells.some((c) => c.length > 60);
      const cls = kind.includes('sizes') ? 'sizes' : columns <= 3 ? '' : wordy || columns <= 6 ? 'stack' : 'wide';
      return `<div class="scroll"><table class="${cls}">${inner.replaceAll('<th>', '<th scope="col">').replace(/<tr([^>]*)><td>/g, '<tr$1><td class="name">')}</table></div>`;
    })
    .replace(/<svg class="(?:plan|roof|wiring|chart)[\s\S]*?<\/svg>/g, (svg) => `<div class="draw">${svg}</div>`)
    .replace(/<p class="key">[\s\S]*?<\/p>/g, (key) => key.replace(/#[0-9a-f]{6}/g, (c) => DARK[c] ?? c))
    .replace(/<img /g, '<img loading="lazy" ');
}

// Only the rules for drawings are kept. The page has its own text and table styles.
const drawing = /^\.(plan|light|feed|key|section|box|roof|panels|dim|compass|chart|wiring|kelvin|tile)\b/;
// Labels on a coloured patch stay dark.
const onColour = /^\.(kelvin|tile-code|tile-mark|tile-layer|box|plan \.tone)\b/;
const darken = (rule) => (onColour.test(rule) ? rule : rule.replace(/^\.compass circle \{ fill: #fff/, '.compass circle { fill: #1a2443').replace(/#[0-9a-f]{6}/g, (c) => DARK[c] ?? c));
const drawingCss = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => drawing.test(selector.trim())).map(([rule]) => darken(rule.trim()));

const light = spec('docs/lighting-spec.html', 'light');
const tiling = spec('docs/tiling-spec.html', 'tiling');
const solar = spec('docs/solar-extension.html', 'solar');
const plantRoom = spec('docs/pool-plant-room.html', 'plant');
const hotWater = spec('docs/hot-water.html', 'water');
const airCon = spec('docs/air-conditioning.html', 'air');
const entrance = spec('docs/entrance-path.html', 'entrance');

// The renders move to the overview. The stairs and the rain channels stay in their specifications too.
const FIGURE = /<figure[^>]*><img[^>]*src="([^"]+)" alt="(Computer render [^"]*)"><figcaption>(?:<strong>([^<]+)<\/strong>)?([\s\S]*?)<\/figcaption><\/figure>/g;
const NOTE = /<span class="meta">([\s\S]*?)<\/span>/;
const shots = new Map();
const collect = (s) => {
  for (const [, src, alt, title = s.title, caption] of s.html.matchAll(FIGURE)) shots.set(path.basename(src, '.jpg').replace('render-', ''), { src, alt, title, caption });
};
let renderNote = '';
light.sections = light.sections.filter((s) => {
  const views = s.html.includes('<div class="views');
  if (views) s.html = s.html.replace(NOTE, (_, note) => { renderNote ||= note; return ''; });
  collect(s);
  return !views;
});
tiling.sections.filter((s) => s.html.includes('channel-views')).forEach(collect);
// Each group has one large picture and small details, or only details. The view from the pool is at the top of the page.
const GROUPS = [
  ['Outside', 'lead', ['terrace', 'deck', 'west', 'front', 'channel-both']],
  ['Living, dining, kitchen and entrances', 'lead', ['living', 'dining', 'kitchen', 'entry', 'hall']],
  ['Bedrooms and learning space', 'half', ['bedroom', 'wardrobe', 'learning']],
  ['Bathrooms', 'half', ['bathroom', 'night', 'bathroom3']],
  ['Details: lit steps and rain channel', 'strip', ['stairs-main', 'stairs-west', 'stairs-small', 'stairs-upper', 'stairs-lower', 'channel']],
];
const placed = ['pool', ...GROUPS.flatMap(([, , names]) => names)];
if (placed.length !== shots.size || placed.some((k) => !shots.has(k))) throw new Error(`The groups do not match the renders: ${[...shots.keys()].join(', ')}`);
const shot = (key) => {
  const { src, alt, title, caption } = shots.get(key);
  return `<figure><button aria-label="Enlarge: ${title}"><img src="${src}" alt="${alt}" width="1440" height="900" loading="${key === 'pool' ? 'eager' : 'lazy'}"></button><figcaption><strong>${title}</strong><span>${caption}</span></figcaption></figure>`;
};

// The budget chart takes its totals from the cost tables.
const amounts = (text) => [...text.matchAll(/€([\d,]+)/g)].map((m) => Number(m[1].replaceAll(',', '')));
const totals = (s) => s.sections.flatMap((x) => [...x.html.matchAll(/<tr class="total">([\s\S]*?)<\/tr>/g)].map((m) => m[1]).filter((row) => row.includes('Total, VAT included')).map(amounts));
const lightTotals = need(totals(light).find((t) => t.length === 4), 'the lighting totals');
const tileTotals = need(totals(tiling).find((t) => t.length === 3), 'the tiling totals');
const solarTotals = totals(solar).flat();
if (solarTotals.length !== 4) throw new Error('Expected 4 solar totals');
const plantTotals = totals(plantRoom).flat();
if (plantTotals.length !== 1) throw new Error('Expected 1 plant room total');
const waterTotals = totals(hotWater).flat();
if (waterTotals.length !== 1) throw new Error('Expected 1 hot water total');
const airTotals = totals(airCon).flat();
if (airTotals.length !== 1) throw new Error('Expected 1 air conditioning total');
const entranceTotals = totals(entrance).flat();
if (entranceTotals.length !== 1) throw new Error('Expected 1 entrance path total');
const costs = [
  ...['Indoor lighting', 'Pendants and lamp', 'Ceiling fans', 'Outdoor and pool lighting'].map((name, i) => [name, lightTotals[i], '']),
  ...['Tiles indoors', 'Tiles on the terraces', 'Tiles in the pool'].map((name, i) => [name, tileTotals[i], 'tile']),
  ['Air conditioning, drains and power', airTotals[0], 'air'],
  ['Solar hot water', waterTotals[0], 'water'],
  ['Pool plant room and robot', plantTotals[0], 'plant'],
  ['Entrance driveway and rock', entranceTotals[0], 'path'],
  ...['Solar panels and battery', 'Air conditioning control', 'Pool heating and cover', 'Car charging point'].map((name, i) => [name, solarTotals[i], 'sun']),
];
const most = Math.max(...costs.map((c) => c[1]));
const saving = need(read('docs/solar-extension.html').match(/save about (€[\d,]+) a year/), 'the yearly saving')[1];

const view = ({ intro, sections }) => `${screen(intro)}<div class="spec"><nav class="toc" aria-label="Sections">${sections.map((s) => `<a href="#${s.id}">${s.title}</a>`).join('')}</nav><div>${sections.map((s) => `<section id="${s.id}"><h2>${s.title}</h2>${s.html}</section>`).join('\n')}</div></div>`;
const hundreds = (v) => euro(Math.round(v / 100) * 100);
const fill = {
  SVGCSS: [...new Set([...drawingCss(light.css), ...drawingCss(tiling.css), ...drawingCss(solar.css), ...drawingCss(plantRoom.css), ...drawingCss(hotWater.css), ...drawingCss(airCon.css), ...drawingCss(entrance.css)])].join('\n'),
  INTRO: 'New linear lighting for the house, veranda and pool, the tiling, solar hot water, the pool plant room and robot, the entrance driveway, and solar power, car charging and a heated pool as options.',
  TOTAL: hundreds(costs.reduce((sum, c) => sum + c[1], 0)),
  SAVING: saving,
  BARS: costs.map(([name, value, cls]) => `<span>${name}</span><b>${hundreds(value)}</b><i class="${cls}" style="width:${((value / most) * 100).toFixed(1)}%"></i>`).join(''),
  HERO: shot('pool'),
  SHOTS: GROUPS.map(([title, size, names]) => `<div class="group ${size}"><h3>${title}</h3><div class="set">${names.map(shot).join('')}</div></div>`).join(''),
  RENDERNOTE: need(renderNote, 'the note about the renders'),
  LIGHT: view(light),
  TILING: view(tiling),
  SOLAR: view(solar),
  PLANT: view(plantRoom),
  WATER: view(hotWater),
  AIR: view(airCon),
  ENTRANCE: view(entrance),
};
// The demo runs the same server and app files as the house does, joined into one script.
const NODE = { 'node:crypto': 'node', 'node:events': 'events', 'node:fs': 'node', 'node:http': 'http', 'node:net': 'node', 'node:path': 'node' };
const ORDER = ['page/app/shim/node.js', 'page/app/shim/events.js', 'page/app/shim/http.js', 'server/error.js', 'server/shelly.js', 'server/schedule.js', 'server/loads.js', 'server/energy.js', 'server/pool.js', 'server/hub.js', 'server/store.js', 'server/app.js', 'public/plan.js', 'public/app.js', 'page/app/boot.js'];
const nameOf = (file) => (file.startsWith('public/') ? 'public_' : '') + path.basename(file, '.js');
const seen = new Set(['config']);

function module(file) {
  const exported = [];
  const code = read(file)
    .replace(/^import (.+?) from '(.+?)';$/gm, (_, names, from) => {
      const target = NODE[from] ?? nameOf(from.includes('/public/') || file.startsWith('public/') ? `public/${path.basename(from)}` : path.basename(from));
      if (!seen.has(target)) throw new Error(`${file} needs ${from} first`);
      return names.startsWith('{') ? `const ${names.replaceAll(' as ', ': ')} = M.${target};` : `const ${names} = M.${target}.default;`;
    })
    .replace(/^export default /gm, () => { exported.push('default: standard'); return 'const standard = '; })
    .replace(/^export ((?:async )?function|class|const) (\w+)/gm, (_, kind, name) => { exported.push(name); return `${kind} ${name}`; })
    .replaceAll('import.meta.dirname', "''")
    .replace(/await import\('.\/public\/app.js'\)/, 'M.public_app()');
  if (/^(import|export) /m.test(code) || code.includes('import(')) throw new Error(`${file} has an import or export this build cannot join`);
  seen.add(nameOf(file));
  // The app itself starts only when the simulated house is ready.
  if (file === 'public/app.js') return `M.public_app = async () => {\n${code}\n};`;
  return file.endsWith('boot.js') ? code : `M.${nameOf(file)} = (() => {\n${code}\nreturn { ${exported.join(', ')} };\n})();`;
}

const { devices, loads, control } = JSON.parse(read('config/solar.json'));
const { costs: _, ...plant } = JSON.parse(read('config/pool.json'));
const script = `(async () => {\nconst M = { config: { house: ${JSON.stringify(JSON.parse(read('config/house.json')))}, solar: ${JSON.stringify({ devices, loads, control })}, pool: ${JSON.stringify(plant)} } };\n${ORDER.map(module).join('\n')}\n})();`;
if (script.includes('</script')) throw new Error('The demo script would end early');
const shell = read('public/index.html');
const demoParts = { CSS: read('public/app.css'), BODY: shell.slice(shell.indexOf('<body>') + 6, shell.indexOf('</body>')).trim(), SCRIPT: script };
const demo = read('page/app/index.html').replace(/@@(\w+)@@/g, (_, key) => demoParts[key]);
fill.DEMO = JSON.stringify(demo).replaceAll('<', '\\u003c');

const TYPES = { '.jpg': 'image/jpeg', '.png': 'image/png' };
const page = read('page/index.html')
  .replace(/@@(\w+)@@/g, (_, key) => need(fill[key], key))
  .replace(/(src|href)="images\/([^"]+)"/g, (_, attr, name) => `${attr}="data:${TYPES[path.extname(name)]};base64,${fs.readFileSync(path.join(root, 'docs/images', name)).toString('base64')}"`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, page);
console.log(`Wrote ${out}, ${(page.length / 1e6).toFixed(1)} MB`);
