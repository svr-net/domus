// Works out how much electricity roof panels give, month by month, from long-term sunshine data.
//
// Each month's average day is split into hours (Collares-Pereira and Rabl), turned onto the tilted panel
// (Liu and Jordan, even sky, 20% ground reflection), then reduced for heat and system losses.
import { airconUse, poolHeat } from './heat.js';

const rad = Math.PI / 180;
const sum = (list) => list.reduce((a, b) => a + b, 0);
const MID = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344]; // a typical day of each month
export const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** kWh per kWp for each month. azimuth: degrees from south, east negative. */
export function monthlyYield(climate, { tilt, azimuth, losses }) {
  return halfHours(climate, { tilt, azimuth }).map((list, m) => sum(list.map((onPanel) => {
    const cell = climate.temperature[m] + 3 + onPanel * 30; // panels run hotter than the air
    return onPanel * 0.5 * (1 - 0.0035 * (cell - 25)) * (1 - losses);
  })) * DAYS[m]);
}

/** Sunshine on a tilted surface, kWh per m² on a typical day of each month. */
export const sunOn = (climate, position) => halfHours(climate, position).map((list) => sum(list) * 0.5);

/** kW per m² on a tilted surface for each half hour of a typical day of each month. */
function halfHours({ lat, global, diffuse }, { tilt, azimuth }) {
  const phi = lat * rad;
  const b = tilt * rad;
  const g = azimuth * rad;
  return MID.map((day, m) => {
    const d = 23.45 * rad * Math.sin((2 * Math.PI * (284 + day)) / 365);
    const ws = Math.acos(-Math.tan(phi) * Math.tan(d));
    const shape = Math.sin(ws) - ws * Math.cos(ws);
    const a1 = 0.409 + 0.5016 * Math.sin(ws - Math.PI / 3);
    const b1 = 0.6609 - 0.4767 * Math.sin(ws - Math.PI / 3);
    const list = [];
    for (let h = 0.25; h < 24; h += 0.5) {
      const w = (h - 12) * 15 * rad;
      if (Math.abs(w) >= ws) continue;
      const rd = ((Math.PI / 24) * (Math.cos(w) - Math.cos(ws))) / shape;
      const sky = diffuse[m] * rd;
      const all = Math.max(global[m] * rd * (a1 + b1 * Math.cos(w)), sky);
      const cosZenith = Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.cos(w);
      const cosPanel = Math.sin(d) * (Math.sin(phi) * Math.cos(b) - Math.cos(phi) * Math.sin(b) * Math.cos(g))
        + Math.cos(d) * Math.cos(w) * (Math.cos(phi) * Math.cos(b) + Math.sin(phi) * Math.sin(b) * Math.cos(g))
        + Math.cos(d) * Math.sin(b) * Math.sin(g) * Math.sin(w);
      const beam = (all - sky) * Math.min(Math.max(cosPanel, 0) / Math.max(cosZenith, 0.05), 5);
      const onPanel = beam + (sky * (1 + Math.cos(b))) / 2 + (all * 0.2 * (1 - Math.cos(b))) / 2;
      list.push(onPanel);
    }
    return list;
  });
}

/**
 * Runs a year hour by hour: panels first feed the house, then the heat pumps set to follow the sun, the car, the battery and the grid.
 * Each month repeats five kinds of day, from dull to sunny, so that dull spells show up.
 * The car charges on spare sun on the days it is at home. When it falls too far behind, it charges from the grid at night.
 * Pool heating waits for sun for up to three days. After that the grid helps.
 */
