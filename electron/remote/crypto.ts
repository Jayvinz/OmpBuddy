import * as crypto from "node:crypto";
import { chacha20poly1305 } from "@noble/ciphers/chacha.js";

export const NOISE_PROTOCOL = "Noise_XX_25519_ChaChaPoly_SHA256";
const PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");
const SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const EMPTY = Buffer.alloc(0);

export interface KeyPair {
  publicKey: Buffer;
  privateKey: Buffer;
}

export interface NoiseTransport {
  encrypt(plaintext: Buffer): Buffer;
  decrypt(ciphertext: Buffer): Buffer;
}

export interface InitiatorHandshake {
  msg1: Buffer;
  processMessage2(msg2: Buffer): { msg3: Buffer; remoteStatic: Buffer; payload: Buffer };
  finalize(): NoiseTransport;
}

export interface ResponderHandshake {
  msg2: Buffer;
  processMessage3(msg3: Buffer): { remoteStatic: Buffer; payload: Buffer };
  finalize(): NoiseTransport;
}

function privateKeyObject(raw: Buffer): crypto.KeyObject {
  if (raw.length !== 32) throw new Error("invalid X25519 private key length");
  return crypto.createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, raw]), format: "der", type: "pkcs8" });
}

function publicKeyObject(raw: Buffer): crypto.KeyObject {
  if (raw.length !== 32) throw new Error("invalid X25519 public key length");
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: "der", type: "spki" });
}

export function generateKeyPair(): KeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("x25519");
  return {
    publicKey: publicKey.export({ format: "der", type: "spki" }).subarray(-32),
    privateKey: privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32),
  };
}

export function publicKeyFromPrivate(privateKey: Buffer): Buffer {
  const derived = crypto.createPublicKey(privateKeyObject(privateKey));
  return derived.export({ format: "der", type: "spki" }).subarray(-32);
}

export function dh(privateKey: Buffer, publicKey: Buffer): Buffer {
  return crypto.diffieHellman({ privateKey: privateKeyObject(privateKey), publicKey: publicKeyObject(publicKey) });
}

function hkdf2(ck: Buffer, ikm: Buffer): { first: Buffer; second: Buffer } {
  const temp = crypto.createHmac("sha256", ck).update(ikm).digest();
  const first = crypto.createHmac("sha256", temp).update(Buffer.from([0x01])).digest();
  const second = crypto.createHmac("sha256", temp).update(Buffer.concat([first, Buffer.from([0x02])])).digest();
  return { first, second };
}

class CipherState {
  private key: Buffer | null = null;
  private nonce = 0;

  initializeKey(key: Buffer | null): void {
    this.key = key;
    this.nonce = 0;
  }

  private nonceBytes(): Buffer {
    const buf = Buffer.alloc(12);
    buf.writeBigUInt64LE(BigInt(this.nonce), 4);
    return buf;
  }

  encryptWithAd(plaintext: Buffer, ad: Buffer): Buffer {
    if (!this.key) return Buffer.from(plaintext);
    // Electron's BoringSSL build omits chacha20-poly1305, so use pure-JS @noble/ciphers.
    const out = chacha20poly1305(this.key, this.nonceBytes(), ad).encrypt(plaintext);
    this.nonce += 1;
    return Buffer.from(out);
  }

  decryptWithAd(ciphertext: Buffer, ad: Buffer): Buffer {
    if (!this.key) return Buffer.from(ciphertext);
    if (ciphertext.length < 16) throw new Error("ciphertext too short");
    let out: Uint8Array;
    try {
      out = chacha20poly1305(this.key, this.nonceBytes(), ad).decrypt(ciphertext);
    } catch {
      throw new Error("decryption failed");
    }
    this.nonce += 1;
    return Buffer.from(out);
  }
}

class SymmetricState {
  h: Buffer;
  ck: Buffer;
  private cipher = new CipherState();

  constructor() {
    const protocol = Buffer.from(NOISE_PROTOCOL, "utf8");
    if (protocol.length !== 32) throw new Error("protocol name must be 32 bytes");
    this.h = protocol;
    this.ck = Buffer.from(protocol);
  }

  mixHash(data: Buffer): void {
    this.h = crypto.createHash("sha256").update(this.h).update(data).digest();
  }

  mixKey(ikm: Buffer): void {
    const { first, second } = hkdf2(this.ck, ikm);
    this.ck = first;
    this.cipher.initializeKey(second);
  }

  encryptAndHash(plaintext: Buffer): Buffer {
    const ciphertext = this.cipher.encryptWithAd(plaintext, this.h);
    this.mixHash(ciphertext);
    return ciphertext;
  }

