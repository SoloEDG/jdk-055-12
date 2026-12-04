import type { Camera } from "../../../shared/document";
import {
  FRAME_W,
  FRAME_H,
  type Vec2,
  normFromPixel,
  pixelFromNorm,
  distortPoint,
  undistortPoint,
  breathingScale,
} from "../lib/optics";
import type { CalibrationResult } from "../lib/calibration";
import { trueCoeffsAt } from "../lib/calibration";
import type { LensLiveState } from "../lib/lensProgram";
import type { CalibrationShot } from "../model/lensProfiles";
import { profileForCamera, trueBreathScale } from "../model/lensProfiles";
import { paintStageScene } from "../../cameras/lib/stageScene";

export type LensViewMode = "raw" | "corrected" | "compare";
export type FrameScene = "stage" | "grid";

export type OpticalChain = {
  focalMm: number;
  focusM: number;
  /** 原始画面生成时的真实呼吸倍率。 */
  breathScale: number;
};

export type RenderLensArgs = {
  canvas: HTMLCanvasElement;
  camera: Camera;
  time: number;
  /** 舞台场景使用的实时镜头状态；网格场景可改用 shotChain。 */
  lens?: LensLiveState;
  /** 显式光学链（网格校准帧使用所选 shot 的焦距/对焦）。 */
  chain?: OpticalChain;
  result: CalibrationResult;
  correction: boolean;
  scene: FrameScene;
  gridShot?: CalibrationShot;
  viewMode?: LensViewMode;
  compareSplit?: number;
  meshCols?: number;
  meshRows?: number;
};

/** 超大理想画布留白：反向畸变会把画幅角映射到设计画幅之外。 */
const SCRATCH_W = 1600;
const SCRATCH_H = 900;
const MARGIN_X = (SCRATCH_W - FRAME_W) / 2;
const MARGIN_Y = (SCRATCH_H - FRAME_H) / 2;
let scratchCanvas: HTMLCanvasElement | null = null;

function getScratch(): HTMLCanvasElement {
  if (!scratchCanvas) {
    scratchCanvas = document.createElement("canvas");
    scratchCanvas.width = SCRATCH_W;
    scratchCanvas.height = SCRATCH_H;
  }
  return scratchCanvas;
}

function toScratch(qDesign: Vec2): Vec2 {
  return { x: qDesign.x + MARGIN_X, y: qDesign.y + MARGIN_Y };
}

