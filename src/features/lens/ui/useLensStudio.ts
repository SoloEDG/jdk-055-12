import { useCallback, useEffect, useMemo, useState } from "react";
import type { CameraId } from "../../../shared/document";
import { lensProfiles, totalCornerCount } from "../model/lensProfiles";
import { getCalibration } from "../lib/calibration";
import type { SegmentId } from "../model/lensProfiles";
import type { LensViewMode, FrameScene } from "../lib/renderLens";

export type OverlayFlags = {
  /** 支持校正域多边形 */
  domain: boolean;
  /** 残差矢量 */
  residual: boolean;
  /** 网格 / 参考线 */
  grid: boolean;
  /** 缺参照未定角点 */
  undetermined: boolean;
};

export type ImportLogEntry = { id: number; time: string; text: string; tone: "info" | "ok" | "warn" };

const allCameraIds: CameraId[] = ["wide", "close", "side", "overhead"];

function initialLog(): ImportLogEntry[] {
  return [
    { id: 1, time: "ARCHIVE", text: "4 支变焦镜头档案已随片挂载：网格 / 深度参照 / 拉焦核对片段就绪。", tone: "info" },
    { id: 2, time: "ARCHIVE", text: "切换机位时自动载入对应镜头档案与校准结果。", tone: "ok" },
  ];
}

export function useLensStudio(previewCameraId: CameraId) {
  const [activeId, setActiveId] = useState<CameraId>(previewCameraId);
  const [followPreview, setFollowPreview] = useState(true);
  const [correction, setCorrection] = useState<Record<CameraId, boolean>>({
    wide: true,
    close: true,
    side: true,
    overhead: true,
  });
  const [overlays, setOverlays] = useState<OverlayFlags>({
    domain: true,
    residual: true,
    grid: false,
    undetermined: true,
  });
  const [scene, setScene] = useState<FrameScene>("grid");
  const [segment, setSegment] = useState<SegmentId>("A");
  const [gridShotId, setGridShotId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<LensViewMode>("corrected");
  const [compareSplit, setCompareSplit] = useState(0.5);
  const [imported, setImported] = useState<Record<CameraId, boolean>>({
    wide: true,
    close: true,
    side: true,
    overhead: true,
  });
  const [importing, setImporting] = useState<CameraId | null>(null);
  const [log, setLog] = useState<ImportLogEntry[]>(initialLog);
  const [checking, setChecking] = useState(false);
  const [checkNonce, setCheckNonce] = useState(0);
  const [logSeq, setLogSeq] = useState(3);

  // 预监切机位时，校准工作台默认跟随到对应镜头档案。
  useEffect(() => {
    if (followPreview) setActiveId(previewCameraId);
  }, [previewCameraId, followPreview]);

  const activeProfile = useMemo(
    () => lensProfiles.find((profile) => profile.cameraId === activeId)!,
    [activeId],
  );
  const activeResult = useMemo(() => getCalibration(activeId), [activeId]);

  const addLog = useCallback((text: string, tone: ImportLogEntry["tone"] = "info") => {
    setLogSeq((seq) => {
      const id = seq + 1;
      setLog((previous) => [
        ...previous.slice(-40),
        { id, time: new Date().toLocaleTimeString("zh-CN", { hour12: false }), text, tone },
      ]);
      return id;
    });
  }, []);

  const selectProfile = useCallback((id: CameraId) => {
    setActiveId(id);
    setFollowPreview(false);
    setSegment(id === "close" ? "A" : "A");
    setGridShotId(null);
  }, []);

  const follow = useCallback(() => setFollowPreview(true), []);

  const toggleCorrection = useCallback((id: CameraId) => {
    setCorrection((previous) => ({ ...previous, [id]: !previous[id] }));
  }, []);

  const toggleOverlay = useCallback((key: keyof OverlayFlags) => {
    setOverlays((previous) => ({ ...previous, [key]: !previous[key] }));
  }, []);

  /** 导入（重新载入）所选镜头的校准包：已知网格 + 深度参照 + 未参与计算的拉焦片段。 */
  const importPackage = useCallback(
    (id: CameraId = activeId) => {
      const profile = lensProfiles.find((item) => item.cameraId === id)!;
      setImporting(id);
      window.setTimeout(() => {
        const gridShots = profile.shots.filter((shot) => shot.segment === "A" || shot.segment === "B").length;
        addLog(
          `导入 ${profile.shortCode} 校准包：${gridShots} 组已知网格帧、${totalCornerCount(profile)} 个角点、${profile.depthReferences.length} 条近距深度参照、1 段拉焦核对片段（${profile.validationClip.stops.length} 个对焦停留点，不参与计算）。`,
          "ok",
        );
        setImported((previous) => ({ ...previous, [id]: true }));
        setImporting(null);
      }, 550);
    },
    [activeId, addLog],
  );

  /** 载入外部 JSON 校准档案（校验导出格式的往返）。 */
  const importJsonFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result)) as {
            kind?: string;
            lensId?: string;
            shots?: unknown[];
            corners?: unknown[];
          };
          if (data.kind !== "lens-calibration-archive" && !data.lensId) {
            throw new Error("bad schema");
          }
          addLog(
            `外部档案 ${file.name} 校验通过：${data.shots?.length ?? 0} 组网格帧 / ${data.corners?.length ?? 0} 角点，已挂载到 ${activeProfile.shortCode} 档案视图。`,
            "ok",
          );
          setImported((previous) => ({ ...previous, [activeId]: true }));
        } catch {
          addLog(`外部文件 ${file.name} 不是有效的镜头校准档案 JSON，已拒绝。`, "warn");
        }
      };
      reader.readAsText(file);
    },
    [activeId, activeProfile.shortCode, addLog],
  );

  /** 重新执行未参与计算的拉焦片段核对（结果由确定性计算给出）。 */
  const runValidation = useCallback(() => {
    setChecking(true);
    window.setTimeout(() => {
      setChecking(false);
      setCheckNonce((value) => value + 1);
      const result = getCalibration(activeId);
      addLog(
        `拉焦片段 ${result.validation.clipId} 核对完成：判定 ${
          result.validation.verdict === "pass" ? "通过" : result.validation.verdict === "warn" ? "预警" : "不通过"
        }，最大倍率偏差 ${result.validation.worstErrorPct.toFixed(2)}%。`,
        result.validation.verdict === "pass" ? "ok" : "warn",
      );
    }, 650);
  }, [activeId, addLog]);

  return {
    cameraIds: allCameraIds,
    activeId,
    activeProfile,
    activeResult,
    followPreview,
    correction,
    overlays,
    scene,
    segment,
    gridShotId,
    viewMode,
    compareSplit,
    imported,
    importing,
    log,
    checking,
    checkNonce,
    setScene,
    setSegment,
    setGridShotId,
    setViewMode,
    setCompareSplit,
    selectProfile,
    follow,
    toggleCorrection,
    toggleOverlay,
    importPackage,
    importJsonFile,
    runValidation,
  };
}

export type LensStudio = ReturnType<typeof useLensStudio>;
