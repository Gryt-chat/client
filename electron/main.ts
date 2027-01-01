import { execFile, execFileSync, spawn } from "child_process";
import {
  app,
  autoUpdater as nativeAutoUpdater,
  BrowserWindow,
  crashReporter,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  type MessageBoxOptions,
  nativeImage,
  net,
  Notification,
  powerMonitor,
  powerSaveBlocker,
  safeStorage,
  screen,
  session,
  shell,
  systemPreferences,
  Tray,
} from "electron";
import { autoUpdater as defaultAutoUpdater, NsisUpdater } from "electron-updater";
import type { InstallOptions } from "electron-updater/out/BaseUpdater";
import { DownloadedUpdateHelper } from "electron-updater/out/DownloadedUpdateHelper";
import {
  appendFileSync,
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "fs";
import { createServer, type Server } from "http";
import { createRequire } from "module";
import { hostname } from "os";
import { dirname, extname, join, resolve } from "path";
import semver from "semver";
import { fileURLToPath } from "url";

import { parseCombo, type ParsedCombo } from "../src/lib/hotkeys";
import {
  checkAddonUpdates,
  getAddons,
  getAddonsDir,
  initAddonManager,
  onAddonsChanged,
  resolveAddonFilePath,
  watchAddons,
} from "./addonManager";
import {
  appImageState,
  APPS_DIR,
  restoreFromTrash,
} from "./appImageLocation";
import {
  isNativeAudioCaptureAvailable,
  listAudioCaptureSources,
  setAudioCaptureApplications,
  setPerSourceAudio,
  startNativeAudioCapture,
  stopNativeAudioCapture,
  supportsPerApplicationAudio,
} from "./audioCaptureManager";
import curatedGames from "./curated-games.json";
import { fetchDiscordFile } from "./discordFile";
import { createRpcHost, findHolder, type Holder, ipcDir, ipcPath, type RpcHostState } from "./discordIpc";
import {
  autoStartIfNeeded,
  cleanupOnQuit,
  clearEmbeddedServerLogs,
  createAndStartServer,
  deleteServer,
  dismissEmbeddedServerError,
  getAllStates,
  getAutoStart,
  getEmbeddedServerInfo,
  getEmbeddedServerLogs,
  isEmbeddedServerAvailable,
  isPortAvailable,
  prepareEmbeddedServerRuntime,
  setAutoStart,
  startExistingServer,
  stopServer,
  suggestServerPort,
  updateServerAdvertisedAddresses,
  updateServerPortsFor,
} from "./embeddedServerManager";
import {
  type Answer,
  buildProgramIndex,
  createGameDetector,
  type GameDetector,
  type Platform,
  type ProgramIndex,
  readAnswers,
} from "./gameDetector";
import { createGameIndex, readGameList } from "./gameList";
import { createGameLookup, type ListedGame, maybeRefreshGames, readGamesFile, resolveGameName } from "./gameListCache";
import gamesSnapshot from "./games-snapshot.json";
import {
  deleteGlobalValue,
  flushGlobalStore,
  initGlobalStore,
  loadGlobalStore,
  saveGlobalStore,
  setGlobalValue,
} from "./globalStore";
import { registerGrytRSHandover } from "./grytrsHandover";
import { connectHelper } from "./helperChannel";
import {
  helperOffer,
  isRegistered,
  register as registerHelper,
  runQuietly,
  spawnDetachedHelper,
  startNow as startHelperNow,
  type StartupDeps,
  syncAtLaunch as syncHelperStartup,
  unregister as unregisterHelper,
} from "./helperStartup";
import {
  getDiscoveredLanServers,
  rescanLanServers,
  startLanDiscovery,
} from "./lanDiscovery";
import { closeMediaSandbox } from "./mediaSandbox";
import { readNowPlaying } from "./nowPlaying";
import {
  createPendingUpdate,
  type DownloadOptions,
  type UpdateCheck,
} from "./pendingUpdate";
import { createPresenceSource, type PresenceSource, type PresenceVia } from "./presenceHelper";
import {
  canListProcesses,
  createProcessWatcher,
  listRunningExecutables,
  listRunningPrograms,
  type ProcessWatcher,
  readWatchList,
} from "./processWatcher";
import { createPresenceBoard, type DetectedApp, type PresenceBoard } from "./richPresence";
import {
  isNativeScreenCaptureAvailable,
  startNativeScreenCapture,
  stopNativeScreenCapture,
} from "./screenCaptureManager";
import { fixTaskbarPins } from "./taskbarPin";
import { createUnknownAppQueue } from "./unknownApps";
import {
  clockTime,
  findFeedRelease,
  lookupFailedMessage,
  newerReleaseTags,
  type ReleaseLookupFailed,
} from "./updateFeedPin";
import {
  clearInstallMarker,
  installerRunning,
  launchVerdict,
  readInstallMarker,
  requestReopen,
  UPDATED_ARG,
  writeInstallMarker,
} from "./updateInProgress";
import {
  flushUserStore,
  initUserStore,
  loadUser,
  patchUser,
  saveUser,
} from "./userStore";
import { registerVoiceHelper, voiceHelperPath } from "./voiceHelper";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ── Startup logging ──────────────────────────────────────────────────────

const LOG_PATH = join(app.getPath("userData"), "gryt-startup.log");
const LOG_MAX_BYTES = 50 * 1024;

function startupLog(msg: string): void {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    if (existsSync(LOG_PATH) && statSync(LOG_PATH).size > LOG_MAX_BYTES) {
      writeFileSync(LOG_PATH, line);
    } else {
      appendFileSync(LOG_PATH, line);
    }
  } catch {
    // Best-effort — never block startup
  }
}

startupLog(
  `App starting (v${app.getVersion()}, ${process.platform} ${process.arch})`
);

startupLog(`Launch args: ${process.argv.slice(1).join(" ") || "(none)"}`);

// Kept on this machine. Uploading them anywhere is a separate privacy decision.
crashReporter.start({ uploadToServer: false });
startupLog(`Native crash dumps go to ${app.getPath("crashDumps")}`);

/** Test a URL against an Electron URL-filter pattern (e.g. "https://*.foo.com/*"). */
function matchUrlPattern(pattern: string, url: string): boolean {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(url);
}

const appIcon = app.isPackaged
  ? join(process.resourcesPath, "icon.png")
  : join(__dirname, "../build/icon.png");

const trayIcon = app.isPackaged
  ? join(process.resourcesPath, "trayTemplate.png")
  : join(__dirname, "../build/trayTemplate.png");

const stateIcon = (name: string) =>
  app.isPackaged
    ? join(process.resourcesPath, `${name}.png`)
    : join(__dirname, `../build/${name}.png`);

const PROTOCOL = "gryt";
const AUTO_START_ARG = "--gryt-autostart";
/* Nothing sets this any more. Kept so a 1.6.x client relaunching with it is
   recognised and ignored rather than carried forward. */
const LEGACY_UPDATE_ARG = "--gryt-update";

let pendingDeepLinkUrl: string | null = null;
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let closeToTray = true;

/* Null until the first window exists, since the only thing it does with an
   answer is send it to a renderer. */
let processWatcher: ProcessWatcher | null = null;

/** When the person allowed the process list to be read, or null. */
function readScanConsent(): string | null {
  const at = loadGlobalStore()["processScanConsent"];
  return typeof at === "string" && at ? at : null;
}

function processScanAllowed(): boolean {
  return readScanConsent() !== null;
}

/* ── Rich Presence (GRYT-1310) ───────────────────────────────────────── */

/** A sandboxed Mac App Store build has its own temp folder, where no game would look. */
const canHostRichPresence = !process.mas;
const gameIndex = createGameIndex(readGameList(curatedGames));
/* The bigger list from Gryt-chat/rich-presence: our own games.json still wins. */
const bundledGames = createGameLookup(readGamesFile(gamesSnapshot));
let downloadedGames = new Map<string, ListedGame>();

/** Overrides first, then whatever was last fetched from the repo, then the snapshot shipped with this build. */
/** Names people gave games that no list knows (GRYT-1638), kept on this device. */
function readLocalNames(value: unknown = loadGlobalStore()["richPresenceNames"]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [id, name] of Object.entries(value as Record<string, unknown>).slice(0, 500)) {
    if (/^\d{1,32}$/.test(id) && typeof name === "string" && name.trim()) out[id] = name.trim().slice(0, 64);
  }
  return out;
}

function nameForApp(appId: string): string | null {
  const own = readLocalNames()[appId];
  if (own) return own;
  return resolveGameName(
    { overrides: gameIndex.nameForApp, downloaded: downloadedGames, bundled: bundledGames },
    appId,
  );
}
let presenceSource: PresenceSource | null = null;
let presenceBoard: PresenceBoard | null = null;

/* ── Spotting known games by their program (GRYT-1636) ─────────────── */

let gameDetector: GameDetector | null = null;
let programIndex: ProgramIndex = { byProgram: new Map(), known: new Map() };

/** A detected key's name: ours for `app:` keys, the usual lookup for Discord ids. */
function detectedName(key: string): string | null {
  return programIndex.known.get(key)?.name ?? (key.startsWith("app:") ? null : nameForApp(key));
}

/* Games and apps from the detector, and cards addons set, go to the board together. */
let detectedShown: DetectedApp[] = [];
/** One card per addon that holds the `activity` permission (GRYT-1637). */
const addonCards = new Map<string, DetectedApp>();
const unknownApps = createUnknownAppQueue();

/** The one board every card goes through. An addon's card needs it even with Rich Presence off. */
function ensurePresenceBoard(): PresenceBoard {
  if (presenceBoard) return presenceBoard;
  const board = createPresenceBoard({
    // An id no list knows goes to the game list's daily job, so it has a name for everyone tomorrow.
    nameForApp: (appId) => {
      const name = nameForApp(appId);
      if (!name) unknownApps.note(appId);
      return name;
    },
    onChange: (card) => mainWindow?.webContents.send("rich-presence-changed", card),
  });
  board.setHidden(readHiddenApps().map((app) => app.id));
  presenceBoard = board;
  return board;
}

function pushDetected(): void {
  const cards = [...detectedShown, ...addonCards.values()];
  (cards.length ? ensurePresenceBoard() : presenceBoard)?.setDetected(cards);
}

const ADDON_CARD_TYPES = new Set(["playing", "listening", "watching", "using"]);
const cardLine = (value: unknown, max: number) =>
  typeof value === "string" ? [...value].map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c)).join("").trim().slice(0, max) || undefined : undefined;

/** An addon's card, off the renderer and so not trusted: bad fields are dropped, a bad card is none. */
function readAddonCard(addonId: string, raw: unknown): DetectedApp | null {
  const r = raw as Record<string, unknown> | null;
  const name = cardLine(r?.name, 64);
  if (!r || !name) return null;
  const since = typeof r.startedAt === "number" && Number.isFinite(r.startedAt) ? r.startedAt : Date.now();
  return {
    appId: `addon:${addonId.replace(/[^a-z0-9._-]/gi, "").slice(0, 40)}`,
    since,
    name,
    type: ADDON_CARD_TYPES.has(r.type as string) ? (r.type as DetectedApp["type"]) : "playing",
    details: cardLine(r.details, 128),
    state: cardLine(r.state, 128),
  };
}
/** Asked about and not answered yet. Kept until answered, even after the game closes. */
const pendingAsks = new Set<string>();

function detectionOn(): boolean {
  const at = loadGlobalStore()["gameDetection"];
  return typeof at === "string" && at.length > 0;
}

function detectAnswers(): Record<string, Answer> {
  return readAnswers(loadGlobalStore()["gameDetectAnswers"]);
}

function detectStatus() {
  const answers = detectAnswers();
  return {
    enabled: detectionOn(),
    answers: Object.entries(answers).map(([id, answer]) => ({ id, name: detectedName(id), answer })),
    pending: [...pendingAsks].map((id) => ({ id, name: detectedName(id) })),
  };
}

/** Needs Rich Presence on as well, since the card goes out through the same board. */
function startGameDetection(): void {
  if (gameDetector || !presenceBoard || !canListProcesses || !detectionOn()) return;
  const platform = process.platform as Platform;
  // Program names come with the game list; the snapshot shipped in the app has names only.
  void maybeRefreshGames({ userDataDir: app.getPath("userData") })
    .then((games) => {
      downloadedGames = games;
      programIndex = buildProgramIndex([...games.values()], platform, readGameList(curatedGames));
    })
    .catch((err: unknown) => console.error("game detection: game list failed", err));
  gameDetector = createGameDetector({
    list: listRunningExecutables,
    index: () => programIndex.byProgram,
    answers: detectAnswers,
    platform,
    reporting: () => {
      const live = presenceBoard?.liveAppIds() ?? new Set<string>();
      const out = new Set<string>();
      for (const [key, known] of programIndex.known) if (known.rpcIds.some((id) => live.has(id))) out.add(key);
      return out;
    },
    onAsk: (appId) => {
      if (pendingAsks.has(appId)) return;
      pendingAsks.add(appId);
      mainWindow?.webContents.send("game-detect-changed", detectStatus());
    },
    onChange: (shown) => {
      detectedShown = shown.map((app) => ({
        ...app,
        name: detectedName(app.appId),
        type: programIndex.known.get(app.appId)?.kind === "app" ? "using" : undefined,
      }));
      pushDetected();
    },
  });
  gameDetector.start();
}

function stopGameDetection(): void {
  gameDetector?.stop();
  gameDetector = null;
  detectedShown = [];
  pushDetected();
}
let rpcState: RpcHostState = "off";
let rpcHolder: Holder | null = null;
let rpcVia: PresenceVia | null = null;

/** What settings shows about the socket. The pid stays in the main process. */
function socketStatus() {
  return {
    state: rpcState,
    holder: rpcHolder ? { name: rpcHolder.name, isDiscord: rpcHolder.isDiscord } : null,
    helper: rpcVia === "helper",
  };
}

interface HiddenApp {
  id: string;
  name: string | null;
}

function readRichPresenceConsent(): string | null {
  const at = loadGlobalStore()["richPresenceConsent"];
  return typeof at === "string" && at ? at : null;
}

/** Off disk or from the renderer, so checked either way. */
function readHiddenApps(value: unknown = loadGlobalStore()["richPresenceHidden"]): HiddenApp[] {
  if (!Array.isArray(value)) return [];
  const out: HiddenApp[] = [];
  for (const entry of value.slice(0, 64)) {
    const record = entry as Record<string, unknown> | null;
    const id = typeof record?.id === "string" && /^\d{1,32}$/.test(record.id) ? record.id : "";
    if (!id || out.some((app) => app.id === id)) continue;
    const name = typeof record?.name === "string" ? record.name.slice(0, 64) : null;
    out.push({ id, name });
  }
  return out;
}

/** As early as the app can, since whichever of Gryt and Discord binds first gets the games. */
function startRichPresence(): void {
  if (!canHostRichPresence || presenceSource || !readRichPresenceConsent()) return;
  // Only while this is on, and never more than once a day (GRYT-1603).
  void maybeRefreshGames({ userDataDir: app.getPath("userData") })
    .then((index) => { downloadedGames = index; })
    .catch((err: unknown) => console.error("rich presence: game list refresh failed", err));
  const board = ensurePresenceBoard();
  // gryt-helper when it runs, since it got to the socket at login; the in-app socket otherwise.
  presenceSource = createPresenceSource({
    onActivity: (event) => board.update(event),
    onReset: () => board.reset(),
    onState: (state, holder, via) => {
      rpcState = state;
      rpcHolder = holder;
      rpcVia = via;
      if (state !== "holding") board.reset();
      board.note(`connection: ${state}${via ? ` via ${via}` : ""}${holder ? `, held by ${holder.name}` : ""}`);
      mainWindow?.webContents.send("rich-presence-state", socketStatus());
    },
    createHost: createRpcHost,
    connect: connectHelper,
    findHolder: () => findHolder(ipcPath(0, ipcDir())),
    // With the helper turned on, the socket is its job; the app only steps in if it never answers.
    waitForHelperMs: readHelperOptIn() ? 15_000 : 0,
  });
  void presenceSource.start();
  startGameDetection();
}

