import { execFile } from "child_process";
import { appendFileSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from "fs";
import { basename, dirname, extname } from "path";
import { promisify } from "util";

const run = promisify(execFile);

/** Adds `<app pid> <child pid> <name>` for a child this app started. */
export function rememberChild(file: string, pid: number | undefined, name: string): void {
  if (!pid) return;
  try {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${process.pid} ${pid} ${name}\n`);
  } catch {
    /* only costs the cleanup after a crash */
  }
}

/** Drops this app's lines on a clean quit, so the next launch has nothing to check. */
export function forgetMyChildren(file: string): void {
  try {
    const mine = `${process.pid} `;
    const keep = readFileSync(file, "utf8").split("\n").filter((l) => l && !l.startsWith(mine));
    writeFileSync(file, keep.map((l) => `${l}\n`).join(""));
  } catch {
    /* no file, nothing to forget */
  }
}

async function nameOf(pid: number): Promise<string> {
  try {
    // ps reports a thread name on Linux (Node shows "MainThread"), so read the exe instead.
    if (process.platform === "linux") {
      const exe = readlinkSync(`/proc/${pid}/exe`);
      return basename(exe, extname(exe));
    }
    const { stdout } =
      process.platform === "win32"
        ? await run("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { windowsHide: true })
        : await run("ps", ["-p", String(pid), "-o", "comm="]);
    const image = stdout.trim().replace(/^"/, "").split('"')[0];
    return basename(image, extname(image));
  } catch {
    return "";
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function end(pid: number, name: string): Promise<void> {
  try {
    if (process.platform === "win32") {
      await run("taskkill", ["/PID", String(pid), "/F", "/T"], { windowsHide: true });
      return;
    }
    process.kill(pid, "SIGTERM");
    for (let i = 0; i < 20; i++) {
      await sleep(100);
      if ((await nameOf(pid)) !== name) return;
    }
    process.kill(pid, "SIGKILL");
  } catch {
    /* already gone */
  }
}

/**
 * Stops children a crashed app left holding the ports the next start needs. Skips lines
 * whose app still runs, pids in `own`, and a pid now held by a process with another name.
 */
export async function stopLeftoverChildren(
  file: string,
  appName: string,
  own: ReadonlySet<number>,
  log: (msg: string) => void = () => undefined,
): Promise<void> {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return;
  }
  const keep: string[] = [];
  for (const line of text.split("\n")) {
    // The name is the rest of the line: "Gryt Chat" and "Gryt Chat Helper" have spaces.
    const [app, child, ...rest] = line.split(" ");
    const name = rest.join(" ");
    const appPid = Number(app);
    const childPid = Number(child);
    if (!appPid || !childPid || !name) continue;
    if (appPid !== process.pid && (await nameOf(appPid)) === appName) {
      keep.push(line);
    } else if (!own.has(childPid) && (await nameOf(childPid)) === name) {
      log(`Stopping a leftover ${name} (pid ${childPid}) from an app that is gone`);
      await end(childPid, name);
    }
  }
  try {
    writeFileSync(file, keep.map((l) => `${l}\n`).join(""));
  } catch {
    /* tried again next launch */
  }
}
