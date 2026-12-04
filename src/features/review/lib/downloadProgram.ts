import type { Cue } from "../../../shared/document";
export function downloadProgram(cues: Cue[], duration: number) {
  const blob = new Blob([JSON.stringify({ version: 1, fps: 25, duration, cues }, null, 2)], {
    type: "application/json",
  });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = "live-program.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
