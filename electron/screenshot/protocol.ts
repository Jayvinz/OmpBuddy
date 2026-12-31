export type ParsedCandidate =
  | { kind: "window"; windowId: number }
  | { kind: "display"; displayId?: number };

export function parseCandidateId(candidateId: string): ParsedCandidate | undefined {
  if (candidateId === "display") return { kind: "display" };
  const match = /^(window|display):(-?\d+)$/.exec(candidateId);
  if (!match) return undefined;
  const id = Number(match[2]);
  if (!Number.isSafeInteger(id)) return undefined;
  return match[1] === "window" ? { kind: "window", windowId: id } : { kind: "display", displayId: id };
}

export function pngBufferFromPayload(payload: unknown): Buffer | undefined {
  if (Buffer.isBuffer(payload)) return payload;
  if (payload instanceof Uint8Array) {
    return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  if (payload instanceof ArrayBuffer) return Buffer.from(payload);
  if (Array.isArray(payload) && payload.every((item) => typeof item === "number")) {
    return Buffer.from(payload);
  }
  return undefined;
}

export function hasPngSignature(buffer: Buffer): boolean {
  return (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  );
}
