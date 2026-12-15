// A sealed message only counts as its sender's when the envelope's key is their pin (GRYT-2733).
import assert from "node:assert/strict";

import { asIdentityScope, base64Url, deriveDmKeyPair, sealMessage } from "@gryt/crypto";

import { sealedBySender } from "../src/packages/socket/src/utils/sealedSender.ts";

const scope = asIdentityScope("chat.example.invalid");
const keys = (n: number) => deriveDmKeyPair(Uint8Array.from({ length: 32 }, (_, i) => (i * n + n) % 251), scope);
const [alice, bob, mallory] = [keys(7), keys(11), keys(17)];
const seal = async (sender: typeof alice) =>
  JSON.stringify(await sealMessage({ plaintext: "hi", conversationId: "dm_g", senderKeys: sender, recipients: [{ memberId: "x", publicKey: sender.publicKey }, { memberId: "bob", publicKey: bob.publicKey }] }));
const me = { memberId: "bob", publicKey: bob.publicKey };
const pins = (id: string) => (id === "alice" ? base64Url(alice.publicKey) : undefined);

assert.equal(sealedBySender(await seal(alice), "alice", me, pins), true, "alice's own key");
assert.equal(sealedBySender(await seal(mallory), "alice", me, pins), false, "another key under alice's name");
assert.equal(sealedBySender(await seal(mallory), "carol", me, pins), false, "nobody pinned");
assert.equal(sealedBySender(await seal(bob), "bob", me, pins), true, "my own message");
assert.equal(sealedBySender(await seal(alice), null, me, pins), false, "no sender id");
assert.equal(sealedBySender("not json", "alice", me, pins), false);

console.log("sealed sender: a message opens as its sender's only on their pinned key, or ours for our own");
