const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const noise = require("../out/debug/electron/remote/crypto.js");
const normalize = require("../out/debug/electron/remote/normalize.js");
const protocol = require("../out/debug/electron/remote/protocol.js");
const { RelayClient } = require("../out/debug/electron/remote/relay-client.js");
const { RemoteService } = require("../out/debug/electron/remote/service.js");
const { RemoteStore } = require("../out/debug/electron/remote/store.js");
const { normalizeSettings } = require("../out/debug/electron/store.js");

function frameFor(connId, payload) {
  const id = Buffer.from(connId, "ascii");
  const out = Buffer.alloc(2 + id.length + payload.length);
  out[0] = 0x01;
  out[1] = id.length;
  id.copy(out, 2);
  payload.copy(out, 2 + id.length);
  return out;
}

async function waitFor(check, timeout = 1500) {
  const started = Date.now();
  for (;;) {
    if (await check()) return;
    if (Date.now() - started > timeout) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeRelayFactory() {
  const relays = [];
  const factory = (opts) => {
    const relay = {
      opts,
      sent: [],
      started: false,
      stopped: false,
      connected: false,
      start() {
        this.started = true;
        this.connected = true;
        opts.onStatus?.("registered");
      },
      stop() {
        this.stopped = true;
        this.connected = false;
        opts.onStatus?.("disconnected");
      },
      reconfigure(patch) {
        Object.assign(opts, patch);
        this.started = true;
        this.connected = true;
        opts.onStatus?.("registered");
      },
      sendText(msg) {
        this.sent.push({ type: "text", msg });
        return true;
      },
      sendBinary(buf) {
        this.sent.push({ type: "binary", buf: Buffer.from(buf) });
        return true;
      },
      simulateOpen(connId) {
        opts.onText(JSON.stringify({ t: "open", connId }));
      },
      simulateClose(connId) {
        opts.onText(JSON.stringify({ t: "close", connId }));
      },
      simulateBinary(buf) {
        opts.onBinary(Buffer.from(buf));
      },
    };
    relays.push(relay);
    return relay;
  };
  return { factory, relays };
}

function relayTexts(relay) {
  return relay.sent.filter((item) => item.type === "text").map((item) => JSON.parse(item.msg));
}

function hasDrop(relay, connId, reason) {
  return relayTexts(relay).some((msg) => msg.t === "drop" && msg.connId === connId && (!reason || msg.reason === reason));
}

class Phone {
  constructor(env, connId, keys) {
    this.env = env;
    this.connId = connId;
    this.keys = keys;
    this.cursor = 0;
    this.transport = null;
    this.events = [];
    this.assembler = new protocol.ChunkAssembler();
  }

  async connect(payload, expectReady = true) {
    const relay = this.env.relay;
    relay.simulateOpen(this.connId);
    const initiator = noise.createInitiator(this.keys, {
      ephemeralKeys: noise.generateKeyPair(),
      payload: Buffer.from(JSON.stringify(payload), "utf8"),
    });
    relay.simulateBinary(frameFor(this.connId, initiator.msg1));
    const msg2 = this.readNextRaw();
    const m2 = initiator.processMessage2(msg2);
    this.desktopStatic = m2.remoteStatic;
    relay.simulateBinary(frameFor(this.connId, m2.msg3));
    this.transport = initiator.finalize();
    if (expectReady) {
      await waitFor(() => {
        this.pump();
        return this.events.some((e) => e.kind === "evt" && e.event === "server.ready");
      });
    }
  }

  readNextRaw() {
    const relay = this.env.relay;
    const id = Buffer.from(this.connId, "ascii");
    for (let i = this.cursor; i < relay.sent.length; i += 1) {
      const item = relay.sent[i];
      if (item.type !== "binary") continue;
      const buf = item.buf;
      if (buf.length <= 2 + id.length || buf[0] !== 0x01 || buf[1] !== id.length) continue;
      if (!buf.subarray(2, 2 + id.length).equals(id)) continue;
      this.cursor = i + 1;
      return buf.subarray(2 + id.length);
    }
    throw new Error(`no frame for ${this.connId}`);
  }

  pump() {
    const relay = this.env.relay;
    const id = Buffer.from(this.connId, "ascii");
    for (let i = this.cursor; i < relay.sent.length; i += 1) {
      const item = relay.sent[i];
      if (item.type !== "binary") continue;
      const buf = item.buf;
      if (buf.length <= 2 + id.length || buf[0] !== 0x01 || buf[1] !== id.length) continue;
      if (!buf.subarray(2, 2 + id.length).equals(id)) continue;
      this.cursor = i + 1;
      if (!this.transport) continue;
      let plain;
      try {
        plain = this.transport.decrypt(buf.subarray(2 + id.length));
      } catch {
        continue;
      }
      let envelope = protocol.parseEnvelope(plain);
      if (envelope.kind === "chunk") {
        const full = this.assembler.push(envelope);
        if (!full) continue;
        envelope = protocol.parseEnvelope(full);
      }
      this.events.push(envelope);
    }
  }

  sendEnvelope(obj) {
    const payload = Buffer.from(JSON.stringify(obj), "utf8");
    this.env.relay.simulateBinary(frameFor(this.connId, this.transport.encrypt(payload)));
  }

  async request(id, method, params) {
    this.sendEnvelope({ v: 1, kind: "req", id, method, params });
    await waitFor(() => {
      this.pump();
      return this.events.some((e) => e.kind === "res" && e.id === id);
    });
    const index = this.events.findIndex((e) => e.kind === "res" && e.id === id);
    const [res] = this.events.splice(index, 1);
    return res;
  }

  eventsOf(name) {
    this.pump();
    return this.events.filter((e) => e.kind === "evt" && e.event === name);
  }

  clear() {
    this.events = [];
  }
}

function setupEnv(t, options = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "omp-remote-test-"));
  const workspace = path.join(tmp, "workspace");
  const otherWorkspace = path.join(tmp, "other");
  const workspaceId = protocol.workspaceIdFor(workspace);
  const otherWorkspaceId = protocol.workspaceIdFor(otherWorkspace);
  const { factory, relays } = makeRelayFactory();
  const calls = { commands: [], statuses: [], renderer: [], respondUi: [], logs: [], ensured: 0 };
  const automationCalls = { setStatus: [], runNow: [], cancelRun: [], uiResponse: [] };
  const automationState = { automations: [], runs: [], pendingUi: [], busy: false };
  const runtime = {
    state: {
      sessionId: "s1",
      sessionFile: path.join(tmp, "sessions", "s1.jsonl"),
      isStreaming: false,
      model: { provider: "openai", id: "gpt-5" },
      queuedMessages: { steering: ["steer q"], followUp: ["follow q"], liveSteered: 1 },
      sessionName: "",
    },
    messages: [],
    sessions: null,
    onCommand: null,
  };
  const sessions = [
    { id: "s1", file: path.join(tmp, "sessions", "s1.jsonl"), dir: path.join(tmp, "sessions"), cwd: workspace, groupCwd: workspace, title: "", createdAt: 1, updatedAt: 100, status: "completed", mode: "chat" },
    { id: "s2", file: path.join(tmp, "sessions", "s2.jsonl"), dir: path.join(tmp, "sessions"), cwd: workspace, groupCwd: workspace, title: "Named", createdAt: 2, updatedAt: 200, status: "working", mode: "chat" },
    { id: "scli", file: path.join(tmp, "sessions", "scli.jsonl"), dir: path.join(tmp, "sessions"), cwd: workspace, groupCwd: workspace, title: "CLI", createdAt: 3, updatedAt: 150, status: "completed", mode: "cli" },
    { id: "sother", file: path.join(tmp, "sessions", "sother.jsonl"), dir: path.join(tmp, "sessions"), cwd: otherWorkspace, groupCwd: otherWorkspace, title: "Other", createdAt: 4, updatedAt: 50, status: "completed", mode: "chat" },
  ];
  runtime.sessions = sessions;
  const settings = {
    remoteEnabled: true,
    remoteRelayUrl: options.relayUrl === null ? undefined : (options.relayUrl ?? "ws://127.0.0.1:8787"),
    workspaces: [workspace],
    workspaceNames: { [workspace]: "Workspace" },
    defaultWorkspace: workspace,
  };
  const deps = {
    userDataDir: tmp,
    agentDir: path.join(tmp, "agent"),
    appVersion: "0.2.0",
    desktopName: "Test Desktop",
    getSettings: () => settings,
    listWorkspaces: () => [{ id: workspaceId, path: workspace, name: "Workspace" }],
    listSessions: async () => runtime.sessions,
    ensureKernel: async () => {
      calls.ensured += 1;
    },
    currentKernel: () => null,
    getKernelState: async () => ({ ...runtime.state }),
    sendKernelCommand: async (ws, command, timeoutMs) => {
      calls.commands.push({ ws, command, timeoutMs });
      if (runtime.onCommand) {
        const custom = await runtime.onCommand(command);
        if (custom !== undefined) return custom;
      }
      if (command.type === "get_messages") return { messages: runtime.messages };
      if (command.type === "remove_queued_message") return { removed: true };
      if (command.type === "promote_queued_message") return { promoted: true };
      if (command.type === "open_session") return {};
      if (command.type === "new_session") {
        runtime.state.sessionId = "snew";
        runtime.state.sessionFile = path.join(tmp, "sessions", "snew.jsonl");
        return {};
      }
      if (command.type === "set_session_name") {
        runtime.state.sessionName = command.name;
        return {};
      }
      if (command.type === "get_state") return { ...runtime.state };
      return { ok: true };
    },
    respondUi: (ws, response) => calls.respondUi.push({ ws, response }),
    automations: {
      snapshot: () => ({
        automations: automationState.automations.map((item) => structuredClone(item)),
        runs: automationState.runs.map((item) => structuredClone(item)),
        pendingUi: automationState.pendingUi.map((item) => structuredClone(item)),
      }),
      setStatus: (id, status) => {
        automationCalls.setStatus.push({ id, status });
        const item = automationState.automations.find((entry) => entry.id === id);
        if (!item) throw new Error("自动化不存在或已删除");
        if (item.status === "done") throw new Error("单次任务已完成，无法更改状态");
        item.status = status;
        return structuredClone(item);
      },
      runNow: (id) => {
        automationCalls.runNow.push({ id });
        const item = automationState.automations.find((entry) => entry.id === id);
        if (!item) throw new Error("自动化不存在或已删除");
        if (automationState.busy) throw new Error("该自动化正在运行中，请等待当前运行结束");
        const run = {
          id: `run-new-${automationState.runs.length + 1}`,
          automationId: id,
          trigger: "manual",
          scheduledFor: 500,
          status: "pending",
          createdAt: 500,
        };
        automationState.runs.push(run);
        return structuredClone(run);
      },
      cancelRun: async (runId) => {
        automationCalls.cancelRun.push({ runId });
        const run = automationState.runs.find((entry) => entry.id === runId);
        if (!run) throw new Error("运行记录不存在");
        if (!["completed", "failed", "skipped", "aborted"].includes(run.status)) run.status = "aborted";
        return structuredClone(run);
      },
      uiResponse: (runId, response) => {
        automationCalls.uiResponse.push({ runId, response: structuredClone(response) });
        const index = automationState.pendingUi.findIndex(
          (item) => item.runId === runId && item.requestId === response.id,
        );
        if (index < 0) throw new Error("审批请求已失效或已处理");
        automationState.pendingUi.splice(index, 1);
      },
    },
    getSessionStatus: () => undefined,
    setSessionStatus: (id, status, reason) => calls.statuses.push({ id, status, reason }),
    notifyRenderer: (channel, payload) => calls.renderer.push({ channel, payload }),
    log: (message) => calls.logs.push(message),
  };
  const service = new RemoteService(deps, {
    relayFactory: factory,
    qrcodeToDataURL: async (text) => `data:image/png;base64,${Buffer.from(text).toString("base64")}`,
    coalesceMs: options.coalesceMs ?? 20,
    sessionsChangedThrottleMs: options.sessionsChangedThrottleMs ?? 0,
    pairingTtlMs: options.pairingTtlMs,
    streamCleanupDelayMs: options.streamCleanupDelayMs,
    now: options.now,
    officialRegistrationKey: options.officialRegistrationKey ?? "",
  });
  service.start();
  const relay = relays[relays.length - 1];
  const env = {
    tmp,
    workspace,
    otherWorkspace,
    workspaceId,
    otherWorkspaceId,
    deps,
    settings,
    service,
    relay,
    relays,
    calls,
    automation: automationState,
    automationCalls,
    runtime,
    now: options.now ?? Date.now,
  };
  t.after(() => {
    try {
      service.stop();
    } catch {
      /* already stopped */
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  return env;
}

async function createOffer(env) {
  const pairing = await env.service.createPairing();
  const offer = protocol.parsePairingUrl(pairing.url, env.now());
  return { pairing, offer };
}

async function pairPhone(env, connId = "client-conn-1", keys = noise.generateKeyPair()) {
  const { pairing, offer } = await createOffer(env);
  const phone = new Phone(env, connId, keys);
  await phone.connect({ deviceName: "Pixel-Test", pairSecret: offer.pairSecret, proto: 1 });
  return { phone, offer, pairing, keys };
}

async function attachSession(env, phone, sessionId = "s1") {
  env.runtime.state.sessionId = sessionId;
  const res = await phone.request(`attach-${sessionId}-${Date.now()}`, "session.open", {
    workspaceId: env.workspaceId,
    sessionId,
  });
  assert.equal(res.error, undefined);
  phone.clear();
}

test("first pairing registers device, consumes offer, and whitelists reconnects", async (t) => {
  let clock = 1_800_000_000_000;
  const env = setupEnv(t, { now: () => clock });
  const { phone, offer } = await pairPhone(env);
  assert.deepEqual(phone.desktopStatic, Buffer.from(offer.desktopKey, "base64"));
  const ready = phone.eventsOf("server.ready");
  assert.equal(ready.length, 1);
  assert.equal(ready[0].seq, undefined);
  assert.equal(ready[0].data.proto, 1);
  assert.equal(ready[0].data.desktopName, "Test Desktop");
  assert.equal(ready[0].data.appVersion, "0.2.0");
  assert.deepEqual(ready[0].data.workspaces, [{ id: env.workspaceId, name: "Workspace" }]);
  let status = env.service.getStatus();
  assert.equal(status.connected, true);
  assert.equal(status.enabled, true);
  assert.equal(status.pairing, null);
  assert.equal(status.devices.length, 1);
  assert.equal(status.devices[0].name, "Pixel-Test");
  assert.equal(status.devices[0].id.length, 22);

  // Same offer cannot be reused by a second device.
  const second = new Phone(env, "client-conn-2", noise.generateKeyPair());
  await second.connect({ deviceName: "Other", pairSecret: offer.pairSecret, proto: 1 }, false);
  await waitFor(() => hasDrop(env.relay, "client-conn-2", "auth"));
  assert.equal(env.service.getStatus().devices.length, 1);

  // Offer expiry: a fresh offer used after 5 minutes is rejected.
  const fresh = await createOffer(env);
  clock += 5 * 60 * 1000 + 1;
  const late = new Phone(env, "client-conn-3", noise.generateKeyPair());
  await late.connect({ deviceName: "Late", pairSecret: fresh.offer.pairSecret, proto: 1 }, false);
  await waitFor(() => hasDrop(env.relay, "client-conn-3", "auth"));

  // Whitelisted device reconnects without pairSecret.
  const reconnect = new Phone(env, "client-conn-4", phone.keys);
  await reconnect.connect({ deviceName: "Pixel-Test", proto: 1 });
  assert.equal(reconnect.eventsOf("server.ready").length, 1);
  status = env.service.getStatus();
  assert.equal(status.devices.length, 1);
  assert.equal(status.devices[0].lastSeenAt, clock);

  // Unknown device without a valid offer is rejected.
  const stranger = new Phone(env, "client-conn-5", noise.generateKeyPair());
  await stranger.connect({ deviceName: "Stranger", proto: 1 }, false);
  await waitFor(() => hasDrop(env.relay, "client-conn-5", "auth"));
  // Wrong proto is rejected too.
  const badProto = new Phone(env, "client-conn-6", phone.keys);
  await badProto.connect({ deviceName: "Pixel-Test", proto: 2 }, false);
  await waitFor(() => hasDrop(env.relay, "client-conn-6", "auth"));
});

test("creating a new pairing offer invalidates the previous one", async (t) => {
  const env = setupEnv(t);
  const first = await createOffer(env);
  const second = await createOffer(env);
  assert.notEqual(first.offer.pairSecret, second.offer.pairSecret);
  const stale = new Phone(env, "client-conn-1", noise.generateKeyPair());
  await stale.connect({ deviceName: "Old", pairSecret: first.offer.pairSecret, proto: 1 }, false);
  await waitFor(() => hasDrop(env.relay, "client-conn-1", "auth"));
  const phone = new Phone(env, "client-conn-2", noise.generateKeyPair());
  await phone.connect({ deviceName: "New", pairSecret: second.offer.pairSecret, proto: 1 });
  assert.equal(env.service.getStatus().devices.length, 1);
});

test("revoking a device drops its connection and blocks reconnect", async (t) => {
  const env = setupEnv(t);
  const { phone, keys } = await pairPhone(env);
  const deviceId = env.service.getStatus().devices[0].id;
  env.service.revokeDevice(deviceId);
  assert.equal(hasDrop(env.relay, phone.connId, "revoked"), true);
  assert.equal(env.service.getStatus().devices.length, 0);
  const reconnect = new Phone(env, "client-conn-9", keys);
  await reconnect.connect({ deviceName: "Pixel-Test", proto: 1 }, false);
  await waitFor(() => hasDrop(env.relay, "client-conn-9", "auth"));
  assert.equal(env.service.getStatus().devices.length, 0);
});

test("sessions.list maps workspaces, running state and ordering", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  const res = await phone.request("c-1", "sessions.list", {});
  assert.equal(res.kind, "res");
  assert.ok(res.result.sessions.length === 4);
  assert.deepEqual(res.result.sessions.map((s) => s.id), ["s2", "scli", "s1", "sother"]);
  const s2 = res.result.sessions[0];
  assert.deepEqual(s2, { id: "s2", workspaceId: env.workspaceId, title: "Named", status: "working", mode: "chat", updatedAt: 200, running: true });
  assert.equal(res.result.sessions[1].mode, "cli");
  assert.equal(res.result.sessions[1].running, false);
  assert.equal(res.result.sessions[3].workspaceId, env.otherWorkspaceId);
  const ws = await phone.request("c-2", "workspaces.list", {});
  assert.deepEqual(ws.result.workspaces, [{ id: env.workspaceId, name: "Workspace" }]);
  const ping = await phone.request("c-3", "ping", {});
  assert.equal(ping.result.pong, true);
  assert.equal(typeof ping.result.ts, "number");
  const unknownMethod = await phone.request("c-4", "evil.method", {});
  assert.equal(unknownMethod.error.code, "BAD_REQUEST");
  const badParams = await phone.request("c-5", "session.send", { workspaceId: env.workspaceId, sessionId: "s1", text: "   " });
  assert.equal(badParams.error.code, "BAD_REQUEST");
});

test("session.open returns paged snapshot, switches sessions and enforces limits", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  env.runtime.messages = Array.from({ length: 35 }, (_, i) => ({ role: "user", content: `msg-${i}` }));
  const res = await phone.request("c-1", "session.open", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.equal(res.error, undefined);
  const snap = res.result;
  assert.equal(snap.session.id, "s1");
  assert.equal(snap.session.workspaceId, env.workspaceId);
  assert.equal(snap.session.title, "");
  assert.equal(snap.session.status, "completed");
  assert.equal(snap.session.mode, "chat");
  assert.equal(snap.session.updatedAt, 100);
  assert.equal(snap.running, false);
  assert.equal(snap.model, "openai/gpt-5");
  assert.equal(snap.messages.length, 30);
  assert.equal(snap.messages[0].key, "hist:5");
  assert.equal(snap.messages[29].key, "hist:34");
  assert.equal(snap.messages[0].content[0].text, "msg-5");
  assert.equal(snap.hasMore, true);
  assert.equal(snap.nextBefore, 30);
  assert.deepEqual(snap.queue, { steering: ["steer q"], followUp: ["follow q"], liveSteered: 1 });
  assert.deepEqual(snap.pendingUi, []);
  assert.equal(snap.lastSeq, 0);
  assert.equal(env.calls.commands.some((c) => c.command.type === "open_session"), false);
  assert.equal(env.calls.renderer.length, 0);

  // Switching from another current session sends open_session and notifies the renderer.
  env.runtime.state.sessionId = "s2";
  const switched = await phone.request("c-2", "session.open", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.equal(switched.error, undefined);
  const openCall = env.calls.commands.find((c) => c.command.type === "open_session");
  assert.deepEqual(openCall.command, { type: "open_session", sessionDir: path.join(env.tmp, "sessions"), sessionId: "s1" });
  assert.equal(openCall.timeoutMs, 30000);
  const opened = env.calls.renderer.find((r) => r.channel === "ompbuddy:remote:session-opened");
  assert.equal(opened.payload.workspace, env.workspace);
  assert.equal(opened.payload.session.id, "s1");

  // CLI sessions are unsupported.
  const cli = await phone.request("c-3", "session.open", { workspaceId: env.workspaceId, sessionId: "scli" });
  assert.equal(cli.error.code, "UNSUPPORTED_SESSION");
  // Unknown session / workspace mismatch.
  const unknown = await phone.request("c-4", "session.open", { workspaceId: env.workspaceId, sessionId: "sother" });
  assert.equal(unknown.error.code, "NOT_FOUND");
  const noWs = await phone.request("c-5", "session.open", { workspaceId: "missing", sessionId: "s1" });
  assert.equal(noWs.error.code, "NOT_FOUND");
  // Busy when kernel streams another session.
  env.runtime.state.isStreaming = true;
  env.runtime.state.sessionId = "s2";
  const busy = await phone.request("c-6", "session.open", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.equal(busy.error.code, "BUSY");
});

test("session.history paginates from the end", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  env.runtime.messages = Array.from({ length: 35 }, (_, i) => ({ role: "user", content: `msg-${i}` }));
  env.runtime.state.sessionId = "s1";
  const page1 = await phone.request("c-1", "session.history", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.equal(page1.result.messages.length, 30);
  assert.equal(page1.result.messages[0].key, "hist:5");
  assert.equal(page1.result.nextBefore, 30);
  const page2 = await phone.request("c-2", "session.history", { workspaceId: env.workspaceId, sessionId: "s1", beforeIndex: 30, limit: 10 });
  assert.equal(page2.result.messages.length, 5);
  assert.equal(page2.result.messages[0].key, "hist:0");
  assert.equal(page2.result.nextBefore, null);
  const page3 = await phone.request("c-3", "session.history", { workspaceId: env.workspaceId, sessionId: "s1", beforeIndex: 10, limit: 10 });
  assert.deepEqual(page3.result.messages.map((m) => m.key), ["hist:15", "hist:16", "hist:17", "hist:18", "hist:19", "hist:20", "hist:21", "hist:22", "hist:23", "hist:24"]);
  assert.equal(page3.result.nextBefore, 20);
  const bad = await phone.request("c-4", "session.history", { workspaceId: env.workspaceId, sessionId: "s1", limit: 51 });
  assert.equal(bad.error.code, "BAD_REQUEST");
  const cli = await phone.request("c-5", "session.history", { workspaceId: env.workspaceId, sessionId: "scli" });
  assert.equal(cli.error.code, "UNSUPPORTED_SESSION");
  env.runtime.state.sessionId = "s2";
  const stale = await phone.request("c-6", "session.history", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.equal(stale.error.code, "BUSY");
});

test("session.send maps modes, derives title on first message and reports failures", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  env.runtime.state.sessionId = "s1";
  env.runtime.state.sessionName = "";
  env.runtime.sessions[0].title = "";
  await attachSession(env, phone, "s1");
  const sent = await phone.request("c-1", "session.send", { workspaceId: env.workspaceId, sessionId: "s1", text: "  hello world  " });
  assert.deepEqual(sent.result, { accepted: true });
  const renameCall = env.calls.commands.find((c) => c.command.type === "set_session_name");
  assert.equal(renameCall.command.name, "hello world");
  const promptCall = env.calls.commands.find((c) => c.command.type === "prompt");
  assert.deepEqual(promptCall.command, { type: "prompt", message: "hello world" });
  assert.equal(promptCall.timeoutMs, 90000);
  assert.equal(env.calls.statuses[0].status, "pending");
  assert.equal(env.calls.statuses[0].reason, "remote_send");
  const titleEvents = phone.eventsOf("session.title");
  assert.equal(titleEvents.length, 1);
  assert.equal(titleEvents[0].seq, 1);
  assert.equal(titleEvents[0].data.title, "hello world");
  assert.equal(phone.eventsOf("sessions.changed").length, 1);
  assert.equal(env.runtime.sessions[0].title, "");

  // Named session skips rename; followUp/steer map to kernel commands.
  env.runtime.sessions[0].title = "Existing";
  await phone.request("c-2", "session.send", { workspaceId: env.workspaceId, sessionId: "s1", text: "q", mode: "followUp" });
  assert.deepEqual(env.calls.commands.at(-1).command, { type: "follow_up", message: "q" });
  await phone.request("c-3", "session.send", { workspaceId: env.workspaceId, sessionId: "s1", text: "s", mode: "steer" });
  assert.deepEqual(env.calls.commands.at(-1).command, { type: "steer", message: "s" });
  assert.equal(env.calls.commands.filter((c) => c.command.type === "set_session_name").length, 1);

  // Failure maps to INTERNAL and marks the session failed.
  env.runtime.onCommand = (command) => {
    if (command.type === "prompt") throw new Error("kernel rejected prompt");
  };
  const failed = await phone.request("c-4", "session.send", { workspaceId: env.workspaceId, sessionId: "s1", text: "boom" });
  assert.equal(failed.error.code, "INTERNAL");
  assert.equal(failed.error.message, "kernel rejected prompt");
  assert.equal(env.calls.statuses.at(-1).status, "failed");
  assert.equal(env.calls.statuses.at(-1).reason, "remote_send_failed");
  env.runtime.onCommand = null;

  // Busy kernel on another session is rejected.
  env.runtime.state.isStreaming = true;
  env.runtime.state.sessionId = "s2";
  const busy = await phone.request("c-5", "session.send", { workspaceId: env.workspaceId, sessionId: "s1", text: "x" });
  assert.equal(busy.error.code, "BUSY");
});

test("session.new creates a session, notifies renderer and returns snapshot", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  env.runtime.messages = [{ role: "user", content: "fresh" }];
  const res = await phone.request("c-1", "session.new", { workspaceId: env.workspaceId, title: "New Chat" });
  assert.equal(res.error, undefined);
  assert.equal(res.result.session.id, "snew");
  assert.equal(res.result.session.title, "New Chat");
  assert.equal(res.result.session.mode, "chat");
  assert.equal(res.result.session.cwd, undefined);
  assert.equal(res.result.messages.length, 1);
  const cmds = env.calls.commands.map((c) => c.command.type);
  assert.deepEqual(cmds.slice(0, 2), ["new_session", "set_session_name"]);
  const opened = env.calls.renderer.find((r) => r.channel === "ompbuddy:remote:session-opened");
  assert.equal(opened.payload.session.id, "snew");
  assert.equal(opened.payload.session.file, path.join(env.tmp, "sessions", "snew.jsonl"));
  assert.equal(opened.payload.session.dir, path.join(env.tmp, "sessions"));
  // Empty new sessions are hidden by listSessions until the first message; the service must still
  // resolve them from its cache for session.send/sessions.list.
  const listed = await phone.request("c-2", "sessions.list", {});
  assert.ok(listed.result.sessions.some((s) => s.id === "snew"));
  const sent = await phone.request("c-3", "session.send", {
    workspaceId: env.workspaceId,
    sessionId: "snew",
    text: "first message",
  });
  assert.equal(sent.error, undefined);
  assert.equal(sent.result.accepted, true);
  // Busy refuses creating a new session.
  env.runtime.state.isStreaming = true;
  const busy = await phone.request("c-2", "session.new", { workspaceId: env.workspaceId });
  assert.equal(busy.error.code, "BUSY");
});

test("session.abort requires the current session mapping", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  const res = await phone.request("c-1", "session.abort", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.deepEqual(res.result, { aborted: true });
  assert.equal(env.calls.commands.at(-1).command.type, "abort");
  assert.equal(env.calls.commands.at(-1).timeoutMs, 30000);
  env.runtime.state.sessionId = "s2";
  const stale = await phone.request("c-2", "session.abort", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.equal(stale.error.code, "NOT_FOUND");
});

test("ui.respond validates pending requests, allowed fields and desktop/cancel sync", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  phone.clear();
  env.service.handleKernelFrame(env.workspace, {
    type: "extension_ui_request",
    id: "ui1",
    method: "confirm",
    title: "Run?",
    message: "ls",
    raw: { secret: "hidden" },
  });
  await waitFor(() => phone.eventsOf("ui.request").length === 1);
  const requestEvent = phone.eventsOf("ui.request")[0];
  assert.equal(requestEvent.data.workspaceId, env.workspaceId);
  assert.equal(requestEvent.data.sessionId, "s1");
  assert.equal(requestEvent.data.request.id, "ui1");
  assert.equal(requestEvent.data.request.method, "confirm");
  assert.equal(requestEvent.data.request.title, "Run?");
  assert.equal(requestEvent.data.request.raw, undefined);

  const snap = await phone.request("c-snap", "session.open", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.equal(snap.result.pendingUi.length, 1);
  assert.equal(snap.result.pendingUi[0].id, "ui1");

  const ok = await phone.request("c-1", "ui.respond", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    requestId: "ui1",
    response: { confirmed: true },
  });
  assert.deepEqual(ok.result, { ok: true });
  assert.deepEqual(env.calls.respondUi[0], {
    ws: env.workspace,
    response: { type: "extension_ui_response", id: "ui1", confirmed: true },
  });
  assert.deepEqual(env.calls.renderer.find((r) => r.channel === "ompbuddy:remote:ui-resolved").payload, {
    workspace: env.workspace,
    requestId: "ui1",
  });
  await waitFor(() => phone.eventsOf("ui.resolved").some((e) => e.data.by === "mobile"));
  const resolved = phone.eventsOf("ui.resolved").find((e) => e.data.by === "mobile");
  assert.equal(resolved.data.requestId, "ui1");

  // Already answered -> NOT_FOUND.
  const again = await phone.request("c-2", "ui.respond", {
    workspaceId: env.workspaceId,
    requestId: "ui1",
    response: { confirmed: true },
  });
  assert.equal(again.error.code, "NOT_FOUND");

  // Forbidden response field is rejected without consuming the pending request.
  env.service.handleKernelFrame(env.workspace, { type: "extension_ui_request", id: "ui2", method: "select", options: ["a", "b"] });
  const forbidden = await phone.request("c-3", "ui.respond", {
    workspaceId: env.workspaceId,
    requestId: "ui2",
    response: { value: "a", evil: true },
  });
  assert.equal(forbidden.error.code, "BAD_REQUEST");
  const mismatch = await phone.request("c-4", "ui.respond", {
    workspaceId: env.workspaceId,
    sessionId: "s2",
    requestId: "ui2",
    response: { value: "a" },
  });
  assert.equal(mismatch.error.code, "NOT_FOUND");
  const valid = await phone.request("c-5", "ui.respond", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    requestId: "ui2",
    response: { value: "b" },
  });
  assert.deepEqual(valid.result, { ok: true });

  // Kernel cancel resolves pending UI.
  env.service.handleKernelFrame(env.workspace, { type: "extension_ui_request", id: "ui3", method: "input", message: "name?" });
  await waitFor(() => phone.eventsOf("ui.request").length === 3);
  env.service.handleKernelFrame(env.workspace, { type: "extension_ui_request", method: "cancel", targetId: "ui3" });
  await waitFor(() => phone.eventsOf("ui.resolved").some((e) => e.data.requestId === "ui3" && e.data.by === "cancelled"));

  // Desktop-side response resolves pending UI for remote clients.
  env.service.handleKernelFrame(env.workspace, { type: "extension_ui_request", id: "ui4", method: "confirm", message: "ok?" });
  await waitFor(() => phone.eventsOf("ui.request").some((e) => e.data.request.id === "ui4"));
  env.service.handleUiResponseFromDesktop(env.workspace, "ui4");
  await waitFor(() => phone.eventsOf("ui.resolved").some((e) => e.data.requestId === "ui4" && e.data.by === "desktop"));

  // Malformed presentation frames are ignored.
  const before = phone.events.length;
  env.service.handleKernelFrame(env.workspace, { type: "extension_ui_request", id: "x", method: "setStatus", status: "hi" });
  phone.pump();
  assert.equal(phone.events.length, before);
});

test("extension presentation and control frames forward to phone and snapshot", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  phone.clear();
  const send = (frame) => env.service.handleKernelFrame(env.workspace, { type: "extension_ui_request", ...frame });

  send({ id: "st1", method: "setStatus", statusKey: "phase", statusText: "Working" });
  send({ id: "w1", method: "setWidget", widgetKey: "todo", widgetLines: ["one", "two"], widgetPlacement: "belowEditor" });
  send({ id: "t1", method: "setTitle", title: "Ext title" });
  send({ id: "e1", method: "set_editor_text", text: "draft" });
  send({
    id: "o1",
    method: "open_url",
    url: "https://example.com/auth",
    launchUrl: "http://127.0.0.1:4321/cb",
    instructions: "Open it",
  });
  await waitFor(() => phone.eventsOf("extension.openUrl").length === 1);
  assert.deepEqual(phone.eventsOf("extension.status")[0].data, {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    key: "phase",
    text: "Working",
  });
  assert.deepEqual(phone.eventsOf("extension.widget")[0].data, {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    key: "todo",
    placement: "belowEditor",
    lines: ["one", "two"],
  });
  assert.deepEqual(phone.eventsOf("extension.title")[0].data, {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    title: "Ext title",
  });
  assert.deepEqual(phone.eventsOf("extension.editorText")[0].data, {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    id: "e1",
    text: "draft",
  });
  assert.deepEqual(phone.eventsOf("extension.openUrl")[0].data, {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    id: "o1",
    url: "https://example.com/auth",
    launchUrl: "http://127.0.0.1:4321/cb",
    instructions: "Open it",
  });

  const snap = await phone.request("c-pres-snap", "session.open", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.deepEqual(snap.result.presentation, {
    statuses: { phase: "Working" },
    widgets: { todo: { placement: "belowEditor", lines: ["one", "two"] } },
    title: "Ext title",
    editorText: { id: "e1", text: "draft" },
    openUrl: {
      id: "o1",
      url: "https://example.com/auth",
      launchUrl: "http://127.0.0.1:4321/cb",
      instructions: "Open it",
    },
  });

  const dismissedEditor = await phone.request("c-pres-dismiss-editor", "session.presentation.dismiss", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    kind: "editorText",
    id: "e1",
  });
  assert.deepEqual(dismissedEditor.result, { dismissed: true });
  const wrongDismiss = await phone.request("c-pres-dismiss-wrong", "session.presentation.dismiss", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    kind: "openUrl",
    id: "other",
  });
  assert.deepEqual(wrongDismiss.result, { dismissed: false });

  send({ id: "st2", method: "setStatus", statusKey: "phase" });
  send({ id: "w2", method: "setWidget", widgetKey: "todo" });
  send({ id: "t2", method: "setTitle", title: "" });
  await waitFor(
    () =>
      phone.eventsOf("extension.status").length === 2 &&
      phone.eventsOf("extension.widget").length === 2 &&
      phone.eventsOf("extension.title").length === 2,
  );
  assert.equal(phone.eventsOf("extension.status")[1].data.text, undefined);
  assert.equal(phone.eventsOf("extension.widget")[1].data.lines, undefined);
  const cleared = await phone.request("c-pres-clear", "session.open", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.deepEqual(cleared.result.presentation, {
    statuses: {},
    widgets: {},
    openUrl: {
      id: "o1",
      url: "https://example.com/auth",
      launchUrl: "http://127.0.0.1:4321/cb",
      instructions: "Open it",
    },
  });
  const dismissedOpen = await phone.request("c-pres-dismiss-open", "session.presentation.dismiss", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    kind: "openUrl",
    id: "o1",
  });
  assert.deepEqual(dismissedOpen.result, { dismissed: true });
  const afterDismiss = await phone.request("c-pres-after-dismiss", "session.open", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.deepEqual(afterDismiss.result.presentation, { statuses: {}, widgets: {} });

  send({ id: "w3", method: "setWidget", widgetKey: "big", widgetLines: ["x".repeat(3000)] });
  await waitFor(() => phone.eventsOf("extension.widget").length === 3);
  assert.equal(phone.eventsOf("extension.widget")[2].data.lines[0].length, 2001);
});

test("presentation snapshot stays within its byte budget", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  const bigLines = Array.from({ length: 100 }, (_, i) => `${i}:${"x".repeat(2000)}`);
  for (let i = 0; i < 20; i += 1) {
    env.service.handleKernelFrame(env.workspace, {
      type: "extension_ui_request",
      id: `w${i}`,
      method: "setWidget",
      widgetKey: `widget${i}`,
      widgetLines: bigLines,
    });
  }
  const snap = await phone.request("c-pres-budget", "session.open", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
  });
  assert.equal(snap.error, undefined);
  const { statuses, widgets, title } = snap.result.presentation;
  const core = { statuses, widgets, ...(title ? { title } : {}) };
  assert.ok(Buffer.byteLength(JSON.stringify(core), "utf8") <= 256 * 1024);
  assert.ok(Object.keys(widgets).length >= 1);
});

