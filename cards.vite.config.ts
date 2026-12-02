// The card maker only: motion's config with @gryt/ui taken from the whole-card-banner build, so the render server keeps the released one.
import { defineConfig, mergeConfig } from "vite";
import motion from "./motion.vite.config";

const UI = "/Users/sivert/dev/gryt/.claude/worktrees/sweet-ardinghelli-098169/ui-preset-icons/packages/ui";
// The film has no live server, so the member list's roles come from the scene (globalThis.__teaserRoles).
const teaserRoles = {
  name: "teaser-roles",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    if (!id.endsWith("hooks/usePermissions.ts")) return;
    return code.replace("export function useServerPermissions(", "function serverPermissions(") +
      "\nexport function useServerPermissions(host: string) { const p = serverPermissions(host); const r = (globalThis as { __teaserRoles?: ServerRoleSummary[] }).__teaserRoles; return r ? { ...p, roles: r } : p; }\n";
  },
};

// The audio settings get a made-up voice instead of a microphone and a call.
const teaserVoice = {
  name: "teaser-voice",
  enforce: "pre" as const,
  resolveId(source: string, importer?: string) {
    if (source === "@gryt/voice" && importer && /settings\/src\/components\/(audioSettings|outputMeters)\.tsx$/.test(importer)) return `${__dirname}/src/motion/voiceStub.ts`;
  },
};

export default defineConfig(async (env) =>
  mergeConfig(await (motion as (e: typeof env) => Promise<object>)(env), {
    plugins: [teaserRoles, teaserVoice],
    resolve: { alias: [{ find: /^@gryt\/ui$/, replacement: `${UI}/dist/index.js` }, { find: /^@gryt\/ui\/(.*\.css)$/, replacement: `${UI}/dist/$1` }, { find: /^@gryt\/ui\/([^.]+)$/, replacement: `${UI}/dist/entries/$1.js` }], dedupe: ["react", "react-dom", "@gryt/theme", "@gryt/owl"] },
  }),
);
