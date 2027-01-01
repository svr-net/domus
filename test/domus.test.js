import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';
import { createApp } from '../server/app.js';
import { Energy } from '../server/energy.js';
import { Hub } from '../server/hub.js';
import { isDue, localParts, startScheduler, sunTimes } from '../server/schedule.js';
import { isLocalAddress, rpc } from '../server/shelly.js';
import { Store } from '../server/store.js';
import { illuminance } from '../tools/illuminance.js';
import { Loads } from '../server/loads.js';
import { Pool } from '../server/pool.js';
import { airconUse, poolHeat } from '../tools/heat.js';
import { DAYS, monthlyYield, simulateYear } from '../tools/solar.js';

const house = JSON.parse(fs.readFileSync(new URL('../config/house.json', import.meta.url)));
const solar = JSON.parse(fs.readFileSync(new URL('../config/solar.json', import.meta.url)));
const poolConfig = JSON.parse(fs.readFileSync(new URL('../config/pool.json', import.meta.url)));
const hvac = JSON.parse(fs.readFileSync(new URL('../config/hvac.json', import.meta.url)));
const listen = (server) => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server.address().port)));

async function boot(t, { password, demo = true, ...options } = {}) {
  const store = new Store();
  const hub = new Hub(house, { demo, addresses: () => store.data.addresses, modes: () => store.data.heatPumps, ...options });
  await hub.refresh();
  const { server, runAction } = createApp({ house, hub, store, password });
  const port = await listen(server);
  t.after(() => { server.closeAllConnections(); server.close(); });
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...headers }, ...(body && { body: JSON.stringify(body) }) });
    return { status: res.status, headers: res.headers, data: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
  };
  return { store, hub, call, runAction };
}

test('house config is consistent with the drawing and the device ratings', () => {
  const rooms = new Set(house.rooms.map((r) => r.id));
  const devices = new Map(house.devices.map((d) => [d.id, d]));
  const used = new Set();
  const limits = { 'Pro RGBWW PM': [5, 6, 16], 'Plus RGBW PM': [4, 4, 10] };
  const driver = { 'XLG-75-24': 74.4, 'XLG-100-24': 96, 'XLG-150-24': 150, 'XLG-200-24': 199.2, 'HLG-480H-24': 480 };
  for (const c of house.circuits) {
    assert.ok(rooms.has(c.room) && devices.has(c.device), c.id);
    for (const channel of c.channels) {
      const slot = `${c.device}/${channel}`;
      assert.ok(!used.has(slot), `${slot} is used twice`);
      used.add(slot);
    }
    if (c.kind === 'linear') {
      const drawn = c.fixtures.flatMap((f) => f.slice(1).map((p, i) => Math.hypot(p[0] - f[i][0], p[1] - f[i][1]))).reduce((a, b) => a + b, 0) * house.plan.metresPerUnit;
      assert.ok(Math.abs(drawn - c.length) < 0.2, `${c.id}: drawn ${drawn.toFixed(2)} m, listed ${c.length} m`);
    }
  }
  for (const d of house.devices.filter((x) => x.driver)) {
    const [channels, perChannel, total] = limits[d.model];
    const watts = house.circuits.filter((c) => c.device === d.id).map((c) => {
      const w = c.kind === 'lamp' ? c.wattsEach * c.fixtures.length : c.length * c.wattsPerMetre;
      assert.ok(c.channels.every((x) => x < channels) && w / c.channels.length / 24 <= perChannel, c.id);
      return w;
    });
    const sum = watts.reduce((a, b) => a + b);
    assert.ok(sum / 24 <= total && sum <= driver[d.driver] * 0.8, `${d.id}: ${sum} W`);
  }
  for (const r of house.rooms) {
    assert.ok(house.circuits.some((c) => c.room === r.id), `${r.id} has no light`);
    assert.ok(r.outdoor || house.switchPoints.some((p) => p.room === r.id), `${r.id} has no switch`);
  }
  const wall = (id) => house.circuits.find((c) => c.id === id).kind === 'wall';
  const wired = new Set(house.switchPoints.flatMap((p) => [...p.buttons.flat(), ...(p.hold ?? [])]));
  assert.deepEqual([...wired].sort(), house.circuits.map((c) => c.id).sort());
  for (const p of house.switchPoints) {
    const lines = p.buttons.filter((b) => !wall(b[0])).length;
    assert.ok(lines <= 4 && Boolean(lines) === Boolean(p.by), p.place);
  }
  assert.equal(house.switchPoints.filter((p) => !p.new).reduce((n, p) => n + p.buttons.length, 0), 52); // 39 on the drawing. Where a room has three lines, one switch has a button for each line and one for all
  // Every new line must pass over the light point that feeds it, or state the length of its cable hidden in the ceiling.
  for (const c of house.circuits.filter((x) => x.feed)) {
    const [x, y] = c.feed;
    const gap = Math.min(...c.fixtures.flatMap((f) => f.slice(1).map(([bx, by], i) => {
      const [ax, ay] = f[i];
      const k = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      return Math.hypot(ax + k * (bx - ax) - x, ay + k * (by - ay) - y);
    }))) * house.plan.metresPerUnit;
    assert.ok(Math.abs(gap - (c.hiddenCable ?? 0)) < 0.15, `${c.id} is ${gap.toFixed(2)} m from its feed`);
  }
  const total = (key) => house.circuits.reduce((n, c) => n + (c[key] ?? 0), 0);
  const walls = house.circuits.filter((c) => c.kind === 'wall');
  assert.deepEqual([total('replacesSpots'), total('replacesCeiling'), walls.reduce((n, c) => n + (c.mount === 'pillar' ? 0 : c.drawn ?? c.fixtures.length), 0)], [26, 14, 5]);
  // One lamp on each side of every veranda opening.
  const pillars = walls.filter((c) => c.mount === 'pillar');
  for (const c of walls) if (!pillars.includes(c)) assert.equal(c.fixtures.length, 2, c.id);
  // The entrance side has lamps with their own sensor, on the 13 cables seen in the site photos. The app does not switch them.
  assert.equal(house.sensorLamps.flatMap((s) => s.fixtures).length, 13);
  // One lamp on the front of every pillar, where the cable comes out.
  const middle = house.plan.columns.map((p) => [(p[0][0] + p[1][0]) / 2, Math.min(...p.map(([, y]) => y))].map((v) => v.toFixed(0)).join());
  assert.deepEqual(pillars.flatMap((c) => c.fixtures).map((p) => p.map((v) => v.toFixed(0)).join()).sort(), middle.sort());
});

