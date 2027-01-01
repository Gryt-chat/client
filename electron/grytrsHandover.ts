/* eslint-disable @typescript-eslint/ban-types -- forwards IPC from the renderer and lines from GrytRS, checked on each side */
import { type ChildProcessByStdio, spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";

import { app, type BrowserWindow, ipcMain } from "electron";

import { findGrytRS, GRYTRS_HANDOVER, grytrsRunsHere, type HandoverCase, handoverCase, installGrytRS, readStatus, splitLines } from "./grytrsInstall";

type Child = ChildProcessByStdio<Writable, Readable, null>;

let child: Child | null = null;
let doneTo: Child | null = null;

export type GrytRSFound = { version: string; case: HandoverCase; protocol: number } | { version: null };

function send(window: BrowserWindow | null, channel: string, value: unknown) {
  if (window && !window.isDestroyed()) window.webContents.send(channel, value);
}

export function registerGrytRSHandover(getWindow: () => BrowserWindow | null, quit: () => void): void {
  ipcMain.handle("grytrs-enabled", () => GRYTRS_HANDOVER && grytrsRunsHere(process.platform, process.arch, app.runningUnderARM64Translation));

  ipcMain.handle("grytrs-installed", async () => GRYTRS_HANDOVER && (await findGrytRS()) !== null);

  ipcMain.handle("grytrs-find", async (_event, mine: unknown): Promise<GrytRSFound | null> => {
    if (!GRYTRS_HANDOVER || typeof mine !== "string") return null;
    const exe = await findGrytRS();
    if (!exe) return null;
    const status = await readStatus(exe);
    if (!status) return { version: null };
    return { version: status.version, case: handoverCase(status, mine), protocol: status.handoverProtocol };
  });

  ipcMain.handle("grytrs-install", async () => {
    if (!GRYTRS_HANDOVER) throw new Error("The move to GrytRS is off");
    await installGrytRS();
  });

  ipcMain.handle("grytrs-start", async () => {
    if (!GRYTRS_HANDOVER || child) return false;
    const exe = await findGrytRS();
    if (!exe) return false;
    // stderr is GrytRS's log; a pipe nobody reads would fill and stall it.
    const started = spawn(exe, ["--import-from-electron"], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, detached: true });
    child = started;
    doneTo = null;
    // After `saved` GrytRS stays open as the app, so stdout ending is what frees this for a retry.
    const gone = (code: number | null) => {
      if (child !== started) return;
      child = null;
      send(getWindow(), "grytrs-exit", code);
    };
    const lines = splitLines((line) => {
      if (child !== started) return;
      try {
        send(getWindow(), "grytrs-line", JSON.parse(line) as unknown);
      } catch {
        console.warn("[GrytRS] A line from GrytRS wasn't JSON");
      }
    });
    started.stdout.on("data", (chunk: Buffer) => lines(chunk));
    started.stdout.on("end", () => gone(null));
    started.stdin.on("error", () => undefined);
    started.on("error", () => gone(null));
    started.on("close", (code) => gone(code));
    return true;
  });

  ipcMain.handle("grytrs-send", async (_event, message: unknown) => {
    const to = child;
    if (!to || typeof message !== "object" || message === null || typeof (message as { t?: unknown }).t !== "string") return false;
    if (to.stdin.writableEnded || to.stdin.destroyed) return false;
    const t = (message as { t: string }).t;
    const out = t === "hello" ? { ...message, pid: process.pid } : message;
    const sent =
      to.stdin.write(`${JSON.stringify(out)}\n`) ||
      (await new Promise<boolean>((resolve) => {
        const settle = (ok: boolean) => () => {
          to.stdin.off("drain", drained);
          to.stdin.off("close", lost);
          to.stdin.off("error", lost);
          to.off("close", lost);
          resolve(ok);
        };
        const drained = settle(true);
        const lost = settle(false);
        to.stdin.on("drain", drained);
        to.stdin.on("close", lost);
        to.stdin.on("error", lost);
        to.on("close", lost);
      }));
    if (sent && t === "done") doneTo = to;
    return sent && (t === "done" || child === to);
  });

  ipcMain.handle("grytrs-close", () => {
    const to = child;
    if (!GRYTRS_HANDOVER || !to) return;
    child = null;
    to.stdin.end();
  });

  // GrytRS waits for this process to exit before it uninstalls it.
  ipcMain.handle("grytrs-finish", () => {
    const to = doneTo;
    if (!GRYTRS_HANDOVER || !to) return false;
    doneTo = null;
    if (child === to) child = null;
    to.stdin.end();
    app.setLoginItemSettings({ openAtLogin: false });
    setTimeout(quit, 500);
    return true;
  });
}
