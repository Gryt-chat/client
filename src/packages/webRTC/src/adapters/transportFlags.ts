/** A switch kept in localStorage as "1" or "0", or `fallback` when it was never set or storage is blocked. */
export function storedFlag(key: string, fallback: boolean, storage?: Pick<Storage, "getItem">): boolean {
  try {
    const set = (storage ?? localStorage).getItem(key);
    return set === null ? fallback : set === "1";
  } catch {
    return fallback;
  }
}

/** The own voice transport (GRYT-1818). On by default; the client stays on WebRTC when the SFU offers none. */
export function ownTransportOn(storage?: Pick<Storage, "getItem">): boolean {
  return storedFlag("gryt.ownAudioTransport", true, storage);
}

/** Shared windows on the SFU's video hub (GRYT-2261, GRYT-2390), read at start. On when the SFU offers it. */
export function ownVideoOn(storage?: Pick<Storage, "getItem">): boolean {
  return storedFlag("gryt.ownVideoTransport", true, storage);
}
