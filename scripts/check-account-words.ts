/**
 * "Show my 24 words" for a signed-in account: asked first, read only after yes, and only
 * where this device holds the message key. The words are that key (GRYT-1498).
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  HIDDEN,
  nextWordsView,
  RECOVERY_KEY_FILE_NAME,
  recoveryKeyFileText,
  type WordsView,
} from "../src/packages/settings/src/components/recoveryWordsStep.ts";

const WORDS = "abandon amount liar amount expire adjust cage candy arch gather drum bullet";
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function context(keyIsHere: boolean) {
  const ctx = { reads: 0, keyIsHere, readWords: async () => { ctx.reads++; return WORDS; } };
  return ctx;
}

// ── the ordinary path: ask, confirm, shown ──────────────────────────────────
{
  const ctx = context(true);
  const asking = await nextWordsView(HIDDEN, "show", ctx);
  assert.deepEqual(asking, { step: "confirming" }, "the first press asks");
  assert.equal(ctx.reads, 0, "and reads nothing yet");

  const shown = await nextWordsView(asking, "confirm", ctx);
  assert.deepEqual(shown, { step: "shown", words: WORDS });
  assert.equal(ctx.reads, 1);

  assert.deepEqual(await nextWordsView(shown, "hide", ctx), HIDDEN);
  assert.deepEqual(await nextWordsView(asking, "hide", ctx), HIDDEN, "cancel at the question");
  assert.equal(ctx.reads, 1);
}

// ── no way round the question ───────────────────────────────────────────────
{
  const ctx = context(true);
  assert.deepEqual(await nextWordsView(HIDDEN, "confirm", ctx), HIDDEN, "confirming what was never asked shows nothing");
  assert.equal(ctx.reads, 0);
}

// ── a device without the key never reads them ───────────────────────────────
{
  const ctx = context(false);
  const views: WordsView[] = [HIDDEN, { step: "confirming" }, { step: "shown", words: WORDS }];
  for (const view of views) {
    for (const action of ["show", "confirm", "hide"] as const) {
      assert.deepEqual(await nextWordsView(view, action, ctx), HIDDEN, `${view.step} + ${action}`);
    }
  }
  assert.equal(ctx.reads, 0);
}

// ── the saved file ──────────────────────────────────────────────────────────
{
  const text = recoveryKeyFileText(`  ${WORDS}\n`);
  assert.equal(text.split("\n")[2], WORDS, "the words on a line of their own, trimmed");
  assert.match(text, /My phone isn't here/, "says what to choose on a new device");
  assert.match(text, /Keep this file private/);

  const guest = recoveryKeyFileText(WORDS, true);
  assert.equal(guest.split("\n")[2], WORDS);
  assert.doesNotMatch(guest, /My phone isn't here|encryption key/, "a guest identity has neither");
  assert.match(guest, /Restore identity/, "names the button a guest restores with");
  assert.equal(RECOVERY_KEY_FILE_NAME, "Gryt recovery key.txt");
}

// ── where it is drawn ───────────────────────────────────────────────────────
{
  const reveal = read("src/packages/settings/src/components/recoveryWords.tsx");
  assert.match(reveal, /if \(!keyIsHere\) return null;/, "nothing at all without the key");
  assert.match(reveal, /nextWordsView\(view, action, \{ keyIsHere, readWords: getIdentityWords \}\)/);
  assert.match(reveal, /Anyone with these words can read your direct messages and become you/);

  const section = read("src/packages/settings/src/components/messageKeySection.tsx");
  assert.match(section, /\{keyIsHere && !open && \(/, "the account section gates it on the key");
  assert.equal((section.match(/<SaveWordsFirst /g) ?? []).length, 2, "both reset warnings link to it");

  const guest = read("src/packages/settings/src/components/localIdentitySection.tsx");
  assert.match(guest, /<RecoveryWordsPanel/, "the guest section shares the panel rather than a copy");
  assert.match(guest, /onHide=\{closePanel\}\n\s+guest\n/, "and asks for the guest file text");
  assert.doesNotMatch(guest, /navigator\.clipboard/);

  const security = read("src/packages/settings/src/components/securitySettings.tsx");
  assert.match(security, /\{!isSignedIn && <LocalIdentitySection \/>\}/, "guests keep their own section");
}

console.log("check-account-words: asked first, read only after yes, never without the key");
