import { planSvg, circuitLabel } from './plan.js';

const $ = (selector, root = document) => root.querySelector(selector);
const main = $('#main');
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
let house;
let view = 'lights';
let room = null;
let connected = false;
const dragging = new Set();

/** Creates an element. Text always goes in as text, never as HTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

let toastTimer;
function toast(message) {
  const box = $('#toast');
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 6000);
}

async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, headers: { 'content-type': 'application/json' }, ...(method !== 'GET' && { body: JSON.stringify(body ?? {}) }) });
  } catch {
    throw new Error('The house server cannot be reached. Check that you are on the home Wi-Fi.');
  }
  if (res.status === 401) location.href = '/login';
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

/** Runs an action and shows what went wrong, including lights that did not respond. */
async function attempt(action) {
  try {
    const result = await action();
    if (result?.failed?.length) toast(`${result.failed.length} of the lights did not respond. ${result.failed[0].error}`);
    return result;
  } catch (err) {
    toast(err.message);
    updateState();
    return null;
  }
}

const roomName = (id) => house.rooms.find((r) => r.id === id).name;
const stateOf = (id) => house.state.circuits[id];
const canDim = (c) => house.devices.find((d) => d.id === c.device).component === 'light';

function circuitRow(circuit) {
  const send = (change) => attempt(() => api('POST', `circuits/${circuit.id}`, change));
  const toggle = el('input', { type: 'checkbox', role: 'switch', className: 'switch', ariaLabel: `${circuit.name}, ${roomName(circuit.room)}`, onchange: (e) => send({ on: e.target.checked }) });
  const level = el('span', { className: 'level' });
  const slider = canDim(circuit)
    ? el('input', {
        type: 'range', min: 1, max: 100, ariaLabel: `${circuit.name} brightness`,
        oninput: (e) => { dragging.add(circuit.id); level.textContent = `${e.target.value}%`; },
        onchange: async (e) => {
          await send({ on: true, brightness: Number(e.target.value) });
          dragging.delete(circuit.id);
          updateState();
        },
      })
    : el('span');
  const detail = el('div', { className: 'detail' });
  const steps = circuit.flights ? `, light on ${circuit.fixtures.length} of ${circuit.flights.reduce((a, b) => a + b)} steps` : '';
  const row = el('div', { className: 'row' }, el('div', {}, el('div', { textContent: circuit.name }), detail), slider, level, toggle);
  row.update = () => {
    const s = stateOf(circuit.id);
    toggle.checked = s.on && s.online;
    toggle.disabled = !s.online;
    slider.disabled = !s.online;
    row.classList.toggle('off', !s.on || !s.online);
    detail.className = s.online ? 'detail' : 'detail offline';
    detail.textContent = s.online ? `${circuitLabel(circuit.id)}${steps}${s.on && s.watts !== null ? `, ${s.watts.toFixed(0)} W` : ''}` : 'Offline';
    if (!dragging.has(circuit.id)) {
      if (s.brightness !== null) slider.value = s.brightness;
      level.textContent = !s.online ? '' : !s.on ? 'Off' : s.brightness === null ? 'On' : `${Math.round(s.brightness)}%`;
    }
  };
  return row;
}

function lightsView() {
  const holder = el('div');
  holder.innerHTML = planSvg(house, { interactive: true });
  const lights = $('.lights', holder);
  for (const g of [...lights.children]) {
    const glow = g.cloneNode(true);
    glow.classList.add('glow');
    lights.prepend(glow);
  }
  const chips = el('div', { className: 'rooms', role: 'group', ariaLabel: 'Rooms' });
  const list = el('div');
  const choose = (id) => {
    room = id === room ? null : id;
    draw();
  };
  function draw() {
    for (const g of holder.querySelectorAll('.room')) g.setAttribute('aria-pressed', g.dataset.room === room);
    chips.replaceChildren(
      el('button', { textContent: 'Whole house', ariaPressed: String(room === null), onclick: () => { room = null; draw(); } }),
      ...house.rooms.map((r) => el('button', { textContent: r.name, ariaPressed: String(room === r.id), onclick: () => choose(r.id) })),
    );
    const shown = house.rooms.filter((r) => !room || r.id === room);
    const groups = shown.map((r) => el('section', { className: 'group' }, room ? null : el('h3', { textContent: r.name }), ...house.circuits.filter((c) => c.room === r.id).map(circuitRow)));
    list.replaceChildren(
      el('div', { className: 'section-head' },
        el('h2', { textContent: room ? roomName(room) : 'Whole house' }),
        room ? el('button', { className: 'quiet', textContent: 'Turn these lights off', onclick: () => attempt(() => api('POST', 'off', { room })) }) : null),
      el('div', { className: room ? '' : 'columns' }, ...groups));
    updateState();
  }
  for (const g of holder.querySelectorAll('.room')) {
    g.addEventListener('click', () => choose(g.dataset.room));
    g.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      choose(g.dataset.room);
    });
  }
  main.replaceChildren(holder, chips, list);
  draw();
}

