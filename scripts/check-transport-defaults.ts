// The own voice and video transports are on by default in every build, and a stored "0" or "1" still wins.

import assert from "node:assert/strict";

import { dropOldTransportFlags, ownTransportOn, ownVideoOn, storedFlag } from "../src/packages/webRTC/src/adapters/transportFlags.ts";

const stored = (values: Record<string, string>) => ({ getItem: (key: string) => values[key] ?? null });
const blocked = {
  getItem: (): string | null => { throw new Error("SecurityError"); },
  removeItem: (): void => { throw new Error("SecurityError"); },
};

assert.equal(ownTransportOn(stored({})), true, "the own voice transport isn't on by default");
assert.equal(ownVideoOn(stored({})), true, "the own video transport isn't on by default");
assert.equal(ownTransportOn(blocked), true, "blocked storage turned the own voice transport off");
assert.equal(ownVideoOn(blocked), true, "blocked storage turned the own video transport off");

assert.equal(ownTransportOn(stored({ "gryt.voiceTransport": "0" })), false, "a stored 0 didn't turn voice back to WebRTC");
assert.equal(ownVideoOn(stored({ "gryt.videoTransport": "0" })), false, "a stored 0 didn't turn video back to WebRTC");
assert.equal(ownTransportOn(stored({ "gryt.voiceTransport": "1" })), true);
assert.equal(ownVideoOn(stored({ "gryt.videoTransport": "1" })), true);

const old = new Map([["gryt.ownAudioTransport", "0"], ["gryt.ownVideoTransport", "0"], ["gryt.voiceTransport", "0"]]);
const oldStorage = { getItem: (key: string) => old.get(key) ?? null, removeItem: (key: string) => void old.delete(key) };
assert.equal(ownTransportOn(stored({ "gryt.ownAudioTransport": "0" })), true, "the old voice switch still turned the own transport off");
assert.equal(ownVideoOn(stored({ "gryt.ownVideoTransport": "0" })), true, "the old video switch still turned the own transport off");
dropOldTransportFlags(oldStorage);
assert.deepEqual([...old.keys()], ["gryt.voiceTransport"], "the old switches weren't dropped, or the new one was");
assert.equal(ownTransportOn(oldStorage), false, "the toggle stopped working after the reset");
dropOldTransportFlags(blocked);

assert.equal(storedFlag("gryt.nativeVoice", false, stored({})), false, "an unset flag didn't take its fallback");
assert.equal(storedFlag("gryt.nativeVoice", false, stored({ "gryt.nativeVoice": "1" })), true);

console.log("transport defaults: own voice and video on unless a stored 0 says otherwise, old switches dropped");
