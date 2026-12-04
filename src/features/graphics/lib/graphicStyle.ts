export function graphicFontSize(text: string) {
  return text.length > 16 ? "clamp(12px, 1.5vw, 20px)" : "clamp(14px, 1.9vw, 26px)";
}
