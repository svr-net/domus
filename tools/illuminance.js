// Works out the light level in each room from the strips in config/house.json.
//
// Direct light: every strip is cut into short pieces that shine like a flat, diffuse surface, and their
// light is added up at points 0.15 m apart on the working plane. Reflected light: what lands on the
// floor and walls is spread evenly over the room, using average reflectances. Furniture is ignored.
export const ASSUMED = {
  lumensPerWatt: 100, // COB strip, 3000 K, CRI 90
  cove: 0.5, // share that leaves a hidden strip by way of the ceiling above it
  wash: 0.35, // share that a lit painted wall sends back into the room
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
export const stripLumens = (c) => c.wattsPerMetre * ASSUMED.lumensPerWatt * (c.mount ? ASSUMED[c.mount] ?? 0 : ASSUMED.cover) * ASSUMED.maintenance;

/** Pendants and lamps, as pieces that shine down, or up at the ceiling. */
function lamps(u, c) {
  return c.fixtures.flatMap(([x, y]) => {
    const lumens = c.lumensEach * ASSUMED[c.mount === 'pendant' ? 'dome' : 'shade'] * ASSUMED.maintenance;
    const at = { x: x * u, y: y * u, z: c.z ?? 1.45, recess: false };
    return c.mount === 'pendant' ? [{ ...at, normal: [0, 0, -1], lumens }] : [-1, 1].map((up) => ({ ...at, normal: [0, 0, up], lumens: lumens / 2 }));
  });
}

function pieces(house, room, circuits) {
  const u = house.plan.metresPerUnit;
  const { height, recessDepth } = house.ceiling;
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
        let normal = [0, 0, -1];
        if (c.recess) {
          // Corner profile: aims 45 degrees down and towards the middle of the recess.
          const [mx, my] = [0, 1].map((n) => (room.recess.reduce((a, p) => a + p[n], 0) / room.recess.length) * u);
          const [nx, ny] = [-(by - ay) / length, (bx - ax) / length];
          const side = Math.sign((mx - (ax + bx) / 2) * nx + (my - (ay + by) / 2) * ny);
          normal = [nx * side * Math.SQRT1_2, ny * side * Math.SQRT1_2, -Math.SQRT1_2];
        }
        if (c.mount === 'wash') normal = [Math.sign(room.label[0] * u - ax), 0, 0];
        const z = c.mount === 'cove' ? height + recessDepth - 0.01 : c.mount === 'wash' ? height / 2 : height + (c.recess ? recessDepth - 0.02 : -0.02);
        for (let j = 0; j < k; j++) {
          const t = (j + 0.5) / k;
          out.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, z, normal, recess: Boolean(c.recess), lumens: (stripLumens(c) * length) / k });
        }
      }
    }
  }
  return out;
}

/** Light level per room, in lux. Rooms with the same `space` are open to each other. */
export function illuminance(house, uses = (c) => c.general) {
  const u = house.plan.metresPerUnit;
  const { height, recessDepth } = house.ceiling;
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
      const xs = poly.map((p) => p[0]);
      const ys = poly.map((p) => p[1]);
      const lux = [];
      for (let x = Math.min(...xs) + ASSUMED.step / 2; x < Math.max(...xs); x += ASSUMED.step) {
        for (let y = Math.min(...ys) + ASSUMED.step / 2; y < Math.max(...ys); y += ASSUMED.step) {
          if (!inside(poly, x, y)) continue;
          let e = 0;
          for (const s of sources) {
            const d = [x - s.x, y - s.y, r.plane - s.z];
            const r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
            const out = d[0] * s.normal[0] + d[1] * s.normal[1] + d[2] * s.normal[2];
            if (out <= 0) continue;
            // The side of the recess hides the strip from points outside it.
            if (s.recess && -(d[0] * s.normal[0] + d[1] * s.normal[1]) * Math.SQRT2 > (-d[2] * 0.02) / (recessDepth - 0.02)) continue;
            e += ((s.lumens / Math.PI) * out * -d[2]) / r2 ** 2;
          }
          lux.push(e);
        }
      }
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
      results[r.id] = { lux: mean, lowest: Math.min(...lux), reflected };
    }
  }
  return results;
}
