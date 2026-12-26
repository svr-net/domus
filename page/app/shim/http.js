// Lets the real server code answer the page's own requests, without a network.
let handler;
export default { createServer: (fn) => { handler = fn; return {}; } };

function call(url, { method = 'GET', headers = {}, body } = {}, onWrite = () => {}) {
  return new Promise((resolve) => {
    const req = { url, method, headers, async *[Symbol.asyncIterator]() { if (body) yield body; } };
    let status = 200;
    handler(req, {
      setHeader() {},
      writeHead(code) { status = code; this.headersSent = true; },
      write: onWrite,
      end: (text) => resolve({ status, ok: status < 400, json: async () => JSON.parse(text) }),
      on() {},
    });
  });
}

export function install() {
  globalThis.confirm = () => true; // the page's frame blocks this dialog, and nothing here needs saving
  globalThis.fetch = (url, options) => call(url, options);
  globalThis.EventSource = class {
    constructor(url) {
      queueMicrotask(() => {
        this.onopen?.();
        call(url, {}, (text) => { if (text.startsWith('data: ')) this.onmessage?.({ data: text.slice(6) }); });
      });
    }
    addEventListener(name, fn) { this[`on${name}`] = fn; }
    close() {}
  };
}