test('every flight of stairs has a light on the top step and then on every second one', () => {
  // The step edges on the plan are listed flight by flight, each from the top step down.
  const edges = house.plan.steps.map((p) => (p.length === 4 ? p.slice(1, 3) : p).flat());
  for (const c of house.circuits.filter((x) => x.flights)) {
    const lit = (edge) => c.fixtures.some((f) => f.flat().every((v, i) => Math.abs(v - edge[i]) < 3.5));
    for (const n of c.flights) {
      assert.deepEqual(edges.splice(0, n).map(lit), Array.from({ length: n }, (_, i) => i % 2 === 0), c.id);
    }
    assert.equal(c.fixtures.length, c.flights.reduce((a, n) => a + Math.ceil(n / 2), 0), c.id);
  }
});

test('every room is bright enough, and fans are only where they belong', () => {
  const general = illuminance(house);
  const all = illuminance(house, () => true);
  for (const r of house.rooms.filter((x) => !x.outdoor)) {
    assert.ok(general[r.id].lux >= r.target * 0.85 && all[r.id].lux >= r.target * 0.9, `${r.id}: ${general[r.id].lux.toFixed(0)} lx`);
  }
  assert.deepEqual(house.circuits.filter((c) => c.kind === 'fan').map((c) => c.room), ['bed1', 'bed2', 'living', 'living']);
  // One light colour for each purpose, and one for lights that are seen together.
  for (const c of house.circuits) assert.equal(Boolean(c.kelvin), ['linear', 'lamp'].includes(c.kind), c.id);
  // Bathrooms 1 and 2 have two open corners on the ceiling, and bathroom 3 a closed frame. Each has lit mirrors and a night light under every basin, with its own button.
  for (const id of ['bath1', 'bath2', 'bath3']) {
    const list = house.circuits.filter((c) => c.room === id);
    const [first, ...rest] = list.find((c) => /^Ceiling (corners|frame)$/.test(c.name)).fixtures;
    if (id === 'bath3') assert.ok(!rest.length && first.length === 5 && first[0].join() === first[4].join(), id);
    else assert.deepEqual([first.length, ...rest.map((f) => f.length)], [3, 3], id);
    const [mirror, ...others] = list.filter((c) => c.mount === 'mirror');
    const basin = list.find((c) => c.mount === 'basin');
    assert.ok(!others.length && basin.ip === 'IP67' && basin.fixtures.length === mirror.fixtures.length, id);
    assert.ok(house.switchPoints.some((p) => p.room === id && p.buttons.some((b) => b.join() === basin.id)), id);
  }
  // Both entrances have the same pair of short lines, on their own output and button. The corridor line ends where the corridor does.
  const pair = (id) => house.circuits.find((c) => c.id === id).fixtures.map(([a, b]) => [a[0] === b[0], (b[1] - a[1]).toFixed(1)].join());
  assert.deepEqual(pair('52.1'), pair('53.9'));
  assert.equal(pair('52.1').length, 2);
  assert.ok(house.switchPoints.some((p) => p.buttons.some((b) => b.join() === '53.9')));
  assert.ok(Math.max(...house.circuits.find((c) => c.id === '53.1').fixtures.flat().map(([x]) => x)) < 712);
  // Every room with three lines switches them one by one: each has its own output, and one switch has a button for each line and one for all.
  const THREE = { bed1: ['55.1', '55.7', '55.8'], bed2: ['56.1', '56.7', '56.8'], learning: ['54.1', '54.3', '54.4'], living: ['52.2', '52.3', '52.6'], kitchen: ['51.1', '51.6', '51.7'] };
  for (const [id, lines] of Object.entries(THREE)) {
    const list = lines.map((x) => house.circuits.find((c) => c.id === x));
    assert.deepEqual([new Set(list.map((c) => c.device)).size, new Set(list.flatMap((c) => c.channels)).size], [1, 3], id);
    assert.ok(list.every((c) => c.room === id && c.channels.length === 1), id);
    assert.ok(house.switchPoints.some((p) => p.buttons.map((b) => b.join()).sort().join(' ') === [...lines, lines.join()].sort().join(' ')), id);
  }
  // In the bedrooms the three lines do not touch, and the fan hangs over the end of the bed, on its middle line.
  for (const [id, fan, foot] of [['bed1', 'F1', 209], ['bed2', 'F2', 1431]]) {
    const lines = THREE[id].map((x) => house.circuits.find((c) => c.id === x).fixtures);
    assert.ok(lines.every((f) => f.length === 1 && f[0].length === 2), id);
    const ends = lines.map(([f]) => f);
    for (const [a, b] of [[0, 1], [1, 2]]) assert.ok(Math.min(...ends[a].flatMap((p) => ends[b].map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))) * house.plan.metresPerUnit > 0.4, id);
    assert.deepEqual(house.circuits.find((c) => c.id === fan).fixtures, [[foot, 543.5]]);
  }
  // In bathrooms 1 and 2 the ceiling corners and the shower line are separate.
  for (const n of ['55', '56']) for (const id of [`${n}.4`, `${n}.5`]) assert.ok(house.switchPoints.some((p) => p.buttons.some((b) => b.join() === id)), id);
  // Flush lines stay at least 12 cm from the walls, so that the profile fits beside the edge channel and a curtain.
  for (const c of house.circuits.filter((x) => x.room !== 'kitchen' && Object.values(THREE).flat().includes(x.id))) {
    const { outline } = house.rooms.find((r) => r.id === c.room);
    const [xs, ys] = [0, 1].map((k) => outline.map((p) => p[k]));
    for (const [x, y] of c.fixtures.flat()) assert.ok(Math.min(x - Math.min(...xs), Math.max(...xs) - x, y - Math.min(...ys), Math.max(...ys) - y) * house.plan.metresPerUnit > 0.12, c.id);
  }
  // Every driver above a ceiling can be reached: through a hatch in its room, clear of the lines and fans, or beside an air conditioner.
  const at = house.plan.metresPerUnit;
  for (const d of house.devices.filter((x) => x.driver && x.location.startsWith('Above the ceiling'))) {
    if (d.location.endsWith('by the air conditioner')) continue;
    const own = house.circuits.filter((c) => c.device === d.id && !c.mount);
    const { outline } = house.rooms.find((r) => r.id === own[0].room);
    const [xs, ys] = [0, 1].map((k) => outline.map((p) => p[k]));
    const [x, y] = d.hatch;
    assert.ok(Math.min(x - Math.min(...xs), Math.max(...xs) - x, y - Math.min(...ys), Math.max(...ys) - y) * at > 0.2, `${d.id} hatch is in a wall`);
    for (const c of house.circuits.filter((q) => q.kind === 'linear' && !q.mount && q.room === own[0].room)) for (const f of c.fixtures) for (let i = 1; i < f.length; i++) {
      const [[ax, ay], [bx, by]] = [f[i - 1], f[i]];
      const gap = Math.max(Math.min(ax, bx) - x, x - Math.max(ax, bx), Math.min(ay, by) - y, y - Math.max(ay, by));
      assert.ok(gap * at > 0.18, `${d.id} hatch touches ${c.id}`);
    }
  }
  // Air outlets, grilles and hatches keep clear of the flush lines, the light hatches and the fan blades.
  const box = ([ax, ay, bx, by]) => [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
  const apart = (p, q) => Math.max(p[0] - q[2], q[0] - p[2], p[1] - q[3], q[1] - p[3]) * at;
  const slot = ([ax, ay, bx, by]) => box([ax, ay - 0.95, bx, by + 0.95]); // 4 cm wide
  const flush = house.circuits.filter((c) => c.kind === 'linear' && !c.mount).flatMap((c) => c.fixtures.flatMap((f) => f.slice(1).map((p, i) => [c.id, box([...f[i], ...p])])));
  for (const u of hvac.units.filter((x) => x.type === 'concealed')) for (const o of [...u.slots.map(slot), ...u.returns.map(box), ...u.hatches.map(box)]) {
    for (const [id, l] of flush) assert.ok(apart(o, l) > 0.1, `${u.id} opening ${o} touches ${id}`);
    for (const d of house.devices.filter((x) => x.hatch)) assert.ok(apart(o, [d.hatch[0] - 7, d.hatch[1] - 7, d.hatch[0] + 7, d.hatch[1] + 7]) > 0.1, `${u.id} opening ${o} touches the hatch of ${d.id}`);
    for (const f of house.circuits.filter((c) => c.kind === 'fan')) assert.ok(apart(o, [...f.fixtures[0], ...f.fixtures[0]]) - f.diameter / 2 > 0.3, `${u.id} opening ${o} is too close to ${f.id}`);
  }
  // Motion sensors switch lights in their own room only, and sit clear of lines, hatches and moving air.
  for (const x of house.sensors) {
    const spot = [x.at[0] - 2.5, x.at[1] - 2.5, x.at[0] + 2.5, x.at[1] + 2.5]; // 106 mm wide
    for (const id of x.controls) assert.equal(house.circuits.find((c) => c.id === id).room, x.room, id);
    for (const [id, l] of flush) assert.ok(apart(spot, l) > 0.08, `sensor ${x.place} touches ${id}`);
    for (const d of house.devices.filter((q) => q.hatch)) assert.ok(apart(spot, [d.hatch[0] - 7, d.hatch[1] - 7, d.hatch[0] + 7, d.hatch[1] + 7]) > 0.2, `sensor ${x.place} touches ${d.id}`);
    for (const u of hvac.units.filter((q) => q.type === 'concealed')) {
      for (const o of [...u.slots.map(slot), ...u.returns.map(box)]) assert.ok(apart(spot, o) > 1, `sensor ${x.place} is in the air of ${u.id}`);
      for (const o of u.hatches.map(box)) assert.ok(apart(spot, o) > 0.2, `sensor ${x.place} touches a hatch of ${u.id}`);
    }
  }
  // The bedroom wardrobes are at most 65 cm deep and reach the ceiling, so nothing opens above them. They start 30 cm from the sliding door wall, behind the air slot, and end before the switch beside the door.
  const WARDROBES = [[302.3, 445.2, 333, 596.4], [1307, 446.2, 1337.7, 596.4]];
  for (const u of hvac.units.filter((x) => ['bed1', 'bed2'].includes(x.areas[0]))) for (const o of [...u.slots.map(slot), ...u.returns.map(box)]) for (const w of WARDROBES) assert.ok(apart(o, w) > 0.05, `${u.id} opens above a wardrobe`);
  // In the bedrooms the light is 50 cm from the sliding doors, the dressing table wall and the wardrobe, and bed, fan and light share one middle line. In the living room it is 50 cm from the walls, and 60 cm from the blades.
  const near = (v, want, what) => assert.ok(Math.abs(v * at - want) < 0.03, `${what}: ${(v * at).toFixed(2)} m`);
  for (const [id, front, side, fan, w] of [['55.1', '55.7', '55.8', 'F1', 302.3], ['56.1', '56.7', '56.8', 'F2', 1337.7]]) {
    const c = house.circuits.find((x) => x.id === id);
    const ys = house.rooms.find((r) => r.id === c.room).outline.map((p) => p[1]);
    const [a, b] = [c, house.circuits.find((x) => x.id === side)].map((x, i) => x.fixtures[0][i ? 0 : 1]);
    near(a[1] - Math.min(...ys), 0.5, `${id} to the sliding doors`);
    near(Math.max(...ys) - b[1], 0.5, `${id} to the dressing table wall`);
    near(Math.abs(house.circuits.find((x) => x.id === front).fixtures[0][0][0] - w), 0.5, `${front} to the wardrobe`);
    near(house.circuits.find((x) => x.id === fan).fixtures[0][1] - (a[1] + b[1]) / 2, 0, `${fan} on the middle line`);
  }
  const side = (id) => house.circuits.find((c) => c.id === id).fixtures[0];
  near(side('52.3')[0][0] - 842, 0.5, 'dining side');
  near(1168 - side('52.6')[0][0], 0.5, 'television side');
  near(side('52.2')[0][1] - 433, 0.5, 'window side');
  for (const f of house.circuits.filter((c) => c.kind === 'fan')) for (const [id, l] of flush) assert.ok(apart(l, [...f.fixtures[0], ...f.fixtures[0]]) - f.diameter / 2 > 0.59, `${f.id} is too close to ${id}`);
  const hanging = house.circuits.filter((c) => c.mount === 'pendant').flatMap((c) => c.fixtures);
  for (const f of house.circuits.filter((c) => c.kind === 'fan')) {
    for (const p of hanging) assert.ok(Math.hypot(p[0] - f.fixtures[0][0], p[1] - f.fixtures[0][1]) * house.plan.metresPerUnit > 1.2, `${f.id} is too close to a pendant`);
    // Lucci Air asks for at least 0.3 m between the blades and any wall. This keeps 0.6 m.
    const { outline } = house.rooms.find((r) => r.id === f.room);
    const [x, y] = f.fixtures[0];
    const [xs, ys] = [0, 1].map((k) => outline.map((p) => p[k]));
    const gap = Math.min(x - Math.min(...xs), Math.max(...xs) - x, y - Math.min(...ys), Math.max(...ys) - y) * house.plan.metresPerUnit - f.diameter / 2;
    assert.ok(gap >= 0.6, `${f.id}: ${gap.toFixed(2)} m from the wall`);
  }
});

