/* eslint-disable @typescript-eslint/ban-types -- reads lines GrytRS wrote and JSON from disk, checked before use */
import type { HistoryRecord } from "@gryt/crypto";

/* The Electron side of the GrytRS handover lines (docs/HANDOVER.md in Gryt-chat/grytrs). */

export const HANDOVER_PROTOCOL = 1;
// Placeholder that refuses every GrytRS: set it to the first release carrying all the handover fixes.
export const MIN_GRYTRS_FOR_HANDOVER = "99.0.0";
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
    const size = new TextEncoder().encode(JSON.stringify(r)).length;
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

/** Servers where GrytRS isn't in the DMs yet. Electron moves only when this is empty, or nobody's desktop would be left in them. */
export function serversWithoutGrytRS(hosts: readonly string[], addedTo: ReadonlySet<string>): string[] {
  return hosts.filter((h) => !addedTo.has(h));
}

/** Whether adding GrytRS's device on a server got it into every DM there. No DM session or any failed group means no. */
export function addedToEveryDm(results: readonly { outcome: string }[] | null): boolean {
  return results !== null && results.every((r) => r.outcome === "added" || r.outcome === "added_by_other");
}

function versionParts(v: string): { core: number[]; pre: string[] } | null {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(v.trim());
  return m ? { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split(".") : [] } : null;
}

/** Semver order, where 1.2.0-beta.1 is older than 1.2.0. Anything unreadable is too old. */
export function grytrsAtLeast(version: string, min: string): boolean {
  const a = versionParts(version);
  const b = versionParts(min);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] > b.core[i];
  if (!a.pre.length || !b.pre.length) return !a.pre.length;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === undefined || y === undefined) return y === undefined;
    if (x === y) continue;
    const nx = /^\d+$/.test(x) ? Number(x) : null;
    const ny = /^\d+$/.test(y) ? Number(y) : null;
    if (nx !== null && ny !== null) return nx > ny;
    if (nx !== null || ny !== null) return ny !== null;
    return x > y;
  }
  return true;
}

/** Whether this installed GrytRS can take the handover. */
export function readyForHandover(found: { version: string | null; protocol?: number }, min = MIN_GRYTRS_FOR_HANDOVER): boolean {
  return found.version !== null && (found.protocol ?? 0) >= HANDOVER_PROTOCOL && grytrsAtLeast(found.version, min);
}

/** Whether GrytRS confirmed every handed-over host as signed in, by name rather than by count. */
export function everyServerSignedIn(hosts: readonly string[], confirmed: readonly { host: string; signedIn: boolean }[]): boolean {
  return hosts.every((h) => {
    const mine = confirmed.filter((s) => s.host === h);
    return mine.length > 0 && mine.every((s) => s.signedIn);
  });
}

/** Calls made while one is running get that one's answer, so checks never pile up. */
export function oneAtATime<T>(run: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null;
  return () => {
    running ??= run().finally(() => {
      running = null;
    });
    return running;
  };
}

export type HandoverStep = "installing" | "starting" | "saving" | "signing_in" | "adding" | "history" | "retiring";

export type HandoverResult =
  | { kind: "moved" }
  | { kind: "needs_second_account" }
  | { kind: "not_in_dms"; servers: string[] }
  | { kind: "not_joined"; full: string[]; missing: string[] }
  | { kind: "retired_without_grytrs"; retired: string[] }
  | { kind: "failed"; reason: string };

export type ToGrytRS = { t: string } & Record<string, unknown>;

