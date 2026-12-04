import type { Mixer } from "../../../shared/document";
export function levelsAt(mixer: Mixer, time: number) {
  return (["music", "voice", "ambience"] as const).map((key, index) => ({
    key,
    value:
      mixer[key] * mixer.master * (0.35 + Math.abs(Math.sin(time * (2 + index) + index)) * 0.65),
  }));
}
