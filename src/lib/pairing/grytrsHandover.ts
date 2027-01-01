/* eslint-disable @typescript-eslint/ban-types -- lines from GrytRS are checked in grytrsLines */
import { encodePairingEnvelope, type PairingAccount } from "@gryt/crypto";

import { asIdentityScope, deriveScopedKeyPair, freshAccessToken, jwkThumbprint, openLocalArchive } from "@/common";
import { loadedUserId } from "@/settings/src/hooks/userStorage";
import { ownDeviceAdder, ownMlsDevices, removeOwnMlsDevice } from "@/socket/src/mls/serverMls";

import { getElectronAPI } from "../electron";
import {
  everyServerSignedIn,
  type FromGrytRS,
  globalForGrytRS,
  HANDOVER_PROTOCOL,
  historyBatches,
  readGrytRSLine,
  serversWithoutGrytRS,
  userForGrytRS,
} from "./grytrsLines";
import { historyArchive } from "./historyArchive";
import { envelopeForThisDevice, type HandoverServer } from "./thisDeviceEnvelope";

export type HandoverStep = "installing" | "starting" | "saving" | "signing_in" | "adding" | "history" | "retiring";

export type HandoverResult =
  | { kind: "moved" }
  | { kind: "needs_second_account" }
  | { kind: "not_in_dms"; servers: string[] }
  | { kind: "failed"; reason: string };

async function ownFingerprint(): Promise<string> {
  const { publicJwk } = await deriveScopedKeyPair(asIdentityScope("gryt:account-cert"));
  const { kty, crv, x, y } = publicJwk;
  return jwkThumbprint({ kty, crv, x, y });
}

async function approveSignIn(account: PairingAccount, userCode: string, binding: string): Promise<void> {
  const issuer = account.issuer.replace(/\/+$/, "");
  const res = await fetch(`${issuer}/gryt-pairing/approve`, {
    method: "POST",
    headers: { authorization: `Bearer ${await freshAccessToken()}`, "content-type": "application/json" },
    body: JSON.stringify({ user_code: userCode, binding }),
  });
  if (res.status === 204) return;
  // An identity service without the extension: the person approves in the browser instead.
  if (res.status === 404) {
    getElectronAPI()?.openExternal(`${issuer}/device?user_code=${encodeURIComponent(userCode)}`);
    return;
  }
  throw new Error(`The sign-in wasn't approved (${res.status})`);
}

async function sendHistory(send: (m: { t: string } & Record<string, unknown>) => Promise<boolean>): Promise<void> {
  const opened = await openLocalArchive().catch(() => null);
  if (opened) {
    const archive = historyArchive(opened.messages);
    for (const { scope, conversationId } of await archive.conversations()) {
      let before: { sentAt: number; messageId: string } | undefined;
      for (;;) {
        const page = await archive.page(scope, conversationId, { before, limit: 500 });
        if (!page.length) break;
        for (const records of historyBatches(page)) await send({ t: "history", records });
        const oldest = page.reduce((a, b) => (b.sentAt < a.sentAt || (b.sentAt === a.sentAt && b.messageId < a.messageId) ? b : a));
        before = { sentAt: oldest.sentAt, messageId: oldest.messageId };
      }
    }
  }
  await send({ t: "historyEnd" });
}

async function retireEverywhere(hosts: readonly string[], send: (m: { t: string } & Record<string, unknown>) => Promise<boolean>): Promise<void> {
  for (const host of hosts) {
    const answer = await ownMlsDevices(host).catch(() => null);
    const me = answer?.kind === "devices" ? answer.devices.find((d) => d.thisDevice) : undefined;
    if (me) {
      await removeOwnMlsDevice(host, me.deviceId).catch((e: unknown) => console.warn("[GrytRS] Couldn't retire this device on", host, e));
    }
    await send({ t: "retired", host });
  }
}