/** Turning it off stops a running helper as well, so nothing keeps the socket. */
async function stopRichPresence(): Promise<void> {
  const source = presenceSource;
  presenceSource = null;
  await source?.stopAll();
  stopGameDetection();
  presenceBoard?.reset();
  presenceBoard?.stop();
  presenceBoard = null;
  // An addon's card outlives Rich Presence being turned off.
  if (addonCards.size) pushDetected();
  rpcState = "off";
  rpcHolder = null;
  rpcVia = null;
  mainWindow?.webContents.send("rich-presence-state", socketStatus());
}

/* ── gryt-helper at login (GRYT-1605) ─────────────────────────────── */

function helperDeps(): StartupDeps {
  return {
    platform: process.platform,
    env: process.env,
    home: app.getPath("home"),
    resourcesPath: process.resourcesPath,
    isPackaged: app.isPackaged,
    devRoot: join(__dirname, ".."),
    mas: Boolean(process.mas),
    windowsStore: process.windowsStore === true,
    run: runQuietly,
    setLoginItem: (options) => app.setLoginItemSettings(options),
    getLoginItem: (options) => app.getLoginItemSettings(options),
    spawnDetached: spawnDetachedHelper,
  };
}

function readHelperOptIn(): string | null {
  const at = loadGlobalStore()["presenceHelper"];
  return typeof at === "string" && at ? at : null;
}

let helperNeedsApproval = false;
let helperError: string | null = null;

async function helperRunning(): Promise<boolean> {
  const link = await connectHelper({ onActivity: () => {}, onStatus: () => {}, onClose: () => {} });
  link?.close();
  return link !== null;
}

async function quitHelper(): Promise<void> {
  const link = await connectHelper({ onActivity: () => {}, onStatus: () => {}, onClose: () => {} });
  link?.quit();
}

async function presenceHelperStatus() {
  const deps = helperDeps();
  const offer = helperOffer(deps);
  return {
    offered: offer.offered,
    enabledAt: readHelperOptIn(),
    registered: offer.offered ? await isRegistered(deps).catch(() => false) : false,
    needsApproval: helperNeedsApproval,
    error: helperError,
  };
}

async function turnHelperOn(): Promise<void> {
  const deps = helperDeps();
  const offer = helperOffer(deps);
  if (!offer.offered || !readRichPresenceConsent()) return;
  helperError = null;
  try {
    helperNeedsApproval = (await registerHelper(deps, offer.binary)) === "needs-approval";
    setGlobalValue("presenceHelper", new Date().toISOString());
    await startHelperNow(deps, offer.binary, helperRunning);
  } catch (err) {
    helperError = err instanceof Error ? err.message : String(err);
    await unregisterHelper(deps).catch(() => {});
    setGlobalValue("presenceHelper", null);
  }
}

/** Removes the startup entry and stops the helper straight away. */
async function turnHelperOff(): Promise<void> {
  setGlobalValue("presenceHelper", null);
  helperNeedsApproval = false;
  helperError = null;
  await unregisterHelper(helperDeps()).catch(() => {});
  await quitHelper();
}

function syncHelperAtLaunch(): Promise<void> {
  return syncHelperStartup(helperDeps(), Boolean(readHelperOptIn() && readRichPresenceConsent()), helperRunning);
}

type VoiceState = {
  inVoice: boolean;
  muted: boolean;
  deafened: boolean;
  serverName: string | null;
};

let voiceState: VoiceState = {
  inVoice: false,
  muted: false,
  deafened: false,
  serverName: null,
};

let uiohookRunning = false;
let startHiddenOnLaunch = false;
let localServer: Server | null = null;
let localServerUrl: string | null = null;

// ── Global error handlers ────────────────────────────────────────────────

process.on("uncaughtException", (err) => {
  startupLog(`FATAL uncaughtException: ${err.stack ?? err.message}`);
  dialog.showErrorBox(
    "Gryt — Unexpected Error",
    `${err.message}\n\nThe app will now quit. Check gryt-startup.log in the app data folder for details.`
  );
  app.exit(1);
});

process.on("unhandledRejection", (reason) => {
  const msg =
    reason instanceof Error ? reason.stack ?? reason.message : String(reason);

  startupLog(`unhandledRejection: ${msg}`);

  if (!mainWindow) {
    const short = reason instanceof Error ? reason.message : String(reason);
    dialog.showErrorBox(
      "Gryt — Startup Error",
      `${short}\n\nThe app will now quit. Check gryt-startup.log in the app data folder for details.`
    );
    app.exit(1);
  }
});

// Windows drops toasts from an app whose ID doesn't match its Start menu shortcut,
// which the installer creates with the appId. The Store build gets its ID from the package.
if (process.platform === "win32" && !process.windowsStore) {
  app.setAppUserModelId("com.gryt.chat");
  if (app.isPackaged) {
    const fixed = fixTaskbarPins(app.getPath("appData"), process.execPath, "com.gryt.chat", {
      read: (path) => shell.readShortcutLink(path),
      update: (path, appUserModelId) => shell.writeShortcutLink(path, "update", { ...shell.readShortcutLink(path), appUserModelId }),
    });
    if (fixed.length) startupLog(`Taskbar: gave ${fixed.length} pin(s) the app ID`);
  }
}

// ── Deep link protocol ───────────────────────────────────────────────────

if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [
      resolve(process.argv[1]),
    ]);
  }
} else if (process.platform === "linux" && process.env.APPIMAGE) {
  // Electron points xdg-mime at a .desktop file inside the mounted AppImage, so
  // the query comes back empty and the browser cannot hand back the sign-in.
  ensureLinuxAppImageProtocolHandler(process.env.APPIMAGE);
  app.setAsDefaultProtocolClient(PROTOCOL, process.env.APPIMAGE);
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}

// A cold protocol launch on Linux and Windows delivers the URL in argv, so it is
// captured here for the pending-link flush after the window loads.
if (process.platform !== "darwin") {
  const argvDeepLink = process.argv.find((arg) =>
    arg.startsWith(`${PROTOCOL}://`)
  );
  if (argvDeepLink) pendingDeepLinkUrl = argvDeepLink;
}

/** True unless the AppImage moved from the path its `gryt://` handler names.
    The offer to fix it is only made when it can be honoured. */
async function warnIfAppImageMoved(): Promise<boolean> {
  const state = appImageState(process.env.APPIMAGE);
  if (state.kind === "not-applicable" || state.kind === "present") return true;

  const parent = mainWindow ?? undefined;
  const showBox = (options: MessageBoxOptions) => (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options));

  if (state.kind === "trashed") {
    const { response } = await showBox({
      type: "warning",
      title: "Gryt is in the Trash",
      message: "Gryt is running from the Trash.",
      detail:
        "An AppImage is the app itself rather than an installer, so deleting it " +
        "leaves nothing to come back to. Signing in opens your browser, and the " +
        "browser hands you back to Gryt — which it cannot do from here.\n\n" +
        `Gryt can move itself to ${APPS_DIR} and carry on.`,
      buttons: ["Move Gryt and continue", "Sign in anyway", "Cancel"],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });

    if (response === 2) return false;
    if (response === 1) return true;

    try {
      const restored = restoreFromTrash(state);
      /* Re-register against the new path straight away, so the handler is
         right before the browser is ever opened rather than on next launch. */
      ensureLinuxAppImageProtocolHandler(restored);
      startupLog(`Recovered AppImage from Trash to ${restored}`);

      await showBox({
        type: "info",
        title: "Gryt moved",
        message: `Gryt now lives in ${APPS_DIR}.`,
        detail:
          "Sign-in will work from here on. This copy is still the one that was " +
          "in the Trash, so launch Gryt from its new home next time rather than " +
          "from wherever you started it.",
        buttons: ["Sign in"],
        noLink: true,
      });
      return true;
    } catch (error) {
      startupLog(`Could not recover AppImage: ${error}`);
      await showBox({
        type: "error",
        title: "Could not move Gryt",
        message: "Gryt could not move itself out of the Trash.",
        detail:
          `Move ${state.trashedAt} to ${APPS_DIR} yourself, then start Gryt from ` +
          "there. Sign-in will work once it is running from a permanent home.",
        buttons: ["OK"],
        noLink: true,
      });
      return false;
    }
  }

  /* Gone, and not in the Trash. There is nothing to put back — say what is
     wrong and what fixes it, rather than offering a button that cannot work. */
  const { response } = await showBox({
    type: "warning",
    title: "Gryt has moved",
    message: "Gryt is not where it was when it started.",
    detail:
      `It was launched from ${state.path}, which is no longer there. An AppImage ` +
      "is the app itself rather than an installer, so moving or deleting it " +
      "breaks the link your browser uses to hand sign-in back.\n\n" +
      `Put the AppImage somewhere permanent — ${APPS_DIR} is a good home — and ` +
      "start Gryt from there.",
    buttons: ["Sign in anyway", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });

  return response === 0;
}

/** An AppImage was never installed, so nothing told xdg-mime about the scheme.
    Rewritten each run, so it follows a move. */
function ensureLinuxAppImageProtocolHandler(appImagePath: string): void {
  try {
    const home = app.getPath("home");
    const appsDir = join(home, ".local", "share", "applications");
    mkdirSync(appsDir, { recursive: true });

    // resourcesPath is inside the mount and changes every launch, so the icon is
    // copied somewhere stable. Cosmetic; a failure falls back to a theme name.
    let icon = "gryt-chat";
    try {
      const stableIcon = join(home, ".local", "share", "icons", "gryt-chat.png");
      mkdirSync(dirname(stableIcon), { recursive: true });
      copyFileSync(join(process.resourcesPath, "icon.png"), stableIcon);
      icon = stableIcon;
    } catch {
      // Leave `icon` as the theme name.
    }

    // %U passes the gryt:// URL through as an argument on launch.
    const entry =
      [
        "[Desktop Entry]",
        "Type=Application",
        "Name=Gryt Chat",
        `Exec=${appImagePath} %U`,
        `Icon=${icon}`,
        "Terminal=false",
        "Categories=Network;",
        "MimeType=x-scheme-handler/gryt;",
        // Handler-only: the AppImage has its own launcher entry, so keep this
        // one out of the app menu rather than showing a second "Gryt Chat".
        "NoDisplay=true",
      ].join("\n") + "\n";

    const desktopFile = join(appsDir, "gryt-chat.desktop");
    if (!existsSync(desktopFile) || readFileSync(desktopFile, "utf8") !== entry) {
      writeFileSync(desktopFile, entry);
    }

    /* execFile, not a shell, so a spaced path is never word-split. Best-effort,
       but the outcome is logged: a broken `xdg-mime` was silent before. */
    execFile("update-desktop-database", [appsDir], (error) => {
      if (error) startupLog(`update-desktop-database did not run: ${error.message}`);
    });

    execFile(
      "xdg-mime",
      ["default", "gryt-chat.desktop", "x-scheme-handler/gryt"],
      (error) => {
        /* This one is the association: without it the browser has nowhere to
           hand the sign-in callback. */
        if (error) {
          startupLog(`xdg-mime failed, so gryt:// is not associated: ${error.message}`);
        } else {
          startupLog(`Registered gryt:// handler at ${desktopFile}`);
        }
      }
    );

    /* Not "Registered": logged here it runs before either command returns, so
       the one artefact somebody reads was the thing lying to them. */
    startupLog(`Wrote gryt:// desktop entry at ${desktopFile}`);
  } catch (error) {
    startupLog(`Could not register gryt:// handler: ${error}`);
  }
}

/** gryt://card?<style> or gryt://owl?worn=<look>, from the card builder or the owl designer. Only plain, short values pass. */
function parseLookLink(url: string): { card?: string; owl?: string } | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "card") {
      const query = parsed.search.replace(/^\?/, "");
      return query.length > 0 && query.length <= 600 && /^[A-Za-z0-9=&%._-]+$/.test(query) ? { card: query } : null;
    }
    const worn = parsed.searchParams.get("worn") ?? "";
    return /^[A-Za-z0-9_-]{1,200}$/.test(worn) ? { owl: worn } : null;
  } catch {
    return null;
  }
}

function handleDeepLink(url: string): void {
  if (!url.startsWith(`${PROTOCOL}://`)) return;

  if (mainWindow) {
    if (url.startsWith(`${PROTOCOL}://invite`)) {
      const parsed = new URL(url);
      const host = parsed.searchParams.get("host") || "";
      const code = parsed.searchParams.get("code") || "";
      const welcome = parsed.searchParams.get("welcome") === "1";

      // No code is still an invite: a server anyone can join is shared by its address alone.
      if (host) {
        mainWindow.webContents.send("deep-link-invite", { host, code, welcome });
      }
    } else if (url.startsWith(`${PROTOCOL}://card`) || url.startsWith(`${PROTOCOL}://owl`)) {
      const look = parseLookLink(url);
      if (look) mainWindow.webContents.send("deep-link-look", look);
    } else {
      mainWindow.webContents.send("auth-callback", url);
    }

    if (!mainWindow.isVisible()) mainWindow.show();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  } else {
    pendingDeepLinkUrl = url;
  }
}

// ── Persistent config (userData/gryt-config.json) ───────────────────────

const configPath = join(app.getPath("userData"), "gryt-config.json");

initUserStore(app.getPath("userData"));
initGlobalStore(app.getPath("userData"));
initAddonManager(app.getPath("userData"));

function readConfig(): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(configPath, "utf8"));
  } catch {
    return {};
  }
}

function writeConfig(patch: Record<string, unknown>) {
  const config = { ...readConfig(), ...patch };
  writeFileSync(configPath, JSON.stringify(config, null, 2));
}

function readBoolConfig(key: string, defaultValue: boolean): boolean {
  const v = readConfig()[key];
  return typeof v === "boolean" ? v : defaultValue;
}

// ── Auto-updater config ─────────────────────────────────────────────────

/** The migration installer renames the old install aside. Reaching this means
    the replacement started, so the copy is no longer needed. */
function cleanupLegacyWindowsInstallBackup(): void {
  if (process.platform !== "win32" || !app.isPackaged) return;

  const installDir = dirname(process.execPath);
  const backupDir = `${installDir}.old`;
  const previousBackupDir = `${installDir}.old.previous`;

  try {
    if (existsSync(backupDir)) {
      startupLog(`Windows migration: removing rollback backup ${backupDir}`);
      rmSync(backupDir, {
        recursive: true,
        force: true,
      });
    }

    if (existsSync(previousBackupDir)) {
      startupLog(
        `Windows migration: removing previous rollback backup ${previousBackupDir}`
      );
      rmSync(previousBackupDir, {
        recursive: true,
        force: true,
      });
    }
  } catch (err) {
    startupLog(
      `Windows migration cleanup failed: ${
        err instanceof Error ? err.stack ?? err.message : String(err)
      }`
    );
  }
}

/** The pending download lives in sessionData; the old installer and its blockmap stay where the
    installer puts them, or every update downloads in full (GRYT-1496). */
class SplitUpdateCache extends DownloadedUpdateHelper {
  private readonly pendingDir: string;

  constructor(cacheDir: string, pendingDir: string) {
    super(cacheDir);
    this.pendingDir = pendingDir;
  }

  override get cacheDirForPendingUpdate(): string {
    return this.pendingDir;
  }
}

/** Where the installer copies itself, from the name electron-builder wrote into app-update.yml. */
function updaterCacheDir(): string | null {
  try {
    const yml = readFileSync(join(process.resourcesPath, "app-update.yml"), "utf8");
    const name = yml.match(/^updaterCacheDirName:\s*(.+)$/m)?.[1]?.trim();
    const base = process.env.LOCALAPPDATA;
    return name && base ? join(base, name) : null;
  } catch {
    return null;
  }
}

/** electron-updater stages into a directory antivirus and disk cleaners empty,
    and a failed checksum there downloads every release and installs none. */
class WindowsUpdater extends NsisUpdater {
  protected override downloadedUpdateHelper: DownloadedUpdateHelper = new SplitUpdateCache(
    updaterCacheDir() ?? app.getPath("sessionData"),
    join(app.getPath("sessionData"), "pending"),
  );

