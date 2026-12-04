import type { CameraId } from "../../../shared/document";
import {
  type DistortionCoeffs,
  type Vec2,
  distortPoint,
  breathingScale,
  seededNoise,
} from "../lib/optics";

export type SegmentId = "A" | "B";

/** 一个已知网格角点：canonical 是网格板上的已知规范坐标，observed 是导入的实测坐标。 */
export type GridCorner = {
  id: string;
  row: number;
  col: number;
  canonical: Vec2;
  observed: Vec2;
  depthM: number;
};

export type PoseMove = { tx: number; ty: number; rotationDeg: number; scale: number };

export type CalibrationShot = {
  id: string;
  segment: SegmentId;
  label: string;
  focalMm: number;
  focusM: number;
  gridDistanceM: number;
  /** 拍摄该帧时摄像机本身的移动（生成归档时使用；校准时由相似变换估计）。 */
  pose: PoseMove;
  corners: GridCorner[];
};

export type DepthReference = {
  id: string;
  distanceM: number;
  magnification: number;
  zone: "near" | "far";
  note: string;
};

export type FocusPullStop = {
  t: number;
  focusM: number;
  measuredScale: number;
};

export type FocusPullClip = {
  id: string;
  label: string;
  focalMm: number;
  duration: number;
  /** 明确标记：该片段不参与任何拟合，只用于核对。 */
  usedInFit: false;
  stops: FocusPullStop[];
};

export type GridSpec = {
  cols: number;
  rows: number;
  spanX: number;
  spanY: number;
  label: string;
};

export type DistortionAnchor = { focalMm: number; coeffs: DistortionCoeffs };

export type LensProfile = {
  id: string;
  cameraId: CameraId;
  archiveName: string;
  shortCode: string;
  nominalFocalMm: number;
  focalRange: [number, number];
  sensorWidthMm: number;
  /** 真实拉焦呼吸：m(d) = 1 + betaTrue/d + betaSecondOrder/d^2。 */
  betaTrue: number;
  betaSecondOrder: number;
  /** 远景呼吸拐点：超过 kick 距离后叠加额外倍率（模拟长焦镜组在远景端的呼吸变化）。 */
  breathFarKickM?: number;
  breathFarExtra?: number;
  distortionAnchors: DistortionAnchor[];
  segments: Record<SegmentId, GridSpec & { name: string; role: string; coverageNote: string }>;
  shots: CalibrationShot[];
  depthReferences: DepthReference[];
  validationClip: FocusPullClip;
};

const c = (k1: number, k2: number, k3 = 0): DistortionCoeffs => ({
  k1,
  k2,
  k3,
  p1: 0,
  p2: 0,
});

/** 按焦距在锚点之间线性插值真实畸变系数。 */
export function truthDistortionAt(
  profile: { distortionAnchors: DistortionAnchor[] },
  focalMm: number,
): DistortionCoeffs {
  const anchors = [...profile.distortionAnchors].sort((a, b) => a.focalMm - b.focalMm);
  if (focalMm <= anchors[0].focalMm) return { ...anchors[0].coeffs };
  const last = anchors[anchors.length - 1];
  if (focalMm >= last.focalMm) return { ...last.coeffs };
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (focalMm >= a.focalMm && focalMm <= b.focalMm) {
      const t = (focalMm - a.focalMm) / (b.focalMm - a.focalMm);
      return {
        k1: a.coeffs.k1 + (b.coeffs.k1 - a.coeffs.k1) * t,
        k2: a.coeffs.k2 + (b.coeffs.k2 - a.coeffs.k2) * t,
        k3: a.coeffs.k3 + (b.coeffs.k3 - a.coeffs.k3) * t,
        p1: 0,
        p2: 0,
      };
    }
  }
  return { ...last.coeffs };
}

export type LensProfileBase = Omit<LensProfile, "shots" | "depthReferences" | "validationClip">;

