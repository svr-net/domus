// Builds one web page with the renders, both specifications and a working demo of the app: dist/page.
// Run "npm run spec" first, because the specifications come from docs/.
import fs from 'node:fs';
import path from 'node:path';
import { euro } from './page.js';

const root = path.join(import.meta.dirname, '..');
const out = path.join(root, 'dist', 'page');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const need = (value, what) => { if (!value) throw new Error(`Not found: ${what}`); return value; };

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
    .replace(/<table class="[^"]*">([\s\S]*?)<\/table>/g, (_, inner) => {
      const columns = inner.slice(0, inner.indexOf('</thead>')).split('<th>').length - 1;
      const cells = [...inner.matchAll(/<td>([\s\S]*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
      const wordy = columns > 3 && cells.some((c) => c.length > 60);
      const cls = columns <= 3 ? '' : wordy || columns <= 6 ? 'stack' : 'wide';
      return `<div class="scroll"><table class="${cls}">${inner.replaceAll('<th>', '<th scope="col">').replace(/<tr([^>]*)><td>/g, '<tr$1><td class="name">')}</table></div>`;
    })
    .replace(/<svg class="(?:plan|wiring|chart)[\s\S]*?<\/svg>/g, (svg) => `<div class="draw">${svg}</div>`)
    .replace(/<img /g, '<img loading="lazy" ');
}

// Only the rules for drawings are kept. The page has its own text and table styles.
const drawing = /^\.(plan|light|feed|key|section|box|panels|dim|compass|chart|wiring)\b/;
const drawingCss = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => drawing.test(selector.trim())).map(([rule]) => rule.trim());

const light = spec('docs/lighting-spec.html', 'light');
const solar = spec('docs/solar-extension.html', 'solar');

// The renders move to the overview.
const RENDER = /<figure class="render"><img[^>]*src="([^"]+)" alt="([^"]*)"><figcaption>([\s\S]*?)<\/figcaption><\/figure>/;
let renderNote = '';
const shots = [];
light.sections = light.sections.filter((s) => {
  const found = s.html.match(RENDER);
  if (!found) return true;
  let [, src, alt, caption] = found;
  caption = caption.replace(/<span class="meta">([\s\S]*?)<\/span>/, (_, note) => { if (!renderNote) renderNote = note; return ''; });
  const title = s.title.replace(/^(How it could look|Outdoor render): /, '');
  shots.push({ src, alt, title: title[0].toUpperCase() + title.slice(1), caption });
  s.html = s.html.replace(RENDER, '');
  return s.html.replace(/<[^>]+>/g, '').trim() !== '';
});
if (shots.length !== 8) throw new Error(`Expected 8 renders, found ${shots.length}`);

// The budget chart takes its totals from the cost tables.
const amounts = (text) => [...text.matchAll(/€([\d,]+)/g)].map((m) => Number(m[1].replaceAll(',', '')));
const totals = (s) => s.sections.flatMap((x) => [...x.html.matchAll(/<tr class="total">([\s\S]*?)<\/tr>/g)].map((m) => m[1]).filter((row) => row.includes('Total, VAT included')).map(amounts));
const lightTotals = need(totals(light).find((t) => t.length === 4), 'the lighting totals');
const solarTotals = totals(solar).flat();
if (solarTotals.length !== 3) throw new Error('Expected 3 solar totals');
const costs = [
  ...['Indoor lighting', 'Living and dining fittings', 'Ceiling fans', 'Outdoor and pool lighting'].map((name, i) => [name, lightTotals[i], '']),
  ...['Solar panels and battery', 'Air conditioning control', 'Pool heating and cover'].map((name, i) => [name, solarTotals[i], 'sun']),
];
const most = Math.max(...costs.map((c) => c[1]));
const saving = need(read('docs/solar-extension.html').match(/save about (€[\d,]+) a year/), 'the yearly saving')[1];

const view = ({ intro, sections }) => `${screen(intro)}<div class="spec"><nav class="toc" aria-label="Sections">${sections.map((s) => `<a href="#${s.id}">${s.title}</a>`).join('')}</nav><div>${sections.map((s) => `<section id="${s.id}"><h2>${s.title}</h2>${s.html}</section>`).join('\n')}</div></div>`;
const hundreds = (v) => euro(Math.round(v / 100) * 100);
const fill = {
  SVGCSS: [...new Set([...drawingCss(light.css), ...drawingCss(solar.css)])].join('\n'),
  INTRO: 'New linear lighting for the house, veranda and pool, with solar power and a heated pool as options.',
  TOTAL: hundreds(costs.reduce((sum, c) => sum + c[1], 0)),
  SAVING: saving,
  BARS: costs.map(([name, value, cls]) => `<span>${name}</span><b>${hundreds(value)}</b><i class="${cls}" style="width:${((value / most) * 100).toFixed(1)}%"></i>`).join(''),
  SHOTS: shots.map((s) => `<figure><button aria-label="Enlarge: ${s.title}"><img src="${s.src}" alt="${s.alt}" width="1440" height="900" loading="lazy" style="height:auto"></button><figcaption><strong>${s.title}</strong>${s.caption}</figcaption></figure>`).join(''),
  RENDERNOTE: need(renderNote, 'the note about the renders'),
  LIGHT: view(light),
  SOLAR: view(solar),
};
const page = read('page/index.html').replace(/@@(\w+)@@/g, (_, key) => need(fill[key], key));

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'app'), { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), page);
fs.mkdirSync(path.join(out, 'images'));
for (const name of new Set([...page.matchAll(/(?:src|href)="images\/([^"]+)"/g)].map((m) => m[1]))) fs.copyFileSync(path.join(root, 'docs/images', name), path.join(out, 'images', name));

// The demo runs the same server and app files as the house does.
fs.cpSync(path.join(root, 'page/app'), path.join(out, 'app'), { recursive: true });
for (const name of ['app', 'energy', 'hub', 'loads', 'schedule', 'shelly', 'store']) {
  fs.mkdirSync(path.join(out, 'app/server'), { recursive: true });
  fs.copyFileSync(path.join(root, `server/${name}.js`), path.join(out, `app/server/${name}.js`));
}
fs.mkdirSync(path.join(out, 'app/public'));
for (const name of ['app.js', 'plan.js', 'app.css']) fs.copyFileSync(path.join(root, 'public', name), path.join(out, 'app/public', name));
const shell = read('public/index.html');
fs.writeFileSync(path.join(out, 'app/index.html'), read('page/app/index.html').replace('@@BODY@@', () => shell.slice(shell.indexOf('<body>') + 6, shell.indexOf('</body>')).trim()));
const { devices, loads, control } = JSON.parse(read('config/solar.json'));
fs.writeFileSync(path.join(out, 'app/config.js'), `export const house = ${read('config/house.json').trim()};\nexport const solar = ${JSON.stringify({ devices, loads, control }, null, 1)};\n`);
console.log(`Wrote ${out}`);
