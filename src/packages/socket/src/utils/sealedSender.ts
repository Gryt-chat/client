import { base64Url, base64UrlDecode } from "@gryt/crypto";

/** An envelope names the key it was sealed with, so it only counts as the sender's when that key is their pin (GRYT-2733). */
export function sealedBySender(
  sealed: string,
  senderId: string | null | undefined,
  self: { memberId: string; publicKey: Uint8Array },
  pinOf: (memberId: string) => string | undefined,
): boolean {
  try {
    const named = JSON.parse(sealed)?.sender;
    if (typeof named !== "string" || !senderId) return false;
    const expected = senderId === self.memberId ? base64Url(self.publicKey) : pinOf(senderId);
    return !!expected && base64Url(base64UrlDecode(named)) === expected;
  } catch {
    return false;
  }
}
