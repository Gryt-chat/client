/* eslint-disable @typescript-eslint/ban-types -- reads lines GrytRS wrote and JSON from disk, checked before use */
import type { HistoryRecord } from "@gryt/crypto";

/* The Electron side of the GrytRS handover lines (docs/HANDOVER.md in Gryt-chat/grytrs). */

export const HANDOVER_PROTOCOL = 1;
const MAX_RECORDS = 1000;
const MAX_BATCH_BYTES = 2 << 20;

export type FromGrytRS =
  | { t: "hello"; version: string }
  | { t: "saved"; case: "fresh" | "same" | "added" }
  | { t: "signIn"; userCode: string; binding: string }
  | { t: "device"; host: string; deviceId: string }
  | { t: "full"; host: string }
  | { t: "confirmed"; servers: { host: string; signedIn: boolean }[]; history: number }
  | { t: "failed"; reason: string };

const text = (v: unknown) => typeof v === "string" && v !== "";

/** Null for anything this side doesn't know, which the protocol says to skip. */
export function readGrytRSLine(m: unknown): FromGrytRS | null {
  if (typeof m !== "object" || m === null) return null;
  const v = m as Record<string, unknown>;
  switch (v.t) {
    case "hello":
      return typeof v.version === "string" ? { t: "hello", version: v.version } : null;
    case "saved":
      return v.case === "fresh" || v.case === "same" || v.case === "added" ? { t: "saved", case: v.case } : null;
    case "signIn":
      return text(v.userCode) && text(v.binding) ? { t: "signIn", userCode: v.userCode as string, binding: v.binding as string } : null;
    case "device":
      return text(v.host) && text(v.deviceId) ? { t: "device", host: v.host as string, deviceId: v.deviceId as string } : null;
    case "full":
      return text(v.host) ? { t: "full", host: v.host as string } : null;
    case "confirmed": {
      if (!Array.isArray(v.servers)) return null;
      const servers = v.servers.filter(
        (s): s is { host: string; signedIn: boolean } => typeof s === "object" && s !== null && text(s.host) && typeof s.signedIn === "boolean",
      );
      return { t: "confirmed", servers: servers.map(({ host, signedIn }) => ({ host, signedIn })), history: typeof v.history === "number" ? v.history : 0 };
    }
    case "failed":
      return { t: "failed", reason: typeof v.reason === "string" ? v.reason : "other" };
    default:
      return null;
  }
}

const SIGN_IN_KEYS = /^(accessToken_|refreshToken_|fileToken_)|^gryt_electron_tokens$/;

/** gryt-global.json as GrytRS takes it: strings only, and never a token. */
export function globalForGrytRS(global: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(global)) {
    if (typeof v === "string" && !SIGN_IN_KEYS.test(k)) out[k] = v;
  }
  return out;
}

/** users/<id>.json without the server list, which goes in the envelope, or anything that reads like a secret. */
export function userForGrytRS(user: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(user)) {
    if (k !== "servers" && !/token|secret|password/i.test(k)) out[k] = v;
  }
  return out;
}

/** History records in lines of at most 1000 records and about 2 MiB, well under the 4 MiB line cap. */
export function historyBatches(records: readonly HistoryRecord[]): HistoryRecord[][] {
  const out: HistoryRecord[][] = [];
  let batch: HistoryRecord[] = [];
  let bytes = 0;
  for (const r of records) {
    const size = JSON.stringify(r).length;
    if (batch.length && (batch.length >= MAX_RECORDS || bytes + size > MAX_BATCH_BYTES)) {
      out.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(r);
    bytes += size;
  }
  if (batch.length) out.push(batch);
  return out;
}

/** Where Electron may retire its device: everywhere when GrytRS already was this person, else only where GrytRS got into the DMs. */
export function hostsToRetire(same: boolean, hosts: readonly string[], addedTo: ReadonlySet<string>): string[] {
  return same ? [...hosts] : hosts.filter((h) => addedTo.has(h));
}

export function everyServerSignedIn(servers: readonly { signedIn: boolean }[], handedOver: number): boolean {
  return servers.length === handedOver && servers.every((s) => s.signedIn);
}
