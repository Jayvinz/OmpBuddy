const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const protocol = require("../out/debug/electron/remote/protocol.js");
const normalize = require("../out/debug/electron/remote/normalize.js");
const formParser = require("../out/debug/electron/remote/html-form.js");
const { workspacePathKey } = require("../out/debug/electron/store.js");

const NOW = 1_800_000_000_000;

function makeOffer(overrides = {}) {
  return protocol.createPairingOffer({
    relay: "wss://relay.example.com",
    room: protocol.base64urlEncode(Buffer.alloc(32, 1)),
    desktopKey: Buffer.alloc(32, 2),
    pairSecret: Buffer.alloc(32, 3),
    name: "DESKTOP-XYZ",
    now: NOW,
    expiresAt: NOW + protocol.PAIRING_TTL_MS,
    ...overrides,
  });
}

test("pairing URL roundtrips and validates offer fields", () => {
  const { url, code, offer } = makeOffer();
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  assert.equal(offer.desktopKey, Buffer.alloc(32, 2).toString("base64"));
  assert.equal(offer.pairSecret, protocol.base64urlEncode(Buffer.alloc(32, 3)));
  const parsed = protocol.parsePairingUrl(url, NOW);
  assert.deepEqual(parsed, offer);
  assert.equal(protocol.encodePairingUrl(parsed), url);
  assert.ok(protocol.isBase64UrlToken(offer.room, 32));
  assert.equal(protocol.isBase64UrlToken(offer.room, 31), false);
  assert.equal(protocol.isBase64UrlToken(`${offer.room}A`, 32), false);
});

test("pairing offer validation rejects invalid fields", () => {
  const base = makeOffer().offer;
  const bad = [
    { ...base, relay: "https://relay.example.com" },
    { ...base, relay: "ws://evil.example.com" },
    { ...base, room: protocol.base64urlEncode(Buffer.alloc(31)) },
    { ...base, pairSecret: "not-a-token" },
    { ...base, desktopKey: "bad!" },
    { ...base, expiresAt: NOW - 1 },
    { ...base, expiresAt: NOW + protocol.PAIRING_TTL_MS + 31_000 },
    { ...base, proto: 2 },
    { ...base, v: 2 },
    { ...base, name: "" },
    { ...base, name: "x".repeat(65) },
  ];
  for (const offer of bad) {
    assert.throws(() => protocol.validatePairingOffer(offer, NOW), protocol.RemoteProtocolError);
  }
  assert.doesNotThrow(() => protocol.validatePairingOffer({ ...base, relay: "ws://localhost:8787" }, NOW));
  assert.doesNotThrow(() => protocol.validatePairingOffer({ ...base, relay: "ws://10.0.2.2:8787" }, NOW));
  assert.doesNotThrow(() => protocol.validatePairingOffer({ ...base, relay: "ws://127.0.0.1:8787" }, NOW));
  assert.throws(() => protocol.parsePairingUrl("https://example.com", NOW));
  assert.throws(() => protocol.parsePairingUrl("ompbuddy://pair?code=***", NOW));
  assert.throws(() => protocol.parsePairingUrl(makeOffer().url, NOW + protocol.PAIRING_TTL_MS + 1));
});

test("workspaceIdFor matches store.workspacePathKey semantics", () => {
  const values = [path.resolve("tmp", "Project"), `${path.resolve("tmp", "Project")}${path.sep}`, "relative/Path"];
  for (const value of values) {
    const expected = require("node:crypto")
      .createHash("sha256")
      .update(workspacePathKey(value))
      .digest()
      .subarray(0, 12)
      .toString("base64url");
    assert.equal(protocol.workspaceIdFor(value), expected, value);
    assert.equal(protocol.workspaceIdFor(value).length, 16);
  }
  assert.equal(protocol.workspaceIdFor("relative/Path"), protocol.workspaceIdFor("relative/Path/"));
  assert.equal(
    protocol.workspaceIdFor("C:\\Users\\Test\\Proj"),
    process.platform === "win32" ? protocol.workspaceIdFor("c:/users/test/proj/") : protocol.workspaceIdFor("C:/Users/Test/Proj"),
  );
});

