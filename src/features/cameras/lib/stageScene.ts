import type { Camera } from "../../../shared/document";
import { performersAt } from "./stage";

/**
 * 绘制“理想针孔投影”下的舞台场景（1280×720 设计坐标）。
 * 摄像机取景链：设计画幅 -> 居中 -> 取景缩放（机位 zoom × 变焦倍率）-> 机位锚点平移。
 * 舞台上的拱形装饰线 / 飘带曲线是真实的世界曲线，校正后应按真实投影保留弯曲，
 * 而不是被拉直。
 */
export function paintStageScene(
  context: CanvasRenderingContext2D,
  camera: Camera,
  time: number,
  focalRatio = 1,
) {
  context.fillStyle = "#100d21";
  context.fillRect(0, 0, 1280, 720);
  context.save();
  context.translate(640, 360);
  context.scale(camera.zoom * focalRatio, camera.zoom * focalRatio);
  context.translate(-camera.x * 1280, -camera.y * 720);

  const glow = context.createLinearGradient(0, 100, 0, 720);
  glow.addColorStop(0, "#211b48");
  glow.addColorStop(1, "#5d3059");
  context.fillStyle = glow;
  context.fillRect(-1000, -1000, 4000, 3000);

  for (let index = 0; index < 9; index++) {
    const start = 80 + index * 145;
    const end = start + Math.sin(time * 0.6 + index) * 140;
    context.fillStyle = index % 2 ? "rgba(194,109,218,.16)" : "rgba(108,169,235,.17)";
    context.beginPath();
    context.moveTo(start, 20);
    context.lineTo(end - 115, 640);
    context.lineTo(end + 115, 640);
    context.closePath();
    context.fill();
  }

  drawStageDecor(context, time);

  context.fillStyle = "#29213b";
  context.fillRect(70, 480, 1140, 200);
  context.strokeStyle = "#9b76ae";
  context.lineWidth = 2;
  context.strokeRect(70, 480, 1140, 40);

  // 舞台前沿原本弯曲的装饰线（真实弧形，校正后仍应弯曲）。
  context.save();
  context.strokeStyle = "rgba(232, 201, 138, .85)";
  context.lineWidth = 3;
  context.shadowColor = "rgba(232, 201, 138, .55)";
  context.shadowBlur = 10;
  context.beginPath();
  context.moveTo(96, 524);
  context.quadraticCurveTo(640, 578, 1184, 524);
  context.stroke();
  context.restore();

  for (const person of performersAt(time)) {
    context.save();
    context.translate(person.x, person.y);
    context.fillStyle = "#15131c";
    context.beginPath();
    context.ellipse(0, 95, 64, 13, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = person.color;
    context.beginPath();
    context.arc(0, -45, 20, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#191c2a";
    context.fillRect(-22, -25, 44, 70);
    context.strokeStyle = person.color;
    context.lineWidth = 12;
    const swing = Math.sin(time * 3.1 + person.x) * 16;
    context.beginPath();
    context.moveTo(-18, -10);
    context.lineTo(-42, 22 + swing);
    context.moveTo(18, -10);
    context.lineTo(42, 18 - swing);
    context.stroke();
    context.strokeStyle = "#12121a";
    context.lineWidth = 14;
    context.beginPath();
    context.moveTo(-12, 42);
    context.lineTo(-19, 97);
    context.moveTo(12, 42);
    context.lineTo(20, 97);
    context.stroke();
    context.restore();
  }
  context.restore();
}

/** 舞台背景上原本就弯曲的装饰线：三层拱形门廊 + 两条飘带曲线。 */
function drawStageDecor(context: CanvasRenderingContext2D, time: number) {
  // 三层同心拱形装饰线（世界中的真实圆弧）。
  const arches = [
    { radius: 300, color: "rgba(232, 201, 138, .9)", width: 4 },
    { radius: 345, color: "rgba(201, 165, 235, .75)", width: 3 },
    { radius: 392, color: "rgba(140, 196, 235, .6)", width: 2.5 },
  ];
  for (const arch of arches) {
    context.save();
    context.strokeStyle = arch.color;
    context.lineWidth = arch.width;
    context.shadowColor = arch.color;
    context.shadowBlur = 14;
    context.beginPath();
    context.arc(640, 612, arch.radius, Math.PI, Math.PI * 2);
    context.stroke();
    context.restore();
  }

  // 拱脚立柱装饰点。
  for (const side of [-1, 1]) {
    const x = 640 + side * 392;
    context.save();
    context.fillStyle = "rgba(232, 201, 138, .9)";
    context.shadowColor = "rgba(232, 201, 138, .8)";
    context.shadowBlur = 12;
    context.beginPath();
    context.arc(x, 612, 7, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  // 两条横贯背景的飘带曲线（贝塞尔真实曲线，带轻微流光相位）。
  const ribbons = [
    {
      y: 178,
      c1: { x: 430, y: 118 },
      c2: { x: 850, y: 268 },
      end: { x: 1168, y: 168 },
      color: "rgba(194, 109, 218, .55)",
      phase: 0,
    },
    {
      y: 232,
      c1: { x: 420, y: 286 },
      c2: { x: 860, y: 150 },
      end: { x: 1150, y: 246 },
      color: "rgba(108, 169, 235, .5)",
      phase: 1.7,
    },
  ];
  for (const ribbon of ribbons) {
    const pulse = 0.75 + Math.sin(time * 1.1 + ribbon.phase) * 0.18;
    context.save();
    context.strokeStyle = ribbon.color;
    context.globalAlpha = pulse;
    context.lineWidth = 5;
    context.lineCap = "round";
    context.shadowColor = ribbon.color;
    context.shadowBlur = 16;
    context.beginPath();
    context.moveTo(112, ribbon.y);
    context.bezierCurveTo(ribbon.c1.x, ribbon.c1.y, ribbon.c2.x, ribbon.c2.y, ribbon.end.x, ribbon.end.y);
    context.stroke();
    context.restore();
  }
}
