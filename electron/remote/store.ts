import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { generateKeyPair, publicKeyFromPrivate } from "./crypto";
import { base64urlEncode, decodeStandardBase64, isBase64UrlToken, isRecord } from "./protocol";

export interface RemoteIdentity {
  v: 1;
  publicKey: string;
  privateKey: string;
  room: string;
  createdAt: number;
}

export interface RemoteDeviceRecord {
  id: string;
  name: string;
  publicKey: string;
  pairedAt: number;
  lastSeenAt?: number;
}

function chmodSafe(file: string, mode: number): void {
  if (process.platform === "win32") return;
  try {
    fs.chmodSync(file, mode);
  } catch {
    /* permissions are best-effort on unusual filesystems */
  }
}

function writeFileAtomic(file: string, content: string, mode: number): void {
  const temp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(temp, content, { encoding: "utf8", mode });
  try {
    fs.renameSync(temp, file);
  } catch (err) {
    try {
      fs.rmSync(temp, { force: true });
    } catch {
      /* best-effort cleanup */
    }
    throw err;
  }
  chmodSafe(file, mode);
}

export class RemoteStore {
  readonly dir: string;
  readonly identityFile: string;
  readonly devicesFile: string;
  readonly registrationKeyFile: string;

  constructor(userDataDir: string) {
    this.dir = path.join(userDataDir, "remote");
    this.identityFile = path.join(this.dir, "identity.json");
    this.devicesFile = path.join(this.dir, "devices.json");
    this.registrationKeyFile = path.join(this.dir, "registration-key");
    fs.mkdirSync(this.dir, { recursive: true });
    chmodSafe(this.dir, 0o700);
  }

  private quarantine(file: string, label: string): void {
    if (!fs.existsSync(file)) return;
    const target = `${file}.corrupt-${Date.now()}`;
    try {
      fs.renameSync(file, target);
      console.warn(`[remote] ${label} 已损坏，已备份为 ${path.basename(target)} 并重新生成`);
    } catch {
      try {
        fs.rmSync(file, { force: true });
      } catch {
        /* best-effort cleanup */
      }
    }
  }

  private parseIdentity(raw: unknown): RemoteIdentity | null {
    if (!isRecord(raw) || raw.v !== 1) return null;
    const publicKey = decodeStandardBase64(raw.publicKey, 32);
    const privateKey = decodeStandardBase64(raw.privateKey, 32);
    if (!publicKey || !privateKey) return null;
    if (!isBase64UrlToken(raw.room, 32)) return null;
    if (typeof raw.createdAt !== "number" || !Number.isFinite(raw.createdAt)) return null;
    try {
      if (!publicKeyFromPrivate(privateKey).equals(publicKey)) return null;
    } catch {
      return null;
    }
    return {
      v: 1,
      publicKey: raw.publicKey as string,
      privateKey: raw.privateKey as string,
      room: raw.room,
      createdAt: raw.createdAt,
    };
  }

  private generateIdentity(): RemoteIdentity {
    const keys = generateKeyPair();
    const identity: RemoteIdentity = {
      v: 1,
      publicKey: keys.publicKey.toString("base64"),
      privateKey: keys.privateKey.toString("base64"),
      room: base64urlEncode(crypto.randomBytes(32)),
      createdAt: Date.now(),
    };
    writeFileAtomic(this.identityFile, `${JSON.stringify(identity, null, 2)}\n`, 0o600);
    return identity;
  }

  loadIdentity(): RemoteIdentity {
    try {
      const raw = JSON.parse(fs.readFileSync(this.identityFile, "utf8")) as unknown;
      const identity = this.parseIdentity(raw);
      if (identity) return identity;
      this.quarantine(this.identityFile, "identity.json");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") this.quarantine(this.identityFile, "identity.json");
    }
    return this.generateIdentity();
  }

  loadDevices(): RemoteDeviceRecord[] {
    try {
      const raw = JSON.parse(fs.readFileSync(this.devicesFile, "utf8")) as unknown;
      if (!isRecord(raw) || raw.v !== 1 || !Array.isArray(raw.devices)) throw new Error("invalid devices file");
      return this.normalizeDevices(raw.devices);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") this.quarantine(this.devicesFile, "devices.json");
      return [];
    }
  }

  private normalizeDevices(list: unknown[]): RemoteDeviceRecord[] {
    const byId = new Map<string, RemoteDeviceRecord>();
    for (const item of list) {
      if (!isRecord(item)) continue;
      if (typeof item.id !== "string" || !item.id.trim()) continue;
      if (!decodeStandardBase64(item.publicKey, 32)) continue;
      if (typeof item.name !== "string" || !item.name.trim()) continue;
      if (typeof item.pairedAt !== "number" || !Number.isFinite(item.pairedAt)) continue;
      const record: RemoteDeviceRecord = {
        id: item.id,
        name: item.name.trim().slice(0, 64),
        publicKey: item.publicKey as string,
        pairedAt: item.pairedAt,
      };
      if (typeof item.lastSeenAt === "number" && Number.isFinite(item.lastSeenAt)) record.lastSeenAt = item.lastSeenAt;
      byId.set(record.id, record);
    }
    return [...byId.values()];
  }

  saveDevices(devices: RemoteDeviceRecord[]): void {
    const normalized = this.normalizeDevices(devices);
    const payload = { v: 1, devices: normalized };
    writeFileAtomic(this.devicesFile, `${JSON.stringify(payload, null, 2)}\n`, 0o600);
  }

  getRegistrationKey(): string | undefined {
    try {
      const raw = fs.readFileSync(this.registrationKeyFile, "utf8").trim();
      return raw || undefined;
    } catch {
      return undefined;
    }
  }

  setRegistrationKey(key: string | null | undefined): void {
    const trimmed = typeof key === "string" ? key.trim() : "";
    if (!trimmed) {
      try {
        fs.rmSync(this.registrationKeyFile, { force: true });
      } catch {
        /* best-effort cleanup */
      }
      return;
    }
    writeFileAtomic(this.registrationKeyFile, `${trimmed}\n`, 0o600);
  }

  resetIdentityAndDevices(): RemoteIdentity {
    for (const file of [this.identityFile, this.devicesFile]) {
      try {
        fs.rmSync(file, { force: true });
      } catch {
        /* regeneration overwrites below */
      }
    }
    this.saveDevices([]);
    return this.generateIdentity();
  }
}
