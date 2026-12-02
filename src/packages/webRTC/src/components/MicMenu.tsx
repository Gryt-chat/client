import { IconButton, Menu } from "@gryt/ui";
import { useMicrophone, useSpeakers } from "@gryt/voice";
import { useEffect, useState } from "react";

import { setNotificationOutputDevice } from "@/lib/notificationSound";
import { useSettings } from "@/settings";

import { PiCaretUpFill } from "../../../../lib/icons";

interface MicMenuProps {
  side?: "top" | "right";
}

/** The arrow beside mute: microphone, speaker and noise suppression without leaving the call. */
export function MicMenu({ side = "top" }: MicMenuProps) {
  const { micID, setMicID, outputDeviceID, setOutputDeviceID, rnnoiseEnabled, setRnnoiseEnabled, openSettings } = useSettings();
  const { devices, getDevices } = useMicrophone();
  const { devices: outputs, getOutputDevices, applyOutputDevice } = useSpeakers();

  const pickOutput = (id: string) => {
    setOutputDeviceID(id);
    applyOutputDevice(id);
    setNotificationOutputDevice(id);
  };

  return (
    // Listed fresh on open: a headset plugged in mid-call should be there without a trip to Settings.
    <Menu.Root onOpenChange={(open) => { if (open) { getDevices(); getOutputDevices(); } }}>
      <Menu.Trigger render={<IconButton tone="neutral" size="xsmall" aria-label="Microphone and speaker" />}>
        <PiCaretUpFill size={12} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side={side}>
          <Menu.Popup aria-label="Microphone and speaker">
            <Menu.Group>
              <Menu.GroupLabel>Microphone</Menu.GroupLabel>
              <Menu.RadioGroup value={micID || ""} onValueChange={(v) => setMicID(String(v))}>
                {devices.filter((d) => d.deviceId).map((d, i) => (
                  <Menu.RadioItem key={d.deviceId} value={d.deviceId}>
                    <span className="truncate">{d.label || `Microphone ${i + 1}`}</span>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Group>
            <MicLevel />
            <Menu.Separator />
            <Menu.Group>
              <Menu.GroupLabel>Speaker</Menu.GroupLabel>
              <Menu.RadioGroup value={outputDeviceID || "default"} onValueChange={(v) => pickOutput(String(v))}>
                <Menu.RadioItem value="default">Default</Menu.RadioItem>
                {outputs.filter((d) => d.deviceId && d.deviceId !== "default").map((d, i) => (
                  <Menu.RadioItem key={d.deviceId} value={d.deviceId}>
                    <span className="truncate">{d.label || `Speaker ${i + 1}`}</span>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Group>
            <Menu.Separator />
            <Menu.CheckboxItem checked={rnnoiseEnabled} onCheckedChange={setRnnoiseEnabled}>
              Noise suppression
            </Menu.CheckboxItem>
            <Menu.Item onClick={() => openSettings("audio")}>More audio settings…</Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** Mounted only while the menu is open, so the frame loop runs only then. */
function MicLevel() {
  const { microphoneBuffer } = useMicrophone();
  const analyser = microphoneBuffer.finalAnalyser;
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    let frame = 0;
    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      setLevel(Math.min(1, Math.sqrt(sum / data.length) / 60));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [analyser]);

  return (
    <div
      role="meter"
      aria-label="Your microphone level"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(level * 100)}
      className="mx-3 my-2 h-1.5 overflow-hidden rounded-full bg-gryt-neutral-5"
    >
      <div className="h-full rounded-full bg-gryt-success" style={{ width: `${level * 100}%` }} />
    </div>
  );
}
