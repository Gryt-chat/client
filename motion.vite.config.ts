// Serves motion.html for render-motion.mjs with live reload off, so editing the film never reloads a render mid-run.
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";

import { defineConfig, mergeConfig } from "vite";

import base from "./vite.config";

const TYPES: Record<string, string> = { ".avif": "image/avif", ".webp": "image/webp", ".mp4": "video/mp4", ".webm": "video/webm", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".svg": "image/svg+xml" };

// The film's members point at /api/uploads/files/<name>; these answer from local copies.
const uploads = {
  name: "motion-uploads",
  configureServer(server: { middlewares: { use: (fn: (req: { url?: string }, res: { setHeader: (k: string, v: string) => void; statusCode: number; end: () => void }, next: () => void) => void) => void } }) {
    server.middlewares.use((req, res, next) => {
      // cuteditor.html plays the rendered clips; where they are is the render script's business.
      const clip = req.url?.match(/^\/__clips\/([\w.-]+\.mp4)/);
      const clipFile = clip && process.env.MOTION_CLIPS_DIR && join(process.env.MOTION_CLIPS_DIR, clip[1]);
      const m = clipFile && existsSync(clipFile) ? [clipFile, clip![1]] : req.url?.match(/^\/api\/uploads\/files\/([\w.-]+)/);
      // Then the client's own public files, for Gryt's logo as his avatar.
      let file = clipFile && existsSync(clipFile) ? clipFile : m && [join(__dirname, "public/motion-assets/people", m[1]), join(__dirname, "public/motion-assets/cards", m[1]), join(__dirname, "public", m[1])].find((f) => existsSync(f));
      if (!file) return next();
      // A video avatar's thumbnail is a still, as the real server makes one; an mp4 in an <img> falls back to the initial.
      if (/[?&]thumb=1/.test(req.url ?? "") && file.endsWith(".mp4")) {
        const poster = file.replace(/\.mp4$/, ".poster.jpg");
        if (!existsSync(poster)) execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.5", "-i", file, "-frames:v", "1", "-q:v", "3", poster]);
        file = poster;
      }
      res.setHeader("Content-Type", TYPES[extname(file)] ?? "application/octet-stream");
      // Videos need byte ranges, or the browser plays the first chunk on a loop.
      const size = statSync(file).size, range = /bytes=(\d*)-(\d*)/.exec(String((req as { headers?: Record<string, string> }).headers?.range ?? ""));
      res.setHeader("Accept-Ranges", "bytes");
      if (!range) { res.setHeader("Content-Length", String(size)); return createReadStream(file).pipe(res as never); }
      const start = range[1] ? Number(range[1]) : size - Number(range[2]), end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      res.statusCode = 206;
      res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
      res.setHeader("Content-Length", String(end - start + 1));
      createReadStream(file, { start, end }).pipe(res as never);
    });
  },
};