test("presentation frames before mapping or during open_session attach to the opened session", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  env.service.handleKernelFrame(env.workspace, {
    type: "extension_ui_request",
    id: "early-status",
    method: "setStatus",
    statusKey: "boot",
    statusText: "Starting",
  });
  env.service.handleKernelFrame(env.workspace, {
    type: "extension_ui_request",
    id: "early-editor",
    method: "set_editor_text",
    text: "early draft",
  });
  const first = await phone.request("c-map-open", "session.open", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
  });
  assert.equal(first.error, undefined);
  assert.equal(first.result.presentation.statuses.boot, "Starting");
  assert.equal(first.result.presentation.editorText.text, "early draft");

  env.runtime.state.sessionId = "s1";
  env.runtime.onCommand = async (command) => {
    if (command.type === "open_session") {
      env.service.handleKernelFrame(env.workspace, {
        type: "extension_ui_request",
        id: "race-status",
        method: "setStatus",
        statusKey: "phase",
        statusText: "Switching",
      });
    }
    return undefined;
  };
  const second = await phone.request("c-map-race", "session.open", {
    workspaceId: env.workspaceId,
    sessionId: "s2",
  });
  assert.equal(second.error, undefined);
  assert.equal(second.result.presentation.statuses.phase, "Switching");
});

