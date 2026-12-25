const RAD = Math.PI / 180;

/** Sunrise and sunset (UTC dates) for a calendar day, accurate to about two minutes. */
export function sunTimes(year, month, day, { lat, lon }) {
  const n = Math.round(Date.UTC(year, month - 1, day) / 86400000 - 10957); // days since 2000-01-01
  const noon = n - lon / 360;
  const M = (357.5291 + 0.98560028 * noon) % 360;
  const C = 1.9148 * Math.sin(M * RAD) + 0.02 * Math.sin(2 * M * RAD) + 0.0003 * Math.sin(3 * M * RAD);
  const L = (M + C + 180 + 102.9372) % 360;
  const transit = noon + 0.0053 * Math.sin(M * RAD) - 0.0069 * Math.sin(2 * L * RAD);
  const dec = Math.asin(Math.sin(L * RAD) * Math.sin(23.44 * RAD));
  const cosH = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * Math.sin(dec)) / (Math.cos(lat * RAD) * Math.cos(dec));
  if (Math.abs(cosH) > 1) return null;
  const half = Math.acos(cosH) / RAD / 360;
  const toDate = (d) => new Date(Date.UTC(2000, 0, 1, 12) + d * 86400000);
  return { sunrise: toDate(transit - half), sunset: toDate(transit + half) };
}

export function localParts(date, timeZone) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  return {
    year: +p.year,
    month: +p.month,
    day: +p.day,
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday),
    time: `${p.hour}:${p.minute}`,
  };
}

/** Local HH:MM at which a schedule runs on the given local day. */
export function runTime(schedule, day, house) {
  if (schedule.at === 'time') return schedule.time;
  const sun = sunTimes(day.year, day.month, day.day, house.location);
  if (!sun) return null;
  return localParts(new Date(sun[schedule.at].getTime() + (schedule.offset ?? 0) * 60000), house.timeZone).time;
}

export function isDue(schedule, now, house) {
  if (!schedule.enabled) return false;
  const day = localParts(now, house.timeZone);
  return schedule.days.includes(day.weekday) && runTime(schedule, day, house) === day.time;
}

/** Checks every few seconds and runs each due schedule once per minute. */
export function startScheduler({ house, schedules, run, clock = () => new Date(), everyMs = 10000 }) {
  const lastRun = new Map();
  const check = () => {
    const now = clock();
    const minute = Math.floor(now.getTime() / 60000);
    for (const s of schedules()) {
      if (lastRun.get(s.id) === minute || !isDue(s, now, house)) continue;
      lastRun.set(s.id, minute);
      Promise.resolve(run(s)).catch((err) => console.error(`Schedule "${s.name}" failed: ${err.message}`));
    }
  };
  const timer = setInterval(check, everyMs);
  return { check, stop: () => clearInterval(timer) };
}
