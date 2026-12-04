import type { Cue } from "../../../shared/document";
export function nearestCue(cues: Cue[], time: number) {
  return cues.filter((cue) => cue.time <= time).at(-1);
}
