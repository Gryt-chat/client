import { MAX_DEVICES_PER_SERVER } from "./deviceCap.ts";
import type { HandoverResult, HandoverStep } from "./grytrsLines.ts";
import { type LinkStep, stepsAt } from "./linkSteps.ts";

/* What the move to GrytRS says, kept out of the dialog so check-grytrs-handover can read it. */

// Placeholder slug until the post is written.
export const NEW_GRYT_POST = "https://gryt.chat/blog/gryt-2-0-is-out";

export interface MovePage {
  title: string;
  body: string;
  facts?: string[];
  readMore?: boolean;
}

export const MOVE_PAGES: MovePage[] = [
  {
    title: "Welcome to the new Gryt!",
    body: "This is Gryt 2.0. It's a new desktop app, and it replaces this one. Your servers, DMs and settings come with you.",
  },
  {
    title: "Ported to Rust",
    body: "The new Gryt is fully ported to Rust, a programming language. It talks to the same servers as this app.",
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
    body: "Your identity, servers, settings and DM history have to move from this app to the new Gryt. It all happens here, on this computer. None of it gets uploaded. Keep this window open until it's done.",
    facts: [
      "The new Gryt gets installed first if it isn't here yet.",
      "Once it's in all your DMs, this app closes and removes itself.",
      "Then the new Gryt signs in to your servers as usual.",
      "If something goes wrong, this app stays and keeps working.",
    ],
  },
];

export const LAST_PAGE = MOVE_PAGES.length - 1;
export const MOVING_TITLE = "Moving to the new Gryt";
export const KEEP_OPEN = "Keep this window open until it's done.";
export const LEAVE_CALL = "Leave your call first.";

const STEP_ORDER: HandoverStep[] = ["installing", "starting", "saving", "history", "signing_in", "adding", "retiring"];

const STEP_LABELS: Record<HandoverStep, string> = {
  installing: "Installing the new Gryt",
  starting: "Opening the new Gryt",
  saving: "Copying your identity, servers and settings",
  history: "Copying your DM history",
  signing_in: "Signing in to your account",
  adding: "Adding the new Gryt to your DMs",
  retiring: "Handing your DMs over",
};

/** Steps arrive out of order (history starts before sign-in), so the list only moves forward. */
export function furthestStep(seen: HandoverStep | null, next: HandoverStep): HandoverStep {
  return seen && STEP_ORDER.indexOf(seen) > STEP_ORDER.indexOf(next) ? seen : next;
}

/** The progress rows. Installing shows only once it happened, and signing in only with an account. */
export function moveSteps(at: HandoverStep | null, installed: boolean, signedIn: boolean): LinkStep[] {
  const shown = STEP_ORDER.filter((s) => (s !== "installing" || installed) && (s !== "signing_in" || signedIn));
  const index = at ? shown.filter((s) => STEP_ORDER.indexOf(s) < STEP_ORDER.indexOf(at)).length : 0;
  return stepsAt(shown.map((s) => ({ label: STEP_LABELS[s] })), index);
}

export type MoveAction = "retry" | "second_account" | "your_devices" | "cancel" | "close";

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

const FAILED: Record<string, MoveOutcome> = {
  unavailable: { title: "Can't move from here", body: "Moving only works in the Gryt desktop app.", tone: "error", actions: ["close"] },
  not_installed: failure("Couldn't install the new Gryt", "Check your internet connection and try again."),
  grytrs_too_old: failure("The new Gryt needs an update", "The one on this computer is too old, and updating it from here didn't work. Update it, then try again."),
  not_started: failure("The new Gryt didn't open", "Try again."),
  no_hello: failure("The new Gryt didn't answer", "If it's open, close it, then try again."),
  closed: failure("The new Gryt closed during the move", "Try again."),
  timeout: failure("The move timed out", "Check your internet connection. If the new Gryt is open, close it, then try again."),
  not_signed_in: failure(
    "The new Gryt couldn't join all your servers",
    `Each server allows up to ${MAX_DEVICES_PER_SERVER} of your devices. If one is full, remove a device there in Your devices, then try again.`,
    ["your_devices", "retry", "close"],
  ),
  sign_in_failed: failure("The new Gryt couldn't sign in", "Check your internet connection and try again."),
  storage: failure("The new Gryt couldn't save", "Make sure this computer has free disk space, then try again."),
  newer_protocol: failure("Update this app first", "This app is too old for this version of the new Gryt. Update this app, then try again."),
  bad_envelope: failure("The new Gryt couldn't read what this app sent", "Try again. If it happens again, send feedback from your profile menu."),
};

const list = (hosts: readonly string[], nameOf: (host: string) => string) => {
  const names = hosts.map(nameOf);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
};

/** The screen after a run. Anything this build doesn't know gets the generic one, with Try again. */
export function moveOutcome(result: HandoverResult, nameOf: (host: string) => string = (h) => h): MoveOutcome {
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
    case "retired_without_grytrs":
      return {
        title: "The new Gryt stopped answering",
        body: `Your DMs on ${list(result.retired, nameOf)} are in the new Gryt now, but it stopped answering before the move was done. Open it to read them, or try again to finish.`,
        tone: "error",
        actions: RETRY,
      };
    case "failed":
      if (result.reason === "other_identity") return SECOND_ACCOUNT;
      return Object.prototype.hasOwnProperty.call(FAILED, result.reason) ? FAILED[result.reason] : STOPPED;
    default:
      return STOPPED;
  }
}
