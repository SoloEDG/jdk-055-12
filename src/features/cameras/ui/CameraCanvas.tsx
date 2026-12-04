import { useEffect, useRef } from "react";
import type { Camera } from "../../../shared/document";
import { renderLensFrame, type LensViewMode } from "../../lens/lib/renderLens";
import { lensStateAt } from "../../lens/lib/lensProgram";
import { getCalibration } from "../../lens/lib/calibration";

export function CameraCanvas({
  camera,
  time,
  label,
  correction = false,
  quality = "full",
  viewMode,
}: {
  camera: Camera;
  time: number;
  label: string;
  /** 是否应用该机位镜头档案的校正链。 */
  correction?: boolean;
  /** 缩略图使用更粗的 warp 网格以降低 4 路同绘开销。 */
  quality?: "full" | "thumb";
  viewMode?: LensViewMode;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const lens = lensStateAt(camera.id, time);
    const result = getCalibration(camera.id);
    renderLensFrame({
      canvas,
      camera,
      time,
      lens,
      result,
      correction,
      scene: "stage",
      viewMode,
      meshCols: quality === "thumb" ? 32 : 64,
      meshRows: quality === "thumb" ? 18 : 36,
    });
  }, [camera, time, correction, quality, viewMode]);
  return <canvas ref={ref} aria-label={label} />;
}