test("automations list, runs, controls, approvals, and events are projected safely", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  const now = 1_800_000_000_000;
  env.automation.automations.push(
    {
      id: "a1",
      name: "Daily",
      action: { kind: "prompt", prompt: "Summarize", sessionMode: "reuse", model: "openai/gpt-5" },
      workspace: env.workspace,
      schedule: { kind: "cron", expression: "0 9 * * *" },
      timezone: "Asia/Shanghai",
      precheck: { command: "echo ok", timeoutSeconds: 60 },
      missedGraceMinutes: 60,
      expiresAt: now + 1_000_000,
      status: "active",
      nextRunAt: now + 60_000,
      lastRunAt: now - 60_000,
      lastOutcome: "completed",
      sessionId: "s1",
      createdAt: now - 10_000,
      updatedAt: now - 5_000,
    },
    {
      id: "a2",
      name: "Shell",
      action: { kind: "shell", command: "echo hi" },
      workspace: env.otherWorkspace,
      schedule: { kind: "interval", everyMinutes: 30, anchorAt: now - 20_000 },
      timezone: "UTC",
      missedGraceMinutes: 30,
      status: "paused",
      nextRunAt: null,
      createdAt: now - 10_000,
      updatedAt: now - 5_000,
    },
  );
  env.automation.runs.push(
    {
      id: "r-wait",
      automationId: "a1",
      trigger: "scheduled",
      scheduledFor: now - 1_000,
      status: "waiting",
      createdAt: now - 1_000,
      startedAt: now - 900,
      sessionId: "s1",
      sessionFile: "/secret/session.jsonl",
    },
    {
      id: "r-done",
      automationId: "a1",
      trigger: "manual",
      scheduledFor: now - 10_000,
      status: "completed",
      createdAt: now - 10_000,
      startedAt: now - 9_000,
      finishedAt: now - 8_000,
      output: "x".repeat(5000),
      error: "e".repeat(5000),
      precheck: {
        command: "echo ok",
        exitCode: 0,
        durationMs: 12,
        timedOut: false,
        output: "o".repeat(2000),
      },
      sessionFile: "/secret/old.jsonl",
    },
    {
      id: "r-old",
      automationId: "a1",
      trigger: "scheduled",
      scheduledFor: now - 20_000,
      status: "skipped",
      createdAt: now - 20_000,
      error: "missed",
    },
  );
  for (let i = 0; i < 12; i += 1) {
    env.automation.pendingUi.push({
      runId: "r-wait",
      automationId: "a1",
      workspace: env.workspace,
      requestId: `req${i}`,
      frame:
        i === 0
          ? {
              type: "extension_ui_request",
              id: `req${i}`,
              method: "form",
              html: `<form><label>Name <input name="name"></label></form>`,
            }
          : {
              type: "extension_ui_request",
              id: `req${i}`,
              method: "confirm",
              title: `Approve ${i}`,
              approval: true,
            },
    });
  }

  const listed = await phone.request("c-auto-list", "automations.list", {});
  assert.equal(listed.error, undefined);
  const serialized = JSON.stringify(listed.result);
  assert.equal(serialized.includes(env.workspace), false);
  assert.equal(serialized.includes("/secret/"), false);
  assert.equal(serialized.includes("sessionFile"), false);
  assert.equal(listed.result.automations.length, 2);
  const a1 = listed.result.automations.find((item) => item.id === "a1");
  const a2 = listed.result.automations.find((item) => item.id === "a2");
  assert.equal(a1.workspaceId, env.workspaceId);
  assert.equal(a1.workspaceName, "Workspace");
  assert.deepEqual(a1.action, { kind: "prompt", prompt: "Summarize", sessionMode: "reuse", model: "openai/gpt-5" });
  assert.deepEqual(a1.schedule, { kind: "cron", expression: "0 9 * * *" });
  assert.equal(a1.activeRun.id, "r-wait");
  assert.equal(a1.activeRun.status, "waiting");
  assert.equal(a1.pendingUiCount, 10);
  assert.equal(a2.workspaceId, env.otherWorkspaceId);
  assert.equal(a2.workspaceName, "");
  assert.deepEqual(a2.action, { kind: "shell", command: "echo hi" });
  assert.deepEqual(a2.schedule, { kind: "interval", everyMinutes: 30, anchorAt: now - 20_000 });
  assert.equal(listed.result.pendingUi.length, 10);
  assert.equal(listed.result.pendingUi[0].runId, "r-wait");
  assert.equal(listed.result.pendingUi[0].automationName, "Daily");
  assert.equal(listed.result.pendingUi[0].workspaceId, env.workspaceId);
  assert.equal(listed.result.pendingUi[0].request.form.fields[0].name, "name");
  assert.equal(listed.result.pendingUi[1].request.id, "req1");

  const runs1 = await phone.request("c-auto-runs-1", "automations.runs", {
    automationId: "a1",
    limit: 2,
  });
  assert.equal(runs1.error, undefined);
  assert.equal(runs1.result.runs.length, 2);
  assert.equal(runs1.result.nextBefore, 2);
  const doneRun = runs1.result.runs.find((run) => run.id === "r-done");
  assert.equal(doneRun.workspaceId, env.workspaceId);
  assert.equal("sessionFile" in doneRun, false);
  assert.equal("command" in doneRun.precheck, false);
  assert.equal(doneRun.output.length, 4000);
  assert.equal(doneRun.output.endsWith("…"), true);
  assert.equal(doneRun.error.length, 4000);
  assert.equal(doneRun.precheck.output.length, 1000);
  const runs2 = await phone.request("c-auto-runs-2", "automations.runs", {
    automationId: "a1",
    before: 2,
    limit: 2,
  });
  assert.equal(runs2.result.runs.length, 1);
  assert.equal(runs2.result.nextBefore, null);
  const missingRuns = await phone.request("c-auto-runs-missing", "automations.runs", {
    automationId: "missing",
  });
  assert.equal(missingRuns.error.code, "NOT_FOUND");

  const paused = await phone.request("c-auto-pause", "automations.setStatus", { id: "a1", status: "paused" });
  assert.equal(paused.error, undefined);
  assert.equal(paused.result.automation.status, "paused");
  assert.deepEqual(env.automationCalls.setStatus.at(-1), { id: "a1", status: "paused" });
  const resumed = await phone.request("c-auto-resume", "automations.setStatus", { id: "a1", status: "active" });
  assert.equal(resumed.result.automation.status, "active");

  env.automation.busy = true;
  const busy = await phone.request("c-auto-busy", "automations.runNow", { id: "a1" });
  assert.equal(busy.error.code, "BUSY");
  env.automation.busy = false;
  const runNow = await phone.request("c-auto-run", "automations.runNow", { id: "a1" });
  assert.equal(runNow.error, undefined);
  assert.equal(runNow.result.run.automationId, "a1");
  assert.equal(runNow.result.run.workspaceId, env.workspaceId);
  const cancelled = await phone.request("c-auto-cancel", "automations.cancelRun", {
    runId: runNow.result.run.id,
  });
  assert.equal(cancelled.error, undefined);
  assert.equal(cancelled.result.run.status, "aborted");
  const missingAuto = await phone.request("c-auto-missing", "automations.setStatus", {
    id: "missing",
    status: "active",
  });
  assert.equal(missingAuto.error.code, "NOT_FOUND");

  const responded = await phone.request("c-auto-ui", "automations.ui.respond", {
    runId: "r-wait",
    requestId: "req0",
    response: { cancelled: true },
  });
  assert.deepEqual(responded.result, { ok: true });
  assert.deepEqual(env.automationCalls.uiResponse.at(-1), {
    runId: "r-wait",
    response: { cancelled: true, id: "req0" },
  });
  const stale = await phone.request("c-auto-ui-stale", "automations.ui.respond", {
    runId: "r-wait",
    requestId: "req0",
    response: { cancelled: true },
  });
  assert.equal(stale.error.code, "NOT_FOUND");

  phone.clear();
  env.service.handleAutomationsChanged("test");
  env.service.handleAutomationNotice({ kind: "completed", title: "Done", body: "ok" });
  await waitFor(
    () => phone.eventsOf("automations.changed").length === 1 && phone.eventsOf("automation.notice").length === 1,
  );
  assert.equal(phone.eventsOf("automations.changed")[0].data.reason, "test");
  assert.equal(phone.eventsOf("automation.notice")[0].data.kind, "completed");
});

