/* eslint-disable @typescript-eslint/ban-types -- lines from GrytRS are checked in grytrsLines */
import { encodePairingEnvelope, type PairingAccount } from "@gryt/crypto";

import { asIdentityScope, deriveScopedKeyPair, freshAccessToken, jwkThumbprint, openLocalArchive } from "@/common";
import { loadedUserId } from "@/settings/src/hooks/userStorage";
import { ownDeviceAdder, ownMlsDevices, removeOwnMlsDevice } from "@/socket/src/mls/serverMls";

import { getElectronAPI } from "../electron";
import {
  type FromGrytRS,
  globalForGrytRS,
  HANDOVER_PROTOCOL,
  type HandoverResult,
  type HandoverStep,
  historyBatches,
  readGrytRSLine,
  readyForHandover,
  runHandover,
  type ToGrytRS,
  userForGrytRS,
} from "./grytrsLines";
import { historyArchive } from "./historyArchive";
import { envelopeForThisDevice, type HandoverServer } from "./thisDeviceEnvelope";

export type { HandoverResult, HandoverStep };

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

async function sendHistory(send: (m: ToGrytRS) => Promise<boolean>): Promise<void> {
  const opened = await openLocalArchive().catch(() => null);
  if (opened) {
    const archive = historyArchive(opened.messages);
    for (const { scope, conversationId } of await archive.conversations()) {
      let before: { sentAt: number; messageId: string } | undefined;
      for (;;) {
        const page = await archive.page(scope, conversationId, { before, limit: 500 });
        if (!page.length) break;
        for (const records of historyBatches(page)) {
          if (!(await send({ t: "history", records }))) return;
        }
        const oldest = page.reduce((a, b) => (b.sentAt < a.sentAt || (b.sentAt === a.sentAt && b.messageId < a.messageId) ? b : a));
        before = { sentAt: oldest.sentAt, messageId: oldest.messageId };
      }
    }
  }
  await send({ t: "historyEnd" });
}

const RETIRED_KEY = "gryt_grytrs_retired_on";

function storedRetired(): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(RETIRED_KEY) ?? "{}");
    if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""));
  } catch {
    return {};
  }
}

/** Saved hosts where the server says this device is gone; a failed lookup doesn't count. */
async function retiredBefore(hosts: readonly string[]): Promise<Map<string, string>> {
  const saved = Object.entries(storedRetired()).filter(([h]) => hosts.includes(h));
  const gone = await Promise.all(
    saved.map(async ([h]) => {
      const answer = await ownMlsDevices(h).catch(() => null);
      return answer?.kind === "removed" || (answer?.kind === "devices" && !answer.devices.some((d) => d.thisDevice));
    }),
  );
  return new Map(saved.filter((_, i) => gone[i]));
}

async function retireHere(host: string, grytrsDevice: string): Promise<void> {
  const answer = await ownMlsDevices(host).catch(() => null);
  const me = answer?.kind === "devices" ? answer.devices.find((d) => d.thisDevice) : undefined;
  if (me) {
    localStorage.setItem(RETIRED_KEY, JSON.stringify({ ...storedRetired(), [host]: grytrsDevice }));
    await removeOwnMlsDevice(host, me.deviceId).catch((e: unknown) => console.warn("[GrytRS] Couldn't retire this device on", host, e));
  }
}

/** Whether GrytRS is installed where this app looks for it. */
export async function grytrsInstalled(): Promise<boolean> {
  const api = getElectronAPI()?.grytrs;
  if (!api) return false;
  return (await api.find(await ownFingerprint()).catch(() => null)) !== null;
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
  if (!found || !readyForHandover(found)) {
    options.onStep("installing");
    await api.install().catch((e: unknown) => console.warn("[GrytRS] Couldn't install or update GrytRS:", e instanceof Error ? e.message : e));
    found = await api.find(mine);
  }
  if (!found) return { kind: "failed", reason: "not_installed" };
  if (found.version === null || !readyForHandover(found)) return { kind: "failed", reason: "grytrs_too_old" };
  if (found.case === "other" && !options.secondAccount) return { kind: "needs_second_account" };

  const newAccount = found.case === "other";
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
  const send = (m: ToGrytRS) => api.send(m);
  let account: PairingAccount | null = null;

  try {
    const hosts = options.servers.map((s) => s.host);
    return await runHandover({
      hosts,
      retiredBefore: await retiredBefore(hosts),
      start: () => api.start(),
      next,
      send,
      close: () => api.close(),
      finish: () => api.finish(),
      onStep: options.onStep,
      async opening() {
        const built = await envelopeForThisDevice(options.servers, options.signedIn, "Gryt desktop app");
        account = built.account;
        const userId = loadedUserId();
        return [
          { t: "hello", protocol: HANDOVER_PROTOCOL, app: await electron.getAppVersion(), newAccount },
          {
            t: "envelope",
            envelope: JSON.parse(new TextDecoder().decode(encodePairingEnvelope(built.envelope))) as unknown,
            global: globalForGrytRS(await electron.loadGlobalStore()),
            user: userId ? userForGrytRS(await electron.loadUserData(userId)) : {},
          },
        ];
      },
      async approveSignIn(userCode, binding) {
        if (account) await approveSignIn(account, userCode, binding);
      },
      sendHistory: () => sendHistory(send),
      async addDevice(host, deviceId) {
        const adder = ownDeviceAdder(host);
        return adder ? adder.addOwnDevice(deviceId) : null;
      },
      retire: retireHere,
    });
  } finally {
    offLine();
    offExit();
  }
}