function sceneSummary(scene) {
  const on = Object.entries(scene.settings).filter(([, s]) => s.on);
  const rooms = [...new Set(on.map(([id]) => house.circuits.find((c) => c.id === id)).filter(Boolean).map((c) => roomName(c.room)))];
  return on.length ? `${on.length} ${on.length === 1 ? 'light' : 'lights'} on: ${rooms.join(', ')}` : `Turns ${Object.keys(scene.settings).length} lights off`;
}

function scenesView() {
  const list = el('ul', { className: 'list' }, ...house.scenes.map((s) =>
    el('li', {},
      el('div', {}, el('h3', { textContent: s.name }), el('p', { className: 'detail', textContent: sceneSummary(s) })),
      el('button', { textContent: 'Turn on', ariaLabel: `Turn on ${s.name}`, onclick: () => attempt(() => api('POST', `scenes/${s.id}/run`)) }),
      el('button', { className: 'quiet', textContent: 'Delete', ariaLabel: `Delete ${s.name}`, onclick: async () => {
        if (!confirm(`Delete the scene "${s.name}"?`)) return;
        const next = await attempt(() => api('DELETE', `scenes/${s.id}`));
        if (next) { house.scenes = next; scenesView(); }
      } }))));
  const form = el('form', { className: 'card', onsubmit: async (e) => {
    e.preventDefault();
    const rooms = [...form.querySelectorAll('[name=room]:checked')].map((x) => x.value);
    const circuits = house.circuits.filter((c) => c.kind !== 'fan' && rooms.includes(c.room)).map((c) => c.id);
    const next = await attempt(() => api('POST', 'scenes', { name: form.elements.name.value, circuits }));
    if (next) { house.scenes = next; scenesView(); }
  } },
    el('h2', { textContent: 'Save a new scene' }),
    el('p', { className: 'hint', textContent: 'Set the lights the way you like them, then save. The scene keeps the current setting of every light in the rooms you choose, including the ones that are off.' }),
    el('label', {}, 'Name', el('input', { name: 'name', required: true, maxLength: 40 })),
    el('fieldset', {}, el('legend', { textContent: 'Rooms' }), el('div', { className: 'checks' }, ...house.rooms.map((r) => el('label', {}, el('input', { type: 'checkbox', name: 'room', value: r.id }), r.name)))),
    el('button', { className: 'primary', textContent: 'Save scene' }));
  main.replaceChildren(el('div', { className: 'section-head' }, el('h2', { textContent: 'Scenes' })), house.scenes.length ? list : el('p', { className: 'hint', textContent: 'No scenes yet.' }), form);
}

function scheduleSummary(s) {
  const days = s.days.length === 7 ? 'Every day' : DAYS.filter(([d]) => s.days.includes(d)).map(([, n]) => n).join(', ');
  const shift = s.offset ? ` ${Math.abs(s.offset)} min ${s.offset < 0 ? 'before' : 'after'} ${s.at}` : ` at ${s.at}`;
  const when = s.at === 'time' ? ` at ${s.time}` : `${shift} (${s.today} today)`;
  const what = s.action.scene ? `turns on ${house.scenes.find((x) => x.id === s.action.scene)?.name ?? 'a deleted scene'}` : 'turns all lights off';
  return `${days}${when}, ${what}`;
}

