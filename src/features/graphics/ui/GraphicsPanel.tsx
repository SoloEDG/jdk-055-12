import type { LowerThird } from "../../../shared/document";
import { updateGraphic } from "../model/graphic";
export function GraphicsPanel({
  graphic,
  update,
  onAir,
  toggle,
}: {
  graphic: LowerThird;
  update: (graphic: LowerThird) => void;
  onAir: boolean;
  toggle: () => void;
}) {
  return (
    <section>
      <h2>
        字幕包装 <span>编辑预监稿</span>
      </h2>
      <label>
        主标题
        <input
          aria-label="字幕主标题"
          value={graphic.title}
          maxLength={28}
          onChange={(event) => update(updateGraphic(graphic, "title", event.target.value))}
        />
      </label>
      <label>
        副标题
        <input
          aria-label="字幕副标题"
          value={graphic.detail}
          maxLength={45}
          onChange={(event) => update(updateGraphic(graphic, "detail", event.target.value))}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={graphic.enabled}
          onChange={(event) => update({ ...graphic, enabled: event.target.checked })}
        />
        下次切入时带字幕
      </label>
      <button aria-pressed={onAir} onClick={toggle}>
        {onAir ? "撤下直播字幕" : "将预监字幕送出"}
      </button>
    </section>
  );
}
