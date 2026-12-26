/**
 * Manages the native subprocesses that capture audio for a screen share. One
 * process per capture, summed here; window audio follows the owning application.
 */

import { type ChildProcess, execFileSync, spawn } from "child_process";
import { app, type BrowserWindow } from "electron";
import { existsSync } from "fs";
import { join } from "path";

import { AudioMixer, wholeFrames } from "./audioMixer";
import { type CaptureProblem, NO_AUDIO_TIMEOUT_MS, problemFromExit, problemFromSilence } from "./captureHealth";
import { type CapturePlan, planCaptureChange, SYSTEM_AUDIO_SOURCE_ID } from "./captureSet";

interface Capture {
  proc: ChildProcess;
  bytes: number;
  chunks: number;
}

/** Capture key for one application's process tree. */
function pidKey(pid: number): string {
  return `pid:${pid}`;
}

const captures = new Map<string, Capture>();
const mixer = new AudioMixer();

// Starting two ScreenCaptureKit helpers together can leave both waiting
// indefinitely. Wait for the first PCM or an exit before the next launch.
// The captures themselves run in parallel.
const macTransitions = new Set<Promise<void>>();
let selection = 0;
let waitingSelection: number | undefined;

function trackMacTransition(proc: ChildProcess, phase: "start" | "stop"): void {
  if (process.platform !== "darwin") return;
  const pending = new Promise<void>((resolve) => {
    const finish = () => {
      macTransitions.delete(pending);
      resolve();
    };
    proc.once("exit", finish);
    proc.once("error", finish);
    if (phase === "start") proc.stdout?.once("data", finish);
  });
  macTransitions.add(pending);
}

async function waitForMacTransitions(request: number): Promise<void> {
  waitingSelection = request;
  await Promise.all(macTransitions);
  if (waitingSelection === request) waitingSelection = undefined;
}

/* A renderer that keeps each window's sound apart opts in, and then gets every capture on its
   own, tagged with the windows it belongs to, instead of the mix (GRYT-1905). */
let perSource = false;
const sourcesByKey = new Map<string, string[]>();

export function setPerSourceAudio(on: boolean): void {
  perSource = on;
}

/**
 * The window source ids the renderer last asked for, which is what it gets back.
 * Captures are keyed by process id underneath, so the shapes differ.
 */
let requestedSources: string[] = [];
let diagnosticWindow: BrowserWindow | null = null;
let statsInterval: ReturnType<typeof setInterval> | null = null;

function sendDiag(msg: string): void {
  try {
    if (diagnosticWindow && !diagnosticWindow.isDestroyed()) {
      diagnosticWindow.webContents.send("native-audio-diagnostic", msg);
    }
  } catch {
    // Window might be mid-destruction
  }
  console.log("[NativeAudioCapture]", msg);
}

function reportProblem(window: BrowserWindow, id: string, problem: CaptureProblem): void {
  sendDiag(`${id} problem: ${problem}`);
  if (!window.isDestroyed()) window.webContents.send("native-audio-problem", problem);
}

function getNativeBinaryPath(): string | null {
  const platform = process.platform;
  let binaryName: string;

  if (platform === "win32") {
    binaryName = "audio-capture.exe";
  } else if (platform === "darwin") {
    binaryName = "audio-capture";
  } else {
    return null;
  }

  const resourcePath = app.isPackaged
    ? join(process.resourcesPath, "native", binaryName)
    : join(app.getAppPath(), "build", "native", binaryName);

  return existsSync(resourcePath) ? resourcePath : null;
}

/**
 * Resolve an Electron desktopCapturer window source ID to a process ID.
 * Source IDs look like "window:<HWND or CGWindowID>:0".
 */
