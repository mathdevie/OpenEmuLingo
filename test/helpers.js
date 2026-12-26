// Shared helpers for the node --test suite (no dependencies).
const http = require("http");
const { createApp } = require("../server");

async function startApp(opts = {}) {
  const env = { TTS_CACHE_DIR: "", DICTIONARY_DIR: "", ...(opts.env || {}) };
  const app = createApp({ log: { error() {} }, networkInterfaces: () => ({ en0: [{ family: "IPv4", address: "192.168.1.50", internal: false }], lo0: [{ family: "IPv4", address: "127.0.0.1", internal: true }] }), ...opts, env });
  await app.listen(0, "127.0.0.1");
  const base = "http://127.0.0.1:" + app.server.address().port;
  return { app, base, close: () => app.close() };
}

async function postJSON(base, path, body, headers = {}) {
  const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}

// Minimal SSE client: collects {event, data, id} and comment pings, letting tests wait for an event.
function sse(url, headers = {}) {
  const events = [];
  const waiters = [];
  let req;
  const ready = new Promise((resolve, reject) => {
    req = http.get(url, { headers }, (res) => {
      if (res.statusCode !== 200) {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => reject(Object.assign(new Error("SSE " + res.statusCode + " " + body), { status: res.statusCode })));
        return;
      }
      resolve(res);
      let buf = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          let event = "message";
          let data = "";
          let id = null;
          let comment = null;
          for (const line of block.split("\n")) {
            if (line.startsWith(":")) comment = line.slice(1).trim();
            else if (line.startsWith("id: ")) id = line.slice(4).trim();
            else if (line.startsWith("event: ")) event = line.slice(7);
            else if (line.startsWith("data: ")) data += line.slice(6);
          }
          let ev = null;
          if (data) ev = { event, data: JSON.parse(data), id };
          else if (comment !== null) ev = { event: "comment", data: comment, id: null };
          if (!ev) continue;
          events.push(ev);
          for (const w of [...waiters]) if (w.match(ev)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(ev); }
        }
      });
    });
    req.on("error", reject);
  });
  function next(event, pred = () => true, ms = 2000) {
    const hit = events.find((e) => e.event === event && pred(e.data) && !e.taken);
    if (hit) { hit.taken = true; return Promise.resolve(hit); }
    return new Promise((resolve, reject) => {
      const w = { match: (e) => e.event === event && pred(e.data) && (e.taken = true), resolve };
      waiters.push(w);
      setTimeout(() => reject(new Error("timeout waiting for SSE event " + event)), ms).unref();
    });
  }
  return { ready, events, next, close: () => req.destroy() };
}

// Fake fetch: records calls and answers with the function's result.
function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const call = { url: String(url), init, body: init.body ? JSON.parse(init.body) : null };
    calls.push(call);
    const out = await handler(call);
    const status = out.status || 200;
    const body = out.json !== undefined ? JSON.stringify(out.json) : out.text || "";
    return new Response(body, { status, headers: { "Content-Type": "application/json" } });
  };
  fn.calls = calls;
  return fn;
}

module.exports = { startApp, postJSON, sse, fakeFetch };
