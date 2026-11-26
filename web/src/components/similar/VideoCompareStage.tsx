import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  LoaderCircle,
  Pause,
  Play,
  RefreshCw,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { buildFramePreviewUrl, buildMediaUrl, formatDurationClock } from "../../core/client";
import { useIsPresent } from "../../core/motion";
import type { CandidatePair, CatalogAsset } from "../../core/types";
import { VideoPlayback, type PlaybackRepresentation } from "../../core/video-playback";
import { CompatibilityPlaybackGlyph } from "../Icons";

export interface VideoCompareHandle {
  pause: () => void;
  togglePlay: () => void;
  stepFrame: (direction: -1 | 1) => void;
}

function waitForComparisonFrame(element: HTMLVideoElement, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      element.removeEventListener("canplay", check);
      element.removeEventListener("seeked", check);
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    };
    const check = () => {
      if (element.readyState >= 3 && !element.seeking) finish();
    };
    const abort = () => finish(new DOMException("Playback cancelled", "AbortError"));
    const timeout = window.setTimeout(() => finish(new Error("视频准备超时，请重试")), 100_000);
    element.addEventListener("canplay", check);
    element.addEventListener("seeked", check);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    else check();
  });
}

function comparisonDuration(element: HTMLVideoElement | null, fallback: number): number {
  return element && Number.isFinite(element.duration) ? element.duration : fallback;
}

function useComparisonVideo(asset: CatalogAsset) {
  const ref = useRef<HTMLVideoElement>(null);
  const playback = useRef<VideoPlayback | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<PlaybackRepresentation>(null);
  const [duration, setDuration] = useState(asset.duration || 0);
  const [fps, setFps] = useState(asset.frameRate || 30);

  useEffect(() => {
    const element = ref.current!;
    setError("");
    setReady(false);
    setMode(null);
    setDuration(asset.duration || 0);
    setFps(asset.frameRate || 30);
    const source = new VideoPlayback(element, asset.primary, asset.rotation || 0, {
      onReady: setReady,
      onModeChange: setMode,
      onDescriptor: (descriptor) => {
        if (descriptor.duration) setDuration(descriptor.duration);
        if (descriptor.frameRate) setFps(descriptor.frameRate);
      },
      onSwitch: () => setError(""),
      onError: setError,
    });
    playback.current = source;
    void source.prepare().catch((failure: Error) => {
      if (failure.name !== "AbortError" && playback.current === source) {
        setError(failure.message);
      }
    });
    return () => {
      playback.current = null;
      source.destroy();
    };
  }, [asset.primary, asset.rotation]);

  return { ref, playback, ready, error, setError, mode, duration, fps };
}

export const VideoCompareStage = forwardRef<
  VideoCompareHandle,
  {
    left: CatalogAsset;
    right: CatalogAsset;
    evidence?: CandidatePair;
    verticalSplit: boolean;
  }
