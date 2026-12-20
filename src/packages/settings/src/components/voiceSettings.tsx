import { Divider } from "@gryt/ui";
import { useState } from "react";

import { rowAfterPick } from "@/lib/soundPresetValue";
import { CONNECT_SOUNDS, DISCONNECT_SOUNDS } from "@/lib/voiceSounds";
import { useSettings } from "@/settings";

import { NoticeDialog } from "../../../socket/src/components/NoticeDialog";
import { SettingGroup, SettingsContainer, SliderSetting, ToggleSetting } from "./settingsComponents";
import { SoundSettings } from "./SoundSettings";
import { TileLayoutPicker } from "./tileLayoutPicker";
import { TwoPersonLayoutPicker } from "./twoPersonLayoutPicker";

export function VoiceSettings() {
  const {
    eSportsModeEnabled,
    setESportsModeEnabled,
    connectSoundEnabled,
    setConnectSoundEnabled,
    disconnectSoundEnabled,
    setDisconnectSoundEnabled,
    connectSoundVolume,
    setConnectSoundVolume,
    disconnectSoundVolume,
    setDisconnectSoundVolume,
    customConnectSoundFile,
    setCustomConnectSoundFile,
    customDisconnectSoundFile,
    setCustomDisconnectSoundFile,
    voiceTileLayout,
    setVoiceTileLayout,
    voiceTwoPersonLayout,
    setVoiceTwoPersonLayout,
    afkTimeoutMinutes,
    setAfkTimeoutMinutes,
  } = useSettings();

  const [alertDialog, setAlertDialog] = useState<{
    open: boolean;
    type: "success" | "error";
    title: string;
    message: string;
  }>({
    open: false,
    type: "success",
    title: "",
    message: "",
  });

  const showAlert = (
    type: "success" | "error",
    title: string,
    message: string,
  ) => {
    setAlertDialog({ open: true, type, title, message });
  };

  return (
    <SettingsContainer>
      <h2>
        Voice
      </h2>

      <ToggleSetting
        title="eSports mode"
        description="Lowest possible latency. Disables all audio processing, enables push-to-talk, caps bitrate at 128kbps (studio quality), and optimizes Opus packetization (10ms frames)."
        checked={eSportsModeEnabled}
        onCheckedChange={setESportsModeEnabled}
        statusText={eSportsModeEnabled
          ? "Active — RNNoise off, noise gate bypassed, PTT enabled, 128kbps cap, ptime=10ms"
          : undefined
        }
      />

      <Divider />

      <SliderSetting
        title={`AFK timeout: ${afkTimeoutMinutes} minutes`}
        description="You are marked AFK after this many minutes of silence, and only while you are connected to voice."
        value={afkTimeoutMinutes}
        onChange={setAfkTimeoutMinutes}
        min={1}
        max={30}
      />

      <Divider />

      <div className="flex flex-col gap-4">
        <SoundSettings
          label="Connect sound"
          description="When you or someone else joins your voice channel"
          enabled={connectSoundEnabled}
          onEnabledChange={setConnectSoundEnabled}
          volume={connectSoundVolume}
          onVolumeChange={setConnectSoundVolume}
          defaultVolume={60}
          customSoundFile={customConnectSoundFile}
          onCustomSoundFileChange={setCustomConnectSoundFile}
          onPresetPick={(v) => {
            setCustomConnectSoundFile(v);
            setCustomDisconnectSoundFile(rowAfterPick(customDisconnectSoundFile, v));
          }}
          defaultSoundSrc={CONNECT_SOUNDS[0].src}
          presets={CONNECT_SOUNDS}
          showAlert={showAlert}
        />
        <SoundSettings
          label="Disconnect sound"
          description="When you or someone else leaves your voice channel"
          enabled={disconnectSoundEnabled}
          onEnabledChange={setDisconnectSoundEnabled}
          volume={disconnectSoundVolume}
          onVolumeChange={setDisconnectSoundVolume}
          defaultVolume={60}
          customSoundFile={customDisconnectSoundFile}
          onCustomSoundFileChange={setCustomDisconnectSoundFile}
          onPresetPick={(v) => {
            setCustomDisconnectSoundFile(v);
            setCustomConnectSoundFile(rowAfterPick(customConnectSoundFile, v));
          }}
          defaultSoundSrc={DISCONNECT_SOUNDS[0].src}
          presets={DISCONNECT_SOUNDS}
          showAlert={showAlert}
        />
      </div>


      <NoticeDialog
        open={alertDialog.open}
        onClose={() => setAlertDialog({ ...alertDialog, open: false })}
        title={alertDialog.title}
        message={alertDialog.message}
      />
      <SettingGroup
        title="Tile layout"
        description="How the voice view arranges tiles. Fill the view uses all the space and gives screens and cameras the most room. The other two are even grids measured against Google Meet."
      >
        <TileLayoutPicker value={voiceTileLayout} onChange={setVoiceTileLayout} />


      </SettingGroup>

      {/* Fill the view places two people itself, so this only applies to the grids. */}
      {voiceTileLayout !== "bento" && (
        <SettingGroup
          title="Two people"
          description="With exactly two of you in a channel and nobody sharing a screen. One large and one small is what a video call usually does; same size is better when you are both doing something rather than talking to each other."
        >
          <TwoPersonLayoutPicker
            value={voiceTwoPersonLayout}
            onChange={setVoiceTwoPersonLayout}
            rule={voiceTileLayout}
          />
        </SettingGroup>
      )}
    </SettingsContainer>
  );
}
