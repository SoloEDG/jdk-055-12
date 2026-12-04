import type { Cue, OnAir } from "../../../shared/document";
export function commitCue(cues: Cue[], state: OnAir, time: number, action: string) {
  const retained = cues.filter((cue) => cue.time <= time);
  return [...retained, { time, state: structuredClone(state), action }];
}
export function stateAt(cues: Cue[], time: number): OnAir {
  let result = cues[0].state;
  for (const cue of cues) {
    if (cue.time > time) break;
    result = cue.state;
  }
  return result;
}
