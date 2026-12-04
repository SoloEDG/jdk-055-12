import type { CalibrationResult, SegmentFit } from "../lib/calibration";
import type { CalibrationShot } from "../model/lensProfiles";
import { pixelFromNorm } from "../lib/optics";
import { lensStateAt } from "../lib/lensProgram";
import type { OverlayFlags } from "./useLensStudio";

const RESIDUAL_AMPLIFY = 18;

function pointsAttribute(points: Array<{ x: number; y: number }>): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
}

/**
 * 叠加在画面上的几何校准图层（viewBox 与 1280x720 画布一致）：
 * 支持校正域、残差矢量、导入网格、缺参照未定角点。
 */
export function LensOverlayLayer({
  result,
  flags,
  scene,
  shot,
  segmentFit,
}: {
  result: CalibrationResult;
  flags: OverlayFlags;
  scene: "stage" | "grid";
  shot?: CalibrationShot;
  segmentFit?: SegmentFit;
}) {
  const { domain } = result;
  const domainLabelPoint = domain.polygonPx[0];

  const cornerLabelAnchor = (px: number, py: number) => {
    if (px === 0 && py === 0) return { x: 36, y: 106, anchor: "start" as const };
    if (px === 1280 && py === 0) return { x: 1244, y: 106, anchor: "end" as const };
    if (px === 1280 && py === 720) return { x: 1244, y: 692, anchor: "end" as const };
    return { x: 36, y: 650, anchor: "start" as const };
  };

  const residualSamples =
    flags.residual && scene === "grid" && segmentFit && shot
      ? segmentFit.residuals.filter((sample) => sample.shotId === shot.id)
      : [];

  return (
    <svg className="lens-overlay" viewBox="0 0 1280 720" preserveAspectRatio="none" aria-hidden="true">
      {flags.grid && scene === "stage" && (
        <g stroke="rgba(229,226,239,.22)" strokeWidth={2} strokeDasharray="10 12">
          <line x1={640} y1={0} x2={640} y2={720} />
          <line x1={0} y1={360} x2={1280} y2={360} />
          <line x1={426.7} y1={0} x2={426.7} y2={720} />
          <line x1={853.3} y1={0} x2={853.3} y2={720} />
        </g>
      )}

      {flags.grid && scene === "grid" && shot && (
        <g>
          {[...new Set(shot.corners.map((c) => c.row))].map((row) => {
            const linePoints = shot.corners
              .filter((c) => c.row === row)
              .map((c) => pixelFromNorm(c.observed));
            return <polyline key={`row-${row}`} points={pointsAttribute(linePoints)} fill="none" stroke="rgba(143,163,216,.55)" strokeWidth={2} />;
          })}
          {[...new Set(shot.corners.map((c) => c.col))].map((col) => {
            const linePoints = shot.corners
              .filter((c) => c.col === col)
              .map((c) => pixelFromNorm(c.observed));
            return <polyline key={`col-${col}`} points={pointsAttribute(linePoints)} fill="none" stroke="rgba(143,163,216,.55)" strokeWidth={2} />;
          })}
          {shot.corners.map((corner) => {
            const p = pixelFromNorm(corner.observed);
            return <circle key={corner.id} cx={p.x} cy={p.y} r={4.5} fill="#8fa3d8" />;
          })}
        </g>
      )}

      {flags.domain && (
        <g>
          <polygon
            points={pointsAttribute(domain.polygonPx)}
            fill="rgba(127,224,195,.07)"
            stroke="#7fe0c3"
            strokeWidth={4}
            strokeDasharray="18 12"
            strokeLinejoin="round"
          />
          <g>
            <rect x={domainLabelPoint.x + 10} y={domainLabelPoint.y + 10} width={268} height={40} rx={6} fill="rgba(10,20,18,.72)" />
            <text
              x={domainLabelPoint.x + 24}
              y={domainLabelPoint.y + 38}
              fill="#9ff0d4"
              fontSize={24}
              fontFamily="IBM Plex Mono, Consolas, PingFang SC, monospace"
            >
              支持校正域 {Math.round(domain.coveragePct * 100)}%
            </text>
          </g>
        </g>
      )}

      {residualSamples.map((sample) => {
        const pred = pixelFromNorm(sample.predicted);
        const observed = pixelFromNorm(sample.observed);
        const end = {
          x: pred.x + (observed.x - pred.x) * RESIDUAL_AMPLIFY,
          y: pred.y + (observed.y - pred.y) * RESIDUAL_AMPLIFY,
        };
        return (
          <g key={sample.cornerId}>
            <line x1={pred.x} y1={pred.y} x2={end.x} y2={end.y} stroke="#ff7a90" strokeWidth={2.5} />
            <circle cx={pred.x} cy={pred.y} r={3} fill="#7fe0c3" />
            <circle cx={observed.x} cy={observed.y} r={3.5} fill="#ff7a90" />
          </g>
        );
      })}
      {flags.residual && scene === "grid" && shot && segmentFit && residualSamples.length > 0 && (
        <g>
          <rect x={36} y={676} width={268} height={34} rx={6} fill="rgba(30,12,20,.72)" />
          <text x={50} y={701} fill="#ffb3c0" fontSize={21} fontFamily="IBM Plex Mono, Consolas, PingFang SC, monospace">
            残差矢量 ×{RESIDUAL_AMPLIFY}
          </text>
        </g>
      )}

      {flags.undetermined &&
        domain.undeterminedCorners.map((corner) => {
          const label = cornerLabelAnchor(corner.px.x, corner.px.y);
          return (
            <g key={corner.label}>
              <circle cx={corner.px.x} cy={corner.px.y} r={20} fill="rgba(255,185,165,.12)" stroke="#ffb9a5" strokeWidth={3.5} />
              <line x1={corner.px.x - 9} y1={corner.px.y - 9} x2={corner.px.x + 9} y2={corner.px.y + 9} stroke="#ffb9a5" strokeWidth={3.5} />
              <line x1={corner.px.x + 9} y1={corner.px.y - 9} x2={corner.px.x - 9} y2={corner.px.y + 9} stroke="#ffb9a5" strokeWidth={3.5} />
              <text
                x={label.x}
                y={label.y}
                textAnchor={label.anchor}
                fill="#ffc7b8"
                fontSize={26}
                fontWeight={600}
                fontFamily="PingFang SC, Microsoft YaHei, sans-serif"
                stroke="rgba(10,8,16,.85)"
                strokeWidth={5}
                paintOrder="stroke"
              >
                未定
              </text>
            </g>
          );
        })}
    </svg>
  );
}

/** 画面左上角的镜头参数 HUD。 */
export function LensHud({
  cameraId,
  time,
  correction,
  result,
}: {
  cameraId: Parameters<typeof lensStateAt>[0];
  time: number;
  correction: boolean;
  result: CalibrationResult;
}) {
  const lens = lensStateAt(cameraId, time);
  const fov = result.correctedFov(lens.focalMm, lens.focusM);
  return (
    <div className="lens-hud" aria-hidden="true">
      <span className="lens-hud-code">{result.profile.shortCode}</span>
      <span className="mono">
        {lens.focalMm.toFixed(0)}mm · 对焦 {lens.focusM.toFixed(1)}m
      </span>
      <span className={correction ? "lens-hud-on" : "lens-hud-off"}>
        {correction ? "校正视野 " + fov.correctedFovDeg.toFixed(0) + "°" : "原始镜头"}
      </span>
      {fov.breathingUncertain && <span className="lens-hud-warn">远景呼吸待证</span>}
    </div>
  );
}