  /** Both routes in, a restart and an install on quit, so a launch meanwhile can see it. */
  protected override doInstall(options: InstallOptions): boolean {
    const installer = this.installerPath;
    if (installer) {
      try {
        writeInstallMarker(app.getPath("userData"), {
          version: updates.ready() ?? "",
          installer,
          reopens: options.isForceRunAfter,
          at: Date.now(),
        });
      } catch (err) {
        startupLog(`Update: could not write the install marker: ${String(err)}`);
      }
    }
    return super.doInstall(options);
  }
}

const autoUpdater =
  process.platform === "win32" ? new WindowsUpdater() : defaultAutoUpdater;

/** `process.windowsStore` is the only thing telling MSIX from NSIS, and the NSIS
    updater installs a second, unpackaged Gryt beside the packaged one. */
const updatesAreManagedByWindows = process.windowsStore === true;

/** The Mac App Store installs its own updates, and its Electron has no Squirrel to install with. */
const updatesComeFromTheAppStore = process.mas === true;

const updatesComeFromAStore = updatesAreManagedByWindows || updatesComeFromTheAppStore;

// Which install this is, since a Store copy and an installer copy share this log file.
startupLog(`Started ${app.getVersion()} from ${process.execPath}${updatesComeFromAStore ? `, installed from ${process.mas ? "the Mac App Store" : "the MSIX package"}` : ""}`);

/** For the log, which is where somebody looks when a check did nothing. */
const STORE_PACKAGE = updatesComeFromTheAppStore ? "the Mac App Store" : "the MSIX package";

/** For the panel, which needs a name a person recognizes rather than a package format. */
const STORE_NAME = updatesComeFromTheAppStore ? "the Mac App Store" : "the Microsoft Store";

autoUpdater.logger = {
  info: (m: unknown) => startupLog(`Update: ${String(m)}`),
  warn: (m: unknown) => startupLog(`Update WARN: ${String(m)}`),
  error: (m: unknown) => startupLog(`Update ERROR: ${String(m)}`),
  // Not the blockmap's per-block lines: one differential download filled the 50 KB log alone.
  debug: (m: unknown) => {
    if (!String(m).includes("duplicated in blockmap")) startupLog(`Update debug: ${String(m)}`);
  },
};

/* Always on. electron-updater reads it only after the `update-available` handlers have run, so it
   can't be flipped per check (GRYT-1218). A check that shouldn't download stops before the updater. */
autoUpdater.autoDownload = true;

// On for Windows too now that installer.nsh moves the old install aside: while
// it was off the PowerShell helper was the only route, and it did not parse.
autoUpdater.autoInstallOnAppQuit = !updatesComeFromAStore;

/** Read from the file Settings writes, at every check. Off, a check still says a
    release is out, and nothing downloads until somebody presses the button. */
function automaticUpdatesOn(): boolean {
  return readBoolConfig("autoUpdate", true);
}

/* Kept so it can be put back: a download somebody asked for swaps in an always-true
   one, or a machine id outside the slice hides the release. */
const defaultRolloutCheck = autoUpdater.isUserWithinRollout;

/** Only a `beta` identifier means beta, or `-rc.1` puts somebody on the channel
    silently. The variant lives in the update channel, not in the version. */
function isOnBetaChannel(): boolean {
  // The stores only carry stable releases, so a beta setting left from an earlier install would offer one they can't install.
  if (updatesComeFromAStore) return false;
  const identifiers = semver.prerelease(app.getVersion()) ?? [];
  return readBoolConfig("betaChannel", identifiers.includes("beta"));
}

/** Read off disk, because the missing `embedded-server.tar.gz` is what differs.
    check-extra-resources.ts catches a full build that lost it. */
function isSlimInstall(): boolean {
  if (!app.isPackaged) return false;
  // The Mac App Store build ships the runtime unpacked instead of the archive.
  const runtime = process.mas ? "embedded-server" : "embedded-server.tar.gz";
  return !existsSync(join(process.resourcesPath, runtime));
}

/** Defaults to what was installed, so a first launch changes nothing. */
function prefersSlim(): boolean {
  return readBoolConfig("slimVariant", isSlimInstall());
}

/** Both variants share a release, so separate channel files stop a slim install
    downloading the full installer. Beta picks the release; this picks the file. */
function updateChannel(): string {
  return prefersSlim() ? "slim" : "latest";
}

autoUpdater.allowPrerelease = isOnBetaChannel();
autoUpdater.channel = updateChannel();

/** Derived, so it clears itself once the installer has run. */
function variantSwitchPending(): boolean {
  return app.isPackaged && prefersSlim() !== isSlimInstall();
}

/** electron-updater returns false on `eq(latest, current)` before it looks at
    the channel, so a variant switch is invisible without this. */
function applyVariantSwitchSpoof(): void {
  // electron-updater types currentVersion as read-only; the dev build sets it on purpose.
  // eslint-disable-next-line no-restricted-syntax
  (autoUpdater as unknown as { currentVersion: semver.SemVer }).currentVersion =
    new semver.SemVer(variantSwitchPending() ? "0.0.0" : app.getVersion());
}

applyVariantSwitchSpoof();

autoUpdater.allowDowngrade = true;

// Do not overwrite autoUpdater.logger with console: the persistent startup log
// above is what lets update failures survive a restart.

closeToTray = (readConfig().closeToTray ?? true) as boolean;

const hardwareAcceleration = readBoolConfig("hardwareAcceleration", true);

if (!hardwareAcceleration) {
  app.disableHardwareAcceleration();
}

/* Off on macOS until asked for (GRYT-1659): the Windows installer turns it on, and nothing on a Mac ever did.
   Never in dev: it would register the bare electron.exe, which opens Electron's default window at sign-in. */
const canOpenAtLogin =
  app.isPackaged && (process.platform === "win32" || (process.platform === "darwin" && !process.mas));
let startWithWindows = canOpenAtLogin ? readBoolConfig("startWithWindows", process.platform === "win32") : false;

let startMinimizedOnLogin = readBoolConfig("startMinimizedOnLogin", false);

function applyStartWithWindowsSetting(enabled: boolean) {
  if (!canOpenAtLogin) return;

  try {
    // Electron 40 writes the Run value's path unquoted, and "Gryt Chat.exe" has a space in it.
    app.setLoginItemSettings(
      process.platform === "win32"
        ? { openAtLogin: enabled, path: `"${process.execPath}"`, args: [AUTO_START_ARG] }
        : { openAtLogin: enabled },
    );
  } catch {
    // Best-effort: some environments (portable/dev) may not support this.
  }
}

/** The installer keeps its window up until this Gryt's is showing, and it watches the marker. */
let installerWaitsForWindow =
  process.platform === "win32" && process.argv.includes(UPDATED_ARG);

/* No setAlwaysOnTop: it cleared the splash window, which is gone, and it is
   the part that lands on top of a fullscreen game (GRYT-1105). */
function showMain(): void {
  if (!mainWindow) return;

  mainWindow.show();
  mainWindow.focus();

  if (installerWaitsForWindow) {
    installerWaitsForWindow = false;
    try {
      clearInstallMarker(app.getPath("userData"));
    } catch (err) {
      startupLog(`Update: could not clear the install marker: ${String(err)}`);
    }
  }
}

function sendToMain(status: string, info?: Record<string, unknown>) {
  mainWindow?.webContents.send("update-status", {
    status,
    ...info,
  });
}

// ── Background update listeners ─────────────────────────────────────────

function isReleaseNotReadyYet(err: Error): boolean {
  const msg = err.message;

  return (
    msg.includes("status 404") ||
    msg.includes("HttpError: 404") ||
    msg.includes("latest.yml") ||
    msg.includes("latest-linux.yml") ||
    msg.includes("latest-mac.yml")
  );
}

const UPDATE_OWNER = "Gryt-chat";
const UPDATE_REPO = "gryt";

type GhAsset = {
  name: string;
  size: number;
  browser_download_url: string;
};

type GhRelease = {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: GhAsset[];
};

function channelYmlName(): string {
  // Same name electron-updater derives from autoUpdater.channel, spelled out
  // here because this code reads the file before the updater does.
  const channel = updateChannel();
  if (process.platform === "darwin") return `${channel}-mac.yml`;
  if (process.platform === "win32") return `${channel}.yml`;
  return `${channel}-linux.yml`;
}

/** Hands back every status, so a caller can read why GitHub said no. */
function requestWithTimeout(
  url: string,
  ms = 8000,
  headers: Record<string, string> = {}
): Promise<Response> {
  return fetch(url, {
    signal: AbortSignal.timeout(ms),
    headers: {
      "User-Agent": `Gryt/${app.getVersion()}`,
      ...headers,
    },
  });
}

async function fetchWithTimeout(
  url: string,
  ms = 8000,
  headers: Record<string, string> = {}
): Promise<Response | null> {
  try {
    const res = await requestWithTimeout(url, ms, headers);

    return res.ok ? res : null;
  } catch {
    return null;
  }
}

/** A release the updater could be pointed at. */
type ReleaseRef = {
  tag: string;
  version: string;
};

function releaseDownloadBase(tag: string): string {
  return `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases/download/${tag}`;
}

/** `path:` is the name electron-updater asks for, and nothing else in the yml
    names it: the three platforms spell it three different ways. */
