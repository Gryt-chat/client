/* eslint-env node */

// A DM's theme from the server moves only the allowlisted app variables and the bubbles, per mode.

import assert from "node:assert/strict";

import { dmThemeCss } from "../src/packages/socket/src/utils/dmThemeOverride.ts";

const ocean = { id: "ocean", sent: { kind: "gradient", from: "#1d4ed8", to: "#0369a1" }, received: "#1e3a5f", background: { kind: "gradient", from: "#0b1e3d", to: "#0c3b52" } };
const vars = (css: string | null) => Object.fromEntries([...(css ?? "").matchAll(/(--[\w-]+): ([^;]+) !important;/g)].map((m) => [m[1], m[2]]));

const dark = vars(dmThemeCss({ theme: ocean }, "dark"));
const light = vars(dmThemeCss({ theme: ocean }, "light"));
assert.equal(dark["--gryt-bg"], "#0b1e3d");
assert.equal(light["--gryt-bg"], "#eff6ff");
assert.equal(dark["--dm-sent"], "linear-gradient(135deg, #1d4ed8, #0369a1)");
assert.equal(light["--dm-received-ink"], "#000000");
assert.equal(dark["--dm-received-ink"], "#ffffff");
assert.ok(dark["--gryt-accent-9"]);

// Text, status colours, radii and fonts stay the app's.
const allowed = /^--(color-)?gryt-(accent|neutral-1$|neutral-2$|neutral-3$|neutral-a\d+$|bg$|surface|on-accent)|^--dm-/;
for (const name of [...Object.keys(dark), ...Object.keys(light)]) assert.match(name, allowed);
for (const name of ["--gryt-neutral-12", "--gryt-neutral-11", "--gryt-danger", "--gryt-radius-md", "--gryt-text"]) assert.equal(dark[name], undefined, name);

assert.equal(dmThemeCss({ theme: { ...ocean, received: "red" } }, "dark"), null);
assert.equal(dmThemeCss({ theme: null }, "dark"), null);
assert.equal(dmThemeCss({}, "light"), null);
assert.equal(dmThemeCss(undefined, "light"), null);

console.log("dm theme: ok");
