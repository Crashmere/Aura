import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { Image as ImageIcon, LoaderCircle } from "lucide-react";
import {
  buildFramePreviewUrl,
  formatDurationClock,
  orientedDimensions,
} from "../../core/client";
import type { CatalogAsset } from "../../core/types";
import { coverFrameTimes } from "../../core/cover-frames";
import {
  CoverFrameRequests,
  type CoverStrip,
  type CoverStripFrame,
  type CoverStripState,
} from "../../core/cover-strip";

function FrameStripImage({
  strip,
  frame,
  rotation,
  className,
  contain = false,
}: {
  strip: CoverStrip;
  frame: CoverStripFrame;
  rotation: number;
  className?: string;
  contain?: boolean;
}) {
  const odd = rotation % 180 !== 0;
  const transform =
    rotation === 90
      ? `translate(${frame.height},0) rotate(90)`
      : rotation === 180
        ? `translate(${frame.width},${frame.height}) rotate(180)`
        : rotation === 270
          ? `translate(0,${frame.width}) rotate(270)`
          : undefined;
  return (
    <svg
      className={className}
      viewBox={`0 0 ${odd ? frame.height : frame.width} ${odd ? frame.width : frame.height}`}
      preserveAspectRatio={`xMidYMid ${contain ? "meet" : "slice"}`}
      aria-hidden="true"
      focusable="false"
    >
      <g transform={transform}>
        <svg width={frame.width} height={frame.height} overflow="hidden">
          <image
            href={strip.imageUrl}
            x={-frame.x}
            y={-frame.y}
            width={strip.width}
            height={strip.height}
          />
        </svg>
      </g>
    </svg>
  );
}

/** High-precision preview image for the selected cover/keyframe timestamp. */
export function ExactCoverPreview({
  asset,
  time,
  strip,
}: {
  asset: CatalogAsset;
  time: number;
  strip?: CoverStrip;
}) {
  const motion = asset.kind === "live" ? asset.motion! : asset.primary;
  const url = buildFramePreviewUrl(
    asset.id,
    asset.primary,
    motion,
    time,
    asset.rotation || 0,
    "preview",
  );
  const [loaded, setLoaded] = useState("");
  const frame = strip?.frames.find((f) => Math.abs(f.time - time) < 1e-5);
  return (
    <>
      {strip && frame && loaded !== url && (
        <FrameStripImage
          strip={strip}
          frame={frame}
          rotation={asset.rotation || 0}
          contain
          className="cover-frame-candidate-preview"
        />
      )}
      <img
        key={url}
        className="cover-frame-exact-preview"
        src={url}
        alt="当前选中帧预览"
        style={{ opacity: loaded === url ? 1 : 0 }}
        onLoad={() => setLoaded(url)}
      />
    </>
  );
}

