import type { Camera } from "../../../shared/document";
export const cameras: Camera[] = [
  { id: "wide", name: "全景主机", lens: "24 mm", x: 0.5, y: 0.48, zoom: 1 },
  { id: "close", name: "主唱特写", lens: "85 mm", x: 0.5, y: 0.51, zoom: 2.25 },
  { id: "side", name: "侧台跟拍", lens: "50 mm", x: 0.33, y: 0.49, zoom: 1.65 },
  { id: "overhead", name: "舞台俯拍", lens: "35 mm", x: 0.55, y: 0.38, zoom: 1.25 },
];
