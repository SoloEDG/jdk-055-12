export function timecode(time: number) {
  const frames = Math.floor(time * 25);
  return [Math.floor(frames / 1500), Math.floor(frames / 25) % 60, frames % 25]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}
export const showDuration = 180;
