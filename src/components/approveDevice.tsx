/* Hallmark · component: dialog · genre: modern-minimal · theme: @gryt/ui (design.md)
 * states carried by @gryt/ui Button, TextField, Progress and Alert; nothing new drawn here. */
import type { ApproverState } from "@gryt/core";
import { parsePairingCode } from "@gryt/crypto";
import { Alert, Button, Dialog, IconButton, Progress } from "@gryt/ui";
import { Fragment, useId, useState } from "react";

import { useAccount } from "@/common";

import { PiX } from "../lib/icons";
import { approverEndText, HISTORY_STAYS_HERE, sentHistoryText } from "../lib/pairing/approverWords";
import { deviceCapLine } from "../lib/pairing/deviceCap";
import { type ApproverInFlight, approverSteps, useWakeLock } from "../lib/pairing/linkSteps";
import { useApproveDevice } from "../lib/pairing/useApproveDevice";
import { useSecondsLeft } from "../lib/pairing/useSecondsLeft";
import { openUserSettings } from "../packages/socket/src/utils/openUserSettings";
import { EmojiRow, LinkSteps, Waiting } from "./pairingParts";

const CODE_LENGTH = 8;

function boxBorder(wrong: boolean, next: boolean) {
  if (wrong) return "border-gryt-danger";
  return next ? "border-gryt-border peer-focus:border-gryt-accent" : "border-gryt-border";
}

// One real input under the boxes, so paste, autofill and screen readers see a single field.
function CodeBoxes({ value, wrong, onChange }: { value: string; wrong: boolean; onChange: (v: string) => void }) {
  const id = useId();
  const chars = value.replace(/[^0-9a-z]/gi, "").toUpperCase().slice(0, CODE_LENGTH);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm">Code</label>
      <div className="relative flex items-center gap-1.5 self-start">
        <input
          id={id}
          className="peer absolute inset-0 h-full w-full cursor-text opacity-0"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          autoFocus
          maxLength={CODE_LENGTH + 1}
          aria-invalid={wrong}
          aria-describedby={wrong ? `${id}-wrong` : undefined}
          value={chars}
          onChange={(e) => onChange(e.target.value)}
        />
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <Fragment key={i}>
            {i === CODE_LENGTH / 2 && <span aria-hidden className="px-0.5 text-gryt-muted">&ndash;</span>}
            <span
              aria-hidden
              className={`pointer-events-none grid h-12 w-10 place-items-center rounded-md border bg-gryt-surface font-mono text-xl text-gryt-text ${boxBorder(wrong, i === Math.min(chars.length, CODE_LENGTH - 1))}`}
            >
              {chars[i] ?? ""}
            </span>
          </Fragment>
        ))}
      </div>
      {wrong && (
        <span id={`${id}-wrong`} className="text-xs text-gryt-danger">
          That&rsquo;s 8 letters and numbers, like 7KQM-X4TD.
        </span>
      )}
    </div>
  );
}

