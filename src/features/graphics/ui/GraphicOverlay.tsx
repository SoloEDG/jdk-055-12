import type { LowerThird } from "../../../shared/document";
import { graphicFontSize } from "../lib/graphicStyle";
export function GraphicOverlay({ graphic }: { graphic: LowerThird }) {
  if (!graphic.enabled) return null;
  return (
    <div className="lower-third">
      <strong style={{ fontSize: graphicFontSize(graphic.title) }}>{graphic.title}</strong>
      <span>{graphic.detail}</span>
    </div>
  );
}
