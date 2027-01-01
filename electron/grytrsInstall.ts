import { execFile, spawn } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

/* Moving to GrytRS (docs/HANDOVER.md in Gryt-chat/grytrs). Off until Sivert turns it on. */
export const GRYTRS_HANDOVER = process.env.GRYT_GRYTRS_HANDOVER === "1";

export const GRYTRS_DOWNLOADS = "https://github.com/Gryt-chat/grytrs/releases/latest/download/";
const MANIFEST_CONTEXT = "gryt-rs update manifest v1\n";
// GrytRS's update_sign::KEYS, as base64url Ed25519 public keys.
export const GRYTRS_KEYS = ["bmiJ-_01S-1fJZDaay3WH0tewFxrr-I_S4h82ycQEXg"];
export const HANDOVER_PROTOCOL = 1;

export interface ManifestFile {
  version: string;
  url: string;
  sha512: string;
  size: number | null;
}

export interface GrytRSStatus {
  version: string;
  handoverProtocol: number;
  hasIdentity: boolean;
  personKeyFingerprint: string | null;
  otherAccounts: string[];
}

export type HandoverCase = "fresh" | "same" | "other";

export function verifyManifest(manifest: Buffer, sig: string, keys: readonly string[] = GRYTRS_KEYS): boolean {
  const signature = Buffer.from(sig.trim(), "base64");
  if (signature.length !== 64) return false;
  const message = Buffer.concat([Buffer.from(MANIFEST_CONTEXT), manifest]);
  return keys.some((x) => {
    try {
      const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x }, format: "jwk" });
      return verify(null, message, key, signature);
    } catch {
      return false;
    }
  });
}

/** The first file in a signed manifest whose name ends with `suffix`. */
export function manifestFile(yml: string, suffix: string): ManifestFile | null {
  const value = (line: string, key: string) => {
    const m = line.replace(/^[\s-]+/, "").match(new RegExp(`^${key}:\\s*(.*)$`));
    return m ? m[1].trim().replace(/^['"]|['"]$/g, "") : null;
  };
  const lines = yml.split(/\r?\n/);
  const version = lines.map((l) => (l.startsWith(" ") ? null : value(l, "version"))).find((v) => v) ?? null;
  const start = lines.findIndex((l) => l.startsWith("files:"));
  if (!version || start < 0) return null;
  const done = (f: ManifestFile | null) => (f?.url.endsWith(suffix) && f.sha512 ? f : null);
  let current: ManifestFile | null = null;
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith(" ")) break;
    const url = value(line, "url");
    if (url !== null) {
      if (done(current)) return current;
      current = { version, url, sha512: "", size: null };
      continue;
    }
    if (!current) continue;
    const sha = value(line, "sha512");
    if (sha !== null) current.sha512 = sha;
    const size = value(line, "size");
    if (size !== null && /^\d+$/.test(size)) current.size = Number(size);
  }
  return done(current);
}

export function fileMatches(file: ManifestFile, bytes: Buffer): boolean {
  if (file.size !== null && file.size !== bytes.length) return false;
  return createHash("sha512").update(bytes).digest("base64") === file.sha512;
}

/** Feeds stdout chunks in and calls `line` for each whole line, dropping any past 4 MiB. */
export function splitLines(line: (text: string) => void, max = 4 << 20): (chunk: Buffer) => void {
  let held = Buffer.alloc(0);
  let skipping = false;
  return (chunk) => {
    held = Buffer.concat([held, chunk]);
    for (let end = held.indexOf(10); end >= 0; end = held.indexOf(10)) {
      const text = held.subarray(0, end).toString("utf8").trim();
      held = held.subarray(end + 1);
      if (!skipping && text) line(text);
      skipping = false;
    }
    if (held.length > max) {
      held = Buffer.alloc(0);
      skipping = true;
    }
  };
}

export function parseStatus(output: string): GrytRSStatus | null {
  for (const line of output.split(/\r?\n/)) {
    let v: Partial<GrytRSStatus>;
    try {
      v = JSON.parse(line) as Partial<GrytRSStatus>;
    } catch {
      continue;
    }
    if (typeof v.version !== "string" || typeof v.handoverProtocol !== "number" || typeof v.hasIdentity !== "boolean") continue;
    return {
      version: v.version,
      handoverProtocol: v.handoverProtocol,
      hasIdentity: v.hasIdentity,
      personKeyFingerprint: typeof v.personKeyFingerprint === "string" ? v.personKeyFingerprint : null,
      otherAccounts: Array.isArray(v.otherAccounts) ? v.otherAccounts.filter((a): a is string => typeof a === "string") : [],
    };
  }
  return null;
}