test("deviceIdFor and sessionKey are stable", () => {
  const pub = Buffer.alloc(32, 7);
  const expected = require("node:crypto").createHash("sha256").update(pub).digest().subarray(0, 16).toString("base64url");
  assert.equal(protocol.deviceIdFor(pub), expected);
  assert.equal(protocol.deviceIdFor(pub).length, 22);
  assert.equal(protocol.deviceIdFor(Buffer.alloc(32, 8)) !== protocol.deviceIdFor(pub), true);
  assert.equal(protocol.sessionKey("wsid", "sid"), "wsid:sid");
});

test("envelope parsing validates shapes", () => {
  const req = protocol.parseEnvelope(Buffer.from(JSON.stringify({ v: 1, kind: "req", id: "c-1", method: "ping", params: {} })));
  assert.equal(req.kind, "req");
  assert.equal(req.id, "c-1");
  const parse = (value) => protocol.parseEnvelope(JSON.stringify(value));
  const res = parse({ v: 1, kind: "res", id: "c-1", error: { code: "NOT_FOUND", message: "nope" } });
  assert.equal(res.error.code, "NOT_FOUND");
  const evt = parse({ v: 1, kind: "evt", event: "server.ready", data: { proto: 1 } });
  assert.equal(evt.event, "server.ready");
  const chunk = parse({ v: 1, kind: "chunk", chunkId: "ch", index: 0, count: 1, data: Buffer.from("x").toString("base64") });
  assert.equal(chunk.kind, "chunk");
  const invalid = [
    "{",
    { v: 2, kind: "req", id: "a", method: "ping", params: {} },
    { v: 1, kind: "wat" },
    { v: 1, kind: "req", id: "", method: "ping", params: {} },
    { v: 1, kind: "req", id: "a", method: "ping", params: [] },
    { v: 1, kind: "res", id: "a", error: { code: "WAT", message: "x" } },
    { v: 1, kind: "evt", event: "" },
    { v: 1, kind: "evt", event: "x", seq: -1 },
    { v: 1, kind: "chunk", chunkId: "c", index: 2, count: 2, data: "eA==" },
    { v: 1, kind: "chunk", chunkId: "c", index: 0, count: 0, data: "eA==" },
    { v: 1, kind: "chunk", chunkId: "c", index: 0, count: 1, data: "!!!" },
  ];
  for (const raw of invalid) {
    assert.throws(() => (typeof raw === "string" ? protocol.parseEnvelope(raw) : parse(raw)), protocol.RemoteProtocolError);
  }
  assert.equal(protocol.encodeEnvelope({ v: 1, kind: "req", id: "c-2", method: "ping", params: {} }).includes("c-2"), true);
});

