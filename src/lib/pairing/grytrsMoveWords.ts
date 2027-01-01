import type { HandoverResult, HandoverStep } from "./grytrsLines.ts";
import { type LinkStep, stepsAt } from "./linkSteps.ts";

/* What the move to GrytRS says, kept out of the dialog so check-grytrs-handover can read it. */

// Placeholder slug until the post is written.
export const NEW_GRYT_POST = "https://gryt.chat/blog/gryt-2-0-is-out";
// The site's download page still serves the Electron builds, so Macs go to GrytRS's releases.
export const MAC_DOWNLOAD = "https://github.com/Gryt-chat/grytrs/releases/latest";

/** This app installs GrytRS itself only on Windows. A Mac installs it by hand first. */
export type MovePlatform = "windows" | "mac";

export interface MovePage {
  title: string;
  body: string;
  facts?: string[];
  readMore?: boolean;
}

export const MOVE_PAGES: MovePage[] = [
  {
    title: "Welcome to the new Gryt!",
    body: "This is Gryt 2.0. It's a new desktop app, and it replaces this one. Your servers, DMs and most settings come with you. You'll need to pick your mic and speaker again.",
  },
  {
    title: "Ported to Rust",
    body: "The new Gryt is ported to Rust. It talks to the same servers as this app.",
  },
  {
    title: "Lighter on your computer",
    body: "It uses less memory and less of your computer than this app does.",
  },
  {
    title: "Smaller, faster updates",
    body: "Downloads and installs are smaller, and updates install in under a second.",
    readMore: true,
  },
  {
    title: "One last thing before you go",
    body: "Your identity, servers, settings and DM history go straight to the new Gryt. None of it is uploaded. Keep this window open until it's done.",
    facts: [
      "Once it's in all your DMs and signed in on every server, this app is removed.",
      "If something goes wrong before that, this app stays and keeps working.",
    ],
  },
];

export const LAST_PAGE = MOVE_PAGES.length - 1;
export const MOVING_TITLE = "Moving to the new Gryt";
export const KEEP_OPEN = "Keep this window open until it's done.";
export const LEAVE_CALL = "Leave your call first.";
export const INSTALL_FIRST = "Install the new Gryt first.";
export const MAC_DOWNLOAD_LINK = "Download it for Mac";
export const CHECK_AGAIN = "Check again";
export const CHECKING = "Checking for the new Gryt…";

/** The last page's facts. Only Windows gets GrytRS installed for it. */
export function lastPageFacts(platform: MovePlatform): string[] {
  const facts = MOVE_PAGES[LAST_PAGE].facts ?? [];
  return platform === "windows" ? ["The new Gryt gets installed first if it isn't here yet.", ...facts] : facts;
}

/** Only a Mac waits on GrytRS being there: null while the check runs, false when it isn't. */
export function macInstall(platform: MovePlatform, grytrsFound: boolean | null): "checking" | "missing" | null {
  if (platform !== "mac" || grytrsFound === true) return null;
  return grytrsFound === null ? "checking" : "missing";
}

/** What stops a move starting, from Start, Try again or Add as a second account. A Mac needs GrytRS installed first. */
export function startBlockers(o: { inCall: boolean; platform: MovePlatform; grytrsFound: boolean | null }): ("call" | "install")[] {
  const out: ("call" | "install")[] = [];
  if (o.inCall) out.push("call");
  if (macInstall(o.platform, o.grytrsFound)) out.push("install");
  return out;
}

/** The install row only shows where this app installs GrytRS. A Mac reports the step and then can't. */
export function showsInstall(platform: MovePlatform, step: HandoverStep): boolean {
  return platform === "windows" && step === "installing";
}

const STEP_ORDER: HandoverStep[] = ["installing", "starting", "saving", "signing_in", "history", "adding", "retiring"];

const STEP_LABELS: Record<HandoverStep, string> = {
  installing: "Installing the new Gryt",
  starting: "Opening the new Gryt",
  saving: "Copying your identity, servers and settings",
  signing_in: "Signing in to your account",
  history: "Copying your DM history",
  adding: "Adding the new Gryt to your DMs",
  retiring: "Handing your DMs over",
};

/** History keeps going while devices are added, so a late step line never moves the list back. */
export function furthestStep(seen: HandoverStep | null, next: HandoverStep): HandoverStep {
  return seen && STEP_ORDER.indexOf(seen) > STEP_ORDER.indexOf(next) ? seen : next;
}

/** The progress rows. Installing shows only once it happened, and signing in only with an account. */
export function moveSteps(at: HandoverStep | null, installed: boolean, signedIn: boolean): LinkStep[] {
  const shown = STEP_ORDER.filter((s) => (s !== "installing" || installed) && (s !== "signing_in" || signedIn));
  const index = at ? shown.filter((s) => STEP_ORDER.indexOf(s) < STEP_ORDER.indexOf(at)).length : 0;
  return stepsAt(shown.map((s) => ({ label: STEP_LABELS[s] })), index);
}

export type MoveAction = "retry" | "second_account" | "your_devices" | "download" | "cancel" | "close";

