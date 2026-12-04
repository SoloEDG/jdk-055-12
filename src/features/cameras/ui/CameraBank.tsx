import type { CameraId } from "../../../shared/document";
import { cameras } from "../model/cameras";
import { CameraCanvas } from "./CameraCanvas";
export function CameraBank({
  time,
  preview,
  program,
  select,
  correctionMap,
}: {
  time: number;
  preview: CameraId;
  program: CameraId;
  select: (id: CameraId) => void;
  correctionMap: Record<CameraId, boolean>;
}) {
  return (
    <section className="camera-bank">
      <h2>
        摄像机画面 <span>4 路同步演出 · 各用对应镜头档案</span>
      </h2>
      <div className="camera-grid">
        {cameras.map((camera, index) => (
          <button
            key={camera.id}
            aria-label={`预监 ${camera.name}`}
            aria-pressed={preview === camera.id}
            className={program === camera.id ? "live-camera" : ""}
            onClick={() => select(camera.id)}
          >
            <div className="camera-card-label">
              <span>CAM {index + 1}</span>
              <span>
                {program === camera.id ? "PGM" : preview === camera.id ? "PVW" : camera.lens}
              </span>
            </div>
            <CameraCanvas
              camera={camera}
              time={time}
              label={camera.name}
              correction={correctionMap[camera.id]}
              quality="thumb"
            />
            <strong>{camera.name}</strong>
          </button>
        ))}
      </div>
    </section>
  );
}
