// The Reel as clips: every shot renders once on its own clock, and plateCuts.json says which shot plays when.
// node scripts/plate-clips.ts <dir> [render|edit|both] [cuts.json]   (run from client/, plate.html served on MOTION_VITE_PORT)
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const dir = process.argv[2] ?? "plate-clips";
const mode = process.argv[3] ?? "both";
type Edit = { name?: string; endShot?: string; songStart: number; clipLen: number; cardsLen?: number; end: number; hold: number; cuts: { t: number; shot: string; in?: number; fade?: boolean }[]; blacks?: { t: number; dur: number; in?: number; out?: number }[]; themesOn?: string[]; split: { panels: string[]; themes: string[]; light: string[]; len?: number } };
const edit = JSON.parse(readFileSync(process.argv[4] ?? `${here}../src/motion/plateCuts.json`, "utf8")) as Edit;
const PORT = Number(process.env.MOTION_VITE_PORT ?? 3790);
const WORKERS = Number(process.env.MOTION_WORKERS ?? 4);
// Every shot id the page knows, so the cut editor can pick any of them.
const ALL = (process.env.MOTION_SHOTS ?? "").split(",").filter(Boolean);
// A card layer is an alpha clip of its own frames of the cards camera, named by them so a moved cut re-renders.
const layerOf = (shot: string, at: number, frames: number) => `layer-${shot.slice(6)}-${at}-${frames}.mov`;

const run = (cmd: string, args: string[], env: Record<string, string> = {}) => new Promise<void>((ok, fail) => {
  spawn(cmd, args, { stdio: "inherit", env: { ...process.env, ...env } }).on("exit", (c) => (c === 0 ? ok() : fail(new Error(`${cmd} exited ${c}`))));
});

const cuts = [...edit.cuts].sort((a, b) => a.t - b.t);
// Theme clips share one camera: a run of them plays as one move, only the theme changes at each cut.
const group = (id: string) => (id.startsWith("themes-") ? "themes" : id.startsWith("split-") ? "split" : id.startsWith("cards-") ? "cards" : id);
// A split cut is three clips stacked: each panel in that theme.
const themeSlug = (theme: string) => theme.toLowerCase().replace(/[^a-z0-9]+/g, "-");
// split-N is step N: all panels show the same theme, every nth of the list so the steps span it.
const panelsOf = (id: string) => {
  const m = /^split-(\d+)$/.exec(id);
  if (!m) return [id];
  const n = edit.split.panels.length, all = edit.split.themes;
  const theme = edit.themesOn?.length ? edit.themesOn[Number(m[1]) % edit.themesOn.length] : all[(Number(m[1]) * n) % all.length];
  return edit.split.panels.map((p) => `${p}-${themeSlug(theme)}`);
};
type Layer = { file: string; shot: string; from: number; frames: number; at: number };
let segments: { shot: string; start: number; dur: number; layers?: Layer[]; fade?: number }[] = [];
cuts.forEach((c, k) => {
  // Whole frames from the absolute times, so rounding never piles up into drift against the song.
  const dur = (Math.round((cuts[k + 1]?.t ?? edit.end) * 60) - Math.round(c.t * 60)) / 60;
  if (dur <= 0) return;
  const prev = segments[segments.length - 1];
  // "fade" keeps the previous shot running and fades it to black until the next cut.
  // After a clip already fading out, one longer fade over both, so it never comes back up.
  if (c.shot === "fade" && prev?.fade) { prev.dur += dur; prev.fade = prev.dur; return; }
  if (c.shot === "fade" && prev) return segments.push({ shot: prev.shot, start: prev.start + prev.dur, dur, fade: dur });
  // Otherwise start a little into the clip so the move is under way, and never run past its end.
  const start = prev && group(prev.shot) === group(c.shot) ? prev.start + prev.dur : Math.max(0, Math.min(c.in ?? 0.3, edit.clipLen - dur));
  // A cut toggled to fade out goes to black over its last half second, or all of it when shorter.
  segments.push({ shot: c.shot, start, dur, fade: c.fade ? Math.min(dur, 0.5) : undefined });
});
// A run of cards- cuts becomes the cards-bg clip with each card's transparent layer over its own span.
segments = segments.reduce<typeof segments>((acc, s) => {
  if (group(s.shot) !== "cards") return [...acc, s];
  if (acc[acc.length - 1]?.shot !== "cards-bg") acc.push({ shot: "cards-bg", start: s.start, dur: 0, layers: [] });
  const bg = acc[acc.length - 1];
  const from = Math.round(bg.dur * 60), frames = Math.round(s.dur * 60), at = Math.round(bg.start * 60) + from;
  bg.layers!.push({ file: layerOf(s.shot, at, frames), shot: s.shot, from, frames, at });
  bg.dur += s.dur;
  return acc;
}, []);
segments.push({ shot: edit.endShot ?? "end", start: 0, dur: edit.hold });
const layers = [...new Map(segments.flatMap((s) => s.layers ?? []).map((l) => [l.file, l])).values()];

