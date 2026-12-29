import fs from 'node:fs';
import path from 'node:path';

const all = [0, 1, 2, 3, 4, 5, 6];

export const defaults = {
  addresses: {},
  heatPumps: {},
  pool: {},
  scenes: [
    { id: 'evening', name: 'Evening', settings: { 52.2: { on: true, brightness: 25 }, 52.3: { on: true, brightness: 25 }, 52.6: { on: true, brightness: 35 }, 52.7: { on: true, brightness: 40 }, 52.8: { on: true, brightness: 40 }, L1: { on: true }, 51.1: { on: true, brightness: 12 }, 51.6: { on: true, brightness: 12 }, 51.7: { on: true, brightness: 12 }, 51.3: { on: true, brightness: 30 }, 51.4: { on: true, brightness: 40 }, 52.1: { on: true, brightness: 15 }, 53.1: { on: true, brightness: 15 }, 53.9: { on: true, brightness: 15 } } },
    { id: 'cooking', name: 'Cooking', settings: { 51.1: { on: true, brightness: 100 }, 51.6: { on: true, brightness: 100 }, 51.7: { on: true, brightness: 100 }, 51.3: { on: true, brightness: 70 }, 51.4: { on: true, brightness: 100 }, 51.5: { on: true, brightness: 100 } } },
    { id: 'night-path', name: 'Night path', settings: { 53.1: { on: true, brightness: 8 }, 53.9: { on: true, brightness: 8 }, 53.2: { on: true, brightness: 8 }, 55.6: { on: true, brightness: 10 }, 56.6: { on: true, brightness: 10 }, 53.11: { on: true, brightness: 20 }, 55.9: { on: true, brightness: 20 }, 56.9: { on: true, brightness: 20 } } },
    { id: 'evening-outside', name: 'Evening outside', settings: { E1: { on: true, brightness: 30 }, E2: { on: true, brightness: 30 }, E3: { on: true, brightness: 10 }, E4: { on: true, brightness: 10 }, E5: { on: true, brightness: 10 }, E6: { on: true, brightness: 20 }, E7: { on: true, brightness: 10 }, E8: { on: true, brightness: 80 }, E10: { on: true, brightness: 10 }, E11: { on: true, brightness: 10 }, 52.4: { on: true, brightness: 40 }, 54.2: { on: true, brightness: 40 }, 55.2: { on: true, brightness: 30 }, 56.2: { on: true, brightness: 30 } } },
  ],
  schedules: [{ id: 'dusk', name: 'Lights at dusk', enabled: false, at: 'sunset', time: null, offset: 0, days: all, action: { scene: 'evening' } }],
};

/** A small JSON file. Writes go to a temporary file first, so a power cut cannot corrupt it. */
export class Store {
  constructor(file) {
    this.file = file;
    this.data = structuredClone(defaults);
    if (file && fs.existsSync(file)) this.data = { ...this.data, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(temp, this.file);
  }
}
