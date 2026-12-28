// Draws the ground floor from config/house.json. Used by the app and by tools/build-spec.js.
const pts = (list) => list.map((p) => p.join(',')).join(' ');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Circuits from the electrical drawing carry its panel letter. Fans (F) and outdoor lights (E) are additions. */
export const circuitLabel = (id) => (/^\d/.test(id) ? `A.${id}` : id);

export function fixtureSvg(circuit) {
  const shape = (f) => {
    if (circuit.kind === 'linear') return `<polyline points="${pts(f)}"/>`;
    const [x, y] = f;
    if (circuit.kind === 'fan') return `<path d="M${x},${y} m-3,0 a3,3 0 1 0 6,0 a3,3 0 1 0 -6,0 M${x},${y - 3} V${y - 24} M${x + 2.6},${y + 1.5} l18.2,10.5 M${x - 2.6},${y + 1.5} l-18.2,10.5"/>`;
    // Lamps by the doors face the pool, lamps on the pillars face the house.
    return circuit.kind === 'wall' ? `<path d="M${x - 8},${y} a8,8 0 0 ${circuit.mount === 'pillar' ? 0 : 1} 16,0 z"/>` : `<circle cx="${x}" cy="${y}" r="8"/>`;
  };
  return `<g class="light ${circuit.kind}${circuit.kind !== 'wall' && circuit.kind !== 'fan' && !circuit.existing ? ' new' : ''}" data-circuit="${circuit.id}">${circuit.fixtures.map(shape).join('')}</g>`;
}

export function planSvg(house, { interactive = false, labels = 'name', extra = '', view = house.plan.viewBox } = {}) {
  const rooms = house.rooms
    .map((r) => {
      const attrs = interactive ? ` data-room="${r.id}" role="button" tabindex="0" aria-label="${esc(r.name)}"` : '';
      const words = r.name.split(' ');
      const width = Math.max(...r.outline.map((p) => p[0])) - Math.min(...r.outline.map((p) => p[0]));
      const lines = width < 14 * r.name.length * 0.55 && words.length > 1 ? [words.slice(0, -1).join(' '), words.at(-1)] : [r.name];
      const text = labels === 'name'
        ? `<text x="${r.label[0]}" y="${r.label[1]}">${lines.map((l, i) => `<tspan x="${r.label[0]}" dy="${i ? 13 : lines.length > 1 ? -9 : 0}">${esc(l)}</tspan>`).join('')}</text>`
        : '';
      return `<g class="room${r.outdoor ? ' outside' : ''}"${attrs}><polygon points="${pts(r.outline)}"/>${text}</g>`;
    })
    .join('');
  const shapes = (list, name) => list.map((p) => `<polygon class="${name}" points="${pts(p)}"/>`).join('');
  const { patios, planters, water, columns, steps } = house.plan;
  const edges = steps.map((p) => `<polyline class="step" points="${pts(p)}"/>`).join('');
  return `<svg class="plan" viewBox="${view.join(' ')}" xmlns="http://www.w3.org/2000/svg" ${interactive ? 'role="group"' : 'role="img"'} aria-label="Ground floor plan">${shapes(planters, 'patio')}${rooms}${shapes(patios, 'patio')}${shapes(water, 'water')}${edges}${shapes(columns, 'column')}<g class="lights">${house.circuits.map(fixtureSvg).join('')}</g>${extra}</svg>`;
}
