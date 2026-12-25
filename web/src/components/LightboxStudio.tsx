import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  normalizeQuarterAngle,
  orientedDimensions,
  projectVersionAsAsset,
  requestJson,
} from "../core/client";
import type {
  AssetDetailPayload,
  CatalogAsset,
  StoredFile,
} from "../core/types";
import { acquireCoverStrip, coverStripResource, useCoverStrip } from "../core/cover-strip";
import {
  schedulePreviewWarmup,
  updateMediaMode,
  useNetworkMediaPolicy,
} from "../core/workspace";
import { useIsPresent } from "../core/motion";
import {
  clampPhotoPan,
  useCompactViewer,
  usePageScrollLock,
  usePhotoViewGestures,
} from "../core/photo-view";
import {
  type FramePlayheadState,
  ExactCoverPreview,
  PLAYER_SKIP_SECONDS,
  ProgressiveStagePhoto,
  StageVideoPlayer,
} from "./StagePlayer";
import { LightboxTopbar } from "./lightbox/LightboxTopbar";
import { LightboxEditBars } from "./lightbox/LightboxEditBars";
import { LightboxInspector, type InspectorTabId } from "./lightbox/LightboxInspector";
import { LightboxBottomBar } from "./lightbox/LightboxBottomBar";

export function LightboxStudio({
  asset,
  currentAlbumId,
  covered = false,
  neighbors,
  positionIndex,
  totalLoaded,
  hasMorePages,
  onClose,
  onSelectAsset,
  onLocateAsset,
  onUpdateAsset,
  onRemoveFromAlbum,
  onOpenAlbumAdd,
  onOpenSimilar,
  onOpenCompare,
  onOpenSplitHistory,
  onRequestPurge,
  onCatalogMutated,
  onNotify,
}: {
  asset: CatalogAsset;
  currentAlbumId?: string;
  covered?: boolean;
  neighbors: CatalogAsset[];
  positionIndex: number;
  totalLoaded: number;
  hasMorePages: boolean;
  onClose: () => void;
  onSelectAsset: (target: CatalogAsset) => void;
  onLocateAsset: (target: CatalogAsset, albumId: string) => Promise<void>;
  onUpdateAsset: (patch: Record<string, unknown>) => Promise<void>;
  onRemoveFromAlbum?: () => Promise<void>;
  onOpenAlbumAdd: () => void;
  onOpenSimilar: (asset: CatalogAsset) => void;
  onOpenCompare: (left: CatalogAsset, right: CatalogAsset) => void;
  onOpenSplitHistory: () => void;
  onRequestPurge: (target: CatalogAsset) => void;
  onCatalogMutated: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const isPresent = useIsPresent();
  const compact = useCompactViewer();
  const mediaPolicy = useNetworkMediaPolicy();
  const [loadedDetail, setDetail] = useState<AssetDetailPayload | null>(null);
  const detail = loadedDetail?.asset.id === asset.id ? loadedDetail : null;
  const [detailLoading, setDetailLoading] = useState(false);
  const [transientAssetId, setTransientAssetId] = useState(asset.id);
  const [selectedHashState, setSelectedHash] = useState<string>("");
  const [playingVideoFileState, setPlayingVideoFile] = useState<StoredFile | null>(null);
  const [playingLiveState, setPlayingLive] = useState(false);
  const [liveFramePaintedState, setLiveFramePainted] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [playbackDiagnosticsOpen, setPlaybackDiagnosticsOpen] = useState(false);

  const [infoOpen, setInfoOpen] = useState(false);
  const [infoTab, setInfoTab] = useState<InspectorTabId>("overview");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const [chromeHidden, setChromeHidden] = useState(false);
  const [playerControlsHovered, setPlayerControlsHovered] = useState(false);
  const [filmstripOpen, setFilmstripOpen] = useState(false);
  const chromeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const [rotationDeltaState, setRotationDelta] = useState(0);
  const [savingRotation, setSavingRotation] = useState(false);

  const [coverPickerOpenState, setCoverPickerOpen] = useState(false);
  const [coverStartTime, setCoverStartTime] = useState(0);
  const [frameState, setFrameState] = useState<FramePlayheadState>({
    time: 0,
    duration: 0,
    ready: false,
  });
  const [savingCover, setSavingCover] = useState(false);
  const [mutatingVersion, setMutatingVersion] = useState(false);

  const [zoomScaleState, setZoomScale] = useState(1);
  const [panOffsetState, setPanOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [navDir, setNavDir] = useState<"next" | "prev" | "fade">("fade");
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureStartRef = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
    pinchDist: number;
    startZoom: number;
    moved: boolean;
    pinched: boolean;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const hasCurrentTransients = transientAssetId === asset.id;
  const selectedHash = hasCurrentTransients ? selectedHashState : "";
  const playingVideoFile = hasCurrentTransients ? playingVideoFileState : null;
  const playingLive = hasCurrentTransients && playingLiveState;
  const liveFramePainted = playingLive && liveFramePaintedState;
  const rotationDelta = hasCurrentTransients ? rotationDeltaState : 0;
  const coverPickerOpen = hasCurrentTransients && coverPickerOpenState;
  const zoomScale = hasCurrentTransients ? zoomScaleState : 1;
  const panOffset = hasCurrentTransients ? panOffsetState : { x: 0, y: 0 };

  usePageScrollLock();

  useLayoutEffect(() => {
    if (!covered) rootRef.current?.focus({ preventScroll: true });
  }, [covered]);

  useLayoutEffect(() => {
    if (zoomScale <= 1.01) {
      setPanOffset((previous) => (previous.x || previous.y ? { x: 0, y: 0 } : previous));
    }
  }, [zoomScale]);

  useLayoutEffect(() => {
    setTransientAssetId(asset.id);
    setSelectedHash("");
    setPlayingVideoFile(null);
    setPlayingLive(false);
    setLiveFramePainted(false);
    setVideoPlaying(false);
    setPlaybackDiagnosticsOpen(false);
    setPlayerControlsHovered(false);
    setRotationDelta(0);
    setCoverPickerOpen(false);
    setMoreMenuOpen(false);
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setIsDragging(false);
    pointersRef.current.clear();
    gestureStartRef.current = null;
    lastTapRef.current = null;
    clearTimeout(tapTimer.current);
  }, [asset.id]);

  useEffect(
    () => () => {
      clearTimeout(tapTimer.current);
      clearTimeout(chromeTimer.current);
    },
    [],
  );

  const chromePinned =
    playerControlsHovered ||
    infoOpen ||
    moreMenuOpen ||
    playbackDiagnosticsOpen ||
    coverPickerOpen ||
    rotationDelta !== 0;

  useEffect(() => {
    clearTimeout(chromeTimer.current);
    if (chromePinned) {
      setChromeHidden(false);
    } else if (videoPlaying && !chromeHidden) {
      chromeTimer.current = setTimeout(() => setChromeHidden(true), 2600);
    }
    return () => clearTimeout(chromeTimer.current);
  }, [videoPlaying, chromeHidden, chromePinned, asset.id]);

  useEffect(() => {
    if (!videoPlaying) setChromeHidden(false);
  }, [videoPlaying]);

  function revealChrome() {
    setChromeHidden(false);
    clearTimeout(chromeTimer.current);
    if (videoPlaying && !chromePinned) {
      chromeTimer.current = setTimeout(() => setChromeHidden(true), 2600);
    }
  }

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !moreMenuRef.current?.contains(event.target)) {
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [moreMenuOpen]);

  useEffect(() => {
    const ctrl = new AbortController();
    setDetailLoading(true);
    requestJson<AssetDetailPayload>(`assets/${asset.id}`, undefined, undefined, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) {
          setDetail(res);
        }
      })
      .catch(() => {
        /* Detail fetch error is non-fatal for basic stage browsing */
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setDetailLoading(false);
      });
    return () => ctrl.abort();
  }, [asset.id, asset.primary, asset.rotation, asset.cover?.revision, asset.variants]);

  const files = detail?.files || [];
  const imageFiles = useMemo(() => files.filter((f) => f.mime.startsWith("image/")), [files]);
  const videoFiles = useMemo(() => files.filter((f) => f.mime.startsWith("video/")), [files]);
  const versionSelectableFiles =
    asset.kind === "video" && !imageFiles.length ? videoFiles : imageFiles;

  const activeFile = useMemo(() => {
    if (!files.length) return undefined;
    if (selectedHash) {
      const found = files.find((f) => f.hash === selectedHash);
      if (found) return found;
    }
    return files.find((f) => f.hash === asset.primary) || files[0];
  }, [files, selectedHash, asset.primary]);

  const effectiveAsset = useMemo(() => {
    if (playingVideoFile) {
      return projectVersionAsAsset(asset, playingVideoFile, files);
    }
    if (activeFile && detail) {
      return projectVersionAsAsset(detail.asset, activeFile, files);
    }
    return asset;
  }, [asset, detail, activeFile, playingVideoFile, files]);

  const primaryAssetView = useMemo(() => {
    if (!detail) return asset;
    const priFile = files.find((f) => f.hash === detail.asset.primary);
    return priFile ? projectVersionAsAsset(detail.asset, priFile, files) : detail.asset;
  }, [detail, asset, files]);

  const assetAlbums = (detail?.asset || asset).albums || [];
  const similarCounts = detail?.asset.similarCounts || asset.similarCounts;
  const totalSimilarCount = (similarCounts?.dhash || 0) + (similarCounts?.dino || 0);

  async function locateAsset(albumId: string) {
    if (locating || isLocked) return;
    setMoreMenuOpen(false);
    setLocating(true);
    try {
      await onLocateAsset(asset, albumId);
    } finally {
      setLocating(false);
    }
  }

  const canNavigatePrev = positionIndex > 0;
  const canNavigateNext =
    positionIndex >= 0 && (positionIndex < totalLoaded - 1 || hasMorePages);

  const navigateBy = (delta: -1 | 1) => {
    const idx = neighbors.findIndex((x) => x.id === asset.id);
    if (idx < 0) return;
    const target = neighbors[idx + delta];
    if (target) {
      setNavDir(delta > 0 ? "next" : "prev");
      onSelectAsset(target);
    }
  };

  const handleClearPhotoReady = () => {
    const idx = neighbors.findIndex((x) => x.id === asset.id);
    if (idx < 0) return;
    const candidates: CatalogAsset[] = [];
    if (neighbors[idx + 1]) candidates.push(neighbors[idx + 1]);
    if (neighbors[idx - 1]) candidates.push(neighbors[idx - 1]);
    if (candidates.length) schedulePreviewWarmup(candidates, 160);
  };

  const isLocked =
    !!asset.deletionPending || savingRotation || savingCover || mutatingVersion;
  const isVideoStage = effectiveAsset.kind === "video" || playingLive || coverPickerOpen;
  const dims = orientedDimensions({
    ...effectiveAsset,
    rotation: normalizeQuarterAngle((effectiveAsset.rotation || 0) + rotationDelta),
  });
  const fit =
    dims.width > 0 && dims.height > 0 && stageSize.width > 0 && stageSize.height > 0
      ? Math.min(stageSize.width / dims.width, stageSize.height / dims.height)
      : 1;
  const widthZoom =
    dims.width > 0 && stageSize.width > 0
      ? Math.max(1, stageSize.width / (dims.width * fit))
      : 1;
  const longPhoto = !isVideoStage && dims.height >= dims.width * 2.5 && widthZoom > 1.05;
  const maximumZoom = longPhoto ? Math.max(5, widthZoom) : 5;
  const canPickCover =
    effectiveAsset.kind === "video" ||
    (effectiveAsset.kind === "live" && !!effectiveAsset.motion);
  const stripResource = coverStripResource(effectiveAsset);
  const stripState = useCoverStrip(stripResource, coverPickerOpen);

  useEffect(() => {
    if (!stripResource || !isPresent || covered || !mediaPolicy.prefetch) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (!document.hidden) {
        void acquireCoverStrip(stripResource, controller.signal).then(
          (loaded) => loaded.release(),
          () => {},
        );
      }
    }, 400);
    const stopHidden = () => {
      if (document.hidden) controller.abort();
    };
    document.addEventListener("visibilitychange", stopHidden);
    return () => {
      clearTimeout(timer);
      controller.abort();
      document.removeEventListener("visibilitychange", stopHidden);
    };
  }, [stripResource, isPresent, covered, mediaPolicy.prefetch]);

  const hasRotationChange = normalizeQuarterAngle(rotationDelta) !== 0;

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => {
      setStageSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
      pointersRef.current.clear();
      gestureStartRef.current = null;
      setIsDragging(false);
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const scale = Math.min(maximumZoom, zoomScale);
    setZoomScale((previous) => Math.min(maximumZoom, previous));
    setPanOffset((previous) => {
      const next = clampPhotoPan(
        previous,
        scale,
        stageSize.width,
        stageSize.height,
        dims.width,
        dims.height,
      );
      return next.x === previous.x && next.y === previous.y ? previous : next;
    });
  }, [stageSize.width, stageSize.height, dims.width, dims.height, maximumZoom]);

  function boundPan(pan: { x: number; y: number }, scale: number) {
    return clampPhotoPan(
      pan,
      scale,
      stageSize.width,
      stageSize.height,
      dims.width,
      dims.height,
    );
  }

  function zoomToWidth() {
    setZoomScale(widthZoom);
    setPanOffset(boundPan(panOffset, widthZoom));
  }

  const trackpadActive = usePhotoViewGestures({
    stageRef,
    scale: zoomScale,
    pan: panOffset,
    enabled: isPresent && !covered && !coverPickerOpen && !moreMenuOpen && !playbackDiagnosticsOpen,
    navigationOnly: isVideoStage,
    navigationKey: asset.id,
    imageSize: dims,
    maximum: maximumZoom,
    onChange: (view) => {
      setZoomScale(view.scale);
      setPanOffset(view.pan);
    },
    onNavigate: (direction) => {
      if (!isLocked) navigateBy(direction);
    },
  });

  const rotateBy = (step: -90 | 90) => {
    if (isLocked || coverPickerOpen) return;
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setRotationDelta((prev) => prev + step);
  };

  async function saveRotationDecision() {
    if (!hasRotationChange || savingRotation || isLocked) return;
    const baseRotation = effectiveAsset.rotation || 0;
    const targetRotation = normalizeQuarterAngle(baseRotation + rotationDelta);
    setSavingRotation(true);
    try {
      const updated = await requestJson<AssetDetailPayload>(
        `assets/${asset.id}/rotation`,
        {
          hash: effectiveAsset.primary,
          rotation: targetRotation,
          expectedRotation: baseRotation,
        },
        "PATCH",
      );
      setDetail(updated);
      setRotationDelta(0);
      onNotify("旋转方向已保存");
      await onCatalogMutated();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingRotation(false);
    }
  }

  const openCoverEditor = () => {
    if (!canPickCover || isLocked) return;
    const video = stageRef.current?.querySelector("video");
    const timeline = stageRef.current?.querySelector<HTMLInputElement>(
      '.player-seek input[type="range"]',
    );
    const playbackTime =
      video && video.readyState >= 1
        ? video.currentTime
        : timeline
          ? Number(timeline.value)
          : effectiveAsset.cover?.time ?? 0;
    const catalogDuration =
      effectiveAsset.kind === "live"
        ? effectiveAsset.motionDuration
        : effectiveAsset.duration;
    const playbackDuration =
      video && Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : catalogDuration || 0;
    const frameRate =
      (effectiveAsset.kind === "live"
        ? effectiveAsset.motionFrameRate
        : effectiveAsset.frameRate) || 30;
    const initialSec = Math.max(
      0,
      Math.min(
        playbackDuration ? Math.max(0, playbackDuration - 0.5 / frameRate) : Infinity,
        Number.isFinite(playbackTime) ? playbackTime : 0,
      ),
    );
    video?.pause();
    setRotationDelta(0);
    setPlayingLive(false);
    setMoreMenuOpen(false);
    setNavDir("fade");
    setCoverStartTime(initialSec);
    setFrameState({
      time: initialSec,
      duration: playbackDuration,
      ready: false,
    });
    setCoverPickerOpen(true);
  };

  async function commitCoverDecision(timeVal: number | null) {
    if (savingCover || isLocked) return;
    const motionHash =
      effectiveAsset.kind === "live"
        ? effectiveAsset.motion || ""
        : effectiveAsset.primary;
    if (!motionHash) return;
    setSavingCover(true);
    try {
      const updated = await requestJson<AssetDetailPayload>(
        `assets/${asset.id}/cover`,
        {
          hash: effectiveAsset.primary,
          motion: motionHash,
          time: timeVal,
          expectedCover: effectiveAsset.cover?.revision || "",
        },
        "PATCH",
      );
      setDetail(updated);
      setCoverPickerOpen(false);
      onNotify(
        timeVal === null
          ? "已恢复默认封面"
          : effectiveAsset.kind === "live"
            ? "已设为实况主画面"
            : "已保存视频封面",
      );
      await onCatalogMutated();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingCover(false);
    }
  }

  async function setAsPrimaryVersion(hash: string) {
    if (mutatingVersion || isLocked) return;
    setMutatingVersion(true);
    try {
      await onUpdateAsset({ primary: hash });
      const refreshed = await requestJson<AssetDetailPayload>(`assets/${asset.id}`);
      setDetail(refreshed);
      onNotify("已设为主版本");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setMutatingVersion(false);
    }
  }

  async function splitVersionOut(hash: string) {
    if (mutatingVersion || isLocked || files.length < 2) return;
    setMutatingVersion(true);
    try {
      await requestJson<{ id: string }>(`assets/${asset.id}/split`, { hash });
      setSelectedHash("");
      onNotify("已分离为独立照片，可在整理记录中恢复");
      await onCatalogMutated();
      const refreshed = await requestJson<AssetDetailPayload>(`assets/${asset.id}`);
      setDetail(refreshed);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setMutatingVersion(false);
    }
  }

  const combinedMeta = detail?.metadata || {};
  const matchedEdits = useMemo(() => {
    if (!detail?.edits?.length) return [];
    const activeSourceKey = activeFile?.hints?.sourceKey;
    if (typeof activeSourceKey === "string" && activeSourceKey) {
      const exact = detail.edits.filter((ed) => ed.sourceKey === activeSourceKey);
      if (exact.length) return exact;
    }
    return detail.edits;
  }, [detail?.edits, activeFile]);

  useEffect(() => {
    if (infoTab === "edits" && matchedEdits.length === 0) {
      setInfoTab("overview");
    }
  }, [infoTab, matchedEdits.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPresent || covered || e.defaultPrevented || e.isComposing || e.keyCode === 229)
        return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target instanceof HTMLElement ? e.target : null;
      const targetDialog = target?.closest('[role="dialog"]');
      if (targetDialog && targetDialog !== stageRef.current?.closest('[role="dialog"]')) return;
      const inInput =
        target?.isContentEditable ||
        target?.closest('input, textarea, select, [role="textbox"], [role="combobox"]');
      const playerSlider =
        isVideoStage &&
        target instanceof HTMLInputElement &&
        target.type === "range" &&
        !!stageRef.current?.contains(target);

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (moreMenuOpen) {
          setMoreMenuOpen(false);
        } else if (playbackDiagnosticsOpen) {
          setPlaybackDiagnosticsOpen(false);
        } else if (coverPickerOpen) {
          setCoverPickerOpen(false);
        } else if (hasRotationChange) {
          setRotationDelta(0);
        } else if (playingVideoFile) {
          setPlayingVideoFile(null);
        } else if (playingLive) {
          setPlayingLive(false);
        } else if (zoomScale > 1.01) {
          setZoomScale(1);
          setPanOffset({ x: 0, y: 0 });
        } else if (compact && infoOpen) {
          setInfoOpen(false);
        } else {
          onClose();
        }
        return;
      }

      if (inInput && !playerSlider) return;
      if (playerSlider && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;

      if ((e.key === "ArrowLeft" || e.key.toLowerCase() === "a") && !coverPickerOpen) {
        e.preventDefault();
        navigateBy(-1);
      } else if ((e.key === "ArrowRight" || e.key.toLowerCase() === "d") && !coverPickerOpen) {
        e.preventDefault();
        navigateBy(1);
      } else if (e.key.toLowerCase() === "i") {
        e.preventDefault();
        setInfoOpen((v) => !v);
      } else if (e.key.toLowerCase() === "r" && !coverPickerOpen) {
        e.preventDefault();
        rotateBy(90);
      } else if (isVideoStage) {
        const root = stageRef.current;
        const video = root?.querySelector("video");
        if (!video || isLocked) return;
        const key = e.key.toLowerCase();
        const shortcut =
          key === " "
            ? "[data-player-toggle]"
            : key === "m"
              ? "[data-player-mute]"
              : key === "f"
                ? "[data-player-fullscreen]"
                : key === ","
                  ? "[data-player-previous-frame]"
                  : key === "."
                    ? "[data-player-next-frame]"
                    : undefined;
        if (shortcut) {
          e.preventDefault();
          if (!e.repeat || key === "," || key === ".") {
            root?.querySelector<HTMLButtonElement>(shortcut)?.click();
          }
        } else if (key === "j") {
          e.preventDefault();
          video.currentTime = Math.max(0, video.currentTime - PLAYER_SKIP_SECONDS);
        } else if (key === "l") {
          e.preventDefault();
          video.currentTime = Math.min(
            video.duration || 0,
            video.currentTime + PLAYER_SKIP_SECONDS,
          );
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (
      isVideoStage ||
      isLocked ||
      e.button !== 0 ||
      (e.target instanceof Element && e.target.closest("button, a, input"))
    ) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointersRef.current.values()];
    if (pts.length === 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      gestureStartRef.current = {
        x: (pts[0].x + pts[1].x) / 2,
        y: (pts[0].y + pts[1].y) / 2,
        panX: panOffset.x,
        panY: panOffset.y,
        pinchDist: Math.max(10, dist),
        startZoom: zoomScale,
        moved: true,
        pinched: true,
      };
    } else if (pts.length === 1) {
      gestureStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: panOffset.x,
        panY: panOffset.y,
        pinchDist: 0,
        startZoom: zoomScale,
        moved: false,
        pinched: false,
      };
    }
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId) || isVideoStage) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const start = gestureStartRef.current;
    if (!start) return;
    const pts = [...pointersRef.current.values()];

    if (pts.length === 2 && start.pinchDist > 0) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      setIsDragging(true);
      const nextZoom = Math.max(
        1,
        Math.min(maximumZoom, start.startZoom * (dist / start.pinchDist)),
      );
      const rect = stageRef.current!.getBoundingClientRect();
      const midpoint = {
        x: (pts[0].x + pts[1].x) / 2 - rect.left - rect.width / 2,
        y: (pts[0].y + pts[1].y) / 2 - rect.top - rect.height / 2,
      };
      const anchor = {
        x: start.x - rect.left - rect.width / 2,
        y: start.y - rect.top - rect.height / 2,
      };
      const ratio = nextZoom / start.startZoom;
      setZoomScale(nextZoom);
      setPanOffset(
        boundPan(
          {
            x: midpoint.x - (anchor.x - start.panX) * ratio,
            y: midpoint.y - (anchor.y - start.panY) * ratio,
          },
          nextZoom,
        ),
      );
      return;
    }

    if (pts.length === 1) {
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.hypot(dx, dy) > 6) {
        start.moved = true;
        setIsDragging(true);
      }
      if (zoomScale > 1.01) {
        setPanOffset(boundPan({ x: start.panX + dx, y: start.panY + dy }, zoomScale));
      }
    }
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    const start = gestureStartRef.current;
    if (pointersRef.current.size === 1 && start?.pinched) {
      const remaining = [...pointersRef.current.values()][0];
      gestureStartRef.current = {
        x: remaining.x,
        y: remaining.y,
        panX: panOffset.x,
        panY: panOffset.y,
        pinchDist: 0,
        startZoom: zoomScale,
        moved: true,
        pinched: true,
      };
      return;
    }
    if (pointersRef.current.size === 0) {
      gestureStartRef.current = null;
      setIsDragging(false);
    }
    if (!start || isVideoStage || start.pinched || e.type === "pointercancel") return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (!start.moved) {
      const now = Date.now();
      const last = lastTapRef.current;
      if (
        last &&
        now - last.time < 280 &&
        Math.hypot(e.clientX - last.x, e.clientY - last.y) < 32
      ) {
        clearTimeout(tapTimer.current);
        lastTapRef.current = null;
        if (zoomScale > 1.01) {
          setZoomScale(1);
          setPanOffset({ x: 0, y: 0 });
        } else {
          const rect = stageRef.current!.getBoundingClientRect();
          const scale = longPhoto ? widthZoom : 2.5;
          setZoomScale(scale);
          setPanOffset(
            boundPan(
              {
                x: (e.clientX - rect.left - rect.width / 2) * (1 - scale),
                y: (e.clientY - rect.top - rect.height / 2) * (1 - scale),
              },
              scale,
            ),
          );
        }
      } else {
        lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
        tapTimer.current = setTimeout(() => {
          if (!chromePinned) setChromeHidden((v) => !v);
        }, 280);
      }
      return;
    }

    if (zoomScale <= 1.01 && e.pointerType === "touch") {
      if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        if (dx < 0) navigateBy(1);
        else navigateBy(-1);
      } else if (dy > 110 && dy > Math.abs(dx) * 1.4) {
        onClose();
      }
    }
  };

  const hasVersionStrip = versionSelectableFiles.length > 1 && !coverPickerOpen;

  return (
    <div
      className={`lightbox-studio ${chromeHidden ? "is-immersive" : ""} ${infoOpen ? "with-inspector" : ""} ${filmstripOpen ? "with-filmstrip" : ""} ${hasVersionStrip ? "has-version-strip" : ""}`}
      ref={rootRef}
      tabIndex={-1}
      inert={covered}
      role="dialog"
      aria-modal={!covered}
      aria-label={effectiveAsset.name}
    >
      <LightboxTopbar
        asset={asset}
        effectiveAsset={effectiveAsset}
        dims={dims}
        positionIndex={positionIndex}
        totalLoaded={totalLoaded}
        assetAlbums={assetAlbums}
        currentAlbumId={currentAlbumId}
        totalSimilarCount={totalSimilarCount}
        isLocked={isLocked}
        locating={locating}
        isVideoStage={isVideoStage}
        playingLive={playingLive}
        coverPickerOpen={coverPickerOpen}
        canPickCover={canPickCover}
        longPhoto={longPhoto}
        zoomScale={zoomScale}
        filmstripOpen={filmstripOpen}
        infoOpen={infoOpen}
        moreMenuOpen={moreMenuOpen}
        moreMenuRef={moreMenuRef}
        mediaMode={mediaPolicy.mode}
        onClose={onClose}
        onToggleLive={() => {
          setLiveFramePainted(false);
          setPlayingLive((v) => !v);
        }}
        onOpenAlbumAdd={onOpenAlbumAdd}
        onOpenSimilar={() => onOpenSimilar(detail?.asset || asset)}
        onUpdateAsset={onUpdateAsset}
        onRequestPurge={() => onRequestPurge(asset)}
        onToggleMoreMenu={() => setMoreMenuOpen((v) => !v)}
        onCloseMoreMenu={() => setMoreMenuOpen(false)}
        onToggleInfo={() => setInfoOpen((v) => !v)}
        onZoomToWidth={zoomToWidth}
        onResetZoom={() => {
          setZoomScale(1);
          setPanOffset({ x: 0, y: 0 });
        }}
        onRotateBy={rotateBy}
        onOpenCoverEditor={openCoverEditor}
        onToggleFilmstrip={() => setFilmstripOpen((v) => !v)}
        onLocateAsset={(albumId) => void locateAsset(albumId)}
        onRemoveFromAlbum={onRemoveFromAlbum}
        onOpenSplitHistory={onOpenSplitHistory}
        onTriggerCompatibilityPlayback={() => {
          rootRef.current
            ?.querySelector<HTMLButtonElement>("[data-player-compatibility]")
            ?.click();
        }}
        onOpenDiagnostics={() => setPlaybackDiagnosticsOpen(true)}
        onChangeMediaMode={updateMediaMode}
      />

      <LightboxEditBars
        effectiveAsset={effectiveAsset}
        hasRotationChange={hasRotationChange}
        rotationDelta={rotationDelta}
        savingRotation={savingRotation}
        coverPickerOpen={coverPickerOpen}
        frameState={frameState}
        savingCover={savingCover}
        stripState={stripState}
        onCancelRotation={() => setRotationDelta(0)}
        onSaveRotation={() => void saveRotationDecision()}
        onCloseCoverPicker={() => setCoverPickerOpen(false)}
        onCommitCover={(t) => void commitCoverDecision(t)}
        onSeekCoverFrame={(t) => {
          const video = stageRef.current?.querySelector("video");
          if (video) {
            video.pause();
            video.currentTime = t;
          }
        }}
      />

      <div className="lightbox-workspace">
        <div
          ref={stageRef}
          className="lightbox-stage"
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
        >
          {!coverPickerOpen && canNavigatePrev && (
            <button
              type="button"
              className="lightbox-nav prev"
              aria-label="上一张"
              onClick={(e) => {
                e.stopPropagation();
                navigateBy(-1);
              }}
            >
              <ChevronLeft size={26} />
            </button>
          )}

          <div
            key={`${asset.id}:${effectiveAsset.primary}`}
            className={`lightbox-canvas nav-${navDir} ${isDragging || trackpadActive ? "is-dragging" : ""}`}
            style={
              !isVideoStage && zoomScale > 1.01
                ? { cursor: isDragging ? "grabbing" : "grab" }
                : undefined
            }
          >
            {(!isVideoStage || (playingLive && !coverPickerOpen && effectiveAsset.kind === "live")) && (
              <ProgressiveStagePhoto
                key={`${effectiveAsset.primary}:${effectiveAsset.rotation || 0}:${effectiveAsset.cover?.revision || ""}`}
                asset={effectiveAsset}
                zoomed={!playingLive && zoomScale > 1.05}
                view={playingLive ? undefined : { scale: zoomScale, pan: panOffset }}
                rotationDelta={rotationDelta}
                originalMime={activeFile?.mime}
                liveBackdrop={
                  playingLive ? (liveFramePainted ? "playing" : "loading") : undefined
                }
                onClearReady={handleClearPhotoReady}
              />
            )}

            {isVideoStage && (
              <StageVideoPlayer
                key={`${effectiveAsset.primary}:${playingLive ? "live" : "video"}:${coverPickerOpen ? "picker" : "play"}`}
                asset={effectiveAsset}
                live={playingLive || (coverPickerOpen && effectiveAsset.kind === "live")}
                liveOverlay={playingLive && !coverPickerOpen && effectiveAsset.kind === "live"}
                rotationDelta={rotationDelta}
                locked={isLocked}
                diagnosticsOpen={playbackDiagnosticsOpen}
                onCloseDiagnostics={() => setPlaybackDiagnosticsOpen(false)}
                chromeHidden={chromeHidden}
                onToggleChrome={() => {
                  if (!chromePinned) setChromeHidden((v) => !v);
                }}
                onActivity={revealChrome}
                onControlsHoverChange={setPlayerControlsHovered}
                onPlaybackChange={setVideoPlaying}
                onFramePainted={setLiveFramePainted}
                onEnded={() => {
                  if (playingLive) {
                    setLiveFramePainted(false);
                    setPlayingLive(false);
                  }
                }}
                onPrevious={() => navigateBy(-1)}
                onNext={() => navigateBy(1)}
                onClose={onClose}
                framePicker={
                  coverPickerOpen
                    ? {
                        initialTime: coverStartTime,
                        onChange: setFrameState,
                      }
                    : undefined
                }
              />
            )}

            {coverPickerOpen && frameState.ready && frameState.duration > 0 && (
              <ExactCoverPreview
                asset={effectiveAsset}
                time={frameState.time}
                strip={stripState.strip}
              />
            )}
          </div>

          {!coverPickerOpen && canNavigateNext && (
            <button
              type="button"
              className="lightbox-nav next"
              aria-label="下一张"
              onClick={(e) => {
                e.stopPropagation();
                navigateBy(1);
              }}
            >
              <ChevronRight size={26} />
            </button>
          )}
        </div>

        <LightboxInspector
          infoOpen={infoOpen}
          compact={compact}
          infoTab={infoTab}
          onChangeTab={setInfoTab}
          onClose={() => setInfoOpen(false)}
          asset={asset}
          effectiveAsset={effectiveAsset}
          detail={detail}
          detailLoading={detailLoading}
          dims={dims}
          assetAlbums={assetAlbums}
          files={files}
          matchedEdits={matchedEdits}
          combinedMeta={combinedMeta}
          playingVideoFile={playingVideoFile}
          primaryAssetView={primaryAssetView}
          isLocked={isLocked}
          onLocateAlbum={(albumId) => void locateAsset(albumId)}
          onSelectVersion={(hash) => {
            setNavDir("fade");
            setPlayingVideoFile(null);
            setSelectedHash(hash);
          }}
          onToggleVideoFile={(file) => {
            setNavDir("fade");
            setPlayingVideoFile((prev) => (prev?.hash === file.hash ? null : file));
          }}
          onSetAsPrimary={(hash) => void setAsPrimaryVersion(hash)}
          onOpenCompare={onOpenCompare}
          onSplitVersionOut={(hash) => void splitVersionOut(hash)}
          onNotify={onNotify}
        />
      </div>

      <LightboxBottomBar
        asset={asset}
        effectiveAsset={effectiveAsset}
        primaryAssetHash={detail?.asset.primary || asset.primary}
        primaryAssetView={primaryAssetView}
        versionSelectableFiles={versionSelectableFiles}
        playingVideoFile={playingVideoFile}
        neighbors={neighbors}
        positionIndex={positionIndex}
        coverPickerOpen={coverPickerOpen}
        isLocked={isLocked}
        wheelNavigateEnabled={
          isPresent &&
          !covered &&
          !chromeHidden &&
          !coverPickerOpen &&
          !moreMenuOpen &&
          !playbackDiagnosticsOpen &&
          !isLocked
        }
        onSelectVersion={(hash) => {
          setNavDir("fade");
          setPlayingVideoFile(null);
          setSelectedHash(hash);
        }}
        onSetAsPrimary={(hash) => void setAsPrimaryVersion(hash)}
        onOpenCompare={onOpenCompare}
        onSelectNeighbor={(item, dir) => {
          setNavDir(dir);
          onSelectAsset(item);
        }}
        onNavigateBy={navigateBy}
      />
    </div>
  );
}
