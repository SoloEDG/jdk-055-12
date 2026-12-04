import type { LowerThird } from "../../../shared/document";
export const initialGraphic: LowerThird = {
  title: "山海之间",
  detail: "原创现场 · 冬日音乐会",
  enabled: true,
};
export function updateGraphic(
  graphic: LowerThird,
  field: "title" | "detail",
  text: string,
): LowerThird {
  return { ...graphic, [field]: text.slice(0, field === "title" ? 28 : 45) };
}