function StripFrameThumb({
  url,
  time,
  viewportRef,
  enabled,
  requests,
}: {
  url: string;
  time: number;
  viewportRef: RefObject<HTMLDivElement | null>;
  enabled: boolean;
  requests: CoverFrameRequests;
}) {
  const thumbRef = useRef<HTMLSpanElement>(null);
  const [requested, setRequested] = useState(false);
  const [failed, setFailed] = useState(false);
  const [imageUrl, setImageUrl] = useState("");

  useEffect(() => {
    const thumb = thumbRef.current;
    if (!thumb) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setRequested(true);
          observer.disconnect();
        }
      },
      { root: viewportRef.current, rootMargin: "0px 64px" },
    );
    observer.observe(thumb);
    return () => observer.disconnect();
  }, [viewportRef]);

  useEffect(() => {
    if (!enabled || !requested) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    requests.load(url, time, controller.signal).then(
      (blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setImageUrl(objectUrl);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [enabled, requested, requests, time, url]);

  return (
    <span ref={thumbRef} className="frame-strip-thumb">
      {failed ? (
        <ImageIcon size={17} />
      ) : imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          draggable={false}
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <LoaderCircle size={14} className="spin" />
      )}
    </span>
  );
}

/** Proportional horizontal filmstrip for selecting a Live Photo or video cover frame. */
export function FrameTimelineStrip({
  asset,
  time,
  duration,
  locked,
  stripState,
  onSeek,
}: {
  asset: CatalogAsset;
  time: number;
  duration: number;
  locked: boolean;
  stripState: CoverStripState;
  onSeek: (targetSeconds: number) => void;
}) {
  const motionHash = asset.kind === "live" ? asset.motion! : asset.primary;
  const rotation = asset.rotation || 0;
  const playbackResource = `playback/${motionHash}?rotation=0`;
  const requestKey = `${playbackResource}:${rotation}`;
  const viewportRef = useRef<HTMLDivElement>(null);
  const requestsRef = useRef<{ key: string; requests: CoverFrameRequests } | null>(null);
  if (!requestsRef.current || requestsRef.current.key !== requestKey) {
    requestsRef.current = {
      key: requestKey,
      requests: new CoverFrameRequests(playbackResource, rotation),
    };
  }
  const requests = requestsRef.current.requests;
  const [earlyFrames, setEarlyFrames] = useState(false);
  const fps = (asset.kind === "live" ? asset.motionFrameRate : asset.frameRate) || 30;
  const strip = stripState.strip;
  const catalogDuration = asset.kind === "live" ? asset.motionDuration : asset.duration;
  const displayedDuration = strip?.duration || duration || catalogDuration || 0;
  const timestamps =
    strip?.frames.map((frame) => frame.time) || coverFrameTimes(displayedDuration, fps);
  const maxEnd = timestamps[timestamps.length - 1];
  const playheadPercent = maxEnd ? Math.min(100, (time / maxEnd) * 100) : 0;
  const closest = timestamps.reduce(
    (best, at, index) =>
      Math.abs(at - time) < Math.abs(timestamps[best] - time) ? index : best,
    0,
  );

  const dims = orientedDimensions(asset);
  const ratio = dims.width > 0 && dims.height > 0 ? dims.width / dims.height : 16 / 9;
  const frameThumbWidth = `${Math.round(Math.max(48, Math.min(96, 54 * ratio)))}px`;

  useEffect(() => {
    requests.setMode(
      stripState.status === "error"
        ? "fallback"
        : stripState.status === "loading"
          ? "preview"
          : "stopped",
    );
    setEarlyFrames(false);
    if (stripState.status !== "loading") return;
    const timer = setTimeout(() => setEarlyFrames(true), 200);
    return () => clearTimeout(timer);
  }, [stripState.status, requests]);
  useEffect(() => () => requests.setMode("stopped"), [requests]);

  return (
    <div ref={viewportRef} className="frame-strip-scroll">
      <div
        className="frame-strip"
        role="group"
        aria-label="缩略帧时间轴"
        style={
          {
            "--frame-count": timestamps.length,
            "--frame-thumb-w": frameThumbWidth,
          } as CSSProperties
        }
      >
        {timestamps.map((ts, idx) => {
          const frameSrc = buildFramePreviewUrl(
            asset.id,
            asset.primary,
            motionHash,
            ts,
            asset.rotation || 0,
            "thumb",
          );
          return (
            <button
              type="button"
              key={idx}
              disabled={locked || !duration}
              aria-label={`选择 ${formatDurationClock(ts)} 的帧`}
              aria-pressed={idx === closest}
              title={`${ts.toFixed(3)} 秒`}
              onClick={() => onSeek(ts)}
            >
              {displayedDuration > 0 &&
                (strip ? (
                  <span className="frame-strip-thumb">
                    <FrameStripImage
                      strip={strip}
                      frame={strip.frames[idx]}
                      rotation={asset.rotation || 0}
                      className="frame-strip-image"
                    />
                  </span>
                ) : (
                  <StripFrameThumb
                    key={frameSrc}
                    url={frameSrc}
                    time={ts}
                    viewportRef={viewportRef}
                    enabled={earlyFrames || stripState.status === "error"}
                    requests={requests}
                  />
                ))}
            </button>
          );
        })}
        {duration > 0 && (
          <span
            className="frame-strip-position"
            style={{ left: `clamp(0px, ${playheadPercent}%, calc(100% - 3px))` }}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );
}
