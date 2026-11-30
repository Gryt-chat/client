// A pin made before client#1350 set the app ID opened a second taskbar button on Windows.

import assert from "node:assert/strict";

const { pinsToFix } = await import("../electron/taskbarPin.ts");

const exe = "C:\\Users\\a\\AppData\\Local\\Programs\\Gryt Chat\\Gryt Chat.exe";
const pins = [
  { path: "old.lnk", link: { target: exe.toUpperCase() } },
  { path: "done.lnk", link: { target: exe, appUserModelId: "com.gryt.chat" } },
  { path: "other.lnk", link: { target: "C:\\Windows\\explorer.exe" } },
  { path: "wrong-id.lnk", link: { target: exe, appUserModelId: "electron.app.Gryt Chat" } },
];

assert.deepEqual(pinsToFix(pins, exe, "com.gryt.chat"), ["old.lnk", "wrong-id.lnk"]);
assert.deepEqual(pinsToFix([], exe, "com.gryt.chat"), []);

console.log("taskbar-pin: ok");
