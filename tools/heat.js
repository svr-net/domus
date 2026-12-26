// Works out what the air conditioning and the pool heat pump need, month by month.
import { DAYS } from './solar.js';

const total = (list) => list.reduce((a, b) => a + b, 0);

/** Electricity for heating and cooling the house, in kWh for each month. */
export function airconUse({ heating, cooling, kwhPerDegreeHour, sunHeat, heatingCop, coolingCop }) {
  const hot = total(cooling);
  return heating.map((_, m) => ({
    heating: (heating[m] * kwhPerDegreeHour) / heatingCop,
    cooling: (cooling[m] * kwhPerDegreeHour + (sunHeat * cooling[m]) / hot) / coolingCop,
  }));
}

/** Pressure of water vapour in saturated air, kPa (Tetens). */
const vapour = (t) => 0.6108 * Math.exp((17.27 * t) / (t + 237.3));

/**
 * Heat the pool loses each month, less what the sun gives it, and the electricity to replace it.
 * Evaporation follows the ASHRAE formula with the factor for a private pool. A cover stops most of it.
 */
export function poolHeat(pool, { global, temperature }, { covered = true } = {}) {
  return temperature.map((air, m) => {
    if (!pool.months.includes(m)) return { heat: 0, electricity: 0, daily: 0 };
    const water = pool.target;
    const dry = vapour(water) - vapour(pool.dewPoint[m]);
    const evaporation = 0.5 * (89 + 78.2 * pool.wind) * dry;
    const convection = (evaporation * 0.0665 * (water - air)) / dry;
    const radiation = 0.95 * 5.67e-8 * ((water + 273) ** 4 - (air - 10 + 273) ** 4);
    const open = covered ? pool.openHours / 24 : 1;
    const loss = open * (evaporation + convection + radiation) + (1 - open) * (0.05 * evaporation + 0.6 * (convection + radiation));
    const sun = (global[m] * 1000 * pool.sunKept * (covered ? 0.9 : 1)) / 24;
    const net = Math.max(0, loss * pool.overflow - sun) * pool.area * 0.024; // kWh of heat a day
    const warmUp = m === pool.months[0] ? pool.volume * 1.163 * (pool.target - pool.start) : 0;
    const heat = net * DAYS[m] + warmUp;
    const cop = Math.min(9, 6.3 + 0.2 * (pool.dayTemperature[m] - 15)) * 0.9; // 10% off the data sheet for real use
    return { heat, electricity: heat / cop, daily: net };
  });
}
