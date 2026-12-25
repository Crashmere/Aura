import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { LoaderCircle, Minus, Plus, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { orientedDimensions } from "../../core/client";
import { CollapsibleRegion, useIsPresent } from "../../core/motion";
import { clampPhotoPan, usePhotoViewGestures } from "../../core/photo-view";
import type { CatalogAsset } from "../../core/types";
import { VideoPlayback } from "../../core/video-playback";
import { LiveRingsIcon } from "../Icons";
import { ProgressiveStagePhoto } from "../StagePlayer";

export type PhotoCompareMode = "side" | "overlay" | "switch";

function InlineLiveMotion({
  asset,
  muted,
  onEnded,
  onError,
}: {
  asset: CatalogAsset;
  muted: boolean;
  onEnded: () => void;
  onError: (msg: string) => void;
}) {
  const isPresent = useIsPresent();
  const videoRef = useRef<HTMLVideoElement>(null);
  const playbackRef = useRef<VideoPlayback | null>(null);
  const [buffering, setBuffering] = useState(true);
  const [framePainted, setFramePainted] = useState(false);
  const [waitingVisible, setWaitingVisible] = useState(false);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!buffering) {
      setWaitingVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setWaitingVisible(true), 350);
    return () => window.clearTimeout(timer);
  }, [buffering]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !asset.motion) return;
    el.muted = muted;
    setBuffering(true);
    setFramePainted(false);
    let alive = true;
    let vfcHandle = 0;
    const armFirstFrame = () => {
      if (!el.requestVideoFrameCallback) return;
      if (vfcHandle) el.cancelVideoFrameCallback?.(vfcHandle);
      vfcHandle = el.requestVideoFrameCallback(() => {
        vfcHandle = 0;
        if (alive && el.videoWidth > 0) setFramePainted(true);
      });
    };
    const source = new VideoPlayback(el, asset.motion, asset.motionRotation || 0, {
      onReady: () => {},
      onModeChange: () => {},
      onDescriptor: () => {},
      onSwitch: () => {
        setBuffering(true);
        setFramePainted(false);
        armFirstFrame();
      },
      onError: (msg) => {
        setBuffering(false);
        onErrorRef.current(msg);
      },
    });
    playbackRef.current = source;
    armFirstFrame();
    void source
      .prepare()
      .then(() => {
        if (!alive || playbackRef.current !== source) return;
        return source.play();
      })
      .catch((err: Error) => {
        if (!alive || err.name === "AbortError") return;
        setBuffering(false);
        onErrorRef.current(err.message || "实况播放失败");
      });

    return () => {
      alive = false;
      if (vfcHandle) el.cancelVideoFrameCallback?.(vfcHandle);
      playbackRef.current = null;
      source.destroy();
    };
  }, [asset.motion, asset.motionRotation]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  useEffect(() => {
    if (!isPresent) playbackRef.current?.suspend();
  }, [isPresent]);

  return (
    <div className={`cs-live-overlay ${framePainted ? "is-frame-painted" : ""}`.trim()}>
      <video
        ref={videoRef}
        className="cs-live-video"
        playsInline
        preload="auto"
        onPlay={() => playbackRef.current?.played()}
        onPause={() => playbackRef.current?.paused()}
        onPlaying={(e) => {
          if (!e.currentTarget.requestVideoFrameCallback && e.currentTarget.videoWidth > 0) {
            setFramePainted(true);
          }
          setBuffering(false);
        }}
        onWaiting={() => setBuffering(true)}
        onLoadedData={(e) => {
          playbackRef.current?.settled();
          if (!e.currentTarget.requestVideoFrameCallback && e.currentTarget.videoWidth > 0) {
            setFramePainted(true);
          }
        }}
        onEnded={() => onEndedRef.current()}
        onError={() => {
          if (!playbackRef.current?.handleMediaError()) {
            setBuffering(false);
            onErrorRef.current("实况加载失败");
          }
        }}
      />
      {buffering && waitingVisible && (
        <span className="cs-live-loading">
          <LoaderCircle size={14} className="spin" />
          <span>实况加载中</span>
        </span>
      )}
    </div>
  );
}