export type HandoverRun = {
  hosts: readonly string[];
  /** Host to the GrytRS device an earlier run added before retiring this device there. */
  retiredBefore: ReadonlyMap<string, string>;
  start(): Promise<boolean>;
  next(within: number): Promise<FromGrytRS | "exit" | "timeout">;
  send(m: ToGrytRS): Promise<boolean>;
  close(): Promise<void>;
  finish(): Promise<boolean>;
  onStep(step: HandoverStep): void;
  opening(): Promise<ToGrytRS[]>;
  approveSignIn(userCode: string, binding: string): Promise<void>;
  sendHistory(): Promise<void>;
  addDevice(host: string, deviceId: string): Promise<readonly { outcome: string }[] | null>;
  retire(host: string, grytrsDevice: string): Promise<void>;
};

/** Runs the lines after GrytRS starts. Electron retires only when every handed-over host is signed in and GrytRS is in every DM there. */
export async function runHandover(run: HandoverRun): Promise<HandoverResult> {
  let result: HandoverResult;
  try {
    result = await handOver(run);
  } catch (e) {
    console.warn("[GrytRS] The move stopped:", e instanceof Error ? e.message : "unknown error");
    result = { kind: "failed", reason: "other" };
  }
  if (result.kind !== "moved") await run.close().catch(() => undefined);
  return result;
}

async function handOver(run: HandoverRun): Promise<HandoverResult> {
  if (!(await run.start())) return { kind: "failed", reason: "not_started" };
  const hello = await run.next(60_000);
  if (typeof hello !== "object" || hello.t !== "hello") return { kind: "failed", reason: "no_hello" };
  for (const line of await run.opening()) {
    if (!(await run.send(line))) return { kind: "failed", reason: "closed" };
  }

  run.onStep("saving");
  const addedTo = new Set<string>();
  const deviceOn = new Map<string, string>();
  const full = new Set<string>();
  const adding: Promise<unknown>[] = [];
  let history: Promise<unknown> = Promise.resolve();
  for (;;) {
    const m = await run.next(10 * 60_000);
    if (m === "exit") return { kind: "failed", reason: "closed" };
    if (m === "timeout") return { kind: "failed", reason: "timeout" };
    switch (m.t) {
      case "signIn":
        run.onStep("signing_in");
        await run.approveSignIn(m.userCode, m.binding);
        break;
      case "saved":
        run.onStep("history");
        history = run.sendHistory().catch(() => run.send({ t: "historyEnd" }));
        break;
      case "device": {
        run.onStep("adding");
        const { host, deviceId } = m;
        deviceOn.set(host, deviceId);
        adding.push(
          run
            .addDevice(host, deviceId)
            .then((results) => {
              if (addedToEveryDm(results)) addedTo.add(host);
            })
            .catch((e: unknown) => console.warn("[GrytRS] Couldn't add GrytRS to the DMs on", host, e)),
        );
        break;
      }
      case "full":
        full.add(m.host);
        break;
      case "confirmed": {
        await Promise.all([...adding, history]);
        if (!everyServerSignedIn(run.hosts, m.servers)) {
          const out = run.hosts.filter((h) => !everyServerSignedIn([h], m.servers));
          return { kind: "not_joined", full: out.filter((h) => full.has(h)), missing: out.filter((h) => !full.has(h)) };
        }
        // A removed device can't add anyone, so a host retired before counts only for the same GrytRS device.
        const sameDevice = run.hosts.filter((h) => deviceOn.has(h) && run.retiredBefore.get(h) === deviceOn.get(h));
        const missing = serversWithoutGrytRS(run.hosts, new Set([...addedTo, ...sameDevice]));
        if (missing.length) return { kind: "not_in_dms", servers: missing };
        run.onStep("retiring");
        const retired: string[] = [];
        for (const host of run.hosts) {
          await run.retire(host, deviceOn.get(host) ?? "");
          retired.push(host);
          if (!(await run.send({ t: "retired", host }))) return { kind: "retired_without_grytrs", retired };
        }
        if (!(await run.send({ t: "done" })) || !(await run.finish())) return { kind: "retired_without_grytrs", retired };
        return { kind: "moved" };
      }
      case "failed":
        return { kind: "failed", reason: m.reason };
    }
  }
}
