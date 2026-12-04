import type { CameraId } from "../../../shared/document";
import {
  type DistortionCoeffs,
  type Similarity,
  type Vec2,
  CENTER_X,
  CENTER_Y,
  HALF_W,
  HALF_H,
  solveLinear,
  fitSimilarity,
  distortPoint,
  radialBendAt,
  fitBreathingBeta,
  breathingScale,
  horizontalFovDeg,
  rms,
} from "./optics";
import {
  type CalibrationShot,
  type LensProfile,
  type SegmentId,
  type FocusPullStop,
  lensProfiles,
  profileForCamera,
  truthDistortionAt,
} from "../model/lensProfiles";

export type ResidualSample = {
  shotId: string;
  cornerId: string;
  /** 实测角点（归一化）。 */
  observed: Vec2;
  /** 模型预测角点（归一化）。 */
  predicted: Vec2;
  /** 像素残差长度。 */
  errorPx: number;
  radius: number;
  center: boolean;
  edge: boolean;
};

export type ShotFit = {
  shotId: string;
  label: string;
  focalMm: number;
  focusM: number;
  pose: Similarity;
  poseEstimatedPx: { tx: number; ty: number };
  rotationDeg: number;
  scale: number;
  rmsPx: number;
};

export type SegmentFit = {
  segment: SegmentId;
  name: string;
  modelOrder: 1 | 2 | 3;
  focalMm: number;
  shotIds: string[];
  coeffs: DistortionCoeffs;
  shots: ShotFit[];
  residuals: ResidualSample[];
  rmsPx: number;
  rmsCenterPx: number;
  rmsEdgePx: number;
  maxPx: number;
  cornerCount: number;
  coverageRadius: number;
  /** 在比较半径 rCompare 处的边缘径向弯曲（归一化）。 */
  edgeBend: number;
  centerAligned: boolean;
};

export type StopValidation = {
  stop: FocusPullStop;
  predictedScale: number;
  /** 相对倍率误差（百分比）。 */
  errorPct: number;
  status: "ok" | "warn" | "fail";
};

export type ValidationResult = {
  clipId: string;
  clipLabel: string;
  betaNear: number;
  stops: StopValidation[];
  verdict: "pass" | "warn" | "fail";
  farMismatch: boolean;
  worstErrorPct: number;
};

export type ConflictReport = {
  detected: boolean;
  /** opposite：边缘弯曲方向相反；magnitude：同向但外推幅度显著分歧；none：一致。 */
  kind: "opposite" | "magnitude" | "none";
  compareRadius: number;
  bendA: number;
  bendB: number;
  signA: number;
  signB: number;
  difference: number;
  message: string;
};

export type CorrectionDomain = {
  /** 网格覆盖域多边形（归一化坐标，轴对齐矩形四角）。 */
  polygonNorm: Vec2[];
  polygonPx: Vec2[];
  coveragePct: number;
  /** 四个画幅角中缺参照的未定角点（像素坐标 + 归一化）。 */
  undeterminedCorners: Array<{ norm: Vec2; px: Vec2; label: string }>;
  outerGridRadius: number;
};

export type CorrectedFov = {
  nominalFovDeg: number;
  rawFovDeg: number;
  correctedFovDeg: number;
  breathScale: number;
  betaUsed: number;
  breathingUncertain: boolean;
};

export type CalibrationResult = {
  profile: LensProfile;
  headlineFocalMm: number;
  segmentFits: Record<SegmentId, SegmentFit>;
  focalTable: Array<{ focalMm: number; coeffs: DistortionCoeffs; rmsPx: number; segment: SegmentId }>;
  conflict: ConflictReport;
  domain: CorrectionDomain;
  validation: ValidationResult;
  betaNear: number;
  /** 运行时按当前焦距选取/插值的校正系数（优先全幅段 B 的实测拟合）。 */
  activeCoeffs: (focalMm: number) => DistortionCoeffs;
  correctedFov: (focalMm: number, focusM: number) => CorrectedFov;
};

/** 边缘比较半径：落在全幅网格外环（r≈1.15）之外、画幅角（r=√2）之内的无参照环带。 */
const COMPARE_RADIUS = 1.28;
const CENTER_RADIUS = 0.55;
const EDGE_RADIUS = 0.8;
const CENTER_RMS_LIMIT_PX = 1.2;

type PoseParams = { a: number; b: number; tx: number; ty: number };
type JointParams = { poses: PoseParams[]; coeffs: DistortionCoeffs; order: 1 | 2 | 3 };

