const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const crypto = require("../out/debug/electron/remote/crypto.js");

const vectors = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "remote-noise-vectors.json"), "utf8"));
const fromB64 = (value) => Buffer.from(value, "base64");

function vectorKeys() {
  const keys = vectors.keys;
  return {
    initiatorStatic: { publicKey: fromB64(keys.initiatorStaticPublic), privateKey: fromB64(keys.initiatorStaticPrivate) },
    responderStatic: { publicKey: fromB64(keys.responderStaticPublic), privateKey: fromB64(keys.responderStaticPrivate) },
    initiatorEphemeral: { publicKey: fromB64(keys.initiatorEphemeralPublic), privateKey: fromB64(keys.initiatorEphemeralPrivate) },
    responderEphemeral: { publicKey: fromB64(keys.responderEphemeralPublic), privateKey: fromB64(keys.responderEphemeralPrivate) },
  };
}

function runVectorHandshake() {
  const keys = vectorKeys();
  const payload = Buffer.from(vectors.handshake.msg3Payload, "utf8");
  const initiator = crypto.createInitiator(keys.initiatorStatic, {
    ephemeralKeys: keys.initiatorEphemeral,
    payload,
  });
  const responder = crypto.createResponder(keys.responderStatic, initiator.msg1, {
    ephemeralKeys: keys.responderEphemeral,
  });
  const m2 = initiator.processMessage2(responder.msg2);
  const m3 = responder.processMessage3(m2.msg3);
  return { initiator, responder, initiatorTransport: initiator.finalize(), responderTransport: responder.finalize(), m2, m3, payload };
}

test("Noise XX handshake matches cross-language vectors byte for byte", () => {
  const keys = vectorKeys();
  const { initiatorTransport, responderTransport, m2, m3, payload } = runVectorHandshake();
  assert.equal(initiatorTransport !== null, true);
  assert.equal(m2.msg3.toString("base64"), vectors.handshake.msg3);
  assert.deepEqual(m2.remoteStatic, keys.responderStatic.publicKey);
  assert.deepEqual(m3.remoteStatic, keys.initiatorStatic.publicKey);
  assert.deepEqual(m3.payload, payload);
  // Re-run to capture msg1/msg2 produced by the helpers.
  const init = crypto.createInitiator(keys.initiatorStatic, { ephemeralKeys: keys.initiatorEphemeral, payload });
  assert.equal(init.msg1.toString("base64"), vectors.handshake.msg1);
  const resp = crypto.createResponder(keys.responderStatic, init.msg1, { ephemeralKeys: keys.responderEphemeral });
  assert.equal(resp.msg2.toString("base64"), vectors.handshake.msg2);
  assert.ok(initiatorTransport);
  assert.ok(responderTransport);
});

test("transport encryption/decryption matches vectors across nonces and directions", () => {
  const { initiatorTransport, responderTransport } = runVectorHandshake();
  const [first, second, third] = vectors.transport;
  const ct0 = initiatorTransport.encrypt(Buffer.from(first.plaintext, "utf8"));
  assert.equal(ct0.toString("base64"), first.ciphertext);
  assert.equal(responderTransport.decrypt(ct0).toString("utf8"), first.plaintext);
  const rt0 = responderTransport.encrypt(Buffer.from(second.plaintext, "utf8"));
  assert.equal(rt0.toString("base64"), second.ciphertext);
  assert.equal(initiatorTransport.decrypt(rt0).toString("utf8"), second.plaintext);
  const ct1 = initiatorTransport.encrypt(Buffer.from(third.plaintext, "utf8"));
  assert.equal(ct1.toString("base64"), third.ciphertext);
  assert.equal(responderTransport.decrypt(ct1).toString("utf8"), third.plaintext);
});

test("tampered ciphertext, wrong key and replayed nonce are rejected", () => {
  const { initiatorTransport, responderTransport } = runVectorHandshake();
  const ct = initiatorTransport.encrypt(Buffer.from("hello", "utf8"));
  const tampered = Buffer.from(ct);
  tampered[0] ^= 0xff;
  assert.throws(() => responderTransport.decrypt(tampered));
  assert.throws(() => initiatorTransport.decrypt(ct));
  // Replaying the same ciphertext fails once the nonce has advanced; a fresh handshake with different ephemerals rejects it too.
  assert.equal(responderTransport.decrypt(ct).toString("utf8"), "hello");
  assert.throws(() => responderTransport.decrypt(ct));
  const keys = vectorKeys();
  const init2 = crypto.createInitiator(keys.initiatorStatic, { payload: Buffer.from("x") });
  const resp2 = crypto.createResponder(keys.responderStatic, init2.msg1);
  const m2 = init2.processMessage2(resp2.msg2);
  resp2.processMessage3(m2.msg3);
  init2.finalize();
  const fresh = resp2.finalize();
  assert.throws(() => fresh.decrypt(ct));
  // Wrong remote static key in msg2 fails authentication.
  const wrong = Buffer.from(resp2.msg2);
  wrong[40] ^= 0x01;
  const init3 = crypto.createInitiator(keys.initiatorStatic, { ephemeralKeys: keys.initiatorEphemeral, payload: Buffer.from("x") });
  assert.throws(() => init3.processMessage2(wrong));
});

test("random handshakes and message roundtrip 50 times", () => {
  for (let i = 0; i < 50; i += 1) {
    const initStatic = crypto.generateKeyPair();
    const respStatic = crypto.generateKeyPair();
    assert.deepEqual(crypto.publicKeyFromPrivate(initStatic.privateKey), initStatic.publicKey);
    const init = crypto.createInitiator(initStatic, { payload: Buffer.from(`hello-${i}`) });
    const resp = crypto.createResponder(respStatic, init.msg1);
    const m2 = init.processMessage2(resp.msg2);
    const m3 = resp.processMessage3(m2.msg3);
    assert.deepEqual(m2.remoteStatic, respStatic.publicKey);
    assert.equal(m3.payload.toString("utf8"), `hello-${i}`);
    const it = init.finalize();
    const rt = resp.finalize();
    for (let j = 0; j < 3; j += 1) {
      const a = Buffer.from(`init-${i}-${j}`);
      const b = Buffer.from(`resp-${i}-${j}`);
      assert.deepEqual(rt.decrypt(it.encrypt(a)), a);
      assert.deepEqual(it.decrypt(rt.encrypt(b)), b);
    }
  }
});

test("plaintext larger than 65535 bytes is rejected", () => {
  const keys = vectorKeys();
  const init = crypto.createInitiator(keys.initiatorStatic, { ephemeralKeys: keys.initiatorEphemeral, payload: Buffer.from("x") });
  const resp = crypto.createResponder(keys.responderStatic, init.msg1, { ephemeralKeys: keys.responderEphemeral });
  const m2 = init.processMessage2(resp.msg2);
  resp.processMessage3(m2.msg3);
  const it = init.finalize();
  resp.finalize();
  assert.throws(() => it.encrypt(Buffer.alloc(65536, 1)));
  assert.doesNotThrow(() => it.encrypt(Buffer.alloc(65535, 1)));
});

test("malformed handshake messages throw", () => {
  const keys = vectorKeys();
  assert.throws(() => crypto.createResponder(keys.responderStatic, Buffer.alloc(10)));
  const init = crypto.createInitiator(keys.initiatorStatic, { ephemeralKeys: keys.initiatorEphemeral, payload: Buffer.from("x") });
  assert.throws(() => init.processMessage2(Buffer.alloc(10)));
  assert.throws(() => init.finalize());
});
