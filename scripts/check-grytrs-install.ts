#!/usr/bin/env node
/* Checks the pieces the Electron app uses to find, fetch and check GrytRS before a handover. */

import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";

import {
  fileMatches,
  GRYTRS_KEYS,
  grytrsRunsHere,
  handoverCase,
  manifestFile,
  parseStatus,
  parseUninstallKey,
  verifyManifest,
} from "../electron/grytrsInstall.ts";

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

console.log("grytrs install");

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const x = publicKey.export({ format: "jwk" }).x as string;
const signed = (manifest: string) => sign(null, Buffer.concat([Buffer.from("gryt-rs update manifest v1\n"), Buffer.from(manifest)]), privateKey).toString("base64");

const setup = Buffer.from("setup bytes");
const sha = createHash("sha512").update(setup).digest("base64");
const yml = [
  "version: 1.2.0",
  "files:",
  "  - url: GrytRS-1.2.0-win-x64-portable.zip",
  "    sha512: AAA=",
  "    size: 10",
  "  - url: GrytRS-1.2.0-win-x64-setup.exe",
  `    sha512: ${sha}`,
  `    size: ${setup.length}`,
  "path: GrytRS-1.2.0-win-x64-portable.zip",
  "sha512: AAA=",
  "",
].join("\n");

check("a manifest checks out only unchanged and under a trusted key", () => {
  const sig = signed(yml);
  assert.ok(verifyManifest(Buffer.from(yml), sig, [x]));
  assert.ok(verifyManifest(Buffer.from(yml), `${sig}\n`, [x]));
  assert.ok(!verifyManifest(Buffer.from(yml.replace("1.2.0", "1.2.1")), sig, [x]));
  assert.ok(!verifyManifest(Buffer.from(yml), sig, GRYTRS_KEYS));
  assert.ok(!verifyManifest(Buffer.from(yml), "", [x]));
  assert.ok(!verifyManifest(Buffer.from(yml), "not base64!", [x]));
});

check("a signature over the bare manifest is refused", () => {
  const bare = sign(null, Buffer.from(yml), privateKey).toString("base64");
  assert.ok(!verifyManifest(Buffer.from(yml), bare, [x]));
});

check("the setup is found in the manifest and checked by its hash and size", () => {
  const file = manifestFile(yml, "-win-x64-setup.exe");
  assert.deepEqual(file, { version: "1.2.0", url: "GrytRS-1.2.0-win-x64-setup.exe", sha512: sha, size: setup.length });
  assert.ok(file && fileMatches(file, setup));
  assert.ok(file && !fileMatches(file, Buffer.from("setup bytez")));
  assert.equal(manifestFile(yml, ".dmg"), null);
  assert.equal(manifestFile("files:\n  - url: a.exe\n", ".exe"), null);
});

check("the status line is read past log noise", () => {
  const line = JSON.stringify({ version: "1.2.0", handoverProtocol: 1, hasIdentity: false, personKeyFingerprint: null, otherAccounts: ["t2", 4] });
  assert.deepEqual(parseStatus(`link     something\n${line}\n`), {
    version: "1.2.0",
    handoverProtocol: 1,
    hasIdentity: false,
    personKeyFingerprint: null,
    otherAccounts: ["t2"],
  });
  assert.equal(parseStatus("unknown argument --handover-status\n"), null);
});

check("the case comes from the fingerprints", () => {
  const status = { version: "1", handoverProtocol: 1, hasIdentity: true, personKeyFingerprint: "a", otherAccounts: ["b"] };
  assert.equal(handoverCase(status, "a"), "same");
  assert.equal(handoverCase(status, "b"), "same");
  assert.equal(handoverCase(status, "c"), "other");
  assert.equal(handoverCase({ ...status, hasIdentity: false }, "c"), "fresh");
});

check("the uninstall key gives the version and folder", () => {
  const reg = [
    "",
    "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\GrytRS",
    "    DisplayName    REG_SZ    GrytRS",
    "    DisplayVersion    REG_SZ    1.2.0",
    "    InstallLocation    REG_SZ    C:\\Users\\someone\\AppData\\Local\\Programs\\GrytRS",
    "",
  ].join("\r\n");
  assert.deepEqual(parseUninstallKey(reg), { version: "1.2.0", location: "C:\\Users\\someone\\AppData\\Local\\Programs\\GrytRS" });
  assert.equal(parseUninstallKey("ERROR: The system was unable to find the specified registry key"), null);
});

check("the move is offered only where GrytRS has a build", () => {
  assert.ok(grytrsRunsHere("win32", "x64", false));
  assert.ok(grytrsRunsHere("darwin", "arm64", false));
  assert.ok(grytrsRunsHere("darwin", "x64", true), "an x64 build under Rosetta is on Apple silicon");
  assert.ok(!grytrsRunsHere("darwin", "x64", false), "an Intel Mac keeps Electron");
  assert.ok(!grytrsRunsHere("linux", "x64", false));
  assert.ok(!grytrsRunsHere("linux", "arm64", false));
  assert.ok(!grytrsRunsHere("win32", "arm64", false), "Windows on arm64 waits until the x64 setup is tested there");
  assert.ok(!grytrsRunsHere("win32", "x64", true), "nor an x64 build translated on Windows arm64");
});

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