/** 归档生成使用的真实呼吸倍率（近距为 1/d 律；close 档案在远景端另有拐点项）。 */
export function trueBreathScale(
  profile: Pick<LensProfile, "betaTrue" | "betaSecondOrder" | "breathFarKickM" | "breathFarExtra">,
  focusM: number,
): number {
  let scale = 1 + profile.betaTrue / focusM + profile.betaSecondOrder / (focusM * focusM);
  if (profile.breathFarKickM && profile.breathFarExtra && focusM > profile.breathFarKickM) {
    const t = Math.min(1, (focusM - profile.breathFarKickM) / (14 - profile.breathFarKickM));
    const smooth = t * t * (3 - 2 * t);
    scale += profile.breathFarExtra * smooth;
  }
  return scale;
}

function gridLayout(spec: GridSpec): Vec2[] {
  const points: Vec2[] = [];
  for (let row = 0; row < spec.rows; row++) {
    for (let col = 0; col < spec.cols; col++) {
      points.push({
        x: -spec.spanX + (2 * spec.spanX * col) / (spec.cols - 1),
        y: -spec.spanY + (2 * spec.spanY * row) / (spec.rows - 1),
      });
    }
  }
  return points;
}

function poseSimilarity(pose: PoseMove) {
  const rotation = (pose.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return {
    tx: pose.tx,
    ty: pose.ty,
    scale: pose.scale,
    apply(p: Vec2): Vec2 {
      return {
        x: pose.tx + pose.scale * (cos * p.x - sin * p.y),
        y: pose.ty + pose.scale * (sin * p.x + cos * p.y),
      };
    },
  };
}

let noiseSeed = 1000;

function buildShot(
  profile: LensProfileBase,
  segment: SegmentId,
  spec: GridSpec,
  shotIndex: number,
  partial: {
    id: string;
    label: string;
    focalMm: number;
    focusM: number;
    pose: PoseMove;
    noiseAmplitude?: number;
  },
): CalibrationShot {
  const canonicalPoints = gridLayout(spec);
  const pose = poseSimilarity(partial.pose);
  const coeffs = truthDistortionAt(profile, partial.focalMm);
  const breath = trueBreathScale(profile, partial.focusM);
  const amplitude = partial.noiseAmplitude ?? 0.0007;
  const corners: GridCorner[] = canonicalPoints.map((canonical, index) => {
    const q = pose.apply(canonical);
    const breathed: Vec2 = { x: q.x * breath, y: q.y * breath };
    const raw = distortPoint(breathed, coeffs);
    noiseSeed += 1;
    const observed: Vec2 = {
      x: raw.x + seededNoise(noiseSeed + shotIndex * 31.7 + index * 3.13, amplitude),
      y: raw.y + seededNoise(noiseSeed + shotIndex * 17.3 + index * 7.77 + 99, amplitude),
    };
    return {
      id: `${partial.id}-C${String(index + 1).padStart(3, "0")}`,
      row: Math.floor(index / spec.cols),
      col: index % spec.cols,
      canonical,
      observed,
      depthM: partial.focusM,
    };
  });
  return {
    id: partial.id,
    segment,
    label: partial.label,
    focalMm: partial.focalMm,
    focusM: partial.focusM,
    gridDistanceM: partial.focusM,
    pose: partial.pose,
    corners,
  };
}

function buildDepthReferences(profile: LensProfileBase, distances: number[]): DepthReference[] {
  return distances.map((distanceM, index) => ({
    id: `DEP-${profile.id}-${index + 1}`,
    distanceM,
    magnification:
      trueBreathScale(profile, distanceM) + seededNoise(400 + index * 13 + profile.nominalFocalMm, 0.00035),
    zone: "near" as const,
    note: `近距深度参照 · ${distanceM.toFixed(1)} m 平面`,
  }));
}

function buildValidationClip(profile: LensProfileBase, stops: Array<[number, number]>): FocusPullClip {
  return {
    id: `PULL-${profile.shortCode}-V01`,
    label: "拉焦核对片段（未参与计算）",
    focalMm: profile.nominalFocalMm,
    duration: stops[stops.length - 1][0],
    usedInFit: false,
    stops: stops.map(([t, focusM], index) => ({
      t,
      focusM,
      measuredScale:
        trueBreathScale(profile, focusM) + seededNoise(900 + index * 29 + profile.nominalFocalMm, 0.0003),
    })),
  };
}

function buildProfile(base: LensProfileBase): LensProfile {
  const aSpec = base.segments.A;
  const bSpec = base.segments.B;
  const f = base.nominalFocalMm;
  const [wideF, teleF] = base.focalRange;
  const shots: CalibrationShot[] = [
    // 段 A：中央网格段 —— 只有画幅中央的小网格可用（长焦距取景 / 中央校准板）。
    buildShot(base, "A", aSpec, 1, {
      id: `${base.id}-A1`,
      label: `段A · 中央网格 @${f}mm / 2.2m`,
      focalMm: f,
      focusM: 2.2,
      pose: { tx: 0.012, ty: -0.008, rotationDeg: 0.22, scale: 1.015 },
      noiseAmplitude: 0.0011,
    }),
    buildShot(base, "A", aSpec, 2, {
      id: `${base.id}-A2`,
      label: `段A · 中央网格 @${f}mm / 3.4m`,
      focalMm: f,
      focusM: 3.4,
      pose: { tx: -0.018, ty: 0.011, rotationDeg: -0.31, scale: 0.985 },
      noiseAmplitude: 0.0011,
    }),
    // 段 B：全幅网格段 —— 满幅已知网格，边缘角点有实测参照；覆盖三个焦距锚点。
    buildShot(base, "B", bSpec, 3, {
      id: `${base.id}-B-W`,
      label: `段B · 全幅网格 @${wideF}mm / 3.0m`,
      focalMm: wideF,
      focusM: 3.0,
      pose: { tx: 0.006, ty: 0.004, rotationDeg: -0.12, scale: 1.008 },
    }),
    buildShot(base, "B", bSpec, 4, {
      id: `${base.id}-B-R1`,
      label: `段B · 全幅网格 @${f}mm / 2.6m`,
      focalMm: f,
      focusM: 2.6,
      pose: { tx: -0.01, ty: 0.006, rotationDeg: 0.18, scale: 1.012 },
    }),
    buildShot(base, "B", bSpec, 5, {
      id: `${base.id}-B-R2`,
      label: `段B · 全幅网格 @${f}mm / 4.6m`,
      focalMm: f,
      focusM: 4.6,
      pose: { tx: 0.015, ty: -0.012, rotationDeg: -0.2, scale: 0.992 },
    }),
    buildShot(base, "B", bSpec, 6, {
      id: `${base.id}-B-T`,
      label: `段B · 全幅网格 @${teleF}mm / 5.5m`,
      focalMm: teleF,
      focusM: 5.5,
      pose: { tx: -0.006, ty: -0.006, rotationDeg: 0.09, scale: 1.004 },
    }),
  ];
  const depthReferences = buildDepthReferences(base, [1.6, 2.2, 3.0, 4.2]);
  const validationClip = buildValidationClip(base, [
    [0, 1.6],
    [4, 2.2],
    [8, 3.0],
    [12, 4.2],
    [16, 6.0],
    [20, 9.0],
    [24, 14.0],
  ]);
  return { ...base, shots, depthReferences, validationClip };
}

const centralGrid = (): GridSpec & { name: string; role: string; coverageNote: string } => ({
  cols: 7,
  rows: 5,
  spanX: 0.34,
  spanY: 0.29,
  label: "中央网格 7×5",
  name: "校准段 A · 中央网格",
  role: "两段之一：只覆盖画幅中央，中央对齐精度高，边缘高阶项不可辨识。",
  coverageNote: "有效参照半径 r ≤ 0.45",
});

const fullGrid = (): GridSpec & { name: string; role: string; coverageNote: string } => ({
  cols: 11,
  rows: 7,
  spanX: 0.84,
  spanY: 0.78,
  label: "全幅网格 11×7",
  name: "校准段 B · 全幅网格",
  role: "两段之二：满幅网格含边缘角点，用于确定边缘弯曲与支持域。",
  coverageNote: "有效参照半径 r ≤ 1.15",
});

export const lensProfiles: LensProfile[] = [
  buildProfile({
    id: "LENS-W241635",
    cameraId: "wide",
    archiveName: "ZL 16–35mm T2.8 变焦镜头档案",
    shortCode: "ZL1635",
    nominalFocalMm: 24,
    focalRange: [16, 35],
    sensorWidthMm: 36,
    betaTrue: 0.018,
    betaSecondOrder: 0,
    distortionAnchors: [
      { focalMm: 16, coeffs: c(-0.095, 0.028) },
      { focalMm: 24, coeffs: c(-0.055, 0.018) },
      { focalMm: 35, coeffs: c(-0.012, 0.004) },
    ],
    segments: { A: centralGrid(), B: fullGrid() },
  }),
  buildProfile({
    id: "LENS-C50140",
    cameraId: "close",
    archiveName: "ZL 50–140mm T2.8 变焦镜头档案",
    shortCode: "ZL50140",
    nominalFocalMm: 85,
    focalRange: [50, 140],
    sensorWidthMm: 36,
    betaTrue: 0.02,
    betaSecondOrder: 0,
    breathFarKickM: 5,
    breathFarExtra: 0.0045,
    distortionAnchors: [
      { focalMm: 50, coeffs: c(0.02, -0.006) },
      { focalMm: 85, coeffs: c(0.035, -0.024) },
      { focalMm: 140, coeffs: c(0.052, -0.026) },
    ],
    segments: { A: centralGrid(), B: fullGrid() },
  }),
  buildProfile({
    id: "LENS-S2470",
    cameraId: "side",
    archiveName: "ZL 24–70mm T2.8 变焦镜头档案",
    shortCode: "ZL2470",
    nominalFocalMm: 50,
    focalRange: [24, 70],
    sensorWidthMm: 36,
    betaTrue: 0.014,
    betaSecondOrder: 0,
    distortionAnchors: [
      { focalMm: 24, coeffs: c(-0.06, 0.02) },
      { focalMm: 50, coeffs: c(-0.02, 0.006) },
      { focalMm: 70, coeffs: c(0.012, -0.004) },
    ],
    segments: { A: centralGrid(), B: fullGrid() },
  }),
  buildProfile({
    id: "LENS-O1650",
    cameraId: "overhead",
    archiveName: "ZL 16–50mm T2.8 变焦镜头档案",
    shortCode: "ZL1650",
    nominalFocalMm: 35,
    focalRange: [16, 50],
    sensorWidthMm: 36,
    betaTrue: 0.016,
    betaSecondOrder: 0,
    distortionAnchors: [
      { focalMm: 16, coeffs: c(-0.09, 0.028) },
      { focalMm: 35, coeffs: c(-0.045, 0.014) },
      { focalMm: 50, coeffs: c(-0.015, 0.005) },
    ],
    segments: { A: centralGrid(), B: fullGrid() },
  }),
];

const profileByCamera = new Map<CameraId, LensProfile>(lensProfiles.map((p) => [p.cameraId, p]));

export function profileForCamera(cameraId: CameraId): LensProfile {
  const profile = profileByCamera.get(cameraId);
  if (!profile) throw new Error(`缺少镜头档案: ${cameraId}`);
  return profile;
}

export function totalCornerCount(profile: LensProfile): number {
  return profile.shots.reduce((sum, shot) => sum + shot.corners.length, 0);
}
