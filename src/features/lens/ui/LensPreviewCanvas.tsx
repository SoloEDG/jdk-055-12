import { useEffect, useMemo, useRef } from "react";
import { cameras } from "../../cameras/model/cameras";
import { renderLensFrame } from "../lib/renderLens";
import { lensStateAt } from "../lib/lensProgram";
import { trueBreathScale } from "../model/lensProfiles";
import type { LensStudio } from "./useLensStudio";

/** 校准工作台的大尺寸预监：可在已知网格帧 / 舞台构图之间切换，并支持原始/校正/对比。 */
export function LensPreviewCanvas({ lens, time }: { lens: LensStudio; time: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const profile = lens.activeProfile;
  const result = lens.activeResult;
  const camera = cameras.find((item) => item.id === profile.cameraId)!;

  const gridShots = useMemo(
    () =>
      profile.shots.filter(
        (shot) =>
          shot.segment === lens.segment &&
          (lens.segment === "A" || Math.abs(shot.focalMm - profile.nominalFocalMm) < 0.01),
      ),
    [profile, lens.segment],
  );
  const shot = gridShots.find((item) => item.id === lens.gridShotId) ?? gridShots[0];

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (lens.scene === "grid" && shot) {
      renderLensFrame({
        canvas,
        camera,
        time: 0,
        chain: {
          focalMm: shot.focalMm,
          focusM: shot.focusM,
          breathScale: trueBreathScale(profile, shot.focusM),
        },
        result,
        correction: true,
        scene: "grid",
        gridShot: shot,
        viewMode: lens.viewMode,
        compareSplit: lens.compareSplit,
        meshCols: 64,
        meshRows: 36,
      });
    } else {
      const live = lensStateAt(profile.cameraId, time);
      renderLensFrame({
        canvas,
        camera,
        time,
        lens: live,
        result,
        correction: lens.correction[profile.cameraId],
        scene: "stage",
        viewMode: lens.viewMode,
        compareSplit: lens.compareSplit,
        meshCols: 64,
        meshRows: 36,
      });
    }
  }, [
    lens.scene,
    lens.segment,
    lens.gridShotId,
    lens.viewMode,
    lens.compareSplit,
    lens.correction,
    profile,
    result,
    shot,
    camera,
    time,
  ]);

  return <canvas ref={ref} className="lens-preview-canvas" aria-label="镜头几何校准预监" />;
}