test("automation projection enforces list, run, and pending UI budgets", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  const now = 1_800_000_000_000;
  const base = {
    workspace: env.workspace,
    schedule: { kind: "interval", everyMinutes: 30, anchorAt: now },
    timezone: "UTC",
    missedGraceMinutes: 30,
    status: "active",
    createdAt: now,
    updatedAt: now,
  };
  env.automation.automations.push(
    {
      ...base,
      id: "a-truncate",
      name: "Truncate",
      action: { kind: "prompt", prompt: "p".repeat(5000), sessionMode: "new" },
      precheck: { command: "c".repeat(5000), timeoutSeconds: 60 },
    },
    {
      ...base,
      id: "a-shell",
      name: "Shell",
      action: { kind: "shell", command: "s".repeat(5000) },
    },
    ...Array.from({ length: 105 }, (_, index) => ({
      ...base,
      id: `a-large-${index}`,
      name: `Large ${index}`,
      action: { kind: "prompt", prompt: "中".repeat(4000), sessionMode: "new" },
    })),
  );
  const projected = await phone.request("c-auto-budget", "automations.list", {});
  assert.equal(projected.error, undefined);
  assert.ok(projected.result.automations.length < 100);
  assert.ok(projected.result.automations.length > 0);
  const truncated = projected.result.automations.find((item) => item.id === "a-truncate");
  assert.equal(truncated.action.prompt.length, 4000);
  assert.equal(truncated.action.prompt.endsWith("…"), true);
  assert.equal(truncated.precheck.command.length, 2000);
  assert.equal(truncated.precheck.command.endsWith("…"), true);
  const shell = projected.result.automations.find((item) => item.id === "a-shell");
  assert.equal(shell.action.command.length, 2000);
  assert.equal(shell.action.command.endsWith("…"), true);
  assert.ok(
    projected.result.automations.reduce((sum, item) => sum + Buffer.byteLength(JSON.stringify(item)), 0) <=
      1024 * 1024,
  );

  env.automation.automations.push({ ...base, id: "a-runs", name: "Runs", action: { kind: "shell", command: "true" } });
  for (let index = 0; index < 50; index += 1) {
    env.automation.runs.push({
      id: `run-${index}`,
      automationId: "a-runs",
      trigger: "manual",
      scheduledFor: now - index,
      status: "failed",
      createdAt: now - index,
      error: "\u0001".repeat(4000),
      output: "\u0001".repeat(4000),
      precheck: {
        command: "true",
        exitCode: 1,
        durationMs: 1,
        timedOut: false,
        output: "\u0001".repeat(1000),
        error: "\u0001".repeat(1000),
      },
    });
  }
  const runs = await phone.request("c-auto-runs-budget", "automations.runs", {
    automationId: "a-runs",
    limit: 50,
  });
  assert.equal(runs.error, undefined);
  assert.ok(runs.result.runs.length < 50);
  assert.equal(runs.result.nextBefore, runs.result.runs.length);
  assert.ok(
    runs.result.runs.reduce((sum, item) => sum + Buffer.byteLength(JSON.stringify(item)), 0) <= 1536 * 1024,
  );

  const fieldValue = "x".repeat(2000);
  const largeForm = `<form>${Array.from(
    { length: 80 },
    (_, index) => `<input name="f${index}" value="${fieldValue}">`,
  ).join("")}</form>`;
  env.automation.pendingUi.push(
    {
      runId: "run-0",
      automationId: "a-runs",
      workspace: env.workspace,
      requestId: "form-1",
      frame: { type: "extension_ui_request", id: "form-1", method: "form", html: largeForm },
    },
    {
      runId: "run-0",
      automationId: "a-runs",
      workspace: env.workspace,
      requestId: "form-2",
      frame: { type: "extension_ui_request", id: "form-2", method: "form", html: largeForm },
    },
  );
  const pending = await phone.request("c-auto-pending-budget", "automations.list", {});
  assert.equal(pending.error, undefined);
  assert.equal(pending.result.pendingUi.length, 2);
  assert.equal(pending.result.pendingUi[0].request.id, "form-1");
  assert.ok(pending.result.pendingUi[0].request.form);
  assert.equal(pending.result.pendingUi[1].request.id, "form-2");
  assert.equal("form" in pending.result.pendingUi[1].request, false);
});