test('only home network addresses are accepted', () => {
  for (const ok of ['192.168.1.4', '10.0.0.2:80', '172.20.1.1', 'shellyplus-ab12.local']) assert.ok(isLocalAddress(ok), ok);
  for (const no of ['8.8.8.8', '172.32.0.1', '127.0.0.1', 'example.com', '192.168.1.4/x', '192.168.1.4@evil.com', '10.0.0.1:99999', '']) assert.ok(!isLocalAddress(no), no);
});

test('rpc signs in to a password-protected Shelly', async (t) => {
  const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const device = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const h = req.headers.authorization;
    const get = (k) => h.match(new RegExp(`\\b${k}="?([^",]+)`))[1];
    const expected = h && sha(`${sha('admin:shelly-1:secret')}:N0nce=:${get('nc')}:${get('cnonce')}:auth:${sha('POST:/rpc')}`);
    if (!h || get('response') !== expected) {
      res.writeHead(401, { 'www-authenticate': 'Digest qop="auth", realm="shelly-1", nonce="N0nce=", algorithm=SHA-256' });
      return res.end();
    }
    const { method, params } = JSON.parse(body);
    res.end(JSON.stringify(method === 'Bad' ? { error: { code: -1, message: 'nope' } } : { id: 1, result: { method, params } }));
  });
  const address = `127.0.0.1:${await listen(device)}`;
  t.after(() => { device.closeAllConnections(); device.close(); });
  assert.deepEqual(await rpc(address, 'Light.Set', { id: 0, on: true }, { password: 'secret' }), { method: 'Light.Set', params: { id: 0, on: true } });
  await assert.rejects(rpc(address, 'X', null, { password: 'wrong' }), /refused the password/);
  await assert.rejects(rpc(address, 'X'), /needs a password/);
  await assert.rejects(rpc(address, 'Bad', null, { password: 'secret' }), /nope/);
  await assert.rejects(rpc('127.0.0.1:1', 'X'), /cannot be reached/);
});

