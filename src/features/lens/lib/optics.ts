// 变焦镜头几何校准：坐标约定、径向畸变模型、最小二乘求解。
//
// 设计画幅固定为 1280x720（与舞台渲染坐标系一致）。
// 归一化坐标把 x / 640、y / 360 分别映射到 [-1, 1]，
// 因此画幅四角为 (±1, ±1)，径向半径 r = hypot(nx, ny)，角点 r = sqrt(2)。
// 生成校准数据、拟合、 warp 与叠加层全部使用同一套约定。

export const FRAME_W = 1280;
export const FRAME_H = 720;
export const CENTER_X = FRAME_W / 2;
export const CENTER_Y = FRAME_H / 2;
export const HALF_W = FRAME_W / 2;
export const HALF_H = FRAME_H / 2;

export type Vec2 = { x: number; y: number };

/** Brown 径向 + 切向畸变系数（正向：理想针孔坐标 -> 实测 raw 坐标）。 */
export type DistortionCoeffs = {
  k1: number;
  k2: number;
  k3: number;
  p1: number;
  p2: number;
};

export const zeroDistortion = (): DistortionCoeffs => ({ k1: 0, k2: 0, k3: 0, p1: 0, p2: 0 });

export function normFromPixel(p: Vec2): Vec2 {
  return { x: (p.x - CENTER_X) / HALF_W, y: (p.y - CENTER_Y) / HALF_H };
}

export function pixelFromNorm(n: Vec2): Vec2 {
  return { x: CENTER_X + n.x * HALF_W, y: CENTER_Y + n.y * HALF_H };
}

export function radius(n: Vec2): number {
  return Math.hypot(n.x, n.y);
}

/** 正向畸变：理想（针孔）归一化坐标 -> 镜头实测归一化坐标。 */
export function distortPoint(p: Vec2, c: DistortionCoeffs): Vec2 {
  const r2 = p.x * p.x + p.y * p.y;
  const r4 = r2 * r2;
  const r6 = r4 * r2;
  const radial = 1 + c.k1 * r2 + c.k2 * r4 + c.k3 * r6;
  const x = p.x * radial + c.p1 * (r2 + 2 * p.x * p.x) + c.p2 * 2 * p.x * p.y;
  const y = p.y * radial + c.p2 * (r2 + 2 * p.y * p.y) + c.p1 * 2 * p.x * p.y;
  return { x, y };
}

/** 反向畸变：实测 raw 归一化坐标 -> 理想针孔坐标（Newton 迭代求逆）。 */
export function undistortPoint(raw: Vec2, c: DistortionCoeffs, iterations = 12): Vec2 {
  let guess = { ...raw };
  for (let i = 0; i < iterations; i++) {
    const projected = distortPoint(guess, c);
    const dx = projected.x - raw.x;
    const dy = projected.y - raw.y;
    // 数值雅可比（中心差分），步长足够小且稳定。
    const eps = 1e-6;
    const px = distortPoint({ x: guess.x + eps, y: guess.y }, c);
    const py = distortPoint({ x: guess.x, y: guess.y + eps }, c);
    const j11 = (px.x - projected.x) / eps;
    const j12 = (py.x - projected.x) / eps;
    const j21 = (px.y - projected.y) / eps;
    const j22 = (py.y - projected.y) / eps;
    const det = j11 * j22 - j12 * j21;
    if (Math.abs(det) < 1e-12) break;
    const invDet = 1 / det;
    guess = {
      x: guess.x - invDet * (j22 * dx - j12 * dy),
      y: guess.y - invDet * (-j21 * dx + j11 * dy),
    };
  }
  return guess;
}

/** 径向弯曲量（沿半径方向的归一化位移），用于比较两段校准的边缘弯曲方向。 */
export function radialBendAt(c: DistortionCoeffs, r: number): number {
  return c.k1 * r * r * r + c.k2 * r ** 5 + c.k3 * r ** 7;
}

/** 解线性方程组 A x = b（高斯消元 + 部分主元），A 为 n×n。 */
export function solveLinear(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) continue;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const pivotValue = a[col][col];
    for (let j = col; j <= n; j++) a[col][j] /= pivotValue;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = a[row][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) a[row][j] -= factor * a[col][j];
    }
  }
  return a.map((row) => row[n]);
}

/**
 * 径向系数最小二乘拟合。
 * 对应关系为 (ideal, observed) 归一化坐标：
 *   obs - ideal = k1 * ideal * r² + k2 * ideal * r⁴ (+ k3 * ideal * r⁶)
 * 切向项在本模拟器的归档数据中为 0，不参与拟合。
 */