test("form requests carry structured fields and plan approvals carry capped plan content", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  phone.clear();
  env.service.handleKernelFrame(env.workspace, {
    type: "extension_ui_request",
    id: "form1",
    method: "form",
    html: `<form><input type="hidden" name="token" value="t"><label>Name <input name="name" required></label><label><input type="checkbox" name="flag" value="yes"> Yes</label></form>`,
  });
  await waitFor(() => phone.eventsOf("ui.request").length === 1);
  const formRequest = phone.eventsOf("ui.request")[0].data.request;
  assert.equal(formRequest.method, "form");
  assert.equal(formRequest.form.fields.length, 2);
  assert.equal(formRequest.form.fields[1].kind, "choice");
  assert.equal(formRequest.form.fields[1].multi, true);
  assert.deepEqual(formRequest.form.hidden, [["token", "t"]]);
  const formOk = await phone.request("c-form", "ui.respond", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    requestId: "form1",
    response: { data: { token: "t", name: "Ada", flag: ["yes"] } },
  });
  assert.deepEqual(formOk.result, { ok: true });
  assert.deepEqual(env.calls.respondUi.at(-1).response, {
    type: "extension_ui_response",
    id: "form1",
    data: { token: "t", name: "Ada", flag: ["yes"] },
  });

  env.service.handleKernelFrame(env.workspace, {
    type: "extension_ui_request",
    id: "formBig",
    method: "form",
    html: `<form><label>Notes <textarea name="notes">${"x".repeat(3 * 1024 * 1024)}</textarea></label></form>`,
  });
  await waitFor(() => phone.eventsOf("ui.request").some((event) => event.data.request.id === "formBig"));
  const bigRequest = phone.eventsOf("ui.request").find((event) => event.data.request.id === "formBig").data.request;
  assert.equal(bigRequest.form, undefined);
  const bigOk = await phone.request("c-form-big", "ui.respond", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    requestId: "formBig",
    response: { cancelled: true },
  });
  assert.deepEqual(bigOk.result, { ok: true });

  const planPath = path.join(env.tmp, "plan.md");
  fs.writeFileSync(planPath, "# Plan\n\n1. Do the thing\n");
  env.service.handleKernelFrame(env.workspace, {
    type: "extension_ui_request",
    id: "plan1",
    method: "select",
    approval: true,
    title: "Approve plan?",
    options: ["Approve", "Refine"],
    planFilePath: planPath,
  });
  await waitFor(() => phone.eventsOf("ui.request").some((event) => event.data.request.id === "plan1"));
  const planRequest = phone.eventsOf("ui.request").find((event) => event.data.request.id === "plan1").data.request;
  assert.equal(planRequest.planFilePath, planPath);
  assert.equal(planRequest.planContent, "# Plan\n\n1. Do the thing\n");

  const bigPlanPath = path.join(env.tmp, "big-plan.md");
  fs.writeFileSync(bigPlanPath, "x".repeat(40000));
  env.service.handleKernelFrame(env.workspace, {
    type: "extension_ui_request",
    id: "plan2",
    method: "select",
    approval: true,
    options: ["Approve"],
    planFilePath: bigPlanPath,
  });
  await waitFor(() => phone.eventsOf("ui.request").some((event) => event.data.request.id === "plan2"));
  const bigPlanRequest = phone.eventsOf("ui.request").find((event) => event.data.request.id === "plan2").data.request;
  assert.equal(bigPlanRequest.planContent.length, 32 * 1024 + 1);
  assert.equal(bigPlanRequest.planContent.endsWith("…"), true);

  env.service.handleKernelFrame(env.workspace, {
    type: "extension_ui_request",
    id: "plan3",
    method: "select",
    approval: true,
    options: ["Approve"],
    planFilePath: path.join(env.tmp, "missing-plan.md"),
  });
  await waitFor(() => phone.eventsOf("ui.request").some((event) => event.data.request.id === "plan3"));
  const missingPlanRequest = phone.eventsOf("ui.request").find((event) => event.data.request.id === "plan3").data.request;
  assert.equal(missingPlanRequest.planContent, undefined);
});

