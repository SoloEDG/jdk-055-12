import type { CameraId, LensSnapshot } from "../../../shared/document";
import { cameras } from "../../cameras/model/cameras";
import { horizontalFovDeg } from "./optics";
import { profileForCamera, trueBreathScale } from "../model/lensProfiles";
import { getCalibration } from "./calibration";

export type LensLiveState = {
  cameraId: CameraId;
  /** 当前焦距 mm（变焦位置）。 */
  focalMm: number;
  /** 清晰位置：对焦距离 m。 */
  focusM: number;
  /** 相对该机位标称焦距的取景放大倍率。 */
  focalRatio: number;
  /** 镜头真实拉焦呼吸倍率（原始画面生成用）。 */
  breathScale: number;
  /** 当前焦距下的标称水平视场角。 */
  fovDeg: number;
  /** 是否正处在脚本安排的拉焦片段内。 */
  focusPulling: boolean;
};

type Keyframe = [time: number, focalMm: number, focusM: number];

/**
 * 演出 180s 内每路镜头的变焦 / 对焦程序。
 * t=0 时焦距等于机位档案标称焦距，保证初始构图与原多机位画面一致。
 * close 路在 35–75s 安排了一段贯穿近景到远景的拉焦（与归档核对片段呼应）。
 */
const schedules: Record<CameraId, Keyframe[]> = {
  wide: [
    [0, 24, 4.2],
    [30, 24, 4.0],
    [55, 28, 5.5],
    [90, 24, 4.4],
    [120, 20, 6.0],
    [150, 24, 4.2],
    [180, 24, 4.2],
  ],
  close: [
    [0, 85, 2.6],
    [30, 85, 2.6],
    [42, 72, 2.4],
    [58, 96, 6.5],
    [75, 85, 8.5],
    [95, 85, 2.9],
    [125, 108, 3.2],
    [150, 85, 2.6],
    [180, 85, 2.6],
  ],
  side: [
    [0, 50, 2.2],
    [25, 46, 2.0],
    [60, 58, 3.4],
    [85, 50, 2.4],
    [120, 42, 2.8],
    [150, 50, 2.2],
    [180, 50, 2.2],
  ],
  overhead: [
    [0, 35, 5.5],
    [40, 35, 5.2],
    [70, 42, 7.0],
    [100, 35, 5.6],
    [140, 30, 8.0],
    [180, 35, 5.5],
  ],
};

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function sampleTrack(frames: Keyframe[], time: number, index: 1 | 2): number {
  if (time <= frames[0][0]) return frames[0][index];
  const last = frames[frames.length - 1];
  if (time >= last[0]) return last[index];
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (time >= a[0] && time <= b[0]) {
      const span = b[0] - a[0] || 1;
      const t = smoothstep((time - a[0]) / span);
      return a[index] + (b[index] - a[index]) * t;
    }
  }
  return last[index];
}

export function lensStateAt(cameraId: CameraId, time: number): LensLiveState {
  const camera = cameras.find((item) => item.id === cameraId)!;
  const profile = profileForCamera(cameraId);
  const frames = schedules[cameraId];
  const focalMm = sampleTrack(frames, time, 1);
  const focusM = sampleTrack(frames, time, 2);
  const focalRatio = focalMm / profile.nominalFocalMm;
  const breathScale = trueBreathScale(profile, focusM);
  const focusPulling = frames.some((frame, i) => {
    const next = frames[i + 1];
    return next && Math.abs(next[2] - frame[2]) > 2 && time >= frame[0] && time <= next[0];
  });
  return {
    cameraId,
    focalMm: Math.round(focalMm * 10) / 10,
    focusM: Math.round(focusM * 100) / 100,
    focalRatio,
    breathScale,
    fovDeg: horizontalFovDeg(focalMm, profile.sensorWidthMm),
    focusPulling,
  };
}

/** 生成写入节目记录 / 回看面板的镜头快照（焦距、清晰位置、校正视野）。 */
export function lensSnapshot(cameraId: CameraId, time: number): LensSnapshot {
  const profile = profileForCamera(cameraId);
  const live = lensStateAt(cameraId, time);
  const result = getCalibration(cameraId);
  const fov = result.correctedFov(live.focalMm, live.focusM);
  return {
    lensId: profile.id,
    archiveName: profile.archiveName,
    shortCode: profile.shortCode,
    focalMm: live.focalMm,
    focusM: live.focusM,
    breathScale: Math.round(live.breathScale * 10000) / 10000,
    fovDeg: Math.round(live.fovDeg * 10) / 10,
    correctedFovDeg: Math.round(fov.correctedFovDeg * 10) / 10,
    domainCoveragePct: Math.round(result.domain.coveragePct * 100),
    conflict: result.conflict.detected,
    breathingVerdict: result.validation.verdict,
    breathingUncertain: fov.breathingUncertain,
  };
}