function CodeEntry() {
  const { claim, close } = useApproveDevice();
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState(false);

  const submit = () => {
    if (!parsePairingCode(code)) return setWrong(true);
    claim(code);
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Dialog.Description className="m-0">
        On the new device, choose Link this device. Type the code it shows under the QR code.
      </Dialog.Description>
      <CodeBoxes
        value={code}
        wrong={wrong}
        onChange={(v) => {
          setCode(v);
          setWrong(false);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="small" type="submit" disabled={!code.trim()}>Continue</Button>
        <Button size="small" tone="neutral" onClick={close}>Cancel</Button>
      </div>
    </form>
  );
}

function Confirm({ state }: { state: Extract<ApproverState, { phase: "confirming" }> }) {
  const { approve, deny, mismatch, fullServers, close } = useApproveDevice();
  const { isSignedIn } = useAccount();
  const secondsLeft = useSecondsLeft(state.deadline);
  const { device } = state;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <span className="text-sm">
          <strong>{device.name || "A device"}</strong>
          {device.app && `, ${device.app}`}
          {device.platform && ` on ${device.platform}`}
        </span>
        <span className="text-xs text-gryt-muted">
          {state.location ? `Near ${state.location}.` : "Its location is unknown."}
          {state.yourLocation && ` You're near ${state.yourLocation}.`}
        </span>
      </div>
      <EmojiRow emoji={state.emoji} />
      {fullServers.length > 0 && (
        <Alert severity="info">
          <div className="flex flex-col gap-2">
            {fullServers.map((s) => (
              <span key={s.host}>{deviceCapLine(s.name)}</span>
            ))}
            <Button
              size="xsmall"
              tone="neutral"
              style={{ alignSelf: "flex-start" }}
              onClick={() => {
                close();
                openUserSettings("security");
              }}
            >
              Your devices
            </Button>
          </div>
        </Alert>
      )}
      <Alert severity="warning">
        This device gets your messages, your keys and {isSignedIn ? "your account" : "your servers"}. Only approve
        a device that&rsquo;s in front of you, and only if it shows the same emoji. Gryt never asks you to type or
        scan a code from somebody else&rsquo;s device or a website.
      </Alert>
      <div className="flex flex-wrap gap-2">
        <Button size="small" onClick={approve} disabled={secondsLeft === 0}>
          {secondsLeft > 0 ? `Approve (${secondsLeft})` : "Time's up"}
        </Button>
        <Button size="small" tone="neutral" onClick={() => void deny()}>Deny</Button>
        <Button size="small" tone="ghost" onClick={() => void mismatch()}>They don&rsquo;t match</Button>
      </div>
    </div>
  );
}

function Progressing({ state }: { state: ApproverInFlight }) {
  const { history, historyLeftBehind } = useApproveDevice();
  const { isSignedIn } = useAccount();
  return (
    <div className="flex flex-col gap-3">
      {state.phase === "browser" && (
        <Dialog.Description className="m-0">
          Your sign-in server can&rsquo;t approve this from inside Gryt, so it opened in your browser. Choose Yes
          there, then come back here.
        </Dialog.Description>
      )}
      <LinkSteps steps={approverSteps(state, history, isSignedIn === true)} />
      {historyLeftBehind && <span className="text-sm text-gryt-muted">{HISTORY_STAYS_HERE}</span>}
      {state.phase === "sending" && history?.total ? (
        <Progress value={(Math.min(history.messages, history.total) / history.total) * 100} aria-label="History sent" />
      ) : null}
    </div>
  );
}

function Body() {
  const { state, failure, history, open, close, historyLeftBehind } = useApproveDevice();

  if (failure) {
    return (
      <div className="flex flex-col gap-3">
        <Alert severity="error">Nothing was sent. {failure}</Alert>
        <Button size="small" tone="neutral" style={{ alignSelf: "flex-start" }} onClick={close}>Close</Button>
      </div>
    );
  }
  if (!state || state.phase === "idle") return <CodeEntry />;

  switch (state.phase) {
    case "claiming":
      return <Waiting>Finding the new device…</Waiting>;
    case "waiting":
      return <Waiting>Waiting for the new device…</Waiting>;
    case "confirming":
      return <Confirm state={state} />;
    case "signing_in":
    case "browser":
    case "waiting_ready":
    case "adding":
    case "sending":
      return <Progressing state={state} />;
    case "done": {
      const failed = Object.values(state.added).flat().filter((a) => a.outcome === "failed").length;
      const sent = sentHistoryText(history);
      return (
        <div className="flex flex-col gap-3">
          <Dialog.Description className="m-0">
            {state.device.name} is linked.
            {sent && ` ${sent}`}
            {historyLeftBehind && ` ${HISTORY_STAYS_HERE}`}
            {failed > 0 &&
              ` It couldn't be added to ${failed === 1 ? "one conversation" : `${failed} conversations`} yet. It joins ${failed === 1 ? "that one" : "those"} the next time someone sends a message there.`}
          </Dialog.Description>
          <Button size="small" style={{ alignSelf: "flex-start" }} onClick={close}>Done</Button>
        </div>
      );
    }
    case "ended":
      return (
        <div className="flex flex-col gap-3">
          <Alert severity={state.reason === "mismatch" || state.reason === "tampered" ? "error" : "info"}>
            {approverEndText(state.reason)}
          </Alert>
          <div className="flex flex-wrap gap-2">
            <Button size="small" onClick={open}>Try again</Button>
            <Button size="small" tone="neutral" onClick={close}>Close</Button>
          </div>
        </div>
      );
  }
}

/** Link a new device to this one (GRYT-1484), from the side that's already signed in. */
export function ApproveDeviceDialog() {
  const { isOpen, state, close } = useApproveDevice();
  useWakeLock(isOpen && !!state && state.phase !== "idle" && state.phase !== "done" && state.phase !== "ended");
  const title = state?.phase === "confirming" ? "Link this device?" : "Link a new device";

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop />
        <Dialog.Popup className="w-[28rem] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <Dialog.Close className="absolute top-3 right-3" render={<IconButton size="small" aria-label="Close" />}>
            <PiX size={16} />
          </Dialog.Close>
          <Dialog.Title className="pr-10">{title}</Dialog.Title>
          <div className="mt-3">
            <Body />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
