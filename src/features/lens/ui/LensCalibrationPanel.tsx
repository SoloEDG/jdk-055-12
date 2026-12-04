import { useMemo, useRef } from "react";
import type { CameraId } from "../../../shared/document";
import { cameras } from "../../cameras/model/cameras";
import { lensProfiles } from "../model/lensProfiles";
import { lensStateAt } from "../lib/lensProgram";
import { LensPreviewCanvas } from "./LensPreviewCanvas";
import { LensOverlayLayer } from "./LensOverlay";
import { SegmentCurveChart, BreathingErrorChart } from "./LensCharts";
import type { LensStudio, OverlayFlags } from "./useLensStudio";

const overlayLabels: Array<{ key: keyof OverlayFlags; label: string; hint: string }> = [
  { key: "domain", label: "校正域", hint: "网格支持范围" },
  { key: "residual", label: "残差矢量", hint: "角点拟合偏差 ×18" },
  { key: "grid", label: "网格", hint: "导入网格 / 参考线" },
  { key: "undetermined", label: "未定角点", hint: "无参照角落" },
];

const viewModes = [
  { id: "raw", label: "原始画面" },
  { id: "corrected", label: "几何校正" },
  { id: "compare", label: "左右对比" },
] as const;

const verdictText = { pass: "核对通过", warn: "远景预警", fail: "核对不通过" } as const;