function schedulesView(editing = null) {
  const done = (next) => { if (next) house.schedules = next; schedulesView(); };
  const list = el('ul', { className: 'list' }, ...house.schedules.map((s) =>
    el('li', {},
      el('div', {}, el('h3', { textContent: s.name }), el('p', { className: 'detail', textContent: scheduleSummary(s) })),
      el('input', { type: 'checkbox', role: 'switch', className: 'switch', checked: s.enabled, ariaLabel: `${s.name} active`, onchange: async (e) => done(await attempt(() => api('PUT', `schedules/${s.id}`, { ...s, enabled: e.target.checked }))) }),
      el('button', { textContent: 'Edit', ariaLabel: `Edit ${s.name}`, onclick: () => { schedulesView(s); $('form [name=name]').focus(); } }),
      el('button', { className: 'quiet', textContent: 'Delete', ariaLabel: `Delete ${s.name}`, onclick: async () => {
        if (confirm(`Delete the schedule "${s.name}"?`)) done(await attempt(() => api('DELETE', `schedules/${s.id}`)));
      } }))));

  const option = (value, text, selected) => el('option', { value, textContent: text, selected });
  const s = editing ?? { name: '', at: 'time', time: '23:30', offset: 0, days: DAYS.map(([d]) => d), action: { allOff: true }, enabled: true };
  const at = el('select', { name: 'at', onchange: () => sync() }, option('time', 'A set time', s.at === 'time'), option('sunset', 'Sunset', s.at === 'sunset'), option('sunrise', 'Sunrise', s.at === 'sunrise'));
  const time = el('label', {}, 'Time', el('input', { type: 'time', name: 'time', value: s.time ?? '20:00' }));
  const offset = el('label', {}, 'Minutes after (use a minus sign for before)', el('input', { type: 'number', name: 'offset', min: -180, max: 180, step: 1, value: s.offset }));
  const sync = () => { time.hidden = at.value !== 'time'; offset.hidden = at.value === 'time'; };
  const form = el('form', { className: 'card', onsubmit: async (e) => {
    e.preventDefault();
    const f = form.elements;
    const body = {
      name: f.name.value, enabled: s.enabled, at: at.value, time: f.time.value, offset: Number(f.offset.value),
      days: [...form.querySelectorAll('[name=day]:checked')].map((x) => Number(x.value)),
      action: f.action.value === '' ? { allOff: true } : { scene: f.action.value },
    };
    const next = await attempt(() => (editing ? api('PUT', `schedules/${s.id}`, body) : api('POST', 'schedules', body)));
    if (next) done(next);
  } },
    el('h2', { textContent: editing ? `Edit ${s.name}` : 'Add a schedule' }),
    el('label', {}, 'Name', el('input', { name: 'name', required: true, maxLength: 40, value: s.name })),
    el('label', {}, 'When', at), time, offset,
    el('fieldset', {}, el('legend', { textContent: 'Days' }), el('div', { className: 'checks' }, ...DAYS.map(([d, n]) => el('label', {}, el('input', { type: 'checkbox', name: 'day', value: d, checked: s.days.includes(d) }), n)))),
    el('label', {}, 'What it does', el('select', { name: 'action' }, option('', 'Turn all lights off', !s.action.scene), ...house.scenes.map((x) => option(x.id, `Turn on ${x.name}`, s.action.scene === x.id)))),
    el('div', { className: 'checks' }, el('button', { className: 'primary', textContent: 'Save schedule' }), editing ? el('button', { type: 'button', className: 'quiet', textContent: 'Cancel', onclick: () => schedulesView() }) : null));
  sync();
  main.replaceChildren(el('div', { className: 'section-head' }, el('h2', { textContent: 'Schedules' })), list, form);
}

const power = (w) => (w === null ? 'No reading' : w < 1000 ? `${Math.round(w)} W` : `${(w / 1000).toFixed(1)} kW`);

/** A name, a status line and a group of buttons, one of which is chosen. */
function choiceRow(name, choices, { choose, chosen, status }) {
  const line = el('p', { className: 'detail' });
  const buttons = choices.map(([value, label]) => el('button', { textContent: label, ariaLabel: `${name}: ${label}`, onclick: () => choose(value) }));
  const row = el('li', {}, el('div', {}, el('h3', { textContent: name }), line), el('div', { className: 'modes', role: 'group', ariaLabel: `${name} mode` }, ...buttons));
  row.update = () => {
    choices.forEach(([value], i) => buttons[i].setAttribute('aria-pressed', chosen() === value));
    const { text, bad = false } = status();
    line.className = bad ? 'detail bad' : 'detail';
    line.textContent = text;
  };
  return row;
}

function infoTile(name, read) {
  const value = el('p', { className: 'figure' });
  const note = el('p', { className: 'detail' });
  const node = el('div', { className: 'tile' }, el('h3', { textContent: name }), value, note);
  node.update = () => { [value.textContent, note.textContent] = read(); };
  return node;
}