function poseFromParams(p: PoseParams): Similarity {
  return { tx: p.tx, ty: p.ty, rotation: Math.atan2(p.b, p.a), scale: Math.hypot(p.a, p.b) };
}

function projectCorner(canonical: Vec2, pose: PoseParams, coeffs: DistortionCoeffs): Vec2 {
  const q = { x: pose.a * canonical.x - pose.b * canonical.y + pose.tx,
             y: pose.b * canonical.x + pose.a * canonical.y + pose.ty };
  return distortPoint(q, coeffs);
}

/** 计算全部角点的预测 - 实测残差（按 x/y 展开）。 */
function jointResiduals(shots: CalibrationShot[], params: JointParams): number[] {
  const out: number[] = [];
  shots.forEach((shot, si) => {
    const pose = params.poses[si];
    for (const corner of shot.corners) {
      const pred = projectCorner(corner.canonical, pose, params.coeffs);
      out.push(pred.x - corner.observed.x, pred.y - corner.observed.y);
    }
  });
  return out;
}

function paramVector(params: JointParams): number[] {
  const vector: number[] = [];
  for (const pose of params.poses) vector.push(pose.a, pose.b, pose.tx, pose.ty);
  vector.push(params.coeffs.k1);
  if (params.order >= 2) vector.push(params.coeffs.k2);
  if (params.order >= 3) vector.push(params.coeffs.k3);
  return vector;
}

function paramsFromVector(vector: number[], shots: CalibrationShot[], order: 1 | 2 | 3): JointParams {
  const poses: PoseParams[] = shots.map(() => ({ a: 1, b: 0, tx: 0, ty: 0 }));
  let offset = 0;
  for (let s = 0; s < shots.length; s++) {
    poses[s] = { a: vector[offset], b: vector[offset + 1], tx: vector[offset + 2], ty: vector[offset + 3] };
    offset += 4;
  }
  const coeffs: DistortionCoeffs = {
    k1: vector[offset] ?? 0,
    k2: order >= 2 ? vector[offset + 1] ?? 0 : 0,
    k3: order >= 3 ? vector[offset + 2] ?? 0 : 0,
    p1: 0,
    p2: 0,
  };
  return { poses, coeffs, order };
}

function cost(residuals: number[]): number {
  return residuals.reduce((sum, value) => sum + value * value, 0);
}

/**
 * 联合 Gauss–Newton（带 Levenberg 阻尼）标定一组同焦距网格帧：
 * 每帧一个相似变换（吸收摄像机平移/旋转/取景与拉焦缩放），
 * 全局共享径向畸变系数。摄像机移动与镜头畸变由此在同一优化中分离。
 */
