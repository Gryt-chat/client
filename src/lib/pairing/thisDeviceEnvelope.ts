import type { PairingAccount, PairingEnvelope } from "@gryt/crypto";

import { getRememberedScheme, identityScopeFor, initKeycloak, listPeerPins, readIdentityForLinking } from "@/common";
import { seenOnMlsFor } from "@/socket/src/mls/seenOnMls";

import { getGrytConfig } from "../../config";
import { accountFromToken, buildEnvelope } from "./envelope";

export type HandoverServer = { host: string; name: string };

/** This device's identity, account and servers, as linking hands them over. */
export async function envelopeForThisDevice(servers: readonly HandoverServer[], signedIn: boolean, from: string): Promise<{ envelope: PairingEnvelope; account: PairingAccount | null }> {
  const cfg = getGrytConfig();
  const { seed, keys } = await readIdentityForLinking();
  let account: PairingAccount | null = null;
  if (signedIn) {
    const { keycloak } = await initKeycloak();
    account = accountFromToken(keycloak.tokenParsed, { clientId: cfg.GRYT_OIDC_CLIENT_ID, identityUrl: cfg.GRYT_IDENTITY_URL });
    if (!account) throw new Error("Couldn't read which account this device is signed in to.");
  }
  const envelope = buildEnvelope({
    seed,
    keys,
    account: account ?? undefined,
    servers: servers.map(({ host, name }) => ({ host, name, scope: identityScopeFor(host), scheme: getRememberedScheme(host) })),
    pins: listPeerPins(),
    seenOnMls: (scope, memberId) => seenOnMlsFor(scope).has(memberId),
    from,
  });
  return { envelope, account };
}
