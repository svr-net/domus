import { EventEmitter } from 'node:events';
import { Energy } from './energy.js';
import { HttpError } from './error.js';
import { Pool } from './pool.js';
import { rpc as realRpc } from './shelly.js';

/** Stands in for real devices in demo mode, answering the same RPC calls. */
export function createSimulator(house) {
  const devices = new Map();
  for (const d of house.devices) devices.set(d.id, {});
  for (const c of house.circuits) {
    const { component } = house.devices.find((d) => d.id === c.device);
    for (const channel of c.channels) {
      devices.get(c.device)[`${component}:${channel}`] = {
        output: false,
        ...(component === 'light' && { brightness: 70 }),
        full: c.kind === 'linear' ? (c.wattsPerMetre * c.length) / c.channels.length : (c.wattsEach ?? 30) * c.fixtures.length, // a fan has no figure of its own
      };
    }
  }
  return async (deviceId, method, params) => {
    const parts = devices.get(deviceId);
    if (method === 'Shelly.GetStatus') {
      return Object.fromEntries(
        Object.entries(parts).map(([key, { full, ...s }]) => [
          key,
          { ...s, apower: s.output ? (full * (s.brightness ?? 100)) / 100 : 0 },
        ]),
      );
    }
    const part = parts[`${method.split('.')[0].toLowerCase()}:${params.id}`];
    if (params.on !== undefined) part.output = params.on;
    if (params.brightness !== undefined) part.brightness = params.brightness;
    return null;
  };
}

/** Keeps the last known state of every circuit and sends commands to the devices. */
export class Hub extends EventEmitter {
  constructor(house, { addresses = () => ({}), password, demo = false, rpc = realRpc, pollMs = 3000, solar = null, modes, pool = null, poolSettings, clock } = {}) {
    super();
    this.setMaxListeners(0);
    this.house = house;
    this.addresses = addresses;
    this.demo = demo;
    this.pollMs = pollMs;
    this.timers = {};
    this.devices = new Map(house.devices.map((d) => [d.id, { ...d, online: false, error: null, revision: 0, queue: Promise.resolve() }]));
    this.circuits = new Map(house.circuits.map((c) => [c.id, c]));
    this.state = Object.fromEntries(house.circuits.map((c) => [c.id, { on: false, brightness: null, watts: null, online: false }]));
    const lightWatts = () => Object.values(this.state).reduce((sum, s) => sum + (s.on ? s.watts ?? 0 : 0), 0);
    const shared = { addresses, password, demo, rpc, timeZone: house.timeZone, clock };
    // The pool heat pump may only run while the circulation pump moves water.
    const blocked = () => (this.pool && !this.pool.ready ? { POOL: 'Waiting for the circulation pump' } : {});
    this.energy = solar && new Energy(solar, { ...shared, lightWatts, modes, blocked });
    this.pool = pool && new Pool(pool, {
      ...shared, settings: poolSettings,
      heating: () => Boolean(this.energy?.loads.snapshot().POOL?.running),
      stopHeating: async () => this.energy?.control(),
    });
    const simulate = demo && createSimulator(house);
    this.call = async (deviceId, method, params) => {
      if (simulate) return simulate(deviceId, method, params);
      const address = this.addresses()[deviceId];
      if (!address) throw new Error('No address set for this device');
      return rpc(address, method, params, { password });
    };
  }

  start() {
    const loop = async (name, work) => {
      await work();
      if (!this.stopped) this.timers[name] = setTimeout(loop, this.pollMs, name, work);
    };
    return loop('refresh', () => this.refresh()).then(() => this.energy && loop('tell', async () => {
      await this.energy.tell();
      this.changed();
    }));
  }

  stop() {
    this.stopped = true;
    Object.values(this.timers).forEach(clearTimeout);
  }

  snapshot() {
    return {
      demo: this.demo,
      circuits: this.state,
      devices: Object.fromEntries([...this.devices, ...(this.energy?.devices ?? []), ...(this.pool?.devices ?? [])].map(([id, d]) => [id, { online: d.online, error: d.error }])),
      ...(this.energy && { energy: this.energy.snapshot() }),
      ...(this.pool && { pool: this.pool.snapshot() }),
    };
  }