test("method whitelist and params validation", () => {
  for (const method of protocol.REMOTE_METHODS) assert.equal(typeof method, "string");
  assert.equal(protocol.validateRequestMethod("ping", {}).method, "ping");
  assert.equal(protocol.validateRequestMethod("sessions.list", {}).method, "sessions.list");
  assert.equal(
    protocol.validateRequestMethod("session.history", { sessionId: "s", workspaceId: "w" }).params.limit,
    undefined,
  );
  assert.equal(
    protocol.validateRequestMethod("session.history", { sessionId: "s", workspaceId: "w", beforeIndex: 2, limit: 50 }).params.limit,
    50,
  );
  assert.deepEqual(
    protocol.validateRequestMethod("session.send", { sessionId: "s", workspaceId: "w", text: "  hi  " }).params,
    { sessionId: "s", workspaceId: "w", text: "hi", mode: "prompt" },
  );
  assert.equal(
    protocol.validateRequestMethod("ui.respond", {
      workspaceId: "w",
      requestId: "r",
      response: { value: "x", confirmed: true },
    }).params.response.value,
    "x",
  );
  assert.deepEqual(
    protocol.validateRequestMethod("session.queue.remove", {
      sessionId: "s",
      workspaceId: "w",
      queue: "followUp",
      message: "  queued  ",
    }).params,
    { sessionId: "s", workspaceId: "w", queue: "followUp", message: "queued" },
  );
  assert.deepEqual(
    protocol.validateRequestMethod("session.queue.promote", {
      sessionId: "s",
      workspaceId: "w",
      message: "  queued  ",
    }).params,
    { sessionId: "s", workspaceId: "w", message: "queued" },
  );
  assert.deepEqual(
    protocol.validateRequestMethod("session.presentation.dismiss", {
      sessionId: "s",
      workspaceId: "w",
      kind: "openUrl",
      id: "  o1  ",
    }).params,
    { sessionId: "s", workspaceId: "w", kind: "openUrl", id: "o1" },
  );
  assert.deepEqual(
    protocol.validateRequestMethod("automations.list", {}).params,
    {},
  );
  assert.deepEqual(
    protocol.validateRequestMethod("automations.runs", {
      automationId: "  auto1  ",
      before: 20,
      limit: 50,
    }).params,
    { automationId: "auto1", before: 20, limit: 50 },
  );
  assert.deepEqual(
    protocol.validateRequestMethod("automations.setStatus", { id: " auto1 ", status: "paused" }).params,
    { id: "auto1", status: "paused" },
  );
  assert.deepEqual(
    protocol.validateRequestMethod("automations.runNow", { id: " auto1 " }).params,
    { id: "auto1" },
  );
  assert.deepEqual(
    protocol.validateRequestMethod("automations.cancelRun", { runId: " run1 " }).params,
    { runId: "run1" },
  );
  assert.deepEqual(
    protocol.validateRequestMethod("automations.ui.respond", {
      runId: "run1",
      requestId: " req1 ",
      response: { confirmed: true },
    }).params,
    { runId: "run1", requestId: "req1", response: { confirmed: true } },
  );
  const bad = [
    ["unknown.method", {}],
    ["session.open", { sessionId: "s" }],
    ["session.history", { sessionId: "s", workspaceId: "w", limit: 51 }],
    ["session.history", { sessionId: "s", workspaceId: "w", beforeIndex: -1 }],
    ["session.send", { sessionId: "s", workspaceId: "w", text: "   " }],
    ["session.send", { sessionId: "s", workspaceId: "w", text: "x".repeat(20001) }],
    ["session.send", { sessionId: "s", workspaceId: "w", text: "x", mode: "bogus" }],
    ["session.new", { workspaceId: "w", title: "x".repeat(201) }],
    ["ui.respond", { workspaceId: "w", requestId: "r", response: { evil: true } }],
    ["ui.respond", { workspaceId: "w", requestId: "r", response: "nope" }],
    ["session.resume", { sessionId: "s", workspaceId: "w", lastSeq: -1 }],
    ["session.resume", { sessionId: "s", workspaceId: "w", lastSeq: 1.5 }],
    ["session.queue.remove", { sessionId: "s", workspaceId: "w", queue: "bad", message: "x" }],
    ["session.queue.remove", { sessionId: "s", workspaceId: "w", queue: "steering", message: "   " }],
    ["session.queue.remove", { sessionId: "s", workspaceId: "w", queue: "steering", message: "x".repeat(20001) }],
    ["session.queue.promote", { sessionId: "s", workspaceId: "w", message: "   " }],
    ["session.queue.promote", { sessionId: "s", workspaceId: "w", message: "x".repeat(20001) }],
    ["session.queue.promote", { sessionId: "s", workspaceId: "w" }],
    ["session.presentation.dismiss", { sessionId: "s", workspaceId: "w", kind: "bad", id: "x" }],
    ["session.presentation.dismiss", { sessionId: "s", workspaceId: "w", kind: "openUrl", id: "   " }],
    ["session.presentation.dismiss", { sessionId: "s", workspaceId: "w", kind: "openUrl" }],
    ["automations.runs", {}],
    ["automations.runs", { automationId: "a", before: -1 }],
    ["automations.runs", { automationId: "a", limit: 0 }],
    ["automations.runs", { automationId: "a", limit: 51 }],
    ["automations.setStatus", { id: "a", status: "done" }],
    ["automations.setStatus", { id: "   ", status: "active" }],
    ["automations.runNow", { id: "x".repeat(201) }],
    ["automations.cancelRun", {}],
    ["automations.ui.respond", { runId: "r", requestId: "q", response: { evil: true } }],
    ["automations.ui.respond", { runId: "r", requestId: "q", response: "nope" }],
    ["automations.ui.respond", { runId: "r", response: {} }],
  ];
  for (const [method, params] of bad) {
    assert.throws(() => protocol.validateRequestMethod(method, params), protocol.RemoteProtocolError, method);
  }
});