function installerFileName(yml: string): string | null {
  const named = yml.match(/^path:\s*(.+)$/m);
  if (!named) return null;

  return named[1]
    .trim()
    .replace(/^["']|["']$/g, "");
}

/** Three runners upload over minutes, so a yml without its zip is a real state.
    One byte off the asset host proves the exact URL, for free. */
async function releaseAssetsReady(tag: string): Promise<boolean> {
  const base = releaseDownloadBase(tag);

  const ymlRes = await fetchWithTimeout(
    `${base}/${channelYmlName()}`
  );

  if (!ymlRes) return false;

  let file: string | null;
  try {
    file = installerFileName(await ymlRes.text());
  } catch {
    return false;
  }

  if (!file) return false;

  const asset = await fetchWithTimeout(
    `${base}/${encodeURIComponent(file)}`,
    8000,
    { Range: "bytes=0-0" }
  );

  if (!asset) return false;

  /* One byte was the whole question. Without this the response body stays open
     and the socket sits there until the timeout. */
  void asset.body?.cancel();

  return true;
}

async function releaseIsInstallable(
  release: GhRelease
): Promise<boolean> {
  const yml = release.assets.find(
    (asset) => asset.name === channelYmlName() && asset.size > 0
  );

  if (!yml) return false;

  const res = await fetchWithTimeout(yml.browser_download_url);
  if (!res) return false;

  const file = installerFileName(await res.text());
  if (!file) return false;

  return release.assets.some(
    (asset) => asset.name === file && asset.size > 0
  );
}

/** GitHub's asset host answers 501 to a multi-range request, and pinning the
    feed moves us to `generic`, which turns them on. */
const FEED_SUPPORTS_MULTI_RANGE = false;

/** Only `pinned` may go on to a check. Unpinned, the updater uses the github provider,
    which on the beta channel finds no release at all (GRYT-1050, GRYT-1170). */
type FeedPinResult =
  | { kind: "pinned"; release: ReleaseRef }
  | { kind: "nothing-to-install" }
  | ReleaseLookupFailed;

async function pinFeedToNewestCompleteRelease(): Promise<FeedPinResult> {
  const choice = await findFeedRelease<GhRelease>(
    () =>
      requestWithTimeout(
        `https://api.github.com/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases?per_page=20`
      ),
    {
      current: app.getVersion(),
      wantPrerelease: isOnBetaChannel(),
      variantSwitchPending: variantSwitchPending(),
      isInstallable: releaseIsInstallable,
    }
  );

  if (choice.kind === "lookup-failed") {
    const status = choice.status ? `HTTP ${choice.status}` : "no response";
    const reset = choice.retryAt
      ? `, resets ${new Date(choice.retryAt).toISOString()}`
      : "";

    startupLog(`Update: release list unavailable (${status}${reset})`);
    return choice;
  }

  for (const version of "skipped" in choice ? choice.skipped : []) {
    startupLog(`Update: skipping ${version}, assets incomplete`);
  }

  if (choice.kind !== "pinned") {
    startupLog(`Update: no feed pinned (${choice.kind})`);
    return { kind: "nothing-to-install" };
  }

  autoUpdater.setFeedURL({
    provider: "generic",
    url: releaseDownloadBase(choice.release.tag_name),
    useMultipleRangeRequest: FEED_SUPPORTS_MULTI_RANGE,
  });

  startupLog(`Update: feed pinned to ${choice.release.tag_name}`);
  return {
    kind: "pinned",
    release: { tag: choice.release.tag_name, version: choice.version },
  };
}

/** A throw from the pin is an asset probe failing partway, which is GitHub not answering too. */
function pinFailed(err: unknown): FeedPinResult {
  logUpdateFailure(
    "Update feed pin failed",
    err instanceof Error ? err : undefined
  );

  return { kind: "lookup-failed" };
}

let lastUpdateFailure = {
  message: "",
  at: 0,
};

function logUpdateFailure(
  context: string,
  err?: Error
): void {
  const message = err
    ? err.stack || err.message
    : "unknown";

  const now = Date.now();

  if (
    message === lastUpdateFailure.message &&
    now - lastUpdateFailure.at < 10_000
  ) {
    return;
  }

  lastUpdateFailure = {
    message,
    at: now,
  };

  startupLog(`${context}: ${message}`);
}

function friendlyUpdateError(err: Error): string {
  const msg = err.message;

  if (
    msg.includes("status 404") ||
    msg.includes("HttpError: 404")
  ) {
    return "The update file was not found. A new release may not have all artifacts uploaded yet — try again in a few minutes.";
  }

  if (
    msg.includes("latest.yml") ||
    msg.includes("latest-linux.yml") ||
    msg.includes("latest-mac.yml")
  ) {
    return "No update available for this channel yet. The release may still be building — try again in a few minutes.";
  }

  if (
    msg.includes("HttpError: 429") ||
    msg.toLowerCase().includes("rate limit")
  ) {
    return "GitHub is rate limiting this machine, so the update could not be fetched. It clears on its own, so try again in a few minutes.";
  }

  if (
    msg.includes("ERR_HTTP2_SERVER_REFUSED_STREAM") ||
    msg.includes("ERR_HTTP2_PROTOCOL_ERROR") ||
    msg.includes("ERR_CONNECTION_CLOSED") ||
    msg.includes("ERR_CONNECTION_RESET") ||
    msg.includes("ERR_EMPTY_RESPONSE")
  ) {
    return "The update could not be fetched. The connection to GitHub closed before it finished. This is usually temporary, so try again in a few minutes.";
  }

  if (
    msg.includes("net::ERR_") ||
    msg.includes("ENOTFOUND") ||
    msg.includes("ETIMEDOUT")
  ) {
    return "Could not reach the update server. Check your internet connection and try again.";
  }

  if (
    msg.includes("HttpError: 403") ||
    msg.includes("HttpError: 401")
  ) {
    return "Access denied while checking for updates. The release may be private or your token has expired.";
  }

  if (msg.includes("sha512 checksum mismatch")) {
    return "Downloaded update failed integrity check. Try checking for updates again.";
  }

  return msg;
}

/** Affordable at any interval, since this spends no API quota. An hour was long
    enough to miss a release while looking straight at the app. */
const UPDATE_CHECK_INTERVAL_MS = 10 * 60 * 1000;

/** Waking and focusing happen far more often than a release does. Stay below
    `UPDATE_CHECK_INTERVAL_MS`, or the timer cancels its own tick. */
const UPDATE_CHECK_FLOOR_MS = 5 * 60 * 1000;

/* Launch used to check before showing anything, which is what made starting
   Gryt on Windows take minutes. */
const LAUNCH_UPDATE_CHECK_DELAY_MS = 10 * 1000;

/** How long a pressed install waits to hear whether a newer release is out. Past it,
    what is downloaded installs, as it did before anything looked. */
const INSTALL_LOOKUP_TIMEOUT_MS = 5 * 1000;

/** Time for the toast to say it is installing: the installer takes the window with it. */
const INSTALL_PAINT_DELAY_MS = 300;

let updateCheckTimer: NodeJS.Timeout | null = null;
let lastUpdateCheckAt = 0;

/** The version already announced, so one release is toasted once per run. */
let announcedVersion: string | null = null;

/** What is downloading or downloaded, and which release an install lands on. */
const updates = createPendingUpdate({
  startDownload: downloadRelease,
  findNewer: (floor) => newestReleaseWithoutApi(floor),
  install: () => {
    sendToMain("installing", { version: updates.ready() ?? undefined });
    setTimeout(installDownloadedUpdate, INSTALL_PAINT_DELAY_MS);
  },
  automatic: automaticUpdatesOn,
  report: (release) => reportRelease(release.version),
  waitForStaging:
    process.platform === "darwin" && autoUpdater.autoInstallOnAppQuit,
  lookupTimeoutMs: INSTALL_LOOKUP_TIMEOUT_MS,
  log: startupLog,
});

/** `releases.atom`, not the API, which is 60 an hour per address. The feed lists
    drafts, so the asset check below is not optional. */
async function newestReleaseWithoutApi(
  floor = app.getVersion()
): Promise<ReleaseRef | null> {
  const res = await fetchWithTimeout(
    `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases.atom`
  );

  if (!res) return null;

  let feed: string;
  try {
    feed = await res.text();
  } catch {
    return null;
  }

  /* The entry title is the release *name*, which is free text and on a draft is
     not the tag. The link is the tag, always. */
  const tags = [
    ...feed.matchAll(/\/releases\/tag\/([^"'<>\s]+)/g),
  ].map((match) => match[1]);

  const candidates = newerReleaseTags(tags, {
    floor,
    wantPrerelease: isOnBetaChannel(),
  });

  for (const { tag, version } of candidates) {
    /* fetchWithTimeout returns null on any non-2xx, so a draft's 404 lands
       here and the loop moves on to the release below it. */
    if (await releaseAssetsReady(tag)) {
      return { tag, version };
    }

    startupLog(
      `Update: skipping ${version}, assets incomplete`
    );
  }

  return null;
}

/** A release that's out and not downloading. The toast offers the download and Settings says
    it's there. `reannounce` says this was asked for, so it redraws a toast that was dismissed. */
function reportRelease(version: string, reannounce = false): void {
  announcedVersion = version;

  sendToMain("announced", {
    version,
    from: app.getVersion(),
    autoDownload: false,
    reannounce,
  });

  sendToMain("available", { version });
}

/** Puts the toast back for a version. A release that's only reported keeps its download
    button, since announcing it as a download would draw a bar that never moves. */
function announceRelease(version?: string): void {
  if (!version) return;

  const held = updates.held();

  if (held?.version !== version) {
    reportRelease(version, true);
    return;
  }

  announcedVersion = version;

  sendToMain("announced", {
    version,
    from: app.getVersion(),
    autoDownload: true,
    reannounce: true,
    installWhenReady: held.installWhenReady,
  });

  /* Two messages rather than a field: the renderer already turns `downloaded`
     into the restart prompt, and one route cannot drift. */
  if (updates.ready() === version) {
    sendToMain(updates.installPending() ? "installing" : "downloaded", {
      version,
    });
  }
}

function checkForUpdatesInBackground(
  reason: string,
  force = false
): void {
  /* A store package, where there is nothing useful to do. Logged rather than dropped:
     a check reporting nothing is the same shape as a broken one. */
  if (updatesComeFromAStore) {
    // The Microsoft Store build still says a release is out; the Store installs it.
    if (updatesAreManagedByWindows) return announceStoreRelease(reason, force);
    startupLog(`Update: skipped (${reason}) — installed from ${STORE_PACKAGE}`);
    /* A press, so the panel gets an answer instead of sitting on "Checking...". */
    if (force) {
      sendToMain("store-managed", { message: `${STORE_NAME} keeps this version up to date.` });
    }
    return;
  }

  /* An install button was pressed, and that press is already looking again. */
  if (updates.installPending()) return;

  /* A pressed button goes through regardless: sharing this floor with the launch
     check made Check for Updates do nothing for the first fifteen minutes. */
  if (!force && Date.now() - lastUpdateCheckAt < UPDATE_CHECK_FLOOR_MS) return;

  lastUpdateCheckAt = Date.now();

  /* The probe never touches Squirrel. Only a release newer than the one held reaches
     the updater, and a check that ends in a download is one Squirrel.Mac copes with. */
  const held = updates.held();

  void newestReleaseWithoutApi(held?.version)
    .then((release) => {
      if (!release) {
        if (!force) return;

        /* Somebody asked, so say so. Silence is the same shape as a broken
           button. */
        if (held?.downloaded) {
          announceRelease(held.version);
        } else if (held) {
          sendToMain("downloading", { version: held.version });
        } else {
          sendToMain("up-to-date", {
            version: app.getVersion(),
          });
        }
        return;
      }

      if (release.version === announcedVersion) {
        if (force) announceRelease(release.version);
        return;
      }

      startupLog(
        `Update: ${release.version} available (background check, ${reason})`
      );

      /* With automatic updates off it is reported, and the toast's button calls
         `download-update`, which is this release with the rollout bypassed. */
      offerRelease(release, { announce: true });
    })
    .catch((err) => {
      logUpdateFailure(
        "Background update check failed",
        err instanceof Error ? err : undefined
      );
    });
}

/** The version a Microsoft Store build last announced, so a reload can show it again. */
let storeAnnouncedVersion: string | null = null;

/** The Microsoft Store installs updates, so a newer release is only announced, with a
    button to the Store instead of a download (GRYT-1763). */
function announceStoreRelease(reason: string, force: boolean): void {
  if (!force && Date.now() - lastUpdateCheckAt < UPDATE_CHECK_FLOOR_MS) return;
  lastUpdateCheckAt = Date.now();

  void newestReleaseWithoutApi()
    .then((release) => {
      if (!release) {
        if (force) sendToMain("store-managed", { message: `${STORE_NAME} keeps this version up to date.` });
        return;
      }
      startupLog(`Update: ${release.version} is out, announced for ${STORE_PACKAGE} (${reason})`);
      storeAnnouncedVersion = release.version;
      sendToMain("announced", { version: release.version, from: app.getVersion(), storeManaged: true, reannounce: force });
    })
    .catch((err) => {
      logUpdateFailure("Store update check failed", err instanceof Error ? err : undefined);
    });
}

/** Every check hands what it found here, and `updates.offer` decides whether it downloads.
    A newer release replaces what is held, cancelling a download still running. */
function offerRelease(
  release: ReleaseRef,
  options: DownloadOptions = {}
): void {
  if (updatesComeFromAStore) {
    startupLog(`Update: not downloading — installed from ${STORE_PACKAGE}`);
    if (options.asked) {
      sendToMain("store-managed", { message: `${STORE_NAME} keeps this version up to date.` });
    }
    return;
  }

  if (updates.offer(release, options) === "ignored") {
    startupLog(
      `Update: kept ${updates.held()?.version ?? "the install"} over ${release.version}`
    );
  }
}

/** Pinned to the verified tag, since the provider hands back releases that are
    halfway up. Only `updates` calls this, once it has decided to download. */
function downloadRelease(
  release: ReleaseRef,
  { bypassRollout = false }: DownloadOptions
): Promise<UpdateCheck> {
  autoUpdater.setFeedURL({
    provider: "generic",
    url: releaseDownloadBase(release.tag),
    useMultipleRangeRequest: FEED_SUPPORTS_MULTI_RANGE,
  });

  autoUpdater.isUserWithinRollout = bypassRollout
    ? () => true
    : defaultRolloutCheck;

  const check = autoUpdater.checkForUpdates();

  check.catch((err) => {
    logUpdateFailure(
      "Background update download failed",
      err instanceof Error ? err : undefined
    );
  });

  return check;
}

/** Called once from `initBackgroundUpdater`, the one place both non-dev launch
    paths pass through and dev passes through neither. */
function startPeriodicUpdateChecks(launchAlreadyChecked: boolean): void {
  if (updateCheckTimer) return;

  /* Only when launch really did check: seeding otherwise makes the floor swallow
     the launch check that replaces it, leaving the first look an hour away. */
  if (launchAlreadyChecked) lastUpdateCheckAt = Date.now();

  updateCheckTimer = setInterval(
    () => checkForUpdatesInBackground("interval"),
    UPDATE_CHECK_INTERVAL_MS
  );
  updateCheckTimer.unref();

  powerMonitor.on("resume", () =>
    checkForUpdatesInBackground("resume")
  );

  if (!updatesComeFromAStore) app.on("before-quit", installOnQuit);

  app.on("before-quit", () => {
    if (!updateCheckTimer) return;
    clearInterval(updateCheckTimer);
    updateCheckTimer = null;
  });
}

/** A download somebody asked for bypasses the rollout slice, and every path out of its
    check comes through the three events below. The slice has been read by then. */
function restoreRolloutCheck(): void {
  autoUpdater.isUserWithinRollout = defaultRolloutCheck;
}

function initBackgroundUpdater(launchAlreadyChecked: boolean) {
  autoUpdater.on(
    "checking-for-update",
    () => sendToMain("checking")
  );

  autoUpdater.on("update-available", (info) => {
    const download = updates.available(info.version);

    sendToMain("available", {
      version: info.version,
    });

    /* The first honest moment: the slice let this machine through, the assets
       are there, and a fetch is about to start. */
    if (download.announce && (info.version !== announcedVersion || download.installWhenReady)) {
      announcedVersion = info.version;

      sendToMain("announced", {
        version: info.version,
        from: app.getVersion(),
        autoDownload: true,
        reannounce: download.installWhenReady,
        installWhenReady: download.installWhenReady,
      });
    }

    restoreRolloutCheck();
  });

  autoUpdater.on("update-not-available", (info) => {
    /* Held back by the rollout slice, since the probe found the release. Being
       quiet is the whole point of staging. */
    const outcome = updates.notAvailable();

    restoreRolloutCheck();

    if (outcome.kind === "installing") return;

    if (outcome.kind === "kept") {
      sendToMain("downloaded", { version: outcome.version });
      return;
    }

    sendToMain("not-available", {
      version: info.version,
    });
  });

  autoUpdater.on("download-progress", (progress) => {
    sendToMain("downloading", {
      version: updates.held()?.version,
      percent: Math.round(progress.percent),
      transferred: progress.transferred,
      total: progress.total,
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    /* A finished download that has not been announced gets announced: raising it
       only for automatic ones lost the toast the moment somebody navigated away. */
    if (info.version !== announcedVersion) {
      announcedVersion = info.version;

      sendToMain("announced", {
        version: info.version,
        from: app.getVersion(),
        autoDownload: true,
      });
    }

    /* Install was pressed before this landed, so it goes straight in. */
    const next = updates.downloaded(info.version);

    sendToMain(next === "installing" ? "installing" : "downloaded", {
      version: info.version,
    });
  });

  /* Squirrel.Mac stages a download after electron-updater reports it and installs
     what it staged, so an install waits for this. */
  if (process.platform === "darwin") {
    nativeAutoUpdater.on("update-downloaded", () => updates.staged(true));
    nativeAutoUpdater.on("error", () => updates.staged(false));
  }

  autoUpdater.on("error", (err) => {
    const outcome = updates.failed();

    /* Let the next check try this release again: the probe skips a version it
       has announced, so one dropped connection would end it until a restart. */
    if (outcome.kind === "none" && outcome.announced) announcedVersion = null;

    restoreRolloutCheck();

    logUpdateFailure("Update failed", err);

    /* The newer release never began downloading, so the older one is still there. */
    if (outcome.kind === "installing") return;

    if (outcome.kind === "kept") {
      sendToMain("downloaded", { version: outcome.version });
      return;
    }

    if (isReleaseNotReadyYet(err)) {
      sendToMain("not-available", {
        version: app.getVersion(),
      });
      return;
    }

    sendToMain("error", {
      message: friendlyUpdateError(err),
    });
  });

  startPeriodicUpdateChecks(launchAlreadyChecked);
}

/** A restart to update or a relaunch, which each have their own plan for the quit. */
let quitHasItsOwnPlan = false;

/** Gryt crashes on its way out on Windows, before electron-updater's "quit" handler, so an install
    on quit never started (GRYT-1496). The installer waits for the process to go. */
function installOnQuit(): void {
  if (quitHasItsOwnPlan || !(autoUpdater instanceof WindowsUpdater) || !updates.ready()) return;
  startupLog(`Update: installing ${updates.ready()} on quit`);
  autoUpdater.install(true, false);
}

/** The flag first: `quitAndInstall` skips `before-quit`, so an open window
    cancels the quit and hides, and Squirrel cannot swap the bundle. */
function installDownloadedUpdate(): void {
  isQuitting = true;
  quitHasItsOwnPlan = true;
  /* Not silent on Windows, so the installer's own window is on screen until Gryt's is
     (GRYT-1496). Silent, the screen stayed empty for the whole install. */
  autoUpdater.quitAndInstall(process.platform !== "win32", true);
}

/** Every install button: the tray, the toast and Settings. Looks once more first, so
    one press lands on the newest release even when the download is stale (GRYT-1213). */
function installNewestUpdate(): void {
  switch (updates.requestInstall()) {
    case "nothing":
      downloadAnnouncedRelease({ installWhenReady: true });
      return;

    case "looking":
      sendToMain("checking");
      return;

    case "downloading":
      announceRelease(updates.held()?.version);
      return;

    default:
      return;
  }
}

/** With automatic updates off a check reports and stops, and this is what the
    button reaches. Re-probes, since a toast may be hours old. */
function downloadAnnouncedRelease({ installWhenReady = false } = {}): void {
  const held = updates.held();

  if (held && !held.downloaded) {
    sendToMain("downloading", {
      version: held.version,
    });
    return;
  }

  void newestReleaseWithoutApi(held?.version)
    .then((newer) => {
      /* The probe only finds newer releases. Leaving beta or switching variant reports one
         that isn't, and the press was for that one. */
      const release = newer ?? (held ? null : updates.reported());

      if (release) {
        offerRelease(release, { bypassRollout: true, asked: true, installWhenReady });
        return;
      }

      if (held) {
        sendToMain("downloaded", { version: held.version });
        return;
      }

      sendToMain("not-available", {
        version: app.getVersion(),
      });
    })
    .catch((err) => {
      logUpdateFailure(
        "Update download failed",
        err instanceof Error ? err : undefined
      );

      sendToMain("error", {
        message: friendlyUpdateError(
          err instanceof Error ? err : new Error(String(err))
        ),
      });
    });
}

/** Not an update path: switching release channel needs a fresh process to pick
    the new feed up, and that is all this does. */
function relaunchApp(): void {
  isQuitting = true;
  quitHasItsOwnPlan = true;

  app.relaunch({
    args: process.argv
      .slice(1)
      .filter(
        (arg) =>
          arg !== AUTO_START_ARG &&
          arg !== LEGACY_UPDATE_ARG &&
          arg !== UPDATED_ARG
      ),
  });

  app.quit();
}

// ── Local static server ──────────────────────────────────────────────────

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wasm": "application/wasm",
  ".map": "application/json",
  ".txt": "text/plain",
};

// This server is the renderer's origin, and Keycloak's gryt-web client accepts
// only this one. Another port serves a window that cannot sign in. GRYT-1057.
const AUTH_ORIGIN_PORT = 15738;

/** Attempts before giving up on the port, and the gap between them. */
const PORT_RETRIES = 5;
const PORT_RETRY_MS = 300;

export class AuthPortUnavailableError extends Error {
  constructor(readonly port: number) {
    super(
      `Port ${port} is already in use. Gryt has to serve itself on this exact ` +
        `port for signing in to work, so it cannot start on another one.`
    );
    this.name = "AuthPortUnavailableError";
  }
}

async function startLocalServer(): Promise<string> {
  const distDir = join(__dirname, "../dist");
  const indexPath = join(distDir, "index.html");

  function tryListen(port: number): Promise<string> {
    return new Promise((resolveUrl, reject) => {
      const server = createServer((req, res) => {
        const pathname = decodeURIComponent(
          new URL(
            req.url ?? "/",
            "http://localhost"
          ).pathname
        );

        if (pathname.startsWith("/addons/")) {
          const addonFile =
            resolveAddonFilePath(pathname);

          if (!addonFile) {
            res.writeHead(404);
            res.end();
            return;
          }

          const ext =
            extname(addonFile).toLowerCase();

          const contentType =
            MIME_TYPES[ext] ??
            "application/octet-stream";

          res.writeHead(200, {
            "Content-Type": contentType,
          });

          createReadStream(addonFile).pipe(res);
          return;
        }

        const safePath = resolve(
          distDir,
          pathname.replace(/^\/+/, "")
        );

        if (!safePath.startsWith(distDir)) {
          res.writeHead(403);
          res.end();
          return;
        }

        const filePath =
          existsSync(safePath) &&
          statSync(safePath).isFile()
            ? safePath
            : indexPath;

        const ext =
          extname(filePath).toLowerCase();

        const contentType =
          MIME_TYPES[ext] ??
          "application/octet-stream";

        res.writeHead(200, {
          "Content-Type": contentType,
        });

        createReadStream(filePath).pipe(res);
      });

      server.listen(
        port,
        "127.0.0.1",
        () => {
          const addr = server.address();

          if (
            !addr ||
            typeof addr === "string"
          ) {
            reject(
              new Error(
                "Failed to start local server"
              )
            );
            return;
          }

          localServer = server;

          resolveUrl(
            `http://127.0.0.1:${addr.port}`
          );
        }
      );

      server.on("error", reject);
    });
  }

  // Retried rather than swapped for another port. The usual holder is a copy of
  // Gryt that has not finished exiting, and that clears in well under a second.
  for (
    let attempt = 1;
    attempt <= PORT_RETRIES;
    attempt++
  ) {
    try {
      return await tryListen(
        AUTH_ORIGIN_PORT
      );
    } catch (err) {
      const code = (
        err as NodeJS.ErrnoException
      ).code;

      if (code !== "EADDRINUSE") {
        throw err;
      }

      if (attempt === PORT_RETRIES) {
        throw new AuthPortUnavailableError(
          AUTH_ORIGIN_PORT
        );
      }

      startupLog(
        `Port ${AUTH_ORIGIN_PORT} in use, retrying (${attempt}/${PORT_RETRIES})`
      );

      await new Promise((r) =>
        setTimeout(r, PORT_RETRY_MS)
      );
    }
  }

  throw new AuthPortUnavailableError(
    AUTH_ORIGIN_PORT
  );
}

// ── Main window ─────────────────────────────────────────────────────────

/** Has to match TITLEBAR_HEIGHT in src/components/titlebar.tsx: the two halves
    sit side by side, so a disagreement is a step in the titlebar. */
const TITLEBAR_OVERLAY_HEIGHT = 36;

// Desktops that place windows themselves, where Electron's minimise and maximise
// do nothing. XDG_CURRENT_DESKTOP is a colon-separated list by spec. GRYT-1060.
const NO_WINDOW_CHROME_FLAG = "--gryt-no-window-chrome";

let syncedSeed: { read(): string | null; write(hex: string): boolean } | null | undefined;
function syncedSeedAddon() {
  if (syncedSeed !== undefined) return syncedSeed;
  syncedSeed = null;
  if (process.platform !== "darwin") return null;
  const file = app.isPackaged
    ? join(process.resourcesPath, "native", "gryt_keychain.node")
    : join(app.getAppPath(), "build", "native", "gryt_keychain.node");
  try {
    syncedSeed = createRequire(import.meta.url)(file);
  } catch (e) {
    console.warn("[Identity] No iCloud Keychain addon:", e);
  }
  return syncedSeed;
}

/* What the device certificate names this install after (GRYT-1873): "Sivert's MacBook Pro". */
const COMPUTER_NAME_FLAG = "--gryt-computer-name=";
function computerName(): string {
  if (process.platform === "darwin") {
    try {
      const name = execFileSync("scutil", ["--get", "ComputerName"], { encoding: "utf8", timeout: 1000 }).trim();
      if (name) return name;
    } catch {
      // Falls back to the hostname below.
    }
  }
  return hostname().replace(/\.local$/, "");
}

const TILING_DESKTOPS = new Set([
  "hyprland",
  "sway",
  "i3",
  "river",
  "niri",
  "bspwm",
  "awesome",
  "dwm",
  "xmonad",
  "qtile",
  "wayfire",
]);

function drawsWindowButtons(): boolean {
  if (process.platform !== "linux") return true;

  return !(process.env.XDG_CURRENT_DESKTOP ?? "")
    .toLowerCase()
    .split(":")
    .some((name) => TILING_DESKTOPS.has(name.trim()));
}

function createMainWindow(): BrowserWindow {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 300,
    minHeight: 300,
    show: false,

    titleBarStyle: "hidden",

    // What the window opens with, before the renderer sends the real values.
    // The shipped dark palette's tokens, so the default theme sees no change.
    ...(drawsWindowButtons()
      ? {
          titleBarOverlay: {
            color: "#111318",
            symbolColor: "#e0e0e6",
            height: TITLEBAR_OVERLAY_HEIGHT,
          },
        }
      : {}),

    icon: appIcon,

    backgroundColor: "#111318",

    webPreferences: {
      preload: join(
        __dirname,
        "preload.cjs"
      ),
      // Read off argv in preload rather than fetched over IPC: the titlebar has
      // to know before its first paint, or it renders and then vanishes.
      additionalArguments: [
        ...(drawsWindowButtons() ? [] : [NO_WINDOW_CHROME_FLAG]),
        `${COMPUTER_NAME_FLAG}${computerName()}`,
      ],
      contextIsolation: true,
      nodeIntegration: false,
      // The idle default only; a call turns it off. See setRendererThrottling.
      backgroundThrottling: true,
    },

    autoHideMenuBar: true,
    title: "Gryt",
  });

  mainWindow.loadURL(
    localServerUrl ??
      process.env.VITE_DEV_SERVER_URL ??
      "about:blank"
  );

  if (!startHiddenOnLaunch) {
    const fallback = setTimeout(() => {
      if (
        mainWindow &&
        !mainWindow.isVisible()
      ) {
        showMain();
      }
    }, 20_000);
    // Once shown, a hidden window was closed to the tray, so leave it there.
    mainWindow.once("show", () => clearTimeout(fallback));
  }

  mainWindow.webContents.on(
    "before-input-event",
    (_event, input) => {
      if (
        input.key === "F12" &&
        input.type === "keyDown"
      ) {
        mainWindow?.webContents.toggleDevTools();
      }
    }
  );

  // Electron shows no menu of its own; only text fields and selections get one, the app draws the rest.
  mainWindow.webContents.on("context-menu", (_event, params) => {
    const items: Electron.MenuItemConstructorOptions[] = params.dictionarySuggestions.map((word) => ({
      label: word,
      click: () => mainWindow?.webContents.replaceMisspelling(word),
    }));
    if (items.length > 0) items.push({ type: "separator" });
    if (params.isEditable) {
      items.push({ role: "cut", enabled: params.editFlags.canCut }, { role: "copy", enabled: params.editFlags.canCopy },
        { role: "paste", enabled: params.editFlags.canPaste }, { type: "separator" }, { role: "selectAll" });
    } else if (params.selectionText) {
      items.push({ role: "copy" });
    }
    if (items.length > 0) Menu.buildFromTemplate(items).popup({ window: mainWindow ?? undefined });
  });

  mainWindow.webContents.setWindowOpenHandler(
    ({ url }) => {
      if (url === "about:blank") {
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            frame: false,
            backgroundColor: "#111318",
            minWidth: 320,
            minHeight: 180,
          },
        };
      }

      shell.openExternal(url);

      return {
        action: "deny",
      };
    }
  );

  mainWindow.on("close", (event) => {
    if (!isQuitting && closeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  /* Here rather than at app start, since a match only reaches a renderer. Once,
     or a second window means two pollers asking the same question. */
  if (!processWatcher && canListProcesses) {
    processWatcher = createProcessWatcher({
      onChange: (running) => {
        mainWindow?.webContents.send("processes-changed", running);
      },
    });
    processWatcher.watch(
      processScanAllowed()
        ? readWatchList(loadGlobalStore()["watchedPrograms"])
        : [],
    );
  }

  mainWindow.on(
    "show",
    refreshTrayMenu
  );

  mainWindow.on(
    "hide",
    refreshTrayMenu
  );

  mainWindow.on("focus", () => {
    mainWindow?.webContents.send(
      "window-focus-change",
      true
    );

    /* The cheapest signal that somebody is here. The floor keeps alt-tabbing
       free at one check every five minutes. */
    checkForUpdatesInBackground("focus");
  });

  mainWindow.on("blur", () => {
    mainWindow?.webContents.send(
      "window-focus-change",
      false
    );
  });

  mainWindow.webContents.on(
    "render-process-gone",
    (_event, details) => {
      startupLog(
        `Render process gone: ${details.reason} (exit code ${details.exitCode})`
      );

      if (
        details.reason !== "clean-exit"
      ) {
        dialog
          .showMessageBox({
            type: "error",
            title:
              "Gryt — Renderer Crashed",
            message:
              "The app encountered an error and needs to restart.",
            detail:
              "If this keeps happening, try disabling hardware acceleration in Settings.",
            buttons: [
              "Restart",
              "Quit",
            ],
          })
          .then(({ response }) => {
            if (response === 0) {
              quitHasItsOwnPlan = true;
              app.relaunch();
            }

            isQuitting = true;
            app.quit();
          });
      }
    }
  );

  return mainWindow;
}

// ── PTT helpers ─────────────────────────────────────────────────────────

type UiohookLib =
  typeof import("uiohook-napi");

let uiohookLib:
  | UiohookLib
  | null
  | undefined;

function loadUiohook(): UiohookLib | null {
  if (uiohookLib !== undefined) {
    return uiohookLib;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const loaded = require("uiohook-napi") as UiohookLib;
    uiohookLib = loaded;
  } catch (err) {
    startupLog(
      `uiohook unavailable: ${
        err instanceof Error
          ? err.message
          : String(err)
      }`
    );

    uiohookLib = null;
  }

  return uiohookLib;
}

let domCodeToKeycode:
  | Record<string, number>
  | null = null;

function keycodeForDomCode(
  code: string
): number | undefined {
  if (!domCodeToKeycode) {
    const lib = loadUiohook();
    if (!lib) return undefined;

    const UiohookKey =
      lib.UiohookKey;

    domCodeToKeycode = {
      KeyA: UiohookKey.A,
      KeyB: UiohookKey.B,
      KeyC: UiohookKey.C,
      KeyD: UiohookKey.D,
      KeyE: UiohookKey.E,
      KeyF: UiohookKey.F,
      KeyG: UiohookKey.G,
      KeyH: UiohookKey.H,
      KeyI: UiohookKey.I,
      KeyJ: UiohookKey.J,
      KeyK: UiohookKey.K,
      KeyL: UiohookKey.L,
      KeyM: UiohookKey.M,
      KeyN: UiohookKey.N,
      KeyO: UiohookKey.O,
      KeyP: UiohookKey.P,
      KeyQ: UiohookKey.Q,
      KeyR: UiohookKey.R,
      KeyS: UiohookKey.S,
      KeyT: UiohookKey.T,
      KeyU: UiohookKey.U,
      KeyV: UiohookKey.V,
      KeyW: UiohookKey.W,
      KeyX: UiohookKey.X,
      KeyY: UiohookKey.Y,
      KeyZ: UiohookKey.Z,

      Digit0: UiohookKey["0"],
      Digit1: UiohookKey["1"],
      Digit2: UiohookKey["2"],
      Digit3: UiohookKey["3"],
      Digit4: UiohookKey["4"],
      Digit5: UiohookKey["5"],
      Digit6: UiohookKey["6"],
      Digit7: UiohookKey["7"],
      Digit8: UiohookKey["8"],
      Digit9: UiohookKey["9"],

      Space: UiohookKey.Space,
      Backspace: UiohookKey.Backspace,
      Tab: UiohookKey.Tab,
      Enter: UiohookKey.Enter,
      CapsLock: UiohookKey.CapsLock,
      Escape: UiohookKey.Escape,
      Insert: UiohookKey.Insert,
      Delete: UiohookKey.Delete,
      Home: UiohookKey.Home,
      End: UiohookKey.End,
      PageUp: UiohookKey.PageUp,
      PageDown: UiohookKey.PageDown,
      ArrowUp: UiohookKey.ArrowUp,
      ArrowDown: UiohookKey.ArrowDown,
      ArrowLeft: UiohookKey.ArrowLeft,
      ArrowRight: UiohookKey.ArrowRight,

      F1: UiohookKey.F1,
      F2: UiohookKey.F2,
      F3: UiohookKey.F3,
      F4: UiohookKey.F4,
      F5: UiohookKey.F5,
      F6: UiohookKey.F6,
      F7: UiohookKey.F7,
      F8: UiohookKey.F8,
      F9: UiohookKey.F9,
      F10: UiohookKey.F10,
      F11: UiohookKey.F11,
      F12: UiohookKey.F12,

      Numpad0: UiohookKey.Numpad0,
      Numpad1: UiohookKey.Numpad1,
      Numpad2: UiohookKey.Numpad2,
      Numpad3: UiohookKey.Numpad3,
      Numpad4: UiohookKey.Numpad4,
      Numpad5: UiohookKey.Numpad5,
      Numpad6: UiohookKey.Numpad6,
      Numpad7: UiohookKey.Numpad7,
      Numpad8: UiohookKey.Numpad8,
      Numpad9: UiohookKey.Numpad9,

      NumpadMultiply:
        UiohookKey.NumpadMultiply,
      NumpadAdd:
        UiohookKey.NumpadAdd,
      NumpadSubtract:
        UiohookKey.NumpadSubtract,
      NumpadDecimal:
        UiohookKey.NumpadDecimal,
      NumpadDivide:
        UiohookKey.NumpadDivide,

      Semicolon:
        UiohookKey.Semicolon,
      Equal:
        UiohookKey.Equal,
      Comma:
        UiohookKey.Comma,
      Minus:
        UiohookKey.Minus,
      Period:
        UiohookKey.Period,
      Slash:
        UiohookKey.Slash,
      Backquote:
        UiohookKey.Backquote,
      BracketLeft:
        UiohookKey.BracketLeft,
      Backslash:
        UiohookKey.Backslash,
      BracketRight:
        UiohookKey.BracketRight,
      Quote:
        UiohookKey.Quote,
    };
  }

  return domCodeToKeycode[code];
}

// ── Hotkey bindings ─────────────────────────────────────────────────────

type HotkeyAction = "ptt" | "ptm" | "mute" | "deafen" | "disconnect";

interface HotkeyBinding {
  /** uiohook keycode, or null when the binding is a mouse button. */
  keycode: number | null;
  /** Physical mouse button — 3 middle, 4 and 5 the side ones — or null for a key. */
  mouseButton: number | null;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
}

const hotkeyBindings = new Map<HotkeyAction, HotkeyBinding>();

/** Keeps key repeat from firing twice, and lets a release be matched after the
    modifiers were let go. */
const hotkeyHeld = new Set<HotkeyAction>();

function parseBinding(combo: string): HotkeyBinding | null {
  const parsed = parseCombo(combo);
  if (!parsed) return null;

  // Mouse buttons are numbered physically in the combo grammar, which is how
  // libuiohook reports them, so the number passes straight through.
  if (parsed.code === null) {
    return { keycode: null, mouseButton: parsed.mouseButton, ...modifiersOf(parsed) };
  }

  const keycode = keycodeForDomCode(parsed.code);
  if (keycode == null) {
    console.warn(`No uiohook mapping for hotkey "${parsed.code}"`);
    return null;
  }

  return { keycode, mouseButton: null, ...modifiersOf(parsed) };
}

function modifiersOf(parsed: ParsedCombo) {
  return { ctrl: parsed.ctrl, shift: parsed.shift, alt: parsed.alt, meta: parsed.meta };
}

function registerHotkeys(bindings: Partial<Record<HotkeyAction, string>>): void {
  hotkeyBindings.clear();
  hotkeyHeld.clear();

  for (const [action, combo] of Object.entries(bindings)) {
    const parsed = parseBinding(combo ?? "");
    if (parsed) hotkeyBindings.set(action as HotkeyAction, parsed);
  }
}

interface HookModifiers {
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

function matchPress(
  event: HookModifiers,
  keycode: number | null,
  mouseButton: number | null
): HotkeyAction | null {
  for (const [action, binding] of hotkeyBindings) {
    if (binding.keycode !== keycode) continue;
    if (binding.mouseButton !== mouseButton) continue;
    if (binding.ctrl !== event.ctrlKey) continue;
    if (binding.shift !== event.shiftKey) continue;
    if (binding.alt !== event.altKey) continue;
    if (binding.meta !== event.metaKey) continue;

    return action;
  }

  return null;
}

/** A release ignores modifiers: letting go of Shift first is normal, and an
    exact match would leave the microphone open. */
function matchRelease(
  keycode: number | null,
  mouseButton: number | null
): HotkeyAction | null {
  for (const action of hotkeyHeld) {
    const binding = hotkeyBindings.get(action);
    if (!binding) continue;
    if (binding.keycode === keycode && binding.mouseButton === mouseButton) {
      return action;
    }
  }

  return null;
}

function onHotkeyPress(
  keycode: number | null,
  mouseButton: number | null,
  event: HookModifiers
): void {
  const action = matchPress(event, keycode, mouseButton);
  if (!action || hotkeyHeld.has(action)) return;

  hotkeyHeld.add(action);
  mainWindow?.webContents.send("hotkey-down", action);
}

function onHotkeyRelease(keycode: number | null, mouseButton: number | null): void {
  const action = matchRelease(keycode, mouseButton);
  if (!action) return;

  hotkeyHeld.delete(action);
  mainWindow?.webContents.send("hotkey-up", action);
}

function ensureUiohook(): boolean {
  if (uiohookRunning) return true;

  const lib = loadUiohook();
  if (!lib) return false;

  const uIOhook = lib.uIOhook;

  if (process.platform === "darwin") {
    const trusted = systemPreferences.isTrustedAccessibilityClient(false);

    if (!trusted) {
      startupLog("macOS Accessibility not granted — skipping uiohook");
      return false;
    }
  }

  uIOhook.on("keydown", (event) => {
    onHotkeyPress(event.keycode, null, event);
  });

  uIOhook.on("keyup", (event) => {
    onHotkeyRelease(event.keycode, null);
  });

  // uiohook listens without swallowing, so every click in the OS arrives here.
  // Left and right are not bindable, which keeps ordinary clicking out.
  uIOhook.on("mousedown", (event) => {
    onHotkeyPress(null, Number(event.button), event);
  });

  uIOhook.on("mouseup", (event) => {
    onHotkeyRelease(null, Number(event.button));
  });

  uIOhook.start();
  uiohookRunning = true;

  return true;
}

// ── System tray ─────────────────────────────────────────────────────────

function buildTrayContextMenu(): Menu {
  return Menu.buildFromTemplate([
    {
      label: mainWindow?.isVisible()
        ? "Hide Gryt"
        : "Show Gryt",
      click: toggleMainWindow,
    },

    ...(voiceState.inVoice
      ? [
          {
            type: "separator",
          } as const,

          {
            label: voiceState.serverName
              ? `Voice — ${voiceState.serverName}`
              : "Voice",
            enabled: false,
          } as const,

          {
            label: "Mute",
            type: "checkbox" as const,
            checked:
              voiceState.muted,
            enabled:
              !voiceState.deafened,
            click: () =>
              sendVoiceCommand(
                "toggle-mute"
              ),
          },

          {
            label: "Deafen",
            type: "checkbox" as const,
            checked:
              voiceState.deafened,
            click: () =>
              sendVoiceCommand(
                "toggle-deafen"
              ),
          },

          {
            type: "separator",
          } as const,
        ]
      : []),

    ...(updates.ready()
      ? [
          {
            label: `Restart and install ${updates.ready()}`,
            click: installNewestUpdate,
          } as const,

          {
            type: "separator",
          } as const,
        ]
      : []),

    ...(updatesComeFromTheAppStore
      ? []
      : [
          {
            label: "Check for Updates",
            click: () => {
              /* Forced: somebody pressed this, so it skips the floor and answers
                 either way. */
              checkForUpdatesInBackground("tray", true);
            },
          },

          {
            type: "separator",
          } as const,
        ]),

    {
      label: "Quit",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
}

function toggleMainWindow(): void {
  if (!mainWindow) {
    createMainWindow();
    return;
  }

  if (
    mainWindow.isVisible() &&
    mainWindow.isFocused()
  ) {
    mainWindow.hide();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
}

function createTray(): void {
  tray = new Tray(
    nativeImage.createFromPath(
      currentTrayIconPath()
    )
  );

  tray.setToolTip(
    trayTooltip()
  );

  if (
    process.platform === "darwin"
  ) {
    refreshTrayMenu();
  } else {
    tray.on(
      "click",
      toggleMainWindow
    );

    tray.on(
      "right-click",
      () => {
        tray?.popUpContextMenu(
          buildTrayContextMenu()
        );
      }
    );
  }
}

function currentTrayIconPath(): string {
  if (
    process.platform === "darwin"
  ) {
    return trayIcon;
  }

  if (!voiceState.inVoice) {
    return stateIcon("tray-idle");
  }

  if (voiceState.deafened) {
    return stateIcon(
      "tray-deafened"
    );
  }

  if (voiceState.muted) {
    return stateIcon("tray-muted");
  }

  return stateIcon("tray-live");
}

function trayTooltip(): string {
  if (!voiceState.inVoice) {
    return "Gryt";
  }

  const where =
    voiceState.serverName
      ? ` — ${voiceState.serverName}`
      : "";

  if (voiceState.deafened) {
    return `Gryt — deafened${where}`;
  }

  if (voiceState.muted) {
    return `Gryt — muted${where}`;
  }

  return `Gryt — in voice${where}`;
}

/**
 * A hidden window's timers fall to roughly one a minute, which starves the voice
 * engine's 15s keep-alive and its dropped-socket check. Off for a call only.
 */
let sleepBlockerId: number | null = null;

// The screen may still turn off; the system doesn't sleep and drop the call.
function setSleepBlocked(blocked: boolean): void {
  if (blocked && sleepBlockerId === null) sleepBlockerId = powerSaveBlocker.start("prevent-app-suspension");
  if (!blocked && sleepBlockerId !== null) {
    powerSaveBlocker.stop(sleepBlockerId);
    sleepBlockerId = null;
  }
}

function setRendererThrottling(allowed: boolean): void {
  const contents = mainWindow?.webContents;
  if (!contents || contents.isDestroyed()) return;

  contents.setBackgroundThrottling(allowed);
}

function refreshTray(): void {
  if (!tray) return;

  tray.setImage(
    nativeImage.createFromPath(
      currentTrayIconPath()
    )
  );

  tray.setToolTip(
    trayTooltip()
  );

  refreshTrayMenu();
}

function sendVoiceCommand(
  command:
    | "toggle-mute"
    | "toggle-deafen"
): void {
  mainWindow?.webContents.send(
    "tray-voice-command",
    command
  );
}

function refreshTrayMenu(): void {
  if (
    process.platform !== "darwin"
  ) {
    return;
  }

  tray?.setContextMenu(
    buildTrayContextMenu()
  );
}

/** Thousands of small files: 80 s on a Windows runner, which launch used to spend before
    any window existed (GRYT-1496). Called once the window is up. */
function prepareRuntimeInBackground(): void {
  prepareEmbeddedServerRuntime(startupLog).then(
    () =>
      // No archive in a slim build, and "ready" would send somebody looking for one.
      startupLog(
        isSlimInstall()
          ? "Embedded server runtime: not in this build"
          : "Embedded server runtime ready"
      ),
    (error: unknown) =>
      startupLog(`Embedded server runtime extraction failed: ${String(error)}`)
  );
}

// ── App lifecycle ───────────────────────────────────────────────────────

const UPDATE_NOTICE = "Gryt Chat is updating. It'll open again by itself when it's done.";

/** Another process, since a Gryt left open keeps its files locked mid-install. Through cmd's
    `start`: a PowerShell spawned detached exited before it drew anything. */
function sayAnUpdateIsInstalling(done: () => void): void {
  const text = UPDATE_NOTICE.replace(/'/g, "''");
  const script = `(New-Object -ComObject WScript.Shell).Popup('${text}', 15, 'Gryt Chat', 64 + 4096) | Out-Null`;
  const powershell = ["powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script];
  // cmd returns once PowerShell has started, and dies with this process if it hasn't yet.
  const timer = setTimeout(done, 2000);
  const finish = () => {
    clearTimeout(timer);
    done();
  };
  try {
    const cmd = spawn("cmd.exe", ["/d", "/c", "start", '""', "/b", ...powershell], {
      cwd: app.getPath("temp"),
      stdio: "ignore",
      windowsHide: true,
    });
    cmd.once("exit", finish);
    cmd.once("error", finish);
  } catch (err) {
    startupLog(`Update: could not show the installing notice: ${String(err)}`);
    finish();
  }
}

/** A launch while an installer replaces Gryt's files says so and leaves (GRYT-1496). */
function launchedDuringAnUpdate(): boolean {
  if (process.platform !== "win32" || !app.isPackaged) return false;

  const dir = app.getPath("userData");
  const marker = readInstallMarker(dir);
  const verdict = launchVerdict({
    marker,
    argv: process.argv,
    now: Date.now(),
    installerRunning,
  });

  if (verdict === "clear") {
    startupLog(`Update: cleared the install marker for ${marker?.version || "an update"}, its installer is gone`);
    clearInstallMarker(dir);
    return false;
  }
  if (verdict === "carry-on") return false;

  startupLog(`Update: launched while ${marker?.version || "an update"} installs, leaving it to finish`);
  if (!marker?.reopens) requestReopen(dir);
  sayAnUpdateIsInstalling(() => app.exit(0));
  return true;
}

const launchedMidUpdate = launchedDuringAnUpdate();

const gotSingleInstanceLock =
  !launchedMidUpdate && app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  // A launch mid-update exits once its notice is up.
  if (!launchedMidUpdate) app.quit();
} else {
  app.on(
    "second-instance",
    (_event, argv) => {
      // A launch while this one quits to install would show a window that is closing.
      if (isQuitting) return;

      const deepLink = argv.find(
        (arg) =>
          arg.startsWith(
            `${PROTOCOL}://`
          )
      );

      if (deepLink) {
        handleDeepLink(deepLink);
      } else if (mainWindow) {
        if (
          !mainWindow.isVisible()
        ) {
          mainWindow.show();
        }

        if (
          mainWindow.isMinimized()
        ) {
          mainWindow.restore();
        }

        mainWindow.focus();
      }
    }
  );

  app.on(
    "open-url",
    (event, url) => {
      event.preventDefault();
      handleDeepLink(url);
    }
  );

  app
    .whenReady()
    .then(async () => {
      startRichPresence();
      void syncHelperAtLaunch();

      // macOS will not prompt for getUserMedia alone, so without this the renderer
      // gets NotAllowedError forever. Safe every launch; a decision sticks.
      if (process.platform === "darwin") {
        for (const kind of ["microphone", "camera"] as const) {
          try {
            const granted = await systemPreferences.askForMediaAccess(kind);
            startupLog(`${kind} access: ${granted ? "granted" : "denied"}`);
          } catch (error) {
            startupLog(`${kind} access request failed: ${error}`);
          }
        }
      }

      ipcMain.handle("discord-file-fetch", (_event, url: unknown) => fetchDiscordFile(url, net.fetch.bind(net)));

      ipcMain.handle("system-idle-seconds", () => powerMonitor.getSystemIdleTime());

      ipcMain.handle(
        "get-app-version",
        () => app.getVersion()
      );

      registerGrytRSHandover(() => mainWindow, () => {
        isQuitting = true;
        app.quit();
      });

      registerVoiceHelper(voiceHelperPath({
        platform: process.platform,
        arch: process.arch,
        isPackaged: app.isPackaged,
        resourcesPath: process.resourcesPath,
        devRoot: join(__dirname, ".."),
      }));

      ipcMain.handle(
        "get-slim-variant",
        () => ({
          /** What they have asked for. */
          preferred: prefersSlim(),
          /** What is actually on disk right now. */
          installed: isSlimInstall(),
          /** Asked for one thing, running the other. */
          pending: variantSwitchPending(),
        })
      );

      /* No relaunch, since channel and version are properties. The check downloads with
         automatic updates off too, because flipping the switch is asking for the other build. */
      ipcMain.on(
        "set-slim-variant",
        (_event, slim: boolean) => {
          writeConfig({
            slimVariant: slim,
          });

          autoUpdater.channel = updateChannel();
          applyVariantSwitchSpoof();

          // The store build is one variant or the other, and no check here can switch it.
          if (updatesComeFromTheAppStore) return;

          void pinFeedToNewestCompleteRelease()
            .catch(pinFailed)
            .then((pin) => {
              /* Pinned first, the way Check for updates does it: unpinned, the check
                 reaches the github provider, which on beta finds no release (GRYT-1205). */
              if (pin.kind !== "pinned") {
                if (pin.kind === "nothing-to-install") {
                  sendToMain("not-available", {
                    version: app.getVersion(),
                  });
                } else {
                  sendToMain("error", {
                    message: lookupFailedMessage(pin, Date.now(), (at) =>
                      clockTime(at, app.getLocale())
                    ),
                  });
                }

                return;
              }

              offerRelease(pin.release, { bypassRollout: true, asked: true });
            });
        }
      );

      ipcMain.handle(
        "get-beta-channel",
        () => isOnBetaChannel()
      );

      ipcMain.on("quit-app", () => {
        isQuitting = true;
        app.quit();
      });

      ipcMain.on(
        "set-beta-channel",
        (_event, enabled: boolean) => {
          writeConfig({
            betaChannel: enabled,
          });

          autoUpdater.allowPrerelease =
            enabled;
        }
      );

      ipcMain.on(
        "switch-update-channel",
        (_event, enabled: boolean) => {
          writeConfig({
            betaChannel: enabled,
          });

          autoUpdater.allowPrerelease =
            enabled;

          relaunchApp();
        }
      );

      ipcMain.handle(
        "get-auto-update",
        () => automaticUpdatesOn()
      );

      ipcMain.on(
        "set-auto-update",
        (_event, enabled: boolean) => {
          writeConfig({
            autoUpdate: enabled,
          });

          /* Turning it back on should not mean waiting for the next tick. Off
             cancels nothing running: there is no cancel that leaves a cache. */
          if (enabled) {
            lastUpdateCheckAt = 0;
            announcedVersion = null;

            checkForUpdatesInBackground("setting");
          }
        }
      );

      /* The list is per machine rather than per user, since it names executables.
         Only `listRunningPrograms` hands over what is open, on demand. */

      /* Gated here, not only in the panel, which used to read every running
         process from an effect on mount. GRYT-1063. */
      ipcMain.handle("processes-list-running", () =>
        processScanAllowed() ? listRunningPrograms() : [],
      );

      ipcMain.handle("processes-get-consent", () => readScanConsent());

      /* Withdrawing takes the list with it. Emptying the list already stops the
         watcher, so this is the same off switch under one name. */
      ipcMain.handle("processes-set-consent", (_event, allow: unknown) => {
        if (allow === true) {
          const at = new Date().toISOString();
          setGlobalValue("processScanConsent", at);
          return at;
        }

        setGlobalValue("processScanConsent", null);
        setGlobalValue("watchedPrograms", []);
        processWatcher?.watch([]);
        return null;
      });

      ipcMain.handle("processes-get-watched", () =>
        readWatchList(loadGlobalStore()["watchedPrograms"]),
      );

      ipcMain.handle(
        "processes-set-watched",
        (_event, programs: unknown) => {
          const list = readWatchList(programs);
          setGlobalValue("watchedPrograms", list);
          processWatcher?.watch(list);
          return list;
        },
      );

      /** What is running right now, out of the list. Never the whole list. */
      ipcMain.handle("processes-running", () => processWatcher?.current() ?? []);

      ipcMain.handle("rich-presence-get", () => ({
        supported: canHostRichPresence,
        consentedAt: readRichPresenceConsent(),
        ...socketStatus(),
        hidden: readHiddenApps(),
        seen: presenceBoard?.seen() ?? [],
        current: presenceBoard?.current() ?? null,
        log: presenceBoard?.log() ?? [],
        names: readLocalNames(),
      }));

      /* Off lets go of the socket at once, so Discord can have it back when it next starts. */
      ipcMain.handle("rich-presence-set-consent", async (_event, allow: unknown) => {
        if (allow === true && canHostRichPresence) {
          setGlobalValue("richPresenceConsent", new Date().toISOString());
          startRichPresence();
        } else {
          setGlobalValue("richPresenceConsent", null);
          await stopRichPresence();
          await turnHelperOff();
        }
        return readRichPresenceConsent();
      });

      ipcMain.handle("presence-helper-get", () => presenceHelperStatus());

      /* The only place the helper gets registered. Install, first launch and updates never do. */
      ipcMain.handle("presence-helper-set", async (_event, on: unknown) => {
        if (on === true) await turnHelperOn();
        else await turnHelperOff();
        return presenceHelperStatus();
      });

      /* Addons with `media`: what the OS media controls say is playing, or null. */
      ipcMain.handle("now-playing-get", async () => {
        const running = process.platform === "darwin" ? await listRunningExecutables() : [];
        return readNowPlaying(running).catch(() => null);
      });

      /* Addons with `activity`: their card, or null to take it down. */
      ipcMain.handle("addon-activity-set", (_event, addonId: unknown, card: unknown) => {
        if (typeof addonId !== "string" || !addonId) return;
        const next = card === null ? null : readAddonCard(addonId, card);
        if (next) addonCards.set(addonId, next);
        else addonCards.delete(addonId);
        pushDetected();
      });

      ipcMain.handle("game-detect-get", () => detectStatus());

      ipcMain.handle("game-detect-set-enabled", (_event, allow: unknown) => {
        if (allow === true) {
          setGlobalValue("gameDetection", new Date().toISOString());
          startGameDetection();
        } else {
          deleteGlobalValue("gameDetection");
          stopGameDetection();
          pendingAsks.clear();
        }
        return detectStatus();
      });

      /* "show", "hide", or null to forget the answer and be asked again. */
      ipcMain.handle("game-detect-answer", (_event, appId: unknown, answer: unknown) => {
        if (typeof appId !== "string" || !/^(\d{1,32}|app:[a-z0-9-]{1,40})$/.test(appId)) return detectStatus();
        const answers = detectAnswers();
        if (answer === "show" || answer === "hide") answers[appId] = answer;
        else delete answers[appId];
        setGlobalValue("gameDetectAnswers", answers);
        pendingAsks.delete(appId);
        void gameDetector?.poll();
        const status = detectStatus();
        mainWindow?.webContents.send("game-detect-changed", status);
        return status;
      });

      /* A name for a game no list knows, or null to forget it. Only on this device. */
      ipcMain.handle("rich-presence-set-name", (_event, appId: unknown, name: unknown) => {
        if (typeof appId !== "string" || !/^\d{1,32}$/.test(appId)) return;
        const names = readLocalNames();
        const clean = typeof name === "string" ? name.trim().slice(0, 64) : "";
        if (clean) names[appId] = clean;
        else delete names[appId];
        setGlobalValue("richPresenceNames", names);
      });

      ipcMain.handle("rich-presence-set-hidden", (_event, apps: unknown) => {
        const list = readHiddenApps(apps);
        setGlobalValue("richPresenceHidden", list);
        presenceBoard?.setHidden(list.map((app) => app.id));
        return list;
      });

      ipcMain.handle(
        "get-close-to-tray",
        () => closeToTray
      );

      ipcMain.on(
        "set-close-to-tray",
        (_event, enabled: boolean) => {
          closeToTray = enabled;

          writeConfig({
            closeToTray: enabled,
          });
        }
      );

      /** The OS draws these, so the stylesheet cannot reach them. Resolved
          colours, since only the renderer reads the variables. Not macOS. */
      ipcMain.on(
        "set-titlebar-overlay",
        (
          _event,
          colors: {
            color: string;
            symbolColor: string;
          }
        ) => {
          if (
            process.platform ===
            "darwin"
          )
            return;
          if (
            !mainWindow ||
            mainWindow.isDestroyed()
          )
            return;

          // Electron throws on a colour it cannot parse, and a theme in the
          // renderer could carry oklch or a colour name.
          const isHex = (v: unknown) =>
            typeof v === "string" &&
            /^#[0-9a-f]{6}$/i.test(v);

          if (
            !isHex(colors?.color) ||
            !isHex(colors?.symbolColor)
          )
            return;

          try {
            mainWindow.setTitleBarOverlay(
              {
                color: colors.color,
                symbolColor:
                  colors.symbolColor,
                height:
                  TITLEBAR_OVERLAY_HEIGHT,
              }
            );
          } catch {
            // Not every platform build implements it, and a titlebar that
            // keeps its old colours is not a reason to take anything down.
          }
        }
      );

      ipcMain.on(
        "set-voice-state",
        (_event, next: VoiceState) => {
          const changed =
            next.inVoice !==
              voiceState.inVoice ||
            next.muted !==
              voiceState.muted ||
            next.deafened !==
              voiceState.deafened ||
            next.serverName !==
              voiceState.serverName;

          if (!changed) return;

          const joinedOrLeftVoice =
            next.inVoice !==
            voiceState.inVoice;

          voiceState = next;

          if (joinedOrLeftVoice) {
            setRendererThrottling(
              !next.inVoice
            );
            setSleepBlocked(next.inVoice);
          }

          refreshTray();
        }
      );

      ipcMain.handle(
        "get-start-with-windows-supported",
        () => canOpenAtLogin
      );

      ipcMain.handle(
        "get-start-with-windows",
        () => startWithWindows
      );

      ipcMain.on(
        "set-start-with-windows",
        (_event, enabled: boolean) => {
          startWithWindows =
            !!enabled;

          writeConfig({
            startWithWindows,
          });

          applyStartWithWindowsSetting(
            startWithWindows
          );
        }
      );

      ipcMain.handle(
        "get-start-minimized-on-login",
        () =>
          startMinimizedOnLogin
      );

      ipcMain.on(
        "set-start-minimized-on-login",
        (_event, enabled: boolean) => {
          startMinimizedOnLogin =
            !!enabled;

          writeConfig({
            startMinimizedOnLogin,
          });
        }
      );

      ipcMain.handle(
        "get-hardware-acceleration",
        () =>
          hardwareAcceleration
      );

      ipcMain.on(
        "set-hardware-acceleration",
        (_event, enabled: boolean) => {
          writeConfig({
            hardwareAcceleration:
              enabled,
          });

          isQuitting = true;
          quitHasItsOwnPlan = true;
          app.relaunch();
          app.quit();
        }
      );

      // ── Per-user file store ────────────────────────────────────────

      ipcMain.handle(
        "user-store:load",
        (_event, userId: string) =>
          loadUser(userId)
      );

      ipcMain.on(
        "user-store:set",
        (
          _event,
          userId: string,
          key: string,
          value: unknown
        ) => {
          patchUser(
            userId,
            key,
            value
          );
        }
      );

      ipcMain.on(
        "user-store:save",
        (
          _event,
          userId: string,
          data: Record<
            string,
            unknown
          >
        ) => {
          saveUser(
            userId,
            data
          );
        }
      );

      // ── Secrets at rest ────────────────────────────────────────────

      // The seed in iCloud Keychain, shared with the iPhone app (GRYT-1881). Only a build signed with
      // the keychain group can reach it; anything else reads null and writes nothing.
      ipcMain.handle("synced-seed:read", () => syncedSeedAddon()?.read() ?? null);
      ipcMain.handle("synced-seed:write", (_event, hex: unknown) =>
        typeof hex === "string" && /^[0-9a-f]{64}$/.test(hex) ? (syncedSeedAddon()?.write(hex) ?? false) : false,
      );

      ipcMain.handle(
        "secret:available",
        () => {
          try {
            return safeStorage.isEncryptionAvailable();
          } catch {
            return false;
          }
        }
      );

      ipcMain.handle(
        "secret:seal",
        (_event, plain: string) => {
          return safeStorage
            .encryptString(plain)
            .toString("base64");
        }
      );

      ipcMain.handle(
        "secret:unseal",
        (_event, sealed: string) => {
          return safeStorage.decryptString(
            Buffer.from(
              sealed,
              "base64"
            )
          );
        }
      );

      ipcMain.handle(
        "global-store:load",
        () => loadGlobalStore()
      );

      ipcMain.on(
        "global-store:set",
        (
          _event,
          key: string,
          value: unknown
        ) => {
          setGlobalValue(
            key,
            value
          );
        }
      );

      ipcMain.on(
        "global-store:delete",
        (_event, key: string) => {
          deleteGlobalValue(key);
        }
      );

      ipcMain.on(
        "global-store:save",
        (
          _event,
          data: Record<
            string,
            unknown
          >
        ) => {
          saveGlobalStore(data);
        }
      );

      // ── Addons ────────────────────────────────────────────────────

      ipcMain.handle(
        "addons:list",
        () => getAddons()
      );

      // On open rather than on a timer: a check that only runs when somebody is
      // looking cannot spend a rate limit in the background.
      ipcMain.handle(
        "addons:check-updates",
        () => checkAddonUpdates()
      );

      ipcMain.handle(
        "addons:open-folder",
        () =>
          shell.openPath(
            getAddonsDir()
          )
      );

      ipcMain.handle(
        "addons:resolve-asset",
        (
          _event,
          addonId: string,
          relativePath: string
        ) => {
          if (
            !addonId ||
            !relativePath ||
            addonId.includes("..") ||
            relativePath.includes(
              ".."
            ) ||
            relativePath.startsWith(
              "/"
            ) ||
            relativePath.startsWith(
              "\\"
            )
          ) {
            throw new Error(
              "Invalid addon asset path"
            );
          }

          const normalizedRelativePath =
            relativePath.replace(
              /\\/g,
              "/"
            );

          const normalizedPath =
            `/addons/${addonId}/${normalizedRelativePath}`;

          const resolvedPath =
            resolveAddonFilePath(
              normalizedPath
            );

          if (
            !resolvedPath ||
            !existsSync(
              resolvedPath
            ) ||
            !statSync(
              resolvedPath
            ).isFile()
          ) {
            throw new Error(
              `Addon asset not found: ${addonId}/${relativePath}`
            );
          }

          if (
            process.env
              .VITE_DEV_SERVER_URL
          ) {
            const devBase =
              process.env.VITE_DEV_SERVER_URL.replace(
                /\/$/,
                ""
              );

            return `${devBase}${normalizedPath}`;
          }

          if (!localServerUrl) {
            throw new Error(
              "Local addon asset server is not running"
            );
          }

          return `${localServerUrl}${normalizedPath}`;
        }
      );

      onAddonsChanged(
        (addons) => {
          mainWindow?.webContents.send(
            "addons-changed",
            addons
          );
        }
      );

      watchAddons();

      // Windows only: on a Mac this would remove a login item somebody added in System Settings.
      if (process.platform === "win32") applyStartWithWindowsSetting(startWithWindows);

      const launchedFromAutoStart =
        process.argv.includes(
          AUTO_START_ARG
        ) ||
        (() => {
          try {
            return (
              app.getLoginItemSettings()
                .wasOpenedAtLogin ===
              true
            );
          } catch {
            return false;
          }
        })();

      startHiddenOnLaunch =
        launchedFromAutoStart &&
        startMinimizedOnLogin;

      if (
        !process.env
          .VITE_DEV_SERVER_URL
      ) {
        try {
          localServerUrl =
            await startLocalServer();
        } catch (err) {
          // Said here rather than left to fail later. Carrying on without the
          // port produces a window that opens, looks right and cannot sign in.
          if (
            err instanceof
            AuthPortUnavailableError
          ) {
            dialog.showErrorBox(
              "Gryt is already running",
              `${err.message}\n\nClose the other copy of Gryt and open it ` +
                `again. If none is open, something else on this machine is ` +
                `using port ${err.port}.`
            );

            app.quit();
            return;
          }

          throw err;
        }

        startupLog(
          `Local server started: ${localServerUrl}`
        );
      }

      startupLog(
        "uiohook deferred until a hotkey is set"
      );

      // ── Native audio capture IPC ──────────────────────────────────

      ipcMain.handle(
        "native-audio-capture-available",
        () => {
          return isNativeAudioCaptureAvailable();
        }
      );

      ipcMain.handle(
        "start-native-audio-capture",
        (
          _event,
          sourceId?: string
        ) => {
          if (!mainWindow) {
            return false;
          }

          return startNativeAudioCapture(
            mainWindow,
            sourceId
          );
        }
      );

      ipcMain.on(
        "stop-native-audio-capture",
        () => {
          stopNativeAudioCapture();
        }
      );

      ipcMain.handle(
        "per-application-audio-supported",
        () => {
          return supportsPerApplicationAudio();
        }
      );

      // An empty list puts the share back on everything except Gryt.
      ipcMain.handle(
        "set-audio-capture-applications",
        (
          _event,
          sourceIds: string[]
        ) => {
          if (!mainWindow) {
            return [];
          }

          return setAudioCaptureApplications(
            mainWindow,
            Array.isArray(sourceIds) ? sourceIds : []
          );
        }
      );

      ipcMain.on("native-audio-per-source", (_event, on: unknown) => {
        setPerSourceAudio(on === true);
      });

      ipcMain.handle(
        "list-audio-capture-sources",
        () => {
          return listAudioCaptureSources();
        }
      );

      ipcMain.handle(
        "native-screen-capture:available",
        () => {
          return isNativeScreenCaptureAvailable();
        }
      );

      ipcMain.handle(
        "native-screen-capture:start",
        async (
          _event,
          monitorIndex: number,
          fps: number,
          maxWidth?: number,
          maxHeight?: number,
          bitrate?: number,
          codec?: string
        ) => {
          if (!mainWindow) {
            return {
              success: false,
            };
          }

          return startNativeScreenCapture(
            mainWindow,
            monitorIndex,
            fps,
            maxWidth,
            maxHeight,
            bitrate,
            codec
          );
        }
      );

      ipcMain.on(
        "native-screen-capture:stop",
        () => {
          stopNativeScreenCapture();
        }
      );

      // ── Embedded server ───────────────────────────────────────────

      ipcMain.handle(
        "embedded-server:available",
        () =>
          isEmbeddedServerAvailable()
      );

      ipcMain.handle(
        "embedded-server:info",
        () =>
          getEmbeddedServerInfo()
      );

      ipcMain.handle(
        "embedded-server:create",
        async (
          _event,
          serverName: string,
          lanDiscoverable: boolean,
          port?: number
        ) => {
          if (!mainWindow) {
            return null;
          }

          return createAndStartServer(
            mainWindow,
            serverName,
            lanDiscoverable,
            port
          );
        }
      );

      ipcMain.handle(
        "embedded-server:suggest-port",
        () => suggestServerPort()
      );

      ipcMain.handle(
        "embedded-server:check-port",
        (_event, port: number) =>
          isPortAvailable(port)
      );

      ipcMain.handle(
        "embedded-server:start",
        async (
          _event,
          id: string
        ) => {
          if (!mainWindow) {
            return null;
          }

          return startExistingServer(
            mainWindow,
            id
          );
        }
      );

      ipcMain.handle(
        "embedded-server:stop",
        (_event, id: string) =>
          stopServer(id)
      );

      ipcMain.handle(
        "embedded-server:dismiss-error",
        (_event, id: string) =>
          dismissEmbeddedServerError(
            id
          )
      );

      ipcMain.handle(
        "embedded-server:delete",
        async (
          _event,
          id: string
        ) =>
          deleteServer(id)
      );

      ipcMain.handle(
        "embedded-server:status",
        () => getAllStates()
      );

      ipcMain.handle(
        "embedded-server:update-advertised-addresses",
        (
          _event,
          id: string,
          addresses: string[]
        ) =>
          updateServerAdvertisedAddresses(
            id,
            addresses
          )
      );

      ipcMain.handle(
        "embedded-server:update-ports",
        (
          _event,
          id: string,
          ports: { serverPort?: number; sfuPort?: number; mediaPort?: number }
        ) =>
          updateServerPortsFor(
            id,
            ports
          )
      );

      ipcMain.handle(
        "embedded-server:logs",
        (_event, id?: string) =>
          getEmbeddedServerLogs(
            id
          )
      );

      ipcMain.handle(
        "embedded-server:clear-logs",
        (_event, id?: string) => {
          clearEmbeddedServerLogs(
            id
          );
        }
      );

      ipcMain.handle(
        "embedded-server:get-auto-start",
        (_event, id: string) =>
          getAutoStart(id)
      );

      ipcMain.on(
        "embedded-server:set-auto-start",
        (
          _event,
          id: string,
          enabled: boolean
        ) => {
          setAutoStart(
            id,
            enabled
          );
        }
      );

      createMainWindow();
      startupLog(
        "Main window created"
      );

      createTray();
      startupLog(
        "Tray created"
      );

      if (
        process.env
          .VITE_DEV_SERVER_URL
      ) {
        startupLog(
          "Dev mode — skipping the update check"
        );

        mainWindow?.show();
      } else if (startHiddenOnLaunch) {
        startupLog(
          "Starting hidden (auto-start)"
        );

        initBackgroundUpdater(true);
        prepareRuntimeInBackground();

        if (!updatesComeFromAStore) {
          void pinFeedToNewestCompleteRelease()
            .catch(pinFailed)
            .then((pin) => {
              /* A failed lookup waits for the interval check, which reads
                 releases.atom and spends none of the API's hourly 60. */
              if (pin.kind !== "pinned") return;

              /* Through `offer` like every other check, so it downloads only with
                 automatic updates on (GRYT-1206). */
              offerRelease(pin.release);
            });
        }
      } else {
        /* Open the window and look for updates behind it: a second path used to
           relaunch into a splash and download before showing anything. */

        /* Waited for: an empty frame that fills in a second later just moves the
           wait somewhere more visible. createMainWindow has a 20s fallback. */
        const shown = () => {
          showMain();
          prepareRuntimeInBackground();
        };

        if (
          mainWindow &&
          !mainWindow.webContents.isLoading()
        ) {
          shown();
        } else {
          mainWindow?.webContents.once(
            "did-stop-loading",
            shown
          );
        }

        startupLog(
          "Main window shown"
        );

        initBackgroundUpdater(false);

        /* Late enough to be out of the way, early enough that somebody who opens
           Gryt and closes it still hears about a release. */
        setTimeout(
          () => checkForUpdatesInBackground("launch"),
          LAUNCH_UPDATE_CHECK_DELAY_MS
        );
      }

      /** After the startup branching on purpose: a process that quits to install
          another update never reaches here, and a healthy one does. */
      cleanupLegacyWindowsInstallBackup();

      // ── Embedded server auto-start ─────────────────────────────────

      if (mainWindow) {
        autoStartIfNeeded(
          mainWindow
        ).catch((err) => {
          startupLog(
            `Embedded server auto-start failed: ${err}`
          );
        });
      }

      // ── Embed origin fix ───────────────────────────────────────────

      const embedOriginMap:
        [string[], string][] = [
        [
          [
            "https://*.youtube.com/*",
            "https://*.youtube-nocookie.com/*",
            "https://*.googlevideo.com/*",
            "https://*.ytimg.com/*",
          ],
          "https://www.youtube-nocookie.com",
        ],

        [
          [
            "https://*.vimeo.com/*",
            "https://*.vimeocdn.com/*",
          ],
          "https://player.vimeo.com",
        ],

        [
          [
            "https://clips.twitch.tv/*",
          ],
          "https://clips.twitch.tv",
        ],

        [
          [
            "https://*.twitch.tv/*",
            "https://*.twitchcdn.net/*",
            "https://*.jtvnw.net/*",
          ],
          "https://player.twitch.tv",
        ],

        [
          [
            "https://*.spotify.com/*",
            "https://*.spotifycdn.com/*",
          ],
          "https://open.spotify.com",
        ],

        [
          [
            "https://*.tiktok.com/*",
            "https://*.tiktokcdn.com/*",
          ],
          "https://www.tiktok.com",
        ],

        [
          [
            "https://*.instagram.com/*",
            "https://*.cdninstagram.com/*",
          ],
          "https://www.instagram.com",
        ],

        [
          [
            "https://*.soundcloud.com/*",
            "https://*.sndcdn.com/*",
          ],
          "https://w.soundcloud.com",
        ],
      ];

      const allEmbedPatterns =
        embedOriginMap.flatMap(
          ([patterns]) => patterns
        );

      session.defaultSession.webRequest.onBeforeSendHeaders(
        {
          urls: allEmbedPatterns,
        },
        (
          details,
          callback
        ) => {
          const existingOrigin =
            details.requestHeaders[
              "Origin"
            ];

          if (
            existingOrigin &&
            existingOrigin.startsWith(
              "https://"
            )
          ) {
            callback({
              requestHeaders:
                details.requestHeaders,
            });
            return;
          }

          for (
            const [
              patterns,
              origin,
            ] of embedOriginMap
          ) {
            if (
              patterns.some(
                (pattern) =>
                  matchUrlPattern(
                    pattern,
                    details.url
                  )
              )
            ) {
              details.requestHeaders[
                "Referer"
              ] = origin + "/";

              details.requestHeaders[
                "Origin"
              ] = origin;

              break;
            }
          }

          callback({
            requestHeaders:
              details.requestHeaders,
          });
        }
      );

      session.defaultSession.webRequest.onHeadersReceived(
        {
          urls: allEmbedPatterns,
        },
        (
          details,
          callback
        ) => {
          const headers = {
            ...details.responseHeaders,
          };

          for (
            const key of Object.keys(
              headers
            )
          ) {
            if (
              key.toLowerCase() ===
              "content-security-policy"
            ) {
              delete headers[key];
            }
          }

          callback({
            responseHeaders:
              headers,
          });
        }
      );

      // ── Screen capture ─────────────────────────────────────────────

      session.defaultSession.setDisplayMediaRequestHandler(
        (
          _request,
          callback
        ) => {
          desktopCapturer
            .getSources({
              types: ["screen"],
            })
            .then(
              (sources) => {
                /* Wayland can return nothing, and calling back with an undefined
                   source fails the request silently. */
                if (sources.length === 0) {
                  console.warn(
                    "[screen] no capture sources; session is",
                    process.env.XDG_SESSION_TYPE ?? "unknown"
                  );
                  callback({});
                  return;
                }

                callback({
                  video: sources[0],
                  /* Windows only: elsewhere it is a second capture request, and
                     under xdg-desktop-portal a second permission dialog. */
                  ...(process.platform === "win32"
                    ? { audio: "loopback" as const }
                    : {}),
                });
              }
            );
        }
      );

      ipcMain.handle(
        "get-screen-capture-access",
        () => {
          if (
            process.platform !==
            "darwin"
          ) {
            return "granted";
          }

          return systemPreferences.getMediaAccessStatus(
            "screen"
          );
        }
      );

      ipcMain.handle(
        "get-desktop-sources",
        async () => {
          const sources =
            await desktopCapturer.getSources(
              {
                types: [
                  "screen",
                  "window",
                ],
                thumbnailSize: {
                  width: 320,
                  height: 180,
                },
                fetchWindowIcons: true,
              }
            );

          const displays =
            screen.getAllDisplays();

          const ownSourceIds = new Set(
            BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId())
          );

          return sources.map(
            (source) => {
              const isScreen =
                source.id.startsWith(
                  "screen:"
                );

              let width:
                | number
                | undefined;

              let height:
                | number
                | undefined;

              // display_id, not the id's number: on macOS that number is a CGDirectDisplayID, not an index.
              const display = isScreen
                ? displays.find((d) => String(d.id) === source.display_id) ?? displays[parseInt(source.id.split(":")[1], 10)]
                : undefined;

              if (display) {
                width = Math.round(display.size.width * display.scaleFactor);
                height = Math.round(display.size.height * display.scaleFactor);
              }

              return {
                id: source.id,
                name: display
                  ? `Screen ${displays.indexOf(display) + 1} · ${width}×${height}`
                  : source.name,
                thumbnail:
                  source.thumbnail.toDataURL(),
                // macOS hands back an empty 0×0 image for every window, even with fetchWindowIcons.
                appIcon:
                  source.appIcon && !source.appIcon.isEmpty()
                    ? source.appIcon.toDataURL()
                    : "",
                // Gryt's own windows, so the picker can keep their sound off.
                own: ownSourceIds.has(source.id),
                sourceType:
                  isScreen
                    ? ("screen" as const)
                    : ("window" as const),
                width,
                height,
              };
            }
          );
        }
      );

      // ── IPC handlers ───────────────────────────────────────────────

      ipcMain.on(
        "auth:open-external",
        (_event, url: string) => {
          /* Sign-in comes back through `gryt://`, so a moved AppImage makes this
             one-way. Asked here, since at startup the handler is fresh. */
          void warnIfAppImageMoved().then((proceed) => {
            if (proceed) shell.openExternal(url);
          });
        }
      );

      if (pendingDeepLinkUrl) {
        handleDeepLink(
          pendingDeepLinkUrl
        );

        pendingDeepLinkUrl =
          null;
      }

      // ── LAN server discovery ──────────────────────────────────────

      if (mainWindow) {
        const stopLanDiscovery =
          startLanDiscovery(
            mainWindow,
            startupLog
          );

        app.on(
          "before-quit",
          stopLanDiscovery
        );

        ipcMain.handle(
          "lan:get-servers",
          () =>
            getDiscoveredLanServers()
        );

        ipcMain.on(
          "lan:rescan",
          () =>
            rescanLanServers()
        );
      }

      ipcMain.on(
        "check-for-updates",
        () => {
          if (updatesComeFromAStore) {
            checkForUpdatesInBackground("settings", true);
            return;
          }

          /* Something is held already, so the question is whether a newer release
             replaces it. The background check answers that without the API. */
          if (updates.held()) {
            checkForUpdatesInBackground("settings", true);
            return;
          }

          void pinFeedToNewestCompleteRelease()
            .catch(pinFailed)
            .then((pin) => {
              /* Answered here: an unpinned check reaches the github provider,
                 which on beta says "No published versions on GitHub". */
              if (pin.kind !== "pinned") {
                if (pin.kind === "nothing-to-install") {
                  sendToMain("not-available", {
                    version: app.getVersion(),
                  });
                } else {
                  sendToMain("error", {
                    message: lookupFailedMessage(pin, Date.now(), (at) =>
                      clockTime(at, app.getLocale())
                    ),
                  });
                }

                return;
              }

              /* Past the rollout slice, since somebody asked. `asked` stays false off
                 Windows, so this press still respects Automatic updates elsewhere. */
              offerRelease(pin.release, { bypassRollout: true, asked: updatesAreManagedByWindows });
            });
        }
      );

      ipcMain.on(
        "download-update",
        () => downloadAnnouncedRelease()
      );

      /* The toast is React state and the announcement a one-shot message, so a
         reload cleared it for good. The renderer asks on mount instead. */
      ipcMain.on(
        "replay-update-status",
        () => {
          if (storeAnnouncedVersion) {
            sendToMain("announced", { version: storeAnnouncedVersion, from: app.getVersion(), storeManaged: true });
            return;
          }

          const held = updates.held();

          if (held) {
            announceRelease(held.version);
            return;
          }

          if (announcedVersion) {
            announceRelease(announcedVersion);
          }
        }
      );

      /* Asked for before there is anything to install, this starts the download and
         installs once it lands, rather than restart into nothing. */
      ipcMain.on(
        "restart-for-update",
        () => installNewestUpdate()
      );

      // uiohook is missing on some Linux setups and needs Accessibility on macOS,
      // so the renderer falls back to its own window listeners.
      ipcMain.handle(
        "hotkeys-set",
        (
          _event,
          bindings: Partial<Record<HotkeyAction, string>>
        ): boolean => {
          registerHotkeys(bindings);

          if (hotkeyBindings.size === 0) return uiohookRunning;
          if (uiohookRunning) return true;

          if (process.platform === "darwin") {
            systemPreferences.isTrustedAccessibilityClient(true);
          }

          try {
            return ensureUiohook();
          } catch (err) {
            console.warn(
              `uiohook start failed: ${
                err instanceof Error ? err.message : String(err)
              }`
            );

            return false;
          }
        }
      );

      /* `silent` always, since the app plays its own sound from the same event.
         The icon is explicit because an unregistered AppImage has no entry. */
      ipcMain.on(
        "show-notification",
        (
          _event,
          payload: {
            title?: string;
            body?: string;
            destination?: { host: string; channelId: string };
          }
        ) => {
          if (!Notification.isSupported()) return;
          if (!payload?.title) return;

          const notification = new Notification({
            title: payload.title,
            body: payload.body || "",
            icon: appIcon,
            silent: true,
          });

          notification.on("click", () => {
            if (!mainWindow) return;
            if (!mainWindow.isVisible()) mainWindow.show();
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();

            const destination = payload.destination;
            if (destination?.host && destination.channelId) {
              mainWindow.webContents.send("notification-click", destination);
            }
          });

          notification.show();
        }
      );

      ipcMain.on(
        "set-badge-count",
        (
          _event,
          count: number
        ) => {
          app.setBadgeCount(count);

          if (mainWindow) {
            mainWindow.flashFrame(
              count > 0
            );
          }
        }
      );

      // A ring flashes the taskbar or bounces the dock until it's answered (GRYT-2010).
      ipcMain.on("flash-frame", (_event, on: boolean) => {
        mainWindow?.flashFrame(on === true);
      });

      ipcMain.on(
        "toggle-always-on-top",
        (
          event,
          pinned: boolean,
          windowTitle?: string
        ) => {
          let win:
            | BrowserWindow
            | null = null;

          if (windowTitle) {
            win =
              BrowserWindow.getAllWindows().find(
                (window) =>
                  window.getTitle() ===
                  windowTitle
              ) ?? null;
          }

          if (!win) {
            win =
              BrowserWindow.fromWebContents(
                event.sender
              );
          }

          if (win) {
            // "screen-saver" and every workspace, so a pinned window stays over a fullscreen game too.
            win.setAlwaysOnTop(
              pinned,
              "screen-saver"
            );
            win.setVisibleOnAllWorkspaces(
              pinned,
              { visibleOnFullScreen: true }
            );
          }
        }
      );

      app.on(
        "activate",
        () => {
          if (mainWindow) {
            if (
              !mainWindow.isVisible()
            ) {
              mainWindow.show();
            }

            mainWindow.focus();
          } else {
            const createdWindow =
              createMainWindow();

            createdWindow.show();
          }
        }
      );
    })
    .catch((err: unknown) => {
      const msg =
        err instanceof Error
          ? err.message
          : String(err);

      startupLog(
        `FATAL startup error: ${
          err instanceof Error
            ? err.stack ??
              err.message
            : msg
        }`
      );

      dialog.showErrorBox(
        "Gryt — Failed to Start",
        `${msg}\n\nCheck gryt-startup.log in the app data folder for details.`
      );

      app.exit(1);
    });

  app.on(
    "child-process-gone",
    (_event, details) => {
      startupLog(
        `Child process gone: type=${details.type} reason=${details.reason}`
      );

      if (
        details.type === "GPU" &&
        details.reason !==
          "clean-exit"
      ) {
        startupLog(
          "GPU process crashed — consider disabling hardware acceleration"
        );
      }
    }
  );

  app.on(
    "before-quit",
    () => {
      isQuitting = true;
    }
  );

  app.on(
    "window-all-closed",
    () => {
      if (
        process.platform !==
        "darwin"
      ) {
        app.quit();
      }
    }
  );

  app.on(
    "will-quit",
    () => {
      console.log(
        "[Main] will-quit: flushing stores and cleaning up"
      );

      flushUserStore();
      flushGlobalStore();
      closeMediaSandbox();

      if (uiohookRunning) {
        uiohookLib?.uIOhook.stop();
        uiohookRunning = false;
      }

      localServer?.close();
      localServer = null;

      // Removes the socket file before this returns; the close finishes on its own.
      void presenceSource?.stop();

      cleanupOnQuit();
    }
  );
}