test("session.queue.remove and promote forward to kernel only for the current session", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  const res = await phone.request("c-q1", "session.queue.remove", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    queue: "followUp",
    message: "follow q",
  });
  assert.deepEqual(res.result, { removed: true });
  assert.deepEqual(env.calls.commands.at(-1).command, {
    type: "remove_queued_message",
    message: "follow q",
    queue: "followUp",
  });
  assert.equal(env.calls.commands.at(-1).timeoutMs, 30000);

  env.runtime.onCommand = async (command) => {
    if (command.type === "remove_queued_message") return { removed: false };
    return undefined;
  };
  const notFound = await phone.request("c-q2", "session.queue.remove", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    queue: "steering",
    message: "steer q",
  });
  assert.deepEqual(notFound.result, { removed: false });

  env.runtime.state.sessionId = "s2";
  const stale = await phone.request("c-q3", "session.queue.remove", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    queue: "steering",
    message: "steer q",
  });
  assert.equal(stale.error.code, "NOT_FOUND");

  env.runtime.state.sessionId = "s1";
  env.runtime.onCommand = async (command) => {
    if (command.type === "promote_queued_message") return { promoted: true };
    return undefined;
  };
  const promoted = await phone.request("c-p1", "session.queue.promote", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    message: "follow q",
  });
  assert.deepEqual(promoted.result, { promoted: true });
  assert.deepEqual(env.calls.commands.at(-1).command, { type: "promote_queued_message", message: "follow q" });
  assert.equal(env.calls.commands.at(-1).timeoutMs, 30000);

  env.runtime.onCommand = async (command) => {
    if (command.type === "promote_queued_message") return { promoted: false };
    return undefined;
  };
  const notPromoted = await phone.request("c-p2", "session.queue.promote", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    message: "follow q",
  });
  assert.deepEqual(notPromoted.result, { promoted: false });

  env.runtime.state.sessionId = "s2";
  const stalePromote = await phone.request("c-p3", "session.queue.promote", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    message: "follow q",
  });
  assert.equal(stalePromote.error.code, "NOT_FOUND");
});

test("kernel frames map to session events with coalescing", async (t) => {
  const env = setupEnv(t, { coalesceMs: 20 });
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  phone.clear();
  const wsId = env.workspaceId;
  const frame = (payload) => env.service.handleKernelFrame(env.workspace, payload);

  frame({ type: "agent_start" });
  await waitFor(() => phone.eventsOf("turn.started").length === 1);
  assert.deepEqual(phone.eventsOf("turn.started")[0].data, { workspaceId: wsId, sessionId: "s1" });
  assert.equal(env.calls.statuses.at(-1).status, "working");

  frame({ type: "message_start", message: { role: "assistant", content: [{ type: "text", text: "hi" }] } });
  await waitFor(() => phone.eventsOf("message").length === 1);
  frame({ type: "message_update", message: { role: "assistant", content: [{ type: "text", text: "hi there" }] } });
  frame({ type: "message_update", message: { role: "assistant", content: [{ type: "text", text: "hi there!" }] } });
  await delay(60);
  phone.pump();
  let msgs = phone.eventsOf("message");
  assert.equal(msgs.length, 2);
  assert.equal(msgs[1].data.phase, "update");
  assert.equal(msgs[1].data.messageId, "m-1");
  assert.equal(msgs[1].data.message.content[0].text, "hi there!");
  assert.equal(msgs[1].data.message.streaming, true);
  frame({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "final" }] } });
  await waitFor(() => phone.eventsOf("message").length === 3);
  await delay(60);
  phone.pump();
  msgs = phone.eventsOf("message");
  assert.equal(msgs.length, 3);
  assert.equal(msgs[2].data.phase, "end");
  assert.equal(msgs[2].data.message.streaming, false);
  assert.equal(msgs[2].data.message.content[0].text, "final");

  frame({ type: "tool_execution_start", toolCallId: "t1", toolName: "bash", args: { command: "ls" } });
  await waitFor(() => phone.eventsOf("tool").length === 1);
  frame({ type: "tool_execution_update", toolCallId: "t1", toolName: "bash", partialResult: "a" });
  frame({ type: "tool_execution_update", toolCallId: "t1", toolName: "bash", partialResult: "ab" });
  await delay(60);
  frame({ type: "tool_execution_end", toolCallId: "t1", toolName: "bash", result: "done", isError: false });
  await waitFor(() => phone.eventsOf("tool").length === 3);
  await delay(40);
  phone.pump();
  const tools = phone.eventsOf("tool");
  assert.equal(tools.length, 3);
  assert.equal(tools[0].data.phase, "start");
  assert.deepEqual(tools[0].data.args, { command: "ls" });
  assert.equal(tools[1].data.phase, "update");
  assert.equal(tools[1].data.partialResult, "ab");
  assert.equal(tools[2].data.phase, "end");
  assert.equal(tools[2].data.result, "done");
  assert.equal(tools[2].data.isError, false);

  frame({ type: "queue_update", steering: ["a", 1], followUp: ["b"], liveSteered: 5 });
  await waitFor(() => phone.eventsOf("queue.updated").length === 1);
  assert.deepEqual(phone.eventsOf("queue.updated")[0].data, {
    workspaceId: wsId,
    sessionId: "s1",
    steering: ["a"],
    followUp: ["b"],
    liveSteered: 1,
  });

  frame({ type: "notice", message: "heads up", level: "warning" });
  frame({ type: "extension_error", error: "ext broke" });
  await waitFor(() => phone.eventsOf("notice").length === 2);
  assert.equal(phone.eventsOf("notice")[0].data.level, "warning");
  assert.equal(phone.eventsOf("notice")[1].data.level, "error");
  assert.equal(phone.eventsOf("notice")[1].data.message, "ext broke");

  frame({ type: "session_info_update", title: "Renamed" });
  await waitFor(() => phone.eventsOf("session.title").length === 1);
  assert.equal(phone.eventsOf("session.title")[0].data.title, "Renamed");
  assert.equal(phone.eventsOf("sessions.changed").length >= 1, true);

  // prompt_result with sessionSettled=false waits for session_settled.
  frame({ type: "agent_start" });
  frame({ type: "prompt_result", status: "completed", sessionSettled: false });
  await delay(20);
  assert.equal(phone.eventsOf("turn.finished").length, 0);
  frame({ type: "session_settled" });
  await waitFor(() => phone.eventsOf("turn.finished").length === 1);
  assert.equal(phone.eventsOf("turn.finished")[0].data.status, "completed");
  frame({ type: "session_settled" });
  await delay(20);
  phone.pump();
  assert.equal(phone.eventsOf("turn.finished").length, 1);

  // error and aborted finish turns; text notification `notify` maps to notice.
  frame({ type: "agent_start" });
  frame({ type: "prompt_result", status: "error", error: { message: "model failed" } });
  await waitFor(() => phone.eventsOf("turn.finished").length === 2);
  assert.deepEqual(phone.eventsOf("turn.finished")[1].data, { workspaceId: wsId, sessionId: "s1", status: "failed", error: "model failed" });
  frame({ type: "agent_start" });
  frame({ type: "prompt_result", status: "aborted" });
  await waitFor(() => phone.eventsOf("turn.finished").length === 3);
  assert.equal(phone.eventsOf("turn.finished")[2].data.status, "aborted");

  frame({ type: "extension_ui_request", method: "notify", message: "ping", notifyType: "error" });
  await waitFor(() => phone.eventsOf("notice").some((e) => e.data.message === "ping"));
  // Unmapped workspace frames are ignored except extension_ui_request (still drops without mapping).
  env.service.handleKernelFrame(env.otherWorkspace, { type: "agent_start" });

  const seqs = phone.events.filter((e) => typeof e.seq === "number").map((e) => e.seq);
  for (let i = 1; i < seqs.length; i += 1) assert.ok(seqs[i] > seqs[i - 1], "seq must increase");
});