function fitShotGroup(shots: CalibrationShot[], order: 1 | 2 | 3 = 2): {
  coeffs: DistortionCoeffs;
  poses: Similarity[];
  residuals: ResidualSample[];
  shotFits: ShotFit[];
  coverageRadius: number;
} {
  // 初始化：每帧相似变换由 canonical -> observed 最小二乘得到，畸变从 0 开始。
  const initPoses: PoseParams[] = shots.map((shot) => {
    const sim = fitSimilarity(
      shot.corners.map((corner) => corner.canonical),
      shot.corners.map((corner) => corner.observed),
    );
    return { a: sim.scale * Math.cos(sim.rotation), b: sim.scale * Math.sin(sim.rotation), tx: sim.tx, ty: sim.ty };
  });
  let params: JointParams = {
    poses: initPoses,
    coeffs: { k1: 0, k2: 0, k3: 0, p1: 0, p2: 0 },
    order,
  };

  const eps = 1e-6;
  let lambda = 1e-4;
  let residuals = jointResiduals(shots, params);
  let currentCost = cost(residuals);

  for (let iteration = 0; iteration < 18; iteration++) {
    const vector = paramVector(params);
    const nParams = vector.length;
    const nResiduals = residuals.length;
    const jacobian: number[][] = Array.from({ length: nResiduals }, () => new Array<number>(nParams).fill(0));
    for (let p = 0; p < nParams; p++) {
      const perturbed = [...vector];
      perturbed[p] += eps;
      const perturbedParams = paramsFromVector(perturbed, shots, order);
      const perturbedResiduals = jointResiduals(shots, perturbedParams);
      for (let r = 0; r < nResiduals; r++) {
        jacobian[r][p] = (perturbedResiduals[r] - residuals[r]) / eps;
      }
    }
    const hessian: number[][] = Array.from({ length: nParams }, () => new Array<number>(nParams).fill(0));
    const gradient = new Array<number>(nParams).fill(0);
    for (let r = 0; r < nResiduals; r++) {
      for (let i = 0; i < nParams; i++) {
        gradient[i] += jacobian[r][i] * residuals[r];
        for (let j = 0; j < nParams; j++) {
          hessian[i][j] += jacobian[r][i] * jacobian[r][j];
        }
      }
    }
    let accepted = false;
    for (let dampingTry = 0; dampingTry < 6; dampingTry++) {
      const damped = hessian.map((row, i) => row.map((value, j) => value + (i === j ? lambda * (hessian[i][i] || 1) : 0)));
      const rhs = gradient.map((value) => -value);
      const delta = solveLinear(damped, rhs);
      const trialVector = vector.map((value, i) => value + delta[i]);
      const trialParams = paramsFromVector(trialVector, shots, order);
      const trialResiduals = jointResiduals(shots, trialParams);
      const trialCost = cost(trialResiduals);
      if (Number.isFinite(trialCost) && trialCost < currentCost) {
        params = trialParams;
        residuals = trialResiduals;
        currentCost = trialCost;
        lambda = Math.max(1e-8, lambda * 0.3);
        accepted = true;
        break;
      }
      lambda *= 4;
    }
    if (!accepted) break;
  }

  const poses = params.poses.map(poseFromParams);
  const coeffs = params.coeffs;
  const residualSamples: ResidualSample[] = [];
  const shotFits: ShotFit[] = [];
  let coverageRadius = 0;

  shots.forEach((shot, shotIndex) => {
    const poseParam = params.poses[shotIndex];
    const pose = poses[shotIndex];
    const shotErrors: number[] = [];
    for (const corner of shot.corners) {
      const predicted = projectCorner(corner.canonical, poseParam, coeffs);
      const dx = (corner.observed.x - predicted.x) * HALF_W;
      const dy = (corner.observed.y - predicted.y) * HALF_H;
      const errorPx = Math.hypot(dx, dy);
      const ideal = {
        x: poseParam.a * corner.canonical.x - poseParam.b * corner.canonical.y + poseParam.tx,
        y: poseParam.b * corner.canonical.x + poseParam.a * corner.canonical.y + poseParam.ty,
      };
      const radius = Math.hypot(ideal.x, ideal.y);
      coverageRadius = Math.max(coverageRadius, radius);
      shotErrors.push(errorPx);
      residualSamples.push({
        shotId: shot.id,
        cornerId: corner.id,
        observed: corner.observed,
        predicted,
        errorPx,
        radius,
        center: radius < CENTER_RADIUS,
        edge: radius > EDGE_RADIUS,
      });
    }
    shotFits.push({
      shotId: shot.id,
      label: shot.label,
      focalMm: shot.focalMm,
      focusM: shot.focusM,
      pose,
      poseEstimatedPx: { tx: pose.tx * HALF_W, ty: pose.ty * HALF_H },
      rotationDeg: (pose.rotation * 180) / Math.PI,
      scale: pose.scale,
      rmsPx: rms(shotErrors),
    });
  });

  return { coeffs, poses, residuals: residualSamples, shotFits, coverageRadius };
}

/** 初始相似变换由 optics.fitSimilarity 直接给出。 */

function summarizeSegment(
  segment: SegmentId,
  profile: LensProfile,
  shots: CalibrationShot[],
  order: 1 | 2 | 3,
): SegmentFit {
  const group = fitShotGroup(shots, order);
  const spec = profile.segments[segment];
  const allErrors = group.residuals.map((r) => r.errorPx);
  const centerErrors = group.residuals.filter((r) => r.center).map((r) => r.errorPx);
  const edgeErrors = group.residuals.filter((r) => r.edge).map((r) => r.errorPx);
  const focalMm = shots[0]?.focalMm ?? profile.nominalFocalMm;
  return {
    segment,
    name: spec.name,
    modelOrder: order,
    focalMm,
    shotIds: shots.map((shot) => shot.id),
    coeffs: group.coeffs,
    shots: group.shotFits,
    residuals: group.residuals,
    rmsPx: rms(allErrors),
    rmsCenterPx: rms(centerErrors),
    rmsEdgePx: rms(edgeErrors),
    maxPx: Math.max(0, ...allErrors),
    cornerCount: group.residuals.length,
    coverageRadius: group.coverageRadius,
    edgeBend: radialBendAt(group.coeffs, COMPARE_RADIUS),
    centerAligned: rms(centerErrors) < CENTER_RMS_LIMIT_PX,
  };
}