/** 绘制已知网格校准板的理想针孔画面（网格位于 shot.pose 决定的取景位置）。 */
export function paintCalibrationBoard(context: CanvasRenderingContext2D, shot: CalibrationShot) {
  context.fillStyle = "#0d1322";
  context.fillRect(0, 0, FRAME_W, FRAME_H);

  const rotation = (shot.pose.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const mapPoint = (p: Vec2): Vec2 => ({
    x: shot.pose.tx * HALF_W_X + 640 + shot.pose.scale * (cos * p.x - sin * p.y) * HALF_W_X,
    y: shot.pose.ty * HALF_H_Y + 360 + shot.pose.scale * (sin * p.x + cos * p.y) * HALF_H_Y,
  });
  // 上面的 tx/ty 是归一化平移，换算到像素需要乘半幅。
  const HALF_W_X = 640;
  const HALF_H_Y = 360;

  const spec = shot.segment === "A"
    ? { cols: 7, rows: 5 }
    : { cols: 11, rows: 7 };

  // 板体多边形（最外层网格四角）。
  const outer = [
    shot.corners.find((c) => c.row === 0 && c.col === 0)!,
    shot.corners.find((c) => c.row === 0 && c.col === spec.cols - 1)!,
    shot.corners.find((c) => c.row === spec.rows - 1 && c.col === spec.cols - 1)!,
    shot.corners.find((c) => c.row === spec.rows - 1 && c.col === 0)!,
  ].map((c) => mapPoint(c.canonical));

  context.save();
  context.beginPath();
  context.moveTo(outer[0].x, outer[0].y);
  outer.slice(1).forEach((p) => context.lineTo(p.x, p.y));
  context.closePath();
  context.fillStyle = "#16203a";
  context.fill();
  context.strokeStyle = "#3d4f86";
  context.lineWidth = 3;
  context.stroke();
  context.clip();

  // 网格线（沿行 / 沿列连接规范点的理想投影）。
  context.strokeStyle = "rgba(196, 210, 255, .92)";
  context.lineWidth = 2;
  for (let row = 0; row < spec.rows; row++) {
    context.beginPath();
    shot.corners.filter((c) => c.row === row).forEach((corner, index) => {
      const p = mapPoint(corner.canonical);
      if (index === 0) context.moveTo(p.x, p.y);
      else context.lineTo(p.x, p.y);
    });
    context.stroke();
  }
  for (let col = 0; col < spec.cols; col++) {
    context.beginPath();
    shot.corners.filter((c) => c.col === col).forEach((corner, index) => {
      const p = mapPoint(corner.canonical);
      if (index === 0) context.moveTo(p.x, p.y);
      else context.lineTo(p.x, p.y);
    });
    context.stroke();
  }

  // 理想角点标记。
  context.fillStyle = "#7fe0c3";
  for (const corner of shot.corners) {
    const p = mapPoint(corner.canonical);
    context.beginPath();
    context.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

/**
 * 网格细分 warp：把每个目标单元四角映射到源坐标，再用一次 drawImage
 * 把该单元对应的源包围盒近似映射到目标单元。网格足够密（20–40px/格）时，
 * 径向畸变在单元内近似仿射，且不会产生三角形裁剪接缝。
 */
function meshWarp(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  cols: number,
  rows: number,
  mapDestToSource: (dest: Vec2) => Vec2,
  outerClip?: { x0: number; y0: number; x1: number; y1: number },
) {
  ctx.save();
  if (outerClip) {
    ctx.beginPath();
    ctx.rect(outerClip.x0, outerClip.y0, outerClip.x1 - outerClip.x0, outerClip.y1 - outerClip.y0);
    ctx.clip();
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const cellW = FRAME_W / cols;
  const cellH = FRAME_H / rows;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x0 = col * cellW;
      const y0 = row * cellH;
      const x1 = x0 + cellW;
      const y1 = y0 + cellH;
      const s00 = mapDestToSource({ x: x0, y: y0 });
      const s10 = mapDestToSource({ x: x1, y: y0 });
      const s11 = mapDestToSource({ x: x1, y: y1 });
      const s01 = mapDestToSource({ x: x0, y: y1 });
      const sx = Math.min(s00.x, s10.x, s11.x, s01.x);
      const sy = Math.min(s00.y, s10.y, s11.y, s01.y);
      const sx2 = Math.max(s00.x, s10.x, s11.x, s01.x);
      const sy2 = Math.max(s00.y, s10.y, s11.y, s01.y);
      const sw = Math.max(1, sx2 - sx);
      const sh = Math.max(1, sy2 - sy);
      // 目标矩形外扩 0.6px，消除相邻单元的抗锯齿发丝缝。
      ctx.drawImage(source, sx, sy, sw, sh, x0, y0, cellW + 0.6, cellH + 0.6);
    }
  }
  ctx.restore();
}

/** 渲染一帧带镜头几何链的画面。 */
export function renderLensFrame(args: RenderLensArgs) {
  const {
    canvas,
    camera,
    time,
    result,
    correction,
    scene,
    gridShot,
    viewMode,
    compareSplit = 0.5,
    meshCols = 64,
    meshRows = 36,
  } = args;
  canvas.width = FRAME_W;
  canvas.height = FRAME_H;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#0b0a16";
  ctx.fillRect(0, 0, FRAME_W, FRAME_H);

  const chain: OpticalChain = args.chain ?? (args.lens
    ? { focalMm: args.lens.focalMm, focusM: args.lens.focusM, breathScale: args.lens.breathScale }
    : (() => {
        const profile = profileForCamera(camera.id);
        const focalMm = profile.nominalFocalMm;
        const focusM = 3;
        return { focalMm, focusM, breathScale: trueBreathScale(profile, focusM) };
      })());

  // 1) 绘制理想针孔场景到超大离屏画布。
  const scratch = getScratch();
  const sctx = scratch.getContext("2d")!;
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.fillStyle = "#0b0a16";
  sctx.fillRect(0, 0, SCRATCH_W, SCRATCH_H);
  sctx.save();
  sctx.translate(MARGIN_X, MARGIN_Y);
  if (scene === "grid" && gridShot) {
    paintCalibrationBoard(sctx, gridShot);
  } else {
    paintStageScene(sctx, camera, time, chain.focalMm / profileForCamera(camera.id).nominalFocalMm);
  }
  sctx.restore();

  const trueCoeffs = trueCoeffsAt(camera.id, chain.focalMm);

  // 2a) 原始镜头画面映射：raw 目标像素 -> 理想场景源坐标（真畸变 + 真呼吸求逆）。
  const mapRaw = (dest: Vec2): Vec2 => {
    const nRaw = normFromPixel(dest);
    const nQb = undistortPoint(nRaw, trueCoeffs);
    const nQ = { x: nQb.x / chain.breathScale, y: nQb.y / chain.breathScale };
    return toScratch(pixelFromNorm(nQ));
  };

  // 2b) 校正画面映射：校正目标 -> 用拟合模型正映射到 raw，再用真值链求逆回到理想场景。
  const fitCoeffs = result.activeCoeffs(chain.focalMm);
  const fitBreath = breathingScale(chain.focusM, result.betaNear);
  const mapCorrected = (dest: Vec2): Vec2 => {
    const nC = normFromPixel(dest);
    const nRfit = distortPoint({ x: nC.x * fitBreath, y: nC.y * fitBreath }, fitCoeffs);
    const nQb = undistortPoint(nRfit, trueCoeffs);
    const nQ = { x: nQb.x / chain.breathScale, y: nQb.y / chain.breathScale };
    return toScratch(pixelFromNorm(nQ));
  };

  const mode: LensViewMode = viewMode ?? (correction ? "corrected" : "raw");
  if (mode === "raw") {
    meshWarp(ctx, scratch, meshCols, meshRows, mapRaw);
  } else if (mode === "corrected") {
    meshWarp(ctx, scratch, meshCols, meshRows, mapCorrected);
  } else {
    meshWarp(ctx, scratch, meshCols, meshRows, mapRaw);
    const splitX = Math.round(FRAME_W * Math.min(0.98, Math.max(0.02, compareSplit)));
    meshWarp(
      ctx,
      scratch,
      meshCols,
      meshRows,
      mapCorrected,
      { x0: splitX, y0: 0, x1: FRAME_W, y1: FRAME_H },
    );
    // 对比分割线。
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(splitX, 0);
    ctx.lineTo(splitX, FRAME_H);
    ctx.stroke();
    ctx.restore();
  }
}
