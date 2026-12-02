// First, so every module after it schedules on the film clock when the page renders.
import "./clock";
import "./animatedImages";
import "../style.css";
import "./electronStub";

import { MotionGlobalConfig } from "motion/react";
import { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";

import { setStageScale } from "./stage";
import { Vs } from "./Compare";
import { Duel } from "./Duel";
import { Plate as Teaser, PH as TH, PW as TW } from "./Plate";

/** Fits the 1080×1920 Reel to the window when previewing; a render sets the window to exactly that. */
function Fit() {
  const [s, setS] = useState(1);
  useEffect(() => {
    const fit = () => {
      const v = Math.min(window.innerWidth / TW, window.innerHeight / TH);
      setS(v);
      setStageScale(v);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div style={{ width: TW * s, height: TH * s, overflow: "hidden" }}>
      <div style={{ transform: `scale(${s})`, transformOrigin: "0 0" }}>
        {new URLSearchParams(location.search).get("shot") === "duel" ? <Duel /> : new URLSearchParams(location.search).get("shot")?.startsWith("vs-") ? <Vs /> : <Teaser />}
      </div>
    </div>
  );
}

// The client's layout animations measure boxes through the 3D camera and fling rows off screen.
MotionGlobalConfig.skipAnimations = true;

document.head.insertAdjacentHTML("beforeend", "<style>#stage * { caret-color: transparent !important; }</style>");
ReactDOM.createRoot(document.getElementById("root")!).render(<Fit />);
