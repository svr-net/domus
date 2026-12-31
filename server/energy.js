import { readInverter } from './deye.js';
import { Loads } from './loads.js';
import { localParts } from './schedule.js';
import { rpc as realRpc } from './shelly.js';

/**
 * Tells the go-e car charger how much power is spare: negative watts when there is some. It forgets the figure within seconds,
 * so it has to hear it after every reading, and a car on spare sun stops when the app stops.
 */
async function tellCharger(address, watts) {
  let res;
  try {
    res = await fetch(`http://${address}/api/set?ids=${encodeURIComponent(JSON.stringify({ pGrid: watts }))}`, { redirect: 'error', signal: AbortSignal.timeout(4000) });
  } catch (err) {
    throw new Error(err.name === 'TimeoutError' ? 'Device did not answer' : 'Device cannot be reached');
  }
  if (!res.ok || (await res.json().catch(() => null))?.ids !== true) throw new Error('The charger refused. Switch on its local HTTP API v2 in the go-e app');
}

/** Stands in for the meters and inverter in demo mode, following the time of day. */
function createSimulator(config, timeZone, lightWatts, clock) {
  const relays = new Map(config.devices.filter((d) => d.role === 'relay').map((d) => [d.id, false]));
  const heatPumps = () => config.loads.reduce((sum, l) => sum + (l.levels.find((x) => x.set.every((on, i) => on === relays.get(l.relays[i])))?.watts ?? 0), 0);
  const hasCar = config.devices.some((d) => d.role === 'car');
  const now = () => {
    const [h, m] = localParts(clock(), timeZone).time.split(':').map(Number);
    const hour = h + m / 60;
    const solar = Math.round(7800 * Math.max(0, Math.sin((Math.PI * (hour - 7)) / 10.5)) * (hour > 7 && hour < 17.5 ? 1 : 0));
    const house = 600 + lightWatts() + heatPumps();
    // The car is plugged in around midday and takes part of the spare sun, at 1.4 kW or more.
    const forCar = hour > 10.5 && hour < 15 ? Math.min(Math.round((solar - house) * 0.6), 11000) : 0;
    const car = hasCar && forCar >= 1400 ? forCar : 0;
    const home = house + car;
    // Charge is positive when the battery fills. It is full by early afternoon and nearly empty by morning.
    const level = hour < 8 ? 45 - hour * 4 : hour < 14 ? 13 + (hour - 8) * 14.5 : hour < 17.5 ? 100 : 100 - (hour - 17.5) * 8;
    const spare = solar - home;
    const battery = spare > 0 ? (level < 100 ? -Math.min(spare, 4000) : 0) : Math.min(-spare, 3000);
    return { solar, car, battery, level: Math.round(level), grid: home - solar - battery };
  };
  return {
    meter: () => ({ 'em:0': { total_act_power: now().grid }, 'emdata:0': { total_act: 1_284_000, total_act_ret: 962_000 } }),
    car: () => ({ 'em:0': { total_act_power: now().car } }),
    relay: (id) => ({ 'switch:0': { output: relays.get(id) } }),
    set: (id, on) => { relays.set(id, on); },
    inverter: () => { const { solar, battery, level } = now(); return { solar, battery, level }; },
    charger: () => {},
  };
}

