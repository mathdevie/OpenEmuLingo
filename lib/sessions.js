// Pairing sessions for the second screen (/panel), synced with Server-Sent Events.
//
//   main tab  --POST /api/session-->  gets a short code (e.g. "K7QM")
//   main tab  --GET  /api/session/K7QM/events?role=main   (or /api/events?code=K7QM&role=main)
//   panel     --GET  /api/session/K7QM/events?role=panel  (or /api/events?code=K7QM&role=panel)
//   panel     --GET  /api/session/K7QM                    (state snapshot + latest eventId)
//   main tab  --POST /api/publish  {code, state}          -> broadcast "state" with monotonic id: to panels
//   panel     --POST /api/command  {code, action}         -> broadcast "command" to main tabs
//
// No dependencies; everything lives in memory and disappears when the server stops.
const crypto = require("crypto");

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L: easy to type on a handheld
const CODE_LENGTH = 4;
const CODE_RE = new RegExp("^[" + CODE_ALPHABET + "]{" + CODE_LENGTH + "}$");
const ROLES = ["main", "panel"];
const COMMANDS = ["translate", "reveal", "originalFirst", "retry", "check", "replay", "saveWord", "correctWord", "removeWord", "ping"];
const DEFAULT_HEARTBEAT_MS = 15000;

const normalizeCode = (c) => String(c || "").trim().toUpperCase().replace(/[\s-]/g, "");
const isValidCode = (c) => CODE_RE.test(normalizeCode(c));

function parseHeartbeatMs(raw, def = DEFAULT_HEARTBEAT_MS) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return def;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : def;
}

function randomCode(rand = Math.random) {
  let s = "";
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

class Sessions {
  constructor({ maxSessions = 100, idleMs = 24 * 3600e3, heartbeatMs = DEFAULT_HEARTBEAT_MS, bootId, now = Date.now, rand = Math.random } = {}) {
    this.map = new Map(); // code -> { code, state, stateId, seq, clients:Set<{res, role, timer}>, touched }
    this.maxSessions = maxSessions;
    this.idleMs = idleMs;
    this.heartbeatMs = parseHeartbeatMs(heartbeatMs, DEFAULT_HEARTBEAT_MS);
    this.bootId = String(bootId || crypto.randomBytes(4).toString("hex"));
    this.now = now;
    this.rand = rand;
  }

  // Reuses the code the main tab remembers (so a bookmarked /panel URL survives a server restart),
  // or creates a fresh one.
  create(preferred) {
    this.prune();
    const want = normalizeCode(preferred);
    if (isValidCode(want)) {
      const existing = this.map.get(want);
      if (existing) { existing.touched = this.now(); return existing; }
      return this.add(want);
    }
    let code;
    do code = randomCode(this.rand); while (this.map.has(code));
    return this.add(code);
  }

  add(code) {
    if (this.map.size >= this.maxSessions) {
      // drop the oldest session that has nobody connected
      const idle = [...this.map.values()].filter((s) => !s.clients.size).sort((a, b) => a.touched - b.touched)[0];
      if (!idle) throw Object.assign(new Error("too many pairing sessions"), { status: 503 });
      this.map.delete(idle.code);
    }
    const s = { code, state: null, stateId: "", seq: 0, clients: new Set(), touched: this.now() };
    this.map.set(code, s);
    return s;
  }

  get(code) {
    this.prune();
    return this.map.get(normalizeCode(code)) || null;
  }

  snapshot(code) {
    const s = this.get(code);
    if (!s) return null;
    return { code: s.code, presence: this.presence(s), hasState: !!s.state, eventId: s.stateId, state: s.state };
  }

  prune() {
    const t = this.now();
    for (const s of this.map.values()) if (!s.clients.size && t - s.touched > this.idleMs) this.map.delete(s.code);
  }

  presence(s) {
    const out = { main: 0, panel: 0 };
    for (const c of s.clients) out[c.role]++;
    return out;
  }

  activeTimerCount() {
    let n = 0;
    for (const s of this.map.values()) for (const c of s.clients) if (c.timer) n++;
    return n;
  }

  // Opens an SSE stream on `res` (a Node http.ServerResponse or anything with writeHead/write/on).
  attach(code, role, req, res, { lastEventId } = {}) {
    const s = this.get(code);
    if (!s) throw Object.assign(new Error("unknown pairing code"), { status: 404, code: "bad_code" });
    if (!ROLES.includes(role)) throw Object.assign(new Error("role must be main or panel"), { status: 400 });
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 2000\n\n");
    const client = { res, role, timer: null };
    if (this.heartbeatMs > 0) {
      client.timer = setInterval(() => {
        try { res.write(": ping\n\n"); } catch {}
      }, this.heartbeatMs);
      if (client.timer.unref) client.timer.unref();
    }
    s.clients.add(client);
    s.touched = this.now();

    const hdrLast = req && req.headers && req.headers["last-event-id"];
    const rawLast = (hdrLast !== undefined && String(hdrLast).trim() !== "") ? hdrLast : lastEventId;
    const lastId = String(rawLast || "").trim();
    // Deliver latest state unless the panel already acknowledges this exact boot-scoped stateId.
    if (role === "panel" && s.state && (!lastId || lastId !== s.stateId)) {
      send(res, "state", s.state, s.stateId);
    }
    this.broadcast(s, null, "presence", this.presence(s));

    const bye = () => {
      if (client.timer) { clearInterval(client.timer); client.timer = null; }
      if (!s.clients.delete(client)) return;
      s.touched = this.now();
      this.broadcast(s, null, "presence", this.presence(s));
    };
    req.on("close", bye);
    res.on("close", bye);
    return client;
  }

  broadcast(s, role, event, data, id) {
    let n = 0;
    for (const c of s.clients) {
      if (role && c.role !== role) continue;
      send(c.res, event, data, id);
      n++;
    }
    return n;
  }

  publish(code, state) {
    const s = this.get(code);
    if (!s) throw Object.assign(new Error("unknown pairing code"), { status: 404, code: "bad_code" });
    s.seq += 1;
    s.stateId = `${this.bootId}-${s.seq}`;
    const wire = { ...state, at: this.now() };
    s.state = (wire.vocab === undefined && s.state && Array.isArray(s.state.vocab))
      ? { ...wire, vocab: s.state.vocab }
      : wire;
    s.touched = this.now();
    return this.broadcast(s, "panel", "state", wire, s.stateId);
  }

  command(code, action, data) {
    const s = this.get(code);
    if (!s) throw Object.assign(new Error("unknown pairing code"), { status: 404, code: "bad_code" });
    if (!COMMANDS.includes(action)) throw Object.assign(new Error("unknown action"), { status: 400 });
    s.touched = this.now();
    const n = this.broadcast(s, "main", "command", { action, data: data ?? null, at: this.now() });
    if (!n) throw Object.assign(new Error("The main screen is not connected. Open OpenEmuLingo on the top screen first."), { status: 409, code: "main_offline" });
    return n;
  }

  close() {
    for (const s of this.map.values()) {
      for (const c of s.clients) {
        if (c.timer) { clearInterval(c.timer); c.timer = null; }
        try { c.res.end(); } catch {}
      }
      s.clients.clear();
    }
    this.map.clear();
  }
}

function send(res, event, data, id) {
  const prefix = id ? "id: " + id + "\n" : "";
  try { res.write(prefix + "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n"); } catch {}
}

module.exports = { Sessions, isValidCode, normalizeCode, randomCode, parseHeartbeatMs, DEFAULT_HEARTBEAT_MS, CODE_ALPHABET, CODE_LENGTH, COMMANDS };
