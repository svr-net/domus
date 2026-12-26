import { HttpError } from './error.js';
import { localParts } from './schedule.js';
import { rpc as realRpc } from './shelly.js';

export const PUMP_MODES = ['off', 'auto', 'filter', 'overflow'];
const FAN_MODES = ['auto', 'on'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const bad = (message) => new HttpError(400, message);

export const FAULTS = {
  leak: 'Water on the plant room floor. The pump was stopped',
  flow: 'The pump was on but no water moved. The pump was stopped',
};

const within = ([from, to], time) => (from < to ? time >= from && time < to : time >= from || time < to);

/** Stands in for the plant room in demo mode. */
function createSimulator(config) {
  const outputs = { pump: [false, false], power: [false, false] };
  const moving = () => outputs.pump.some(Boolean);
  const { flow, tankFilled, tankBelowTop, floorDry } = config.inputs;
  const { water, room } = config.temperatures;
  return {
    set: (role, id, on) => { outputs[role][id] = on; },
    read: (role) => (role === 'sensors'
      ? {
          [`input:${flow}`]: { state: moving() }, [`input:${tankFilled}`]: { state: true }, [`input:${tankBelowTop}`]: { state: true }, [`input:${floorDry}`]: { state: true },
          [`temperature:${water}`]: { tC: 27.4 }, [`temperature:${room}`]: { tC: 24.8 },
        }
      : Object.fromEntries(outputs[role].map((output, id) => [`switch:${id}`, { output, ...(role === 'power' && { apower: output ? (id === config.outputs.salt ? 130 : 45) : 0 }) }]))),
  };
}

/**
 * Runs the pool plant room: circulation pump, salt unit and fan.
 * The app adds convenience. Dry running, flow for the salt unit and the drain pump are protected by the equipment itself.
 * Every safety contact is closed when all is well, so a broken wire counts as a problem.
 */
export class Pool {
  constructor(config, { addresses = () => ({}), password, demo = false, rpc = realRpc, timeZone = 'UTC', settings = () => ({}), clock = () => new Date(), heating = () => false, stopHeating = async () => {} } = {}) {
    this.config = config;
    this.timeZone = timeZone;
    this.clock = clock;
    this.saved = settings;
    this.heating = heating;
    this.stopHeating = stopHeating;
    this.fault = null;
    this.ready = false;
    this.devices = new Map(config.devices.map((d) => [d.id, { ...d, online: false, error: null, data: null }]));
    const simulate = demo && createSimulator(config);
    const address = (id) => {
      const found = addresses()[id];
      if (!found) throw new Error('No address set for this device');
      return found;
    };
    this.read = async (d) => (simulate ? simulate.read(d.role) : rpc(address(d.id), 'Shelly.GetStatus', undefined, { password }));
    this.command = async (role, id, on) => {
      const device = this.device(role);
      if (simulate) simulate.set(role, id, on);
      else await rpc(address(device.id), 'Switch.Set', { id, on }, { password });
      device.turn = (device.turn ?? 0) + 1; // drop any reading still in flight from before the command
      if (device.data) device.data[id] = { ...device.data[id], on };
    };
  }

  device(role) {
    return [...this.devices.values()].find((d) => d.role === role);
  }

  settings() {
    const { pump = 'off', chlorine = true, fan = 'auto', hours = {} } = this.saved();
    return { pump, chlorine, fan, hours: { ...this.config.hours, ...hours } };
  }

  /** Checks a change from the app and returns the complete settings to store. */
  change(body) {
    const next = this.settings();
    if (body.pump !== undefined && !PUMP_MODES.includes(body.pump)) throw bad('Choose off, auto, filter or overflow');
    if (body.chlorine !== undefined && typeof body.chlorine !== 'boolean') throw bad('"chlorine" must be true or false');
    if (body.fan !== undefined && !FAN_MODES.includes(body.fan)) throw bad('Choose auto or on');
    if (body.reset !== undefined && body.reset !== true) throw bad('"reset" must be true');
    if (body.hours !== undefined) {
      for (const speed of Object.keys(this.config.speeds)) {
        const range = body.hours?.[speed];
        if (!Array.isArray(range) || range.length !== 2 || !range.every((t) => TIME.test(t))) throw bad('Enter a start and an end time');
        if (range[0] === range[1]) throw bad('The start and end times must be different');
      }
      next.hours = Object.fromEntries(Object.keys(this.config.speeds).map((speed) => [speed, body.hours[speed]]));
    }
    for (const key of ['pump', 'chlorine', 'fan']) if (body[key] !== undefined) next[key] = body[key];
    if (!['pump', 'chlorine', 'fan', 'hours', 'reset'].some((key) => body[key] !== undefined)) throw bad('Nothing to change');
    if (body.reset) {
      this.fault = null;
      this.stillSince = null;
    }
    return next;
  }

  /** The speed the settings ask for now, before any protection. */
  wanted() {
    const { pump, hours } = this.settings();
    if (pump !== 'auto') return pump;
    const { time } = localParts(this.clock(), this.timeZone);
    return within(hours.overflow, time) ? 'overflow' : within(hours.filter, time) ? 'filter' : 'off';
  }

  /** What the devices report. Unknown values are null. */
  readings() {
    const pump = this.device('pump').data;
    const power = this.device('power').data;
    const sensors = this.device('sensors').data;
    const { speeds, outputs } = this.config;
    const active = pump && Object.keys(speeds).filter((s) => pump[speeds[s].output].on);
    return {
      speed: !pump ? null : active.length > 1 ? 'both' : active[0] ?? 'off',
      salt: power?.[outputs.salt] ?? null,
      fan: power?.[outputs.fan] ?? null,
      flow: null, tankFilled: null, tankBelowTop: null, floorDry: null, water: null, room: null,
      ...sensors,
    };
  }

  async refresh() {
    await Promise.all([...this.devices.keys()].map((id) => this.refreshDevice(id)));
    await this.control();
  }

  async refreshDevice(id) {
    const device = this.devices.get(id);
    const turn = (device.turn = (device.turn ?? 0) + 1);
    let data = null;
    let error = null;
    try {
      data = this.parse(device.role, await this.read(device));
    } catch (err) {
      error = err.message;
    }
    if (turn === device.turn) Object.assign(device, { data, error, online: !error });
  }

  parse(role, status) {
    if (role === 'sensors') {
      const { inputs, temperatures } = this.config;
      const contacts = Object.entries(inputs).map(([name, id]) => {
        const state = status?.[`input:${id}`]?.state;
        if (typeof state !== 'boolean') throw new Error(`Input ${id + 1} sent no position: set it to the switch type`);
        return [name, state];
      });
      return Object.fromEntries([...contacts, ...Object.entries(temperatures).map(([name, id]) => [name, status[`temperature:${id}`]?.tC ?? null])]);
    }
    return [0, 1].map((id) => {
      const part = status?.[`switch:${id}`];
      if (typeof part?.output !== 'boolean') throw new Error(`Output ${id + 1} is missing: check the model and its profile`);
      return { on: part.output, watts: part.apower ?? null };
    });
  }

  /** Moves the plant towards the settings. Runs one at a time. */
  control() {
    this.controlling = (this.controlling ?? Promise.resolve()).then(() => this.step()).catch((err) => console.error(err));
    return this.controlling;
  }

  /** Sends one command, and keeps the error on the device instead of stopping the others. */
  async send(role, id, on) {
    try {
      await this.command(role, id, on);
      return true;
    } catch (err) {
      Object.assign(this.device(role), { error: err.message, online: false, data: null });
      return false;
    }
  }

  async step() {
    const now = this.clock().getTime();
    const { control, speeds, outputs } = this.config;
    const before = this.readings();
    if (before.floorDry === false) this.fault = 'leak';
    const running = before.speed !== null && before.speed !== 'off';
    this.stillSince = running && before.flow === false ? this.stillSince ?? now : null;
    if (this.stillSince !== null && now - this.stillSince >= control.flowWaitSeconds * 1000) this.fault ??= 'flow';

    const mustStop = Boolean(this.fault) || before.tankFilled === false;
    const target = mustStop ? 'off' : this.wanted();
    this.flowSince = running && before.flow === true ? this.flowSince ?? now : null;
    this.ready = target !== 'off' && this.flowSince !== null;

    // Stop order: salt unit, heat pump, then the pump. Starting is the other way round.
    const saltWanted = this.settings().chlorine && this.ready && now - this.flowSince >= control.saltDelaySeconds * 1000;
    if (before.salt && before.salt.on !== saltWanted) await this.send('power', outputs.salt, saltWanted);

    if (target === 'off' && running) {
      if (this.stopping == null) {
        this.stopping = now + (this.heating() ? control.heatRunOnSeconds * 1000 : 0);
        await this.stopHeating();
      }
    } else this.stopping = null;
    const waiting = this.stopping != null && now < this.stopping && !mustStop;
    if (before.speed !== null && before.speed !== target && !waiting) {
      // Never two speeds at once: open the old contact first.
      let ok = true;
      for (const name of Object.keys(speeds)) if (name !== target && this.device('pump').data?.[speeds[name].output].on) ok = await this.send('pump', speeds[name].output, false) && ok;
      if (ok && target !== 'off') await this.send('pump', speeds[target].output, true);
    }

    const after = this.readings();
    const fresh = Math.floor(now / 60_000) % 60 < control.fanMinutesEachHour;
    const fanWanted = this.settings().fan === 'on' || fresh || (after.speed !== null && after.speed !== 'off');
    if (after.fan && after.fan.on !== fanWanted) await this.send('power', outputs.fan, fanWanted);
  }

  snapshot() {
    const r = this.readings();
    const alerts = [];
    if (this.fault) alerts.push(FAULTS[this.fault]);
    if (r.tankFilled === false) alerts.push('The balance tank is low. The pump waits until it has filled');
    if (r.tankBelowTop === false) alerts.push('The balance tank is too full. Check the filling valve and the drain');
    if (this.settings().pump !== 'off') for (const d of this.devices.values()) if (d.error) alerts.push(`${d.id}: ${d.error}`);
    const { fan: fanMode, ...settings } = this.settings();
    return { ...settings, fanMode, ...r, wanted: this.wanted(), stopping: this.stopping != null, fault: this.fault, alerts };
  }
}
