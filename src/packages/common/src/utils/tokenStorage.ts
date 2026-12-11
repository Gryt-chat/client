import { OWN_MEMBER_IDS_KEY } from "@gryt/core";
import { jwtDecode } from "jwt-decode";

import { forgetAllServerFileAccess, forgetServerFileAccess, hasServerFileAccess, holdServerFileAccess } from "./fileUrlAuth";

export type AccessTokenStorageMode = "local" | "session";

const MODE_KEY = "accessTokenStorageMode";

export function getAccessTokenStorageMode(): AccessTokenStorageMode {
  try {
    const v = (localStorage.getItem(MODE_KEY) || "").toLowerCase();
    return v === "session" ? "session" : "local";
  } catch {
    return "local";
  }
}

export function setAccessTokenStorageMode(mode: AccessTokenStorageMode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // ignore
  }
}

function readFrom(storage: Storage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeTo(storage: Storage | undefined, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // ignore
  }
}

function removeFrom(storage: Storage | undefined, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // ignore
  }
}

export function getStoredAccessToken(key: string): string | null {
  const mode = getAccessTokenStorageMode();
  let result: string | null;
  if (mode === "session") {
    result = readFrom(sessionStorage, key) ?? readFrom(localStorage, key);
  } else {
    result = readFrom(localStorage, key) ?? readFrom(sessionStorage, key);
  }
  return result;
}

export function setStoredAccessToken(key: string, value: string): void {
  const mode = getAccessTokenStorageMode();
  console.log("[TokenStorage] setStoredAccessToken:", key, "mode:", mode, "length:", value.length);
  removeFrom(localStorage, key);
  removeFrom(sessionStorage, key);
  if (mode === "session") writeTo(sessionStorage, key, value);
  else writeTo(localStorage, key, value);

  const readBack = mode === "session"
    ? readFrom(sessionStorage, key)
    : readFrom(localStorage, key);
  if (readBack === null) {
    console.error("[TokenStorage] VERIFICATION FAILED — read-back null for", key);
  } else {
    console.log("[TokenStorage] verified OK for", key);
  }
}

export function removeStoredAccessToken(key: string): void {
  console.log("[TokenStorage] removeStoredAccessToken:", key);
  removeFrom(localStorage, key);
  removeFrom(sessionStorage, key);
}

export function getServerAccessToken(host: string): string | null {
  return getStoredAccessToken(`accessToken_${host}`);
}

export function setServerAccessToken(host: string, token: string): void {
  setStoredAccessToken(`accessToken_${host}`, token);
}

export function removeServerAccessToken(host: string): void {
  removeStoredAccessToken(`accessToken_${host}`);
}

// ── File access ───────────────────────────────────────────────────
//
// Upload URLs are signed with a key held in memory (fileUrlAuth.ts, GRYT-1549). Only an older
// server's file token is kept on disk, and it is only used once that server proves itself.

/** From `server:joined`, `token:refreshed` or `file:key`. */
export function setServerFileAccess(host: string, grant: { fileKey?: unknown; fileToken?: string | null }): void {
  const took = holdServerFileAccess(host, grant);
  if (took === "key") removeStoredAccessToken(`fileToken_${host}`);
  if (took === "token" && grant.fileToken) setStoredAccessToken(`fileToken_${host}`, grant.fileToken);
}

/** After the socket's proof: an older server sends no key on a restored session, only its token. */
export function restoreServerFileToken(host: string): void {
  if (hasServerFileAccess(host)) return;
  const token = getStoredAccessToken(`fileToken_${host}`);
  if (token) holdServerFileAccess(host, { fileToken: token });
}

export function removeServerFileToken(host: string): void {
  removeStoredAccessToken(`fileToken_${host}`);
  forgetServerFileAccess(host);
}

// ── Refresh tokens ────────────────────────────────────────────────

export function getServerRefreshToken(host: string): string | null {
  return getStoredAccessToken(`refreshToken_${host}`);
}

export function setServerRefreshToken(host: string, token: string): void {
  setStoredAccessToken(`refreshToken_${host}`, token);
}

export function removeServerRefreshToken(host: string): void {
  removeStoredAccessToken(`refreshToken_${host}`);
}

export function clearAllServerTokens(): void {
  console.log("[TokenStorage] clearAllServerTokens called");
  const clear = (storage: Storage | undefined, name: string) => {
    if (!storage) return;
    const keysToRemove: string[] = [];
    try {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && (key.startsWith("accessToken_") || key.startsWith("serverUserId_") || key.startsWith("refreshToken_") || key.startsWith("fileToken_"))) keysToRemove.push(key);
      }
      console.log(`[TokenStorage] clearAllServerTokens: removing ${keysToRemove.length} keys from ${name}:`, keysToRemove.join(", "));
      keysToRemove.forEach((k) => storage.removeItem(k));
    } catch {
      // ignore
    }
  };
  clear(localStorage, "localStorage");
  clear(sessionStorage, "sessionStorage");
  // The ids this device signed its keys for go with the sessions, so the next account starts afresh.
  localStorage.removeItem(OWN_MEMBER_IDS_KEY);
  forgetAllServerFileAccess();
}

export function migrateAccessTokensToMode(mode: AccessTokenStorageMode): void {
  setAccessTokenStorageMode(mode);
  const keys = new Set<string>();
  const collect = (storage: Storage | undefined) => {
    if (!storage) return;
    try {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && (key.startsWith("accessToken_") || key.startsWith("refreshToken_"))) keys.add(key);
      }
    } catch {
      // ignore
    }
  };
  collect(localStorage);
  collect(sessionStorage);
  for (const k of keys) {
    const v = readFrom(localStorage, k) ?? readFrom(sessionStorage, k);
    if (v) setStoredAccessToken(k, v);
    else removeStoredAccessToken(k);
  }
}


/**
 * Your own per-server user id, read out of the access token for that host. The
 * member list only tells you about other people; the token is the one place.
 */
export function getOwnServerUserId(host: string | null | undefined): string | undefined {
  if (!host) return undefined;
  const token = getServerAccessToken(host);
  if (!token) return undefined;

  try {
    return jwtDecode<{ serverUserId?: string }>(token).serverUserId;
  } catch {
    return undefined;
  }
}

/**
 * The seed to draw your own generated avatar from: this server, then any server
 * you are on, then the account. Nickname would match but is not unique.
 */
export function ownAvatarSeed(
  hosts: Array<string | null | undefined>,
  grytUserId?: string | null,
): string | undefined {
  for (const host of hosts) {
    const id = getOwnServerUserId(host);
    if (id) return id;
  }
  return grytUserId ?? undefined;
}