function resolveWindowPid(sourceId: string): number | null {
  const binaryPath = getNativeBinaryPath();
  if (!binaryPath) return null;

  const match = sourceId.match(/^window:(\d+):/);
  if (!match) return null;
  const hwnd = match[1];

  try {
    const stdout = execFileSync(binaryPath, ["pid-of", hwnd], {
      timeout: 3000,
      windowsHide: true,
    });
    const pid = parseInt(stdout.toString().trim(), 10);
    return pid > 0 ? pid : null;
  } catch (err) {
    console.warn("[NativeAudioCapture] failed to resolve HWND to PID:", err);
    return null;
  }
}

/** Gryt's own processes. A Gryt window shared with its sound would send the call back into itself. */
function isGrytPid(pid: number): boolean {
  return pid === process.pid || app.getAppMetrics().some((m) => m.pid === pid);
}

export function isNativeAudioCaptureAvailable(): boolean {
  const path = getNativeBinaryPath();
  console.log(`[NativeAudioCapture] available check: binary=${path ?? "NOT FOUND"}`);
  return path !== null;
}

/**
 * Whether audio can be taken from named applications rather than from the
 * machine. The separate application mixer UI remains Windows-only.
 */
export function supportsPerApplicationAudio(): boolean {
  return process.platform === "win32" && isNativeAudioCaptureAvailable();
}

function startStats(): void {
  if (statsInterval) return;

  statsInterval = setInterval(() => {
    if (captures.size === 0) return;

    const parts = [...captures.entries()].map(([id, c]) => {
      const dropped = mixer.droppedBytes(id);
      return `${id}: ${c.chunks} chunks, ${(c.bytes / 1024).toFixed(0)} KB${
        dropped > 0 ? `, ${(dropped / 1024).toFixed(0)} KB dropped` : ""
      }`;
    });

    sendDiag(`main-process stats — ${parts.join(" | ")}`);
  }, 5000);
}

function stopStats(): void {
  if (!statsInterval) return;
  clearInterval(statsInterval);
  statsInterval = null;
}

function drain(window: BrowserWindow): void {
  let chunk = mixer.pull();

  while (chunk) {
    if (window.isDestroyed()) return;

    const ab = chunk.buffer.slice(
      chunk.byteOffset,
      chunk.byteOffset + chunk.byteLength,
    );
    window.webContents.send("native-audio-data", ab);
    chunk = mixer.pull();
  }
}

