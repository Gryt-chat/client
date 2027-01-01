#!/usr/bin/env node
/* The lines the Electron app reads from and writes to GrytRS during the handover. */

import assert from "node:assert/strict";

import { splitLines } from "../electron/grytrsInstall.ts";
import {
  addedToEveryDm,
  everyServerSignedIn,
  type FromGrytRS,
  globalForGrytRS,
  grytrsAtLeast,
  type HandoverResult,
  type HandoverRun,
  historyBatches,
  MIN_GRYTRS_FOR_HANDOVER,
  oneAtATime,
  readGrytRSLine,
  readyForHandover,
  runHandover,
  serversWithoutGrytRS,
  userForGrytRS,
} from "../src/lib/pairing/grytrsLines.ts";
import { furthestStep, lastPageFacts, macInstall, moveOutcome, moveSteps, showsInstall, startBlockers, STARTS_MOVE, STOPPED } from "../src/lib/pairing/grytrsMoveWords.ts";

let failures = 0;
function check(name: string, run: () => void) {
  try {
    run();
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`  FAIL  ${name}\n        ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log("grytrs handover");

check("lines from GrytRS are read, and unknown ones skipped", () => {
  assert.deepEqual(readGrytRSLine({ t: "hello", protocol: 1, version: "1.2.0" }), { t: "hello", version: "1.2.0" });
  assert.deepEqual(readGrytRSLine({ t: "device", host: "a.example", deviceId: "d1" }), { t: "device", host: "a.example", deviceId: "d1" });
  assert.deepEqual(readGrytRSLine({ t: "confirmed", servers: [{ host: "a.example", signedIn: true }, { host: 3 }], history: 12 }), {
    t: "confirmed",
    servers: [{ host: "a.example", signedIn: true }],
    history: 12,
  });
  assert.equal(readGrytRSLine({ t: "signIn", userCode: "", binding: "b" }), null);
  assert.equal(readGrytRSLine({ t: "later" }), null);
  assert.equal(readGrytRSLine("hello"), null);
});

check("Electron hands over only to a GrytRS at or past the minimum version", () => {
  const min = "1.1.30";
  assert.ok(!readyForHandover({ version: "1.1.29", protocol: 1 }, min));
  assert.ok(!readyForHandover({ version: "1.1.30-beta.2", protocol: 1 }, min));
  assert.ok(readyForHandover({ version: "1.1.30", protocol: 1 }, min));
  assert.ok(readyForHandover({ version: "1.2.0", protocol: 1 }, min));
  assert.ok(readyForHandover({ version: "1.10.0", protocol: 1 }, min));
  assert.ok(!readyForHandover({ version: "1.2.0", protocol: 0 }, min));
  assert.ok(!readyForHandover({ version: null }, min));
  assert.ok(!readyForHandover({ version: "1.2", protocol: 1 }, min));
  assert.ok(!readyForHandover({ version: "1.1.29", protocol: 1 }));
  assert.ok(grytrsAtLeast("1.10.0", "1.9.0"));
  assert.ok(grytrsAtLeast("1.2.0-beta.10", "1.2.0-beta.9"));
  assert.ok(!grytrsAtLeast("1.2.0-beta.9", "1.2.0-beta.10"));
  assert.ok(grytrsAtLeast(MIN_GRYTRS_FOR_HANDOVER, MIN_GRYTRS_FOR_HANDOVER));
});

check("tokens never go to GrytRS", () => {
  const global = { "theme.accent": "violet", "accessToken_a.example": "x", "refreshToken_a.example": "x", "fileToken_a.example": "x", gryt_electron_tokens: "x", count: 3 };
  assert.deepEqual(globalForGrytRS(global), { "theme.accent": "violet" });
  assert.deepEqual(userForGrytRS({ micVolume: 80, servers: { "a.example": {} }, pushToken: "x" }), { micVolume: 80 });
});

check("history goes in lines under both caps", () => {
  const record = (i: number, size = 10) => ({ scope: "s", conversationId: "c", messageId: `m${i}`, sentAt: i, message: { text: "x".repeat(size) } });
  assert.deepEqual(historyBatches(Array.from({ length: 2500 }, (_, i) => record(i))).map((b) => b.length), [1000, 1000, 500]);
  assert.deepEqual(historyBatches(Array.from({ length: 3 }, (_, i) => record(i, 1500 << 10))).map((b) => b.length), [1, 1, 1]);
  assert.deepEqual(historyBatches([]), []);
});

check("Electron only leaves when every server took GrytRS", () => {
  const hosts = ["a.example", "b.example"];
  assert.ok(everyServerSignedIn(hosts, [{ host: "a.example", signedIn: true }, { host: "b.example", signedIn: true }]));
  assert.ok(!everyServerSignedIn(hosts, [{ host: "a.example", signedIn: true }, { host: "b.example", signedIn: false }]));
  assert.ok(!everyServerSignedIn(hosts, [{ host: "a.example", signedIn: true }]));
  assert.ok(!everyServerSignedIn(hosts, [{ host: "a.example", signedIn: true }, { host: "a.example", signedIn: true }]));
});

check("Electron stays while GrytRS is missing from the DMs on any server", () => {
  const hosts = ["a.example", "full.example", "failed.example"];
  assert.deepEqual(serversWithoutGrytRS(hosts, new Set(["a.example"])), ["full.example", "failed.example"]);
  assert.deepEqual(serversWithoutGrytRS(hosts, new Set(hosts)), []);
  assert.deepEqual(serversWithoutGrytRS(hosts, new Set()), hosts);
});

check("GrytRS counts as in a server's DMs only when every group took it", () => {
  assert.ok(addedToEveryDm([{ outcome: "added" }, { outcome: "added_by_other" }]));
  assert.ok(addedToEveryDm([]));
  assert.ok(!addedToEveryDm([{ outcome: "added" }, { outcome: "failed" }]));
  assert.ok(!addedToEveryDm(null));
});

check("history batches count UTF-8 bytes, not characters", () => {
  const wide = "\u6f22".repeat(3000);
  const records = Array.from({ length: 1000 }, (_, i) => ({ scope: "s", conversationId: "c", messageId: `m${i}`, sentAt: i, message: { text: wide } }));
  for (const batch of historyBatches(records)) {
    assert.ok(new TextEncoder().encode(JSON.stringify(batch)).length < 4 << 20);
  }
});

check("stdout is split into lines, and an oversized one dropped", () => {
  const got: string[] = [];
  const feed = splitLines((l) => got.push(l), 16);
  feed(Buffer.from('{"t":"hel'));
  feed(Buffer.from('lo"}\n{"t":"a"}\n'));
  feed(Buffer.from("x".repeat(20)));
  feed(Buffer.from('yy\n{"t":"b"}\n'));
  assert.deepEqual(got, ['{"t":"hello"}', '{"t":"a"}', '{"t":"b"}']);
});

type Line = FromGrytRS | "exit" | "timeout";
type Fake = { sent: string[]; retired: string[]; closed: number; finished: number };

const HOSTS = ["a.example", "b.example"];
const hello: Line = { t: "hello", version: "1.2.0" };
const confirmed = (servers = HOSTS): Line => ({ t: "confirmed", servers: servers.map((host) => ({ host, signedIn: true })), history: 0 });
const devices = (...hosts: string[]): Line[] => hosts.map((host) => ({ t: "device", host, deviceId: `d-${host}` }));
const added = [{ outcome: "added" }, { outcome: "added_by_other" }];

function fakeRun(lines: Line[], over: Partial<HandoverRun> & { sendFails?: (t: string, host?: string) => boolean } = {}): { run: HandoverRun; fake: Fake } {
  const fake: Fake = { sent: [], retired: [], closed: 0, finished: 0 };
  const queue = [...lines];
  const run: HandoverRun = {
    hosts: HOSTS,
    retiredBefore: new Map(),
    start: async () => true,
    next: async () => queue.shift() ?? "exit",
    send: async (m) => {
      if (over.sendFails?.(m.t, typeof m.host === "string" ? m.host : undefined)) return false;
      fake.sent.push(m.host ? `${m.t} ${String(m.host)}` : m.t);
      return true;
    },
    close: async () => void (fake.closed += 1),
    finish: async () => {
      fake.finished += 1;
      return fake.sent.includes("done");
    },
    onStep: () => undefined,
    opening: async () => [{ t: "hello" }, { t: "envelope" }],
    approveSignIn: async () => undefined,
    sendHistory: async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      fake.sent.push("history", "historyEnd");
    },
    addDevice: async () => added,
    retire: async (host, grytrsDevice) => void fake.retired.push(grytrsDevice === `d-${host}` ? host : `${host} with ${grytrsDevice}`),
    ...over,
  };
  return { run, fake };
}

function stayed(fake: Fake) {
  assert.deepEqual(fake.retired, []);
  assert.ok(!fake.sent.some((s) => s.startsWith("retired") || s === "done"));
  assert.equal(fake.finished, 0);
  assert.equal(fake.closed, 1);
}

const runs: [string, () => Promise<void>][] = [
  ["a fresh move with every DM added retires every host, then sends done, then finishes", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices(...HOSTS), confirmed()]);
    assert.deepEqual(await runHandover(run), { kind: "moved" });
    assert.deepEqual(fake.retired, HOSTS);
    assert.deepEqual(fake.sent.slice(-3), ["retired a.example", "retired b.example", "done"]);
    assert.equal(fake.finished, 1);
    assert.equal(fake.closed, 0);
  }],
  ["one failed group keeps Electron", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices(...HOSTS), confirmed()], {
      addDevice: async (host) => (host === "b.example" ? [{ outcome: "added" }, { outcome: "failed" }] : added),
    });
    assert.deepEqual(await runHandover(run), { kind: "not_in_dms", servers: ["b.example"] });
    stayed(fake);
  }],
  ["no DM session on a server keeps Electron", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices(...HOSTS), confirmed()], {
      addDevice: async (host) => (host === "a.example" ? null : added),
    });
    assert.deepEqual(await runHandover(run), { kind: "not_in_dms", servers: ["a.example"] });
    stayed(fake);
  }],
  ["an add that throws keeps Electron", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices(...HOSTS), confirmed()], {
      addDevice: async (host) => {
        if (host === "a.example") throw new Error("socket closed");
        return added;
      },
    });
    assert.deepEqual(await runHandover(run), { kind: "not_in_dms", servers: ["a.example"] });
    stayed(fake);
  }],
  ["a throw in the run keeps Electron and closes", async () => {
    const { run, fake } = fakeRun([hello, { t: "signIn", userCode: "c", binding: "b" }, ...devices(...HOSTS), confirmed()], {
      approveSignIn: async () => {
        throw new Error("401");
      },
    });
    assert.deepEqual(await runHandover(run), { kind: "failed", reason: "other" });
    stayed(fake);
  }],
  ["a full host keeps Electron", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices("a.example"), { t: "full", host: "b.example" }, confirmed()]);
    assert.deepEqual(await runHandover(run), { kind: "not_in_dms", servers: ["b.example"] });
    stayed(fake);
  }],
  ["a host GrytRS called full comes back as full, the rest as missing", async () => {
    const signedIn = (host: string, ok: boolean) => ({ host, signedIn: ok });
    const only: Line = { t: "confirmed", servers: [signedIn("a.example", true), signedIn("b.example", false)], history: 0 };
    const full = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices("a.example"), { t: "full", host: "b.example" }, only]);
    assert.deepEqual(await runHandover(full.run), { kind: "not_joined", full: ["b.example"], missing: [] });
    stayed(full.fake);
    const lost = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices(...HOSTS), only]);
    assert.deepEqual(await runHandover(lost.run), { kind: "not_joined", full: [], missing: ["b.example"] });
    const both: Line = { t: "confirmed", servers: [signedIn("a.example", false), signedIn("b.example", false)], history: 0 };
    const mixed = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices("a.example"), { t: "full", host: "b.example" }, both]);
    assert.deepEqual(await runHandover(mixed.run), { kind: "not_joined", full: ["b.example"], missing: ["a.example"] });
  }],
  ["the same identity with no device lines keeps Electron", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "same" }, confirmed()]);
    assert.deepEqual(await runHandover(run), { kind: "not_in_dms", servers: HOSTS });
    stayed(fake);
  }],
  ["the same identity sends its history before retiring", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "same" }, ...devices(...HOSTS), confirmed()]);
    assert.deepEqual(await runHandover(run), { kind: "moved" });
    assert.ok(fake.sent.indexOf("history") >= 0 && fake.sent.indexOf("history") < fake.sent.indexOf("retired a.example"));
  }],
  ["a host retired before counts for the same GrytRS device, since a removed device can't add anyone", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "same" }, ...devices(...HOSTS), confirmed()], {
      retiredBefore: new Map([["a.example", "d-a.example"]]),
      addDevice: async (host) => (host === "a.example" ? [{ outcome: "failed" }] : added),
    });
    assert.deepEqual(await runHandover(run), { kind: "moved" });
    assert.deepEqual(fake.retired, HOSTS);
  }],
  ["after a moved run, a retry with the same GrytRS devices still finishes", async () => {
    const saved = new Map<string, string>();
    const lines = (): Line[] => [hello, { t: "saved", case: "same" }, ...devices(...HOSTS), confirmed()];
    const first = fakeRun(lines(), { retire: async (host, grytrsDevice) => void saved.set(host, grytrsDevice) });
    assert.deepEqual(await runHandover(first.run), { kind: "moved" });
    const retry = fakeRun(lines(), { retiredBefore: new Map(saved), addDevice: async () => [{ outcome: "failed" }] });
    assert.deepEqual(await runHandover(retry.run), { kind: "moved" });
    assert.deepEqual(retry.fake.retired, HOSTS);
  }],
  ...(
    [
      ["full", [...devices("b.example"), { t: "full", host: "a.example" }]],
      ["no device line", devices("b.example")],
      ["a different device id", [{ t: "device", host: "a.example", deviceId: "d-new" }, ...devices("b.example")]],
    ] as [string, Line[]][]
  ).map(([what, lines]): [string, () => Promise<void>] => [
    `a host retired before doesn't count when GrytRS sends ${what} for it`,
    async () => {
      const { run, fake } = fakeRun([hello, { t: "saved", case: "fresh" }, ...lines, confirmed()], {
        retiredBefore: new Map([["a.example", "d-a.example"]]),
        addDevice: async (host) => (host === "a.example" ? [{ outcome: "failed" }] : added),
      });
      assert.deepEqual(await runHandover(run), { kind: "not_in_dms", servers: ["a.example"] });
      stayed(fake);
    },
  ]),
  ["a timeout keeps Electron and closes", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices(...HOSTS), "timeout", confirmed()]);
    assert.deepEqual(await runHandover(run), { kind: "failed", reason: "timeout" });
    stayed(fake);
  }],
  ["a confirmed that repeats one host in place of another keeps Electron", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices(...HOSTS), confirmed(["a.example", "a.example"])]);
    assert.deepEqual(await runHandover(run), { kind: "not_joined", full: [], missing: ["b.example"] });
    stayed(fake);
  }],
  ["GrytRS going away while retiring stops there and says what was retired", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices(...HOSTS), confirmed()], {
      sendFails: (t, host) => t === "retired" && host === "a.example",
    });
    assert.deepEqual(await runHandover(run), { kind: "retired_without_grytrs", retired: ["a.example"] });
    assert.deepEqual(fake.retired, ["a.example"]);
    assert.equal(fake.finished, 0);
  }],
  ["a lost done doesn't count as moved", async () => {
    const { run, fake } = fakeRun([hello, { t: "saved", case: "fresh" }, ...devices(...HOSTS), confirmed()], { sendFails: (t) => t === "done" });
    assert.deepEqual(await runHandover(run), { kind: "retired_without_grytrs", retired: HOSTS });
    assert.equal(fake.finished, 0);
  }],
];

