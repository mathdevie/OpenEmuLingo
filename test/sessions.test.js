const { test } = require("node:test");
const assert = require("node:assert/strict");
const { startApp, postJSON, sse } = require("./helpers");
const { Sessions, isValidCode, normalizeCode, randomCode, parseHeartbeatMs, DEFAULT_HEARTBEAT_MS, CODE_ALPHABET } = require("../lib/sessions");

test("pairing codes are short, unambiguous and normalized", () => {
  for (let i = 0; i < 200; i++) {
    const c = randomCode();
    assert.equal(c.length, 6);
    assert.ok(isValidCode(c), c);
    assert.ok(![..."01OIL"].some((x) => c.includes(x)));
  }
  assert.equal(normalizeCode(" k7q-m2p "), "K7QM2P");
  assert.ok(isValidCode("k7qm2p"));
  assert.ok(!isValidCode("K7QM"));
  assert.ok(!isValidCode("K0QM2P")); // 0 is not in the alphabet
  assert.ok(!CODE_ALPHABET.includes("O"));
});

test("Sessions.create reuses a remembered code and evicts idle sessions when full", () => {
  let now = 1000;
  const s = new Sessions({ maxSessions: 2, heartbeatMs: 0, now: () => now });
  const a = s.create("abcdef");
  assert.equal(a.code, "ABCDEF");
  assert.equal(s.create("ABCDEF"), a);
  now += 10;
  const b = s.create();
  assert.notEqual(b.code, "ABCDEF");
  now += 10;
  s.create("WXYZ23"); // full: the oldest idle one (ABCDEF) is dropped
  assert.equal(s.get("ABCDEF"), null);
  assert.ok(s.get("WXYZ23"));
  s.close();
});

test("main <-> panel sync over SSE: state, presence and remote translate", async () => {
  const { base, close } = await startApp();
  const streams = [];
  try {
    const { json: sess } = await postJSON(base, "/api/session", {});
    assert.ok(isValidCode(sess.code));
    assert.equal(sess.panelPath, "/panel?code=" + sess.code);

    // the panel can check a code before connecting
    assert.equal((await fetch(base + "/api/session?code=" + sess.code)).status, 200);
    const bad = await fetch(base + "/api/session?code=ZZZZ");
    assert.equal(bad.status, 404);
    await bad.text();

    const main = sse(`${base}/api/events?role=main&code=${sess.code}`);
    streams.push(main);
    await main.ready;
    await main.next("presence", (p) => p.main === 1);

    // a panel that is not connected yet will get the latest state when it joins
    const state = { entries: [{ at: 1, src: "auto", dst: "English", data: { original: "你好", translation: "Hello", regions: [] } }], cur: 0, vocab: [], status: { msg: "Done" } };
    const pub = await postJSON(base, "/api/publish", { code: sess.code, state });
    assert.equal(pub.status, 200);
    assert.equal(pub.json.delivered, 0);

    const panel = sse(`${base}/api/events?role=panel&code=${sess.code.toLowerCase()}`);
    streams.push(panel);
    await panel.ready;
    const first = await panel.next("state");
    assert.equal(first.data.entries[0].data.original, "你好");
    await main.next("presence", (p) => p.panel === 1);

    // live updates reach the panel
    await postJSON(base, "/api/publish", { code: sess.code, state: { ...state, status: { msg: "Translating…" }, busy: true } });
    const live = await panel.next("state", (s) => s.busy === true);
    assert.equal(live.data.status.msg, "Translating…");

    // the panel triggers capture+translate on the main tab
    const cmd = await postJSON(base, "/api/command", { code: sess.code, action: "translate" });
    assert.equal(cmd.status, 200);
    assert.equal(cmd.json.delivered, 1);
    const got = await main.next("command");
    assert.equal(got.data.action, "translate");

    // save a word from the panel
    await postJSON(base, "/api/command", { code: sess.code, action: "saveWord", data: { term: "你好", meaning: "hello" } });
    const save = await main.next("command", (c) => c.action === "saveWord");
    assert.equal(save.data.data.term, "你好");

    // unknown actions are rejected
    assert.equal((await postJSON(base, "/api/command", { code: sess.code, action: "rm -rf" })).status, 400);

    // main leaves -> panel sees it, and commands get 409
    main.close();
    await panel.next("presence", (p) => p.main === 0);
    const offline = await postJSON(base, "/api/command", { code: sess.code, action: "translate" });
    assert.equal(offline.status, 409);
    assert.equal(offline.json.code, "main_offline");
  } finally {
    streams.forEach((s) => s.close());
    await close();
  }
});

