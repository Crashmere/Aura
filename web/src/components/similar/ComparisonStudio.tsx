import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Info,
  Layers3,
  LoaderCircle,
  Rows2,
  Trash2,
  X,
} from "lucide-react";
import {
  fileExtensionLabel,
  formatByteSize,
  formatCaptureTime,
  formatCaptureTimeDelta,
  formatDurationClock,
  orientedDimensions,
} from "../../core/client";
import { useIsPresent, useSlidingIndicator } from "../../core/motion";
import { useCompactViewer, usePageScrollLock } from "../../core/photo-view";
import type { AssetDetailPayload, CandidatePair, CatalogAsset } from "../../core/types";
import { AssetAlbumBadges, CurrentAlbumContext } from "../AssetAlbumBadges";
import { LiveRingsIcon, RoundIconButton } from "../Icons";
import { ComparisonInspector } from "./ComparisonInspector";
import { PhotoCompareStage, type PhotoCompareMode } from "./PhotoCompareStage";
import { type ComparisonSession, formatEvidenceBadge } from "./types";
import { VideoCompareStage, type VideoCompareHandle } from "./VideoCompareStage";

export function ComparisonStudio({
  session,
  onClose,
  onMergeWithPrimary,
  onDismissPair,
  onTrashAsset,
  onNotify,
}: {
  session: ComparisonSession;
  onClose: () => void;
  onMergeWithPrimary?: (
    left: CatalogAsset,
    right: CatalogAsset,
    primaryHash: string,
  ) => Promise<void>;
  onDismissPair?: (pair: CandidatePair, left: CatalogAsset, right: CatalogAsset) => Promise<void>;
  onTrashAsset?: (asset: CatalogAsset) => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const isPresent = useIsPresent();
  const compact = useCompactViewer();
  const presentRef = useRef(isPresent);
  presentRef.current = isPresent;

  const [queue, setQueue] = useState(session.queue);
  const [index, setIndex] = useState(() =>
    Math.max(0, Math.min(session.queue.length - 1, session.index)),
  );
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [mode, setMode] = useState<PhotoCompareMode>("side");
  const [activeSide, setActiveSide] = useState<"left" | "right">("left");
  const [verticalSplit, setVerticalSplit] = useState(compact);
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [playingLiveSide, setPlayingLiveSide] = useState<"left" | "right" | null>(null);
  const [liveMuted, setLiveMuted] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<"" | "merge-a" | "merge-b" | "trash-a" | "trash-b" | "dismiss">("");

  const detailCacheRef = useRef<Map<string, AssetDetailPayload>>(new Map());
  const videoStageRef = useRef<VideoCompareHandle>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeCb = useRef(onClose);
  closeCb.current = onClose;

  const modesIndicator = useSlidingIndicator(mode, '[aria-pressed="true"]');

  usePageScrollLock();

  useEffect(() => {
    setVerticalSplit(compact);
  }, [compact]);

  const current = queue[index];
  const isVideoPair = !!current && current.left.kind === "video" && current.right.kind === "video";

  // Reset per-pair view transients when switching pair
  useEffect(() => {
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setPlayingLiveSide(null);
    setActiveSide("left");
  }, [current?.left.id, current?.right.id]);

  // Keep state refs for stable keyboard handler
  const stateRef = useRef({
    index,
    queueLen: queue.length,
    isVideoPair,
    zoomScale,
    inspectorOpen,
    mode,
    activeSide,
    playingLiveSide,
    busy: !!busyAction,
    left: current?.left,
    right: current?.right,
  });
  stateRef.current = {
    index,
    queueLen: queue.length,
    isVideoPair,
    zoomScale,
    inspectorOpen,
    mode,
    activeSide,
    playingLiveSide,
    busy: !!busyAction,
    left: current?.left,
    right: current?.right,
  };

  useEffect(() => {
    const prevFocus = document.activeElement;
    rootRef.current?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      const s = stateRef.current;
      if (
        !presentRef.current ||
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.shiftKey
      ) {
        return;
      }
      const target = e.target instanceof HTMLElement ? e.target : null;
      const inInput =
        target?.isContentEditable ||
        target?.closest('input, textarea, select, [role="textbox"], [role="combobox"]');

      if (e.key === "Escape" && !e.repeat) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (s.playingLiveSide) {
          setPlayingLiveSide(null);
        } else if (s.zoomScale > 1.01) {
          setZoomScale(1);
          setPanOffset({ x: 0, y: 0 });
        } else if (s.inspectorOpen) {
          setInspectorOpen(false);
        } else if (!s.busy) {
          closeCb.current();
        }
        return;
      }

      if (inInput) return;

      const key = e.key.toLowerCase();
      if (e.key === "ArrowLeft" && !s.busy && s.queueLen > 1 && s.index > 0) {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowRight" && !s.busy && s.queueLen > 1 && s.index < s.queueLen - 1) {
        e.preventDefault();
        setIndex((i) => Math.min(s.queueLen - 1, i + 1));
      } else if (key === "i" && !e.repeat) {
        e.preventDefault();
        setInspectorOpen((v) => !v);
      } else if (!s.isVideoPair && key === "v" && !e.repeat) {
        e.preventDefault();
        setPlayingLiveSide(null);
        setMode("switch");
        setActiveSide((prev) => (prev === "left" ? "right" : "left"));
      } else if (!s.isVideoPair && e.key === "1" && !e.repeat) {
        e.preventDefault();
        setMode("side");
      } else if (!s.isVideoPair && e.key === "2" && !e.repeat) {
        e.preventDefault();
        setPlayingLiveSide(null);
        setMode("overlay");
      } else if (!s.isVideoPair && e.key === "3" && !e.repeat) {
        e.preventDefault();
        setMode("switch");
      } else if (!s.isVideoPair && e.key === "0" && !e.repeat) {
        e.preventDefault();
        setZoomScale(1);
        setPanOffset({ x: 0, y: 0 });
      } else if (e.key === " " && !e.repeat) {
        if (s.isVideoPair) {
          e.preventDefault();
          videoStageRef.current?.togglePlay();
        } else {
          const leftIsLive = s.left?.kind === "live" && !!s.left.motion;
          const rightIsLive = s.right?.kind === "live" && !!s.right.motion;
          if (leftIsLive || rightIsLive) {
            e.preventDefault();
            if (s.playingLiveSide) {
              setPlayingLiveSide(null);
            } else {
              const preferred: "left" | "right" =
                s.mode === "switch"
                  ? s.activeSide === "right" && rightIsLive
                    ? "right"
                    : leftIsLive
                      ? "left"
                      : "right"
                  : leftIsLive
                    ? "left"
                    : "right";
              setZoomScale(1);
              setPanOffset({ x: 0, y: 0 });
              setPlayingLiveSide(preferred);
            }
          }
        }
      } else if (s.isVideoPair && e.key === ",") {
        e.preventDefault();
        videoStageRef.current?.stepFrame(-1);
      } else if (s.isVideoPair && e.key === ".") {
        e.preventDefault();
        videoStageRef.current?.stepFrame(1);
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (prevFocus instanceof HTMLElement && prevFocus.isConnected) {
        prevFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  if (!current) {
    return null;
  }

  const { left, right, evidence } = current;
  const distinctAssets = left.id !== right.id;
  const canMerge = distinctAssets && session.allowMerge !== false && !!onMergeWithPrimary;
  const canDismiss = distinctAssets && session.allowDismiss !== false && !!onDismissPair;
  const canTrash = distinctAssets && session.allowTrash !== false && !!onTrashAsset;
  const hasDecisions = canMerge || canDismiss || canTrash;
  const locked = !!busyAction || !!left.deletionPending || !!right.deletionPending;

  const leftDims = orientedDimensions(left);
  const rightDims = orientedDimensions(right);
  const leftPx = leftDims.width * leftDims.height;
  const rightPx = rightDims.width * rightDims.height;
  const delta = useMemo(
    () => formatCaptureTimeDelta(left.capturedAt, right.capturedAt),
    [left.capturedAt, right.capturedAt],
  );
  const evidenceBadge = formatEvidenceBadge(evidence, isVideoPair);

  function advanceAfterResolution(filterFn: (item: typeof queue[number]) => boolean) {
    const nextQueue = queue.filter(filterFn);
    if (!nextQueue.length || !autoAdvance) {
      onClose();
      return;
    }
    setQueue(nextQueue);
    setIndex((prev) => Math.min(prev, nextQueue.length - 1));
  }

  async function runMerge(primarySide: "left" | "right") {
    if (!onMergeWithPrimary || locked) return;
    videoStageRef.current?.pause();
    setPlayingLiveSide(null);
    const actionKey = primarySide === "left" ? "merge-a" : "merge-b";
    setBusyAction(actionKey);
    try {
      const primaryHash = primarySide === "left" ? left.primary : right.primary;
      await onMergeWithPrimary(left, right, primaryHash);
      // After merge, `right.id` is absorbed into `left.id`, so remove pairs referencing `right.id` or this pair.
      const droppedId = right.id;
      const keptId = left.id;
      advanceAfterResolution(
        (item) =>
          item.left.id !== droppedId &&
          item.right.id !== droppedId &&
          !(item.left.id === keptId && item.right.id === droppedId),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction("");
    }
  }

  async function runDismiss() {
    if (!onDismissPair || locked) return;
    videoStageRef.current?.pause();
    setPlayingLiveSide(null);
    setBusyAction("dismiss");
    try {
      const pairPayload: CandidatePair = evidence || {
        left: left.id,
        right: right.id,
        distance: 0,
      };
      await onDismissPair(pairPayload, left, right);
      advanceAfterResolution(
        (item) =>
          !(
            (item.left.id === left.id && item.right.id === right.id) ||
            (item.left.id === right.id && item.right.id === left.id)
          ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction("");
    }
  }

  async function runTrash(side: "left" | "right") {
    if (!onTrashAsset || locked) return;
    videoStageRef.current?.pause();
    setPlayingLiveSide(null);
    const target = side === "left" ? left : right;
    setBusyAction(side === "left" ? "trash-a" : "trash-b");
    try {
      await onTrashAsset(target);
      advanceAfterResolution(
        (item) => item.left.id !== target.id && item.right.id !== target.id,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyAction("");
    }
  }

  const renderInfoCard = (asset: CatalogAsset, side: "left" | "right") => {
    const dims = side === "left" ? leftDims : rightDims;
    const isHigherRes = side === "left" ? leftPx > rightPx : rightPx > leftPx;
    const isLargerSize = side === "left" ? left.size > right.size : right.size > left.size;
    const isEarlier =
      (side === "left" && delta.order === -1) || (side === "right" && delta.order === 1);
    const isActiveInSwitch = !isVideoPair && mode === "switch" && activeSide === side;
    const isInactiveInSwitch = !isVideoPair && mode === "switch" && activeSide !== side;
    const ext = fileExtensionLabel(asset.name);

    return (
      <div
        className={`cs-info-card ${isActiveInSwitch ? "is-active-side" : ""} ${isInactiveInSwitch ? "is-dimmed-side" : ""}`}
        onClick={
          !isVideoPair && mode === "switch"
            ? () => setActiveSide(side)
            : undefined
        }
        role={!isVideoPair && mode === "switch" ? "button" : undefined}
        title={!isVideoPair && mode === "switch" ? `点击切换显示照片 ${side === "left" ? "A" : "B"}` : undefined}
      >
        <div className="cs-info-line1">
          <span className={`cs-side-dot ${side === "left" ? "is-a" : "is-b"}`}>
            {side === "left" ? "A" : "B"}
          </span>
          <strong title={asset.name}>{asset.name}</strong>
          {ext && <span className="cs-meta-chip">{ext}</span>}
          {asset.kind === "live" && (
            <span className="cs-meta-chip is-live">
              <LiveRingsIcon size={11} />
              <span>实况</span>
            </span>
          )}
          {asset.variants > 1 && (
            <span className="cs-meta-chip">
              {asset.grouping === "manual" ? `归并 ${asset.variants}` : `版本 ${asset.imageVersions || asset.variants}`}
            </span>
          )}
          {isActiveInSwitch && <span className="cs-current-pill">当前显示</span>}
          <AssetAlbumBadges asset={asset} />
        </div>

        <div className="cs-info-line2">
          <span
            className={`cs-capture-time ${isEarlier ? "is-earlier" : ""}`}
            title={isEarlier ? "拍摄时间较早" : undefined}
          >
            {formatCaptureTime(asset.capturedAt) || "未知时间"}
          </span>
          <span className="cs-sep" aria-hidden="true">·</span>
          <span className={`cs-metric ${isHigherRes ? "is-adv" : ""}`}>
            {dims.width}×{dims.height}
          </span>
          <span className="cs-sep" aria-hidden="true">·</span>
          <span className={`cs-metric ${isLargerSize ? "is-adv" : ""}`}>
            {formatByteSize(asset.size)}
          </span>
          {asset.kind === "video" && !!asset.duration && (
            <>
              <span className="cs-sep" aria-hidden="true">·</span>
              <span className="cs-metric">
                {formatDurationClock(asset.duration)}
                {asset.frameRate ? ` ${asset.frameRate.toFixed(0)}fps` : ""}
              </span>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <CurrentAlbumContext value="">
      <div
        ref={rootRef}
        className={`photo-comparison cs-studio ${inspectorOpen ? "with-inspector" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={isVideoPair ? "视频对比" : "照片对比"}
        tabIndex={-1}
      >
        {/* Unified Compact Topbar */}
        <header className="cs-topbar">
          <div className="cs-topbar-left">
            <RoundIconButton title="关闭对比（Esc）" disabled={!!busyAction} onClick={onClose}>
              <X size={20} />
            </RoundIconButton>

            {queue.length > 1 ? (
              <div className="cs-queue-nav" role="group" aria-label="审阅队列切换">
                <button
                  type="button"
                  title="上一组（←）"
                  aria-label="上一组"
                  disabled={!!busyAction || index <= 0}
                  onClick={() => setIndex((i) => Math.max(0, i - 1))}
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="cs-queue-pos">
                  {index + 1} / {queue.length}
                </span>
                <button
                  type="button"
                  title="下一组（→）"
                  aria-label="下一组"
                  disabled={!!busyAction || index >= queue.length - 1}
                  onClick={() => setIndex((i) => Math.min(queue.length - 1, i + 1))}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            ) : (
              <h2 className="cs-title">{isVideoPair ? "视频对比" : "照片对比"}</h2>
            )}

            {evidenceBadge && (
              <span className="cs-evidence-pill" title={evidenceBadge.detail}>
                {evidenceBadge.label}
                {evidenceBadge.detail ? ` · ${evidenceBadge.detail}` : ""}
              </span>
            )}
          </div>

          <div className="cs-topbar-center">
            {!isVideoPair ? (
              <div
                className="comparison-modes cs-modes motion-tabs"
                role="group"
                aria-label="对比方式"
                ref={modesIndicator.ref}
                style={modesIndicator.style}
              >
                <button
                  type="button"
                  aria-pressed={mode === "side"}
                  title="并排对比（1）"
                  onClick={() => setMode("side")}
                >
                  <Columns2 size={14} />
                  <span>并排</span>
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "overlay"}
                  title="卷帘叠加对比（2）"
                  onClick={() => {
                    setPlayingLiveSide(null);
                    setMode("overlay");
                  }}
                >
                  <Layers3 size={14} />
                  <span>叠加</span>
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "switch"}
                  aria-keyshortcuts="V"
                  title="切换显示 A / B（V）"
                  onClick={() => {
                    setPlayingLiveSide(null);
                    setMode("switch");
                    setActiveSide((prev) => (prev === "left" ? "right" : "left"));
                  }}
                >
                  <ArrowLeftRight size={14} />
                  <span>切换</span>
                  <kbd>V</kbd>
                </button>
              </div>
            ) : (
              <span className="cs-video-mode-hint">同步播放对比 · 归并保留全部原件</span>
            )}

            {(isVideoPair || mode === "side") && (
              <button
                type="button"
                className="cs-split-dir-btn"
                title={verticalSplit ? "切换为左右并排" : "切换为上下并排"}
                aria-label={verticalSplit ? "切换为左右并排" : "切换为上下并排"}
                onClick={() => setVerticalSplit((v) => !v)}
              >
                {verticalSplit ? <Columns2 size={15} /> : <Rows2 size={15} />}
              </button>
            )}
          </div>

          <div className="cs-topbar-right">
            {queue.length > 1 && hasDecisions && (
              <button
                type="button"
                className={`cs-auto-toggle ${autoAdvance ? "is-on" : ""}`}
                aria-pressed={autoAdvance}
                title="处理当前组后自动切到下一组"
                onClick={() => setAutoAdvance((v) => !v)}
              >
                {autoAdvance && <Check size={12} />}
                <span>自动下一组</span>
              </button>
            )}
            <button
              type="button"
              className={`cs-inspector-toggle ${inspectorOpen ? "is-active" : ""}`}
              aria-pressed={inspectorOpen}
              title="参数与原件对比（I）"
              onClick={() => setInspectorOpen((v) => !v)}
            >
              <Info size={15} />
              <span>参数</span>
              <kbd>I</kbd>
            </button>
          </div>
        </header>

        {/* Compact A / B Comparative Header Bar */}
        <div className="cs-info-bar">
          {renderInfoCard(left, "left")}
          {delta.detailLabel && (
            <div
              className={`cs-time-delta-pill ${delta.isClose ? "is-close" : ""}`}
              title="绝对拍摄时间差"
            >
              {delta.detailLabel}
            </div>
          )}
          {renderInfoCard(right, "right")}
        </div>

        {/* Main Workspace + Optional Inspector Drawer */}
        <div className="cs-body">
          <div className="cs-stage-wrap">
            {isVideoPair ? (
              <VideoCompareStage
                ref={videoStageRef}
                key={`${left.id}:${right.id}`}
                left={left}
                right={right}
                evidence={evidence}
                verticalSplit={verticalSplit}
              />
            ) : (
              <PhotoCompareStage
                left={left}
                right={right}
                mode={mode}
                activeSide={activeSide}
                verticalSplit={verticalSplit}
                zoomScale={zoomScale}
                panOffset={panOffset}
                playingLiveSide={playingLiveSide}
                liveMuted={liveMuted}
                onViewChange={(view) => {
                  setZoomScale(view.scale);
                  setPanOffset(view.pan);
                }}
                onToggleLiveSide={setPlayingLiveSide}
                onToggleLiveMuted={() => setLiveMuted((m) => !m)}
                onLiveError={(msg) => onNotify(msg, true)}
                onSwitchSide={setActiveSide}
              />
            )}
          </div>

          <ComparisonInspector
            left={left}
            right={right}
            open={inspectorOpen}
            cache={detailCacheRef.current}
            onClose={() => setInspectorOpen(false)}
          />
        </div>

        {/* One-Click Decision Dock */}
        {hasDecisions && (
          <footer className="cs-decision-dock" role="region" aria-label="对比决策操作">
            <div className="cs-decision-group is-a">
              {canMerge && (
                <button
                  type="button"
                  className="cs-dec-btn is-merge-a"
                  disabled={locked}
                  onClick={() => void runMerge("left")}
                >
                  {busyAction === "merge-a" ? (
                    <LoaderCircle size={14} className="spin" />
                  ) : (
                    <span className="cs-side-dot is-a">A</span>
                  )}
                  <span>以 A 为主归并</span>
                </button>
              )}
              {canTrash && (
                <button
                  type="button"
                  className="cs-dec-btn is-trash"
                  disabled={locked}
                  title={`将 ${left.name} 移入最近删除（可撤销）`}
                  onClick={() => void runTrash("left")}
                >
                  {busyAction === "trash-a" ? (
                    <LoaderCircle size={14} className="spin" />
                  ) : (
                    <Trash2 size={14} />
                  )}
                  <span>删 A</span>
                </button>
              )}
            </div>

            {canDismiss && (
              <button
                type="button"
                className="cs-dec-btn is-dismiss"
                disabled={locked}
                onClick={() => void runDismiss()}
              >
                {busyAction === "dismiss" ? (
                  <LoaderCircle size={14} className="spin" />
                ) : (
                  <Check size={14} />
                )}
                <span>确认不同</span>
              </button>
            )}

            <div className="cs-decision-group is-b">
              {canTrash && (
                <button
                  type="button"
                  className="cs-dec-btn is-trash"
                  disabled={locked}
                  title={`将 ${right.name} 移入最近删除（可撤销）`}
                  onClick={() => void runTrash("right")}
                >
                  {busyAction === "trash-b" ? (
                    <LoaderCircle size={14} className="spin" />
                  ) : (
                    <Trash2 size={14} />
                  )}
                  <span>删 B</span>
                </button>
              )}
              {canMerge && (
                <button
                  type="button"
                  className="cs-dec-btn is-merge-b"
                  disabled={locked}
                  onClick={() => void runMerge("right")}
                >
                  {busyAction === "merge-b" ? (
                    <LoaderCircle size={14} className="spin" />
                  ) : (
                    <span className="cs-side-dot is-b">B</span>
                  )}
                  <span>以 B 为主归并</span>
                </button>
              )}
            </div>
          </footer>
        )}
      </div>
    </CurrentAlbumContext>
  );
}