console.warn = () => undefined;
for (const [name, run] of runs) {
  try {
    await run();
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`  FAIL  ${name}\n        ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log("grytrs move screens");

const REASONS = [
  "unavailable", "not_installed", "grytrs_too_old", "not_started", "no_hello", "closed", "timeout",
  "newer_protocol", "bad_envelope", "storage", "sign_in_failed",
];
const failedAs = (reason: string) => moveOutcome({ kind: "failed", reason });

check("every result kind has its own screen", () => {
  const results: HandoverResult[] = [
    { kind: "moved" },
    { kind: "needs_second_account" },
    { kind: "not_in_dms", servers: ["a.example"] },
    { kind: "not_joined", full: ["a.example"], missing: [] },
    { kind: "not_joined", full: [], missing: ["a.example"] },
    { kind: "retired_without_grytrs", retired: ["a.example"] },
  ];
  for (const r of results) assert.notEqual(moveOutcome(r).title, STOPPED.title, r.kind);
});

check("every failure reason either side sends has its own screen", () => {
  const titles = REASONS.map((r) => failedAs(r).title);
  for (const [i, t] of titles.entries()) assert.notEqual(t, STOPPED.title, REASONS[i]);
  assert.equal(new Set(titles).size, titles.length, "no two reasons share a screen");
});

check("an unknown kind or reason falls back to Try again", () => {
  assert.deepEqual(moveOutcome(JSON.parse('{"kind":"later"}') as HandoverResult), STOPPED);
  assert.deepEqual(moveOutcome(JSON.parse("null") as HandoverResult), STOPPED);
  for (const r of ["other", "weird", "toString", "__proto__"]) assert.deepEqual(failedAs(r), STOPPED, r);
  assert.deepEqual(moveOutcome({ kind: "not_joined", full: [], missing: [] }), STOPPED);
  assert.ok(STOPPED.actions.includes("retry"));
});

check("failures offer Try again and say this app keeps working, except once it retired somewhere", () => {
  for (const o of [...REASONS.filter((r) => r !== "unavailable").map(failedAs), moveOutcome({ kind: "not_in_dms", servers: ["a"] })]) {
    assert.ok(o.actions.includes("retry"), o.title);
    assert.match(o.body, /keeps working/, o.title);
  }
  const retired = moveOutcome({ kind: "retired_without_grytrs", retired: ["a"] });
  assert.ok(retired.actions.includes("retry"));
  assert.doesNotMatch(retired.body, /keeps working/);
});

check("another identity asks about a second account, and moved offers nothing", () => {
  for (const o of [moveOutcome({ kind: "needs_second_account" }), failedAs("other_identity")]) assert.deepEqual(o.actions, ["second_account", "cancel"]);
  assert.deepEqual(moveOutcome({ kind: "moved" }).actions, []);
  assert.equal(moveOutcome({ kind: "moved" }).tone, "success");
});

const names: Record<string, string> = { "a.example": "Friends", "b.example": "LAN party" };
const nameOf = (h: string) => names[h] ?? h;

check("only a full server gets the device-cap text and Your devices", () => {
  const full = moveOutcome({ kind: "not_joined", full: ["a.example"], missing: [] }, nameOf);
  assert.match(full.body, /^Friends has no room for another of your devices\./);
  assert.ok(full.actions.includes("your_devices"));
  const missing = moveOutcome({ kind: "not_joined", full: [], missing: ["b.example"] }, nameOf);
  assert.match(missing.body, /^The new Gryt couldn't join LAN party\. Try again in a bit\./);
  assert.doesNotMatch(missing.body, /no room/);
  assert.ok(!missing.actions.includes("your_devices"));
  const both = moveOutcome({ kind: "not_joined", full: ["a.example"], missing: ["b.example"] }, nameOf);
  assert.match(both.body, /^Friends has no room .* The new Gryt also couldn't join LAN party\. This app keeps working\.$/);
  assert.ok(both.actions.includes("your_devices") && both.actions.includes("retry"));
  assert.match(moveOutcome({ kind: "not_joined", full: HOSTS, missing: [] }, nameOf).body, /^Friends and LAN party have no room/);
});

check("a Mac is sent to download the new Gryt rather than told to check its connection", () => {
  const mac = moveOutcome({ kind: "failed", reason: "not_installed" }, nameOf, "mac");
  assert.ok(mac.actions.includes("download"));
  assert.doesNotMatch(mac.body, /internet/);
  assert.match(failedAs("not_installed").body, /internet/);
  assert.ok(!lastPageFacts("mac").some((f) => /installed/.test(f)), "a Mac isn't promised an install");
  assert.ok(lastPageFacts("windows").some((f) => /installed/.test(f)));
});

check("a call, or a Mac without the new Gryt, blocks every way of starting the move", () => {
  assert.deepEqual(startBlockers({ inCall: false, platform: "windows", grytrsFound: null }), []);
  assert.deepEqual(startBlockers({ inCall: true, platform: "windows", grytrsFound: null }), ["call"]);
  assert.deepEqual(startBlockers({ inCall: false, platform: "mac", grytrsFound: false }), ["install"]);
  assert.deepEqual(startBlockers({ inCall: false, platform: "mac", grytrsFound: null }), ["install"], "not until the check says it's there");
  assert.deepEqual(startBlockers({ inCall: false, platform: "mac", grytrsFound: true }), []);
  assert.deepEqual([...STARTS_MOVE].sort(), ["retry", "second_account"]);
});

check("screens name servers rather than hosts", () => {
  const o = moveOutcome({ kind: "not_in_dms", servers: ["a.example", "b.example"] }, nameOf);
  assert.match(o.body, /on Friends and LAN party\./);
});

check("progress only moves forward, and skips steps that don't apply", () => {
  assert.equal(furthestStep("adding", "history"), "adding");
  assert.equal(furthestStep("signing_in", "history"), "history");
  assert.equal(furthestStep("history", "signing_in"), "history", "sign-in comes before history");
  assert.equal(furthestStep(null, "starting"), "starting");
  const steps = moveSteps("history", false, false);
  assert.equal(steps.length, 5, "no install row, no sign-in row");
  assert.deepEqual(steps.map((s) => s.state), ["done", "done", "busy", "todo", "todo"]);
  assert.deepEqual(moveSteps("history", false, true).map((s) => s.state), ["done", "done", "done", "busy", "todo", "todo"]);
  assert.equal(moveSteps(null, true, true)[0].state, "busy");
  assert.equal(moveSteps("retiring", true, true).at(-1)?.state, "busy");
});

check("a Mac with a too-old new Gryt is sent to download it, and never sees an install row", () => {
  const mac = moveOutcome({ kind: "failed", reason: "grytrs_too_old" }, nameOf, "mac");
  assert.ok(mac.actions.includes("download"));
  assert.doesNotMatch(mac.body, /from here/);
  assert.match(failedAs("grytrs_too_old").body, /from here/);
  assert.ok(!showsInstall("mac", "installing"));
  assert.ok(showsInstall("windows", "installing"));
  assert.ok(!showsInstall("windows", "starting"));
});

check("a Mac says it's checking for the new Gryt before it says it's missing", () => {
  assert.equal(macInstall("mac", null), "checking");
  assert.equal(macInstall("mac", false), "missing");
  assert.equal(macInstall("mac", true), null);
  assert.equal(macInstall("windows", null), null);
  assert.equal(macInstall("windows", false), null);
});

const installedChecks = (async () => {
  let calls = 0;
  let release: (v: boolean) => void = () => undefined;
  const check = oneAtATime(() => {
    calls += 1;
    return new Promise<boolean>((resolve) => (release = resolve));
  });
  const first = check();
  const second = check();
  assert.equal(calls, 1, "a second check while one runs shares it");
  release(true);
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  void check();
  assert.equal(calls, 2, "a check after the last one finished runs again");
  release(false);
})().then(
  () => console.log("  ok  checks for the new Gryt never pile up"),
  (err: Error) => {
    failures += 1;
    console.error(`  FAIL  checks for the new Gryt never pile up\n        ${err.message}`);
  },
);
await installedChecks;

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
