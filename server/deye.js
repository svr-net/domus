import net from 'node:net';

// Holding registers of the Deye three-phase inverters with a 48 V battery (SG04LP3 and SG05LP3). Two public lists agree on them.
const BATTERY = 588; // level in %, then a spare one, then power in watts: positive when the battery feeds the house
const PANELS = 672; // power of the two panel inputs, in watts

const signed = (v) => (v > 32767 ? v - 65536 : v);

/** Asks for registers over Modbus TCP, one request at a time on one connection. */
export async function readRegisters(address, wanted, { unit = 1, timeout = 4000 } = {}) {
  const [host, port = 502] = address.split(':');
  const socket = net.connect({ host, port: Number(port) });
  let timer;
  const failed = new Promise((_, no) => {
    timer = setTimeout(() => no(new Error('Device did not answer')), timeout);
    socket.on('error', () => no(new Error('Device cannot be reached')));
    socket.on('close', () => no(new Error('Device closed the connection')));
  });
  failed.catch(() => {}); // it may fail while nothing waits for it
  let waiting = Buffer.alloc(0);
  let wake = () => {};
  socket.on('data', (chunk) => { waiting = Buffer.concat([waiting, chunk]); wake(); });
  const take = async (size) => {
    while (waiting.length < size) await Promise.race([new Promise((ok) => { wake = ok; }), failed]);
    const part = waiting.subarray(0, size);
    waiting = waiting.subarray(size);
    return part;
  };
  try {
    const answers = [];
    for (const [i, [first, count]] of wanted.entries()) {
      const ask = Buffer.alloc(12);
      [i + 1, 0, 6].forEach((v, k) => ask.writeUInt16BE(v, k * 2));
      ask.writeUInt8(unit, 6);
      ask.writeUInt8(3, 7);
      ask.writeUInt16BE(first, 8);
      ask.writeUInt16BE(count, 10);
      socket.write(ask);
      const head = await take(9);
      if (head.readUInt16BE(0) !== i + 1 || head.readUInt16BE(2) !== 0 || head[6] !== unit) throw new Error('The answer is not from the inverter');
      if (head[7] !== 3) throw new Error(`The inverter refused the reading (code ${head[8]})`);
      if (head[8] !== count * 2) throw new Error('The answer is not from the inverter');
      const data = await take(count * 2);
      answers.push(Array.from({ length: count }, (_, k) => data.readUInt16BE(k * 2)));
    }
    return answers;
  } finally {
    clearTimeout(timer);
    socket.destroy();
  }
}

/** Live power from a Deye inverter, through a network gateway on its Modbus port. It only reads. */
export async function readInverter(address) {
  const [[level, , battery], panels] = await readRegisters(address, [[BATTERY, 3], [PANELS, 2]]);
  if (level > 100) throw new Error('The inverter sent no battery level');
  return { solar: panels[0] + panels[1], battery: signed(battery), level };
}
