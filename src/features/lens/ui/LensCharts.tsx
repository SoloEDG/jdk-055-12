import type { CalibrationResult } from "../lib/calibration";
import { radialBendAt } from "../lib/optics";

const CHART_W = 560;
const CHART_H = 250;
const PAD = { left: 46, right: 18, top: 18, bottom: 34 };

function xScale(r: number, rMax: number): number {
  return PAD.left + (r / rMax) * (CHART_W - PAD.left - PAD.right);
}

function yScale(valuePercent: number, yMax: number): number {
  const innerH = CHART_H - PAD.top - PAD.bottom;
  return PAD.top + innerH / 2 - (valuePercent / yMax) * (innerH / 2);
}

/** 两段校准的边缘弯曲曲线对比：中央一致、边缘外推可能相反。 */
export function SegmentCurveChart({ result }: { result: CalibrationResult }) {
  const { segmentFits, conflict, domain } = result;
  const rMax = 1.45;
  const yMax = 12;
  const samples = Array.from({ length: 73 }, (_, i) => (i / 72) * rMax);
  const curveA = samples.map((r) => ({ r, v: radialBendAt(segmentFits.A.coeffs, r) * 100 }));
  const curveB = samples.map((r) => ({ r, v: radialBendAt(segmentFits.B.coeffs, r) * 100 }));
  const pathFor = (curve: Array<{ r: number; v: number }>) =>
    curve
      .map((point, index) => `${index === 0 ? "M" : "L"}${xScale(point.r, rMax).toFixed(1)},${yScale(point.v, yMax).toFixed(1)}`)
      .join(" ");
  const compareX = xScale(conflict.compareRadius, rMax);
  const gridR = [0, 0.5, 1.0, 1.28, 1.414];

  return (
    <svg className="lens-chart" viewBox={`0 0 ${CHART_W} ${CHART_H}`} role="img" aria-label="两段校准边缘弯曲曲线对比">
      {/* 无参照外推环带 */}
      <rect
        x={xScale(domain.outerGridRadius, rMax)}
        y={PAD.top}
        width={xScale(rMax, rMax) - xScale(domain.outerGridRadius, rMax)}
        height={CHART_H - PAD.top - PAD.bottom}
        fill="rgba(255,185,165,.08)"
      />
      {/* 网格与坐标轴 */}
      {[-10, -5, 0, 5, 10].map((value) => (
        <g key={value}>
          <line
            x1={PAD.left}
            x2={CHART_W - PAD.right}
            y1={yScale(value, yMax)}
            y2={yScale(value, yMax)}
            stroke={value === 0 ? "rgba(229,226,239,.4)" : "rgba(229,226,239,.12)"}
            strokeWidth={1}
          />
          <text x={PAD.left - 8} y={yScale(value, yMax) + 4} textAnchor="end" fontSize={12} fill="#a09db4" fontFamily="IBM Plex Mono, monospace">
            {value}
          </text>
        </g>
      ))}
      {gridR.map((r) => (
        <g key={r}>
          <line x1={xScale(r, rMax)} x2={xScale(r, rMax)} y1={PAD.top} y2={CHART_H - PAD.bottom} stroke="rgba(229,226,239,.1)" strokeWidth={1} />
          <text x={xScale(r, rMax)} y={CHART_H - PAD.bottom + 18} textAnchor="middle" fontSize={12} fill="#a09db4" fontFamily="IBM Plex Mono, monospace">
            {r.toFixed(2)}
          </text>
        </g>
      ))}
      <text x={CHART_W - PAD.right} y={CHART_H - 4} textAnchor="end" fontSize={12} fill="#a09db4">
        归一化半径 r →
      </text>
      <text x={14} y={PAD.top + 6} fontSize={12} fill="#a09db4">
        径向位移 %
      </text>
      {/* 覆盖边界 */}
      <line x1={xScale(segmentFits.A.coverageRadius, rMax)} x2={xScale(segmentFits.A.coverageRadius, rMax)} y1={PAD.top} y2={CHART_H - PAD.bottom} stroke="#e8c98a" strokeWidth={1.5} strokeDasharray="4 5" />
      <line x1={xScale(segmentFits.B.coverageRadius, rMax)} x2={xScale(segmentFits.B.coverageRadius, rMax)} y1={PAD.top} y2={CHART_H - PAD.bottom} stroke="#7fe0c3" strokeWidth={1.5} strokeDasharray="4 5" />
      {/* 比较半径 */}
      <line x1={compareX} x2={compareX} y1={PAD.top} y2={CHART_H - PAD.bottom} stroke="#ffb9a5" strokeWidth={1.5} strokeDasharray="2 4" />
      <text x={compareX + 4} y={PAD.top + 12} fontSize={12} fill="#ffb9a5" fontFamily="IBM Plex Mono, monospace">
        r={conflict.compareRadius}
      </text>
      {/* 曲线 */}
      <path d={pathFor(curveA)} fill="none" stroke="#e8c98a" strokeWidth={3} strokeDasharray="9 6" />
      <path d={pathFor(curveB)} fill="none" stroke="#7fe0c3" strokeWidth={3} />
      {/* 图例 */}
      <g fontSize={13} fill="#e5e2ef" fontFamily="PingFang SC, sans-serif">
        <line x1={PAD.left + 8} y1={PAD.top + 4} x2={PAD.left + 40} y2={PAD.top + 4} stroke="#e8c98a" strokeWidth={3} strokeDasharray="9 6" />
        <text x={PAD.left + 48} y={PAD.top + 8}>段 A 中央一阶外推</text>
        <line x1={PAD.left + 8} y1={PAD.top + 24} x2={PAD.left + 40} y2={PAD.top + 24} stroke="#7fe0c3" strokeWidth={3} />
        <text x={PAD.left + 48} y={PAD.top + 28}>段 B 全幅二阶实测</text>
      </g>
    </svg>
  );
}