test('lights switch, dim and reject bad input', async (t) => {
  const { call, hub } = await boot(t);
  const on = await call('POST', '/api/circuits/55.4', { on: true, brightness: 50 });
  assert.deepEqual(on.data, { on: true, brightness: 50, watts: 34.8, online: true });
  assert.equal((await call('POST', '/api/circuits/53.8', { on: true })).data.on, true);
  assert.equal((await call('POST', '/api/circuits/53.8', { brightness: 10 })).status, 400);
  assert.equal((await call('POST', '/api/circuits/E1', { on: true, brightness: 50 })).data.watts, 26, 'four pillar lamps at half');
  assert.equal((await call('POST', '/api/circuits/55.4', { brightness: 0 })).status, 400);
  assert.equal((await call('POST', '/api/circuits/55.4', {})).status, 400);
  assert.equal((await call('POST', '/api/circuits/99.9', { on: true })).status, 404);
  assert.equal((await call('POST', '/api/circuits/55.3', { on: true })).data.watts, 60, 'two mirrors on one relay');
  assert.equal((await call('POST', '/api/circuits/55.3', { brightness: 50 })).status, 400, 'mirrors do not dim');
  await call('POST', '/api/off', { room: 'bath1' });
  assert.equal(hub.state['55.4'].on, false);
  assert.equal(hub.state['53.8'].on, true);
  await call('POST', '/api/circuits/F1', { on: true });
  assert.equal((await call('POST', '/api/circuits/F1', { brightness: 50 })).status, 400);
  await call('POST', '/api/circuits/53.5', { on: true, brightness: 50 });
  assert.equal(hub.state['53.5'].watts, 64.8, 'both outputs of the laundry light count');
  await call('POST', '/api/circuits/53.9', { on: true, brightness: 50 });
  assert.deepEqual([hub.state['53.9'].watts, hub.state['53.1'].on], [14.4, false], 'the pool-side entrance has its own light');
  await call('POST', '/api/circuits/55.7', { on: true, brightness: 100 });
  assert.deepEqual([hub.state['55.7'].watts, hub.state['55.1'].on, hub.state['55.8'].on], [32.4, false, false], 'the lines of a bedroom work one by one');
  await call('POST', '/api/off', {});
  assert.ok(Object.entries(hub.state).every(([id, s]) => s.on === (id === 'F1')), 'only the fan keeps running');
});

test('commands use the documented Shelly methods and one dead device does not block the rest', async (t) => {
  const sent = [];
  const rpcFake = async (address, method, params) => {
    if (address === '10.0.0.9') throw new Error('Device did not answer');
    if (method !== 'Shelly.GetStatus') sent.push([address, method, params]);
    return { 'light:0': { output: true, brightness: 20, apower: 5 }, 'light:1': { output: true, brightness: 20, apower: 5 }, 'light:2': { output: true, brightness: 20, apower: 5 }, 'switch:0': { output: false } };
  };
  const { store, hub, call } = await boot(t, { demo: false, rpc: rpcFake });
  store.data.addresses = { DM524: '10.0.0.2', CU523: '10.0.0.9', CU541: '10.0.0.1' };
  await call('POST', '/api/off', { room: 'learning' }); // the wall light there has no address
  const { data } = await call('POST', '/api/off', { room: 'living' });
  assert.deepEqual(data.failed.map((f) => f.id).sort(), ['52.1', '52.2', '52.3', '52.6', '52.7', '52.8', 'L1']);
  assert.deepEqual(sent.sort(), [['10.0.0.1', 'Light.Set', { id: 0, on: false }], ['10.0.0.1', 'Light.Set', { id: 1, on: false }], ['10.0.0.1', 'Light.Set', { id: 2, on: false }], ['10.0.0.2', 'Light.Set', { id: 0, on: false }]]);
  assert.equal(hub.state['54.1'].brightness, 20);
  assert.equal(hub.state['54.1'].watts, 5);
  assert.equal(hub.state['52.2'].online, false);
});

test('a reading that started before a command does not overwrite its result', async () => {
  let release;
  let output = false;
  const slow = new Promise((ok) => { release = ok; });
  let first = true;
  const hub = new Hub(house, {
    addresses: () => ({ CU521: '10.0.0.1' }),
    rpc: async (_, method, params) => {
      if (method === 'Light.Set') { output = params.on; return null; }
      const reading = { 'light:0': { output, brightness: 50 } };
      if (first) { first = false; await slow; }
      return reading;
    },
  });
  const stale = hub.refreshDevice('CU521');
  await hub.set('52.1', { on: true });
  release();
  await stale;
  assert.equal(hub.state['52.1'].on, true);
});

