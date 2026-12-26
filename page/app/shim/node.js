// The few Node functions that the house server still calls when it runs in a browser without files, passwords or devices.
export default {
  randomUUID: () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''),
  join: (...parts) => parts.join('/'),
  normalize: (p) => p,
  existsSync: () => false,
  isIP: (s) => (/^(\d{1,3}\.){3}\d{1,3}$/.test(s) && s.split('.').every((n) => n < 256) ? 4 : 0),
  isIPv4(s) { return this.isIP(s) === 4; },
};