export function simulateYear({ climate, system, use, control }, { panels = system.panels, batterySize = system.batterySize, houseKwh = use.house, pumpKwh = use.pool, aircon = true, poolHeating = true, covered = true, followSun = true, car = true } = {}) {
  const kwp = (panels * system.panelWatts) / 1000;
  const batteryKwh = batterySize * system.batteryDepth; // what may be used of it
  const share = (weights) => { const total = sum(weights.map((w, m) => w * DAYS[m])); return weights.map((w) => w / total); };
  const spread = (weights) => weights.map((w) => w / sum(weights));
  const house = share(use.houseMonths);
  const pump = share(use.poolMonths);
  const hours = spread(use.houseHours);
  const [from, to] = use.poolHours;
  const air = airconUse(use.aircon);
  const heat = poolHeat(use.poolHeat, climate, { covered });
  const heatingHours = spread(use.aircon.heatingHours);
  const coolingHours = spread(use.aircon.coolingHours);
  const oneWay = Math.sqrt(system.batteryEfficiency);
  const perKwp = monthlyYield(climate, system);
  const months = perKwp.map(() => ({ solar: 0, use: 0, bought: 0, sold: 0, house: 0, aircon: 0, pool: 0, car: 0, carSun: 0 }));
  const profiles = perKwp.map((_, m) => hourShape(climate.lat, m));
  let stored = 0;
  let waiting = 0; // pool heating still to do, kWh of electricity
  let empty = 0; // what the car still needs, kWh
  const carDay = car ? (use.car.km * use.car.kwhPerKm) / 365 : 0;
  const run = (count) => months.forEach((month, m) => {
    const airDay = aircon ? (air[m].heating + air[m].cooling) / DAYS[m] : 0;
    const onSun = followSun ? use.aircon.onSun : 0;
    const poolDay = poolHeating ? heat[m].electricity / DAYS[m] : 0;
    for (let day = 0; day < DAYS[m]; day++) {
      const weather = climate.days[m][[2, 4, 0, 3, 1][day % 5]];
      let airLeft = airDay * onSun;
      waiting += poolDay;
      let forced = followSun ? Math.max(0, waiting - 3 * poolDay) : waiting;
      empty += carDay;
      const night = Math.max(0, empty - (followSun ? use.car.reserve : 0)) / 5; // from 1:00 to 6:00, past the house battery
      const carHome = followSun && use.car.homeDays.includes(day % 7);
      for (let h = 0; h < 24; h++) {
        const solar = Math.min((perKwp[m] / DAYS[m]) * weather * profiles[m][h] * kwp, system.inverterKw);
        const daytime = h >= from && h < to;
        const base = houseKwh * house[m] * hours[h] + (daytime ? (pumpKwh * pump[m]) / (to - from) : 0);
        const split = air[m].heating + air[m].cooling || 1;
        let cool = airDay * (1 - onSun) * ((air[m].heating * heatingHours[h] + air[m].cooling * coolingHours[h]) / split);
        if (h >= 18 && h < 22) cool += airLeft / 4; // what the sun did not cover is made up in the evening
        let pool = daytime ? forced / (to - from) : 0;
        let left = solar - base - cool - pool;
        const take = (wanted) => { const got = Math.max(0, Math.min(wanted, left)); left -= got; return got; };
        const charge = (limit) => { const got = Math.max(0, Math.min(left, system.batteryKw, (limit - stored) / oneWay)); stored += got * oneWay; left -= got; };
        if (daytime && followSun) {
          const early = take(airLeft);
          cool += early;
          airLeft -= early;
          if (left > 0) charge((batteryKwh * control.batteryFirst) / 100);
          pool += take(Math.max(0, Math.min(waiting - pool, use.poolHeat.maxWatts / 1000 - pool)));
        }
        waiting = Math.max(0, waiting - pool);
        const fast = h >= 1 && h < 6 ? night : 0;
        const wanted = carHome && h >= use.car.hours[0] && h < use.car.hours[1] ? Math.min(empty, use.car.maxKw) : 0;
        const slow = left >= use.car.minKw ? take(wanted) : 0;
        empty = Math.max(0, empty - fast - slow);
        if (left > 0) charge(batteryKwh);
        else {
          const discharge = Math.min(-left, system.batteryKw, stored * oneWay);
          stored -= discharge / oneWay;
          left += discharge;
        }
        if (!count) continue;
        month.solar += solar;
        month.house += base;
        month.aircon += cool;
        month.pool += pool;
        month.car += fast + slow;
        month.carSun += slow;
        month.use += base + cool + pool + fast + slow;
        month.sold += Math.max(left, 0);
        month.bought += Math.max(-left, 0) + fast;
      }
    }
  });
  run(false); // a first year, only to find the battery's level on 1 January
  run(true);
  const year = Object.fromEntries(Object.keys(months[0]).map((k) => [k, sum(months.map((x) => x[k]))]));
  return { kwp, months, year, covered: 1 - year.bought / year.use };
}

/** The share of a day's sun that falls in each hour. */
function hourShape(lat, m) {
  const d = 23.45 * rad * Math.sin((2 * Math.PI * (284 + MID[m])) / 365);
  const ws = Math.acos(-Math.tan(lat * rad) * Math.tan(d));
  const a = 0.409 + 0.5016 * Math.sin(ws - Math.PI / 3);
  const b = 0.6609 - 0.4767 * Math.sin(ws - Math.PI / 3);
  const at = (h) => { const w = (h + 0.5 - 12) * 15 * rad; return Math.abs(w) < ws ? (a + b * Math.cos(w)) * (Math.cos(w) - Math.cos(ws)) : 0; };
  const list = Array.from({ length: 24 }, (_, h) => at(h));
  const total = list.reduce((x, y) => x + y, 0);
  return list.map((v) => v / total);
}

/** Money saved in a year against buying everything from the grid. */
export const yearlySaving = ({ year }, { buy, sell }) => (year.use - year.bought) * buy + year.sold * sell;
