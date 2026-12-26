import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';
import { Hub } from './hub.js';
import { startScheduler } from './schedule.js';
import { Store } from './store.js';

const root = path.join(import.meta.dirname, '..');
const demo = process.env.DOMUS_DEMO === '1';
const password = process.env.DOMUS_PASSWORD || undefined;
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || (password ? '0.0.0.0' : '127.0.0.1');

if (!password && !['127.0.0.1', 'localhost', '::1'].includes(host)) {
  console.error('Set DOMUS_PASSWORD before opening the app to the network.');
  process.exit(1);
}

const house = JSON.parse(fs.readFileSync(path.join(root, 'config', 'house.json'), 'utf8'));
const solar = JSON.parse(fs.readFileSync(path.join(root, 'config', 'solar.json'), 'utf8'));
const pool = JSON.parse(fs.readFileSync(path.join(root, 'config', 'pool.json'), 'utf8'));
const withSolar = solar.enabled || process.env.DOMUS_SOLAR === '1';
const store = new Store(process.env.DOMUS_DATA || path.join(root, 'data', demo ? 'demo.json' : 'domus.json'));
const hub = new Hub(house, { addresses: () => store.data.addresses, password: process.env.SHELLY_PASSWORD, demo, solar: withSolar ? solar : null, modes: () => store.data.heatPumps, pool: pool.enabled ? pool : null, poolSettings: () => store.data.pool });
const { server, runAction } = createApp({ house, hub, store, password });

server.listen(port, host, () => {
  console.log(`Domus is running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}${demo ? ' (demo: no real lights)' : ''}`);
  if (!password) console.log('Only this computer can open it. Set DOMUS_PASSWORD to use it from phones on the Wi-Fi.');
});
hub.start();
startScheduler({
  house,
  schedules: () => store.data.schedules,
  run: async (s) => {
    const { failed } = await runAction(s.action);
    for (const f of failed) console.error(`Schedule "${s.name}": ${f.error}`);
  },
});