function buildDomain(profile: LensProfile): CorrectionDomain {
  const spec = profile.segments.B;
  const norm: Vec2[] = [
    { x: -spec.spanX, y: -spec.spanY },
    { x: spec.spanX, y: -spec.spanY },
    { x: spec.spanX, y: spec.spanY },
    { x: -spec.spanX, y: spec.spanY },
  ];
  const polygonPx = norm.map((p) => ({ x: CENTER_X + p.x * HALF_W, y: CENTER_Y + p.y * HALF_H }));
  const coveragePct = spec.spanX * spec.spanY;
  const frameCorners: CorrectionDomain["undeterminedCorners"] = [
    { norm: { x: -1, y: -1 }, px: { x: 0, y: 0 }, label: "左上角 · 未定" },
    { norm: { x: 1, y: -1 }, px: { x: 1280, y: 0 }, label: "右上角 · 未定" },
    { norm: { x: 1, y: 1 }, px: { x: 1280, y: 720 }, label: "右下角 · 未定" },
    { norm: { x: -1, y: 1 }, px: { x: 0, y: 720 }, label: "左下角 · 未定" },
  ];
  return {
    polygonNorm: norm,
    polygonPx,
    coveragePct,
    undeterminedCorners: frameCorners,
    outerGridRadius: Math.hypot(spec.spanX, spec.spanY),
  };
}

function validateClip(profile: LensProfile, betaNear: number): ValidationResult {
  const clip = profile.validationClip;
  const stops: StopValidation[] = clip.stops.map((stop) => {
    const predictedScale = breathingScale(stop.focusM, betaNear);
    const errorPct = ((stop.measuredScale - predictedScale) / predictedScale) * 100;
    const abs = Math.abs(errorPct);
    const status: StopValidation["status"] = abs <= 0.2 ? "ok" : abs <= 0.5 ? "warn" : "fail";
    return { stop, predictedScale, errorPct, status };
  });
  const worstErrorPct = Math.max(...stops.map((s) => Math.abs(s.errorPct)));
  const farStops = stops.filter((s) => s.stop.focusM >= 6);
  const farMismatch = farStops.some((s) => s.status !== "ok");
  const hasFail = stops.some((s) => s.status === "fail");
  const verdict: ValidationResult["verdict"] = hasFail ? "fail" : farMismatch ? "warn" : "pass";
  return {
    clipId: clip.id,
    clipLabel: clip.label,
    betaNear,
    stops,
    verdict,
    farMismatch,
    worstErrorPct,
  };
}

