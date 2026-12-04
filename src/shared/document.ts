export type CameraId = "wide" | "close" | "side" | "overhead";
export type Camera = {
  id: CameraId;
  name: string;
  lens: string;
  x: number;
  y: number;
  zoom: number;
};
export type LowerThird = { title: string; detail: string; enabled: boolean };
export type Mixer = { music: number; voice: number; ambience: number; master: number };
export type OnAir = { camera: CameraId; graphic: LowerThird; mixer: Mixer };
export type Cue = { time: number; state: OnAir; action: string };
export const cameraIds: CameraId[] = ["wide", "close", "side", "overhead"];
