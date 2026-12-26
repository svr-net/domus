export class EventEmitter {
  #on = {};
  setMaxListeners() {}
  on(name, fn) { (this.#on[name] ??= new Set()).add(fn); }
  off(name, fn) { this.#on[name]?.delete(fn); }
  emit(name, ...args) { for (const fn of this.#on[name] ?? []) fn(...args); }
}
