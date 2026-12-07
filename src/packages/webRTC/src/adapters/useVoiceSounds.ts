import { useCallback } from "react";

import { playNotificationSound } from "@/lib/notificationSound";
import { voiceSound } from "@/lib/voiceSounds";
import { useSettings } from "@/settings";

/**
 * The connect and disconnect sounds, which are the client's again. `@gryt/voice`
 * reports and this decides, so the assets and volumes live where the settings do.
 */
export function useVoiceSounds() {
  const {
    connectSoundEnabled,
    disconnectSoundEnabled,
    connectSoundVolume,
    disconnectSoundVolume,
    customConnectSoundFile,
    customDisconnectSoundFile,
  } = useSettings();

  const playConnect = useCallback(() => {
    if (!connectSoundEnabled) return;
    playNotificationSound(voiceSound(customConnectSoundFile, "connect"), connectSoundVolume);
  }, [connectSoundEnabled, customConnectSoundFile, connectSoundVolume]);

  const playDisconnect = useCallback(() => {
    if (!disconnectSoundEnabled) return;
    playNotificationSound(
      voiceSound(customDisconnectSoundFile, "disconnect"),
      disconnectSoundVolume,
    );
  }, [disconnectSoundEnabled, customDisconnectSoundFile, disconnectSoundVolume]);

  // Rides on the disconnect setting, so turning leave sounds off silences this too.
  const playFailed = useCallback(() => {
    if (!disconnectSoundEnabled) return;
    playNotificationSound(voiceSound(customDisconnectSoundFile, "voice-failed"), disconnectSoundVolume);
  }, [disconnectSoundEnabled, customDisconnectSoundFile, disconnectSoundVolume]);

  // Someone else coming and going rides on your own connect and disconnect settings.
  const playPeerJoin = useCallback(() => {
    if (connectSoundEnabled) playNotificationSound(voiceSound(customConnectSoundFile, "peer-join"), connectSoundVolume);
  }, [connectSoundEnabled, customConnectSoundFile, connectSoundVolume]);
  const playPeerLeave = useCallback(() => {
    if (disconnectSoundEnabled) playNotificationSound(voiceSound(customDisconnectSoundFile, "peer-leave"), disconnectSoundVolume);
  }, [disconnectSoundEnabled, customDisconnectSoundFile, disconnectSoundVolume]);

  return { playConnect, playDisconnect, playFailed, playPeerJoin, playPeerLeave };
}