test('scenes save the current lights and restore them', async (t) => {
  const { call, hub } = await boot(t);
  await call('POST', '/api/circuits/52.2', { on: true, brightness: 33 });
  const { data } = await call('POST', '/api/scenes', { name: ' Dinner ', circuits: ['52.2', '52.4'] });
  const scene = data.at(-1);
  assert.equal(scene.name, 'Dinner');
  await call('POST', '/api/circuits/52.4', { on: true });
  await call('POST', '/api/circuits/52.2', { on: false, brightness: 90 });
  assert.equal((await call('POST', `/api/scenes/${scene.id}/run`, {})).data.ok, true);
  assert.deepEqual([hub.state['52.2'].on, hub.state['52.2'].brightness, hub.state['52.4'].on], [true, 33, false]);
  assert.equal((await call('DELETE', '/api/scenes/evening')).status, 409);
  assert.equal((await call('DELETE', `/api/scenes/${scene.id}`)).status, 200);
});

test('built-in scenes only use circuits that exist and dim only dimmable ones', () => {
  const hub = new Hub(house, { demo: true });
  for (const s of new Store().data.scenes) for (const [id, v] of Object.entries(s.settings)) assert.ok(hub.circuits.has(id) && (!v.brightness || hub.dimmable(id)), `${s.name} ${id}`);
});

test('schedules validate, run at local time and only once a minute', async (t) => {
  const { call, store, hub, runAction } = await boot(t);
  const body = { name: 'Bedtime', at: 'time', time: '23:30', days: [5], action: { allOff: true } };
  assert.equal((await call('POST', '/api/schedules', { ...body, time: '25:00' })).status, 400);
  assert.equal((await call('POST', '/api/schedules', { ...body, days: [] })).status, 400);
  assert.equal((await call('POST', '/api/schedules', { ...body, action: { scene: 'none' } })).status, 400);
  const { data } = await call('POST', '/api/schedules', body);
  const s = store.data.schedules.at(-1);
  assert.equal(data.at(-1).today, '23:30');
  assert.ok(isDue(s, new Date('2026-07-03T20:30:20Z'), house)); // Friday, Athens summer time is UTC+3
  assert.ok(isDue(s, new Date('2026-12-25T21:30:00Z'), house)); // Friday, winter time is UTC+2
  assert.ok(!isDue(s, new Date('2026-12-24T21:30:00Z'), house)); // Thursday
  assert.ok(!isDue({ ...s, enabled: false }, new Date('2026-12-25T21:30:00Z'), house));

  await hub.set('55.4', { on: true });
  let runs = 0;
  const scheduler = startScheduler({ house, schedules: () => store.data.schedules, run: (x) => { runs++; return runAction(x.action); }, clock: () => new Date('2026-12-25T21:30:10Z') });
  scheduler.check();
  scheduler.check();
  scheduler.stop();
  assert.equal(runs, 1);
});

test('sunset is close to published times', () => {
  // Reference: equinox and solstice day lengths at 35.3 N, 25.7 E.
  const at = (y, m, d) => localParts(sunTimes(y, m, d, { lat: 35.3, lon: 25.7 }).sunset, 'Europe/Athens').time;
  assert.match(at(2026, 6, 21), /^20:(3[5-9]|4[0-5])$/);
  assert.match(at(2026, 12, 21), /^17:(0[5-9]|1[0-5])$/);
});

test('a password protects everything but the sign-in page', async (t) => {
  const { call } = await boot(t, { password: 'olive tree' });
  assert.equal((await call('GET', '/api/house')).status, 401);
  assert.equal((await call('GET', '/api/events')).status, 401);
  assert.equal((await call('POST', '/api/off', {})).status, 401);
  assert.equal((await call('GET', '/')).status, 303);
  assert.equal((await call('GET', '/login.js')).status, 200);
  assert.equal((await call('POST', '/api/login', { password: 'no' })).status, 401);
  const ok = await call('POST', '/api/login', { password: 'olive tree' });
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('GET', '/api/house', null, { cookie })).status, 200);
  assert.equal((await call('POST', '/api/off', {}, { cookie, origin: 'http://evil.example' })).status, 403);
  await call('POST', '/api/logout', {}, { cookie });
  assert.equal((await call('GET', '/api/house', null, { cookie })).status, 401);
  for (let i = 0; i < 9; i++) await call('POST', '/api/login', { password: 'no' });
  assert.equal((await call('POST', '/api/login', { password: 'olive tree' })).status, 429);
});

test('files outside the public folder are not served and device addresses are checked', async (t) => {
  const { call } = await boot(t);
  assert.equal((await call('GET', '/..%2fpackage.json')).status, 404);
  assert.equal((await call('GET', '/%2e%2e/package.json')).status, 404);
  assert.equal((await call('PUT', '/api/devices/CU551', { address: '8.8.8.8' })).status, 400);
  assert.equal((await call('PUT', '/api/devices/CU551', { address: '192.168.1.40' })).status, 200);
  assert.equal((await call('PUT', '/api/devices/CU561', { address: '192.168.1.40' })).status, 409);
});

test('the solar extension is hidden until it is switched on', async (t) => {
  const { call } = await boot(t);
  const { data } = await call('GET', '/api/house');
  assert.deepEqual(data.energyDevices, []);
  assert.equal(data.state.energy, undefined);
  assert.equal((await call('PUT', '/api/devices/SM1', { address: '192.168.1.90' })).status, 404);
  assert.equal(solar.enabled, false);
});

const readings = (hub) => { const { loads, ...rest } = hub.snapshot().energy; return rest; };

/** A Deye inverter behind its network gateway: answers Modbus TCP requests from a list of registers, in small pieces like a slow line. */
async function deye(t, registers) {
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.on('data', (ask) => {
      const [first, count] = [ask.readUInt16BE(8), ask.readUInt16BE(10)];
      assert.deepEqual([ask.length, ask[6], ask[7]], [12, 1, 3], 'only reads, from inverter number 1');
      const known = Array.from({ length: count }, (_, i) => registers[first + i]);
      const reply = known.includes(undefined) ? Buffer.from([0, 0, 0, 0, 0, 3, 1, 0x83, 2]) : Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 3 + count * 2, 1, 3, count * 2]), ...known.map((v) => Buffer.from([(v >> 8) & 255, v & 255]))]);
      ask.copy(reply, 0, 0, 2);
      socket.write(reply.subarray(0, 5));
      setTimeout(() => socket.write(reply.subarray(5)), 5);
    });
  });
  t.after(() => server.close());
  return `127.0.0.1:${await listen(server)}`;
}

