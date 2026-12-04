import type { CameraId } from "../../../shared/document";
const cameraNames: Record<CameraId, string> = {
  wide: "全景主机",
  close: "主唱特写",
  side: "侧台跟拍",
  overhead: "舞台俯拍",
};
export function cutLabel(from: CameraId, to: CameraId) {
  return `${cameraNames[from]} → ${cameraNames[to]}`;
}
