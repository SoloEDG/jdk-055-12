import { useState } from "react";
import { cameras, CameraBank, CameraCanvas } from "../features/cameras";
import { GraphicsPanel, GraphicOverlay } from "../features/graphics";
import { AudioPanel, useAudioMonitor } from "../features/audio";
import { SwitcherPanel } from "../features/switcher";
import { ReviewPanel } from "../features/review";
import { timecode } from "../shared/time";
import { useStudio } from "./useStudio";
import {
  LensCalibrationPanel,
  LensOverlayLayer,
  LensHud,
  useLensStudio,
  getCalibration,
} from "../features/lens";
export function Workspace() {
  const studio = useStudio();
  const [monitor, setMonitor] = useState(false);
  const lens = useLensStudio(studio.preview);
  useAudioMonitor(studio.output.mixer, studio.outputTime, monitor && studio.running);
  const previewCamera = cameras.find((camera) => camera.id === studio.preview)!;
  const programCamera = cameras.find((camera) => camera.id === studio.output.camera)!;
  const previewCalibration = getCalibration(studio.preview);
  const programCalibration = getCalibration(studio.output.camera);
  return (
    <div className="studio-app">
      <header>
        <div>
          <span className="eyebrow">ON AIR / STUDIO · LENS GEOMETRY</span>
          <h1>
            现场导播 <span>冬日音乐会 · 变焦镜头几何校准</span>
          </h1>
        </div>
        <span className="time-display mono">{timecode(studio.time)}</span>
      </header>
      <main>
        <div className="monitor-grid">
          <section className="monitor preview-monitor">
            <h2>
              <span>PVW · 预监</span>
              {previewCamera.name} · {previewCalibration.profile.shortCode}
            </h2>
            <div className="video-frame">
              <CameraCanvas
                camera={previewCamera}
                time={studio.time}
                label="预监画面"
                correction={lens.correction[studio.preview]}
              />
              <LensOverlayLayer
                result={previewCalibration}
                flags={lens.overlays}
                scene="stage"
              />
              <LensHud
                cameraId={studio.preview}
                time={studio.time}
                correction={lens.correction[studio.preview]}
                result={previewCalibration}
              />
              <GraphicOverlay graphic={studio.graphic} />
            </div>
          </section>
          <section className="monitor program-monitor">
            <h2>
              <span>{studio.review ? "REVIEW · 回看" : "PGM · 直播"}</span>
              {programCamera.name} · {programCalibration.profile.shortCode}
            </h2>
            <div className="video-frame">
              <CameraCanvas
                camera={programCamera}
                time={studio.outputTime}
                label="节目画面"
                correction={lens.correction[studio.output.camera]}
              />
              <LensOverlayLayer
                result={programCalibration}
                flags={lens.overlays}
                scene="stage"
              />
              <LensHud
                cameraId={studio.output.camera}
                time={studio.outputTime}
                correction={lens.correction[studio.output.camera]}
                result={programCalibration}
              />
              <GraphicOverlay graphic={studio.output.graphic} />
            </div>
          </section>
        </div>

        <LensCalibrationPanel lens={lens} time={studio.time} />

        <div className="studio-lower">
          <div>
            <CameraBank
              time={studio.time}
              preview={studio.preview}
              program={studio.program.camera}
              select={studio.setPreview}
              correctionMap={lens.correction}
            />
            <SwitcherPanel
              time={studio.time}
              running={studio.running}
              toggle={studio.toggle}
              take={studio.take}
              canTake={!studio.review}
            />
            <ReviewPanel
              cues={studio.cues}
              duration={studio.time}
              time={studio.outputTime}
              review={studio.review}
              seek={studio.seek}
              live={studio.live}
              lens={studio.output.lens}
            />
          </div>
          <aside>
            <GraphicsPanel
              graphic={studio.graphic}
              update={studio.setGraphic}
              onAir={studio.program.graphic.enabled}
              toggle={studio.toggleGraphic}
            />
            <AudioPanel
              mixer={studio.program.mixer}
              update={studio.setMixer}
              time={studio.time}
              monitor={monitor}
              setMonitor={setMonitor}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
