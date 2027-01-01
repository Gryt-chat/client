#!/usr/bin/env node
/* The lines the Electron app reads from and writes to GrytRS during the handover. */

import assert from "node:assert/strict";

import { splitLines } from "../electron/grytrsInstall.ts";
import { addedToEveryDm, everyServerSignedIn, globalForGrytRS, historyBatches, readGrytRSLine, serversWithoutGrytRS, userForGrytRS } from "../src/lib/pairing/grytrsLines.ts";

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
  assert.ok(everyServerSignedIn([{ signedIn: true }, { signedIn: true }], 2));
  assert.ok(!everyServerSignedIn([{ signedIn: true }, { signedIn: false }], 2));
  assert.ok(!everyServerSignedIn([{ signedIn: true }], 2));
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

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