test('energy figures come from the meter and the inverter, and gaps are not guessed', async (t) => {
  const rpc = async (address) => {
    if (address !== '192.168.1.90') throw new Error('Device cannot be reached');
    return { 'em:0': { total_act_power: -1500.4 }, 'emdata:0': { total_act: 5000, total_act_ret: 7000 } };
  };
  const { hub, call } = await boot(t, { demo: false, solar, rpc });
  const registers = { 588: 55, 589: 0, 590: -1000, 672: 2500, 673: 1500 };
  assert.equal((await call('PUT', '/api/devices/SM1', { address: '192.168.1.90' })).data.online, true);
  assert.equal(hub.snapshot().energy.home, null);
  assert.match(hub.snapshot().devices.INV1.error, /No address/);
  hub.addresses()['INV1'] = await deye(t, registers);
  await hub.refresh();
  assert.deepEqual(readings(hub), { grid: -1500, solar: 4000, battery: -1000, level: 55, home: 1500, car: null, bought: 5000, sold: 7000 });
  Object.assign(registers, { 590: 1800, 672: 0, 673: 0 });
  await hub.refreshDevice('INV1');
  assert.deepEqual(readings(hub), { grid: -1500, solar: 0, battery: 1800, level: 55, home: 300, car: null, bought: 5000, sold: 7000 });
  delete registers[672];
  await hub.refreshDevice('INV1');
  assert.match(hub.snapshot().devices.INV1.error, /refused the reading/);
  assert.equal(hub.snapshot().energy.solar, null);
});

test('the car charger hears how much sun is spare, and nothing when the meter is silent', async (t) => {
  let grid = -2000;
  let battery = { solar: 6000, battery: -1000, level: 80 };
  const rpc = async (address) => {
    if (address === '192.168.1.92') return { 'em:0': { total_act_power: 1400 } };
    if (grid === null) throw new Error('Device did not answer');
    return { 'em:0': { total_act_power: grid } };
  };
  const heard = [];
  let accepts = true;
  const charger = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://charger');
    assert.equal(url.pathname, '/api/set');
    heard.push(JSON.parse(url.searchParams.get('ids')).pGrid);
    res.end(JSON.stringify(accepts ? { ids: true } : { ids: 'off' }));
  });
  t.after(() => charger.close());
  const energy = new Energy(solar, { rpc, inverter: async () => battery, addresses: () => ({ SM1: '192.168.1.90', SM2: '192.168.1.92', INV1: '192.168.1.91', CAR1: `127.0.0.1:${charger.address().port}` }) });
  await listen(charger);
  const told = async () => { heard.length = 0; await energy.refresh(); await energy.tell(); return [heard[0], energy.devices.get('CAR1').error]; };
  assert.deepEqual(await told(), [-3000, null], 'above its reserve the battery gives way to the car');
  battery = { ...battery, level: 20 };
  assert.deepEqual(await told(), [-2000, null], 'below its reserve the battery keeps what it takes');
  battery = { solar: 0, battery: 900, level: 80 };
  grid = 0;
  assert.deepEqual(await told(), [900, null], 'the car slows down when the battery feeds it');
  accepts = false;
  assert.match((await told())[1], /HTTP API v2/);
  grid = null;
  assert.deepEqual(await told(), [undefined, 'Waiting for a reading from the grid meter']);
});

test('the solar calculation is close to published yields and its energy adds up', () => {
  const south = monthlyYield(solar.climate, { tilt: 26, azimuth: 0, losses: 0.14 }).reduce((a, b) => a + b);
  assert.ok(Math.abs(south / 1615 - 1) < 0.06, `${south} kWh/kWp, Global Solar Atlas gives 1615`);
  const none = simulateYear(solar, { batterySize: 0 });
  const { year, covered, months } = simulateYear(solar);
  assert.equal(months.length, DAYS.length);
  assert.ok(Math.abs(year.use - year.house - year.aircon - year.pool - year.car) < 1);
  assert.ok(Math.abs(year.pool / poolHeat(solar.use.poolHeat, solar.climate).reduce((a, x) => a + x.electricity, 0) - 1) < 0.01, 'the pool gets the heat it needs');
  assert.ok(Math.abs(year.car / (solar.use.car.km * solar.use.car.kwhPerKm) - 1) < 0.02 && year.carSun < year.car, 'the car gets what it needs');
  assert.equal(simulateYear(solar, { car: false }).year.car, 0);
  const cooling = airconUse(solar.use.aircon).reduce((a, x) => a + x.heating + x.cooling, 0);
  assert.ok(Math.abs(year.aircon - cooling) < 1);
  assert.ok(Math.abs(none.year.solar + none.year.bought - none.year.use - none.year.sold) < 1);
  const lost = year.solar + year.bought - year.use - year.sold;
  assert.ok(lost > 0 && lost < year.solar * 0.05, `${lost} kWh lost in the battery`);
  assert.ok(covered > none.covered && covered < 1);
  const { system } = solar;
  assert.ok(system.panels * system.panelWatts <= 10_800);
});

/** Two rooms and the pool on a simulated roof. Power used by the heat pumps comes off the spare power. */
const roomWatts = { AC1: 900, AC3: 600 };
const rooms = solar.loads.filter((l) => l.id in roomWatts).map((l) => ({ ...l, levels: l.levels.map((x) => (x.watts ? { ...x, watts: roomWatts[l.id] } : x)) }));
function plant(modes) {
  const relays = {};
  const calls = [];
  let now = 0;
  const loads = new Loads({ control: solar.control, loads: [...rooms, solar.loads.find((l) => l.id === 'POOL')] }, {
    modes: () => modes, clock: () => now,
    call: async (id, _, params) => { calls.push({ ...params, id }); relays[id] = params.on; },
  });
  for (const l of loads.loads) l.relays.forEach((id, i) => { relays[id] = l.levels[0].set[i]; });
  const used = () => loads.loads.reduce((sum, l) => sum + l.levels.find((x) => x.set.every((on, i) => on === relays[l.relays[i]])).watts, 0);
  const levels = () => Object.fromEntries(Object.entries(loads.snapshot()).map(([id, s]) => [id, s.level]));
  const run = async (minutes, spare, reading = (w) => ({ grid: -w, battery: 0, level: 100 })) => {
    for (const end = now + minutes * 60_000; now < end; now += 10_000) {
      loads.seen(Object.fromEntries(Object.entries(relays).map(([id, output]) => [id, { output }])));
      await loads.step(spare === null ? { grid: null, battery: null, level: null } : reading(spare - used()));
    }
    return levels();
  };
  return { run, calls, modes };
}