test("chunking splits large messages and reassembles in order", () => {
  const small = { v: 1, kind: "evt", event: "x", data: { text: "hello" } };
  assert.equal(protocol.encodeApplicationMessage(small).length, 1);
  const large = { v: 1, kind: "chunked", payload: "x".repeat(120 * 1024) };
  const chunks = protocol.encodeApplicationMessage(large);
  assert.ok(chunks.length >= 3);
  const envelopes = chunks.map((buf) => protocol.parseEnvelope(buf));
  for (const buf of chunks) assert.ok(buf.length < 64 * 1024);
  for (const env of envelopes) {
    assert.equal(env.kind, "chunk");
    assert.equal(env.count, chunks.length);
  }
  const assembler = new protocol.ChunkAssembler(() => 1000);
  const shuffled = [...envelopes].reverse();
  let full = null;
  for (let i = 0; i < shuffled.length; i += 1) {
    const out = assembler.push(shuffled[i]);
    if (i < shuffled.length - 1) assert.equal(out, null);
    else full = out;
  }
  assert.deepEqual(JSON.parse(full.toString("utf8")), large);
  assert.throws(
    () =>
      protocol.encodeApplicationMessage({
        v: 1,
        kind: "evt",
        event: "x",
        data: { text: "x".repeat(protocol.MAX_CHUNK_TOTAL_BYTES) },
      }),
    (err) => err instanceof protocol.RemoteProtocolError && err.code === "TOO_LARGE",
  );
});

test("chunk assembler rejects duplicates, count mismatch, missing, timeout and oversize", () => {
  const chunk = (over = {}) => ({ v: 1, kind: "chunk", chunkId: "c1", index: 0, count: 2, data: Buffer.alloc(protocol.CHUNK_SIZE, 1).toString("base64"), ...over });
  let assembler = new protocol.ChunkAssembler(() => 0);
  assert.equal(assembler.push(chunk()), null);
  assert.throws(() => assembler.push(chunk()), /duplicate/);
  assembler = new protocol.ChunkAssembler(() => 0);
  assert.equal(assembler.push(chunk()), null);
  assert.throws(() => assembler.push(chunk({ index: 1, count: 3 })), /count mismatch/);
  assembler = new protocol.ChunkAssembler(() => 0);
  assert.throws(() => assembler.push(chunk({ count: 129 })));
  let now = 0;
  const timely = new protocol.ChunkAssembler(() => now);
  assert.equal(timely.push({ v: 1, kind: "chunk", chunkId: "t", index: 0, count: 2, data: "eA==" }), null);
  now = protocol.CHUNK_TIMEOUT_MS + 1;
  assert.throws(() => timely.push({ v: 1, kind: "chunk", chunkId: "t", index: 1, count: 2, data: "eQ==" }), /timed out/);
  // Total size > 2 MiB is rejected.
  const big = new protocol.ChunkAssembler(() => 0);
  const perChunk = Buffer.alloc(protocol.CHUNK_SIZE, 2);
  const count = Math.ceil(protocol.MAX_CHUNK_TOTAL_BYTES / protocol.CHUNK_SIZE) + 2;
  let threw = false;
  try {
    for (let i = 0; i < count; i += 1) {
      big.push({ v: 1, kind: "chunk", chunkId: "big", index: i, count, data: perChunk.toString("base64") });
    }
  } catch (err) {
    threw = true;
  }
  assert.equal(threw, true);
  // Missing chunk is detected only if count claims more pieces than exist; incomplete stays pending.
  const missing = new protocol.ChunkAssembler(() => 0);
  assert.equal(missing.push({ v: 1, kind: "chunk", chunkId: "m", index: 1, count: 2, data: "eA==" }), null);
  assert.equal(missing.push({ v: 1, kind: "chunk", chunkId: "m", index: 0, count: 2, data: "eQ==" }).toString(), "yx");
});

