// The own voice and video transports are on by default in every build, and a stored "0" or "1" still wins.

import assert from "node:assert/strict";

import { ownTransportOn, ownVideoOn, storedFlag } from "../src/packages/webRTC/src/adapters/transportFlags.ts";

const stored = (values: Record<string, string>) => ({ getItem: (key: string) => values[key] ?? null });
const blocked = { getItem: (): string | null => { throw new Error("SecurityError"); } };

assert.equal(ownTransportOn(stored({})), true, "the own voice transport isn't on by default");
assert.equal(ownVideoOn(stored({})), true, "the own video transport isn't on by default");
assert.equal(ownTransportOn(blocked), true, "blocked storage turned the own voice transport off");
assert.equal(ownVideoOn(blocked), true, "blocked storage turned the own video transport off");

assert.equal(ownTransportOn(stored({ "gryt.ownAudioTransport": "0" })), false, "a stored 0 didn't turn voice back to WebRTC");
assert.equal(ownVideoOn(stored({ "gryt.ownVideoTransport": "0" })), false, "a stored 0 didn't turn video back to WebRTC");
assert.equal(ownTransportOn(stored({ "gryt.ownAudioTransport": "1" })), true);
assert.equal(ownVideoOn(stored({ "gryt.ownVideoTransport": "1" })), true);

assert.equal(storedFlag("gryt.nativeVoice", false, stored({})), false, "an unset flag didn't take its fallback");
assert.equal(storedFlag("gryt.nativeVoice", false, stored({ "gryt.nativeVoice": "1" })), true);

console.log("transport defaults: own voice and video on unless a stored 0 says otherwise");