test("session.resume replays buffered events or falls back to a snapshot", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  env.runtime.messages = [{ role: "user", content: "one" }, { role: "assistant", content: "two" }];
  env.runtime.state.sessionId = "s2";
  const gap = await phone.request("c-1", "session.resume", { workspaceId: env.workspaceId, sessionId: "s2", lastSeq: 0 });
  assert.equal(gap.result.mode, "snapshot");
  assert.equal(gap.result.snapshot.session.id, "s2");
  assert.equal(gap.result.snapshot.messages.length, 2);

  await attachSession(env, phone, "s1");
  env.service.handleKernelFrame(env.workspace, { type: "agent_start" });
  env.service.handleKernelFrame(env.workspace, { type: "queue_update", steering: ["x"], followUp: [] });
  env.service.handleKernelFrame(env.workspace, { type: "notice", message: "n1" });
  const all = await phone.request("c-2", "session.resume", { workspaceId: env.workspaceId, sessionId: "s1", lastSeq: 0 });
  assert.equal(all.result.mode, "events");
  assert.deepEqual(all.result.events.map((e) => e.event), ["turn.started", "queue.updated", "notice"]);
  assert.deepEqual(all.result.events.map((e) => e.seq), [1, 2, 3]);
  const tail = await phone.request("c-3", "session.resume", { workspaceId: env.workspaceId, sessionId: "s1", lastSeq: 1 });
  assert.deepEqual(tail.result.events.map((e) => e.seq), [2, 3]);
  const none = await phone.request("c-4", "session.resume", { workspaceId: env.workspaceId, sessionId: "s1", lastSeq: 3 });
  assert.deepEqual(none.result, { mode: "events", events: [] });
});

test("session.resume events attach the client and keep sequence across stream cleanup", async (t) => {
  const env = setupEnv(t, { streamCleanupDelayMs: 20 });
  const { phone, keys } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  for (let i = 0; i < 50; i += 1) {
    env.service.handleKernelFrame(env.workspace, { type: "notice", message: `old-${i}` });
  }
  const key = protocol.sessionKey(env.workspaceId, "s1");
  assert.equal(env.service.streams.get(key).seq, 50);
  env.relay.simulateClose(phone.connId);
  await waitFor(() => (env.service.streams.get(key)?.events.length ?? -1) === 0);
  for (let i = 0; i < 60; i += 1) {
    env.service.handleKernelFrame(env.workspace, { type: "notice", message: `new-${i}` });
  }
  const phone2 = new Phone(env, "client-conn-2", keys);
  await phone2.connect({ deviceName: "Pixel-Test", proto: 1 });
  phone2.clear();
  const resumed = await phone2.request("c-resume", "session.resume", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    lastSeq: 50,
  });
  assert.equal(resumed.result.mode, "events");
  assert.equal(resumed.result.events.length, 60);
  assert.equal(resumed.result.events[0].seq, 51);
  assert.equal(resumed.result.events.at(-1).seq, 110);
  env.service.handleKernelFrame(env.workspace, { type: "notice", message: "live" });
  await waitFor(() => phone2.eventsOf("notice").some((e) => e.data.message === "live"));
});

test("switching sessions schedules cleanup of the previous stream", async (t) => {
  const env = setupEnv(t, { streamCleanupDelayMs: 60_000 });
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  const oldKey = protocol.sessionKey(env.workspaceId, "s1");
  await attachSession(env, phone, "s2");
  const oldStream = env.service.streams.get(oldKey);
  assert.ok(oldStream?.timer, "old stream cleanup should be scheduled");
  assert.equal(env.service.streams.get(protocol.sessionKey(env.workspaceId, "s2"))?.timer, undefined);
});

test("large tool payloads are truncated and oversized responses return TOO_LARGE without disconnect", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  phone.clear();
  env.service.handleKernelFrame(env.workspace, {
    type: "tool_execution_end",
    toolCallId: "t1",
    toolName: "bash",
    args: { command: "cat huge" },
    result: { content: [{ type: "text", text: "x".repeat(3 * 1024 * 1024) }] },
    isError: false,
  });
  await waitFor(() => phone.eventsOf("tool").some((e) => e.data.toolCallId === "t1"));
  const tool = phone.eventsOf("tool").find((e) => e.data.toolCallId === "t1");
  assert.equal(tool.data.result.content[0].text.length, normalize.MAX_UNKNOWN_FIELD_CHARS + 1);
  const ping = await phone.request("c-ping", "ping", {});
  assert.equal(ping.result.pong, true);

  env.runtime.messages = Array.from({ length: 30 }, () => ({
    role: "user",
    content: Array.from({ length: 20 }, () => ({ type: "text", text: "y".repeat(16000) })),
  }));
  env.runtime.state.sessionId = "s1";
  const opened = await phone.request("c-open", "session.open", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.equal(opened.error?.code, "TOO_LARGE");
  const ping2 = await phone.request("c-ping-2", "ping", {});
  assert.equal(ping2.result.pong, true);
});

test("kernel exit resolves pending UI requests", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  phone.clear();
  env.service.handleKernelFrame(env.workspace, {
    type: "extension_ui_request",
    id: "ui-exit",
    method: "confirm",
    title: "Run?",
    message: "ls",
  });
  await waitFor(() => phone.eventsOf("ui.request").length === 1);
  env.service.handleKernelExit(env.workspace, 1, null);
  await waitFor(() => phone.eventsOf("ui.resolved").some((e) => e.data.requestId === "ui-exit" && e.data.by === "cancelled"));
  const snap = await phone.request("c-snap", "session.open", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.deepEqual(snap.result.pendingUi, []);
  const again = await phone.request("c-respond", "ui.respond", {
    workspaceId: env.workspaceId,
    sessionId: "s1",
    requestId: "ui-exit",
    response: { confirmed: true },
  });
  assert.equal(again.error.code, "NOT_FOUND");
  assert.ok(
    env.calls.renderer.some((r) => r.channel === "ompbuddy:remote:ui-resolved" && r.payload.requestId === "ui-exit"),
  );
});

test("ui.respond failure resolves the pending request", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  phone.clear();
  env.service.handleKernelFrame(env.workspace, {
    type: "extension_ui_request",
    id: "ui-fail",
    method: "confirm",
    title: "Run?",
    message: "ls",
  });
  await waitFor(() => phone.eventsOf("ui.request").length === 1);
  const original = env.deps.respondUi;
  env.deps.respondUi = () => {
    throw new Error("omp kernel is not running for this workspace");
  };
  try {
    const res = await phone.request("c-respond", "ui.respond", {
      workspaceId: env.workspaceId,
      sessionId: "s1",
      requestId: "ui-fail",
      response: { confirmed: true },
    });
    assert.equal(res.error.code, "INTERNAL");
  } finally {
    env.deps.respondUi = original;
  }
  await waitFor(() => phone.eventsOf("ui.resolved").some((e) => e.data.requestId === "ui-fail" && e.data.by === "cancelled"));
  const snap = await phone.request("c-snap", "session.open", { workspaceId: env.workspaceId, sessionId: "s1" });
  assert.deepEqual(snap.result.pendingUi, []);
});

test("event buffer keeps the newest 1000 events and chunks large responses", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await env.service.handleKernelCommand(env.workspace, { type: "get_state" }, { sessionId: "s1" });
  for (let i = 0; i < 1005; i += 1) {
    env.service.handleKernelFrame(env.workspace, { type: "notice", message: `n${i}`, level: "info" });
  }
  const covered = await phone.request("c-1", "session.resume", { workspaceId: env.workspaceId, sessionId: "s1", lastSeq: 10 });
  assert.equal(covered.result.mode, "events");
  assert.equal(covered.result.events.length, 995);
  assert.equal(covered.result.events[0].seq, 11);
  assert.equal(covered.result.events.at(-1).seq, 1005);
  assert.equal(covered.result.events.at(-1).data.message, "n1004");
  const gap = await phone.request("c-2", "session.resume", { workspaceId: env.workspaceId, sessionId: "s1", lastSeq: 0 });
  assert.equal(gap.result.mode, "snapshot");
});

test("malformed, tampered and unknown frames do not crash the service", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  env.service.handleRelayBinary(Buffer.from([0x01]));
  env.service.handleRelayBinary(Buffer.from([0x02, 0x01, 0x41, 0x42]));
  env.service.handleRelayBinary(frameFor("unknown-conn", Buffer.alloc(32, 1)));
  env.service.handleRelayBinary(frameFor(phone.connId, Buffer.alloc(24, 9)));
  await waitFor(() => hasDrop(env.relay, phone.connId, "auth"));
  // Connection was cleaned up; further requests are ignored.
  const before = env.relay.sent.length;
  phone.sendEnvelope({ v: 1, kind: "req", id: "c-1", method: "ping", params: {} });
  await delay(20);
  assert.equal(env.relay.sent.length, before);
});