// The card maker (cards.html) saves here: cards.json and each card's pictures, in assets/cards.
const CARDS = join(__dirname, "public/motion-assets/cards");
type Req = { url?: string; method?: string; on: (e: string, f: (c?: Buffer) => void) => void };
type Res = { setHeader: (k: string, v: string) => void; statusCode: number; end: (b?: string) => void };
const render = { running: false, version: "", log: [] as string[], started: 0, ok: null as boolean | null };
const cards = {
  name: "motion-cards",
  configureServer(server: { middlewares: { use: (fn: (req: Req, res: Res, next: () => void) => void) => void } }) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith("/__cards")) return next();
      // cuteditor.html's Render button: one teaser render at a time, with its log for the progress line.
      if (req.url === "/__cards/render") {
        if (req.method === "POST" && !render.running) {
          const out = join(__dirname, "../..");
          const n = Math.max(0, ...readdirSync(out).map((f) => Number(/^gryt-teaser-v(\d+)\.mp4$/.exec(f)?.[1] ?? 0))) + 1;
          Object.assign(render, { running: true, version: `v${n}`, log: [], started: Date.now(), ok: null });
          const p = spawn("zsh", [join(__dirname, "../scripts/render-teaser.sh"), render.version]);
          const add = (b: Buffer) => render.log.push(...b.toString().split("\n").filter(Boolean).map((l) => l.replace(/^.*\/(?=[^/]+\.mp4)/, "")));
          p.stdout.on("data", add); p.stderr.on("data", add);
          p.on("close", (code) => Object.assign(render, { running: false, ok: code === 0 }));
        }
        res.statusCode = 200; res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify({ ...render, log: render.log.slice(-12), elapsed: render.started ? Math.round((Date.now() - render.started) / 1000) : 0 }));
      }
      mkdirSync(CARDS, { recursive: true });
      const index = join(CARDS, "cards.json");
      const list: { slug: string }[] = existsSync(index) ? JSON.parse(readFileSync(index, "utf8")) : [];
      const reply = (code: number, body: unknown) => { res.statusCode = code; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); };
      // cardtimer.html: the flick's steps and the song timing, read from and saved into both copies of plateCuts.json.
      // cuteditor.html: every cut before the card flick; the flick and themes move as one block after it.
      if (req.url === "/__cards/cuts") {
        const cutsFiles = [join(__dirname, "../film/plateCuts.json"), join(__dirname, "src/motion/plateCuts.json")];
        const cuts = JSON.parse(readFileSync(cutsFiles[0], "utf8")) as { songStart: number; end: number; hold: number; cuts: { t: number; shot: string; in?: number }[] };
        const block = (c: { shot: string }) => c.shot.startsWith("cards-") || c.shot.startsWith("split-");
        const blockStart = Math.min(...cuts.cuts.filter(block).map((c) => c.t));
        if (req.method === "GET") return reply(200, { songStart: cuts.songStart, end: cuts.end, hold: cuts.hold, blockStart, kicks: (cuts as { kicks?: number[] }).kicks ?? [], cuts: cuts.cuts.filter((c) => !block(c)), blacks: (cuts as { blacks?: unknown[] }).blacks ?? [] });
        const body: Buffer[] = [];
        req.on("data", (c) => body.push(c!));
        req.on("end", () => {
          const next = JSON.parse(Buffer.concat(body).toString()) as { cuts: { t: number; shot: string; in?: number }[]; blockStart: number; kicks?: number[] };
          for (const f of cutsFiles) {
            const d = JSON.parse(readFileSync(f, "utf8"));
            const old = Math.min(...d.cuts.filter(block).map((c: { t: number }) => c.t)), shift = next.blockStart - old;
            d.cuts = [...next.cuts, ...d.cuts.filter(block).map((c: { t: number }) => ({ ...c, t: Math.round((c.t + shift) * 1000) / 1000 }))].sort((a, b) => a.t - b.t);
            d.end = Math.round((d.end + shift) * 1000) / 1000;
            if (next.kicks) d.kicks = next.kicks;
            if ((next as { blacks?: unknown[] }).blacks) d.blacks = (next as { blacks?: unknown[] }).blacks;
            writeFileSync(f, JSON.stringify(d, null, 2));
          }
          reply(200, { ok: true });
        });
        return;
      }
      if (req.url === "/__cards/timing") {
        const cutsFiles = [join(__dirname, "../film/plateCuts.json"), join(__dirname, "src/motion/plateCuts.json")];
        const cuts = JSON.parse(readFileSync(cutsFiles[0], "utf8"));
        if (req.method === "GET") return reply(200, { cardSteps: cuts.cardSteps ?? [], cardOrder: cuts.cardOrder ?? [], cardsOff: cuts.cardsOff ?? [], themeCount: cuts.themeCount ?? 24, themeHats: cuts.themeHats ?? 1, themesOn: cuts.themesOn ?? null, themes: cuts.split.themes, songStart: cuts.songStart, start: Math.min(...cuts.cuts.filter((c: { shot: string }) => c.shot.startsWith("cards-")).map((c: { t: number }) => c.t)) });
        const body: Buffer[] = [];
        req.on("data", (c) => body.push(c!));
        req.on("end", () => {
          const next = JSON.parse(Buffer.concat(body).toString()) as Record<string, unknown>;
          const keys = ["cardSteps", "cardOrder", "cardsOff", "themeCount", "themeHats", "themesOn"].filter((k) => next[k] !== undefined);
          for (const f of cutsFiles) { const d = JSON.parse(readFileSync(f, "utf8")); for (const k of keys) d[k] = next[k]; writeFileSync(f, JSON.stringify(d, null, 2)); }
          reply(200, { ok: true });
        });
        return;
      }
      if (req.method === "GET" && req.url === "/__cards/files") return reply(200, readdirSync(CARDS).filter((f) => f.startsWith("card-")).sort());
      if (req.method === "GET") return reply(200, list);
      if (req.method === "DELETE") {
        const slug = req.url.split("/")[2];
        const rest = list.filter((c) => c.slug !== slug);
        writeFileSync(join(CARDS, `cards.${Date.now()}.bak.json`), JSON.stringify(list, null, 2));
        writeFileSync(index, JSON.stringify(rest, null, 2));
        return reply(200, { ok: true });
      }
      const isVideo = (f?: string) => !!f && /\.(mp4|webm)$/.test(f);
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c!));
      req.on("end", () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString());
          // A picked file arrives as a data URL; a pasted path is copied from this Mac. Either way it is kept under a fresh name.
          if (req.url === "/__cards/file") {
            const from = body.path ? String(body.path).replace(/^~/, process.env.HOME ?? "") : String(body.name);
            const name = `card-${Date.now().toString(36)}${extname(from).toLowerCase() || ".png"}`;
            if (body.path) copyFileSync(from, join(CARDS, name));
            else writeFileSync(join(CARDS, name), Buffer.from(String(body.data).split(",")[1], "base64"));
            return reply(200, { fileId: name });
          }
          const card = body.card;
          // Only an explicit update replaces a card; anything else with a taken slug becomes a new one.
          const base = String(card.slug).replace(/[^a-z0-9-]/g, "") || "card";
          let slug = base;
          for (let n = 2; !body.update && list.some((c) => c.slug === slug); n++) slug = `${base}-${n}`;
          if (existsSync(index)) copyFileSync(index, join(CARDS, `cards.${Date.now()}.bak.json`));
          const saved = { ...card, slug, avatarVideo: isVideo(card.avatarFileId), bannerVideo: isVideo(card.bannerFileId) };
          writeFileSync(index, JSON.stringify([...list.filter((c) => c.slug !== slug), saved], null, 2));
          reply(200, saved);
        } catch (e) { res.statusCode = 400; res.end(String(e)); }
      });
    });
  },
};

export default defineConfig(async (env) =>
  mergeConfig(typeof base === "function" ? await base(env) : base, { plugins: [uploads, cards], server: { port: 3778, strictPort: true, hmr: false, watch: null } }),
);
