export type CameraId = "wide" | "close" | "side" | "overhead";
export type Camera = {
  id: CameraId;
  name: string;
  lens: string;
  x: number;
  y: number;
  zoom: number;
};
/** 切入/回看时刻镜头档案与几何校准状态的快照。 */
export type LensSnapshot = {
  lensId: string;
  archiveName: string;
  shortCode: string;
  focalMm: number;
  focusM: number;
  breathScale: number;
  fovDeg: number;
  correctedFovDeg: number;
  domainCoveragePct: number;
  conflict: boolean;
  breathingVerdict: "pass" | "warn" | "fail";
  breathingUncertain: boolean;
};
export type LowerThird = { title: string; detail: string; enabled: boolean };
export type Mixer = { music: number; voice: number; ambience: number; master: number };
export type OnAir = { camera: CameraId; graphic: LowerThird; mixer: Mixer; lens?: LensSnapshot };
export type Cue = { time: number; state: OnAir; action: string };
export const cameraIds: CameraId[] = ["wide", "close", "side", "overhead"];
