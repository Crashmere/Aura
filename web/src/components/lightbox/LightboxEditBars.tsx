import { Film } from "lucide-react";
import { normalizeQuarterAngle } from "../../core/client";
import type { CoverStripState } from "../../core/cover-strip";
import type { CatalogAsset } from "../../core/types";
import { CollapsibleRegion, MotionPresence } from "../../core/motion";
import { FrameTimelineStrip } from "./CoverFrameStrip";
import type { FramePlayheadState } from "../StagePlayer";

/** Darkroom-themed rotation confirmation bar and Live/video cover frame editor. */
export function LightboxEditBars({
  effectiveAsset,
  hasRotationChange,
  rotationDelta,
  savingRotation,
  coverPickerOpen,
  frameState,
  savingCover,
  stripState,
  onCancelRotation,
  onSaveRotation,
  onCloseCoverPicker,
  onCommitCover,
  onSeekCoverFrame,
}: {
  effectiveAsset: CatalogAsset;
  hasRotationChange: boolean;
  rotationDelta: number;
  savingRotation: boolean;
  coverPickerOpen: boolean;
  frameState: FramePlayheadState;
  savingCover: boolean;
  stripState: CoverStripState;
  onCancelRotation: () => void;
  onSaveRotation: () => void;
  onCloseCoverPicker: () => void;
  onCommitCover: (timeVal: number | null) => void;
  onSeekCoverFrame: (timeSeconds: number) => void;
}) {
  return (
    <>
      <CollapsibleRegion open={hasRotationChange && !coverPickerOpen} className="lightbox-bar-reveal">
        <MotionPresence present={hasRotationChange && !coverPickerOpen} variant="panel" exitMs={220}>
          {hasRotationChange && !coverPickerOpen && (
            <div className="lightbox-action-bar" role="region" aria-label="保存旋转方向">
              <span>
                已旋转{" "}
                {normalizeQuarterAngle((effectiveAsset.rotation || 0) + rotationDelta)}°
                （无损浏览方向标记，不重编码原件）
              </span>
              <div className="action-bar-buttons">
                <button
                  type="button"
                  className="darkroom-btn"
                  disabled={savingRotation}
                  onClick={onCancelRotation}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="darkroom-btn darkroom-btn-primary"
                  disabled={savingRotation}
                  onClick={onSaveRotation}
                >
                  {savingRotation ? "正在保存…" : "保存方向"}
                </button>
              </div>
            </div>
          )}
        </MotionPresence>
      </CollapsibleRegion>

      <CollapsibleRegion open={coverPickerOpen} className="lightbox-bar-reveal">
        <MotionPresence present={coverPickerOpen} variant="panel" exitMs={220}>
          {coverPickerOpen && (
            <div className="lightbox-cover-editor" role="region" aria-label="选择封面帧">
              <div className="cover-editor-head">
                <div className="cover-editor-status">
                  <Film size={16} />
                  <strong>
                    {effectiveAsset.kind === "live"
                      ? "选择实况照片主画面"
                      : "选择视频封面帧"}
                  </strong>
                  <small>
                    当前时刻 {frameState.time.toFixed(2)} 秒
                    <span className="desktop-only-hint"> · 可用 , / . 键逐帧微调</span>
                  </small>
                </div>
                <div className="cover-editor-actions">
                  {effectiveAsset.cover && (
                    <button
                      type="button"
                      className="darkroom-btn"
                      disabled={savingCover}
                      onClick={() => onCommitCover(null)}
                    >
                      还原默认
                    </button>
                  )}
                  <button
                    type="button"
                    className="darkroom-btn"
                    disabled={savingCover}
                    onClick={onCloseCoverPicker}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="darkroom-btn darkroom-btn-primary"
                    disabled={savingCover || !frameState.duration}
                    onClick={() => onCommitCover(frameState.time)}
                  >
                    {savingCover
                      ? "正在生成封面…"
                      : effectiveAsset.kind === "live"
                        ? "设为主画面"
                        : "设为封面"}
                  </button>
                </div>
              </div>
              <FrameTimelineStrip
                key={`${effectiveAsset.primary}:${effectiveAsset.motion || ""}`}
                asset={effectiveAsset}
                time={frameState.time}
                duration={frameState.duration}
                locked={savingCover}
                stripState={stripState}
                onSeek={onSeekCoverFrame}
              />
            </div>
          )}
        </MotionPresence>
      </CollapsibleRegion>
    </>
  );
}
