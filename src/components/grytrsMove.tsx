import { Alert, Button, Dialog, IconButton } from "@gryt/ui";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { useAccount } from "@/common";
import { getUserValue, loadedUserId, onUserStoreLoaded, setUserValue, useServerSettings } from "@/settings";
import { useVoicePresence } from "@/webRTC";

import { getElectronAPI, isMacDesktop } from "../lib/electron";
import { PiX } from "../lib/icons";
import { grytrsInstalled, type HandoverResult, type HandoverStep, moveToGrytRS } from "../lib/pairing/grytrsHandover";
import {
  CHECK_AGAIN,
  CHECKING,
  furthestStep,
  INSTALL_FIRST,
  KEEP_OPEN,
  LAST_PAGE,
  lastPageFacts,
  LEAVE_CALL,
  MAC_DOWNLOAD,
  MAC_DOWNLOAD_LINK,
  macInstall,
  MOVE_PAGES,
  type MoveAction,
  moveOutcome,
  type MovePlatform,
  moveSteps,
  MOVING_TITLE,
  NEW_GRYT_POST,
  showsInstall,
  startBlockers,
  STARTS_MOVE,
} from "../lib/pairing/grytrsMoveWords";
import { useWakeLock } from "../lib/pairing/linkSteps";
import { openUserSettings } from "../packages/socket/src/utils/openUserSettings";
import { LinkSteps, Waiting } from "./pairingParts";

// Set once Start is pressed, so a run cut short by closing the app reopens on the last page.
const STARTED_KEY = "grytrsMoveStarted";

type View =
  | { at: "page"; page: number }
  | { at: "running"; step: HandoverStep | null; installed: boolean }
  | { at: "outcome"; result: HandoverResult };

const ACTION_LABELS: Record<MoveAction, string> = {
  retry: "Try again",
  second_account: "Add as a second account",
  your_devices: "Your devices",
  download: "Download the new Gryt",
  cancel: "Cancel",
  close: "Close",
};

/** Dev only: `?grytrsMovePreview=page:0`, `running:adding`, `not_joined`, `failed:timeout`, plus `&mac=1`. Never runs the move. */
function previewView(): View | null {
  if (!import.meta.env.DEV) return null;
  const asked = new URLSearchParams(window.location.search).get("grytrsMovePreview");
  if (!asked) return null;
  const [kind, arg = ""] = asked.split(":");
  if (kind === "page") return { at: "page", page: Math.min(Number(arg) || 0, LAST_PAGE) };
  if (kind === "running") return { at: "running", step: (arg || null) as HandoverStep | null, installed: true };
  const hosts = arg ? arg.split(",") : ["Friends", "LAN party"];
  if (kind === "not_in_dms") return { at: "outcome", result: { kind, servers: hosts } };
  if (kind === "not_joined") return { at: "outcome", result: { kind, full: hosts.slice(0, 1), missing: hosts.slice(1) } };
  if (kind === "retired_without_grytrs") return { at: "outcome", result: { kind, retired: hosts } };
  if (kind === "failed") return { at: "outcome", result: { kind, reason: arg || "other" } };
  return { at: "outcome", result: { kind } as HandoverResult };
}

/** The move from this app to GrytRS: a few pages on what changed, then the move itself. Behind GRYT_GRYTRS_HANDOVER. */
function movePlatform(): MovePlatform {
  const devMac = import.meta.env.DEV && new URLSearchParams(window.location.search).get("mac") === "1";
  return isMacDesktop() || devMac ? "mac" : "windows";
}