export function fitRadialCoefficients(
  correspondences: Array<{ ideal: Vec2; observed: Vec2 }>,
  order: 1 | 2 | 3 = 2,
): DistortionCoeffs {
  const terms = order === 3 ? [2, 4, 6] : order === 1 ? [2] : [2, 4];
  const n = terms.length;
  const ata: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const atb = new Array<number>(n).fill(0);
  for (const { ideal, observed } of correspondences) {
    const r2 = ideal.x * ideal.x + ideal.y * ideal.y;
    const powers = terms.map((power) => r2 ** (power / 2)); // r^power
    for (const axis of [0, 1] as const) {
      const q = axis === 0 ? ideal.x : ideal.y;
      const target = (axis === 0 ? observed.x : observed.y) - q;
      const rows = powers.map((rp) => q * rp);
      for (let i = 0; i < n; i++) {
        atb[i] += rows[i] * target;
        for (let j = 0; j < n; j++) ata[i][j] += rows[i] * rows[j];
      }
    }
  }
  const solution = solveLinear(ata, atb);
  return {
    k1: solution[0] ?? 0,
    k2: solution[1] ?? 0,
    k3: order === 3 ? solution[2] ?? 0 : 0,
    p1: 0,
    p2: 0,
  };
}

export type Similarity = { tx: number; ty: number; rotation: number; scale: number };

/**
 * 拟合二维相似变换（平移 + 旋转 + 均匀缩放）：canonical -> observed。
 * 用于把“摄像机本身的移动 / 取景缩放”从镜头畸变中分离。
 * 使用复数最小二乘：z_obs ≈ s * e^{iθ} * z_can + t。
 */
export function fitSimilarity(
  canonical: Vec2[],
  observed: Vec2[],
): Similarity {
  const count = Math.min(canonical.length, observed.length);
  if (count === 0) return { tx: 0, ty: 0, rotation: 0, scale: 1 };
  const meanC = canonical.reduce((acc, p) => ({ x: acc.x + p.x / count, y: acc.y + p.y / count }), {
    x: 0,
    y: 0,
  });
  const meanO = observed.reduce((acc, p) => ({ x: acc.x + p.x / count, y: acc.y + p.y / count }), {
    x: 0,
    y: 0,
  });
  let numeratorRe = 0;
  let numeratorIm = 0;
  let denominator = 0;
  for (let i = 0; i < count; i++) {
    const cx = canonical[i].x - meanC.x;
    const cy = canonical[i].y - meanC.y;
    const ox = observed[i].x - meanO.x;
    const oy = observed[i].y - meanO.y;
    // (ox + i oy) * conj(cx + i cy) 的实部/虚部
    numeratorRe += ox * cx + oy * cy;
    numeratorIm += oy * cx - ox * cy;
    denominator += cx * cx + cy * cy;
  }
  if (denominator < 1e-12) return { tx: meanO.x, ty: meanO.y, rotation: 0, scale: 1 };
  const a = numeratorRe / denominator; // scale * cos(θ)
  const b = numeratorIm / denominator; // scale * sin(θ)
  const scale = Math.hypot(a, b);
  const rotation = Math.atan2(b, a);
  // t = meanO - (a + i b) * meanC
  const tx = meanO.x - (a * meanC.x - b * meanC.y);
  const ty = meanO.y - (b * meanC.x + a * meanC.y);
  return { tx, ty, rotation, scale };
}

export function applySimilarity(p: Vec2, s: Similarity): Vec2 {
  const cos = Math.cos(s.rotation);
  const sin = Math.sin(s.rotation);
  return {
    x: s.tx + s.scale * (cos * p.x - sin * p.y),
    y: s.ty + s.scale * (sin * p.x + cos * p.y),
  };
}

/** 确定性伪噪声（归档数据的角点检测噪声），保证每次加载结果一致。 */
export function seededNoise(seed: number, amplitude: number): number {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  const fraction = value - Math.floor(value);
  return (fraction - 0.5) * 2 * amplitude;
}

/** 由焦距与传感器宽度估算水平视场角（度）。 */
export function horizontalFovDeg(focalMm: number, sensorWidthMm = 36): number {
  return (2 * Math.atan(sensorWidthMm / (2 * focalMm)) * 180) / Math.PI;
}

/** 拉焦呼吸：对焦距离 d（米）时的放大倍率，模型 m = 1 + beta / d。 */
export function breathingScale(distanceM: number, betaM: number): number {
  if (distanceM <= 0) return 1;
  return 1 + betaM / distanceM;
}

/** 由近距深度参照拟合呼吸系数 beta（过原点模型 m - 1 = beta / d）。 */
export function fitBreathingBeta(references: Array<{ distanceM: number; magnification: number }>): number {
  let numerator = 0;
  let denominator = 0;
  for (const ref of references) {
    const x = 1 / ref.distanceM;
    const y = ref.magnification - 1;
    numerator += x * y;
    denominator += x * x;
  }
  return denominator > 1e-12 ? numerator / denominator : 0;
}

export function rms(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length);
}
