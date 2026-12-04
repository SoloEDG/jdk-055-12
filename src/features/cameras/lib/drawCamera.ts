import type { Camera } from "../../../shared/document";
import { performersAt } from "./stage";
export function drawCamera(
  context: CanvasRenderingContext2D,
  camera: Camera,
  time: number,
  width: number,
  height: number,
) {
  context.save();
  context.fillStyle = "#100d21";
  context.fillRect(0, 0, width, height);
  context.scale(width / 1280, height / 720);
  context.translate(640, 360);
  context.scale(camera.zoom, camera.zoom);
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
  context.fillStyle = "#29213b";
  context.fillRect(70, 480, 1140, 200);
  context.strokeStyle = "#9b76ae";
  context.lineWidth = 2;
  context.strokeRect(70, 480, 1140, 40);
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
