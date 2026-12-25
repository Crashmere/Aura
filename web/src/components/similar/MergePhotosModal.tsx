import { useEffect, useMemo, useState } from "react";
import { Check, Layers3, Sparkles, X } from "lucide-react";
import {
  buildMediaUrl,
  fileExtensionLabel,
  formatByteSize,
  formatCaptureTime,
  formatCaptureTimeDelta,
  orientedDimensions,
  pickRecommendedPrimary,
} from "../../core/client";
import { useIsPresent } from "../../core/motion";
import { usePageScrollLock } from "../../core/photo-view";
import type { CatalogAsset } from "../../core/types";
import { AssetAlbumBadges, CurrentAlbumContext } from "../AssetAlbumBadges";
import { LiveRingsIcon } from "../Icons";

export function MergePhotosModal({
  left,
  right,
  onClose,
  onMerge,
}: {
  left: CatalogAsset;
  right: CatalogAsset;
  onClose: () => void;
  onMerge: (primary: string) => Promise<void>;
}) {
  const isPresent = useIsPresent();
  usePageScrollLock(isPresent);
  const recommendation = useMemo(() => pickRecommendedPrimary(left, right), [left, right]);
  const [primary, setPrimary] = useState(
    recommendation.side === "right" ? right.primary : left.primary,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setPrimary(recommendation.side === "right" ? right.primary : left.primary);
  }, [left.id, right.id, left.primary, right.primary, recommendation.side]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isPresent && !busy && !e.isComposing && !e.defaultPrevented && e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isPresent, busy, onClose]);

  async function commitMerge() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onMerge(primary);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const delta = formatCaptureTimeDelta(left.capturedAt, right.capturedAt);
  const leftDims = orientedDimensions(left);
  const rightDims = orientedDimensions(right);
  const leftPx = leftDims.width * leftDims.height;
  const rightPx = rightDims.width * rightDims.height;

  const sides = [
    { side: "left" as const, tag: "A", asset: left, dims: leftDims, px: leftPx },
    { side: "right" as const, tag: "B", asset: right, dims: rightDims, px: rightPx },
  ];

  return (
    <CurrentAlbumContext value="">
      <div className="modal-scrim merge-scrim" onClick={() => { if (!busy) onClose(); }}>
        <section
          className="modal-card merge-photos-modal merge-photos-enhanced"
          role="dialog"
          aria-modal="true"
          aria-label="选择归并主版本"
          onClick={(e) => e.stopPropagation()}
        >
          <header className="modal-header">
            <h2>
              <Layers3 size={18} />
              <span>选择归并主版本</span>
            </h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="关闭归并"
              disabled={busy}
              onClick={onClose}
            >
              <X size={20} />
            </button>
          </header>

          <div className="modal-body">
            <div className="merge-summary-bar">
              <span>两个项目的全部原件和相片集归属均会保留。</span>
              {delta.detailLabel && <span className="merge-delta-pill">{delta.detailLabel}</span>}
            </div>

            <div className="merge-choices-v2">
              {sides.map(({ side, tag, asset, dims, px }) => {
                const selected = primary === asset.primary;
                const isRec = recommendation.side === side;
                const higherRes = side === "left" ? leftPx > rightPx : rightPx > leftPx;
                const largerSize = side === "left" ? left.size > right.size : right.size > left.size;
                const earlier =
                  (side === "left" && delta.order === -1) ||
                  (side === "right" && delta.order === 1);
                const ext = fileExtensionLabel(asset.name);

                return (
                  <button
                    key={asset.id}
                    type="button"
                    className={`merge-option-card ${selected ? "is-selected" : ""}`}
                    aria-pressed={selected}
                    disabled={busy}
                    onClick={() => setPrimary(asset.primary)}
                  >
                    <div className="merge-option-preview">
                      <img
                        src={buildMediaUrl(asset.primary, "thumb", asset.rotation, asset.cover?.revision)}
                        alt={asset.name}
                      />
                      <span className={`similar-side-pill ${side === "left" ? "is-a" : "is-b"}`}>
                        {tag}
                      </span>
                      {asset.kind === "live" && (
                        <span className="merge-kind-pill">
                          <LiveRingsIcon size={12} />
                          实况
                        </span>
                      )}
                      {isRec && (
                        <span className="merge-rec-pill">
                          <Sparkles size={11} />
                          推荐 · {recommendation.reason}
                        </span>
                      )}
                    </div>

                    <div className="merge-option-meta">
                      <div className="merge-option-title">
                        <strong title={asset.name}>{asset.name}</strong>
                        {ext && <span className="merge-ext-tag">{ext}</span>}
                      </div>

                      <div className="merge-option-specs">
                        <span className={higherRes ? "is-adv" : ""}>
                          {dims.width} × {dims.height}
                          {px > 0 ? ` (${(px / 1_000_000).toFixed(1)}MP)` : ""}
                        </span>
                        <span className={largerSize ? "is-adv" : ""}>
                          {formatByteSize(asset.size)}
                        </span>
                        {asset.variants > 1 && <span>含 {asset.variants} 份原件</span>}
                      </div>

                      <small className={`merge-option-time ${earlier ? "is-earlier" : ""}`}>
                        {formatCaptureTime(asset.capturedAt) || "未知时间"}
                      </small>

                      <AssetAlbumBadges asset={asset} />

                      <div className="merge-option-check">
                        {selected ? (
                          <>
                            <Check size={14} />
                            <span>保留为主版本</span>
                          </>
                        ) : (
                          <span>设为主版本</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {error && (
              <div className="inline-alert" role="alert">
                {error}
              </div>
            )}
          </div>

          <footer className="modal-footer">
            <button type="button" className="btn" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !!left.deletionPending || !!right.deletionPending}
              onClick={() => void commitMerge()}
            >
              {busy ? "正在归并…" : "归并，保留所选主版本"}
            </button>
          </footer>
        </section>
      </div>
    </CurrentAlbumContext>
  );
}
