import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { HttpError } from './error.js';
import { MODES } from './loads.js';
import { isLocalAddress } from './shelly.js';
import { localParts, runTime } from './schedule.js';

const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const OPEN_PATHS = new Set(['/login', '/login.js', '/app.css', '/icon.svg', '/manifest.webmanifest']);
const SESSION_DAYS = 90;
const bad = (message) => new HttpError(400, message);

function cleanName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 40) throw bad('Give it a name of 1 to 40 characters');
  return name;
}

async function readJson(req) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Send JSON');
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 100_000) throw new HttpError(413, 'Too much data');
  }
  let body;
  try {
    body = JSON.parse(text || '{}');
  } catch {
    throw bad('That is not valid JSON');
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw bad('Send a JSON object');
  return body;
}

export function createApp({ house, hub, store, password }) {
  const sessions = new Map();
  let failures = [];
  const digest = (text) => crypto.createHash('sha256').update(String(text)).digest();
  const circuitIds = new Set(house.circuits.map((c) => c.id));

  const token = (req) => req.headers.cookie?.match(/(?:^|;\s*)domus=([\w-]+)/)?.[1];
  const signedIn = (req) => !password || (sessions.get(token(req)) ?? 0) > Date.now();

  function login(body, res) {
    failures = failures.filter((t) => t > Date.now() - 60_000);
    if (failures.length >= 10) throw new HttpError(429, 'Too many attempts. Wait a minute and try again');
    if (!crypto.timingSafeEqual(digest(body.password ?? ''), digest(password ?? ''))) {
      failures.push(Date.now());
      throw new HttpError(401, 'That password is not right');
    }
    const id = crypto.randomBytes(24).toString('base64url');
    sessions.set(id, Date.now() + SESSION_DAYS * 86400_000);
    res.setHeader('set-cookie', `domus=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS * 86400}`);
    return { ok: true };
  }

  // Lights only: a fan may need to run all night.
  const allOff = (room) => hub.apply(Object.fromEntries(house.circuits.filter((c) => c.kind !== 'fan' && (!room || c.room === room)).map((c) => [c.id, { on: false }])));

  function runScene(id) {
    const scene = store.data.scenes.find((s) => s.id === id);
    if (!scene) throw new HttpError(404, 'That scene no longer exists');
    return hub.apply(scene.settings);
  }

  const runAction = (action) => (action.scene ? runScene(action.scene) : allOff());

  function cleanSchedule(body) {
    const { at, time, offset = 0, days, action, enabled = true } = body;
    if (!['time', 'sunrise', 'sunset'].includes(at)) throw bad('Choose a time, sunrise or sunset');
    if (at === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? '')) throw bad('Enter a time');
    if (!Number.isInteger(offset) || Math.abs(offset) > 180) throw bad('The offset can be up to 180 minutes');
    if (!Array.isArray(days) || !days.length || !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) throw bad('Choose at least one day');
    if (typeof enabled !== 'boolean') throw bad('"enabled" must be true or false');
    const scene = action?.scene;
    if (scene ? !store.data.scenes.some((s) => s.id === scene) : action?.allOff !== true) throw bad('Choose what the schedule does');
    return {
      name: cleanName(body.name), enabled, at,
      time: at === 'time' ? time : null,
      offset: at === 'time' ? 0 : offset,
      days: [...new Set(days)].sort(),
      action: scene ? { scene } : { allOff: true },
    };
  }

  const schedules = () => {
    const today = localParts(new Date(), house.timeZone);
    return store.data.schedules.map((s) => ({ ...s, today: runTime(s, today, house) }));
  };
  const find = (list, id, what) => {
    const item = list.find((x) => x.id === id);
    if (!item) throw new HttpError(404, `That ${what} no longer exists`);
    return item;
  };

  const routes = [
    ['GET', /^\/api\/house$/, () => ({ ...house, energyDevices: [...(hub.energy?.devices.values() ?? [])].map(({ id, brand = 'Shelly', model, role, location }) => ({ id, brand, model, role, location })), heatPumps: (hub.energy?.loads.loads ?? []).map(({ id, name, kind }) => ({ id, name, kind })), poolDevices: [...(hub.pool?.devices.values() ?? [])].map(({ id, model, role, location, purpose }) => ({ id, model, role, location, purpose })), needsLogin: Boolean(password), state: hub.snapshot(), scenes: store.data.scenes, schedules: schedules(), addresses: store.data.addresses })],
    ['POST', /^\/api\/circuits\/([\w.]+)$/, async ([id], body) => {
      await hub.set(id, { on: body.on, brightness: body.brightness });
      return hub.state[id];
    }],
    ['POST', /^\/api\/heat-pumps\/(\w+)$/, async ([id], body) => {
      if (!hub.energy) throw new HttpError(404, 'Unknown heat pump');
      const load = hub.energy.loads.find(id);
      if (!MODES.includes(body.mode)) throw bad('Choose off, solar or on');
      store.data.heatPumps[id] = body.mode;
      store.save();
      await hub.energy.control();
      hub.changed();
      if (load.error) throw new HttpError(502, `${load.name}: ${load.error}`);
      return hub.snapshot().energy;
    }],
    ['POST', /^\/api\/pool$/, async (_, body) => {
      if (!hub.pool) throw new HttpError(404, 'The pool is not set up');
      store.data.pool = hub.pool.change(body);
      store.save();
      await hub.pool.control();
      await hub.energy?.control();
      hub.changed();
      return hub.snapshot();
    }],
    ['POST', /^\/api\/off$/, (_, body) => {
      if (body.room !== undefined && !house.rooms.some((r) => r.id === body.room)) throw new HttpError(404, 'Unknown room');
      return allOff(body.room);
    }],
    ['POST', /^\/api\/scenes$/, (_, body) => {
      const name = cleanName(body.name);
      const ids = body.circuits;
      if (!Array.isArray(ids) || !ids.length || !ids.every((id) => circuitIds.has(id))) throw bad('Choose at least one light');
      const unread = ids.find((id) => !hub.state[id].online);
      if (unread) throw new HttpError(409, `${hub.circuits.get(unread).name} is offline, so its setting cannot be saved`);
      const settings = Object.fromEntries(ids.map((id) => {
        const { on, brightness } = hub.state[id];
        return [id, { on, ...(on && brightness ? { brightness: Math.round(brightness) } : {}) }];
      }));
      store.data.scenes.push({ id: crypto.randomUUID(), name, settings });
      store.save();
      return store.data.scenes;
    }],
    ['POST', /^\/api\/scenes\/([\w-]+)\/run$/, ([id]) => runScene(id)],
    ['DELETE', /^\/api\/scenes\/([\w-]+)$/, ([id]) => {
      const scene = find(store.data.scenes, id, 'scene');
      const user = store.data.schedules.find((s) => s.action.scene === id);
      if (user) throw new HttpError(409, `The schedule "${user.name}" uses this scene. Change it first`);
      store.data.scenes = store.data.scenes.filter((s) => s !== scene);
      store.save();
      return store.data.scenes;
    }],
    ['POST', /^\/api\/schedules$/, (_, body) => {
      store.data.schedules.push({ id: crypto.randomUUID(), ...cleanSchedule(body) });
      store.save();
      return schedules();
    }],
    ['PUT', /^\/api\/schedules\/([\w-]+)$/, ([id], body) => {
      Object.assign(find(store.data.schedules, id, 'schedule'), cleanSchedule(body));
      store.save();
      return schedules();
    }],
    ['DELETE', /^\/api\/schedules\/([\w-]+)$/, ([id]) => {
      const schedule = find(store.data.schedules, id, 'schedule');
      store.data.schedules = store.data.schedules.filter((s) => s !== schedule);
      store.save();
      return schedules();
    }],
    ['PUT', /^\/api\/devices\/([\w-]+)$/, async ([id], body) => {
      if (!hub.hasDevice(id)) throw new HttpError(404, 'Unknown device');
      const address = typeof body.address === 'string' ? body.address.trim() : '';
      if (address && !isLocalAddress(address)) throw bad('Use a home network address, such as 192.168.1.40');
      const taken = Object.entries(store.data.addresses).find(([other, a]) => address && a === address && other !== id);
      if (taken) throw new HttpError(409, `${taken[0]} already uses that address`);
      if (address) store.data.addresses[id] = address;
      else delete store.data.addresses[id];
      store.save();
      if (hub.devices.has(id)) hub.devices.get(id).revision++; // drop any reading still in flight from the old address
      await hub.refreshDevice(id);
      return hub.snapshot().devices[id];
    }],
  ];

  function events(req, res) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    const send = (s) => res.write(`data: ${JSON.stringify(s)}\n\n`);
    send(hub.snapshot());
    hub.on('change', send);
    const beat = setInterval(() => res.write(': keep-alive\n\n'), 25_000);
    res.on('close', () => {
      clearInterval(beat);
      hub.off('change', send);
    });
  }

  function file(pathname, res) {
    const name = pathname === '/' ? '/index.html' : pathname === '/login' ? '/login.html' : pathname;
    const full = path.join(PUBLIC, path.normalize(name));
    if (!full.startsWith(PUBLIC + path.sep) || !TYPES[path.extname(full)] || !fs.existsSync(full)) throw new HttpError(404, 'Not found');
    res.writeHead(200, { 'content-type': `${TYPES[path.extname(full)]}; charset=utf-8`, 'cache-control': 'no-cache' });
    fs.createReadStream(full).pipe(res);
  }

  async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://domus');
    const send = (data) => {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    if (req.method !== 'GET' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new HttpError(403, 'Request came from another site');
    if (req.method === 'POST' && pathname === '/api/login') return send(login(await readJson(req), res));
    if (!signedIn(req) && !OPEN_PATHS.has(pathname)) {
      if (pathname.startsWith('/api/')) throw new HttpError(401, 'Sign in first');
      res.writeHead(303, { location: '/login' });
      return res.end();
    }
    if (req.method === 'POST' && pathname === '/api/logout') {
      sessions.delete(token(req));
      return send({ ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/events') return events(req, res);
    for (const [method, pattern, action] of routes) {
      const match = method === req.method && pathname.match(pattern);
      if (match) return send(await action(match.slice(1), method === 'GET' || method === 'DELETE' ? {} : await readJson(req)));
    }
    if (req.method !== 'GET' || pathname.startsWith('/api/')) throw new HttpError(404, 'Not found');
    return file(pathname, res);
  }

  const server = http.createServer((req, res) => {
    res.setHeader('content-security-policy', "default-src 'self'; frame-ancestors 'none'");
    res.setHeader('x-content-type-options', 'nosniff');
    handle(req, res).catch((err) => {
      if (!err.status) console.error(err);
      if (res.headersSent) return res.destroy();
      res.writeHead(err.status ?? 500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: err.status ? err.message : 'Something went wrong on the server' }));
    });
  });
  return { server, runAction };
}