test("normalizeForRemote matches renderer normalization rules", () => {
  const raw = {
    role: "assistant",
    content: [
      { type: "text", text: "a".repeat(16001) },
      { type: "thinking", thinking: "b".repeat(16001) },
      { type: "image", data: "base64data", mimeType: "image/png" },
      { type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } },
      { type: "custom", payload: "c".repeat(5000), keep: 7 },
    ],
    timestamp: 123,
    provider: "openai",
    model: "gpt",
    stopReason: "stop",
    details: { huge: true },
    usage: { tokens: 1 },
    attribution: "x",
  };
  const msg = normalize.normalizeForRemote(raw, "live:m1", true);
  assert.equal(msg.key, "live:m1");
  assert.equal(msg.streaming, true);
  assert.equal(msg.role, "assistant");
  assert.equal(msg.content[0].text.length, 16001);
  assert.equal(msg.content[0].text.endsWith("…"), true);
  assert.equal(msg.content[1].thinking.endsWith("…"), true);
  assert.deepEqual(msg.content[2], { type: "image", omitted: true });
  assert.deepEqual(msg.content[3], { type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } });
  assert.equal(msg.content[4].payload.length, 4001);
  assert.equal(msg.details, undefined);
  assert.equal(msg.usage, undefined);
  assert.equal(msg.attribution, undefined);
  assert.equal(normalize.normalizeForRemote({ role: "toolResult", toolCallId: "t1", toolName: "bash", isError: true, content: [{ type: "text", text: "out" }] }, "hist:1").content[0].type, "toolResult");
  assert.deepEqual(
    { ...normalize.normalizeForRemote({ role: "toolResult", toolCallId: "t1", toolName: "bash", isError: true, content: [{ type: "text", text: "out" }] }, "hist:1").content[0] },
    { type: "toolResult", toolCallId: "t1", toolName: "bash", text: "out", isError: true },
  );
  assert.equal(normalize.normalizeForRemote({ content: [] }, "k"), null);
  assert.equal(normalize.deriveTitle("/cmd @file some long prompt that exceeds twenty four characters"), "some long prompt that ex…");
});

