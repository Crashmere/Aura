import { useState } from "react";
import {
  Check,
  Columns2,
  Image as ImageIcon,
  Images,
  Layers3,
  LoaderCircle,
  Maximize2,
  X,
} from "lucide-react";
import {
  buildMediaUrl,
  fileExtensionLabel,
  formatByteSize,
  formatCaptureTimeDelta,
  formatDurationClock,
  formatShortCaptureTime,
  orientedDimensions,
} from "../../core/client";
import type { CandidatePair, CatalogAsset } from "../../core/types";
import { ActionButton, LiveRingsIcon } from "../Icons";
import { formatEvidenceBadge } from "./types";

function CompactAlbumPills({ asset }: { asset: CatalogAsset }) {
  const albums = asset.albums || [];
  if (!albums.length) return null;
  const shown = albums[0];
  const rest = albums.length - 1;
  return (
    <span
      className="sc-albums"
      title={albums.map((a) => a.name).join("、")}
    >
      <span className="sc-album-pill">
        <Images size={10} aria-hidden="true" />
        <span>{shown.name}</span>
      </span>
      {rest > 0 && <span className="sc-album-more">+{rest}</span>}
    </span>
  );
}

function CardPhotoPane({
  asset,
  side,
  disabled,
  onOpenCompare,
  onOpenSingle,
}: {
  asset: CatalogAsset;
  side: "left" | "right";
  disabled: boolean;
  onOpenCompare: () => void;
  onOpenSingle: () => void;
}) {
  const [broken, setBroken] = useState(false);
  const thumbUrl = buildMediaUrl(asset.primary, "thumb", asset.rotation, asset.cover?.revision);

  return (
    <div className="sc-pane">
      <button
        type="button"
        className="sc-pane-hit"
        disabled={disabled}
        aria-label={`进入对比：${asset.name}`}
        onClick={onOpenCompare}
      >
        {!broken ? (
          <img
            src={thumbUrl}
            alt={asset.name}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setBroken(true)}
          />
        ) : (
          <span className="sc-pane-broken">
            <ImageIcon size={20} />
          </span>
        )}
      </button>

      <div className="sc-pane-top">
        <span className={`similar-side-pill ${side === "left" ? "is-a" : "is-b"}`}>
          {side === "left" ? "A" : "B"}
        </span>
        {asset.kind === "live" && (
          <span className="sc-badge" title="实况照片">
            <LiveRingsIcon size={11} />
          </span>
        )}
        {(asset.imageVersions > 1 || asset.grouping === "manual") && !asset.deletionPending && (
          <span className="sc-badge">
            <Layers3 size={10} />
            <span>{asset.grouping === "manual" ? asset.variants : asset.imageVersions}</span>
          </span>
        )}
        {asset.kind === "video" && !!asset.duration && (
          <span className="sc-badge is-mono">{formatDurationClock(asset.duration)}</span>
        )}
      </div>

      <button
        type="button"
        className="sc-pane-expand"
        disabled={disabled}
        title={`单独查看 ${asset.name}`}
        aria-label={`单独查看 ${asset.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onOpenSingle();
        }}
      >
        <Maximize2 size={12} />
      </button>

      <div className="sc-pane-bottom">
        <CompactAlbumPills asset={asset} />
      </div>
    </div>
  );
}

export function SimilarPairCard({
  pair,
  left,
  right,
  isVideo,
  selected,
  selecting,
  busy,
  disabled,
  onToggleSelect,
  onCompare,
  onMerge,
  onDismiss,
  onOpenSingle,
}: {
  pair: CandidatePair;
  left: CatalogAsset;
  right: CatalogAsset;
  isVideo: boolean;
  selected: boolean;
  selecting: boolean;
  busy: boolean;
  disabled: boolean;
  onToggleSelect: () => void;
  onCompare: () => void;
  onMerge: () => void;
  onDismiss: () => void;
  onOpenSingle: (asset: CatalogAsset) => void;
}) {
  const leftDims = orientedDimensions(left);
  const rightDims = orientedDimensions(right);
  const leftPx = leftDims.width * leftDims.height;
  const rightPx = rightDims.width * rightDims.height;
  const delta = formatCaptureTimeDelta(left.capturedAt, right.capturedAt);
  const evidence = formatEvidenceBadge(pair, isVideo);
  const locked = disabled || busy || !!left.deletionPending || !!right.deletionPending;

  const renderSpecCol = (asset: CatalogAsset, side: "left" | "right") => {
    const dims = side === "left" ? leftDims : rightDims;
    const higherRes = side === "left" ? leftPx > rightPx : rightPx > leftPx;
    const largerSize = side === "left" ? left.size > right.size : right.size > left.size;
    const earlier =
      (side === "left" && delta.order === -1) || (side === "right" && delta.order === 1);
    const ext = fileExtensionLabel(asset.name);

    return (
      <div className="sc-spec-col">
        <div className="sc-spec-name">
          <strong title={asset.name}>{asset.name}</strong>
          {ext && <span className="sc-ext">{ext}</span>}
        </div>
        <div className="sc-spec-metrics">
          <span className={higherRes ? "is-adv" : ""}>
            {dims.width}×{dims.height}
          </span>
          <span className={largerSize ? "is-adv" : ""}>
            {formatByteSize(asset.size)}
          </span>
        </div>
        <small className={`sc-spec-time ${earlier ? "is-earlier" : ""}`}>
          {formatShortCaptureTime(asset.capturedAt)}
        </small>
      </div>
    );
  };

  return (
    <article
      className={`sc-card ${selected ? "is-selected" : ""} ${selecting ? "is-selecting" : ""} ${busy ? "is-busy" : ""}`}
      aria-busy={busy}
    >
      <header className="sc-card-head">
        <div className="sc-card-badges">
          {evidence && (
            <span className="sc-evidence-badge" title={evidence.detail}>
              {evidence.label}
              {evidence.detail ? ` · ${evidence.detail}` : ""}
            </span>
          )}
          {delta.shortLabel && (
            <span
              className={`sc-time-badge ${delta.isClose ? "is-close" : delta.isSameDay ? "is-same-day" : ""}`}
              title={delta.detailLabel}
            >
              {delta.shortLabel}
            </span>
          )}
        </div>

        <button
          type="button"
          className={`sc-select-check ${selected ? "is-checked" : ""}`}
          aria-pressed={selected}
          aria-label={selected ? "取消勾选此候选组" : "勾选此候选组"}
          disabled={disabled || busy}
          onClick={onToggleSelect}
        >
          <Check size={12} aria-hidden="true" />
        </button>
      </header>

      <div
        className="sc-stage"
        onClick={selecting ? onToggleSelect : undefined}
      >
        <CardPhotoPane
          asset={left}
          side="left"
          disabled={locked}
          onOpenCompare={selecting ? onToggleSelect : onCompare}
          onOpenSingle={() => onOpenSingle(left)}
        />
        <CardPhotoPane
          asset={right}
          side="right"
          disabled={locked}
          onOpenCompare={selecting ? onToggleSelect : onCompare}
          onOpenSingle={() => onOpenSingle(right)}
        />
      </div>

      <div className="sc-specs">
        {renderSpecCol(left, "left")}
        {renderSpecCol(right, "right")}
      </div>

      <footer className="sc-actions">
        <ActionButton
          variant="primary"
          className="sc-btn-compare"
          disabled={locked}
          onClick={onCompare}
        >
          <Columns2 size={14} />
          <span>对比</span>
        </ActionButton>
        <ActionButton disabled={locked} onClick={onMerge}>
          <Layers3 size={14} />
          <span>归并</span>
        </ActionButton>
        <ActionButton
          className="sc-btn-dismiss"
          disabled={disabled || busy}
          onClick={onDismiss}
        >
          {busy ? <LoaderCircle size={13} className="spin" /> : <X size={14} />}
          <span>不同</span>
        </ActionButton>
      </footer>
    </article>
  );
}