test("kernel commands and exit update mappings and notify clients", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  await attachSession(env, phone, "s1");
  await env.service.handleKernelCommand(env.workspace, { type: "get_state" }, { sessionId: "s2" });
  await waitFor(() => phone.eventsOf("session.changed").length === 1);
  assert.deepEqual(phone.eventsOf("session.changed")[0].data, { workspaceId: env.workspaceId, sessionId: "s2", reason: "get_state" });
  // Attach to s2 so session-scoped events reach this connection.
  env.runtime.state.sessionId = "s2";
  const attach = await phone.request("c-attach", "session.open", { workspaceId: env.workspaceId, sessionId: "s2" });
  assert.equal(attach.error, undefined);
  phone.clear();
  await env.service.handleKernelCommand(env.workspace, { type: "open_session" }, {});
  await waitFor(() => phone.eventsOf("session.changed").length === 1);
  assert.deepEqual(phone.eventsOf("session.changed")[0].data, { workspaceId: env.workspaceId, sessionId: "s2", reason: "open_session" });
  env.service.handleKernelExit(env.workspace, 1, null);
  await waitFor(() => phone.eventsOf("turn.finished").some((e) => e.data.error === "kernel exited"));
  assert.equal(phone.eventsOf("turn.finished").at(-1).data.status, "failed");
  assert.equal(env.calls.statuses.at(-1).reason, "kernel_exit");
  // Mapping was cleared: prompt command restores it from kernel state.
  env.runtime.state.sessionId = "s1";
  await env.service.handleKernelCommand(env.workspace, { type: "prompt" }, {});
  env.service.handleKernelFrame(env.workspace, { type: "agent_start" });
  const resumed = await phone.request("c-resume", "session.resume", { workspaceId: env.workspaceId, sessionId: "s1", lastSeq: 0 });
  assert.equal(resumed.result.mode, "events");
  assert.equal(resumed.result.events.some((e) => e.event === "turn.started" && e.data.sessionId === "s1"), true);
});

test("regenerate rotates identity, clears devices and reconnects relay", async (t) => {
  const env = setupEnv(t);
  const { phone } = await pairPhone(env);
  const oldRoom = JSON.parse(fs.readFileSync(path.join(env.tmp, "remote", "identity.json"), "utf8")).room;
  await env.service.regenerate();
  assert.equal(hasDrop(env.relay, phone.connId, "regenerated"), true);
  const identity = JSON.parse(fs.readFileSync(path.join(env.tmp, "remote", "identity.json"), "utf8"));
  assert.notEqual(identity.room, oldRoom);
  assert.equal(env.service.getStatus().devices.length, 0);
  assert.equal(env.relays.at(-1).opts.room, identity.room);
});

test("remote store persists identity/devices atomically and keeps registration key", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "omp-remote-store-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const store = new RemoteStore(tmp);
  const identity = store.loadIdentity();
  assert.equal(identity.v, 1);
  assert.equal(identity.room.length, 43);
  assert.equal(store.loadIdentity().room, identity.room);
  const dir = path.join(tmp, "remote");
  fs.writeFileSync(path.join(dir, "identity.json"), "{broken");
  const regenerated = store.loadIdentity();
  assert.notEqual(regenerated.room, identity.room);
  assert.equal(
    fs.readdirSync(dir).some((name) => name.startsWith("identity.json.corrupt-")),
    true,
  );
  const pub = noise.generateKeyPair().publicKey.toString("base64");
  store.saveDevices([
    { id: "dev-a", name: "Old", publicKey: pub, pairedAt: 10 },
    { id: "dev-a", name: "New", publicKey: pub, pairedAt: 20, lastSeenAt: 30 },
  ]);
  assert.deepEqual(store.loadDevices(), [{ id: "dev-a", name: "New", publicKey: pub, pairedAt: 20, lastSeenAt: 30 }]);
  store.setRegistrationKey("reg-secret");
  assert.equal(store.getRegistrationKey(), "reg-secret");
  const reset = store.resetIdentityAndDevices();
  assert.notEqual(reset.room, regenerated.room);
  assert.deepEqual(store.loadDevices(), []);
  assert.equal(store.getRegistrationKey(), "reg-secret");
  store.setRegistrationKey("");
  assert.equal(store.getRegistrationKey(), undefined);
});

test("relay URL defaults to official endpoint, allows self-host override and falls back when cleared", async (t) => {
  const env = setupEnv(t, { relayUrl: null, officialRegistrationKey: "official-key" });
  assert.equal(env.service.getStatus().relayUrl, protocol.DEFAULT_REMOTE_RELAY_URL);
  assert.equal(env.relay.opts.url, protocol.DEFAULT_REMOTE_RELAY_URL);
  assert.equal(env.relay.opts.registrationKey, "official-key");
  assert.equal(env.service.getStatus().hasRegistrationKey, true);
  const { offer } = await createOffer(env);
  assert.equal(offer.relay, protocol.DEFAULT_REMOTE_RELAY_URL);

  // Self-hosted relay must not receive the official registration key.
  env.settings.remoteRelayUrl = "wss://self-hosted.example.com";
  env.service.applySettings();
  assert.equal(env.service.getStatus().relayUrl, "wss://self-hosted.example.com");
  assert.equal(env.relay.opts.url, "wss://self-hosted.example.com");
  assert.equal(env.relay.opts.registrationKey, undefined);
  assert.equal(env.service.getStatus().hasRegistrationKey, false);

  // A user-saved key overrides the built-in key for any relay.
  env.service.setRegistrationKey("self-key");
  env.service.applySettings();
  assert.equal(env.relay.opts.registrationKey, "self-key");
  assert.equal(env.service.getStatus().hasRegistrationKey, true);

  // Clearing the saved key restores the official key only on the official URL.
  env.service.setRegistrationKey("");
  env.service.applySettings();
  assert.equal(env.relay.opts.registrationKey, undefined);
  env.settings.remoteRelayUrl = "";
  env.service.applySettings();
  assert.equal(env.service.getStatus().relayUrl, protocol.DEFAULT_REMOTE_RELAY_URL);
  assert.equal(env.relay.opts.url, protocol.DEFAULT_REMOTE_RELAY_URL);
  assert.equal(env.relay.opts.registrationKey, "official-key");
});

test("settings normalization keeps remote fields and normalizes relay URLs", () => {
  const settings = normalizeSettings({
    remoteEnabled: true,
    remoteRelayUrl: " https://relay.example.com/path/ ",
  });
  assert.equal(settings.remoteEnabled, true);
  assert.equal(settings.remoteRelayUrl, "wss://relay.example.com/path");
  assert.equal(normalizeSettings({ remoteRelayUrl: "http://localhost:8787/" }).remoteRelayUrl, "ws://localhost:8787");
  assert.equal(normalizeSettings({ remoteRelayUrl: "ftp://x" }).remoteRelayUrl, undefined);
  assert.equal(normalizeSettings({ remoteRelayUrl: "not a url" }).remoteRelayUrl, undefined);
  assert.equal(normalizeSettings({ remoteEnabled: "yes" }).remoteEnabled, undefined);
});

test("relay client registers, forwards messages and handles close codes", async () => {
  const sockets = [];
  class FakeSocket {
    constructor(url, opts) {
      this.url = url;
      this.opts = opts;
      this.readyState = 0;
      this.sent = [];
      this.handlers = {};
      sockets.push(this);
    }
    on(event, cb) {
      (this.handlers[event] ||= []).push(cb);
    }
    emit(event, ...args) {
      for (const cb of this.handlers[event] || []) cb(...args);
    }
    send(data) {
      this.sent.push(data);
    }
    close(code, reason) {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.emit("close", code || 1000, Buffer.from(reason || ""));
    }
    open() {
      this.readyState = 1;
      this.emit("open");
    }
  }
  const events = { statuses: [], texts: [], binaries: [], closes: [] };
  const client = new RelayClient({
    url: "https://relay.example.com/",
    room: "r".repeat(43),
    registrationKey: "sekret",
    WebSocketImpl: FakeSocket,
    onText: (msg) => events.texts.push(msg),
    onBinary: (data) => events.binaries.push(data),
    onClose: (info) => events.closes.push(info),
    onStatus: (status, error) => events.statuses.push({ status, error }),
  });
  client.start();
  assert.equal(sockets.length, 1);
  const socket = sockets[0];
  assert.match(socket.url, /^wss:\/\/relay\.example\.com\/v1\/agent\?th=[0-9a-f]{64}$/);
  assert.equal(socket.opts.perMessageDeflate, false);
  assert.equal(client.connected, false);
  assert.equal(client.sendText("early"), false);
  socket.open();
  assert.deepEqual(JSON.parse(socket.sent[0]), { t: "register", proto: 1, key: "sekret" });
  socket.emit("message", Buffer.from(JSON.stringify({ t: "registered", proto: 1 })), false);
  assert.equal(client.connected, true);
  assert.equal(client.sendText("hello"), true);
  assert.equal(client.sendBinary(Buffer.from([1, 2, 3])), true);
  assert.equal(socket.sent[1], "hello");
  assert.deepEqual(socket.sent[2], Buffer.from([1, 2, 3]));
  socket.emit("message", Buffer.from('{"t":"open","connId":"abc"}'), false);
  socket.emit("message", Buffer.from([9, 9]), true);
  assert.deepEqual(events.texts, ['{"t":"open","connId":"abc"}']);
  assert.deepEqual(events.binaries[0], Buffer.from([9, 9]));
  // 4003 (bad registration key) stops automatic reconnect.
  socket.close(4003, "auth");
  assert.equal(client.connected, false);
  assert.equal(events.closes.at(-1).code, 4003);
  assert.equal(events.closes.at(-1).willReconnect, false);
  assert.equal(events.statuses.at(-1).status, "error");
  client.stop();

  // 4000 (replaced) schedules a reconnect, cleaned by stop().
  const second = new RelayClient({
    url: "ws://127.0.0.1:8787",
    room: "r".repeat(43),
    WebSocketImpl: FakeSocket,
    onText: () => {},
    onBinary: () => {},
    onClose: (info) => events.closes.push(info),
    onStatus: () => {},
  });
  second.start();
  const s2 = sockets.at(-1);
  s2.open();
  s2.emit("message", Buffer.from(JSON.stringify({ t: "registered", proto: 1 })), false);
  s2.close(4000, "replaced");
  assert.equal(events.closes.at(-1).code, 4000);
  assert.equal(events.closes.at(-1).willReconnect, true);
  second.stop();
  assert.equal(sockets.length, 2);
});