const MODE_NAMES = [['off', 'Off'], ['solar', 'Solar'], ['on', 'On']];
function heatPumpRow({ id, name }) {
  const state = () => house.state.energy.loads[id];
  return choiceRow(name, MODE_NAMES, {
    choose: async (mode) => {
      const energy = await attempt(() => api('POST', `heat-pumps/${id}`, { mode }));
      if (energy) { house.state.energy = energy; updateState(); }
    },
    chosen: () => state().mode,
    status: () => {
      const s = state();
      if (s.error) return { text: s.error, bad: true };
      if (s.running) return { text: s.level === 'On' ? 'Running' : `Running, ${s.level.toLowerCase()} power` };
      return { text: s.mode === 'off' ? 'Off' : s.waiting ?? (s.mode === 'solar' ? 'Waiting for spare sun' : 'Off') };
    },
  });
}

/** The pool plant room: circulation pump, salt unit, fan and alarms. */
function poolView() {
  const now = () => house.state.pool;
  const send = async (change) => {
    const state = await attempt(() => api('POST', 'pool', change));
    if (state) { house.state = state; updateState(); }
    return state;
  };
  const degrees = (t) => (t === null ? 'No reading' : `${t.toFixed(1)} °C`);
  const alarm = el('div', { className: 'alarm', role: 'alert' });
  const messages = el('div');
  const restart = el('button', { textContent: 'It is fixed, start again', onclick: () => send({ reset: true }) });
  alarm.append(messages, restart);
  alarm.update = () => {
    const { alerts, fault } = now();
    alarm.hidden = !alerts.length;
    restart.hidden = !fault;
    if (messages.dataset.shown === alerts.join('|')) return;
    messages.dataset.shown = alerts.join('|');
    messages.replaceChildren(...alerts.map((text) => el('p', { textContent: text })));
  };
  const SPEEDS = { off: 'Off', filter: 'Filter', overflow: 'Overflow', both: 'Changing' };
  const pump = choiceRow('Circulation pump', [['off', 'Off'], ['auto', 'Auto'], ['filter', 'Filter'], ['overflow', 'Overflow']], {
    choose: (mode) => send({ pump: mode }),
    chosen: () => now().pump,
    status: () => {
      const s = now();
      if (s.fault) return { text: 'Stopped by an alarm', bad: true };
      if (s.speed === null) return { text: 'No reading', bad: true };
      if (s.stopping) return { text: 'Stopping, after the heat pump has cooled down' };
      if (s.speed === 'off') return { text: s.pump === 'off' ? 'Off. The water is not being cleaned' : s.pump === 'auto' && s.wanted === 'off' ? 'Off until the next start time' : 'Waiting to start' };
      return { text: s.speed === 'filter' ? 'Filtering at the quiet speed' : 'Full flow over the pool edge' };
    },
  });
  const salt = choiceRow('Chlorine from salt', [[false, 'Off'], [true, 'On']], {
    choose: (chlorine) => send({ chlorine }),
    chosen: () => now().chlorine,
    status: () => {
      const s = now();
      if (s.salt === null) return { text: 'No reading', bad: true };
      return { text: s.salt.on ? `Working${s.salt.watts === null ? '' : `, ${Math.round(s.salt.watts)} W`}` : s.chlorine ? 'Waiting for water flow' : 'Off' };
    },
  });
  const fan = choiceRow('Plant room fan', [['auto', 'Auto'], ['on', 'On']], {
    choose: (mode) => send({ fan: mode }),
    chosen: () => now().fanMode,
    status: () => (now().fan === null ? { text: 'No reading', bad: true } : { text: now().fan.on ? 'Running' : 'Off. Runs for 10 minutes each hour' }),
  });
  const heating = house.heatPumps.filter((x) => x.kind === 'pool').map(heatPumpRow);
  const time = (speed, i, label) => el('label', {}, label, el('input', { type: 'time', name: `${speed}${i}`, value: now().hours[speed][i], required: true }));
  const form = el('form', { className: 'card', onsubmit: async (e) => {
    e.preventDefault();
    const range = (speed) => [0, 1].map((i) => form.elements[`${speed}${i}`].value);
    if (await send({ hours: { filter: range('filter'), overflow: range('overflow') } })) toast('Hours saved');
  } },
    el('h2', { textContent: 'Hours for Auto' }),
    el('p', { className: 'hint', textContent: 'Filtering in the day uses the sun. When the two overlap, Overflow wins.' }),
    el('div', { className: 'hours' }, time('filter', 0, 'Filter from'), time('filter', 1, 'Filter until'), time('overflow', 0, 'Overflow from'), time('overflow', 1, 'Overflow until')),
    el('button', { className: 'primary', textContent: 'Save hours' }));
  main.replaceChildren(
    el('div', { className: 'section-head' }, el('h2', { textContent: 'Pool' })),
    alarm,
    el('div', { className: 'tiles' },
      infoTile('Water', () => [degrees(now().water), now().water === null ? '' : now().speed === 'off' ? 'In the pipe, pump off' : 'In the pipe']),
      infoTile('Pump', () => [now().speed === null ? 'No reading' : SPEEDS[now().speed], now().flow === null ? '' : now().flow ? 'Water is moving' : 'No water moving']),
      infoTile('Balance tank', () => (now().tankFilled === null ? ['No reading', ''] : !now().tankFilled ? ['Low', 'Filling'] : !now().tankBelowTop ? ['Too full', 'Check the filling valve'] : ['Good', 'Fills by itself'])),
      infoTile('Plant room', () => (now().floorDry === null ? ['No reading', ''] : [now().floorDry ? 'Dry' : 'Water!', now().room === null ? '' : `${degrees(now().room)} inside`]))),
    el('ul', { className: 'list' }, pump, salt, fan, ...heating),
    el('p', { className: 'hint', textContent: 'The salt unit and the heat pump run only while water is moving. To clean the filter, set the pump to Off here first, then follow the card in the plant room.' }),
    form);
  updateState();
}