test('heat pumps follow the sun: rooms first, then the pool, and off again when it fades', async () => {
  const { run } = plant({ AC1: 'solar', AC3: 'solar', POOL: 'solar' });
  assert.deepEqual(await run(20, 300), { AC1: 'Off', AC3: 'Off', POOL: 'Off' });
  assert.deepEqual(await run(90, 6000), { AC1: 'On', AC3: 'On', POOL: 'Full' });
  assert.deepEqual(await run(120, 3200), { AC1: 'On', AC3: 'On', POOL: 'Low' });
  assert.deepEqual(await run(120, 0), { AC1: 'Off', AC3: 'Off', POOL: 'Off' });
});

test('a room can take power back from the pool', async () => {
  const { run, modes } = plant({ POOL: 'solar' });
  assert.equal((await run(60, 2600)).POOL, 'Medium');
  modes.AC1 = 'solar';
  assert.deepEqual(await run(90, 2600), { AC1: 'On', AC3: 'Off', POOL: 'Low' });
});

test('the battery fills to its reserve before the heat pumps use solar power', async () => {
  const { run } = plant({ POOL: 'solar' });
  assert.equal((await run(60, 3000, (w) => ({ grid: 0, battery: -w, level: 20 }))).POOL, 'Off');
  assert.equal((await run(60, 3000, (w) => ({ grid: 0, battery: -w, level: 60 }))).POOL, 'Medium');
});

test('the car gives way to the heat pumps', async () => {
  // The charger takes everything the roof has to spare, so nothing reaches the grid.
  const { run } = plant({ POOL: 'solar' });
  assert.equal((await run(60, 3000, (w) => ({ grid: 0, battery: 0, level: 100, car: w }))).POOL, 'Medium');
  // A car on grid power leaves no spare sun.
  const night = plant({ POOL: 'solar' });
  assert.equal((await night.run(60, 0, () => ({ grid: 7000, battery: 0, level: 100, car: 7000 }))).POOL, 'Off');
});

test('the energy page shows the car, and the house total includes it', async (t) => {
  const { hub } = await boot(t, { solar, clock: () => new Date('2026-06-15T10:00:00Z') });
  const { car, home, grid, solar: sun, battery } = readings(hub);
  assert.ok(car >= 1400 && home > car);
  assert.ok(Math.abs(home - grid - sun - battery) < 2);
});

test('fixed modes ignore the sun, and solar mode stops when the readings are lost', async () => {
  const { run, calls, modes } = plant({ AC1: 'on', AC3: 'solar', POOL: 'solar' });
  assert.equal((await run(5, 0)).AC1, 'On');
  assert.equal(calls.find((c) => c.id === 'AC1' && c.on).toggle_after, undefined);
  assert.equal((await run(60, 6000)).POOL, 'Full');
  assert.equal(calls.find((c) => c.id === 'AC3' && c.on).toggle_after, solar.control.holdSeconds);
  assert.deepEqual(await run(20, null), { AC1: 'On', AC3: 'Off', POOL: 'Off' });
  modes.AC1 = 'off';
  assert.equal((await run(1, 0)).AC1, 'Off');
});

test('heat pump modes are saved and checked', async (t) => {
  const { call, store } = await boot(t, { solar });
  assert.equal((await call('GET', '/api/house')).data.heatPumps.length, solar.loads.length);
  const { data } = await call('POST', '/api/heat-pumps/POOL', { mode: 'on' });
  assert.deepEqual(data.loads.POOL, { mode: 'on', level: 'Full', running: true, error: null });
  assert.equal(store.data.heatPumps.POOL, 'on');
  assert.equal((await call('POST', '/api/heat-pumps/POOL', { mode: 'max' })).status, 400);
  assert.equal((await call('POST', '/api/heat-pumps/X', { mode: 'on' })).status, 404);
});

/** A plant room whose contacts the test can change. Records every command in order. */
function plantRoom(settings, options = {}) {
  const outputs = { PP1: [false, false], PP2: [false, false] };
  const contacts = { flow: null, tankFilled: true, tankBelowTop: true, floorDry: true };
  const log = [];
  const dead = new Set();
  let now = Date.UTC(2026, 5, 15, 0, 15); // 03:15 in Athens
  const rpc = async (id, method, params) => {
    if (dead.has(id)) throw new Error('Device cannot be reached');
    if (method === 'Switch.Set') { outputs[id][params.id] = params.on; log.push(`${id}.${params.id} ${params.on ? 'on' : 'off'}`); return null; }
    if (id !== 'PP3') return Object.fromEntries(outputs[id].map((output, i) => [`switch:${i}`, { output, apower: 0 }]));
    const flow = contacts.flow ?? outputs.PP1.some(Boolean);
    return { 'input:0': { state: flow }, 'input:1': { state: contacts.tankFilled }, 'input:2': { state: contacts.tankBelowTop }, 'input:3': { state: contacts.floorDry }, 'temperature:100': { tC: 26 }, 'temperature:101': { tC: null } };
  };
  const pool = new Pool(poolConfig, { addresses: () => ({ PP1: 'PP1', PP2: 'PP2', PP3: 'PP3' }), rpc, timeZone: 'Europe/Athens', settings: () => settings, clock: () => new Date(now), ...options });
  const run = async (minutes) => {
    for (const end = now + minutes * 60_000; now < end; now += 10_000) await pool.refresh();
    return pool.snapshot();
  };
  return { pool, run, contacts, outputs, log, dead, settings };
}

test('the pool pump follows its hours, with the salt unit after it and before it', async () => {
  const { run, log } = plantRoom({ pump: 'auto' });
  assert.equal((await run(60)).speed, 'off');
  assert.ok(!log.some((x) => x.startsWith('PP1') || x.startsWith('PP2.0')));
  const day = await run(5 * 60);
  assert.deepEqual([day.speed, day.salt.on, day.fan.on, day.alerts], ['filter', true, true, []]);
  assert.equal((await run(8.75 * 60)).speed, 'off');
  assert.equal((await run(2 * 60)).speed, 'overflow');
  assert.equal((await run(4 * 60)).speed, 'off');
  const order = log.filter((x) => !x.startsWith('PP2.1'));
  assert.deepEqual(order, ['PP1.0 on', 'PP2.0 on', 'PP2.0 off', 'PP1.0 off', 'PP1.1 on', 'PP2.0 on', 'PP2.0 off', 'PP1.1 off']);
});

test('the pump never has two speeds at once', async () => {
  const { run, outputs, log, settings } = plantRoom({ pump: 'filter' });
  await run(5);
  settings.pump = 'overflow';
  log.length = 0;
  await run(1);
  assert.deepEqual(log.filter((x) => x.startsWith('PP1')), ['PP1.0 off', 'PP1.1 on']);
  outputs.PP1 = [true, true];
  assert.equal((await run(1)).speed, 'overflow');
  assert.deepEqual(outputs.PP1, [false, true]);
});