/** Hands this app's identity, settings and history to GrytRS, then quits so GrytRS can uninstall it. */
export async function moveToGrytRS(options: {
  servers: readonly HandoverServer[];
  signedIn: boolean;
  secondAccount: boolean;
  onStep(step: HandoverStep): void;
}): Promise<HandoverResult> {
  const electron = getElectronAPI();
  const api = electron?.grytrs;
  if (!electron || !api) return { kind: "failed", reason: "unavailable" };
  const mine = await ownFingerprint();
  let found = await api.find(mine);
  if (!found) {
    options.onStep("installing");
    await api.install();
    found = await api.find(mine);
  }
  if (!found) return { kind: "failed", reason: "not_installed" };
  if (found.version === null || found.protocol < HANDOVER_PROTOCOL) return { kind: "failed", reason: "too_old" };
  if (found.case === "other" && !options.secondAccount) return { kind: "needs_second_account" };

  options.onStep("starting");
  const queue: (FromGrytRS | "exit")[] = [];
  let wake: (() => void) | null = null;
  const push = (m: FromGrytRS | "exit") => {
    queue.push(m);
    wake?.();
  };
  const offLine = api.onLine((raw) => {
    const m = readGrytRSLine(raw);
    if (m) push(m);
  });
  const offExit = api.onExit(() => push("exit"));
  const next = async (within: number): Promise<FromGrytRS | "exit" | "timeout"> => {
    const until = Date.now() + within;
    while (!queue.length) {
      const left = until - Date.now();
      if (left <= 0) return "timeout";
      await new Promise<void>((resolve) => {
        wake = resolve;
        setTimeout(resolve, left);
      });
      wake = null;
    }
    return queue.shift() ?? "timeout";
  };
  const send = (m: { t: string } & Record<string, unknown>) => api.send(m);

  try {
    if (!(await api.start())) return { kind: "failed", reason: "not_started" };
    const hello = await next(60_000);
    if (typeof hello !== "object" || hello.t !== "hello") return { kind: "failed", reason: "no_hello" };

    const { envelope, account } = await envelopeForThisDevice(options.servers, options.signedIn, "Gryt desktop app");
    const userId = loadedUserId();
    await send({ t: "hello", protocol: HANDOVER_PROTOCOL, app: await electron.getAppVersion(), newAccount: found.case === "other" });
    await send({
      t: "envelope",
      envelope: JSON.parse(new TextDecoder().decode(encodePairingEnvelope(envelope))) as unknown,
      global: globalForGrytRS(await electron.loadGlobalStore()),
      user: userId ? userForGrytRS(await electron.loadUserData(userId)) : {},
    });

    options.onStep("saving");
    let same = false;
    const addedTo = new Set<string>();
    const adding: Promise<unknown>[] = [];
    for (;;) {
      const m = await next(10 * 60_000);
      if (m === "exit" || m === "timeout") return { kind: "failed", reason: m === "exit" ? "closed" : "timeout" };
      switch (m.t) {
        case "signIn":
          options.onStep("signing_in");
          if (account) await approveSignIn(account, m.userCode, m.binding);
          break;
        case "saved":
          same = m.case === "same";
          options.onStep("history");
          void (m.case === "same" ? send({ t: "historyEnd" }) : sendHistory(send)).catch(() => send({ t: "historyEnd" }));
          break;
        case "device": {
          options.onStep("adding");
          const { host, deviceId } = m;
          adding.push(
            (async () => {
              const adder = ownDeviceAdder(host);
              if (!adder) throw new Error("no DM session here");
              const results = await adder.addOwnDevice(deviceId);
              if (results.every((r) => r.outcome !== "failed")) addedTo.add(host);
            })().catch((e: unknown) => console.warn("[GrytRS] Couldn't add GrytRS to the DMs on", host, e)),
          );
          break;
        }
        case "full":
          break;
        case "confirmed": {
          await Promise.all(adding);
          if (!everyServerSignedIn(m.servers, options.servers.length)) {
            await api.close();
            return { kind: "failed", reason: "not_signed_in" };
          }
          const hosts = m.servers.map((s) => s.host);
          const missing = serversWithoutGrytRS(same, hosts, addedTo);
          if (missing.length) {
            await api.close();
            return { kind: "not_in_dms", servers: missing };
          }
          options.onStep("retiring");
          await retireEverywhere(hosts, send);
          await send({ t: "done" });
          await api.finish();
          return { kind: "moved" };
        }
        case "failed":
          return { kind: "failed", reason: m.reason };
      }
    }
  } catch (e) {
    console.warn("[GrytRS] The move stopped:", e instanceof Error ? e.message : "unknown error");
    await api.close();
    return { kind: "failed", reason: "other" };
  } finally {
    offLine();
    offExit();
  }
}
