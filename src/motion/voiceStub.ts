// Stands in for @gryt/voice in the audio settings: no mic or call, an analyser fed a recorded voice on the film clock.
import { voiceAt } from "./speech";

const BINS = 128, HZ_PER_BIN = 187.5, BANDS = 16;
const now = () => performance.now() / 1000;

/** Bytes per FFT bin (fftSize 256), read off the recording's log-spaced bands, nothing above 8 kHz. */
function spectrum(arr: Uint8Array) {
  const { bands } = voiceAt(now());
  for (let b = 0; b < arr.length; b++) {
    const hz = (b + 0.5) * HZ_PER_BIN;
    const pos = Math.min(BANDS - 1, Math.max(0, (BANDS * Math.log(hz / 80)) / Math.log(100) - 0.5));
    const i = Math.floor(pos), u = pos - i, v = bands[i] + ((bands[Math.min(i + 1, BANDS - 1)] ?? 0) - bands[i]) * u;
    arr[b] = Math.round(255 * v * (hz > 8000 ? Math.exp(-(hz - 8000) / 600) : 1));
  }
}

const analyser = { frequencyBinCount: BINS, getByteFrequencyData: spectrum };
const mic = {
  devices: [{ deviceId: "mv7", label: "Shure MV7", kind: "audioinput", groupId: "" }],
  microphoneBuffer: { analyser, finalAnalyser: analyser, monitorAnalyser: analyser },
  getDevices: () => {},
  audioContext: { state: "running" },
  // Squared so the pauses sit under the 14% gate and speech peaks near 60%.
  getGateLevel: () => 4 + 56 * voiceAt(now()).level ** 2,
};
export const useMicrophone = () => mic;
const sfu = { isConnected: false, getTransportLevels: () => { const l = voiceAt(now(), 7).level; return { output: [-54 + 40 * l, -56 + 38 * l] }; } };
export const useSFU = () => sfu;
const speakers = { devices: [], getOutputDevices: () => {}, applyOutputDevice: () => {} };
export const useSpeakers = () => speakers;
export const useScreenShare = () => ({ nativeAudioActive: false });
const quiet = () => {};
export const voiceLog = { divider: quiet, step: quiet, warn: quiet, info: quiet };
