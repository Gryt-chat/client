/** A switch kept in localStorage as "1" or "0", or `fallback` when it was never set or storage is blocked. */
export function storedFlag(key: string, fallback: boolean, storage?: Pick<Storage, "getItem">): boolean {
  try {
    const set = (storage ?? localStorage).getItem(key);
    return set === null ? fallback : set === "1";
  } catch {
    return fallback;
  }
}

export const VOICE_TRANSPORT_KEY = "gryt.voiceTransport";
export const VIDEO_TRANSPORT_KEY = "gryt.videoTransport";

/** Drops the switches from before the own transport was the default, so an old "0" doesn't keep anyone on WebRTC. */
export function dropOldTransportFlags(storage?: Pick<Storage, "removeItem">): void {
  try {
    const s = storage ?? localStorage;
    s.removeItem("gryt.ownAudioTransport");
    s.removeItem("gryt.ownVideoTransport");
  } catch {
    // Storage blocked: nothing was stored either.
  }
}

/** The own voice transport (GRYT-1818). On by default; the client stays on WebRTC when the SFU offers none. */
export function ownTransportOn(storage?: Pick<Storage, "getItem">): boolean {
  return storedFlag(VOICE_TRANSPORT_KEY, true, storage);
}

/** Shared windows on the SFU's video hub (GRYT-2261, GRYT-2390), read at start. On when the SFU offers it. */
export function ownVideoOn(storage?: Pick<Storage, "getItem">): boolean {
  return storedFlag(VIDEO_TRANSPORT_KEY, true, storage);
}