/** Windows x64 and Apple silicon only: an x64 build under Rosetta counts, one translated on Windows arm64 doesn't. */
export function grytrsRunsHere(platform: string, arch: string, translated: boolean): boolean {
  if (platform === "win32") return arch === "x64" && !translated;
  return platform === "darwin" && (arch === "arm64" || translated);
}

export function handoverCase(status: GrytRSStatus, mine: string): HandoverCase {
  if (status.personKeyFingerprint === mine || status.otherAccounts.includes(mine)) return "same";
  return status.hasIdentity ? "other" : "fresh";
}

/** `reg query` output for GrytRS's uninstall key. */
export function parseUninstallKey(output: string): { version: string; location: string } | null {
  const read = (name: string) => output.match(new RegExp(`^\\s+${name}\\s+REG_\\w+\\s+(.+?)\\s*$`, "m"))?.[1] ?? null;
  const version = read("DisplayVersion");
  const location = read("InstallLocation");
  return version && location ? { version, location } : null;
}

const run = (file: string, args: string[]) =>
  new Promise<string>((resolve) => execFile(file, args, { windowsHide: true, timeout: 30_000 }, (_e, out) => resolve(String(out ?? ""))));

/** The installed GrytRS, or null. Portable copies aren't found. */
export async function findGrytRS(): Promise<string | null> {
  if (process.platform === "win32") {
    const reg = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "reg.exe");
    const found = parseUninstallKey(await run(reg, ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\GrytRS"]));
    const exe = found && join(found.location, "GrytRS.exe");
    return exe && existsSync(exe) ? exe : null;
  }
  if (process.platform === "darwin") {
    const apps = ["/Applications", join(homedir(), "Applications")].map((d) => join(d, "GrytRS.app", "Contents", "MacOS", "gryt-desktop"));
    return apps.find((a) => existsSync(a)) ?? null;
  }
  return null;
}

/** What `--handover-status` says, or null from a GrytRS too old to know it. */
export function readStatus(exe: string): Promise<GrytRSStatus | null> {
  return new Promise((resolve) => {
    const child = spawn(exe, ["--handover-status"], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let out = "";
    const timer = setTimeout(() => child.kill(), 30_000);
    child.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.on("error", () => resolve(null));
    child.on("close", () => {
      clearTimeout(timer);
      resolve(parseStatus(out));
    });
  });
}

async function download(url: string, limit: number): Promise<Buffer> {
  const r = await fetch(url, { redirect: "follow" });
  if (!r.ok) throw new Error(`GrytRS download failed (${r.status})`);
  const bytes = Buffer.from(await r.arrayBuffer());
  if (bytes.length > limit) throw new Error("GrytRS download is too big");
  return bytes;
}

/** Downloads GrytRS's Windows setup, checks it against the signed manifest and runs it quietly. */
export async function installGrytRS(): Promise<void> {
  if (process.platform !== "win32") throw new Error("GrytRS is installed by hand on this system");
  const manifest = await download(`${GRYTRS_DOWNLOADS}latest-win-rs.yml`, 1 << 20);
  const sig = (await download(`${GRYTRS_DOWNLOADS}latest-win-rs.yml.sig`, 4096)).toString("utf8");
  if (!verifyManifest(manifest, sig)) throw new Error("GrytRS's update manifest isn't signed by Gryt");
  const file = manifestFile(manifest.toString("utf8"), "-win-x64-setup.exe");
  if (!file || /[\\/]/.test(file.url)) throw new Error("GrytRS's manifest lists no setup");
  const setup = await download(`${GRYTRS_DOWNLOADS}${encodeURIComponent(file.url)}`, 512 << 20);
  if (!fileMatches(file, setup)) throw new Error("GrytRS's setup doesn't match its manifest");
  const exe = join(await mkdtemp(join(tmpdir(), "grytrs-setup-")), file.url);
  await writeFile(exe, setup);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(exe, ["--quiet"], { stdio: "ignore", windowsHide: true });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`GrytRS setup exited with ${code}`))));
  });
}
