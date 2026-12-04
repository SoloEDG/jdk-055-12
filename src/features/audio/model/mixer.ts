import type { Mixer } from "../../../shared/document";
export const initialMixer: Mixer = { music: 0.54, voice: 0.75, ambience: 0.22, master: 0.65 };
export const mixerLabels: Record<keyof Mixer, string> = {
  music: "音乐",
  voice: "人声",
  ambience: "环境",
  master: "主输出",
};
