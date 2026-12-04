import { useEffect, useState } from "react";
import type { CameraId, Cue, LowerThird, Mixer, OnAir } from "../shared/document";
import { showDuration } from "../shared/time";
import { initialGraphic } from "../features/graphics";
import { initialMixer } from "../features/audio";
import { commitCue, cutLabel, stateAt } from "../features/switcher";
import { lensSnapshot } from "../features/lens/lib/lensProgram";
const first: OnAir = {
  camera: "wide",
  graphic: { ...initialGraphic, enabled: false },
  mixer: initialMixer,
  lens: lensSnapshot("wide", 0),
};
export function useStudio() {
  const [time, setTime] = useState(0);
  const [running, setRunning] = useState(false);
  const [preview, setPreview] = useState<CameraId>("close");
  const [graphic, setGraphic] = useState(initialGraphic);
  const [cues, setCues] = useState<Cue[]>([{ time: 0, state: first, action: "节目就绪" }]);
  const [reviewTime, setReviewTime] = useState<number | null>(null);
  useEffect(() => {
    if (!running) return;
    let previous = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min(0.2, (now - previous) / 1000);
      previous = now;
      setTime((value) => Math.min(showDuration, value + elapsed));
    }, 40);
    return () => clearInterval(timer);
  }, [running]);
  useEffect(() => {
    if (time >= showDuration) setRunning(false);
  }, [time]);
  const program = stateAt(cues, time);
  const outputTime = reviewTime ?? time;
  const output = stateAt(cues, outputTime);
  function commit(next: OnAir, action: string) {
    setCues((previous) => commitCue(previous, next, time, action));
  }
  return {
    time,
    running,
    preview,
    graphic,
    cues,
    program,
    output,
    outputTime,
    review: reviewTime !== null,
    setPreview,
    setGraphic: (value: LowerThird) => setGraphic(value),
    toggle: () => setRunning((value) => !value),
    take: () => {
      commit(
        {
          ...program,
          camera: preview,
          graphic: { ...graphic },
          lens: lensSnapshot(preview, time),
        },
        cutLabel(program.camera, preview),
      );
      setPreview(program.camera);
    },
    setMixer: (mixer: Mixer, label: string) =>
      commit(
        { ...program, mixer, lens: lensSnapshot(program.camera, time) },
        label + "音量调整",
      ),
    toggleGraphic: () =>
      commit(
        {
          ...program,
          graphic: program.graphic.enabled
            ? { ...program.graphic, enabled: false }
            : { ...graphic, enabled: true },
          lens: lensSnapshot(program.camera, time),
        },
        program.graphic.enabled ? "撤下字幕" : "送出字幕",
      ),
    seek: (value: number) => setReviewTime(value),
    live: () => setReviewTime(null),
  };
}