test('no flow or water on the floor stops the pool until someone restarts it', async () => {
  const { pool, run, contacts, outputs } = plantRoom({ pump: 'filter' });
  await run(5);
  contacts.flow = false;
  const waiting = await run(1);
  assert.deepEqual([waiting.speed, waiting.salt.on, waiting.fault], ['filter', false, null]);
  assert.equal((await run(4)).fault, 'flow');
  assert.deepEqual(outputs.PP1, [false, false]);
  contacts.flow = null;
  assert.equal((await run(10)).speed, 'off');
  pool.change({ reset: true });
  assert.equal((await run(1)).speed, 'filter');
  contacts.floorDry = false;
  assert.equal((await run(1)).fault, 'leak');
  pool.change({ reset: true });
  assert.equal((await run(1)).fault, 'leak', 'it cannot be restarted while the floor is wet');
  assert.deepEqual(outputs.PP1, [false, false]);
});

test('a low balance tank pauses the pump, and lost sensors stop the chlorine', async () => {
  const { run, contacts, dead, outputs } = plantRoom({ pump: 'filter' });
  assert.equal((await run(5)).salt.on, true);
  contacts.tankFilled = false;
  const low = await run(1);
  assert.deepEqual([low.speed, low.salt.on, low.fault], ['off', false, null]);
  assert.match(low.alerts[0], /tank is low/);
  contacts.tankFilled = true;
  assert.equal((await run(5)).salt.on, true);
  dead.add('PP3');
  const blind = await run(1);
  assert.deepEqual([blind.speed, blind.salt.on, blind.flow], ['filter', false, null]);
  assert.match(blind.alerts[0], /PP3: Device cannot be reached/);
  assert.deepEqual(outputs.PP1, [true, false]);
});

test('the heat pump stops before the circulation pump and waits for its water', async () => {
  let heating = true;
  const stops = [];
  const { run, settings } = plantRoom({ pump: 'filter' }, { heating: () => heating, stopHeating: async () => { stops.push('heat'); heating = false; } });
  await run(5);
  settings.pump = 'off';
  const stopping = await run(1);
  assert.deepEqual([stopping.speed, stopping.stopping, stopping.salt.on, stops], ['filter', true, false, ['heat']]);
  assert.equal((await run(2)).speed, 'off');
  assert.deepEqual(stops, ['heat']);
});

test('pool settings are saved and checked, and the pool heat pump needs the pump', async (t) => {
  const data = { pool: {} };
  const { call, store, hub } = await boot(t, { solar, pool: poolConfig, poolSettings: () => (data.store ?? { data }).data.pool });
  data.store = store;
  const house = (await call('GET', '/api/house')).data;
  assert.deepEqual(house.poolDevices.map((d) => d.id), ['PP1', 'PP2', 'PP3']);
  assert.equal(house.state.pool.speed, 'off');
  await call('POST', '/api/heat-pumps/POOL', { mode: 'on' });
  const waiting = hub.snapshot().energy.loads.POOL;
  assert.deepEqual([waiting.running, waiting.waiting], [false, 'Waiting for the circulation pump']);
  assert.equal((await call('POST', '/api/pool', { pump: 'filter' })).data.pool.speed, 'filter');
  await hub.refresh();
  await hub.refresh();
  assert.equal(hub.snapshot().energy.loads.POOL.level, 'Full');
  assert.equal(store.data.pool.pump, 'filter');
  await call('POST', '/api/off');
  assert.equal(hub.snapshot().pool.speed, 'filter', 'turning the lights off leaves the pool alone');
  for (const body of [{}, { pump: 'max' }, { chlorine: 'yes' }, { fan: 'off' }, { hours: { filter: ['9', '17:00'], overflow: ['19:00', '22:00'] } }, { hours: { filter: ['09:00', '09:00'], overflow: ['19:00', '22:00'] } }, { hours: null }, { reset: false }]) {
    assert.equal((await call('POST', '/api/pool', body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual((await call('POST', '/api/pool', { hours: { filter: ['08:00', '16:00'], overflow: ['20:00', '00:30'] } })).data.pool.hours.overflow, ['20:00', '00:30']);
});

test('the pool is left out when it is not set up', async (t) => {
  const { call } = await boot(t);
  const house = (await call('GET', '/api/house')).data;
  assert.deepEqual([house.poolDevices, house.state.pool], [[], undefined]);
  assert.equal((await call('POST', '/api/pool', { pump: 'auto' })).status, 404);
});

test('the budget document shows every part once, and the parts add up', async () => {
  const { wholeBudget } = await import('../tools/budget.js');
  const parts = wholeBudget();
  assert.equal(new Set(parts.map(([name]) => name)).size, parts.length);
  const html = fs.readFileSync(new URL('../docs/building-work.html', import.meta.url), 'utf8');
  const shown = html.slice(0, html.indexOf('Electrical work: who does what'));
  const euro = (v) => `€${Math.round(v).toLocaleString('en-GB')}`;
  for (const [name, cost] of parts) assert.ok(shown.includes(`<td>${name}</td>`) && shown.includes(`<td>${euro(cost)}</td>`), `${name}: run "npm run spec"`);
  assert.ok(shown.includes(`<td>${euro(parts.reduce((sum, [, cost]) => sum + cost, 0))}</td>`));
});

test('the end of the west terrace is the same in the plan, the tiles, the rain channel and the light line', () => {
  const load = (name) => JSON.parse(fs.readFileSync(new URL(`../config/${name}.json`, import.meta.url)));
  const end = Math.min(...house.rooms.find((r) => r.id === 'westterrace').outline.map(([x]) => x));
  const near = (x, what, gap = 2.5) => assert.ok(Math.abs(x - end) < gap, `${what}: ${x} instead of ${end}`);
  const { channel } = load('tiling');
  near(channel.lines[2].from, 'rain channel');
  near(Math.min(...load('tiles').tiles.filter(([, axis]) => axis === 2).flatMap(([, , , , points]) => points.map(([x]) => x))), 'floor tiles');
  near(Math.min(...house.circuits.find((c) => c.id === 'E10').fixtures.flat().map(([x]) => x)), 'light line');
  channel.lines.forEach(({ from, to }, i) => i !== 1 && assert.ok(Math.abs((to - from) * house.plan.metresPerUnit - channel.metres[i]) < 0.1, `channel ${i}`));
  assert.ok(channel.lines.every(({ from, joint, step }) => Math.abs(joint - from) <= Math.abs(step) + 0.1), 'no cover is longer than a tile');
});
