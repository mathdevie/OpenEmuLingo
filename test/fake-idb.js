// A small IndexedDB for tests: transactions one after another, rollback, a size limit, and a tab that closes at any step.
class Disk {
  constructor() { this.dbs = new Map(); this.quota = Infinity; }
  // One tab. After "closeAt" steps it is closed: no callback runs any more and an open transaction is lost.
  tab({ closeAt = Infinity } = {}) {
    const disk = this;
    const tab = { steps: 0, closed: false, open };
    let wake;
    tab.gone = new Promise((resolve) => { wake = resolve; });
    const step = (fn) => setImmediate(() => {
      if (tab.closed) return;
      if (++tab.steps > closeAt) { tab.closed = true; return wake(); }
      fn();
    });

    function open(name) {
      const r = {};
      step(() => {
        const found = disk.dbs.get(name);
        const make = new Map(found?.stores);
        r.result = database(name);
        if (found) return r.onsuccess?.();
        let aborted = false;
        r.transaction = { abort() { aborted = true; } };
        r.result.createObjectStore = (s) => { make.set(s, new Map()); return store(make.get(s), (fn) => fn()); };
        r.onupgradeneeded?.();
        step(() => {
          if (aborted) { r.error = new Error("AbortError"); return r.onerror?.(); }
          disk.dbs.set(name, { stores: make, last: Promise.resolve() });
          r.onsuccess?.();
        });
      });
      return r;
    }

    const store = (map, run) => {
      const op = (fn) => run(() => fn());
      const copy = (v) => structuredClone(v);
      return {
        get: (k) => op(() => copy(map.get(k))), getAll: () => op(() => [...map.keys()].sort().map((k) => copy(map.get(k)))),
        getAllKeys: () => op(() => [...map.keys()].sort()),
        put: (v, k) => { const value = copy(v); return op(() => { map.set(k, value); }); },
        delete: (k) => op(() => { map.delete(k); }), clear: () => op(() => { map.clear(); }),
      };
    };

    const database = (name) => ({
      close() {},
      transaction(names, mode = "readonly") {
        const db = disk.dbs.get(name);
        const tx = { error: null };
        const queue = [];
        let state = "waiting", end;
        const work = new Map();
        const before = db.last;
        db.last = Promise.race([new Promise((resolve) => { end = resolve; }), tab.gone]);
        const finish = (kind) => { state = kind; end(); step(() => tx[kind === "done" ? "oncomplete" : "onabort"]?.()); };
        const next = () => {
          if (state !== "running") return;
          if (!queue.length) { // nothing more to do: commit
            if (mode === "readwrite") for (const [s, map] of work) db.stores.set(s, map);
            return finish("done");
          }
          const { fn, r } = queue.shift();
          step(() => {
            if (state !== "running") return;
            r.result = fn();
            const size = () => [...disk.dbs.values()].flatMap((d) => [...d.stores]).reduce((n, [s, map]) => n + weigh(work.get(s) || map), 0);
            if (mode === "readwrite" && disk.quota < Infinity && size() > disk.quota) {
              tx.error = r.error = Object.assign(new Error("full"), { name: "QuotaExceededError" });
              r.onerror?.({ target: r });
              return finish("aborted");
            }
            r.onsuccess?.({ target: r });
            next();
          });
        };
        tx.abort = () => { if (state !== "running") throw new Error("not running"); finish("aborted"); };
        tx.objectStore = (s) => ({
          ...Object.fromEntries(["get", "getAll", "getAllKeys", "put", "delete", "clear"].map((m) => [m, (...args) => {
            const r = {};
            if (state === "done" || state === "aborted") throw new Error("TransactionInactiveError");
            if (/put|delete|clear/.test(m) && mode !== "readwrite") throw new Error("ReadOnlyError");
            const held = m === "put" ? [structuredClone(args[0]), args[1]] : args;
            queue.push({ r, fn: () => {
              if (!work.has(s)) work.set(s, new Map(db.stores.get(s)));
              let out;
              store(work.get(s), (fn) => { out = fn(); })[m](...held);
              return out;
            } });
            return r;
          }])),
        });
        before.then(() => step(() => { state = "running"; next(); }));
        return tx;
      },
    });
    return tab;
  }
  dump(name, store) { return Object.fromEntries(this.dbs.get(name)?.stores.get(store) || []); }
}
const weigh = (map) => [...map.values()].reduce((n, v) => n + (v?.data?.length || 0) + (v?.state?.state ? 600000 : 0), 0);

// localStorage for one origin
function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null, setItem(k, v) { map.set(k, String(v)); }, removeItem(k) { map.delete(k); },
    all: () => Object.fromEntries(map),
  };
}
// The channel between the tabs of one browser.
function makeChannels() {
  const all = new Set();
  return () => {
    const c = { postMessage(data) { for (const o of all) if (o !== c && !o.asleep) setImmediate(() => o.onmessage?.({ data })); } };
    all.add(c);
    return c;
  };
}
module.exports = { Disk, makeStorage, makeChannels };