// Every clip renders whole, so any order of cuts reuses it; slices fast-forwarded into bad first frames.
const lenOf = (id: string) => (id === (edit.endShot ?? "end") ? edit.hold : group(id) === "cards" ? edit.cardsLen ?? edit.clipLen : edit.split.panels.some((p) => id.startsWith(`${p}-`)) ? edit.split.len ?? edit.clipLen : edit.clipLen);
// A <id>.json marks an old partial render; a clip shorter than its shot was made for another camera move.
const lengthOf = (f: string) => Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).stdout.toString());
const covered = (id: string) => existsSync(`${dir}/${id}.mp4`) && !existsSync(`${dir}/${id}.json`) && lengthOf(`${dir}/${id}.mp4`) >= lenOf(id) - 0.05;
const layerDone = (l: Layer) => existsSync(`${dir}/${l.file}`) && lengthOf(`${dir}/${l.file}`) >= l.frames / 60 - 0.01;

if (mode !== "edit") {
  mkdirSync(dir, { recursive: true });
  const ids = [...new Set([...segments.flatMap((s) => panelsOf(s.shot)), ...ALL])];
  const todo = [
    ...ids.filter((id) => !covered(id)).map((id) => ({ out: `${dir}/${id}.mp4`, query: id, len: lenOf(id), env: {} })),
    ...layers.filter((l) => !layerDone(l)).map((l) => ({ out: `${dir}/${l.file}`, query: `${l.shot}&layer`, len: (l.at + l.frames) / 60, env: { MOTION_ALPHA: "1", MOTION_FROM: String(l.at / 60) } })),
  ];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(WORKERS, todo.length) }, async (_, w) => {
    while (next < todo.length) {
      const job = todo[next++];
      await run("node", [`${here}render-motion.ts`, job.out, String(job.len)], {
        MOTION_NO_AUDIO: "1", MOTION_PORT: String(9500 + w), MOTION_URL: `http://localhost:${PORT}/plate.html?render&shot=${job.query}`, ...job.env,
      });
      if (job.out.endsWith(".mp4")) rmSync(job.out.replace(/\.mp4$/, ".json"), { force: true });
    }
  }));
}