test("parseFormHtmlForRemote extracts fields, sections, hidden inputs and cards", () => {
  const html = `
    <form>
      <input type="hidden" name="token" value="abc">
      <h2>Plan</h2>
      <fieldset>
        <legend>Choose</legend>
        <label><input type="radio" name="mode" value="fast" checked> Fast</label>
        <label><input type="radio" name="mode" value="safe"> Safe</label>
      </fieldset>
      <fieldset>
        <legend>Details</legend>
        <label>Name <input name="name" required placeholder="Your name"></label>
        <label>Notes <textarea name="notes" rows="4">hello</textarea></label>
        <label>Pick <select name="color"><option value="r" selected>Red</option><option value="b">Blue</option></select></label>
        <label><input type="checkbox" name="flags" value="a" checked> A</label>
        <label><input type="checkbox" name="flags" value="b"> B</label>
      </fieldset>
      <booldeck yes="Yes" no="No"><card name="ok">Proceed?</card></booldeck>
    </form>`;
  const form = formParser.parseFormHtmlForRemote(html);
  assert.deepEqual(form.hidden, [["token", "abc"]]);
  assert.deepEqual(form.cards, [{ name: "ok", text: "Proceed?", yes: "Yes", no: "No" }]);
  assert.equal(form.sections.some((section) => section.blocks.some((block) => block.kind === "text" && block.text === "Plan" && block.heading)), true);
  assert.equal(form.sections.some((section) => section.title === "Choose"), true);
  const mode = form.fields.find((field) => field.name === "mode");
  assert.equal(mode.kind, "choice");
  assert.equal(mode.multi, false);
  assert.equal(mode.other, true);
  assert.deepEqual(mode.options.map((option) => [option.value, option.label, option.checked]), [
    ["fast", "Fast", true],
    ["safe", "Safe", false],
  ]);
  const name = form.fields.find((field) => field.name === "name");
  assert.equal(name.kind, "text");
  assert.equal(name.required, true);
  assert.equal(name.placeholder, "Your name");
  const notes = form.fields.find((field) => field.name === "notes");
  assert.equal(notes.kind, "text");
  assert.equal(notes.multiline, true);
  assert.equal(notes.rows, 4);
  assert.equal(notes.value, "hello");
  const color = form.fields.find((field) => field.name === "color");
  assert.equal(color.kind, "choice");
  assert.equal(color.select, true);
  assert.deepEqual(color.options.map((option) => [option.value, option.label, option.checked]), [
    ["r", "Red", true],
    ["b", "Blue", false],
  ]);
  const flags = form.fields.find((field) => field.name === "flags");
  assert.equal(flags.kind, "choice");
  assert.equal(flags.multi, true);
  assert.equal(flags.options.length, 2);
  assert.equal(formParser.hasFormContent(form), true);
  assert.equal(formParser.hasFormContent(formParser.parseFormHtmlForRemote("")), false);

  const big = formParser.parseFormHtmlForRemote(
    `<form><label>Notes <textarea name="notes">${"x".repeat(10000)}</textarea></label></form>`,
  );
  assert.equal(formParser.fitFormForRemote(big), null);
  const longLabel = formParser.parseFormHtmlForRemote(
    `<form><label>${"x".repeat(10000)}<input name="name" value="Ada"></label></form>`,
  );
  const fittedLabel = formParser.fitFormForRemote(longLabel);
  assert.equal(fittedLabel.fields[0].label.length, 4001);
  assert.equal(fittedLabel.fields[0].value, "Ada");
  const tooManyFields = `<form>${Array.from({ length: 200 }, (_, i) => `<label>F${i}<input name="f${i}" value="${"x".repeat(5000)}"></label>`).join("")}</form>`;
  assert.equal(formParser.fitFormForRemote(formParser.parseFormHtmlForRemote(tooManyFields)), null);
  const manySmallFields = `<form>${Array.from({ length: 201 }, (_, i) => `<input name="f${i}">`).join("")}</form>`;
  assert.equal(formParser.fitFormForRemote(formParser.parseFormHtmlForRemote(manySmallFields)), null);
  const longHidden = `<form><input type="hidden" name="token" value="${"x".repeat(5000)}"></form>`;
  assert.equal(formParser.fitFormForRemote(formParser.parseFormHtmlForRemote(longHidden)), null);
  const manyOptions = `<form><select name="pick">${Array.from({ length: 201 }, (_, i) => `<option value="v${i}">V${i}</option>`).join("")}</select></form>`;
  assert.equal(formParser.fitFormForRemote(formParser.parseFormHtmlForRemote(manyOptions)), null);
});

test("parseUiRequestForRemote filters methods and truncates fields", () => {
  const base = { id: "r1", method: "select", title: "Pick", options: ["a", "b"], raw: { hidden: 1 }, questions: Array.from({ length: 12 }, (_, i) => ({ id: `q${i}` })), html: "x".repeat(9000) };
  const req = normalize.parseUiRequestForRemote(base);
  assert.equal(req.method, "select");
  assert.equal(req.raw, undefined);
  assert.equal(req.questions.length, 10);
  assert.equal(req.html.length, 8193);
  assert.equal(req.options.length, 2);
  assert.equal(normalize.parseUiRequestForRemote({ ...base, method: "setStatus" }), null);
  assert.equal(normalize.parseUiRequestForRemote({ ...base, id: 1 }), null);
  for (const method of ["select", "confirm", "input", "editor", "ask", "form"]) {
    assert.equal(normalize.parseUiRequestForRemote({ ...base, method }).method, method);
  }
});
