// Run after native/audio-capture/build.sh in a macOS desktop session.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

if (process.platform !== "darwin") process.exit(0);
const binary = process.argv[2] ?? "build/native/audio-capture";

// Keep a known window alive throughout the lookup. Picking the first window
// on the desktop races with transient windows going away between processes.
const owner = spawnSync("swift", ["-e", `
import AppKit
NSApplication.shared.setActivationPolicy(.prohibited)
let window = NSWindow(contentRect: NSMakeRect(0, 0, 4, 4), styleMask: [.borderless],
                      backing: .buffered, defer: false)
window.alphaValue = 0.01
window.orderBack(nil)
defer { window.orderOut(nil) }

let helper = Process()
helper.executableURL = URL(fileURLWithPath: CommandLine.arguments[1])
helper.arguments = ["pid-of", String(window.windowNumber)]
helper.standardInput = FileHandle.nullDevice
try helper.run()
helper.waitUntilExit()
guard helper.terminationStatus == 0 else { exit(1) }
print(getpid())
`, binary], { timeout: 30000, maxBuffer: 4096, encoding: "utf8" });
assert.ifError(owner.error);
assert.equal(owner.status, 0, owner.stderr);
const [actual, expected, ...extra] = owner.stdout.trim().split(/\s+/);
assert.match(expected ?? "", /^[1-9]\d*$/);
assert.ok(actual === expected && !extra.length, "pid-of must return the window owner, never audio data");

for (const args of [["pid-of", "0"], ["pid-of", "oops"], ["include", "0"], ["include", "oops"], ["unknown", "1"]]) {
  const invalid = spawnSync(binary, args, { timeout: 3000, maxBuffer: 4096 });
  assert.ifError(invalid.error);
  assert.notEqual(invalid.status, 0);
  assert.equal(invalid.stdout.length, 0, "Invalid source must never start system capture");
}
console.log("macOS window audio helper protocol ok");
