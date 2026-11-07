import { avatarSeed, owlAvatarColour, owlAvatarSvg } from "@gryt/owl";
import { useEffect, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Owl } from "./owl";
import { CUSTOM_OWLS } from "./people";
import { useFrame } from "./stage";
import { worn } from "./wardrobe";
import { VideoCard } from "../packages/socket/src/components/VoiceParticipantCard";

const CAM_W = 640, CAM_H = 360;

/** The whole bird, not the avatar's head-and-shoulders crop, so it reads as somebody on camera. */
function bodySvg(name: string): string {
  // As an <img> source the markup needs its namespace, which React leaves off.
  if (name === "Gryt") return renderToStaticMarkup(<Owl id="cam-gryt" size={1269} wear={worn} pose={{ lookX: 0, lookY: 0, rise: 0, arm: 0, aim: 0, paws: 0 }} />).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
  const svg = CUSTOM_OWLS[name] ?? owlAvatarSvg(avatarSeed(name)!, { background: false });
  return svg.replace(/viewBox="[^"]*"/, 'viewBox="-60 120 1144 1144"').replace(/<rect[^>]*\/>/, "");
}

/** A fake webcam: the owl swaying gently in front of a blurred room in its own colour. */
function useOwlCam(name: string): MediaStream | null {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const img = useRef<HTMLImageElement | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  useEffect(() => {
    const c = document.createElement("canvas");
    c.width = CAM_W; c.height = CAM_H;
    canvas.current = c;
    const i = new Image();
    i.src = `data:image/svg+xml;utf8,${encodeURIComponent(bodySvg(name))}`;
    img.current = i;
    setStream(c.captureStream(30));
  }, [name]);
  useFrame();
  const c = canvas.current, i = img.current;
  if (c && i?.complete && i.naturalWidth > 0) {
    const g = c.getContext("2d")!;
    const t = performance.now() / 1000, ph = name.length;
    const hue = name === "Gryt" ? "#3b3480" : owlAvatarColour(avatarSeed(name) ?? name);
    g.filter = "blur(28px)";
    g.fillStyle = "#1a1b22"; g.fillRect(0, 0, CAM_W, CAM_H);
    g.fillStyle = hue; g.globalAlpha = 0.55;
    g.beginPath(); g.arc(120 + 20 * Math.sin(t / 3), 90, 150, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#e9d8b4"; g.globalAlpha = 0.25;
    g.fillRect(430, 40, 150, 210);
    g.globalAlpha = 1; g.filter = "none";
    const s = 300, bob = Math.sin(t * 1.3 + ph) * 6, sway = Math.sin(t * 0.7 + ph) * 0.04;
    g.save();
    g.translate(CAM_W / 2, CAM_H - s / 2 + 40 + bob);
    g.rotate(sway);
    g.drawImage(i, -s / 2, -s / 2, s, s);
    g.restore();
  }
  return stream;
}

function Cam({ name, speaking }: { name: string; speaking: boolean }) {
  const stream = useOwlCam(name);
  return <VideoCard stream={stream} nickname={name} isSpeaking={speaking} />;
}

/** The lounge's call: one tile per person, someone always talking. */
export function VoiceGrid({ people }: { people: string[] }) {
  useFrame();
  const talker = Math.floor(performance.now() / 900) % people.length;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, height: "100%", alignContent: "center" }}>
      {people.map((n, i) => <div key={n} style={{ aspectRatio: "16 / 9" }}><Cam name={n} speaking={i === talker || (i + 2) % people.length === talker} /></div>)}
    </div>
  );
}
