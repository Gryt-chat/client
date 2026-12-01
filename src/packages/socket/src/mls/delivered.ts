import type { MlsDmContent } from "@gryt/core";

/** A new message counts unless it's on screen. Only a live one plays a sound or shows a notification. */
export function deliveredDm(d: { content: MlsDmContent; live: boolean }, onScreen: boolean): { count: boolean; alert: boolean } {
  const message = d.content.type === "message";
  return { count: message && !onScreen, alert: message && d.live };
}
