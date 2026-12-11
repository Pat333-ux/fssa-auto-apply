import crypto from "node:crypto";

export function sha256Prefixed(input: string | Buffer): string {
  const digest = crypto.createHash("sha256").update(input).digest("hex");
  return `sha256:${digest}`;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new TypeError("Value cannot be represented as JSON");
    return serialized;
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }

  if (typeof value !== "object") {
    throw new TypeError("Value cannot be represented as JSON");
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));

  return `{${entries
    .map(([key, entryValue]) => `${JSON.stringify(key)}:${canonicalJson(entryValue)}`)
    .join(",")}}`;
}

export function computeHmacSignature(secret: string, timestampSeconds: string, rawBody: string): string {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`${timestampSeconds}.${rawBody}`)
    .digest("hex");
  return `sha256=${digest}`;
}

export function verifyHmacSignature(params: {
  secret: string;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
  rawBody: string;
  maxSkewSeconds: number;
  nowEpochSeconds?: number;
}): boolean {
  const { secret, timestampHeader, signatureHeader, rawBody, maxSkewSeconds } = params;
  if (!timestampHeader || !signatureHeader || !/^\d+$/.test(timestampHeader)) return false;

  const timestamp = Number(timestampHeader);
  if (!Number.isSafeInteger(timestamp)) return false;

  const signatureMatch = /^sha256=([a-f0-9]{64})$/i.exec(signatureHeader);
  if (!signatureMatch) return false;

  const now = params.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > maxSkewSeconds) return false;

  const expected = Buffer.from(
    crypto
      .createHmac("sha256", secret)
      .update(`${timestampHeader}.${rawBody}`)
      .digest("hex"),
    "hex"
  );
  const received = Buffer.from(signatureMatch[1], "hex");
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}
