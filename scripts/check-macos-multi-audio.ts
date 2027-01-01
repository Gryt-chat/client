// Drive the real capture manager without screen recording permission or live audio.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { registerHooks } from "node:module";
import { PassThrough } from "node:stream";

if (process.platform !== "darwin") process.exit(0);

class Helper extends EventEmitter {
  pid: number;
  stdout = new PassThrough();
  stderr = new PassThrough();
  stdin = new PassThrough();
  kill() {
    if (!this.killed) this.emit("exit", 0);
    this.killed = true;
  }
  killed = false;
  constructor(pid: number) {
    super();
    this.pid = pid;
  }
}

const helpers: Helper[] = [];
const channels: string[][] = [];
let stopped = false;
const host = {
  isDestroyed: () => false,
  webContents: {
    send(event: string, data: { sourceIds: string[] }) {
      if (event === "native-audio-stopped") stopped = true;
      if (event === "native-audio-source-data") channels.push(data.sourceIds);
    },
  },
};

// Only the manager's imports are replaced. Each fake window id is also its owner's PID.
const stubs: Record<string, string> = {
  electron: "export const app = { getAppPath: () => '.', getAppMetrics: () => [] };",
  fs: "export const existsSync = () => true;",
  child_process: `
    export const execFileSync = (_, [, id]) => id;
    export const spawn = (_, [, pid]) => globalThis.startHelper(Number(pid));
  `,
};
Object.assign(globalThis, {
  startHelper(pid: number) {
    const child = new Helper(pid);
    helpers.push(child);
    return child;
  },
});
const hooks = registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.endsWith("/electron/audioCaptureManager.ts")) {
      if (name in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[name]), shortCircuit: true };
      if (name.startsWith("./")) return next(name + ".ts", context);
    }
    return next(name, context);
  },
});
const manager = await import("../electron/audioCaptureManager.ts");
hooks.deregister();
const first = "window:101001:0";
const second = "window:101002:0";
const third = "window:101003:0";
const pcm = Buffer.alloc(4);
manager.setPerSourceAudio(true);
try {
  await manager.startNativeAudioCapture(host, first);
  const adding = manager.setAudioCaptureApplications(host, [first, second]);
  assert.equal(helpers.length, 1, "wait for the first helper before starting another");
  helpers[0].stdout.write(pcm);
  await adding;
  assert.deepEqual(helpers.map((h) => h.pid), [101001, 101002], "keep the original capture");
  helpers[1].stdout.write(pcm);
  helpers[0].stdout.write(pcm);
  assert.deepEqual(channels, [[first], [second], [first]]);
  const removing = manager.setAudioCaptureApplications(host, [first]);
  assert.equal(helpers[0].stdin.writableEnded, true);
  assert.equal(helpers[1].stdin.writableEnded, true);
  helpers[1].stdout.write(pcm);
  assert.equal(channels.length, 3, "drop late PCM from a removed application");

  helpers[1].kill();
  helpers[0].kill();
  await removing;
  assert.equal(stopped, false, "keep the renderer tracks during the transition");
  assert.equal(helpers[2].pid, 101001, "restore the remaining capture after both exits");
  helpers[2].stdout.write(pcm);
  assert.deepEqual(channels.at(-1), [first]);

  const more = manager.setAudioCaptureApplications(host, [first, second, third]);
  assert.equal(helpers.length, 4);
  assert.equal(helpers[3].pid, 101002);
  manager.stopNativeAudioCapture();
  helpers[3].kill();
  await more;
  assert.equal(helpers.length, 4, "stop cancels pending captures");
} finally {
  manager.stopNativeAudioCapture();
}
console.log("macOS multi-window audio ok");