function downloadArchive(lens: LensStudio) {
  const result = lens.activeResult;
  const payload = {
    kind: "lens-calibration-archive",
    version: 1,
    exportedAt: new Date().toISOString(),
    lensId: lens.activeProfile.id,
    cameraId: lens.activeId,
    profile: {
      archiveName: lens.activeProfile.archiveName,
      focalRange: lens.activeProfile.focalRange,
      sensorWidthMm: lens.activeProfile.sensorWidthMm,
      betaNear: result.betaNear,
    },
    segments: {
      A: { coeffs: result.segmentFits.A.coeffs, rmsCenterPx: result.segmentFits.A.rmsCenterPx },
      B: { coeffs: result.segmentFits.B.coeffs, rmsCenterPx: result.segmentFits.B.rmsCenterPx },
    },
    conflict: result.conflict,
    domain: { coveragePct: result.domain.coveragePct, undetermined: result.domain.undeterminedCorners.length },
    validation: {
      clipId: result.validation.clipId,
      verdict: result.validation.verdict,
      stops: result.validation.stops,
    },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = `${lens.activeProfile.shortCode}-calibration.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function LensCalibrationPanel({ lens, time }: { lens: LensStudio; time: number }) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const profile = lens.activeProfile;
  const result = lens.activeResult;
  const fitA = result.segmentFits.A;
  const fitB = result.segmentFits.B;
  const live = lensStateAt(lens.activeId, time);

  const gridShots = useMemo(
    () =>
      profile.shots.filter(
        (shot) =>
          shot.segment === lens.segment &&
          (lens.segment === "A" || Math.abs(shot.focalMm - profile.nominalFocalMm) < 0.01),
      ),
    [profile, lens.segment],
  );
  const gridShot = gridShots.find((item) => item.id === lens.gridShotId) ?? gridShots[0];

  return (
    <section className="lens-section" aria-label="变焦镜头几何校准工作台">
      <h2>
        镜头几何校准
        <span>变焦镜头档案 · 畸变 / 拉焦呼吸 / 摄像机移动分离</span>
      </h2>

      <div className="lens-layout">
        {/* 左：预监查看 */}
        <div className="lens-preview-col">
          <div className="lens-toolbar">
            <div className="segmented" role="group" aria-label="预监内容">
              <button aria-pressed={lens.scene === "grid"} onClick={() => lens.setScene("grid")}>
                已知网格帧
              </button>
              <button aria-pressed={lens.scene === "stage"} onClick={() => lens.setScene("stage")}>
                舞台构图
              </button>
            </div>
            <div className="segmented" role="group" aria-label="校正视图">
              {viewModes.map((mode) => (
                <button
                  key={mode.id}
                  aria-pressed={lens.viewMode === mode.id}
                  onClick={() => lens.setViewMode(mode.id)}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          <div className="lens-overlay-toggles" role="group" aria-label="预监叠加层">
            {overlayLabels.map((item) => (
              <button
                key={item.key}
                className="overlay-chip"
                aria-pressed={lens.overlays[item.key]}
                title={item.hint}
                onClick={() => lens.toggleOverlay(item.key)}
              >
                <span className="overlay-dot" />
                {item.label}
              </button>
            ))}
          </div>

          <div className="lens-preview-frame">
            <LensPreviewCanvas lens={lens} time={time} />
            <LensOverlayLayer
              result={result}
              flags={lens.overlays}
              scene={lens.scene}
              shot={lens.scene === "grid" ? gridShot : undefined}
              segmentFit={result.segmentFits[lens.segment]}
            />
            <div className="lens-frame-badge">
              {lens.scene === "grid" && gridShot ? gridShot.id : `${profile.shortCode} · 演出画面 @${live.focalMm.toFixed(0)}mm`}
            </div>
          </div>

          {lens.viewMode === "compare" && (
            <label className="compare-slider">
              对比分割
              <input
                aria-label="原始与校正对比分割位置"
                type="range"
                min="0.05"
                max="0.95"
                step="0.01"
                value={lens.compareSplit}
                onChange={(event) => lens.setCompareSplit(+event.target.value)}
              />
              <span className="mono">{Math.round(lens.compareSplit * 100)}%</span>
            </label>
          )}

          {lens.scene === "grid" && (
            <div className="segment-switch-row">
              <div className="segmented" role="group" aria-label="选择校准段">
                <button aria-pressed={lens.segment === "A"} onClick={() => lens.setSegment("A")}>
                  校准段 A · 中央网格 7×5
                </button>
                <button aria-pressed={lens.segment === "B"} onClick={() => lens.setSegment("B")}>
                  校准段 B · 全幅网格 11×7
                </button>
              </div>
            </div>
          )}

          {lens.scene === "grid" && (
            <div className="shot-switch" role="group" aria-label="选择校准网格帧">
              {gridShots.map((shot) => (
                <button
                  key={shot.id}
                  aria-pressed={shot.id === gridShot?.id}
                  onClick={() => lens.setGridShotId(shot.id)}
                >
                  {shot.label}
                </button>
              ))}
            </div>
          )}

          <p className="lens-note">
            舞台拱形门廊与飘带是真实弯曲的装饰线：校正只反演镜头几何畸变，装饰线按真实投影保留弯曲，不会被拉直；
            网格未覆盖的四个画幅角标记为「未定」，不做外推校正承诺。
          </p>
        </div>

        {/* 右：档案、分析与核对 */}
        <div className="lens-analysis-col">
          <div className="lens-card lens-profile-card">
            <div className="lens-profile-tabs" role="tablist" aria-label="机位镜头档案">
              {lens.cameraIds.map((id: CameraId, index) => {
                const item = lensProfiles.find((p) => p.cameraId === id)!;
                const cam = cameras.find((c) => c.id === id)!;
                return (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={lens.activeId === id}
                    className={lens.activeId === id ? "active" : ""}
                    onClick={() => lens.selectProfile(id)}
                  >
                    <span className="mono">CAM {index + 1} · {item.shortCode}</span>
                    <strong>{cam.name}</strong>
                    <small>{cam.lens} / 档案 {item.focalRange[0]}–{item.focalRange[1]}mm</small>
                  </button>
                );
              })}
            </div>
            <div className="lens-import-row">
              <button className="primary" disabled={lens.importing === lens.activeId} onClick={() => lens.importPackage()}>
                {lens.importing === lens.activeId ? "正在导入校准包…" : "导入网格与深度参照校准包"}
              </button>
              <button onClick={() => fileInputRef.current?.click()}>导入 JSON 档案</button>
              <button onClick={() => downloadArchive(lens)}>导出校准档案</button>
              {!lens.followPreview && (
                <button className="subtle" onClick={lens.follow}>
                  跟随预监机位
                </button>
              )}
              <input
                ref={fileInputRef}
                className="lens-file-input"
                type="file"
                accept="application/json,.json"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) lens.importJsonFile(file);
                  event.target.value = "";
                }}
              />
            </div>
            <label className="check lens-apply-check">
              <input
                type="checkbox"
                checked={lens.correction[lens.activeId]}
                onChange={() => lens.toggleCorrection(lens.activeId)}
              />
              将 {profile.shortCode} 的校正链应用到该机位 PVW / PGM 画面
            </label>
          </div>

          <div className={`lens-card conflict-card ${result.conflict.detected ? "is-warn" : "is-ok"}`}>
            <h3>
              两段校准边缘核对
              <span className={`status-pill ${result.conflict.detected ? "warn" : "ok"}`}>
                {result.conflict.kind === "opposite"
                  ? "边缘反向弯曲"
                  : result.conflict.kind === "magnitude"
                    ? "边缘幅度分歧"
                    : "两段一致"}
              </span>
            </h3>
            <SegmentCurveChart result={result} />
            <div className="segment-stats">
              <div className="segment-stat seg-a">
                <h4>{fitA.name}</h4>
                <dl>
                  <div><dt>模型</dt><dd>一阶径向 k1</dd></div>
                  <div><dt>中央残差 RMS</dt><dd className="success">{fitA.rmsCenterPx.toFixed(2)} px</dd></div>
                  <div><dt>总 RMS / 最大</dt><dd>{fitA.rmsPx.toFixed(2)} / {fitA.maxPx.toFixed(2)} px</dd></div>
                  <div><dt>覆盖半径 r</dt><dd>{fitA.coverageRadius.toFixed(2)}</dd></div>
                  <div><dt>边缘外推 @r={result.conflict.compareRadius}</dt><dd className="warning">{(fitA.edgeBend * 100).toFixed(2)}%</dd></div>
                </dl>
              </div>
              <div className="segment-stat seg-b">
                <h4>{fitB.name}</h4>
                <dl>
                  <div><dt>模型</dt><dd>二阶径向 k1/k2</dd></div>
                  <div><dt>中央残差 RMS</dt><dd className="success">{fitB.rmsCenterPx.toFixed(2)} px</dd></div>
                  <div><dt>边缘残差 RMS</dt><dd>{fitB.rmsEdgePx.toFixed(2)} px</dd></div>
                  <div><dt>覆盖半径 r</dt><dd>{fitB.coverageRadius.toFixed(2)}</dd></div>
                  <div><dt>边缘预测 @r={result.conflict.compareRadius}</dt><dd className={result.conflict.kind === "opposite" ? "warning" : "success"}>{(fitB.edgeBend * 100).toFixed(2)}%</dd></div>
                </dl>
              </div>
            </div>
            <p className="conflict-message">{result.conflict.message}</p>
          </div>

          <div className="lens-card">
            <h3>畸变 · 呼吸 · 机位移动 分解</h3>
            <div className="decompose-grid">
              <div>
                <h4>镜头畸变（按焦距索引）</h4>
                <table className="lens-table">
                  <thead>
                    <tr><th>焦距</th><th>k1</th><th>k2</th><th>RMS</th></tr>
                  </thead>
                  <tbody>
                    {result.focalTable.map((row) => (
                      <tr key={row.focalMm}>
                        <td className="mono">{row.focalMm}mm</td>
                        <td className="mono">{row.coeffs.k1.toFixed(4)}</td>
                        <td className="mono">{row.coeffs.k2.toFixed(4)}</td>
                        <td className="mono">{row.rmsPx.toFixed(2)}px</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <h4>拉焦呼吸（近距深度参照）</h4>
                <dl className="compact-dl">
                  <div><dt>拟合 β</dt><dd className="mono">{result.betaNear.toFixed(4)} m</dd></div>
                  <div><dt>当前节目焦距</dt><dd className="mono">{live.focalMm.toFixed(0)} mm</dd></div>
                  <div><dt>当前清晰位置</dt><dd className="mono">{live.focusM.toFixed(1)} m</dd></div>
                  <div><dt>当前呼吸倍率</dt><dd className="mono">×{live.breathScale.toFixed(4)}</dd></div>
                </dl>
                <ul className="depth-ref-list">
                  {profile.depthReferences.map((ref) => (
                    <li key={ref.id}>
                      <span className="mono">{ref.distanceM.toFixed(1)} m</span>
                      <span>实测放大 ×{ref.magnification.toFixed(4)}</span>
                    </li>
                  ))}
                </ul>
                <p className="small-note">近距参照只覆盖 1.6–4.2 m，无法单独证明 6–14 m 远景的呼吸比例，远景须由未参与计算的拉焦片段核对。</p>
              </div>
              <div>
                <h4>摄像机本身移动（逐帧相似对齐）</h4>
                <table className="lens-table">
                  <thead>
                    <tr><th>校准帧</th><th>Δx</th><th>Δy</th><th>旋转</th><th>缩放</th></tr>
                  </thead>
                  <tbody>
                    {[...fitA.shots, ...fitB.shots].map((shot) => (
                      <tr key={shot.shotId}>
                        <td className="shot-id">{shot.shotId.replace(profile.id, "")}</td>
                        <td className="mono">{shot.poseEstimatedPx.tx.toFixed(1)}</td>
                        <td className="mono">{shot.poseEstimatedPx.ty.toFixed(1)}</td>
                        <td className="mono">{shot.rotationDeg.toFixed(2)}°</td>
                        <td className="mono">{shot.scale.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="small-note">平移 / 旋转 / 取景缩放由相似变换吸收，不计入镜头畸变；固定焦距拉焦的缩放变化归入呼吸。</p>
              </div>
            </div>
          </div>

          <div className="lens-card domain-card">
            <h3>可支持的校正域与未定角落</h3>
            <div className="domain-stats">
              <div><strong>{Math.round(result.domain.coveragePct * 100)}%</strong><span>网格覆盖面积</span></div>
              <div><strong>{result.domain.undeterminedCorners.length}</strong><span>缺参照角点</span></div>
              <div><strong>r≤{result.domain.outerGridRadius.toFixed(2)}</strong><span>实测参照半径</span></div>
            </div>
            <ul className="undetermined-list">
              {result.domain.undeterminedCorners.map((corner) => (
                <li key={corner.label}>
                  <span className="未定-dot" />
                  {corner.label}
                </li>
              ))}
            </ul>
            <p className="small-note">
              校正域内使用段 B 实测系数反畸变；域外角点（画幅四角）没有任何网格参照，叠加橙色「未定」标记，
              不采用段 A 的边缘外推，也不把舞台真实曲线强行拉直。
            </p>
          </div>

          <div className={`lens-card validation-card verdict-${result.validation.verdict}`}>
            <h3>
              拉焦片段核对
              <span className="status-pill none">{result.validation.clipId} · 未参与计算</span>
            </h3>
            <div className="validation-actions">
              <button onClick={lens.runValidation} disabled={lens.checking}>
                {lens.checking ? "正在逐停留点核对…" : "用拉焦片段重新核对"}
              </button>
              <span className={`verdict-text ${result.validation.verdict}`}>
                判定：{verdictText[result.validation.verdict]}（最大偏差 {result.validation.worstErrorPct.toFixed(2)}%）
              </span>
            </div>
            <BreathingErrorChart result={result} />
            <table className="lens-table validation-table">
              <thead>
                <tr><th>片段时刻</th><th>对焦距离</th><th>实测倍率</th><th>近距模型预测</th><th>偏差</th><th>判定</th></tr>
              </thead>
              <tbody>
                {result.validation.stops.map((stop) => (
                  <tr key={stop.stop.t} className={`stop-${stop.status}`}>
                    <td className="mono">{stop.stop.t.toFixed(0)}s</td>
                    <td className="mono">{stop.stop.focusM.toFixed(1)}m</td>
                    <td className="mono">{stop.stop.measuredScale.toFixed(5)}</td>
                    <td className="mono">{stop.predictedScale.toFixed(5)}</td>
                    <td className={`mono ${stop.status === "ok" ? "success" : "warning"}`}>
                      {stop.errorPct >= 0 ? "+" : ""}{stop.errorPct.toFixed(3)}%
                    </td>
                    <td><span className={`status-pill ${stop.status === "ok" ? "ok" : "warn"}`}>{stop.status === "ok" ? "一致" : stop.status === "warn" ? "超出外推" : "失配"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="conflict-message">
              {result.validation.verdict === "pass"
                ? "核对片段各停留点与近距参照拟合的呼吸比例一致，该档案当前焦距 / 对焦范围内的呼吸补偿可信。"
                : result.validation.farMismatch
                  ? "核对片段的近距停留点一致，但 6 m 以远远景停留点偏离近距 1/d 拟合：远景呼吸比例不能由近处参照证明，回看该镜头远景时显示「远景呼吸待证」，校正视野保留不确定标记。"
                  : "核对片段出现显著倍率失配，需补充深度参照后重新校准。"}
            </p>
          </div>

          <div className="lens-card log-card">
            <h3>导入与核对日志</h3>
            <ul className="lens-log">
              {lens.log.map((entry) => (
                <li key={entry.id} className={`log-${entry.tone}`}>
                  <span className="mono log-time">{entry.time}</span>
                  <span>{entry.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
