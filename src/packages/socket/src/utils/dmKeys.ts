import { OwnMemberIdChanged } from "@gryt/core";
import toast from "react-hot-toast";

import { accountKeyProof, dmKeyBindingFor, personKeyBindingFor } from "@/common";

import { thisDeviceCertificateName } from "../mls/deviceName";

/**
 * Publishing this device's DM key. The one part of this that needs a socket;
 * deciding about everybody else's is `member-keys` in `@gryt/crypto`.
 */

/** The person key binding to publish, or null with the reason shown when this device won't sign for the id. */
export async function personKeyBindingOrSay(host: string): Promise<string | null> {
  try {
    return await personKeyBindingFor(host);
  } catch (e) {
    if (!(e instanceof OwnMemberIdChanged)) throw e;
    toast.error(e.message, { id: `own-member-id:${host}` });
    return null;
  }
}

/**
 * Send this device's binding for a server it is a member of. **Do not gate this
 * on `identitySourceUsedFor`** — it is empty after a reload (GRYT-758).
 */
export async function publishDmKey(
  socket: { emit: (event: string, payload: unknown, ack?: (reply: { ok?: boolean; error?: string }) => void) => unknown },
  host: string,
  { replace = false, asAccount = false }: { replace?: boolean; asAccount?: boolean } = {},
): Promise<boolean> {
  try {
    const binding = await dmKeyBindingFor(host);
    if (!binding) return false;
    const account = asAccount ? await accountKeyProof(binding) : undefined;
    // A server from before GRYT-1868 never answers, and took the key anyway.
    return await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(true), 10_000);
      socket.emit("dm:key:publish", { binding, deviceName: thisDeviceCertificateName(), ...(replace || account ? { replace: true } : {}), ...(account ? { account } : {}) }, (reply) => {
        clearTimeout(timer);
        resolve(reply?.ok !== false);
      });
    });
  } catch (e) {
    if (e instanceof OwnMemberIdChanged) toast.error(e.message, { id: `own-member-id:${host}` });
    // No seed yet, or storage that will not answer. Nothing to retry against.
    return false;
  }
}
