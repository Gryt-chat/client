import { foreignKeyDay, keyBookId } from "@gryt/core";
import { Alert, Button, Dialog, IconButton, TextField } from "@gryt/ui";
import { Key as PiKey, Warning } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useState } from "react";
import toast from "react-hot-toast";

import { accountKeyCall, accountKeyThumbprint, clearIdentityCertificate, fetchKeyBook, getCertificateSub, getValidCertificate, restoreIdentityFromWords, useAccount } from "@/common";

import { getGrytConfig } from "../config";
import { getElectronAPI } from "../lib/electron";
import { PiX } from "../lib/icons";
import { useApproveDevice } from "../lib/pairing/useApproveDevice";
import { useLinkDevice } from "../lib/pairing/useLinkDevice";
import { openUserSettings } from "../packages/socket/src/utils/openUserSettings";
import { LinkCode } from "./linkDevice";

/**
 * Signing in needs a device that already has your key (GRYT-2016): this one doesn't, so it's linked,
 * restored from the words, or reset over 30 days. A device that has the key is told about a reset.
 */
export function SignInApproval() {
  const { isSignedIn } = useAccount();
  const { isOpen: linking } = useLinkDevice();
  const [needed, setNeeded] = useState<{ resetAt: number | null } | null>(null);
  const [warning, setWarning] = useState<number | null>(null);
  const [words, setWords] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notMe, setNotMe] = useState(false);
  const [denied, setDenied] = useState(false);
  const [newKeyDay, setNewKeyDay] = useState<string | null>(null);
  const { open: openApproveDevice } = useApproveDevice();

  useEffect(() => {
    const onApprove = () => openApproveDevice();
    const onNotMe = () => setNotMe(true);
    const onDenied = () => setDenied(true);
    window.addEventListener("gryt:open-approve-device", onApprove);
    window.addEventListener("gryt:not-me", onNotMe);
    window.addEventListener("gryt:approve-denied", onDenied);
    return () => {
      window.removeEventListener("gryt:open-approve-device", onApprove);
      window.removeEventListener("gryt:not-me", onNotMe);
      window.removeEventListener("gryt:approve-denied", onDenied);
    };
  }, [openApproveDevice]);

  const changePassword = () => {
    const url = `${getGrytConfig().GRYT_OIDC_ISSUER.replace(/\/+$/, "")}/account`;
    const api = getElectronAPI();
    if (api) api.openExternal(url);
    else window.open(url, "_blank", "noopener,noreferrer");
    setNotMe(false);
  };

  useEffect(() => {
    const onNeeded = (e: Event) => setNeeded({ resetAt: (e as CustomEvent<{ resetAt: number | null }>).detail?.resetAt ?? null });
    window.addEventListener("gryt:sign-in-approval", onNeeded);
    return () => window.removeEventListener("gryt:sign-in-approval", onNeeded);
  }, []);

  useEffect(() => {
    if (!isSignedIn) return;
    void accountKeyCall("status").then(async (s) => {
      if (s?.known && s.resetAt && !s.resetIsYours) setWarning(s.resetAt);
      // One key per account: the first device of a several-key account to get here keeps its key.
      if (s?.known && s.multi && (await accountKeyCall("claim"))?.result === "kept") showKeptKey();
      // A saved certificate outlives a dropped key by days; a fresh one asks to be approved.
      if (s && !s.known) {
        clearIdentityCertificate();
        void getValidCertificate().catch(() => undefined);
      }
    });
  }, [isSignedIn]);

  useEffect(() => {
    if (!isSignedIn) return;
    void watchKeyBook().then((day) => { if (day) setNewKeyDay(day); });
  }, [isSignedIn]);

  const restore = async () => {
    if (busy) return;
    if (!words?.trim()) {
      toast.error("Type your 24 words first.");
      return;
    }
    setBusy(true);
    try {
      await restoreIdentityFromWords(words ?? "");
      toast.success("Your key is on this device now. Reloading…", { duration: 4000 });
      setTimeout(() => window.location.reload(), 1500);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Those words didn't work.");
      setBusy(false);
    }
  };

  const reset = async () => {
    if (busy) return;
    setBusy(true);
    const r = await accountKeyCall("reset");
    setBusy(false);
    if (r?.at) setNeeded({ resetAt: r.at });
    else toast.error("That didn't go through. Try again in a moment.");
  };

  const stop = async () => {
    if (busy) return;
    setBusy(true);
    const r = await accountKeyCall("reset/cancel");
    setBusy(false);
    if (r?.ok) {
      toast.success("Stopped. Change your password if that wasn't you.");
      setWarning(null);
    } else toast.error("That didn't go through. Try again in a moment.");
  };

  return (
    <>
      <Dialog.Root open={!!needed && !linking} onOpenChange={(open) => { if (!open) setNeeded(null); }}>
        <Dialog.Portal>
          <Dialog.Backdrop />
          <Dialog.Popup className="w-[28rem] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <Dialog.Close className="absolute top-3 right-3" render={<IconButton size="small" aria-label="Later" />}>
              <PiX size={16} />
            </Dialog.Close>
            <Dialog.Title className="pr-10">{words === null ? "Where is Gryt open?" : "Other ways"}</Dialog.Title>
            <div className="mt-3 flex flex-col gap-4 text-sm">
              {needed?.resetAt && (
                <Alert severity="info">
                  This device gets in on {new Date(needed.resetAt).toLocaleDateString()}, unless one of your devices stops it.
                </Alert>
              )}
              {words === null ? (
                <ApproveCode otherWays={<Button size="xsmall" tone="neutral" onClick={() => setWords("")}>Other ways</Button>} />
              ) : (
                <div className="flex flex-col gap-3">
                  <TextField type="password" label="Your 24 words" autoComplete="current-password" placeholder="word word word …" value={words} onChange={(e) => setWords(e.target.value)} />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="small" onClick={() => void restore()}>{busy ? "Checking…" : "Use these words"}</Button>
                    <Button size="small" tone="neutral" onClick={() => setWords(null)}>Back</Button>
                    {!needed?.resetAt && (
                      <button type="button" className="gryt-link ml-auto text-xs" onClick={() => void reset()}>I&rsquo;ve lost every device</button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={warning !== null} onOpenChange={(open) => { if (!open) setWarning(null); }}>
        <Dialog.Portal>
          <Dialog.Backdrop />
          <Dialog.Popup className="w-[28rem] max-w-[calc(100vw-2rem)]">
            <Dialog.Title>Someone is trying to sign in as you</Dialog.Title>
            <div className="mt-3 flex flex-col gap-3 text-sm">
              <p>
                A device without your key said it lost every other device. It gets into your account on{" "}
                {warning ? new Date(warning).toLocaleDateString() : ""} unless you stop it. If that wasn&rsquo;t you,
                stop it and change your password.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button tone="danger" onClick={() => void stop()}>It wasn&rsquo;t me, stop it</Button>
                <Button tone="neutral" onClick={() => setWarning(null)}>It was me</Button>
              </div>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={notMe} onOpenChange={(open) => { if (!open) setNotMe(false); }}>
        <Dialog.Portal>
          <Dialog.Backdrop />
          <Dialog.Popup className="w-[28rem] max-w-[calc(100vw-2rem)]">
            <div className="flex items-start gap-3">
              <Warning size={22} weight="bold" className="mt-0.5 shrink-0" style={{ color: "var(--gryt-warning-9)" }} aria-hidden />
              <div className="flex flex-col gap-1.5">
                <Dialog.Title>That wasn&rsquo;t you?</Dialog.Title>
                <Dialog.Description className="m-0 text-sm text-gryt-muted">
                  You said you don&rsquo;t know that device. Most likely someone else has your password. The device didn&rsquo;t
                  get your key, so it can&rsquo;t read your messages. Change your password so it can&rsquo;t sign in again.
                </Dialog.Description>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button tone="neutral" onClick={() => setNotMe(false)}>Later</Button>
              <Button onClick={changePassword}>Change password</Button>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={denied} onOpenChange={(open) => { if (!open) setDenied(false); }}>
        <Dialog.Portal>
          <Dialog.Backdrop />
          <Dialog.Popup className="w-[28rem] max-w-[calc(100vw-2rem)]">
            <Dialog.Title>Your other device said no</Dialog.Title>
            <div className="mt-1.5 flex flex-col gap-1.5 text-sm text-gryt-muted">
              <p className="m-0">
                One of your devices answered &ldquo;Not me&rdquo;, so this one wasn&rsquo;t approved. Your DMs stay locked here.
                Servers and calls still work.
              </p>
              <p className="m-0">Pressed it by mistake? Ask again.</p>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <button type="button" className="gryt-link text-xs" onClick={() => { setDenied(false); setNeeded({ resetAt: null }); setWords(""); }}>
                Use your 24 words instead
              </button>
              <div className="flex flex-wrap gap-2">
                <Button tone="neutral" onClick={() => setDenied(false)}>Close</Button>
                <Button onClick={() => { setDenied(false); void getValidCertificate().catch(() => undefined); }}>Ask again</Button>
              </div>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={newKeyDay !== null} onOpenChange={(open) => { if (!open) setNewKeyDay(null); }}>
        <Dialog.Portal>
          <Dialog.Backdrop />
          <Dialog.Popup className="w-[28rem] max-w-[calc(100vw-2rem)]">
            <div className="flex items-start gap-3">
              <PiKey size={22} weight="bold" className="mt-0.5 shrink-0" style={{ color: "var(--gryt-accent-9)" }} aria-hidden />
              <div className="flex flex-col gap-1.5">
                <Dialog.Title>Your account has a new key</Dialog.Title>
                <Dialog.Description className="m-0 text-sm text-gryt-muted">
              On {newKeyDay ? new Date(newKeyDay).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" }) : ""} your account
              got a key none of your devices made. If you didn&rsquo;t reset your account, change your password.
                </Dialog.Description>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button tone="neutral" onClick={() => { setNewKeyDay(null); changePassword(); }}>Change password</Button>
              <Button onClick={() => setNewKeyDay(null)}>I reset it</Button>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

const SCANNED = new Set(["comparing", "signing_in", "joining", "linked", "done"]);

/** The link code in place, as on the welcome screen; once it's typed, the link dialog takes over. */
function ApproveCode({ otherWays }: { otherWays: ReactNode }) {
  const { state, open, startInline, stopInline, reveal } = useLinkDevice();
  const [needsWarning, setNeedsWarning] = useState(false);

  useEffect(() => {
    setNeedsWarning(!startInline());
    return stopInline;
  }, [startInline, stopInline]);

  const phase = state?.phase;
  useEffect(() => {
    if (phase && SCANNED.has(phase)) reveal();
  }, [phase, reveal]);

  if (needsWarning) return <Button onClick={open}>Show the code</Button>;

  return <LinkCode state={state} again={() => setNeedsWarning(!startInline())} otherWays={otherWays} />;
}

/** A key none of your devices made, once per key. The first look only remembers what's there. */
async function watchKeyBook(): Promise<string | null> {
  // Waits for the certificate the app fetches anyway: asking early can go out before the key is ready.
  let sub = getCertificateSub();
  for (let i = 0; !sub && i < 30; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    sub = getCertificateSub();
  }
  if (!sub) return null;
  const [book, mine] = await Promise.all([fetchKeyBook(sub), accountKeyThumbprint().catch(() => null)]);
  if (!book || !mine) return null;
  const store = `gryt:key-book-seen:${sub}`;
  const ids = book.map(keyBookId);
  let seen: Set<string> | null = null;
  try {
    const raw = localStorage.getItem(store);
    if (raw) seen = new Set(JSON.parse(raw) as string[]);
    localStorage.setItem(store, JSON.stringify(ids));
  } catch {
    return null;
  }
  return foreignKeyDay(book, mine, seen);
}

/** Once, on the device that kept the account key. Only several-key accounts ever see it. */
function showKeptKey(): void {
  toast(
    (t) => (
      <div className="flex flex-col gap-2" style={{ minWidth: 0 }}>
        <span className="text-sm font-semibold">This device now holds your account key</span>
        <span className="text-xs" style={{ lineHeight: 1.5, color: "var(--gryt-neutral-11)" }}>
          Gryt now uses one encryption key for all your devices. The next time you use one of your other devices, approve it from this one.
        </span>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button tone="neutral" size="xsmall" onClick={() => toast.dismiss(t.id)}>OK</Button>
          <Button size="xsmall" onClick={() => { toast.dismiss(t.id); openUserSettings("devices"); }}>Approve a device</Button>
        </div>
      </div>
    ),
    { id: "kept-account-key", duration: Infinity },
  );
}