  changed() {
    const next = JSON.stringify(this.snapshot());
    if (next !== this.last) {
      this.last = next;
      this.emit('change', this.snapshot());
    }
  }

  async refresh() {
    await Promise.all([...this.devices.keys()].map((id) => this.refreshDevice(id)).concat(this.energy?.refresh() ?? [], this.pool?.refresh() ?? []));
    this.changed();
  }

  hasDevice(id) {
    return this.devices.has(id) || Boolean(this.energy?.devices.has(id) || this.pool?.devices.has(id));
  }

  async refreshDevice(id) {
    const part = [this.energy, this.pool].find((x) => x?.devices.has(id));
    if (part) {
      await part.refreshDevice(id);
      await part.control();
      return this.changed();
    }
    const device = this.devices.get(id);
    const { revision } = device;
    let status = null;
    let error = null;
    try {
      status = await this.call(id, 'Shelly.GetStatus');
    } catch (err) {
      error = err.message;
    }
    // A command was sent while this reading was in flight, so the reading is stale.
    if (revision !== device.revision) return;
    device.online = !error;
    device.error = error;
    for (const c of this.house.circuits.filter((x) => x.device === id)) {
      // A long strip is split over two outputs that always act together.
      const parts = c.channels.map((channel) => status?.[`${device.component}:${channel}`]);
      const state = this.state[c.id];
      const missing = parts.findIndex((p) => !p);
      if (missing >= 0) {
        state.online = false;
        state.watts = null;
        if (status) device.error = `Output ${c.channels[missing] + 1} is missing: check the model and its profile`;
        continue;
      }
      this.state[c.id] = {
        on: parts.some((p) => p.output),
        brightness: parts[0].brightness ?? null,
        watts: parts.some((p) => p.apower == null) ? null : Math.round(parts.reduce((a, p) => a + p.apower, 0) * 10) / 10,
        online: true,
      };
    }
    this.changed();
  }

  dimmable(circuitId) {
    return this.devices.get(this.circuits.get(circuitId).device).component === 'light';
  }

  /** Sets one circuit. Commands to the same device run one after another. */
  async set(circuitId, { on, brightness }) {
    const circuit = this.circuits.get(circuitId);
    if (!circuit) throw new HttpError(404, 'Unknown circuit');
    if (on !== undefined && typeof on !== 'boolean') throw new HttpError(400, '"on" must be true or false');
    if (brightness !== undefined && !(Number.isInteger(brightness) && brightness >= 1 && brightness <= 100)) {
      throw new HttpError(400, '"brightness" must be a whole number from 1 to 100');
    }
    if (on === undefined && brightness === undefined) throw new HttpError(400, 'Nothing to change');
    const dimmable = this.dimmable(circuitId);
    if (brightness !== undefined && !dimmable) throw new HttpError(400, 'This circuit cannot be dimmed');

    const device = this.devices.get(circuit.device);
    const run = device.queue.then(async () => {
      device.revision++;
      try {
        await Promise.all(circuit.channels.map((id) => this.call(circuit.device, dimmable ? 'Light.Set' : 'Switch.Set', {
          id,
          ...(on !== undefined && { on }),
          ...(brightness !== undefined && { brightness }),
        })));
      } catch (err) {
        throw new HttpError(502, `${circuit.name}: ${err.message}`);
      } finally {
        device.revision++;
      }
      await this.refreshDevice(circuit.device);
    });
    device.queue = run.catch(() => {});
    return run;
  }

  /** Applies many settings and reports the circuits that failed instead of stopping at the first. */
  async apply(settings) {
    const entries = Object.entries(settings);
    const results = await Promise.allSettled(
      entries.map(([id, s]) => this.set(id, s.on ? { on: true, ...(s.brightness && this.dimmable(id) && { brightness: s.brightness }) } : { on: false })),
    );
    const failed = entries.flatMap(([id], i) => (results[i].status === 'rejected' ? [{ id, error: results[i].reason.message }] : []));
    return { ok: failed.length === 0, failed };
  }
}
