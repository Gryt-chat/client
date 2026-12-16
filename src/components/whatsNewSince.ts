/** One release as the site's changelog.json has it. */
export interface Release {
  version: string;
  date: string;
  line: string;
  changes?: { kind: string; area?: string; text: string; thanks?: string }[];
  channel?: string;
  note?: boolean;
  /** Slug of the blog post telling this release's story, where there is one. */
  post?: string;  /** A picture for the release, a gryt.chat URL: its own, or its post's. */
  image?: string;
  /** Who paid for this release, shown on its own line. */
  sponsor?: string;
}

export interface ReleasesToShow {
  /** Newest first. Empty while the running version has no line yet. */
  releases: Release[];
  /** The version they are newer than, when there is more than one. */
  since: string | null;
  /** More releases matched than fit, so the rest are on the site. */
  capped: boolean;
}

/** More than this and the dialog is a changelog; the site already is one. */
export const MAX_RELEASES = 10;

type Parsed = { core: number[]; pre: string[] };

function parse(version: string): Parsed | null {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
  if (!m) return null;
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split(".") : [] };
}

/** Semver precedence: a prerelease sits below its release, numeric parts compare as numbers. */
export function compareVersions(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return NaN;

  for (let i = 0; i < 3; i++) {
    if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  }

  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;

  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn) return Number(p) - Number(q);
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

const coreOf = (version: string) => version.split("-")[0];

/**
 * Every beta of one version as a single entry, under the newest beta's version (GRYT-2029).
 * Their lines each told only their own step, so the folded entry has none; its changes say it all.
 */
export function foldBetas(newestFirst: Release[]): Release[] {
  const out: Release[] = [];
  for (const r of newestFirst) {
    const last = out[out.length - 1];
    const sameBeta = last && r.channel === "beta" && last.channel === "beta" && coreOf(r.version) === coreOf(last.version);
    if (!sameBeta) {
      out.push(r);
      continue;
    }
    const seen = new Set((last.changes ?? []).map((c) => c.text));
    const changes = [...(last.changes ?? []), ...(r.changes ?? []).filter((c) => !seen.has(c.text))];
    // Betas from before changes had kinds have only their lines, so the newest one stays.
    out[out.length - 1] = { ...last, line: changes.length ? "" : last.line, changes };
  }
  return out;
}

/**
 * The releases between the last one somebody saw and the one they are running.
 * Beta lines only reach a beta build; anything odd falls back to the running one.
 */
export function releasesToShow(
  app: Release[],
  seen: string | null,
  running: string,
  beta: boolean,
): ReleasesToShow {
  const found = app.find((r) => r.version === running);
  if (!found) return { releases: [], since: null, capped: false };

  /* A beta stands for every beta of its version so far, so it never shows one step alone. */
  const current = found.channel === "beta"
    ? foldBetas(app
      .filter((r) => r.channel === "beta" && coreOf(r.version) === coreOf(running) && compareVersions(r.version, running) <= 0)
      .filter((r, i, all) => all.findIndex((o) => o.version === r.version) === i)
      .sort((a, b) => compareVersions(b.version, a.version)))[0]
    : found;
  const only = { releases: [current], since: null, capped: false };
  if (seen === null) return only;

  const between = app
    .filter((r) => beta || r.channel !== "beta" || r.version === running)
    .filter((r) => compareVersions(r.version, seen) > 0 && compareVersions(r.version, running) <= 0)
    .filter((r, i, all) => all.findIndex((o) => o.version === r.version) === i)
    .sort((a, b) => compareVersions(b.version, a.version));

  /* A downgrade or a seen value that isn't a version leaves nothing between. */
  if (between.length <= 1) return only;

  const folded = foldBetas(between);
  return {
    releases: folded.slice(0, MAX_RELEASES),
    since: seen,
    capped: folded.length > MAX_RELEASES,
  };
}

/** The releases a server has not updated to yet, and whether more matched than fit. */
export interface ReleasesAhead {
  /** Newest first. Empty when the site has no line for any of them yet. */
  releases: Release[];
  capped: boolean;
}

/**
 * The lines after the version a server runs, up to the newest it could move to.
 * Beta lines only for a server on the beta channel, as for the app.
 */
export function releasesAhead(list: Release[], running: string, latest: string, beta: boolean): ReleasesAhead {
  const ahead = list
    .filter((r) => beta || r.channel !== "beta")
    .filter((r) => compareVersions(r.version, running) > 0 && compareVersions(r.version, latest) <= 0)
    .filter((r, i, all) => all.findIndex((o) => o.version === r.version) === i)
    .sort((a, b) => compareVersions(b.version, a.version));

  const folded = foldBetas(ahead);
  return { releases: folded.slice(0, MAX_RELEASES), capped: folded.length > MAX_RELEASES };
}
