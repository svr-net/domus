import { HttpError } from './error.js';

export const MODES = ['off', 'solar', 'on'];

/**
 * Runs the air conditioners and the pool heat pump from relays, one step at a time.
 * "solar" uses only power that would otherwise be sold or, once the battery has a reserve, stored.
 * Loads are listed by importance: the first ones start first and stop last.
 */
export class Loads {
  constructor({ loads, control }, { call, modes = () => ({}), blocked = () => ({}), clock = () => Date.now() }) {
    this.control = control;
    this.call = call;
    this.modes = modes;
    this.blocked = blocked; // loads that must stay off for now, with the reason
    this.clock = clock;
    this.loads = loads.map((l) => ({ ...l, level: null, changed: -Infinity, error: null }));
    this.settled = -Infinity;
    this.goodReading = clock();
    this.samples = [];
  }

  mode(load) {
    const mode = this.modes()[load.id];
    return MODES.includes(mode) ? mode : 'off';
  }

  find(id) {
    const load = this.loads.find((l) => l.id === id);
    if (!load) throw new HttpError(404, 'Unknown heat pump');
    return load;
  }

  /** Takes the relay positions read from the devices, so the app shows what is really set. */
  seen(relays) {
    for (const load of this.loads) {
      const states = load.relays.map((id) => relays[id]);
      const missing = states.findIndex((s) => typeof s?.output !== 'boolean');
      load.error = missing >= 0 ? `${load.relays[missing]}: ${states[missing]?.error ?? 'No reading'}` : null;
      const level = missing >= 0 ? -1 : load.levels.findIndex((l) => l.set.every((on, i) => on === states[i].output));
      load.level = level < 0 ? null : level;
    }
  }

  async setLevel(load, level) {
    const timeout = this.control.holdSeconds;
    try {
      for (const [i, id] of load.relays.entries()) {
        const on = load.levels[level].set[i];
        // An air conditioner started by the sun stops by itself if the app stops renewing the order.
        const expires = load.kind === 'aircon' && this.mode(load) === 'solar' && on;
        await this.call(id, 'Switch.Set', { id: 0, on, ...(expires && { toggle_after: timeout }) });
      }
      if (load.level !== level) load.changed = this.clock();
      load.level = level;
      load.error = null;
      load.expires = load.kind === 'aircon' && this.mode(load) === 'solar' && level > 0;
      load.renewed = this.clock();
    } catch (err) {
      load.level = null;
      load.error = err.message;
    }
  }

  /**
   * Spare power in watts. The battery keeps what it needs until it reaches its reserve.
   * What the car takes counts as spare: its charger takes only what is left over and gives way to the heat pumps.
   */
  spare({ grid, battery, level, car }) {
    if (grid === null) return null;
    const flow = battery ?? 0;
    const shared = flow > 0 || level === null || level >= this.control.batteryFirst;
    return (car ?? 0) - grid - (shared ? flow : 0);
  }

  /** Called after every reading. Makes at most one change, then waits for the readings to settle. */
  async step(energy) {
    const now = this.clock();
    const { margin, tolerance, settleSeconds, holdSeconds, staleSeconds } = this.control;
    const spare = this.spare(energy);
    if (spare !== null) {
      this.goodReading = now;
      this.samples.push([now, spare]);
    }
    this.samples = this.samples.filter(([t]) => t > now - 60_000);

    // Fixed modes first.
    for (const load of this.loads) {
      const mode = this.mode(load);
      const wanted = this.blocked()[load.id] ? 0 : mode === 'on' ? load.levels.length - 1 : mode === 'off' ? 0 : null;
      if (wanted !== null && load.error === null && (load.level !== wanted || (load.expires && wanted))) await this.setLevel(load, wanted);
    }

    const solar = this.loads.filter((l) => this.mode(l) === 'solar' && l.error === null && !this.blocked()[l.id]);
    const move = async (load, level) => { await this.setLevel(load, level); this.settled = now + settleSeconds * 1000; this.samples = []; };
    for (const load of solar) if (load.level === null) await this.setLevel(load, 0);
    if (now - this.goodReading > staleSeconds * 1000) {
      for (const load of solar) if (load.level) await this.setLevel(load, 0);
      return;
    }
    for (const load of solar) {
      if (load.level && load.kind === 'aircon' && now - load.renewed > (holdSeconds / 3) * 1000) await this.setLevel(load, load.level);
    }
    if (now < this.settled || !this.samples.length) return;

    const average = this.samples.reduce((sum, [, w]) => sum + w, 0) / this.samples.length;
    const free = (load) => now - load.changed >= holdSeconds * 1000;
    const extra = (load) => load.levels[load.level + 1].watts - load.levels[load.level].watts;
    const canRise = (load) => load.level < load.levels.length - 1 && free(load);
    if (average < -tolerance) {
      const last = solar.findLast((l) => l.level > 0 && free(l));
      if (last) await move(last, last.level - 1);
      return;
    }
    for (const [i, load] of solar.entries()) {
      if (!canRise(load)) continue;
      const need = extra(load) + margin;
      if (average >= need) return move(load, load.level + 1);
      // Not enough yet. Take it from something less important if that would do.
      const later = solar.slice(i + 1).filter((l) => l.level > 0);
      const inUse = later.reduce((sum, l) => sum + l.levels[l.level].watts, 0);
      const giver = later.findLast(free);
      if (giver && average + inUse >= need) return move(giver, giver.level - 1);
    }
  }

  snapshot() {
    const blocked = this.blocked();
    return Object.fromEntries(this.loads.map((l) => [l.id, { mode: this.mode(l), level: l.level === null ? null : l.levels[l.level].name, running: l.level === null ? null : l.level > 0, error: l.error, ...(blocked[l.id] && { waiting: blocked[l.id] }) }]));
  }
}
