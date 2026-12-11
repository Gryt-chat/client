/**
 * What a yes to "Were you here as a guest before?" shows, and how held messages
 * follow a guest the server merged into an account.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { claimOutcomeToast, expectClaimOutcome, guestIsGone, takeClaimOutcome, CLAIM_OUTCOME_WAIT_MS } = await import(
  "../src/packages/lib/identityClaimOutcome.ts"
);
const { mergeSender, mergeSenders } = await import("../src/packages/socket/src/utils/mergeSender.ts");

// ── the toast for each answer the server can give ───────────────────

assert.equal(claimOutcomeToast("carried")?.tone, "success");
assert.equal(claimOutcomeToast("merged")?.tone, "success");
assert.match(claimOutcomeToast("merged")?.message ?? "", /keeps its name, picture and roles/);
assert.equal(claimOutcomeToast("no_prior_membership")?.tone, "info");
assert.equal(claimOutcomeToast("failed")?.tone, "error");

// A server from before the field says nothing, and neither does the client.
assert.equal(claimOutcomeToast(undefined), null);
assert.equal(claimOutcomeToast("account_already_member"), null);

// ── which answers leave no guest to offer again ─────────────────────

for (const gone of ["carried", "merged", "no_prior_membership"]) assert.equal(guestIsGone(gone), true, gone);
// A failure or an older server says nothing about the guest, so it's still offered.
for (const kept of ["failed", "account_already_member", undefined]) assert.equal(guestIsGone(kept), false, String(kept));

// ── only the join right after the click gets one ────────────────────

assert.equal(takeClaimOutcome("a.example", 0), false, "nobody asked");

expectClaimOutcome("a.example", 1_000);
assert.equal(takeClaimOutcome("b.example", 1_500), false, "another server's join is not the answer");
assert.equal(takeClaimOutcome("a.example", 1_500), true);
assert.equal(takeClaimOutcome("a.example", 1_600), false, "a rejoin afterwards reports the stored yes again");

expectClaimOutcome("a.example", 0);
assert.equal(takeClaimOutcome("a.example", CLAIM_OUTCOME_WAIT_MS + 1), false, "a join that came much later");

// ── held messages follow the merge ──────────────────────────────────

const guest = "user_guest";
const account = "user_account";
const other = "user_other";

const message = (id: string, sender: string, reactions: { src: string; amount: number; users: string[] }[] | null = null) => ({
  conversation_id: "general",
  message_id: id,
  sender_server_id: sender,
  text: id,
  attachments: null,
  created_at: "2026-09-15T10:00:00.000Z",
  reactions,
});

{
  const sent = mergeSender(message("m1", guest), guest, account);
  assert.equal(sent.sender_server_id, account);
}

{
  const both = mergeSender(
    message("m2", other, [
      { src: "👍", amount: 3, users: [guest, other, account] },
      { src: "🎉", amount: 1, users: [guest] },
      { src: "👀", amount: 1, users: [other] },
    ]),
    guest,
    account,
  );
  assert.deepEqual(both.reactions?.[0], { src: "👍", amount: 2, users: [account, other] }, "somebody who reacted as both counts once");
  assert.deepEqual(both.reactions?.[1], { src: "🎉", amount: 1, users: [account] });
  assert.equal(both.sender_server_id, other);
}

{
  const untouched = message("m3", other, [{ src: "👀", amount: 1, users: [other] }]);
  assert.equal(mergeSender(untouched, guest, account), untouched, "a row that never named the guest keeps its identity");

  const list = [untouched, message("m4", other)];
  assert.equal(mergeSenders(list, guest, account), list, "so does a list with nothing to change");

  const mixed = [untouched, message("m5", guest)];
  const merged = mergeSenders(mixed, guest, account);
  assert.notEqual(merged, mixed);
  assert.equal(merged[0], untouched);
  assert.equal(merged[1].sender_server_id, account);
}


// The server writes `identityClaim`, so a "merged" reply must not reset the member id this device signs for (GRYT-2689).
for (const file of ["src/packages/socket/src/hooks/registerServerSocketEvents.ts", "src/packages/lib/identityClaimOutcome.ts"]) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  assert.doesNotMatch(source, /ownMemberIds|OWN_MEMBER_IDS_KEY|forgetOwnMemberId/, `${file} touches the member id this device signs for`);
}

// Only this device's own sign-in or claim lets its signed id move (GRYT-2689), never the server's reply.
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
assert.match(read("src/packages/common/src/auth/answer-challenge.ts"), /if \(link\) await expectClaimedMemberId\(host\);/, "a claim this device sent doesn't open the id move");
assert.equal(read("src/packages/common/src/hooks/useAccount.tsx").match(/await expectAccountMemberIds\(\);/g)?.length, 3, "a sign-in path doesn't open the id move");
// An id this device won't sign for stops the person key publish, never the MLS session.
const serverMls = read("src/packages/socket/src/mls/serverMls.ts");
assert.doesNotMatch(serverMls, /personKeyBindingFor\(/, "serverMls signs a person key where a refusal stops the session");
assert.match(read("src/packages/socket/src/utils/dmKeys.ts"), /if \(!\(e instanceof OwnMemberIdChanged\)\) throw e;[\s\S]*?return null;/);

console.log("identity claim: outcome toasts and merged senders behave");
