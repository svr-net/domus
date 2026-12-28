// Works out the light level in each room from the strips in config/house.json.
//
// Direct light: every strip is cut into short pieces that shine like a flat, diffuse surface, and their
// light is added up at points 0.15 m apart on the working plane. Reflected light: what lands on the
// floor and walls is spread evenly over the room, using average reflectances. Furniture is ignored.
export const ASSUMED = {
  lumensPerWatt: 100, // COB strip, 3000 K, CRI 90
  dome: 0.7, // share that leaves a pendant, straight down
  shade: 0.6, // share that leaves a lampshade, half of it up and half down
  cover: 0.7, // share of the light that passes a frosted cover
  maintenance: 0.8, // ageing and dust
  reflect: { ceiling: 0.8, wall: 0.45, floor: 0.3 }, // walls include dark windows and wood
  step: 0.15,
};

const inside = (poly, x, y) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const shoelace = (p) => Math.abs(p.reduce((a, [x, y], i) => a + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0)) / 2;
const perimeter = (p) => p.reduce((a, [x, y], i) => a + Math.hypot(p[(i + 1) % p.length][0] - x, p[(i + 1) % p.length][1] - y), 0);

/** Lumens that one metre of strip gives to the room, after ageing. Light near the floor is not counted. */
export const stripLumens = (c) => c.wattsPerMetre * ASSUMED.lumensPerWatt * (c.mount ? 0 : ASSUMED.cover) * ASSUMED.maintenance;

/** Pendants and lamps, as pieces that shine down, or up at the ceiling. Lit mirrors shine into the room. */
function lamps(u, c) {
  return c.fixtures.flatMap(([x, y]) => {
    const lumens = c.lumensEach * ASSUMED[c.mount === 'pendant' ? 'dome' : 'shade'] * ASSUMED.maintenance;
    const at = { x: x * u, y: y * u, z: c.z ?? 1.45 };
    if (c.mount === 'mirror') return [{ ...at, normal: [...c.facing, 0], lumens: c.lumensEach * ASSUMED.maintenance }]; // lumens at the front
    return c.mount === 'pendant' ? [{ ...at, normal: [0, 0, -1], lumens }] : [-1, 1].map((up) => ({ ...at, normal: [0, 0, up], lumens: lumens / 2 }));
  });
}

function pieces(house, room, circuits) {
  const u = house.plan.metresPerUnit;
  const { height } = house.ceiling;
  const out = [];
  for (const c of circuits) {
    if (c.kind === 'lamp') {
      out.push(...lamps(u, c));
      continue;
    }
    for (const f of c.fixtures) {
      for (let i = 1; i < f.length; i++) {
        const [ax, ay] = f[i - 1].map((v) => v * u);
        const [bx, by] = f[i].map((v) => v * u);
        const length = Math.hypot(bx - ax, by - ay);
        const k = Math.ceil(length / 0.1);
        const normal = [0, 0, -1];
        const z = height; // the lines are flush with the ceiling
        for (let j = 0; j < k; j++) {
          const t = (j + 0.5) / k;
          out.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, z, normal, lumens: (stripLumens(c) * length) / k });
        }
      }
    }
  }
  return out;
}

/** Direct light at every point of a grid inside an outline, in lux. */
function grid(outline, plane, u, sources) {
  const poly = outline.map((p) => p.map((v) => v * u));
  const [xs, ys] = [0, 1].map((k) => poly.map((p) => p[k]));
  const lux = [];
  for (let x = Math.min(...xs) + ASSUMED.step / 2; x < Math.max(...xs); x += ASSUMED.step) {
    for (let y = Math.min(...ys) + ASSUMED.step / 2; y < Math.max(...ys); y += ASSUMED.step) {
      if (!inside(poly, x, y)) continue;
      let e = 0;
      for (const s of sources) {
        const d = [x - s.x, y - s.y, plane - s.z];
        const r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
        const out = d[0] * s.normal[0] + d[1] * s.normal[1] + d[2] * s.normal[2];
        if (out <= 0) continue;
        e += ((s.lumens / Math.PI) * out * -d[2]) / r2 ** 2;
      }
      lux.push(e);
    }
  }
  return lux;
}

/** Light level per room, in lux. Rooms with the same `space` are open to each other. A room may name a `spot`: one work surface in it. */
export function illuminance(house, uses = (c) => c.general) {
  const u = house.plan.metresPerUnit;
  const { height } = house.ceiling;
  const rooms = house.rooms.filter((r) => !r.outdoor);
  const results = {};
  for (const space of new Set(rooms.map((r) => r.space ?? r.id))) {
    const group = rooms.filter((r) => (r.space ?? r.id) === space);
    const sources = group.flatMap((r) => pieces(house, r, house.circuits.filter((c) => c.room === r.id && ['linear', 'lamp'].includes(c.kind) && uses(c))));
    const total = sources.reduce((a, s) => a + s.lumens, 0);
    let landed = 0;
    let area = 0;
    let walls = 0;
    const direct = {};
    for (const r of group) {
      const poly = r.outline.map((p) => p.map((v) => v * u));
      const lux = grid(r.outline, r.plane, u, sources);
      const a = shoelace(poly);
      direct[r.id] = lux;
      landed += (lux.reduce((p, q) => p + q, 0) / lux.length) * a;
      area += a;
      walls += perimeter(poly) * height;
    }
    const { ceiling, wall, floor } = ASSUMED.reflect;
    const surface = 2 * area + walls;
    const average = (area * (ceiling + floor) + walls * wall) / surface;
    const reflected = (Math.min(landed, total) * floor + Math.max(total - landed, 0) * wall) / (surface * (1 - average));
    for (const r of group) {
      const lux = direct[r.id].map((e) => e + reflected);
      const mean = lux.reduce((a, b) => a + b, 0) / lux.length;
      const spot = r.spot && grid(r.spot.outline, r.spot.plane, u, sources);
      results[r.id] = { lux: mean, lowest: Math.min(...lux), reflected, spot: spot && reflected + spot.reduce((a, b) => a + b, 0) / spot.length };
    }
  }
  return results;
}