export function GrytrsMove() {
  const [preview] = useState(previewView);
  const [platform] = useState(movePlatform);
  const [grytrsFound, setGrytrsFound] = useState<boolean | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(preview !== null);
  const [view, setView] = useState<View>(preview ?? { at: "page", page: 0 });
  const [storeUser, setStoreUser] = useState<string | null>(loadedUserId);
  const secondAccount = useRef(false);
  const { servers } = useServerSettings();
  const { isSignedIn } = useAccount();
  const { inCall } = useVoicePresence();

  useEffect(() => onUserStoreLoaded(setStoreUser), []);

  useEffect(() => {
    void getElectronAPI()?.grytrs?.enabled().then(setEnabled, () => setEnabled(false));
  }, []);

  useEffect(() => {
    if (!enabled || !storeUser || preview) return;
    setView({ at: "page", page: getUserValue<boolean>(STARTED_KEY, false) ? LAST_PAGE : 0 });
    setOpen(true);
  }, [enabled, storeUser, preview]);

  const running = view.at === "running";
  useWakeLock(open && running);

  const checkInstalled = useCallback(() => {
    if (preview) return setGrytrsFound(false);
    void grytrsInstalled().then(setGrytrsFound, () => setGrytrsFound(false));
  }, [preview]);

  useEffect(() => {
    if (!open || platform !== "mac" || running) return;
    checkInstalled();
    window.addEventListener("focus", checkInstalled);
    return () => window.removeEventListener("focus", checkInstalled);
  }, [open, platform, running, checkInstalled]);

  const blockers = startBlockers({ inCall, platform, grytrsFound });

  const start = useCallback(
    async (asSecondAccount: boolean) => {
      secondAccount.current = asSecondAccount;
      setView({ at: "running", step: null, installed: false });
      if (preview) return;
      setUserValue(STARTED_KEY, true);
      const result = await moveToGrytRS({
        servers: Object.values(servers).map(({ host, name }) => ({ host, name })),
        signedIn: isSignedIn === true,
        secondAccount: asSecondAccount,
        onStep: (step) =>
          setView((v) =>
            v.at === "running" ? { at: "running", step: furthestStep(v.step, step), installed: v.installed || showsInstall(platform, step) } : v,
          ),
      }).catch((): HandoverResult => ({ kind: "failed", reason: "other" }));
      setView({ at: "outcome", result });
    },
    [preview, servers, isSignedIn, platform],
  );

  const act = (action: MoveAction) => {
    if (STARTS_MOVE.includes(action) && blockers.length) return;
    if (action === "retry") return void start(secondAccount.current);
    if (action === "second_account") return void start(true);
    if (action === "download") return getElectronAPI()?.openExternal(MAC_DOWNLOAD);
    setOpen(false);
    if (action === "your_devices") openUserSettings("devices");
  };

  const nameOf = (host: string) => servers[host]?.name || host;

  let title: string;
  let body: ReactNode;
  if (view.at === "page") {
    const page = MOVE_PAGES[view.page];
    const last = view.page === LAST_PAGE;
    title = page.title;
    body = (
      <div className="flex flex-col gap-4">
        <Dialog.Description className="m-0 text-gryt-text">
          {page.body}
          {page.readMore && (
            <>
              {" "}
              <a className="gryt-link" href={NEW_GRYT_POST} target="_blank" rel="noreferrer">
                Read more about what&rsquo;s new
              </a>
            </>
          )}
        </Dialog.Description>
        {last && (
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-sm text-gryt-muted">
            {lastPageFacts(platform).map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        )}
        {last && macInstall(platform, grytrsFound) === "checking" && <Waiting>{CHECKING}</Waiting>}
        {last && macInstall(platform, grytrsFound) === "missing" && (
          <Alert severity="info">
            <div className="flex flex-col gap-2">
              <span>
                {INSTALL_FIRST}{" "}
                <a className="gryt-link" href={MAC_DOWNLOAD} target="_blank" rel="noreferrer">
                  {MAC_DOWNLOAD_LINK}
                </a>
              </span>
              <Button size="xsmall" tone="neutral" style={{ alignSelf: "flex-start" }} onClick={checkInstalled}>
                {CHECK_AGAIN}
              </Button>
            </div>
          </Alert>
        )}
        {last && blockers.includes("call") && <Alert severity="info">{LEAVE_CALL}</Alert>}
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-gryt-muted">
            {view.page + 1}/{MOVE_PAGES.length}
          </span>
          <span className="flex-1" />
          <Button size="small" tone="ghost" onClick={() => setOpen(false)}>
            Later
          </Button>
          {view.page > 0 && (
            <Button size="small" tone="neutral" onClick={() => setView({ at: "page", page: view.page - 1 })}>
              Back
            </Button>
          )}
          {last ? (
            <Button size="small" disabled={blockers.length > 0} onClick={() => void start(false)}>
              Start
            </Button>
          ) : (
            <Button size="small" onClick={() => setView({ at: "page", page: view.page + 1 })}>
              Next
            </Button>
          )}
        </div>
      </div>
    );
  } else if (view.at === "running") {
    title = MOVING_TITLE;
    body = <LinkSteps steps={moveSteps(view.step, view.installed, isSignedIn === true)} note={KEEP_OPEN} />;
  } else {
    const outcome = moveOutcome(view.result, nameOf, platform);
    const canStart = outcome.actions.some((a) => STARTS_MOVE.includes(a));
    title = outcome.title;
    body = (
      <div className="flex flex-col gap-3">
        {outcome.tone === "error" ? (
          <Alert severity="error">{outcome.body}</Alert>
        ) : (
          <Dialog.Description className="m-0 text-gryt-text">{outcome.body}</Dialog.Description>
        )}
        {canStart && blockers.includes("call") && <Alert severity="info">{LEAVE_CALL}</Alert>}
        {outcome.actions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {outcome.actions.map((a, i) => (
              <Button
                key={a}
                size="small"
                tone={i === 0 ? undefined : "neutral"}
                disabled={STARTS_MOVE.includes(a) && blockers.length > 0}
                onClick={() => act(a)}
              >
                {ACTION_LABELS[a]}
              </Button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !running) setOpen(false);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop />
        <Dialog.Popup className="w-[28rem] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-2rem)] overflow-y-auto">
          {!running && (
            <Dialog.Close className="absolute top-3 right-3" render={<IconButton size="small" aria-label="Close" />}>
              <PiX size={16} />
            </Dialog.Close>
          )}
          <Dialog.Title className="pr-10">{title}</Dialog.Title>
          <div className="mt-3">{body}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
