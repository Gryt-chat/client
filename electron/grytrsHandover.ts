/* eslint-disable @typescript-eslint/ban-types -- forwards IPC from the renderer and lines from GrytRS, checked on each side */
import { type ChildProcessByStdio, spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";

import { app, type BrowserWindow, ipcMain } from "electron";

import { findGrytRS, GRYTRS_HANDOVER, type HandoverCase, handoverCase, installGrytRS, readStatus, splitLines } from "./grytrsInstall";

let child: ChildProcessByStdio<Writable, Readable, null> | null = null;

export type GrytRSFound = { version: string; case: HandoverCase; protocol: number } | { version: null };

function send(window: BrowserWindow | null, channel: string, value: unknown) {
  if (window && !window.isDestroyed()) window.webContents.send(channel, value);
}

export function registerGrytRSHandover(getWindow: () => BrowserWindow | null, quit: () => void): void {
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
    const started = spawn(exe, ["--import-from-electron"], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    child = started;
    const lines = splitLines((line) => {
      try {
        send(getWindow(), "grytrs-line", JSON.parse(line) as unknown);
      } catch {
        console.warn("[GrytRS] A line from GrytRS wasn't JSON");
      }
    });
    started.stdout.on("data", (chunk: Buffer) => lines(chunk));
    started.stdin.on("error", () => undefined);
    started.on("error", () => send(getWindow(), "grytrs-exit", null));
    started.on("close", (code) => {
      if (child === started) child = null;
      send(getWindow(), "grytrs-exit", code);
    });
    return true;
  });

  ipcMain.handle("grytrs-send", (_event, message: unknown) => {
    if (!child || typeof message !== "object" || message === null || typeof (message as { t?: unknown }).t !== "string") return false;
    const out = (message as { t: string }).t === "hello" ? { ...message, pid: process.pid } : message;
    return child.stdin.write(`${JSON.stringify(out)}\n`);
  });

  ipcMain.handle("grytrs-close", () => {
    child?.stdin.end();
  });

  // GrytRS waits for this process to exit before it uninstalls it.
  ipcMain.handle("grytrs-finish", () => {
    child?.stdin.end();
    app.setLoginItemSettings({ openAtLogin: false });
    setTimeout(quit, 500);
  });
}