function spawnCapture(
  window: BrowserWindow,
  id: string,
  mode: "exclude" | "include",
  targetPid: number,
): boolean {
  const binaryPath = getNativeBinaryPath();
  if (!binaryPath) {
    sendDiag("binary not found, cannot start");
    return false;
  }

  sendDiag(`spawning: id=${id} binary=${binaryPath} mode=${mode} targetPID=${targetPid}`);

  const proc = spawn(binaryPath, [mode, targetPid.toString()], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  if (!proc.pid) {
    sendDiag(`FAILED to spawn child process for ${id} (no PID)`);
    return false;
  }

  sendDiag(`child process for ${id} PID=${proc.pid}`);

  const capture: Capture = { proc, bytes: 0, chunks: 0 };
  captures.set(id, capture);
  mixer.add(id);
  startStats();

  let firstDataLogged = false;
  let carry: Buffer = Buffer.alloc(0);
  let stderr = "";
  const startedAt = Date.now();

  trackMacTransition(proc, "start");

  const silenceTimer = setTimeout(() => {
    if (captures.get(id) !== capture) return;
    const problem = problemFromSilence(process.platform, capture.chunks, Date.now() - startedAt);
    if (problem) {
      reportProblem(window, id, problem);
      // A stuck startup must not block every application added after it.
      killCapture(id);
    }
  }, NO_AUDIO_TIMEOUT_MS);

  proc.stdout?.on("data", (chunk: Buffer) => {
    if (captures.get(id) !== capture) return;
    if (window.isDestroyed()) {
      stopNativeAudioCapture();
      return;
    }

    capture.bytes += chunk.byteLength;
    capture.chunks++;

    if (!firstDataLogged) {
      sendDiag(`first PCM data from ${id}: ${chunk.byteLength} bytes`);
      firstDataLogged = true;
    }

    if (perSource) {
      const out = wholeFrames(carry, chunk);
      carry = out.carry;
      if (out.frames.byteLength) {
        const ab = out.frames.buffer.slice(out.frames.byteOffset, out.frames.byteOffset + out.frames.byteLength);
        window.webContents.send("native-audio-source-data", { sourceIds: sourcesByKey.get(id) ?? [], pcm: ab });
      }
      return;
    }
    mixer.push(id, chunk);
    drain(window);
  });

  proc.stderr?.on("data", (data: Buffer) => {
    const text = data.toString();
    stderr = (stderr + text).slice(-4096);
    sendDiag(`[${id} stderr] ${text.trimEnd()}`);
  });

  // Both handlers check the entry is still this process: reselecting inside the
  // half second a stop is given spawns a new capture under the same id.
  proc.on("error", (err) => {
    sendDiag(`spawn error for ${id}: ${err.message}`);
    clearTimeout(silenceTimer);
    if (captures.get(id) === capture) forget(id);
  });

  proc.on("exit", (code, signal) => {
    sendDiag(
      `${id} exited code=${code} signal=${signal} totalBytes=${capture.bytes} chunks=${capture.chunks}`,
    );

    clearTimeout(silenceTimer);
    const unexpected = captures.get(id) === capture;
    if (unexpected) forget(id);

    // stderr can still be arriving when "exit" fires, and a refused permission is only in stderr.
    proc.once("close", () => {
      const problem = problemFromExit({ platform: process.platform, code, chunks: capture.chunks, stderr, unexpected });
      if (problem) reportProblem(window, id, problem);
    });

    // The renderer's capture is over when nothing is left feeding it. One
    // application of several going away is not that.
    if (captures.size === 0 && waitingSelection !== selection && !window.isDestroyed()) {
      diagnosticWindow = null;
      window.webContents.send("native-audio-stopped");
    }
  });

  return true;
}

function forget(id: string): void {
  captures.delete(id);
  sourcesByKey.delete(id);
  mixer.remove(id);
  if (captures.size === 0) stopStats();
}

function killCapture(id: string): void {
  const capture = captures.get(id);
  if (!capture) return;

  sendDiag(`stopping ${id}...`);
  trackMacTransition(capture.proc, "stop");
  forget(id);

  try {
    capture.proc.stdin?.write("\n");
    capture.proc.stdin?.end();
  } catch {
    // Process may have already exited
  }

  setTimeout(() => {
    try {
      capture.proc.kill();
    } catch {
      // Already dead
    }
  }, 500);
}

export async function startNativeAudioCapture(
  window: BrowserWindow,
  sourceId?: string,
): Promise<boolean> {
  stopNativeAudioCapture();
  const request = selection;
  if (macTransitions.size) await waitForMacTransitions(request);
  if (request !== selection || window.isDestroyed()) return false;

  diagnosticWindow = window;

  let mode: "exclude" | "include";
  let targetPid: number;

  if (sourceId && sourceId.startsWith("window:")) {
    const windowPid = resolveWindowPid(sourceId);
    if (windowPid && isGrytPid(windowPid)) {
      sendDiag(`${sourceId} is a Gryt window, not capturing its sound`);
      return false;
    }
    // Never everything-but-Gryt for one window: that would send audio the sharer didn't pick.
    if (!windowPid) {
      sendDiag(`could not resolve PID for ${sourceId}, not capturing its sound`);
      if (process.platform === "darwin") reportProblem(window, sourceId, "failed");
      return false;
    }
    mode = "include";
    targetPid = windowPid;
  } else {
    mode = "exclude";
    targetPid = process.pid;
  }

  sendDiag(`start requested sourceId=${sourceId ?? "none"}`);

  // Use the same key as the multi-window plan from the first window.
  // Otherwise adding a second app kills and restarts the first capture.
  const key = process.platform === "darwin" && mode === "include" ? pidKey(targetPid) : SYSTEM_AUDIO_SOURCE_ID;
  if (!spawnCapture(window, key, mode, targetPid)) return false;
  sourcesByKey.set(key, sourceId ? [sourceId] : []);
  if (key !== SYSTEM_AUDIO_SOURCE_ID && sourceId) requestedSources = [sourceId];
  return true;
}

export interface AudioCaptureSourceState {
  id: string;
}

/**
 * Replace the set of applications being captured. An empty list goes back to
 * everything except Gryt; otherwise the machine-wide capture is dropped.
 */
export async function setAudioCaptureApplications(
  window: BrowserWindow,
  sourceIds: string[],
): Promise<AudioCaptureSourceState[]> {
  const request = ++selection;
  diagnosticWindow = window;

  // Windows that cannot be resolved to a process are dropped rather than reported
  // as captured, so the UI does not tick something that is not being sent.
  const resolved: { sourceId: string; key: string }[] = [];

  for (const sourceId of sourceIds) {
    const pid = resolveWindowPid(sourceId);
    if (!pid) {
      sendDiag(`could not resolve PID for ${sourceId}, not capturing it`);
      continue;
    }
    if (isGrytPid(pid)) {
      sendDiag(`${sourceId} is a Gryt window, not capturing its sound`);
      continue;
    }

    resolved.push({ sourceId, key: pidKey(pid) });
  }

  // Windows were asked for and none can be captured: send none, never everything else on the machine.
  if (sourceIds.length > 0 && resolved.length === 0) {
    stopNativeAudioCapture();
    return [];
  }

  const current = [...captures.keys()];
  const wanted = resolved.map((r) => r.key);
  let plan: CapturePlan = planCaptureChange(current, wanted);

  // On macOS, closing one stream can stop PCM callbacks in the surviving
  // helpers too. Reopen just the remaining apps after the old helpers exit.
  // The renderer keeps its existing tracks and mute state throughout.
  if (process.platform === "darwin" && plan.kill.length && !plan.system) {
    plan = { ...planCaptureChange([], wanted), kill: current };
  }

  for (const key of plan.kill) killCapture(key);

  if (plan.system) {
    requestedSources = [];
    if (!captures.has(SYSTEM_AUDIO_SOURCE_ID)) await startNativeAudioCapture(window);
    return listAudioCaptureSources();
  }

  // Tag each source before awaiting any other helper. Untagged audio
  // is routed to the first window by the renderer.
  sourcesByKey.clear();
  for (const r of resolved) sourcesByKey.set(r.key, [...(sourcesByKey.get(r.key) ?? []), r.sourceId]);

  for (const key of plan.spawn) {
    if (macTransitions.size) await waitForMacTransitions(request);
    // A newer selection or a stop supersedes all outstanding launches.
    if (request !== selection || window.isDestroyed()) return [];
    const pid = Number(key.slice(4));
    spawnCapture(window, key, "include", pid);
  }

  if (captures.size === 0) {
    sendDiag("no application capture could be started, sending no sound");
    stopNativeAudioCapture();
    return [];
  }

  requestedSources = resolved
    .filter((r) => captures.has(r.key))
    .map((r) => r.sourceId);

  return listAudioCaptureSources();
}

export function listAudioCaptureSources(): AudioCaptureSourceState[] {
  if (captures.has(SYSTEM_AUDIO_SOURCE_ID)) {
    return [{ id: SYSTEM_AUDIO_SOURCE_ID }];
  }

  return requestedSources.map((id) => ({ id }));
}

export function stopNativeAudioCapture(): void {
  selection++;
  sourcesByKey.clear();
  requestedSources = [];

  if (captures.size === 0) return;

  for (const id of [...captures.keys()]) killCapture(id);

  diagnosticWindow = null;
  stopStats();
}