function calibrate(profile: LensProfile): CalibrationResult {
  const ref = profile.nominalFocalMm;
  const aShots = profile.shots.filter((s) => s.segment === "A");
  const bRefShots = profile.shots.filter((s) => s.segment === "B" && Math.abs(s.focalMm - ref) < 0.01);
  const bWideShot = profile.shots.find((s) => s.segment === "B" && s.focalMm === profile.focalRange[0])!;
  const bTeleShot = profile.shots.find((s) => s.segment === "B" && s.focalMm === profile.focalRange[1])!;

  // 段 A：中央网格 + 一阶径向快速模型（中央对齐好，边缘外推不受约束）。
  const segmentA = summarizeSegment("A", profile, aShots, 1);
  // 段 B：全幅网格 + 二阶径向全项模型（边缘有实测角点，作为运行时校正基准）。
  const segmentB = summarizeSegment("B", profile, bRefShots, 2);
  const bWide = fitShotGroup([bWideShot], 2);
  const bTele = fitShotGroup([bTeleShot], 2);

  const bendA = segmentA.edgeBend;
  const bendB = segmentB.edgeBend;
  const signA = Math.sign(bendA);
  const signB = Math.sign(bendB);
  const difference = Math.abs(bendA - bendB);
  const opposite = signA !== 0 && signB !== 0 && signA !== signB;
  const magnitudeClash = difference > 0.012;
  const conflictDetected = segmentA.centerAligned && segmentB.centerAligned && (opposite || magnitudeClash);
  const kind: ConflictReport["kind"] = opposite ? "opposite" : magnitudeClash ? "magnitude" : "none";
  const bendText = (value: number) => `${value >= 0 ? "+" : ""}${(value * 100).toFixed(2)}%`;
  const conflict: ConflictReport = {
    detected: conflictDetected,
    kind,
    compareRadius: COMPARE_RADIUS,
    bendA,
    bendB,
    signA,
    signB,
    difference,
    message:
      kind === "opposite"
        ? `两段中央网格残差均低于 ${CENTER_RMS_LIMIT_PX}px，但在 r=${COMPARE_RADIUS} 的无参照边缘环带，外推弯曲方向相反（段A 一阶中央模型 ${bendText(bendA)}，段B 全幅二阶模型 ${bendText(bendB)}）。段A 的边缘外推不予采用，校正域以段B 实测覆盖为准，画幅角标记未定。`
        : kind === "magnitude"
          ? `两段中央对齐，但边缘外推幅度分歧 Δ=${(difference * 100).toFixed(2)}%（段A ${bendText(bendA)} / 段B ${bendText(bendB)}）：中央网格不足以约束高阶边缘项，边缘以全幅段 B 实测为准，缺参照角点标未定。`
          : `两段中央对齐且边缘弯曲一致（Δ=${(difference * 100).toFixed(2)}%），可互相印证；画幅四角仍无网格参照，标记未定。`,
  };

  const focalTable = [
    { focalMm: bWideShot.focalMm, coeffs: bWide.coeffs, rmsPx: rms(bWide.residuals.map((r) => r.errorPx)), segment: "B" as SegmentId },
    { focalMm: ref, coeffs: segmentB.coeffs, rmsPx: segmentB.rmsPx, segment: "B" as SegmentId },
    { focalMm: bTeleShot.focalMm, coeffs: bTele.coeffs, rmsPx: rms(bTele.residuals.map((r) => r.errorPx)), segment: "B" as SegmentId },
  ].sort((a, b) => a.focalMm - b.focalMm);

  const betaNear = fitBreathingBeta(profile.depthReferences);
  const validation = validateClip(profile, betaNear);
  const domain = buildDomain(profile);

  const activeCoeffs = (focalMm: number): DistortionCoeffs => {
    const table = focalTable;
    if (focalMm <= table[0].focalMm) return { ...table[0].coeffs };
    const last = table[table.length - 1];
    if (focalMm >= last.focalMm) return { ...last.coeffs };
    for (let i = 0; i < table.length - 1; i++) {
      const a = table[i];
      const b = table[i + 1];
      if (focalMm >= a.focalMm && focalMm <= b.focalMm) {
        const span = b.focalMm - a.focalMm || 1;
        const t = (focalMm - a.focalMm) / span;
        return {
          k1: a.coeffs.k1 + (b.coeffs.k1 - a.coeffs.k1) * t,
          k2: a.coeffs.k2 + (b.coeffs.k2 - a.coeffs.k2) * t,
          k3: a.coeffs.k3 + (b.coeffs.k3 - a.coeffs.k3) * t,
          p1: 0,
          p2: 0,
        };
      }
    }
    return { ...segmentB.coeffs };
  };

  const correctedFov = (focalMm: number, focusM: number): CorrectedFov => {
    const nominalFovDeg = horizontalFovDeg(focalMm, profile.sensorWidthMm);
    const breath = breathingScale(focusM, betaNear);
    const rawFovDeg = (2 * Math.atan(Math.tan((nominalFovDeg * Math.PI) / 360) / breath) * 180) / Math.PI;
    const breathingUncertain = validation.farMismatch && focusM >= 6;
    return {
      nominalFovDeg,
      rawFovDeg,
      correctedFovDeg: nominalFovDeg,
      breathScale: breath,
      betaUsed: betaNear,
      breathingUncertain,
    };
  };

  return {
    profile,
    headlineFocalMm: ref,
    segmentFits: { A: segmentA, B: segmentB },
    focalTable,
    conflict,
    domain,
    validation,
    betaNear,
    activeCoeffs,
    correctedFov,
  };
}

const resultCache = new Map<CameraId, CalibrationResult>();

export function getCalibration(cameraId: CameraId): CalibrationResult {
  const cached = resultCache.get(cameraId);
  if (cached) return cached;
  const result = calibrate(profileForCamera(cameraId));
  resultCache.set(cameraId, result);
  return result;
}

export function allCalibrations(): CalibrationResult[] {
  return lensProfiles.map((profile) => getCalibration(profile.cameraId));
}

/** 供渲染层使用：某镜头在当前焦距下的“真实”畸变（生成原始画面的 ground truth）。 */
export function trueCoeffsAt(cameraId: CameraId, focalMm: number): DistortionCoeffs {
  return truthDistortionAt(profileForCamera(cameraId), focalMm);
}