test("SSE with an unknown code is a 404 (the panel shows the pairing form)", async () => {
  const { base, close } = await startApp();
  try {
    const s = sse(`${base}/api/events?role=panel&code=QQQQQQ`);
    await assert.rejects(s.ready, (e) => e.status === 404);
    assert.equal((await postJSON(base, "/api/publish", { code: "QQQQQQ", state: {} })).status, 404);
    const r = await fetch(`${base}/api/events?role=spy&code=QQQQQQ`);
    assert.equal(r.status, 404); // unknown code is checked first
    await r.text();
  } finally { await close(); }
});

test("POST /api/session keeps the code the main tab remembers (bookmarked /panel URLs survive restarts)", async () => {
  const { base, close } = await startApp();
  try {
    const r = await postJSON(base, "/api/session", { code: "k7qm2p" });
    assert.equal(r.json.code, "K7QM2P");
    const again = await postJSON(base, "/api/session", { code: "K7QM2P" });
    assert.equal(again.json.code, "K7QM2P");
    const junk = await postJSON(base, "/api/session", { code: "<script>" });
    assert.ok(isValidCode(junk.json.code));
    assert.notEqual(junk.json.code, "K7QM2P");
  } finally { await close(); }
});

test("SSE heartbeat (: ping) clears timers cleanly on disconnect, boot-scoped id: + Last-Event-ID + GET /api/session/:code resync", async () => {
  const { app, base, close } = await startApp({ heartbeatMs: 25 });
  const streams = [];
  try {
    const { json: sess } = await postJSON(base, "/api/session", {});
    const code = sess.code;
    const boot = app.sessions.bootId;

    // 1) Publish two states -> monotonic boot-scoped eventIds
    const p1 = await postJSON(base, "/api/publish", { code, state: { status: { msg: "s1" } } });
    assert.equal(p1.json.eventId, `${boot}-1`);
    const p2 = await postJSON(base, "/api/publish", { code, state: { status: { msg: "s2" } } });
    assert.equal(p2.json.eventId, `${boot}-2`);

    // 2) GET /api/session/:code returns latest state snapshot + eventId; 404 for unknown
    const snapRes = await fetch(`${base}/api/session/${code}`);
    assert.equal(snapRes.status, 200);
    const snap = await snapRes.json();
    assert.equal(snap.code, code);
    assert.equal(snap.eventId, `${boot}-2`);
    assert.equal(snap.state.status.msg, "s2");
    const missing = await fetch(`${base}/api/session/ZZZZ`);
    assert.equal(missing.status, 404);
    await missing.text();

    // 3) Connect via /api/session/:code/events with stale Last-Event-ID -> receives state with id: boot-2 and : ping heartbeat
    const panel1 = sse(`${base}/api/session/${code}/events?role=panel`, { "Last-Event-ID": `${boot}-1` });
    streams.push(panel1);
    await panel1.ready;
    const evState = await panel1.next("state");
    assert.equal(evState.id, `${boot}-2`);
    assert.equal(evState.data.status.msg, "s2");
    const ping = await panel1.next("comment", (c) => c === "ping");
    assert.equal(ping.data, "ping");
    assert.equal(app.sessions.activeTimerCount(), 1);

    // 4) Reconnecting with up-to-date Last-Event-ID does NOT redundantly resend state
    const panel2 = sse(`${base}/api/session/${code}/events?role=panel`, { "Last-Event-ID": `${boot}-2` });
    streams.push(panel2);
    await panel2.ready;
    await panel2.next("presence", (p) => p.panel === 2);
    assert.equal(panel2.events.filter((e) => e.event === "state").length, 0);
    assert.equal(app.sessions.activeTimerCount(), 2);

    // 5) Publishing state 3 delivers id: boot-3 to connected panels
    const p3 = await postJSON(base, "/api/publish", { code, state: { status: { msg: "s3" } } });
    assert.equal(p3.json.eventId, `${boot}-3`);
    const ev3 = await panel2.next("state");
    assert.equal(ev3.id, `${boot}-3`);
    assert.equal(ev3.data.status.msg, "s3");

    // 6) Disconnect both -> all heartbeat timers cleared cleanly (zero dangling timers)
    panel1.close();
    panel2.close();
    for (let i = 0; i < 20 && app.sessions.activeTimerCount() > 0; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(app.sessions.activeTimerCount(), 0);
  } finally {
    streams.forEach((s) => s.close());
    await close();
  }
});

test("boot-scoped SSE event IDs differ across server restarts so Last-Event-ID never skips fresh updates (Nit #2)", async () => {
  const s1 = await startApp({ heartbeatMs: 0 });
  let boot1Id = "";
  try {
    await postJSON(s1.base, "/api/session", { code: "K7QM2P" });
    const pub = await postJSON(s1.base, "/api/publish", { code: "K7QM2P", state: { status: { msg: "before-restart" } } });
    boot1Id = pub.json.eventId;
  } finally { await s1.close(); }

  const s2 = await startApp({ heartbeatMs: 0 });
  const streams = [];
  try {
    await postJSON(s2.base, "/api/session", { code: "K7QM2P" });
    const pub2 = await postJSON(s2.base, "/api/publish", { code: "K7QM2P", state: { status: { msg: "after-restart" } } });
    assert.notEqual(pub2.json.eventId, boot1Id);

    // Client reconnects with pre-restart Last-Event-ID (seq 1 from old boot) -> MUST receive new state (seq 1 from new boot)
    const panel = sse(`${s2.base}/api/session/K7QM2P/events?role=panel`, { "Last-Event-ID": boot1Id });
    streams.push(panel);
    await panel.ready;
    const ev = await panel.next("state");
    assert.equal(ev.id, pub2.json.eventId);
    assert.equal(ev.data.status.msg, "after-restart");
  } finally {
    streams.forEach((s) => s.close());
    await s2.close();
  }
});

test("SSE_HEARTBEAT_MS falls back to default on invalid/negative values and preserves explicit 0 (Nit #3)", async () => {
  assert.equal(parseHeartbeatMs(undefined), DEFAULT_HEARTBEAT_MS);
  assert.equal(parseHeartbeatMs(""), DEFAULT_HEARTBEAT_MS);
  assert.equal(parseHeartbeatMs("abc"), DEFAULT_HEARTBEAT_MS);
  assert.equal(parseHeartbeatMs("-50"), DEFAULT_HEARTBEAT_MS);
  assert.equal(parseHeartbeatMs("0"), 0);
  assert.equal(parseHeartbeatMs(0), 0);
  assert.equal(parseHeartbeatMs("5000"), 5000);

  const sInvalid = await startApp({ env: { SSE_HEARTBEAT_MS: "abc" } });
  try { assert.equal(sInvalid.app.sessions.heartbeatMs, DEFAULT_HEARTBEAT_MS); } finally { await sInvalid.close(); }
  const sNeg = await startApp({ env: { SSE_HEARTBEAT_MS: "-100" } });
  try { assert.equal(sNeg.app.sessions.heartbeatMs, DEFAULT_HEARTBEAT_MS); } finally { await sNeg.close(); }
  const sZero = await startApp({ env: { SSE_HEARTBEAT_MS: "0" } });
  try { assert.equal(sZero.app.sessions.heartbeatMs, 0); } finally { await sZero.close(); }
});

test("lightweight SSE heartbeats omit unchanged vocab on wire while preserving full snapshot for new panels (Low #4)", async () => {
  const { base, close } = await startApp({ heartbeatMs: 0 });
  const streams = [];
  try {
    const { json: sess } = await postJSON(base, "/api/session", {});
    const code = sess.code;
    const vocab = [{ term: "岛屿", meaning: "island", screenshot: "data:image/jpeg;base64,/9j/2w==" }];

    const panel1 = sse(`${base}/api/session/${code}/events?role=panel`);
    streams.push(panel1);
    await panel1.ready;

    // 1) Initial publish includes vocab
    await postJSON(base, "/api/publish", { code, state: { status: { msg: "s1" }, vocabVer: 1, vocab } });
    const ev1 = await panel1.next("state");
    assert.equal(ev1.data.vocab.length, 1);
    assert.equal(ev1.data.vocab[0].term, "岛屿");

    // 2) Status heartbeat omits vocab -> connected panel gets lightweight wire event without vocab
    await postJSON(base, "/api/publish", { code, state: { status: { msg: "s2" }, vocabVer: 1 } });
    const ev2 = await panel1.next("state", (s) => s.status && s.status.msg === "s2");
    assert.equal("vocab" in ev2.data, false);

    // 3) GET /api/session/:code and newly joining panel still receive full preserved vocab + latest status
    const snap = await (await fetch(`${base}/api/session/${code}`)).json();
    assert.equal(snap.state.status.msg, "s2");
    assert.equal(snap.state.vocab.length, 1);
    assert.equal(snap.state.vocab[0].screenshot, vocab[0].screenshot);

    const panel2 = sse(`${base}/api/session/${code}/events?role=panel`);
    streams.push(panel2);
    await panel2.ready;
    const init2 = await panel2.next("state");
    assert.equal(init2.data.status.msg, "s2");
    assert.equal(init2.data.vocab.length, 1);
    assert.equal(init2.data.vocab[0].term, "岛屿");
  } finally {
    streams.forEach((s) => s.close());
    await close();
  }
});

test("Last-Event-ID HTTP header takes precedence over lastEventId query parameter (Nit #7)", async () => {
  const { app, base, close } = await startApp({ heartbeatMs: 0 });
  const streams = [];
  try {
    const { json: sess } = await postJSON(base, "/api/session", {});
    const code = sess.code;
    const boot = app.sessions.bootId;
    await postJSON(base, "/api/publish", { code, state: { status: { msg: "v1" } } });
    await postJSON(base, "/api/publish", { code, state: { status: { msg: "v2" } } });

    // 1) Current Last-Event-ID header overrides stale ?lastEventId= query param -> no redundant state sent
    const pCurrentHdr = sse(`${base}/api/session/${code}/events?role=panel&lastEventId=${boot}-1`, { "Last-Event-ID": `${boot}-2` });
    streams.push(pCurrentHdr);
    await pCurrentHdr.ready;
    await pCurrentHdr.next("presence", (p) => p.panel === 1);
    assert.equal(pCurrentHdr.events.filter((e) => e.event === "state").length, 0);

    // 2) Stale Last-Event-ID header overrides current ?lastEventId= query param -> latest state IS delivered
    const pStaleHdr = sse(`${base}/api/session/${code}/events?role=panel&lastEventId=${boot}-2`, { "Last-Event-ID": `${boot}-1` });
    streams.push(pStaleHdr);
    await pStaleHdr.ready;
    const ev = await pStaleHdr.next("state");
    assert.equal(ev.id, `${boot}-2`);
    assert.equal(ev.data.status.msg, "v2");
  } finally {
    streams.forEach((s) => s.close());
    await close();
  }
});