/** The optional solar extension: what the panels, battery, grid and house are doing now. */
function energyView() {
  const tile = (name, read) => infoTile(name, () => read(house.state.energy));
  // Readings wobble around zero, so small flows count as none.
  const flow = (w, on, off, idle) => (w === null ? ['No reading', ''] : Math.abs(w) < 30 ? ['0 W', idle] : [power(Math.abs(w)), w > 0 ? on : off]);
  const kwh = (wh) => `${Math.round(wh / 1000).toLocaleString('en-GB')} kWh`;
  main.replaceChildren(
    el('div', { className: 'section-head' }, el('h2', { textContent: 'Energy now' })),
    el('div', { className: house.energyDevices.some((d) => d.role === 'car') ? 'tiles five' : 'tiles' },
      tile('Solar panels', (e) => [power(e.solar), e.solar === null ? '' : e.solar < 30 ? 'No sun on the panels' : 'Being produced']),
      tile('House', (e) => [power(e.home), e.home === null ? '' : house.energyDevices.some((d) => d.role === 'car') ? 'Car included' : 'Being used, lights included']),
      tile('Battery', (e) => (e.level === null ? ['No reading', ''] : [`${e.level}% full`, e.battery === null ? '' : flow(e.battery, 'to the house', 'charging', 'Resting').filter((x) => x !== '0 W').join(' ')])),
      ...(house.energyDevices.some((d) => d.role === 'car') ? [tile('Car', (e) => flow(e.car, 'Charging', '', 'Not charging'))] : []),
      tile('Grid', (e) => flow(e.grid, 'Being bought', 'Being sold', 'Nothing bought or sold'))),
    ...[['aircon', 'Air conditioning'], ['pool', 'Pool']].flatMap(([kind, title]) => {
      const list = house.heatPumps.filter((x) => x.kind === kind);
      return list.length ? [el('div', { className: 'section-head' }, el('h2', { textContent: title })), el('ul', { className: 'list' }, ...list.map(heatPumpRow))] : [];
    }),
    el('p', { className: 'hint', textContent: 'Solar runs a heat pump only on spare power from the roof. Set the temperature, and heating or cooling, on the unit itself.' }),
    ...(house.energyDevices.some((d) => d.role === 'car') ? [el('p', { className: 'hint', textContent: 'The car charges on the sun that is left after the heat pumps. Change its settings in the go-e app.' })] : []),
    el('div', { className: 'section-head' }, el('h2', { textContent: 'Since the meter was installed' })),
    el('div', { className: 'tiles' },
      tile('Bought from the grid', (e) => [e.bought === null ? 'No reading' : kwh(e.bought), '']),
      tile('Sold to the grid', (e) => [e.sold === null ? 'No reading' : kwh(e.sold), ''])));
  updateState();
}

