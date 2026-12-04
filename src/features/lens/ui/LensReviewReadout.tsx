import type { LensSnapshot } from "../../../shared/document";

const verdictLabel: Record<LensSnapshot["breathingVerdict"], { text: string; className: string }> = {
  pass: { text: "拉焦核对通过", className: "success" },
  warn: { text: "远景呼吸待证", className: "warning" },
  fail: { text: "拉焦核对不通过", className: "warning" },
};

/** 节目回看里的镜头档案核对卡：当时焦距、清晰位置、经过校正的视野。 */
export function LensReviewReadout({ lens }: { lens?: LensSnapshot }) {
  if (!lens) {
    return (
      <div className="lens-review-readout">
        <h3>镜头档案核对</h3>
        <p>该条节目记录生成于镜头校准功能挂载之前，无焦距 / 清晰位置快照。</p>
      </div>
    );
  }
  const verdict = verdictLabel[lens.breathingVerdict];
  return (
    <div className="lens-review-readout" aria-label="当时镜头参数与校正视野">
      <h3>
        镜头档案核对 <span className="mono">{lens.shortCode}</span>
      </h3>
      <dl>
        <div>
          <dt>当时焦距</dt>
          <dd>{lens.focalMm.toFixed(0)} mm</dd>
        </div>
        <div>
          <dt>清晰位置（对焦距离）</dt>
          <dd>{lens.focusM.toFixed(1)} m</dd>
        </div>
        <div>
          <dt>镜头标称视野</dt>
          <dd>{lens.fovDeg.toFixed(1)}°</dd>
        </div>
        <div>
          <dt>经过校正的视野</dt>
          <dd className="success">{lens.correctedFovDeg.toFixed(1)}°</dd>
        </div>
        <div>
          <dt>校正域覆盖</dt>
          <dd>{lens.domainCoveragePct}%</dd>
        </div>
        <div>
          <dt>边缘校准</dt>
          <dd className={lens.conflict ? "warning" : "success"}>
            {lens.conflict ? "两段边缘分歧 · 角点未定" : "两段一致"}
          </dd>
        </div>
        <div>
          <dt>拉焦呼吸核对</dt>
          <dd className={verdict.className}>{verdict.text}</dd>
        </div>
      </dl>
    </div>
  );
}
