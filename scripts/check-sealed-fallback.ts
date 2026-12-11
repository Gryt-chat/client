// A conversation that can be sealed is never sent in the clear. GRYT-729 said
// so and the code did the opposite; Carlo's DMs arrived readable. GRYT-1066.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const send = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "src/packages/socket/src/hooks/useChatSend.ts"),
  "utf8",
);

// The one place the seal happens has to refuse when it did not.
assert.match(
  send,
  /sealFailed = !sealed && sealDecisionRef\.current\?\.kind === "seal";/,
  "sendChat falls back to plaintext without checking the decision",
);
assert.match(
  send,
  /if \(queueRef\.current && !sealFailed\) queueRef\.current\.add\(nonce\);\s*\n\s*else markLatestPendingFailed\(pendingId\);/,
  "sendChat does not stop when a sealable conversation failed to seal",
);
// A seal that threw is a failure too, not a quiet plaintext send.
assert.match(send, /\} catch \{\s*\n\s*sealFailed = true;/);

// The plaintext branch has to stay for channels, which are never sealable.
assert.match(send, /else payload\.text = entry\.text;/, "a channel message is no longer sent at all");

console.log("sealed fallback: ok, the send refuses to downgrade");

// While this device's DM key or member id loads, a DM send waits rather than going out unasked (GRYT-2689).
const { sealPending } = await import("../src/packages/socket/src/hooks/sealPending.ts");
const dm = [{ server_user_id: "u2" }];
assert.equal(sealPending(dm, undefined, "u1"), true, "a send while the key loads goes out unasked");
assert.equal(sealPending(dm, { publicKey: new Uint8Array(32) }, undefined), true, "a send before the member id goes out unasked");
assert.equal(sealPending(dm, { publicKey: new Uint8Array(32) }, "u1"), false);
assert.equal(sealPending(dm, null, "u1"), false, "no key at all is asked about, not held");
assert.equal(sealPending(null, undefined, undefined), false, "a channel send was held");
assert.match(
  send,
  /if \(sealingPendingRef\.current\) \{\s*\n[^\n]*\n\s*returnDraft\(returnTo, \{ text: body, files \}\);\s*\n\s*return;\s*\n\s*\}\s*\n\s*const gateKey = plaintextGateKey\(\);/,
  "sendChat no longer holds a DM send before the plaintext ask",
);
console.log("sealed fallback: ok, a DM send waits for this device's key and id");