/** The optional solar extension: a Shelly meter on the supply, the inverter, and relays for the heat pumps. A second Shelly meter can watch the car charger, which the app tells how much sun is spare. */
export class Energy {
  constructor(config, { addresses = () => ({}), password, demo = false, rpc = realRpc, inverter = readInverter, charger = tellCharger, timeZone = 'UTC', lightWatts = () => 0, modes, blocked, clock = () => new Date() } = {}) {
    this.devices = new Map(config.devices.map((d) => [d.id, { ...d, online: false, error: null, data: null }]));
    const simulate = demo && createSimulator(config, timeZone, lightWatts, clock);
    this.read = async (d) => {
      if (simulate) return simulate[d.role](d.id);
      const address = addresses()[d.id];
      if (!address) throw new Error('No address set for this device');
      if (d.role === 'inverter') return inverter(address);
      if (d.role !== 'charger') return rpc(address, 'Shelly.GetStatus', undefined, { password });
      const watts = this.forCar();
      if (watts === null) throw new Error('Waiting for a reading from the grid meter');
      return charger(address, watts);
    };
    const command = async (id, method, params) => {
      const address = addresses()[id];
      if (simulate) simulate.set(id, params.on);
      else if (!address) throw new Error('No address set for this device');
      else await rpc(address, method, params, { password });
      const device = this.devices.get(id);
      device.turn = (device.turn ?? 0) + 1; // drop any reading still in flight from before the command
      device.data = { output: params.on };
    };
    this.loads = new Loads(config, { call: command, modes, blocked, clock: () => clock().getTime() });
  }

  async refresh() {
    await Promise.all([...this.devices.values()].filter((d) => d.role !== 'charger').map((d) => this.refreshDevice(d.id)));
    await this.control();
  }

  /** Lets the heat pumps follow the latest readings. Runs one at a time. */
  control() {
    this.controlling = (this.controlling ?? Promise.resolve()).then(async () => {
      const relays = [...this.devices.values()].filter((d) => d.role === 'relay');
      this.loads.seen(Object.fromEntries(relays.map((d) => [d.id, { ...d.data, error: d.error }])));
      await this.loads.step(this.snapshot());
    }).catch((err) => console.error(err));
    return this.controlling;
  }

  /** Passes the latest readings to the car charger. The hub repeats this on its own clock, so a lamp that does not answer cannot delay it. */
  async tell() {
    await Promise.all([...this.devices.values()].filter((d) => d.role === 'charger').map((d) => this.refreshDevice(d.id)));
  }

  /** What the car charger should see at the meter: the battery gives way to the car only above its reserve. */
  forCar() {
    const now = this.snapshot();
    const spare = this.loads.spare(now);
    return spare === null ? null : (now.car ?? 0) - spare;
  }

  async refreshDevice(id) {
    const device = this.devices.get(id);
    const turn = (device.turn = (device.turn ?? 0) + 1);
    let data = null;
    let error = null;
    try {
      const raw = await this.read(device);
      data = { meter: fromMeter, car: fromCar, inverter: (x) => x, relay: fromRelay, charger: () => null }[device.role](raw);
    } catch (err) {
      error = err.message;
    }
    if (turn === device.turn) Object.assign(device, { data, error, online: !error });
  }

  /** Watts. grid: positive when buying. battery: positive when it feeds the house. Unknown values are null. */
  snapshot() {
    const data = (role) => [...this.devices.values()].find((d) => d.role === role)?.data;
    const { grid = null, bought = null, sold = null } = data('meter') ?? {};
    const { solar = null, battery = null, level = null } = data('inverter') ?? {};
    const { car = null } = data('car') ?? {};
    // The two devices are read a moment apart, so a small negative result means zero.
    const home = grid === null || solar === null ? null : Math.max(0, grid + solar + (battery ?? 0));
    return { grid, solar, battery, level, home, car, bought, sold, loads: this.loads.snapshot() };
  }
}

function threePhase(status) {
  const power = status?.['em:0']?.total_act_power;
  if (typeof power !== 'number') throw new Error('No three-phase reading: set the meter to the three-phase profile');
  return Math.round(power);
}

const fromCar = (status) => ({ car: Math.max(0, threePhase(status)) });

function fromMeter(status) {
  const grid = threePhase(status);
  const total = status['emdata:0'];
  return { grid, bought: total?.total_act ?? null, sold: total?.total_act_ret ?? null };
}

function fromRelay(status) {
  const output = status?.['switch:0']?.output;
  if (typeof output !== 'boolean') throw new Error('The relay sent no switch position');
  return { output };
}
