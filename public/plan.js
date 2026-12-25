// Draws the ground floor from config/house.json. Used by the app and by tools/build-spec.js.
const pts = (list) => list.map((p) => p.join(',')).join(' ');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function fixtureSvg(circuit) {
  const shape = (f) => {
    if (circuit.kind === 'linear') return `<polyline points="${pts(f)}"/>`;
    const [x, y] = f;
    return circuit.kind === 'wall' ? `<path d="M${x - 8},${y} a8,8 0 0 1 16,0 z"/>` : `<circle cx="${x}" cy="${y}" r="8"/>`;
  };
  return `<g class="light ${circuit.kind}${circuit.replacesSpots !== undefined && circuit.replacesSpots > 0 ? ' new' : ''}" data-circuit="${circuit.id}">${circuit.fixtures.map(shape).join('')}</g>`;
}

export function planSvg(house, { interactive = false, labels = 'name', extra = '' } = {}) {
  const rooms = house.rooms
    .map((r) => {
      const attrs = interactive ? ` data-room="${r.id}" role="button" tabindex="0" aria-label="${esc(r.name)}"` : '';
      const words = r.name.split(' ');
      const width = Math.max(...r.outline.map((p) => p[0])) - Math.min(...r.outline.map((p) => p[0]));
      const lines = width < 14 * r.name.length * 0.55 && words.length > 1 ? [words.slice(0, -1).join(' '), words.at(-1)] : [r.name];
      const text = labels === 'name'
        ? `<text x="${r.label[0]}" y="${r.label[1]}">${lines.map((l, i) => `<tspan x="${r.label[0]}" dy="${i ? 13 : lines.length > 1 ? -9 : 0}">${esc(l)}</tspan>`).join('')}</text>`
        : '';
      return `<g class="room"${attrs}><polygon points="${pts(r.outline)}"/>${text}</g>`;
    })
    .join('');
  const patios = house.plan.patios.map((p) => `<polygon class="patio" points="${pts(p)}"/>`).join('');
  return `<svg class="plan" viewBox="${house.plan.viewBox.join(' ')}" xmlns="http://www.w3.org/2000/svg" ${interactive ? 'role="group"' : 'role="img"'} aria-label="Ground floor plan">${patios}${rooms}<g class="lights">${house.circuits.map(fixtureSvg).join('')}</g>${extra}</svg>`;
}
