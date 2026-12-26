import { localParts } from './schedule.js';
import { rpc as realRpc } from './shelly.js';

/** Reads live power from a Fronius inverter over the home network. */
async function readInverter(address) {
  let res;
  try {
    res = await fetch(`http://${address}/solar_api/v1/GetPowerFlowRealtimeData.fcgi`, { redirect: 'error', signal: AbortSignal.timeout(4000) });
  } catch (err) {
    throw new Error(err.name === 'TimeoutError' ? 'Device did not answer' : 'Device cannot be reached');
  }
  if (!res.ok) throw new Error(`Device answered with HTTP ${res.status}. Check that the Solar API is switched on`);
  return res.json();
}

/** Stands in for the meter and inverter in demo mode, following the time of day. */
function createSimulator(timeZone, lightWatts, clock) {
  const now = () => {
    const [h, m] = localParts(clock(), timeZone).time.split(':').map(Number);
    const hour = h + m / 60;
    const solar = Math.round(4600 * Math.max(0, Math.sin((Math.PI * (hour - 7)) / 10.5)) * (hour > 7 && hour < 17.5 ? 1 : 0));
    const home = 600 + lightWatts();
    // Charge is positive when the battery fills. It is full by early afternoon and nearly empty by morning.
    const level = hour < 8 ? 45 - hour * 4 : hour < 14 ? 13 + (hour - 8) * 14.5 : hour < 17.5 ? 100 : 100 - (hour - 17.5) * 8;
    const spare = solar - home;
    const battery = spare > 0 ? (level < 100 ? -Math.min(spare, 2500) : 0) : Math.min(-spare, 3000);
    return { solar, battery, level: Math.round(level), grid: home - solar - battery };
  };
  return {
    meter: () => ({ 'em:0': { total_act_power: now().grid }, 'emdata:0': { total_act: 1_284_000, total_act_ret: 962_000 } }),
    inverter: () => { const x = now(); return { Body: { Data: { Site: { P_PV: x.solar || null, P_Akku: x.battery }, Inverters: { 1: { SOC: x.level } } } } }; },
  };
}

/** Live energy figures for the optional solar extension: one Shelly meter on the supply and one inverter. */
export class Energy {
  constructor(config, { addresses = () => ({}), password, demo = false, rpc = realRpc, inverter = readInverter, timeZone = 'UTC', lightWatts = () => 0, clock = () => new Date() } = {}) {
    this.devices = new Map(config.devices.map((d) => [d.id, { ...d, online: false, error: null, data: null }]));
    const simulate = demo && createSimulator(timeZone, lightWatts, clock);
    this.read = async (d) => {
      if (simulate) return simulate[d.role]();
      const address = addresses()[d.id];
      if (!address) throw new Error('No address set for this device');
      return d.role === 'meter' ? rpc(address, 'Shelly.GetStatus', undefined, { password }) : inverter(address);
    };
  }

  async refresh() {
    await Promise.all([...this.devices.keys()].map((id) => this.refreshDevice(id)));
  }

  async refreshDevice(id) {
    const device = this.devices.get(id);
    const turn = (device.turn = (device.turn ?? 0) + 1);
    let data = null;
    let error = null;
    try {
      const raw = await this.read(device);
      data = device.role === 'meter' ? fromMeter(raw) : fromInverter(raw);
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
    // The two devices are read a moment apart, so a small negative result means zero.
    const home = grid === null || solar === null ? null : Math.max(0, grid + solar + (battery ?? 0));
    return { grid, solar, battery, level, home, bought, sold };
  }
}

function fromMeter(status) {
  const power = status?.['em:0']?.total_act_power;
  if (typeof power !== 'number') throw new Error('No three-phase reading: set the meter to the three-phase profile');
  const total = status['emdata:0'];
  return { grid: Math.round(power), bought: total?.total_act ?? null, sold: total?.total_act_ret ?? null };
}

function fromInverter(reply) {
  const data = reply?.Body?.Data;
  if (!data?.Site) throw new Error('The inverter sent no power reading');
  const level = Object.values(data.Inverters ?? {}).map((x) => x.SOC).find((x) => typeof x === 'number');
  // At night the inverter reports no solar value, which means zero.
  return { solar: Math.round(data.Site.P_PV ?? 0), battery: typeof data.Site.P_Akku === 'number' ? Math.round(data.Site.P_Akku) : null, level: level === undefined ? null : Math.round(level) };
}
