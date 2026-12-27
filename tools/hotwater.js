// Works out how much of the hot water the roof collectors can heat, month by month (f-chart method of Klein and Beckman).
import { DAYS, sunOn } from './solar.js';

const sum = (list) => list.reduce((a, b) => a + b, 0);
const WATER = 1.163 / 1000; // kWh to warm one litre by one degree

/** Cold water follows the air about a month late, and swings less. */
export function coldWater({ temperature }) {
  const mean = sum(temperature) / 12;
  return temperature.map((_, m) => mean + 0.6 * (temperature[(m + 11) % 12] - mean));
}

export function hotWater(climate, system, { people = system.people, tilt = system.tilt, area = system.collectors * system.collectorArea, tank = system.tank } = {}) {
  const sun = sunOn(climate, { tilt, azimuth: system.azimuth });
  const cold = coldWater(climate);
  const months = DAYS.map((days, m) => {
    const air = climate.temperature[m];
    const tap = people * system.litresPerPerson * WATER * (system.useTemperature - cold[m]) * days;
    const need = tap + system.lossesPerDay * days;
    const correction = (11.6 + 1.18 * system.useTemperature + 3.86 * cold[m] - 2.32 * air) / (100 - air);
    const x = (area * system.heatLoss * (100 - air) * 24 * days * correction * (tank / area / 75) ** -0.25) / 1000 / need;
    const y = (area * system.efficiency * sun[m] * days) / need;
    const f = 1.029 * y - 0.065 * x - 0.245 * y ** 2 + 0.0018 * x ** 2 + 0.0215 * y ** 3;
    const share = y >= 3 ? 1 : Math.max(0, Math.min(1, f));
    return { cold: cold[m], sun: sun[m], tap, need, solar: need * share, backup: need * (1 - share), share };
  });
  const total = (key) => sum(months.map((x) => x[key]));
  return { months, need: total('need'), solar: total('solar'), backup: total('backup'), covered: total('solar') / total('need') };
}
