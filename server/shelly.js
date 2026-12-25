import crypto from 'node:crypto';
import net from 'node:net';

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

/** Only LAN addresses are accepted, so the app cannot be pointed at the internet. */
export function isLocalAddress(address) {
  const [host, port, extra] = String(address).split(':');
  if (extra !== undefined) return false;
  if (port !== undefined && !(/^\d{1,5}$/.test(port) && +port > 0 && +port < 65536)) return false;
  if (net.isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  }
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?\.local$/i.test(host);
}

/** Builds the RFC 7616 SHA-256 digest header Shelly Gen2+ devices expect. */
export function digestHeader(challenge, { password, uri, method = 'POST', cnonce = crypto.randomBytes(8).toString('hex') }) {
  const field = (name) => challenge.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|([^,\\s]+))`, 'i'))?.slice(1).find((v) => v !== undefined);
  const realm = field('realm');
  const nonce = field('nonce');
  if (!realm || !nonce) throw new Error('Device sent an unreadable login challenge');
  const nc = '00000001';
  const ha1 = sha256(`admin:${realm}:${password}`);
  const ha2 = sha256(`${method}:${uri}`);
  const response = sha256(`${ha1}:${nonce}:${nc}:${cnonce}:auth:${ha2}`);
  return `Digest username="admin", realm="${realm}", nonce="${nonce}", uri="${uri}", algorithm=SHA-256, qop=auth, nc=${nc}, cnonce="${cnonce}", response="${response}"`;
}

/** Calls one RPC method on a Shelly Gen2+ device. */
export async function rpc(address, method, params, { password, timeout = 4000 } = {}) {
  const uri = '/rpc';
  const body = JSON.stringify({ id: 1, src: 'domus', method, ...(params && { params }) });
  const send = (headers = {}) =>
    fetch(`http://${address}${uri}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    });

  let res;
  try {
    res = await send();
    if (res.status === 401) {
      await res.arrayBuffer();
      if (!password) throw new Error('Device needs a password: set SHELLY_PASSWORD');
      const challenge = res.headers.get('www-authenticate') ?? '';
      res = await send({ authorization: digestHeader(challenge, { password, uri }) });
      if (res.status === 401) throw new Error('Device refused the password in SHELLY_PASSWORD');
    }
  } catch (err) {
    if (err.name === 'TimeoutError') throw new Error('Device did not answer');
    if (err.name === 'TypeError') throw new Error('Device cannot be reached');
    throw err;
  }
  if (!res.ok) throw new Error(`Device answered with HTTP ${res.status}`);
  const reply = await res.json();
  if (reply.error) throw new Error(`Device rejected ${method}: ${reply.error.message}`);
  return reply.result;
}