function devicesView() {
  const items = [...house.devices, ...house.energyDevices, ...house.poolDevices].map((d) => {
    const status = el('p', { className: 'detail' });
    const feeds = house.circuits.filter((c) => c.device === d.id).map((c) => `${roomName(c.room)}: ${c.name.toLowerCase()}`).join('; ');
    const form = el('form', { className: 'address', onsubmit: async (e) => {
      e.preventDefault();
      const address = form.elements.address.value.trim();
      const result = await attempt(() => api('PUT', `devices/${d.id}`, { address }));
      if (!result) return;
      house.addresses[d.id] = address;
      house.state.devices[d.id] = result;
      updateState();
    } }, el('input', { name: 'address', value: house.addresses[d.id] ?? '', placeholder: '192.168.1.40', ariaLabel: `${d.id} address`, autocapitalize: 'off', spellcheck: false }), el('button', { textContent: 'Save', ariaLabel: `Save ${d.id} address` }));
    const item = el('li', {}, el('div', {}, el('h3', { textContent: `${d.id}, ${d.brand ?? 'Shelly'} ${d.model}` }), el('p', { className: 'detail', textContent: `${d.location}. ${d.purpose ? d.purpose : d.role === 'meter' ? 'Measures the grid supply' : d.role === 'car' ? 'Measures the car charger' : d.role === 'charger' ? 'Charges the car on spare sun' : d.role === 'inverter' ? 'Solar panels and battery' : d.role === 'relay' ? 'Switches a heat pump' : feeds}` }), status), form);
    item.update = () => {
      const s = house.state.devices[d.id];
      status.className = s.error ? 'detail bad' : 'detail';
      status.textContent = s.error ?? (house.state.demo ? 'Simulated' : 'Connected');
    };
    return item;
  });
  main.replaceChildren(
    el('div', { className: 'section-head' }, el('h2', { textContent: 'Devices' })),
    el('p', { className: 'hint', textContent: 'Reserve a fixed address for each device in your router, then enter it here. The codes match the lighting specification.' }),
    el('ul', { className: 'list' }, ...items),
    house.needsLogin ? el('button', { className: 'quiet', textContent: 'Sign out', onclick: async () => { if (await attempt(() => api('POST', 'logout'))) location.href = '/login'; } }) : '');
  updateState();
}

function updateState() {
  const states = Object.values(house.state.circuits);
  const on = states.filter((s) => s.on && s.online);
  const offline = states.filter((s) => !s.online).length;
  const watts = on.reduce((sum, s) => sum + (s.watts ?? 0), 0);
  const parts = [on.length ? `${on.length} of ${states.length} circuits on, ${watts.toFixed(0)} W` : 'All lights are off'];
  if (offline) parts[0] = on.length ? parts[0] : 'No lights on';
  if (offline) parts.push(`${offline} offline`);
  if (house.state.pool?.alerts.length) parts.push('the pool needs attention');
  $('#summary').textContent = parts.join(', ');
  const banner = $('#banner');
  banner.hidden = connected && !house.state.demo;
  banner.textContent = !connected ? 'Connection to the house server was lost. Reconnecting…' : 'Demo: these are simulated devices. Nothing in the house will change.';
  for (const node of main.querySelectorAll('.row, .list li, .tile, .alarm')) node.update?.();
  for (const g of main.querySelectorAll('[data-circuit]')) {
    const s = stateOf(g.dataset.circuit);
    const lit = s.on && s.online;
    if (g.classList.contains('glow')) g.style.opacity = lit ? 0.15 + 0.5 * ((s.brightness ?? 100) / 100) : 0;
    else g.classList.toggle('on', lit);
  }
}

const views = { lights: lightsView, scenes: scenesView, schedules: () => schedulesView(), pool: poolView, energy: energyView, devices: devicesView };
for (const button of document.querySelectorAll('nav button')) {
  button.addEventListener('click', () => {
    view = button.dataset.view;
    for (const b of document.querySelectorAll('nav button')) b.toggleAttribute('aria-current', b === button);
    views[view]();
    window.scrollTo(0, 0);
  });
}
$('#all-off').addEventListener('click', () => attempt(() => api('POST', 'off')));

try {
  house = await api('GET', 'house');
  connected = true;
  $('[data-view=pool]').hidden = !house.poolDevices.length;
  $('[data-view=energy]').hidden = !house.energyDevices.length;
  views[view]();
  updateState();
  const events = new EventSource('/api/events');
  events.onmessage = (e) => { house.state = JSON.parse(e.data); connected = true; updateState(); };
  events.onerror = () => { connected = false; updateState(); };
} catch (err) {
  main.replaceChildren(el('p', { className: 'hint', textContent: err.message }));
}
