// Page style and file writing shared by the specifications.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export const STYLE = `@page { size: A4 landscape; margin: 11mm 15mm 11mm; }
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
.note { break-inside: avoid; background: #fff3dc; padding: 8pt 11pt; max-width: none; border-radius: 3pt; }
.check { break-inside: avoid; border: 1.4pt solid #d9480f; padding: 6pt 10pt; max-width: none; border-radius: 3pt; } .check > strong:first-child { color: #b83a08; }
.rooms td:first-child { white-space: nowrap; } .rooms th:nth-child(2) { width: 15%; }
.tight { font-size: 9pt; } .tight th, .tight td { padding-top: 1.6pt; padding-bottom: 1.6pt; } .rooms th:last-child { width: 10%; }
.page { break-before: page; }
.plan { width: 100%; display: block; } .plan polygon { fill: #f7f8f9; stroke: #8a97a5; stroke-width: 1.5; } .plan .patio { fill: #e2ecdf; stroke: none; }
.light { fill: none; stroke: #5b6b7c; stroke-width: 2; } .light.linear { stroke: #3d7fb8; stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; } .light.linear.new { stroke: #d9480f; } .light.lamp { stroke: #fff; fill: #d9480f; } .light.fan { stroke: #7a3e9d; stroke-width: 3; stroke-linecap: round; } .plan [data-circuit^=E].linear { stroke: #d9480f; stroke-width: 4; } .plan [data-circuit=E8].linear { stroke: #0b7285; }
.plan .water { fill: #bcdde6; stroke: #5f98a8; } .plan .column { fill: #55616d; stroke: none; } .plan .step { fill: none; stroke: #aab4be; stroke-width: 1; } .plan .outside polygon { fill: #fbfaf6; stroke: #c9cfd5; }
.plan .room text { font-size: 11px; fill: #6b7885; text-anchor: middle; } .plan .cid { font-size: 12px; fill: #1d2630; } .plan .cnew { fill: #b83a08; font-weight: 700; }
.plan.large .cid { font-size: 19px; } .plan.large .room text { font-size: 17px; }
.feed { fill: #1d2630; stroke: #fff; stroke-width: 1.5; }
.key { max-width: none; } .key b { display: inline-block; width: 18pt; height: 4pt; border-radius: 2pt; vertical-align: middle; margin: 0 4pt 0 14pt; } .key b:first-child { margin-left: 0; } .key b.dot { width: 7pt; height: 7pt; border-radius: 50%; }
a { color: #1d5f96; } .dense { font-size: 8.3pt; line-height: 1.22; margin: 0 0 6pt; } .dense th, .dense td { padding-top: .9pt; padding-bottom: .9pt; } ul.tight li { margin-bottom: 1.5pt; }
.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; break-inside: avoid; } .plain { margin: 0; } .plain img { width: 100%; }
.section { width: 100%; display: block; } .section .slab { fill: #d5dade; } .section .board { fill: #8a97a5; } .section .lamp { fill: #d9480f; } .section .glow { fill: #ffb45e; opacity: .22; } .section .boxy { fill: #1d2630; } .section .wire, .section .rod { fill: none; stroke: #1d2630; stroke-width: 1.2; } .section .hub { fill: #7a3e9d; } .section .blade { fill: #7a3e9d; } .section .lab path { fill: none; stroke: #566372; stroke-width: .6; } .section text { font-size: 7px; fill: #1d2630; } .section .plaster { fill: #aab4be; } .section .big text { font-size: 12px; } .section .big path { stroke-width: 1; }
.products { display: grid; grid-template-columns: repeat(4, 1fr); gap: 7mm 8mm; } .products figure, .render { margin: 0; break-inside: avoid; }
.products img { display: block; width: 100%; height: 50mm; object-fit: contain; } .products figcaption { font-size: 9pt; margin-top: 4pt; } .products strong { font-size: 10pt; } .products figcaption > strong:first-child { display: block; } .products.five { grid-template-columns: repeat(5, 1fr); gap: 6mm; } .five img { height: 42mm; }
.render img { display: block; width: 100%; max-width: 228mm; } .render figcaption { margin-top: 5pt; max-width: 228mm; }
.kelvin { display: inline-block; padding: 0 5pt; border-radius: 6pt; white-space: nowrap; color: #1d2630; } .plan .tone { font-size: 15px; fill: #1d2630; text-anchor: middle; } .plan .tone .big { font-weight: 700; } .section .mid text { font-size: 13px; } .section .mid path { stroke-width: 1; }
.products.three { grid-template-columns: repeat(3, 1fr); gap: 6mm 10mm; } .products.three img { height: 56mm; }
.products.fans { grid-template-columns: 1fr 1fr; } .products.fans img { height: 26mm; }
.boxed { display: grid; grid-template-columns: 118mm 1fr; gap: 9mm; align-items: start; break-inside: avoid; } .boxed h3 { margin-top: 0; }
.box { width: 100%; display: block; } .box circle { fill: #1d2630; stroke: #fff; stroke-width: .6; } .box text { fill: #fff; font-size: 5px; font-weight: 600; text-anchor: middle; }
`;

// Block diagrams.
export const WIRING = `.wiring { width: 100%; display: block; } .wiring rect { fill: #f7f8f9; stroke: #8a97a5; } .wiring .strong rect { stroke: #1d2630; stroke-width: 1.6; } .wiring .app rect { fill: #fff3dc; stroke: #d9a441; } .wiring text { font-size: 10.5px; fill: #1d2630; } .wiring .t { font-weight: 600; font-size: 11.5px; }
.wiring path { fill: none; stroke-width: 2; } .wiring .dc { stroke: #d9480f; } .wiring .ac { stroke: #1d2630; } .wiring .data { stroke: #257de0; stroke-width: 1.4; stroke-dasharray: 4 3; }`;

// Keeps a number and its unit on one line.
const cell = (c) => String(c).replace(/(\d) (m|W|A|lm|lx|kW|kWp|kWh|V)\b/g, '$1&nbsp;$2');
export const table = (head, rows, cls = '') =>
  `<table class="${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${r.total ? ' class="total"' : ''}>${(r.total ?? r).map((c) => `<td>${cell(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
export const link = (href, text) => `<a href="${href}">${text}</a>`;
/** A box for the one length that is not sure yet: the end of the terrace at bedroom 1. */
export const terraceCheck = (text) => `<p class="check"><strong>To check on site: how long the terrace at bedroom 1 is.</strong> ${text}</p>`;
export const euro = (v) => `€${Math.round(v).toLocaleString('en-GB')}`;

/** Writes docs/<name>.html, and the PDF when Playwright is installed. */
export async function publish(name, html) {
  const out = path.join(import.meta.dirname, '..', 'docs', name);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(`${out}.html`, html);
  console.log(`Wrote ${out}.html`);
  let chromium;
  try {
    ({ chromium } = createRequire(import.meta.url)('playwright'));
  } catch {
    console.log('Playwright is not installed, so the PDF was not updated. Open the HTML file and print it to PDF.');
    return;
  }
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`file://${out}.html`);
  await page.pdf({ path: `${out}.pdf`, preferCSSPageSize: true, printBackground: true });
  await browser.close();
  console.log(`Wrote ${out}.pdf`);
}
