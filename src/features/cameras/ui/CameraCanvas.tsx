import { useEffect, useRef } from "react";
import type { Camera } from "../../../shared/document";
import { drawCamera } from "../lib/drawCamera";
export function CameraCanvas({
  camera,
  time,
  label,
}: {
  camera: Camera;
  time: number;
  label: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    canvas.width = 1280;
    canvas.height = 720;
    drawCamera(canvas.getContext("2d")!, camera, time, canvas.width, canvas.height);
  }, [camera, time]);
  return <canvas ref={ref} aria-label={label} />;
}
