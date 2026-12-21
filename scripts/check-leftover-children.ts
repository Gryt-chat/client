#!/usr/bin/env node
// A hosted server left running by a crashed app is stopped at the next launch, and nothing
// else is. Runs the real cleanup against throwaway node processes (GRYT-2657).

import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";

import { forgetMyChildren, rememberChild, stopLeftoverChildren } from "../electron/leftoverChildren.ts";

const scratch = mkdtempSync(join(tmpdir(), "gryt-leftovers-"));
const file = join(scratch, "children.pids");
const started: ChildProcess[] = [];
const node = basename(process.execPath, extname(process.execPath));

function sleeper(exe = process.execPath): ChildProcess & { pid: number } {
  const child = spawn(exe, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  started.push(child);
  assert.ok(child.pid, "could not start a node process");
  return child as ChildProcess & { pid: number };
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function deadPid(): Promise<number> {
  const child = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  await new Promise((resolve) => child.on("exit", resolve));
  return child.pid ?? 0;
}

try {
  const gone = await deadPid();
  const app = sleeper();
  const leftover = sleeper();
  const kept = sleeper();
  const renamed = sleeper();
  const own = sleeper();
  // Named like the app's own exe and helper on Windows and macOS, which have a space in them.
  const spaced = join(scratch, `Gryt Node${extname(process.execPath)}`);
  copyFileSync(process.execPath, spaced);
  const helper = sleeper(spaced);
  await new Promise((resolve) => setTimeout(resolve, 300));

  writeFileSync(
    file,
    [
      `${gone} ${leftover.pid} ${node}`,
      `${app.pid} ${kept.pid} ${node}`,
      `${gone} ${renamed.pid} gryt-sfu`,
      `${gone} ${own.pid} ${node}`,
      `${gone} ${helper.pid} Gryt Node`,
      "not a line",
      "",
    ].join("\n"),
  );

  await stopLeftoverChildren(file, node, new Set([own.pid]));
  await new Promise((resolve) => setTimeout(resolve, 300));

  assert.equal(alive(leftover.pid), false, "a child of an app that is gone keeps running");
  assert.equal(alive(kept.pid), true, "a child of an app still running was stopped");
  assert.equal(alive(renamed.pid), true, "a pid now held by a process with another name was stopped");
  assert.equal(alive(own.pid), true, "one of this app's own processes was stopped");
  assert.equal(alive(helper.pid), false, "a leftover whose name has a space keeps running");
  assert.equal(readFileSync(file, "utf8"), `${app.pid} ${kept.pid} ${node}\n`, "only the running app's line stays");

  rememberChild(file, 4242, "gryt-server");
  assert.match(readFileSync(file, "utf8"), new RegExp(`^${process.pid} 4242 gryt-server$`, "m"));
  forgetMyChildren(file);
  assert.equal(readFileSync(file, "utf8"), `${app.pid} ${kept.pid} ${node}\n`, "a clean quit leaves its own lines behind");

  console.log("leftover children: a crashed app's server and SFU are stopped, nothing else is.");
} finally {
  for (const child of started) child.kill("SIGKILL");
  rmSync(scratch, { recursive: true, force: true });
}
