import { readdirSync } from "fs";
import { join } from "path";

export interface PinLink {
  target: string;
  appUserModelId?: string;
}

/** A taskbar pin made before the app set its ID opens a second taskbar button, so it gets the ID too. */
export function pinsToFix(pins: readonly { path: string; link: PinLink }[], exePath: string, appId: string): string[] {
  const exe = exePath.toLowerCase();
  return pins
    .filter(({ link }) => link.target.toLowerCase() === exe && link.appUserModelId !== appId)
    .map(({ path }) => path);
}

export function fixTaskbarPins(
  appData: string,
  exePath: string,
  appId: string,
  shortcuts: {
    read: (path: string) => PinLink;
    update: (path: string, appUserModelId: string) => boolean;
  },
): string[] {
  const dir = join(appData, "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar");
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".lnk"));
  } catch {
    return [];
  }
  const pins = names.flatMap((name) => {
    const path = join(dir, name);
    try {
      return [{ path, link: shortcuts.read(path) }];
    } catch {
      return [];
    }
  });
  return pinsToFix(pins, exePath, appId).filter((path) => {
    try {
      return shortcuts.update(path, appId);
    } catch {
      return false;
    }
  });
}
