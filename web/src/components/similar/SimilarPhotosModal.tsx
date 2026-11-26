import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Columns2,
  Copy,
  Layers3,
  LoaderCircle,
  Maximize2,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import {
  buildMediaUrl,
  formatByteSize,
  formatCaptureTimeDelta,
  orientedDimensions,
  requestJson,
} from "../../core/client";
import { useIsPresent, useSlidingIndicator } from "../../core/motion";
import { usePageScrollLock } from "../../core/photo-view";
import type {
  AssetSimilarPage,
  CandidatePair,
  CatalogAsset,
  ComparisonQueueItem,
  SimilarityScoreRange,
} from "../../core/types";
import { CurrentAlbumContext } from "../AssetAlbumBadges";
import { LiveRingsIcon } from "../Icons";
import { SimilarityScoreFilter } from "../SimilarityScoreFilter";
import { canonicalPairKey } from "./types";

function SimilarPhotoSection({
  asset,
  source,
  active,
  album,
  outsideAlbums,
  refreshSeq,
  busyPairKeys,
  onCountsLoaded,
  onOpenAsset,
  onCompareQueue,
  onMergePair,
  onDismissPair,
}: {
  asset: CatalogAsset;
  source: "dhash" | "dino";
  active: boolean;
  album: string;
  outsideAlbums: boolean;
  refreshSeq: number;
  busyPairKeys: Set<string>;
  onCountsLoaded: (counts: Record<"dhash" | "dino", number>) => void;
  onOpenAsset: (target: CatalogAsset, group: CatalogAsset[]) => void;
  onCompareQueue: (queue: ComparisonQueueItem[], startIndex: number) => void;
  onMergePair: (left: CatalogAsset, right: CatalogAsset) => void;
  onDismissPair: (pair: CandidatePair) => Promise<void>;
}) {
  const isPresent = useIsPresent();
  const video = asset.kind === "video";
  const mediaName = video ? "视频" : "照片";
  const [scoreRange, setScoreRange] = useState<SimilarityScoreRange>([0.7, 1]);
  const scope = `${asset.id}:${asset.primary}:${source}:${album}:${outsideAlbums}:${refreshSeq}:${scoreRange.join(":")}`;
  const [page, setPage] = useState<(AssetSimilarPage & { scope: string }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestRef = useRef<AbortController | null>(null);
  const stale = page?.scope !== scope;
  const onCountsRef = useRef(onCountsLoaded);
  onCountsRef.current = onCountsLoaded;

  async function fetchPage(cursor = "") {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setError("");
    const query = new URLSearchParams({ source, limit: "24" });
    if (outsideAlbums) query.set("outsideAlbums", "true");
    if (album) query.set("album", album);
    if (cursor) query.set("cursor", cursor);
    if (source === "dino") {
      query.set("minScore", String(scoreRange[0]));
      query.set("maxScore", String(scoreRange[1]));
    }
    try {
      const result = await requestJson<AssetSimilarPage>(
        `assets/${asset.id}/similar?${query}`,
        undefined,
        undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.counts) onCountsRef.current(result.counts);
      setPage((previous) => {
        if (!cursor || previous?.scope !== scope) return { ...result, scope };
        const seen = new Set(
          previous.items.map((pair) => (pair.left === asset.id ? pair.right : pair.left)),
        );
        return {
          ...result,
          scope,
          items: [
            ...previous.items,
            ...result.items.filter(
              (pair) => !seen.has(pair.left === asset.id ? pair.right : pair.left),
            ),
          ],
          assets: { ...previous.assets, ...result.assets },
        };
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    if (!active) {
      setLoading(false);
      return;
    }
    if (page?.scope !== scope) void fetchPage();
    return () => requestRef.current?.abort();
  }, [active, asset.id, asset.primary, source, album, outsideAlbums, refreshSeq, scoreRange]);

  const dinoState = page?.index?.state;
  const indexNote =
    source !== "dino" && !video
      ? ""
      : dinoState === "disabled"
        ? "智能推荐已暂停"
        : dinoState === "unavailable"
          ? "智能推荐暂不可用"
          : dinoState && dinoState !== "idle"
            ? "智能推荐索引更新中，可刷新查看新结果"
            : "";

  const entries = useMemo(
    () =>
      (page?.items || []).flatMap((pair) => {
        const target = page?.assets[pair.left === asset.id ? pair.right : pair.left];
        return target
          ? [{ pair, target, key: canonicalPairKey(asset.id, target.id) }]
          : [];
      }),
    [page, asset.id],
  );

  const similarGroup = useMemo(() => entries.map((e) => e.target), [entries]);
  const compareQueue: ComparisonQueueItem[] = useMemo(
    () => entries.map(({ target, pair }) => ({ left: asset, right: target, evidence: pair })),
    [entries, asset],
  );

  return (
    <section
      className="asset-similar-section"
      role="tabpanel"
      id={`asset-similar-panel-${source}`}
      aria-labelledby={`asset-similar-tab-${source}`}
      hidden={!active}
      aria-busy={loading}
    >
      <header>
        <p className="asset-similar-method">
          {source === "dhash"
            ? video
              ? "dHash · 多帧时序"
              : "dHash · 图像指纹"
            : video
              ? "DINO · 多帧视觉特征"
              : "DINO · 视觉特征"}
        </p>
        {!stale && (
          <span className="asset-similar-count">
            {page.total} {video ? "条" : "张"}
          </span>
        )}
      </header>

      {source === "dino" && (
        <SimilarityScoreFilter
          range={scoreRange}
          disabled={!isPresent}
          onChange={setScoreRange}
        />
      )}

      {indexNote && !stale && <p className="asset-similar-status">{indexNote}</p>}
      {loading && (
        <p className="loading-inline" role="status">
          <LoaderCircle size={16} className="spin" />
          正在查找相似{mediaName}
        </p>
      )}
      {error && (
        <div className="asset-similar-error" role="alert">
          <span>{error}</span>
          <button
            className="btn"
            type="button"
            disabled={loading || !isPresent}
            onClick={() => void fetchPage(stale ? "" : page?.next)}
          >
            重试
          </button>
        </div>
      )}

      {page && (
        <div className={`asm-grid ${stale ? "is-stale" : ""}`}>
          {entries.map(({ pair, target, key }, idx) => {
            const dims = orientedDimensions(target);
            const delta = formatCaptureTimeDelta(asset.capturedAt, target.capturedAt);
            const busy = busyPairKeys.has(key);
            const locked = stale || !isPresent || busy || !!target.deletionPending;

            return (
              <article className={`asm-card ${busy ? "is-busy" : ""}`} key={target.id}>
                <div className="asm-thumb-wrap">
                  <button
                    type="button"
                    className="asm-thumb-hit"
                    disabled={locked}
                    aria-label={`与 ${target.name} 对比`}
                    onClick={() => onCompareQueue(compareQueue, idx)}
                  >
                    <img
                      src={buildMediaUrl(target.primary, "thumb", target.rotation, target.cover?.revision)}
                      alt={target.name}
                      loading="lazy"
                    />
                  </button>
                  <span className="asm-score-pill">
                    {video
                      ? `匹配 ${((pair.coverage || 0) * 100).toFixed(0)}%`
                      : source === "dhash"
                        ? `距离 ${pair.distance}`
                        : `${(100 * Math.min(1, pair.score || 0)).toFixed(1)}%`}
                  </span>
                  {target.kind === "live" && (
                    <span className="asm-kind-pill" title="实况照片">
                      <LiveRingsIcon size={11} />
                    </span>
                  )}
                  <button
                    type="button"
                    className="asm-open-btn"
                    title={`单独查看 ${target.name}`}
                    aria-label={`单独查看 ${target.name}`}
                    disabled={locked}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenAsset(target, similarGroup);
                    }}
                  >
                    <Maximize2 size={12} />
                  </button>
                </div>

                <div className="asm-card-meta">
                  <strong title={target.name}>{target.name}</strong>
                  <small>
                    {dims.width}×{dims.height} · {formatByteSize(target.size)}
                    {delta.shortLabel ? ` · ${delta.shortLabel}` : ""}
                  </small>
                </div>

                <div className="asm-card-actions">
                  <button
                    type="button"
                    className="asm-act-btn is-primary"
                    disabled={locked}
                    onClick={() => onCompareQueue(compareQueue, idx)}
                  >
                    <Columns2 size={13} />
                    <span>对比</span>
                  </button>
                  <button
                    type="button"
                    className="asm-act-btn"
                    disabled={locked}
                    title="归并为主版本"
                    aria-label={`将 ${target.name} 归并`}
                    onClick={() => onMergePair(asset, target)}
                  >
                    <Layers3 size={13} />
                    <span>归并</span>
                  </button>
                  <button
                    type="button"
                    className="asm-act-btn"
                    disabled={stale || !isPresent || busy}
                    title="确认不同"
                    aria-label={`确认 ${target.name} 与当前项不同`}
                    onClick={() => void onDismissPair(pair)}
                  >
                    {busy ? <LoaderCircle size={13} className="spin" /> : <X size={13} />}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {!stale && !loading && !error && !page.items.length && (
        <p className="asset-similar-empty">
          {source === "dino" && (scoreRange[0] > 0.7 || scoreRange[1] < 1)
            ? `未找到符合相似度范围的${mediaName}`
            : outsideAlbums
              ? `未找到所在相片集之外的相似${mediaName}`
              : `未找到相似${mediaName}`}
        </p>
      )}

      {!stale && page.next && !error && (
        <button
          className="btn asset-similar-more"
          type="button"
          disabled={loading || !isPresent}
          onClick={() => void fetchPage(page.next)}
        >
          {loading ? "正在加载" : "加载更多"}
        </button>
      )}
    </section>
  );
}

export function SimilarPhotosModal({
  asset,
  currentAlbumId,
  initialSource = "dhash",
  covered = false,
  refreshToken = 0,
  busyPairKeys,
  onClose,
  onOpenAsset,
  onCompareQueue,
  onMergePair,
  onDismissPair,
}: {
  asset: CatalogAsset;
  currentAlbumId?: string;
  initialSource?: "dhash" | "dino";
  covered?: boolean;
  refreshToken?: number;
  busyPairKeys: Set<string>;
  onClose: () => void;
  onOpenAsset: (target: CatalogAsset, group: CatalogAsset[]) => void;
  onCompareQueue: (queue: ComparisonQueueItem[], startIndex: number) => void;
  onMergePair: (left: CatalogAsset, right: CatalogAsset) => void;
  onDismissPair: (pair: CandidatePair) => Promise<void>;
}) {
  const isPresent = useIsPresent();
  const video = asset.kind === "video";
  const mediaName = video ? "视频" : "照片";
  const rootRef = useRef<HTMLElement>(null);
  const [source, setSource] = useState(initialSource);
  const tabsIndicator = useSlidingIndicator(source, '[aria-selected="true"]');
  const [outsideAlbums, setOutsideAlbums] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [counts, setCounts] = useState<Record<"dhash" | "dino", number> | undefined>(
    asset.similarCounts,
  );

  const currentAlbum = asset.albums?.find((item) => item.id === currentAlbumId);
  const albums = asset.albums || [];
  const filterAlbums = currentAlbum ? [currentAlbum] : albums;
  const filterLabel = currentAlbum
    ? `排除「${currentAlbum.name}」内${mediaName}`
    : `排除同相片集${mediaName}`;

  const effectiveRefreshSeq = localRefresh + refreshToken;

  usePageScrollLock();

  useEffect(() => {
    setCounts(asset.similarCounts);
  }, [asset.id, asset.similarCounts?.dhash, asset.similarCounts?.dino]);

  useEffect(() => {
    const previous = document.activeElement;
    const root = rootRef.current;
    return () => {
      if (
        (document.activeElement === document.body || root?.contains(document.activeElement)) &&
        previous instanceof HTMLElement &&
        previous.isConnected
      ) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    if (!covered) rootRef.current?.focus({ preventScroll: true });
  }, [covered]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        !isPresent ||
        covered ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  return createPortal(
    <CurrentAlbumContext value="">
      <div
        className="modal-scrim asset-similar-scrim"
        inert={!isPresent || covered}
        aria-hidden={!isPresent || covered || undefined}
        onClick={onClose}
      >
        <section
          className="modal-card asset-similar-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="asset-similar-title"
          ref={rootRef}
          tabIndex={-1}
          onClick={(event) => event.stopPropagation()}
        >
          <header className="modal-header">
            <h2 id="asset-similar-title">
              <Sparkles size={18} />
              相似{mediaName}
            </h2>
            <div className="asset-similar-header-actions">
              <button
                className="icon-btn"
                type="button"
                title={`刷新相似${mediaName}`}
                aria-label={`刷新相似${mediaName}`}
                onClick={() => setLocalRefresh((value) => value + 1)}
              >
                <RefreshCw size={17} />
              </button>
              <button
                className="icon-btn"
                type="button"
                aria-label={`关闭相似${mediaName}`}
                onClick={onClose}
              >
                <X size={19} />
              </button>
            </div>
          </header>

          <div className="asset-similar-reference">
            <img
              src={buildMediaUrl(asset.primary, "thumb", asset.rotation, asset.cover?.revision)}
              alt=""
            />
            <div>
              <strong>{asset.name}</strong>
              <span title={albums.map((item) => item.name).join("、")}>
                {albums.length ? albums.map((item) => item.name).join("、") : "不属于任何相片集"}
              </span>
            </div>
            <label className="asset-similar-filter" title={filterLabel}>
              <span>{filterLabel}</span>
              <input
                type="checkbox"
                role="switch"
                checked={outsideAlbums}
                disabled={!filterAlbums.length}
                onChange={(event) => setOutsideAlbums(event.target.checked)}
              />
              <span className="asset-similar-switch" aria-hidden="true" />
            </label>
          </div>

          <div
            className="similar-tabs asset-similar-tabs motion-tabs"
            role="tablist"
            aria-label="相似类型"
            ref={tabsIndicator.ref}
            style={tabsIndicator.style}
          >
            {(["dhash", "dino"] as const).map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                id={`asset-similar-tab-${item}`}
                aria-controls={`asset-similar-panel-${item}`}
                aria-selected={source === item}
                className={source === item ? "active" : ""}
                onClick={() => setSource(item)}
              >
                {item === "dhash" ? <Copy size={15} /> : <Sparkles size={15} />}
                <span>{item === "dhash" ? "算法判定" : "智能推荐"}</span>
                {counts && (
                  <small className="similar-count">{counts[item].toLocaleString("zh-CN")}</small>
                )}
              </button>
            ))}
          </div>

          <div className="modal-body asset-similar-results">
            {(["dhash", "dino"] as const).map((item) => (
              <SimilarPhotoSection
                key={item}
                asset={asset}
                source={item}
                active={source === item}
                album={currentAlbum?.id || ""}
                outsideAlbums={outsideAlbums}
                refreshSeq={effectiveRefreshSeq}
                busyPairKeys={busyPairKeys}
                onCountsLoaded={setCounts}
                onOpenAsset={onOpenAsset}
                onCompareQueue={onCompareQueue}
                onMergePair={onMergePair}
                onDismissPair={async (pair) => {
                  await onDismissPair(pair);
                  setLocalRefresh((v) => v + 1);
                }}
              />
            ))}
          </div>
        </section>
      </div>
    </CurrentAlbumContext>,
    document.body,
  );
}
