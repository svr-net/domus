// Works out how much electricity roof panels give, month by month, from long-term sunshine data.
//
// Each month's average day is split into hours (Collares-Pereira and Rabl), turned onto the tilted panel
// (Liu and Jordan, even sky, 20% ground reflection), then reduced for heat and system losses.
const rad = Math.PI / 180;
const MID = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344]; // a typical day of each month
export const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** kWh per kWp for each month. azimuth: degrees from south, east negative. */
export function monthlyYield({ lat, global, diffuse, temperature }, { tilt, azimuth, losses }) {
  const phi = lat * rad;
  const b = tilt * rad;
  const g = azimuth * rad;
  return MID.map((day, m) => {
    const d = 23.45 * rad * Math.sin((2 * Math.PI * (284 + day)) / 365);
    const ws = Math.acos(-Math.tan(phi) * Math.tan(d));
    const shape = Math.sin(ws) - ws * Math.cos(ws);
    const a1 = 0.409 + 0.5016 * Math.sin(ws - Math.PI / 3);
    const b1 = 0.6609 - 0.4767 * Math.sin(ws - Math.PI / 3);
    let kwh = 0;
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
      const cell = temperature[m] + 3 + onPanel * 30; // panels run hotter than the air
      kwh += onPanel * 0.5 * (1 - 0.0035 * (cell - 25)) * (1 - losses);
    }
    return kwh * DAYS[m];
  });
}

/**
 * Runs a year hour by hour: panels first feed the house, then the battery, then the grid.
 * Each month repeats five kinds of day, from dull to sunny, so that dull spells show up.
 */
export function simulateYear({ climate, system, use }, { panels = system.panels, batteryKwh = system.batteryKwh, houseKwh = use.house, poolKwh = use.pool } = {}) {
  const kwp = (panels * system.panelWatts) / 1000;
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const share = (weights) => { const total = sum(weights.map((w, m) => w * DAYS[m])); return weights.map((w) => w / total); };
  const house = share(use.houseMonths);
  const pool = share(use.poolMonths);
  const hours = use.houseHours.map((h) => h / sum(use.houseHours));
  const [from, to] = use.poolHours;
  const oneWay = Math.sqrt(system.batteryEfficiency);
  const perKwp = monthlyYield(climate, system);
  const months = perKwp.map(() => ({ solar: 0, use: 0, bought: 0, sold: 0 }));
  const profiles = perKwp.map((_, m) => hourShape(climate.lat, m));
  let stored = 0;
  const run = (count) => months.forEach((month, m) => {
    for (let day = 0; day < DAYS[m]; day++) {
      const weather = climate.days[m][[2, 4, 0, 3, 1][day % 5]];
      for (let h = 0; h < 24; h++) {
        const solar = Math.min((perKwp[m] / DAYS[m]) * weather * profiles[m][h] * kwp, system.inverterKw);
        const load = houseKwh * house[m] * hours[h] + (h >= from && h < to ? (poolKwh * pool[m]) / (to - from) : 0);
        let left = solar - load;
        if (left > 0) {
          const charge = Math.min(left, system.batteryKw, (batteryKwh - stored) / oneWay);
          stored += charge * oneWay;
          left -= charge;
        } else {
          const discharge = Math.min(-left, system.batteryKw, stored * oneWay);
          stored -= discharge / oneWay;
          left += discharge;
        }
        if (!count) continue;
        month.solar += solar;
        month.use += load;
        month.sold += Math.max(left, 0);
        month.bought += Math.max(-left, 0);
      }
    }
  });
  run(false); // a first year, only to find the battery's level on 1 January
  run(true);
  const year = Object.fromEntries(['solar', 'use', 'bought', 'sold'].map((k) => [k, sum(months.map((x) => x[k]))]));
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