  decryptAndHash(ciphertext: Buffer): Buffer {
    const plaintext = this.cipher.decryptWithAd(ciphertext, this.h);
    this.mixHash(ciphertext);
    return plaintext;
  }

  split(): { first: Buffer; second: Buffer } {
    return hkdf2(this.ck, EMPTY);
  }
}

class Transport implements NoiseTransport {
  private send: CipherState;
  private recv: CipherState;

  constructor(sendKey: Buffer, recvKey: Buffer) {
    this.send = new CipherState();
    this.send.initializeKey(sendKey);
    this.recv = new CipherState();
    this.recv.initializeKey(recvKey);
  }

  encrypt(plaintext: Buffer): Buffer {
    if (plaintext.length > 65535) throw new Error("plaintext exceeds 65535 bytes");
    return this.send.encryptWithAd(plaintext, EMPTY);
  }

  decrypt(ciphertext: Buffer): Buffer {
    return this.recv.decryptWithAd(ciphertext, EMPTY);
  }
}

export function createInitiator(
  staticKeys: KeyPair,
  opts?: { ephemeralKeys?: KeyPair; payload?: Buffer },
): InitiatorHandshake {
  const state = new SymmetricState();
  const ephemeral = opts?.ephemeralKeys ?? generateKeyPair();
  const msg1 = Buffer.from(ephemeral.publicKey);
  state.mixHash(ephemeral.publicKey);
  state.encryptAndHash(EMPTY);

  let remoteEphemeral: Buffer | null = null;
  let finished = false;
  let transport: NoiseTransport | null = null;

  return {
    msg1,
    processMessage2(msg2: Buffer) {
      if (msg2.length < 32 + 48 + 16) throw new Error("msg2 too short");
      let offset = 0;
      const re = msg2.subarray(offset, offset + 32);
      offset += 32;
      state.mixHash(re);
      state.mixKey(dh(ephemeral.privateKey, re));
      const encStatic = msg2.subarray(offset, offset + 48);
      offset += 48;
      const remoteStatic = Buffer.from(state.decryptAndHash(encStatic));
      state.mixKey(dh(ephemeral.privateKey, remoteStatic));
      const payload = Buffer.from(state.decryptAndHash(msg2.subarray(offset)));
      remoteEphemeral = re;
      const encLocalStatic = state.encryptAndHash(staticKeys.publicKey);
      state.mixKey(dh(staticKeys.privateKey, remoteEphemeral));
      const encPayload = state.encryptAndHash(opts?.payload ?? EMPTY);
      finished = true;
      return { msg3: Buffer.concat([encLocalStatic, encPayload]), remoteStatic, payload };
    },
    finalize() {
      if (!finished || !remoteEphemeral) throw new Error("handshake not complete");
      if (!transport) {
        const { first, second } = state.split();
        transport = new Transport(first, second);
      }
      return transport;
    },
  };
}

export function createResponder(
  staticKeys: KeyPair,
  msg1: Buffer,
  opts?: { ephemeralKeys?: KeyPair; payload?: Buffer },
): ResponderHandshake {
  if (msg1.length < 32) throw new Error("msg1 too short");
  const state = new SymmetricState();
  const remoteEphemeral = msg1.subarray(0, 32);
  const ephemeral = opts?.ephemeralKeys ?? generateKeyPair();
  state.mixHash(remoteEphemeral);
  state.decryptAndHash(msg1.subarray(32));

  const msg2Parts: Buffer[] = [Buffer.from(ephemeral.publicKey)];
  state.mixHash(ephemeral.publicKey);
  state.mixKey(dh(ephemeral.privateKey, remoteEphemeral));
  msg2Parts.push(state.encryptAndHash(staticKeys.publicKey));
  state.mixKey(dh(staticKeys.privateKey, remoteEphemeral));
  msg2Parts.push(state.encryptAndHash(opts?.payload ?? EMPTY));
  const msg2 = Buffer.concat(msg2Parts);

  let remoteStatic: Buffer | null = null;
  let finished = false;
  let transport: NoiseTransport | null = null;

  return {
    msg2,
    processMessage3(msg3: Buffer) {
      if (msg3.length < 48 + 16) throw new Error("msg3 too short");
      const rs = Buffer.from(state.decryptAndHash(msg3.subarray(0, 48)));
      state.mixKey(dh(ephemeral.privateKey, rs));
      const payload = Buffer.from(state.decryptAndHash(msg3.subarray(48)));
      remoteStatic = rs;
      finished = true;
      return { remoteStatic: rs, payload };
    },
    finalize() {
      if (!finished || !remoteStatic) throw new Error("handshake not complete");
      if (!transport) {
        const { first, second } = state.split();
        transport = new Transport(second, first);
      }
      return transport;
    },
  };
}
