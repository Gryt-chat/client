import "./style.css";
import { createGrytTheme, grytPresets } from "@gryt/ui";
import ReactDOM from "react-dom/client";

/* The product uses the reader's locale; this machine is Norwegian and the blog
   is in English, so the screenshot forces one. Harness only. */
const realFormat = Date.prototype.toLocaleDateString;
Date.prototype.toLocaleDateString = function (_l?: unknown, o?: unknown) {
  return realFormat.call(this, "en-GB", o as Intl.DateTimeFormatOptions);
};
import { WhatsNewDialog } from "./packages/socket/src/components/WhatsNewDialog";

const root = document.documentElement;
root.classList.add("dark");
root.style.colorScheme = "dark";
for (const [n, v] of Object.entries(createGrytTheme({ ...grytPresets[0], appearance: "dark" }) as Record<string, string>))
  root.style.setProperty(n, v);
document.body.style.cssText = "background:var(--gryt-bg);margin:0";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <WhatsNewDialog
    version="1.11.0"
    date="2026-09-09"
    line="Gryt says what changed the first time you open a new version."
    changes={[
      { kind: "new", text: "Gryt says what changed the first time you open a new version, sorted into what is new, what is fixed and anything about security." },
      { kind: "fixed", text: "Voice no longer sends your microphone twice when a connection rebuilds." },
      { kind: "fixed", text: "Messages in a thread sit in from the panel edge instead of against it." },
      { kind: "changed", text: "Links are underlined wherever they appear, rather than only under the pointer." },
    ]}
    onClose={() => {}}
  />,
);
