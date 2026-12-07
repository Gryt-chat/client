import connectMp3 from "@/audio/src/assets/connect.mp3";
import disconnectMp3 from "@/audio/src/assets/disconnect.mp3";
import peerJoinMp3 from "@/audio/src/assets/peer-join.mp3";
import peerLeaveMp3 from "@/audio/src/assets/peer-leave.mp3";
import voiceFailedMp3 from "@/audio/src/assets/voice-failed.mp3";

import { presetIdOf, type SoundPreset } from "./soundPresetValue";

type VoiceSound = "connect" | "disconnect" | "peer-join" | "peer-leave" | "voice-failed";

const FILES = import.meta.glob<string>("/src/packages/audio/src/assets/voice/*/*.mp3", {
  eager: true,
  query: "?url",
  import: "default",
});

const MARIMBA: Record<VoiceSound, string> = {
  connect: connectMp3,
  disconnect: disconnectMp3,
  "peer-join": peerJoinMp3,
  "peer-leave": peerLeaveMp3,
  "voice-failed": voiceFailedMp3,
};

/** The first is the default, which is stored as no choice at all. */
const INSTRUMENTS: readonly { id: string; label: string }[] = [
  { id: "marimba", label: "Marimba" },
  { id: "grand-piano", label: "Grand piano" },
  { id: "bright-piano", label: "Bright piano" },
  { id: "upright-piano", label: "Upright piano" },
  { id: "celesta", label: "Celesta" },
  { id: "music-box", label: "Music box" },
  { id: "vibraphone", label: "Vibraphone" },
  { id: "xylophone", label: "Xylophone" },
  { id: "kalimba", label: "Kalimba" },
  { id: "woodblock", label: "Woodblock" },
  { id: "harp", label: "Harp" },
  { id: "electric-guitar", label: "Electric guitar" },
  { id: "fiddle", label: "Fiddle" },
  { id: "accordion", label: "Accordion" },
  { id: "harmonica", label: "Harmonica" },
  { id: "flute", label: "Flute" },
  { id: "pan-flute", label: "Pan flute" },
  { id: "recorder", label: "Recorder" },
  { id: "ocarina", label: "Ocarina" },
  { id: "bottle", label: "Bottle" },
  { id: "clarinet", label: "Clarinet" },
  { id: "soprano-sax", label: "Soprano sax" },
  { id: "tuba", label: "Tuba" },
  { id: "space-voice", label: "Space voice" },
];

function file(instrument: string, sound: VoiceSound): string {
  if (instrument === "marimba") return MARIMBA[sound];
  return FILES[`/src/packages/audio/src/assets/voice/${instrument}/${sound}.mp3`] ?? MARIMBA[sound];
}

const presets = (sound: VoiceSound): readonly SoundPreset[] =>
  INSTRUMENTS.map((i) => ({ ...i, src: file(i.id, sound) }));

export const CONNECT_SOUNDS = presets("connect");
export const DISCONNECT_SOUNDS = presets("disconnect");

/** An uploaded file only replaces your own connect or leave; the rest keep the instrument. */
export function voiceSound(setting: string | null, sound: VoiceSound): string {
  const id = presetIdOf(setting);
  if (setting && id === null) {
    if (sound === "connect" || sound === "disconnect") return setting;
    return MARIMBA[sound];
  }
  return file(id ?? "marimba", sound);
}