/** 拉焦核对片段：各对焦停留点的倍率预测误差。 */
export function BreathingErrorChart({ result }: { result: CalibrationResult }) {
  const stops = result.validation.stops;
  const chartW = 560;
  const chartH = 190;
  const pad = { left: 44, right: 14, top: 16, bottom: 34 };
  const maxAbs = 0.6;
  const innerW = chartW - pad.left - pad.right;
  const innerH = chartH - pad.top - pad.bottom;
  const barWidth = innerW / stops.length * 0.56;
  const yFor = (value: number) => pad.top + innerH / 2 - (value / maxAbs) * (innerH / 2);
  const colorOf = (status: string) => (status === "ok" ? "#7fe0c3" : status === "warn" ? "#e8c98a" : "#ff7a90");

  return (
    <svg className="lens-chart" viewBox={`0 0 ${chartW} ${chartH}`} role="img" aria-label="拉焦片段呼吸倍率误差">
      {[0.2, 0.5].map((threshold) => (
        <g key={threshold}>
          <line x1={pad.left} x2={chartW - pad.right} y1={yFor(threshold)} y2={yFor(threshold)} stroke="rgba(232,201,138,.4)" strokeWidth={1} strokeDasharray="5 5" />
          <line x1={pad.left} x2={chartW - pad.right} y1={yFor(-threshold)} y2={yFor(-threshold)} stroke="rgba(232,201,138,.4)" strokeWidth={1} strokeDasharray="5 5" />
          <text x={pad.left - 6} y={yFor(threshold) + 4} textAnchor="end" fontSize={11} fill="#a09db4" fontFamily="IBM Plex Mono, monospace">±{threshold}%</text>
        </g>
      ))}
      <line x1={pad.left} x2={chartW - pad.right} y1={yFor(0)} y2={yFor(0)} stroke="rgba(229,226,239,.4)" strokeWidth={1.2} />
      <text x={pad.left - 6} y={yFor(0) + 4} textAnchor="end" fontSize={11} fill="#a09db4" fontFamily="IBM Plex Mono, monospace">0</text>
      {stops.map((stop, index) => {
        const cx = pad.left + (index + 0.5) * (innerW / stops.length);
        const yValue = yFor(stop.errorPct);
        const yZero = yFor(0);
        const top = Math.min(yValue, yZero);
        const height = Math.max(2, Math.abs(yValue - yZero));
        return (
          <g key={stop.stop.t}>
            <rect x={cx - barWidth / 2} y={top} width={barWidth} height={height} rx={3} fill={colorOf(stop.status)} />
            <text x={cx} y={chartH - pad.bottom + 18} textAnchor="middle" fontSize={12} fill="#a09db4" fontFamily="IBM Plex Mono, monospace">
              {stop.stop.focusM.toFixed(1)}m
            </text>
            <text x={cx} y={top - 5} textAnchor="middle" fontSize={11} fill={colorOf(stop.status)} fontFamily="IBM Plex Mono, monospace">
              {stop.errorPct >= 0 ? "+" : ""}{stop.errorPct.toFixed(2)}
            </text>
          </g>
        );
      })}
      <text x={pad.left} y={12} fontSize={12} fill="#a09db4">
        实测呼吸倍率 − 近距参照拟合预测（%）
      </text>
    </svg>
  );
}