/** The actions that start a move, so they're blocked the same way Start is. */
export const STARTS_MOVE: readonly MoveAction[] = ["retry", "second_account"];

export interface MoveOutcome {
  title: string;
  body: string;
  tone: "success" | "info" | "error";
  actions: MoveAction[];
}

const KEEPS_WORKING = "This app keeps working.";
const RETRY: MoveAction[] = ["retry", "close"];

const SECOND_ACCOUNT: MoveOutcome = {
  title: "The new Gryt has another identity",
  body: "It's set up with another identity. Add this one as a second account there, or cancel. Nothing has moved yet.",
  tone: "info",
  actions: ["second_account", "cancel"],
};

export const STOPPED: MoveOutcome = {
  title: "The move stopped",
  body: `Try again. ${KEEPS_WORKING}`,
  tone: "error",
  actions: RETRY,
};

const failure = (title: string, body: string, actions: MoveAction[] = RETRY): MoveOutcome => ({
  title,
  body: `${body} ${KEEPS_WORKING}`,
  tone: "error",
  actions,
});

const MAC_NOT_INSTALLED = failure(
  "Install the new Gryt first",
  "It isn't on this Mac yet. Download it, move it to Applications, then try again.",
  ["download", "retry", "close"],
);

const MAC_TOO_OLD = failure(
  "The new Gryt needs an update",
  "The one on this Mac is too old for the move. Download the latest version, put it in Applications, then try again.",
  ["download", "retry", "close"],
);

const FAILED: Record<string, MoveOutcome> = {
  unavailable: { title: "Can't move from here", body: "Moving only works in the Gryt desktop app.", tone: "error", actions: ["close"] },
  not_installed: failure("Couldn't install the new Gryt", "Check your internet connection and try again."),
  grytrs_too_old: failure("The new Gryt needs an update", "The one on this computer is too old, and updating it from here didn't work. Update it, then try again."),
  not_started: failure("The new Gryt didn't open", "Try again."),
  no_hello: failure("The new Gryt didn't answer", "If it's open, close it, then try again."),
  closed: failure("The new Gryt closed during the move", "Try again."),
  timeout: failure("The move timed out", "Check your internet connection. If the new Gryt is open, close it, then try again."),
  sign_in_failed: failure("The new Gryt couldn't sign in", "Check your internet connection and try again."),
  storage: failure("The new Gryt couldn't save", "Make sure this computer has free disk space, then try again."),
  newer_protocol: failure("Update this app first", "This app is too old for this version of the new Gryt. Update this app, then try again."),
  bad_envelope: failure("The new Gryt couldn't read what this app sent", "Try again. If it happens again, use Give feedback in your profile menu."),
};

const list = (hosts: readonly string[], nameOf: (host: string) => string) => {
  const names = hosts.map(nameOf);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
};

function notJoined(full: readonly string[], missing: readonly string[], nameOf: (host: string) => string): MoveOutcome {
  if (!full.length && !missing.length) return STOPPED;
  const parts: string[] = [];
  if (full.length) {
    parts.push(`${list(full, nameOf)} ${full.length > 1 ? "have" : "has"} no room for another of your devices. Remove an old one in Your devices, then try again.`);
  }
  if (missing.length) {
    parts.push(full.length ? `The new Gryt also couldn't join ${list(missing, nameOf)}.` : `The new Gryt couldn't join ${list(missing, nameOf)}. Try again in a bit.`);
  }
  return failure("The new Gryt couldn't join all your servers", parts.join(" "), full.length ? ["your_devices", "retry", "close"] : RETRY);
}

/** The screen after a run. Anything this build doesn't know gets the generic one, with Try again. */
export function moveOutcome(result: HandoverResult, nameOf: (host: string) => string = (h) => h, platform: MovePlatform = "windows"): MoveOutcome {
  switch (result?.kind) {
    case "moved":
      return { title: "You're on the new Gryt", body: "Everything's moved. This app closes now.", tone: "success", actions: [] };
    case "needs_second_account":
      return SECOND_ACCOUNT;
    case "not_in_dms":
      return {
        title: "Not in every DM yet",
        body: `The new Gryt couldn't be added to your DMs on ${list(result.servers, nameOf)}. This app stays and keeps working until it is. Try again in a bit.`,
        tone: "error",
        actions: RETRY,
      };
    case "not_joined":
      return notJoined(result.full ?? [], result.missing ?? [], nameOf);
    case "retired_without_grytrs":
      return {
        title: "The new Gryt stopped answering",
        body: `Your DMs on ${list(result.retired, nameOf)} are in the new Gryt now, but it stopped answering before the move was done. Open it to read them, or try again to finish.`,
        tone: "error",
        actions: RETRY,
      };
    case "failed":
      if (result.reason === "other_identity") return SECOND_ACCOUNT;
      if (result.reason === "not_installed" && platform === "mac") return MAC_NOT_INSTALLED;
      if (result.reason === "grytrs_too_old" && platform === "mac") return MAC_TOO_OLD;
      return Object.prototype.hasOwnProperty.call(FAILED, result.reason) ? FAILED[result.reason] : STOPPED;
    default:
      return STOPPED;
  }
}