export function PhotoCompareStage({
  left,
  right,
  mode,
  activeSide,
  verticalSplit,
  zoomScale,
  panOffset,
  playingLiveSide,
  liveMuted,
  onViewChange,
  onToggleLiveSide,
  onToggleLiveMuted,
  onLiveError,
  onSwitchSide,
}: {
  left: CatalogAsset;
  right: CatalogAsset;
  mode: PhotoCompareMode;
  activeSide: "left" | "right";
  verticalSplit: boolean;
  zoomScale: number;
  panOffset: { x: number; y: number };
  playingLiveSide: "left" | "right" | null;
  liveMuted: boolean;
  onViewChange: (view: { scale: number; pan: { x: number; y: number } }) => void;
  onToggleLiveSide: (side: "left" | "right" | null) => void;
  onToggleLiveMuted: () => void;
  onLiveError: (msg: string) => void;
  onSwitchSide: (side: "left" | "right") => void;
}) {
  const isPresent = useIsPresent();
  const [curtainPercent, setCurtainPercent] = useState(50);
  const [isDragging, setIsDragging] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
    pinchDist: number;
    startZoom: number;
    width: number;
    height: number;
    rectLeft: number;
    rectTop: number;
    moved: boolean;
    pinched: boolean;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const leftDims = orientedDimensions(left);
  const rightDims = orientedDimensions(right);
  const activeDims =
    mode === "switch" ? (activeSide === "left" ? leftDims : rightDims) : leftDims;

  useLayoutEffect(() => {
    if (zoomScale <= 1.01 && (panOffset.x || panOffset.y)) {
      onViewChange({ scale: 1, pan: { x: 0, y: 0 } });
    }
  }, [zoomScale, panOffset.x, panOffset.y, onViewChange]);

  // Re-clamp pan when layout geometry changes (mode switch or mobile split direction).
  useLayoutEffect(() => {
    if (zoomScale <= 1.01) return;
    const section = stageRef.current?.querySelector("section");
    if (!section) return;
    const rect = section.getBoundingClientRect();
    const clamped = clampPhotoPan(panOffset, zoomScale, rect.width, rect.height);
    if (clamped.x !== panOffset.x || clamped.y !== panOffset.y) {
      onViewChange({ scale: zoomScale, pan: clamped });
    }
  }, [mode, verticalSplit]);

  usePhotoViewGestures({
    stageRef,
    scale: zoomScale,
    pan: panOffset,
    enabled: isPresent && !playingLiveSide,
    getViewport: (target) => target.closest("section"),
    imageSize: activeDims,
    onChange: onViewChange,
  });

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isPresent || e.button !== 0 || playingLiveSide) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (target?.closest("button, input, .cs-divider, .cs-zoom-pill, .cs-pane-controls")) return;
    const section = target?.closest("section");
    if (!section) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointersRef.current.values()];
    const rect = section.getBoundingClientRect();

    if (pts.length === 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      gestureRef.current = {
        x: (pts[0].x + pts[1].x) / 2,
        y: (pts[0].y + pts[1].y) / 2,
        panX: panOffset.x,
        panY: panOffset.y,
        pinchDist: Math.max(10, dist),
        startZoom: zoomScale,
        width: rect.width,
        height: rect.height,
        rectLeft: rect.left,
        rectTop: rect.top,
        moved: true,
        pinched: true,
      };
      setIsDragging(true);
    } else if (pts.length === 1) {
      gestureRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: panOffset.x,
        panY: panOffset.y,
        pinchDist: 0,
        startZoom: zoomScale,
        width: rect.width,
        height: rect.height,
        rectLeft: rect.left,
        rectTop: rect.top,
        moved: false,
        pinched: false,
      };
      if (zoomScale > 1.01) setIsDragging(true);
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gestureRef.current;
    if (!g) return;
    const pts = [...pointersRef.current.values()];

    if (pts.length === 2 && g.pinchDist > 0) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const nextZoom = Math.max(1, Math.min(5, g.startZoom * (dist / g.pinchDist)));
      const midX = (pts[0].x + pts[1].x) / 2 - g.rectLeft - g.width / 2;
      const midY = (pts[0].y + pts[1].y) / 2 - g.rectTop - g.height / 2;
      const anchorX = g.x - g.rectLeft - g.width / 2;
      const anchorY = g.y - g.rectTop - g.height / 2;
      const ratio = nextZoom / g.startZoom;
      onViewChange({
        scale: nextZoom,
        pan: clampPhotoPan(
          {
            x: midX - (anchorX - g.panX) * ratio,
            y: midY - (anchorY - g.panY) * ratio,
          },
          nextZoom,
          g.width,
          g.height,
        ),
      });
      return;
    }

    if (pts.length === 1) {
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (Math.hypot(dx, dy) > 5) {
        g.moved = true;
      }
      if (zoomScale > 1.01 && g.moved) {
        setIsDragging(true);
        onViewChange({
          scale: zoomScale,
          pan: clampPhotoPan(
            { x: g.panX + dx, y: g.panY + dy },
            zoomScale,
            g.width,
            g.height,
          ),
        });
      }
    }
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (pointersRef.current.size === 1 && g?.pinched) {
      const rem = [...pointersRef.current.values()][0];
      gestureRef.current = {
        ...g,
        x: rem.x,
        y: rem.y,
        panX: panOffset.x,
        panY: panOffset.y,
        pinchDist: 0,
        startZoom: zoomScale,
      };
      return;
    }
    if (pointersRef.current.size === 0) {
      gestureRef.current = null;
      setIsDragging(false);
    }
    if (!g || g.moved || g.pinched || e.type === "pointercancel") return;

    // Double-tap / double-click zoom toggle
    const now = Date.now();
    const last = lastTapRef.current;
    if (last && now - last.time < 300 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 36) {
      lastTapRef.current = null;
      if (zoomScale > 1.05) {
        onViewChange({ scale: 1, pan: { x: 0, y: 0 } });
      } else {
        const nextScale = 2.5;
        const relX = e.clientX - g.rectLeft - g.width / 2;
        const relY = e.clientY - g.rectTop - g.height / 2;
        onViewChange({
          scale: nextScale,
          pan: clampPhotoPan(
            { x: relX * (1 - nextScale), y: relY * (1 - nextScale) },
            nextScale,
            g.width,
            g.height,
          ),
        });
      }
    } else {
      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
    }
  };

  const renderLiveControls = (item: CatalogAsset, side: "left" | "right") => {
    if (item.kind !== "live" || !item.motion) return null;
    const isPlaying = playingLiveSide === side;
    return (
      <div className="cs-pane-controls">
        <button
          type="button"
          className={`cs-live-btn ${isPlaying ? "is-playing" : ""}`}
          title={isPlaying ? "停止实况（Space）" : "播放实况照片（Space）"}
          onClick={(e) => {
            e.stopPropagation();
            if (isPlaying) onToggleLiveSide(null);
            else {
              if (zoomScale > 1.01) onViewChange({ scale: 1, pan: { x: 0, y: 0 } });
              onToggleLiveSide(side);
            }
          }}
        >
          <LiveRingsIcon size={13} />
          <span>{isPlaying ? "停止实况" : "播放实况"}</span>
        </button>
        {isPlaying && (
          <button
            type="button"
            className="cs-live-mute-btn"
            aria-label={liveMuted ? "取消静音" : "静音"}
            title={liveMuted ? "取消静音" : "静音"}
            onClick={(e) => {
              e.stopPropagation();
              onToggleLiveMuted();
            }}
          >
            {liveMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>
        )}
      </div>
    );
  };

  const renderStagePhoto = (item: CatalogAsset, side: "left" | "right") => (
    <div
      className={`compare-image ${isDragging ? "is-dragging" : ""}`}
      style={{
        transform: playingLiveSide === side
          ? undefined
          : `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomScale})`,
      }}
    >
      <ProgressiveStagePhoto
        key={`${item.primary}:${item.rotation || 0}:${item.cover?.revision || ""}`}
        asset={item}
        zoomed={zoomScale > 1.05}
        onClearReady={() => {}}
      />
      {playingLiveSide === side && item.motion && (
        <InlineLiveMotion
          asset={item}
          muted={liveMuted}
          onEnded={() => onToggleLiveSide(null)}
          onError={(msg) => {
            onToggleLiveSide(null);
            onLiveError(msg);
          }}
        />
      )}
    </div>
  );

  const adjustZoom = (delta: number) => {
    onToggleLiveSide(null);
    const next = Math.max(1, Math.min(5, Math.round((zoomScale + delta) * 10) / 10));
    if (next <= 1.01) {
      onViewChange({ scale: 1, pan: { x: 0, y: 0 } });
    } else {
      const section = stageRef.current?.querySelector("section");
      const rect = section?.getBoundingClientRect();
      onViewChange({
        scale: next,
        pan: rect
          ? clampPhotoPan(panOffset, next, rect.width, rect.height)
          : panOffset,
      });
    }
  };

  return (
    <div className="cs-photo-shell">
      <div
        ref={stageRef}
        className="comparison-workspace cs-stage"
        style={{
          cursor: !playingLiveSide && zoomScale > 1.01 ? (isDragging ? "grabbing" : "grab") : undefined,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        {mode === "switch" ? (
          <div className="comparison-single">
            <section
              aria-label={`照片 A：${left.name}`}
              aria-hidden={activeSide !== "left"}
            >
              {renderStagePhoto(left, "left")}
              {activeSide === "left" && renderLiveControls(left, "left")}
            </section>
            <section
              aria-label={`照片 B：${right.name}`}
              aria-hidden={activeSide !== "right"}
            >
              {renderStagePhoto(right, "right")}
              {activeSide === "right" && renderLiveControls(right, "right")}
            </section>
            <button
              type="button"
              className={`cs-corner-tag is-switch-indicator ${activeSide === "left" ? "is-a" : "is-b"}`}
              title="点击切换照片 A / B（V）"
              onClick={() => onSwitchSide(activeSide === "left" ? "right" : "left")}
            >
              <span>当前：{activeSide === "left" ? "A" : "B"}</span>
              <kbd>V</kbd>
            </button>
          </div>
        ) : mode === "side" ? (
          <div className={`comparison-side ${verticalSplit ? "is-vertical" : ""}`}>
            <section aria-label={`照片 A：${left.name}`}>
              {renderStagePhoto(left, "left")}
              <span className="cs-corner-tag is-a" aria-hidden="true">A</span>
              {renderLiveControls(left, "left")}
            </section>
            <section aria-label={`照片 B：${right.name}`}>
              {renderStagePhoto(right, "right")}
              <span className="cs-corner-tag is-b" aria-hidden="true">B</span>
              {renderLiveControls(right, "right")}
            </section>
          </div>
        ) : (
          <div
            className="comparison-overlay"
            style={{ "--compare-position": `${curtainPercent}%` } as CSSProperties}
          >
            <section aria-label={`照片 B：${right.name}`}>
              {renderStagePhoto(right, "right")}
            </section>
            <section className="comparison-reveal" aria-label={`照片 A：${left.name}`}>
              {renderStagePhoto(left, "left")}
            </section>
            <span className="cs-corner-tag is-a" aria-hidden="true">A</span>
            <span className="cs-corner-tag is-b is-right" aria-hidden="true">B</span>
            <div
              className="comparison-divider cs-divider"
              aria-hidden="true"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                const rect = e.currentTarget.parentElement!.getBoundingClientRect();
                setCurtainPercent(
                  Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)),
                );
              }}
            >
              <span>↔</span>
            </div>
          </div>
        )}

        {/* Floating Zoom Capsule */}
        <div className="cs-zoom-pill" role="group" aria-label="缩放控制">
          <button
            type="button"
            title="缩小"
            aria-label="缩小"
            disabled={zoomScale <= 1.01}
            onClick={() => adjustZoom(-0.5)}
          >
            <Minus size={13} />
          </button>
          <button
            type="button"
            className="cs-zoom-readout"
            title="复原缩放（0）"
            disabled={zoomScale <= 1.01}
            onClick={() => onViewChange({ scale: 1, pan: { x: 0, y: 0 } })}
          >
            {Math.round(zoomScale * 100)}%
          </button>
          <button
            type="button"
            title="放大"
            aria-label="放大"
            disabled={zoomScale >= 4.99}
            onClick={() => adjustZoom(0.5)}
          >
            <Plus size={13} />
          </button>
          {zoomScale > 1.01 && (
            <button
              type="button"
              title="适应窗口（0）"
              aria-label="适应窗口"
              onClick={() => onViewChange({ scale: 1, pan: { x: 0, y: 0 } })}
            >
              <RotateCcw size={12} />
            </button>
          )}
        </div>
      </div>

      <CollapsibleRegion open={mode === "overlay"} className="comparison-slider-region">
        <div className="comparison-slider cs-curtain-bar">
          <span className="cs-side-dot is-a">A</span>
          <input
            aria-label="叠加对比位置"
            type="range"
            min="0"
            max="100"
            value={curtainPercent}
            onChange={(e) => setCurtainPercent(Number(e.target.value))}
          />
          <span className="cs-side-dot is-b">B</span>
        </div>
      </CollapsibleRegion>
    </div>
  );
}