>(function VideoCompareStage({ left, right, evidence, verticalSplit }, ref) {
  const isPresent = useIsPresent();
  const first = useComparisonVideo(left);
  const second = useComparisonVideo(right);
  const [playing, setPlaying] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [leftTime, setLeftTime] = useState(0);
  const [rightTime, setRightTime] = useState(0);
  const [offsetDisplay, setOffsetDisplay] = useState(0);
  const [audio, setAudio] = useState<"left" | "right" | "none">("none");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preparing, setPreparing] = useState(false);

  const offset = useRef(0);
  const starting = useRef(false);
  const operation = useRef(0);
  const pendingPlay = useRef<AbortController | null>(null);
  const wantsPlayback = useRef(false);
  const active = useRef(isPresent);
  active.current = isPresent;

  function pause() {
    operation.current++;
    wantsPlayback.current = false;
    pendingPlay.current?.abort();
    first.ref.current?.pause();
    second.ref.current?.pause();
    first.playback.current?.paused();
    second.playback.current?.paused();
    setPlaying(false);
  }

  useEffect(() => {
    offset.current = 0;
    setOffsetDisplay(0);
    setLeftTime(0);
    setRightTime(0);
    setCompleted(false);
    setError("");
    setNotice("");
    setPlaying(false);
  }, [left.primary, right.primary]);

  useEffect(() => {
    if (first.ref.current) first.ref.current.muted = audio !== "left";
    if (second.ref.current) second.ref.current.muted = audio !== "right";
  }, [audio]);

  useEffect(() => {
    if (first.error || second.error) pause();
  }, [first.error, second.error]);

  useEffect(() => {
    if (!isPresent) {
      pause();
      first.playback.current?.suspend();
      second.playback.current?.suspend();
    }
    const visibility = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      pendingPlay.current?.abort();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [isPresent]);

  async function togglePlay() {
    if (starting.current || !isPresent || !first.ready || !second.ready) return;
    if (playing) {
      pause();
      return;
    }
    starting.current = true;
    setPreparing(true);
    const request = ++operation.current;
    const controller = new AbortController();
    pendingPlay.current = controller;
    setError("");
    setNotice("");
    try {
      const durations = [first, second].map((p) => comparisonDuration(p.ref.current, p.duration));
      if (
        completed ||
        [first, second].some((player, idx) => {
          const el = player.ref.current!;
          return el.ended || (durations[idx] > 0 && el.currentTime >= durations[idx] - 0.01);
        })
      ) {
        let leftStart = Math.max(0, -offset.current);
        let rightStart = Math.max(0, offset.current);
        if (leftStart >= durations[0] - 0.01 || rightStart >= durations[1] - 0.01) {
          offset.current = 0;
          setOffsetDisplay(0);
          leftStart = 0;
          rightStart = 0;
        }
        first.playback.current!.loadFrame(leftStart);
        second.playback.current!.loadFrame(rightStart);
        setLeftTime(leftStart);
        setRightTime(rightStart);
        setCompleted(false);
      }
      for (const player of [first, second]) {
        const el = player.ref.current!;
        if (el.readyState < 3 || el.seeking) {
          if (player.playback.current!.changingSource) player.playback.current!.loadFrame();
          else player.playback.current!.loadFrame(el.currentTime);
        }
      }
      if ([first, second].some((p) => p.ref.current!.readyState < 3 || p.ref.current!.seeking)) {
        await Promise.all([
          waitForComparisonFrame(first.ref.current!, controller.signal),
          waitForComparisonFrame(second.ref.current!, controller.signal),
        ]);
      }
      if (request !== operation.current || !active.current) return;
      wantsPlayback.current = true;
      await Promise.all([first.playback.current!.play(), second.playback.current!.play()]);
      if (request !== operation.current || !active.current) {
        first.ref.current?.pause();
        second.ref.current?.pause();
        return;
      }
      setPlaying(true);
    } catch (failure) {
      pause();
      if (failure instanceof Error && failure.name === "NotAllowedError") {
        setNotice("视频已准备，请再点按播放");
      } else if (!(failure instanceof Error && failure.name === "AbortError")) {
        setError(failure instanceof Error ? failure.message : String(failure));
      }
    } finally {
      if (pendingPlay.current === controller) pendingPlay.current = null;
      starting.current = false;
      setPreparing(false);
    }
  }

  function seek(targetLeft: number, targetRight = targetLeft + offset.current) {
    pause();
    setCompleted(false);
    const durA = Math.max(0, comparisonDuration(first.ref.current, first.duration) - 0.001);
    const durB = Math.max(0, comparisonDuration(second.ref.current, second.duration) - 0.001);
    const clampedA = Math.max(0, Math.min(durA, targetLeft));
    const clampedB = Math.max(0, Math.min(durB, targetRight));
    offset.current = clampedB - clampedA;
    setOffsetDisplay(offset.current);
    first.playback.current?.loadFrame(clampedA);
    second.playback.current?.loadFrame(clampedB);
    setLeftTime(clampedA);
    setRightTime(clampedB);
  }

  function stepFrame(direction: -1 | 1) {
    if (!first.ready || !second.ready) return;
    const step = 1 / Math.max(1, Math.min(120, first.fps || 30));
    seek(leftTime + direction * step);
  }

  useImperativeHandle(ref, () => ({
    pause,
    togglePlay: () => {
      void togglePlay();
    },
    stepFrame,
  }));

  function updateTime() {
    const a = first.ref.current!;
    const b = second.ref.current!;
    setLeftTime(a.currentTime);
    setRightTime(b.currentTime);
    if (
      !playing ||
      a.seeking ||
      b.seeking ||
      first.playback.current?.changingSource ||
      second.playback.current?.changingSource
    ) {
      return;
    }
    const target = Math.max(0, Math.min(second.duration - 0.001, a.currentTime + offset.current));
    if (Math.abs(b.currentTime - target) > 0.3) {
      b.currentTime = target;
      second.playback.current?.seeking();
    }
  }

  const samples = evidence?.samples || [];
  const reversed = evidence?.left === right.id;
  const failed = error || first.error || second.error;
  const blocked = !isPresent || !first.ready || !second.ready || !!failed;

  const renderPane = (
    asset: CatalogAsset,
    player: ReturnType<typeof useComparisonVideo>,
    side: "left" | "right",
    curTime: number,
  ) => (
    <section className="cs-video-pane" aria-label={`视频 ${side === "left" ? "A" : "B"}：${asset.name}`}>
      <div className="cs-video-frame">
        <video
          ref={player.ref}
          playsInline
          preload="none"
          poster={buildMediaUrl(asset.primary, "thumb", asset.rotation, asset.cover?.revision)}
          onTimeUpdate={side === "left" ? updateTime : undefined}
          onPlay={() => player.playback.current?.played()}
          onPause={() => player.playback.current?.paused()}
          onSeeking={() => player.playback.current?.seeking()}
          onSeeked={() => player.playback.current?.settled()}
          onLoadedData={() => player.playback.current?.settled()}
          onWaiting={() => {
            if (!wantsPlayback.current) return;
            const other = side === "left" ? second : first;
            other.ref.current?.pause();
            other.playback.current?.paused();
          }}
          onCanPlay={() => {
            if (!wantsPlayback.current) return;
            for (const target of [first, second]) {
              if (target.ref.current?.paused) {
                void target.playback.current?.play().catch((failure) => {
                  pause();
                  setError(String(failure));
                });
              }
            }
          }}
          onEnded={() => {
            setCompleted(true);
            pause();
          }}
          onError={() => {
            if (!player.playback.current?.handleMediaError()) {
              player.setError("视频加载失败");
            }
          }}
        />
        <span className={`cs-corner-tag ${side === "left" ? "is-a" : "is-b"}`} aria-hidden="true">
          {side === "left" ? "A" : "B"}
        </span>
        <div className="cs-video-pane-overlay">
          <span className="cs-video-pane-clock">
            {formatDurationClock(curTime)} / {formatDurationClock(player.duration)}
          </span>
          {player.mode === "compatibility" ? (
            <span className="cs-video-compat-badge">兼容模式</span>
          ) : (
            <button
              type="button"
              className="cs-video-compat-btn"
              title={`切换${side === "left" ? "A" : "B"}为兼容转码播放`}
              onClick={() => player.playback.current?.useCompatibility()}
            >
              <CompatibilityPlaybackGlyph size={13} />
              <span>兼容</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );

  return (
    <div className="cs-video-shell">
      <div className={`cs-video-panes ${verticalSplit ? "is-vertical" : ""}`}>
        {renderPane(left, first, "left", leftTime)}
        {renderPane(right, second, "right", rightTime)}
      </div>

      {/* Synchronized Transport Bar */}
      <div className="cs-video-transport">
        <div className="cs-video-transport-row">
          <div className="cs-video-play-group">
            <button
              type="button"
              className="cs-transport-btn is-primary"
              disabled={blocked || preparing}
              title={playing ? "暂停（Space）" : "同时播放（Space）"}
              onClick={() => void togglePlay()}
            >
              {preparing ? (
                <LoaderCircle size={15} className="spin" />
              ) : playing ? (
                <Pause size={15} />
              ) : (
                <Play size={15} />
              )}
              <span>{preparing ? "准备中" : playing ? "暂停" : completed ? "重播" : "播放"}</span>
            </button>
            <button
              type="button"
              className="cs-transport-icon"
              disabled={blocked}
              title="上一帧（,）"
              aria-label="上一帧"
              onClick={() => stepFrame(-1)}
            >
              <StepBack size={15} />
            </button>
            <button
              type="button"
              className="cs-transport-icon"
              disabled={blocked}
              title="下一帧（.）"
              aria-label="下一帧"
              onClick={() => stepFrame(1)}
            >
              <StepForward size={15} />
            </button>
          </div>

          <div className="cs-video-scrubber">
            <input
              type="range"
              min="0"
              max={Math.max(0, first.duration - 0.001)}
              step="0.01"
              value={leftTime}
              aria-label="联动视频进度"
              disabled={blocked}
              onChange={(event) => seek(Number(event.target.value))}
            />
          </div>

          <div className="cs-video-right-controls">
            {Math.abs(offsetDisplay) >= 0.05 && (
              <button
                type="button"
                className="cs-offset-pill"
                title="点击重置时间偏移"
                onClick={() => seek(leftTime, leftTime)}
              >
                B {offsetDisplay > 0 ? "+" : ""}
                {offsetDisplay.toFixed(1)}s
              </button>
            )}
            <div className="cs-audio-segmented" role="group" aria-label="声道选择">
              {([
                ["left", "A 声"],
                ["right", "B 声"],
                ["none", "静音"],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={audio === key}
                  onClick={() => setAudio(key)}
                >
                  {key === "none" ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {(notice || failed || (!first.ready || !second.ready)) && (
          <div className="cs-video-status-row">
            {!first.ready || !second.ready ? (
              !failed && (
                <span className="cs-video-status-note">
                  <LoaderCircle size={13} className="spin" />
                  <span>正在准备双侧视频…</span>
                </span>
              )
            ) : null}
            {notice && <span className="cs-video-status-note" role="status">{notice}</span>}
            {failed && (
              <div className="cs-video-error" role="alert">
                <span>{failed}</span>
                <button
                  type="button"
                  onClick={() => {
                    pause();
                    setError("");
                    first.setError("");
                    second.setError("");
                    void Promise.all([
                      first.playback.current?.retry(),
                      second.playback.current?.retry(),
                    ]).catch((failure) => setError(String(failure)));
                  }}
                >
                  <RefreshCw size={12} />
                  <span>重试</span>
                </button>
              </div>
            )}
          </div>
        )}

        {!!samples.length && (
          <div className="cs-video-samples" role="region" aria-label="匹配画面">
            <span className="cs-video-samples-label">匹配画面 · 点击定位</span>
            <div className="cs-video-samples-strip">
              {samples.map((sample, index) => {
                const a = reversed ? sample.right : sample.left;
                const b = reversed ? sample.left : sample.right;
                return (
                  <button
                    key={index}
                    type="button"
                    disabled={blocked}
                    onClick={() => seek(a, b)}
                  >
                    <div className="cs-sample-thumbs">
                      <img
                        loading="lazy"
                        src={buildFramePreviewUrl(left.id, left.primary, left.primary, a, left.rotation)}
                        alt=""
                      />
                      <img
                        loading="lazy"
                        src={buildFramePreviewUrl(right.id, right.primary, right.primary, b, right.rotation)}
                        alt=""
                      />
                    </div>
                    <span>
                      {formatDurationClock(a)} / {formatDurationClock(b)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
