// Sivert's recorded voice as meter data (scripts/voice-bands.mjs): 60 fps, level and 16 log bands from 80 Hz to 8 kHz, all 0–1.
type Voice = { fps: number; frames: number; level: number[]; bands: number[][] };
const VOICE: Voice = await fetch("/motion-assets/voice/voice.json").then((r) => r.json());

/** The recording at `seconds` on the scene clock, looped; `offset` shifts each speaker so they don't move in sync. */
export function voiceAt(seconds: number, offset = 0) {
  const f = ((Math.floor((seconds + offset) * VOICE.fps) % VOICE.frames) + VOICE.frames) % VOICE.frames;
  return { level: VOICE.level[f], bands: VOICE.bands[f] };
}

/** A repeatable offset in seconds per name. */
export function offsetOf(name: string) {
  let h = 2166136261;
  for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 2000) / 100;
}