if (mode !== "render") {
  const W = Number(process.env.MOTION_EDIT_W ?? 2160), H = W * 16 / 9;
  const ids = [...new Set(segments.flatMap((s) => panelsOf(s.shot)))];
  const inputs = [...ids.flatMap((id) => ["-i", `${dir}/${id}.mp4`]), ...layers.flatMap((l) => ["-i", `${dir}/${l.file}`])];
  const cards = (s: (typeof segments)[number], n: number) => {
    const S = Math.round(s.start * 60), N = Math.round(s.dur * 60);
    const bg = `[${ids.indexOf("cards-bg")}:v]tpad=stop_mode=clone:stop_duration=${s.dur},trim=start_frame=${S}:end_frame=${S + N},setpts=PTS-STARTPTS,scale=${W}:${H},setsar=1[c${n}_0]`;
    const over = s.layers!.map((l, j) => {
      const i = ids.length + layers.findIndex((o) => o.file === l.file);
      return `[${i}:v]scale=${W}:${H},format=rgba,setpts=PTS-STARTPTS+${l.from}/(60*TB)[l${n}_${j}];[c${n}_${j}][l${n}_${j}]overlay=0:0:eof_action=pass:enable='between(n,${l.from},${l.from + l.frames - 1})'[c${n}_${j + 1}]`;
    });
    return [bg, ...over, `[c${n}_${s.layers!.length}]null[v${n}]`].join(";");
  };
  const cut = (id: string, s: { start: number; dur: number }, tag: string) =>
    `[${ids.indexOf(id)}:v]tpad=stop_mode=clone:stop_duration=${s.dur},trim=start_frame=${Math.round(s.start * 60)}:end_frame=${Math.round(s.start * 60) + Math.round(s.dur * 60)},setpts=PTS-STARTPTS,scale=${W}:${H},setsar=1${tag}`;
  const parts = segments.map((s, n) => {
    const ps = panelsOf(s.shot);
    if (s.layers) return cards(s, n);
    if (ps.length === 1) return cut(ps[0], s, `${s.fade ? `,fade=t=out:st=${(s.dur - s.fade).toFixed(3)}:d=${s.fade}` : ""}[v${n}]`);
    // Each panel is the middle third of its clip, stacked with a thin gap.
    const h = Math.round((H - 2 * 12) / 3 / 2) * 2;
    return `${ps.map((id, j) => `${cut(id, s, "")},crop=${W}:${h}:0:(ih-${h})/2,pad=${W}:${j < 2 ? h + 12 : h}:0:0:black[p${n}_${j}]`).join(";")};${ps.map((_, j) => `[p${n}_${j}]`).join("")}vstack=3,scale=${W}:${H},setsar=1[v${n}]`;
  });
  const graph = `${parts.join(";")};${segments.map((_, n) => `[v${n}]`).join("")}concat=n=${segments.length}:v=1:a=0[o0]`;
  // The black layer: free-standing black on top of the cuts, each fading in and out on its own.
  const blacks = (edit.blacks ?? []).map((b, k) => {
    const fades = [b.in ? `,fade=t=in:st=0:d=${b.in}:alpha=1` : "", b.out ? `,fade=t=out:st=${((Math.round((b.t + b.dur) * 60) - Math.round(b.t * 60)) / 60 - b.out).toFixed(3)}:d=${b.out}:alpha=1` : ""].join("");
    // Whole frames on the edit's own grid: a start between frames left the last frame of the block uncovered.
    const S = Math.round(b.t * 60), E = Math.round((b.t + b.dur) * 60);
    return `color=c=black:s=${W}x${H}:r=60:d=${(E - S + 2) / 60},format=rgba${fades},setpts=PTS-STARTPTS+${S}/(60*TB)[b${k}];[o${k}][b${k}]overlay=0:0:eof_action=pass:enable='between(n,${S},${E - 1})'[o${k + 1}]`;
  });
  const full = [graph, ...blacks, `[o${blacks.length}]null[out]`].join(";");
  const out = `${dir}/${edit.name ?? "teaser"}.mp4`;
  await run("ffmpeg", ["-loglevel", "error", "-y", ...inputs, "-filter_complex", full, "-map", "[out]", "-r", "60", "-c:v", "libx264", "-crf", "14", "-preset", "slow", "-profile:v", "high", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]);
  console.log(`${out}: ${segments.length} segments from ${ids.length} clips at ${W}×${H}; song from ${edit.songStart} s`);
}
