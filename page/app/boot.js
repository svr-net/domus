// Runs the unchanged house server and app inside the page, with simulated devices.
import { house, pool, solar } from './config.js';
import { createApp } from './server/app.js';
import { Hub } from './server/hub.js';
import { Store } from './server/store.js';
import { install } from './shim/http.js';

const SPEED = 60; // one second in the demo is one minute in the house
const store = new Store();
store.data.heatPumps = { AC1: 'solar', AC2: 'solar', POOL: 'solar' };
const modes = () => store.data.heatPumps;
const addresses = () => store.data.addresses;
store.data.pool = { pump: 'auto' };
// The energy and pool readings start at 10:30 on a June morning.
const start = Date.UTC(2026, 5, 15, 7, 30);
const clock = () => new Date(start + performance.now() * SPEED);
const hub = new Hub(house, { demo: true, solar, modes, addresses, pool, poolSettings: () => store.data.pool, clock });

const { runAction } = createApp({ house, hub, store });
install();
await hub.refresh();
await runAction({ scene: 'evening' });
await runAction({ scene: 'evening-outside' });
hub.start();
await import('./public/app.js');
