/* eslint-env node */

// A DM's theme from the server moves only the allowlisted app variables and the bubbles, per mode.

import assert from "node:assert/strict";

import { dmThemeCss } from "../src/packages/socket/src/utils/dmThemeOverride.ts";

const ocean = { id: "custom", sent: { kind: "gradient", from: "#1d4ed8", to: "#0369a1" }, received: "#1e3a5f", background: { kind: "gradient", from: "#0b1e3d", to: "#0c3b52" } };
const vars = (css: string | null) => Object.fromEntries([...(css ?? "").matchAll(/(--[\w-]+): ([^;]+) !important;/g)].map((m) => [m[1], m[2]]));

const dark = vars(dmThemeCss({ theme: ocean }, "dark"));
const light = vars(dmThemeCss({ theme: ocean }, "light"));
assert.equal(dark["--gryt-bg"], "#0b1e3d");
assert.equal(light["--gryt-bg"], "#c2d5f4");
assert.equal(dark["--dm-sent"], "linear-gradient(135deg, #1d4ed8, #0369a1)");
assert.equal(light["--dm-received-ink"], "#000000");
assert.equal(dark["--dm-received-ink"], "#ffffff");
assert.ok(dark["--gryt-accent-9"]);

// Main text, status colours, radii and fonts stay the app's; grey text follows the theme.
const allowed = /^--(color-)?gryt-(accent|neutral-1$|neutral-2$|neutral-3$|neutral-11$|neutral-a\d+$|bg$|muted$|surface|on-accent)|^--dm-/;
for (const name of [...Object.keys(dark), ...Object.keys(light)]) assert.match(name, allowed);
assert.ok(dark["--gryt-neutral-11"]);
for (const name of ["--gryt-neutral-12", "--gryt-danger", "--gryt-radius-md", "--gryt-text"]) assert.equal(dark[name], undefined, name);

// A pattern draws behind the messages only (tile patterns wait for their tile), and puts a pill behind the text that sits on it.
assert.doesNotMatch(dmThemeCss({ theme: ocean }, "dark") ?? "", /chat-scroll-container|gryt-on-pattern/);
const patterned = dmThemeCss({ theme: { ...ocean, pattern: { id: "dots", opacity: 40 } } }, "dark") ?? "";
assert.match(patterned, /\.chat-scroll-container \{ background: url\("data:image\/svg\+xml/);
assert.match(patterned, /\.gryt-on-pattern \{ background: rgba\(/);
assert.equal(vars(patterned)["--gryt-bg"], dark["--gryt-bg"]);

assert.equal(dmThemeCss({ theme: { ...ocean, received: "red" } }, "dark"), null);
assert.equal(dmThemeCss({ theme: null }, "dark"), null);
assert.equal(dmThemeCss({}, "light"), null);
assert.equal(dmThemeCss(undefined, "light"), null);

console.log("dm theme: ok");
