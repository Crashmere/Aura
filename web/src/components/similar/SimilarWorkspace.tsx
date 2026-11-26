import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  History,
  Images,
  LoaderCircle,
  RotateCcw,
  Sparkles,
  Video,
  X,
} from "lucide-react";
import { MotionPresence, useSlidingIndicator } from "../../core/motion";
import type {
  CandidatePair,
  CatalogAsset,
  ComparisonQueueItem,
  DinoIndexStatus,
  SimilarAlbumRelation,
  SimilarSortMode,
  SimilarTimeRelation,
  SimilarityScoreRange,
} from "../../core/types";
import { CurrentAlbumContext } from "../AssetAlbumBadges";
import { ActionButton } from "../Icons";
import { SimilarityScoreFilter } from "../SimilarityScoreFilter";
import { SimilarPairCard } from "./SimilarPairCard";
import { canonicalPairKey, type SimilarQueryState } from "./types";

const SCORE_PRESETS: { label: string; range: SimilarityScoreRange }[] = [
  { label: "全部", range: [0.7, 1] },
  { label: "85%+", range: [0.85, 1] },
  { label: "92%+", range: [0.92, 1] },
  { label: "95%+", range: [0.95, 1] },
];

const TIME_RELATION_OPTIONS: [SimilarTimeRelation, string][] = [
  ["all", "全部时间"],
  ["close", "临近连拍 (≤5分)"],
  ["sameDay", "同日拍摄"],
  ["crossDay", "跨日拍摄"],
];

const ALBUM_RELATION_OPTIONS: [SimilarAlbumRelation, string][] = [
  ["all", "全部相片集"],
  ["outsideSameAlbum", "不在同相片集"],
  ["sameAlbum", "同一相片集"],
  ["unfiled", "含未归类项"],
];

const SORT_OPTIONS: [SimilarSortMode, string][] = [
  ["default", "默认排序"],
  ["timeDiffAsc", "时间差最小"],
  ["capturedDesc", "拍摄时间最新"],
];

export interface UndoDismissBatch {
  pairs: { left: string; right: string }[];
  count: number;
}

export function SimilarWorkspace({
  query,
  pairs,
  assetsMap,
  counts,
  total,
  resultsQuery,
  hasResults,
  error,
  photoIndex,
  videoIndex,
  loading,
  busyPairKeys,
  batchBusy,
  lastUndo,
  externalToolbar = false,
  selecting: controlledSelecting,
  onSelectingChange,
  onSelectedCountChange,
  onHasPairsChange,
  onChangeQuery,
  onRetry,
  onOpenHistory,
  onOpenAsset,
  onOpenCompareQueue,
  onMergePair,
  onDismissPair,
  onBatchDismiss,
  onUndoDismiss,
}: {
  query: SimilarQueryState;
  pairs: CandidatePair[];
  assetsMap: Record<string, CatalogAsset>;
  counts?: Record<"dhash" | "dino", number>;
  total?: number;
  resultsQuery: SimilarQueryState | null;
  hasResults: boolean;
  error: string;
  photoIndex?: DinoIndexStatus;
  videoIndex?: DinoIndexStatus;
  loading: boolean;
  busyPairKeys: Set<string>;
  batchBusy: boolean;
  lastUndo: UndoDismissBatch | null;
  externalToolbar?: boolean;
  selecting?: boolean;
  onSelectingChange?: (next: boolean) => void;
  onSelectedCountChange?: (count: number) => void;
  onHasPairsChange?: (hasPairs: boolean) => void;
  onChangeQuery: (patch: Partial<SimilarQueryState>, pushHistory?: boolean) => void;
  onRetry: () => void;
  onOpenHistory: () => void;
  onOpenAsset: (asset: CatalogAsset, group: CatalogAsset[]) => void;
  onOpenCompareQueue: (queue: ComparisonQueueItem[], startIndex: number) => void;
  onMergePair: (left: CatalogAsset, right: CatalogAsset) => void;
  onDismissPair: (pair: CandidatePair) => Promise<void>;
  onBatchDismiss: (pairs: CandidatePair[]) => Promise<void>;
  onUndoDismiss: (undo: UndoDismissBatch) => Promise<void>;
}) {
  const isVideo = query.media === "video";
  const resultsVideo = resultsQuery ? resultsQuery.media === "video" : isVideo;
  const resultsSource = resultsQuery?.source || query.source;
  const resultsStale =
    !resultsQuery ||
    resultsQuery.media !== query.media ||
    resultsQuery.source !== query.source ||
    resultsQuery.pageSize !== query.pageSize ||
    resultsQuery.timeRelation !== query.timeRelation ||
    resultsQuery.albumRelation !== query.albumRelation ||
    resultsQuery.sort !== query.sort ||
    (query.source === "dino" &&
      (resultsQuery.scoreRange[0] !== query.scoreRange[0] ||
        resultsQuery.scoreRange[1] !== query.scoreRange[1]));

  const mediaIndicator = useSlidingIndicator(query.media, ".active");
  const sourceIndicator = useSlidingIndicator(query.source, ".active");

  const [internalSelecting, setInternalSelecting] = useState(false);
  const selecting = controlledSelecting !== undefined ? controlledSelecting : internalSelecting;
  const setSelecting = (next: boolean) => {
    setInternalSelecting(next);
    onSelectingChange?.(next);
  };
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [jumpPage, setJumpPage] = useState("");

  useEffect(() => {
    if (controlledSelecting === false && selectedKeys.size > 0) {
      setSelectedKeys(new Set());
    }
  }, [controlledSelecting, selectedKeys.size]);

  useEffect(() => {
    onSelectedCountChange?.(selectedKeys.size);
  }, [selectedKeys.size, onSelectedCountChange]);

  // Clear selection when scope/page changes
  useEffect(() => {
    setSelectedKeys(new Set());
    setSelecting(false);
    setJumpPage("");
  }, [
    query.media,
    query.source,
    query.page,
    query.pageSize,
    query.timeRelation,
    query.albumRelation,
    query.sort,
    query.scoreRange[0],
    query.scoreRange[1],
  ]);

  const resolvedPairs = useMemo(
    () =>
      pairs.flatMap((pair) => {
        const left = assetsMap[pair.left];
        const right = assetsMap[pair.right];
        return left && right
          ? [{ pair, key: canonicalPairKey(pair.left, pair.right), left, right }]
          : [];
      }),
    [pairs, assetsMap],
  );

  useEffect(() => {
    onHasPairsChange?.(resolvedPairs.length > 0);
  }, [resolvedPairs.length, onHasPairsChange]);

  // Prune selected keys if cards were removed optimistically
  useEffect(() => {
    if (!selectedKeys.size) return;
    const valid = new Set(resolvedPairs.map((x) => x.key));
    let changed = false;
    const next = new Set<string>();
    for (const k of selectedKeys) {
      if (valid.has(k)) next.add(k);
      else changed = true;
    }
    if (changed) setSelectedKeys(next);
  }, [resolvedPairs, selectedKeys]);

  const dinoIndex = isVideo ? videoIndex : photoIndex;
  const indexNote = !dinoIndex
    ? ""
    : dinoIndex.state === "unavailable"
      ? "智能分析暂不可用，稍后自动重试"
      : dinoIndex.state === "disabled"
        ? "智能分析已暂停"
        : dinoIndex.state === "starting"
          ? "智能分析正在启动"
          : dinoIndex.pending
            ? `${dinoIndex.state === "processing" ? "正在分析" : "等待批量分析"} · ${dinoIndex.ready.toLocaleString("zh-CN")} / ${dinoIndex.total.toLocaleString("zh-CN")}`
            : dinoIndex.errors
              ? "等待重新分析"
              : "";

  const effectiveTotal = resultsStale
    ? query.timeRelation === "all" &&
      query.albumRelation === "all" &&
      (query.source === "dhash" || (query.scoreRange[0] === 0.7 && query.scoreRange[1] === 1))
      ? counts?.[query.source]
      : undefined
    : total;

  const pageCount = Math.max(1, Math.ceil((effectiveTotal || 0) / query.pageSize));
  const currentPage = Math.min(pageCount, Math.max(1, query.page));
  const windowStart = Math.max(2, Math.min(currentPage - 1, pageCount - 3));
  const pageNumbers =
    pageCount <= 7
      ? Array.from({ length: pageCount }, (_, i) => i + 1)
      : [1, windowStart, windowStart + 1, windowStart + 2, pageCount];

  const jumpTarget = Number(jumpPage);
  const validJump = Number.isInteger(jumpTarget) && jumpTarget >= 1 && jumpTarget <= pageCount;
  const controlsDisabled = resultsStale || batchBusy;

  const hasActiveFilters =
    query.timeRelation !== "all" ||
    query.albumRelation !== "all" ||
    query.sort !== "default" ||
    (query.source === "dino" && (query.scoreRange[0] > 0.7 || query.scoreRange[1] < 1));

  function toggleCardSelection(key: string) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    if (!selecting) setSelecting(true);
  }

  function toggleSelectPage() {
    const selectable = resolvedPairs
      .filter((x) => !busyPairKeys.has(x.key))
      .map((x) => x.key);
    if (!selectable.length) return;
    const allSelected = selectable.every((k) => selectedKeys.has(k));
    if (allSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(selectable));
      setSelecting(true);
    }
  }

  async function commitBatchDismiss() {
    if (batchBusy || !selectedKeys.size) return;
    const targets = resolvedPairs
      .filter((x) => selectedKeys.has(x.key) && !busyPairKeys.has(x.key))
      .map((x) => x.pair);
    if (!targets.length) return;
    await onBatchDismiss(targets);
    setSelectedKeys(new Set());
    setSelecting(false);
  }

  const queueItems: ComparisonQueueItem[] = useMemo(
    () =>
      resolvedPairs.map(({ left, right, pair }) => ({
        left,
        right,
        evidence: pair,
      })),
    [resolvedPairs],
  );

  const fullPager = (
    <nav className="sw-pager" aria-label="候选分页" aria-busy={loading}>
      <form
        className="similar-page-jump"
        onSubmit={(event) => {
          event.preventDefault();
          if (!controlsDisabled && validJump) {
            onChangeQuery({ page: jumpTarget });
          }
        }}
      >
        <label>
          跳至
          <input
            type="number"
            min={1}
            max={pageCount}
            aria-label="跳转页码"
            placeholder={String(currentPage)}
            value={jumpPage}
            disabled={controlsDisabled}
            onChange={(event) => setJumpPage(event.target.value)}
          />
          页
        </label>
        <ActionButton type="submit" disabled={controlsDisabled || !validJump}>
          前往
        </ActionButton>
      </form>

      <div className="similar-page-buttons">
        <button
          className="btn"
          type="button"
          aria-label="上一页"
          title="上一页"
          disabled={controlsDisabled || currentPage === 1}
          onClick={() => onChangeQuery({ page: currentPage - 1 })}
        >
          <ChevronLeft size={16} />
        </button>
        {pageNumbers.map((page, idx) => (
          <React.Fragment key={page}>
            {idx > 0 && page - pageNumbers[idx - 1] > 1 && (
              <span className="similar-page-gap">…</span>
            )}
            <button
              type="button"
              className={`btn${page === currentPage ? " btn-primary" : ""}`}
              aria-label={`第 ${page} 页`}
              aria-current={page === currentPage ? "page" : undefined}
              disabled={controlsDisabled || effectiveTotal === undefined || effectiveTotal === 0}
              onClick={() => onChangeQuery({ page })}
            >
              {page}
            </button>
          </React.Fragment>
        ))}
        <button
          className="btn"
          type="button"
          aria-label="下一页"
          title="下一页"
          disabled={controlsDisabled || currentPage === pageCount}
          onClick={() => onChangeQuery({ page: currentPage + 1 })}
        >
          <ChevronRight size={16} />
        </button>
      </div>

      <label className="similar-page-size">
        每页
        <select
          aria-label="每页候选组数"
          value={query.pageSize}
          disabled={batchBusy}
          onChange={(event) =>
            onChangeQuery({
              pageSize: Number(event.target.value) as 20 | 50 | 100,
              page: 1,
            })
          }
        >
          {[20, 50, 100].map((size) => (
            <option key={size} value={size}>
              {size} 组
            </option>
          ))}
        </select>
      </label>

      <span className="similar-page-summary" aria-live="polite">
        共 {effectiveTotal?.toLocaleString("zh-CN") ?? "-"} 组 · {effectiveTotal === undefined ? "-" : pageCount} 页
      </span>
    </nav>
  );

  return (
    <CurrentAlbumContext value="">
      <div className="sw-root">
        {/* Tier 1: Primary Mode Switches & Global Actions */}
        <div className="sw-bar-primary">
          <div className="sw-mode-group">
            <div
              className="similar-tabs sw-segment motion-tabs"
              aria-label="媒体类型"
              ref={mediaIndicator.ref}
              style={mediaIndicator.style}
            >
              <button
                type="button"
                className={!isVideo ? "active" : ""}
                aria-pressed={!isVideo}
                disabled={batchBusy}
                onClick={() => onChangeQuery({ media: "photo", page: 1 }, true)}
              >
                <Images size={15} />
                <span>照片</span>
                <small className="similar-count" title="已分析照片数">
                  {photoIndex ? photoIndex.ready.toLocaleString("zh-CN") : "-"}
                </small>
              </button>
              <button
                type="button"
                className={isVideo ? "active" : ""}
                aria-pressed={isVideo}
                disabled={batchBusy}
                onClick={() => onChangeQuery({ media: "video", page: 1 }, true)}
              >
                <Video size={15} />
                <span>视频</span>
                <small className="similar-count" title="已分析视频数">
                  {videoIndex ? videoIndex.ready.toLocaleString("zh-CN") : "-"}
                </small>
              </button>
            </div>

            <div
              className="similar-tabs sw-segment motion-tabs"
              aria-label="分析方式"
              ref={sourceIndicator.ref}
              style={sourceIndicator.style}
            >
              <button
                type="button"
                className={query.source === "dhash" ? "active" : ""}
                aria-pressed={query.source === "dhash"}
                disabled={batchBusy}
                onClick={() => onChangeQuery({ source: "dhash", page: 1 }, true)}
              >
                <Copy size={15} />
                <span>算法判定</span>
                <small className="similar-count" title="候选总数">
                  {counts ? counts.dhash.toLocaleString("zh-CN") : "-"}
                </small>
              </button>
              <button
                type="button"
                className={query.source === "dino" ? "active" : ""}
                aria-pressed={query.source === "dino"}
                disabled={batchBusy}
                onClick={() => onChangeQuery({ source: "dino", page: 1 }, true)}
              >
                <Sparkles size={15} />
                <span>智能推荐</span>
                <small className="similar-count" title="候选总数">
                  {counts ? counts.dino.toLocaleString("zh-CN") : "-"}
                </small>
              </button>
            </div>
          </div>

          {!externalToolbar && (
            <div className="sw-bar-actions">
              {resolvedPairs.length > 0 && (
                <ActionButton
                  variant={selecting ? "primary" : "default"}
                  disabled={batchBusy}
                  onClick={() => {
                    if (selecting) {
                      setSelecting(false);
                      setSelectedKeys(new Set());
                    } else {
                      setSelecting(true);
                    }
                  }}
                >
                  <CheckSquare size={14} />
                  <span>{selecting ? `退出批量 (${selectedKeys.size})` : "批量整理"}</span>
                </ActionButton>
              )}
              <button
                type="button"
                className="btn review-history-link"
                onClick={onOpenHistory}
              >
                <History size={14} />
                <span>已确认不同</span>
              </button>
            </div>
          )}
        </div>

        {/* Tier 2: Filters, Score Range, Sort & Compact Top Pager */}
        <div className="sw-bar-secondary">
          <div className="sw-filters-wrap">
            {query.source === "dino" && (
              <div className="sw-score-group">
                <div className="sw-score-presets" role="group" aria-label="相似度快捷预设">
                  {SCORE_PRESETS.map((preset) => {
                    const active =
                      Math.abs(query.scoreRange[0] - preset.range[0]) < 0.0005 &&
                      Math.abs(query.scoreRange[1] - preset.range[1]) < 0.0005;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        aria-pressed={active}
                        disabled={batchBusy}
                        onClick={() =>
                          onChangeQuery({ scoreRange: preset.range, page: 1 })
                        }
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <SimilarityScoreFilter
                  range={query.scoreRange}
                  disabled={batchBusy}
                  onChange={(range) => onChangeQuery({ scoreRange: range, page: 1 })}
                />
              </div>
            )}

            <div className="sw-select-controls">
              <label className="sw-select-chip">
                <span>时间</span>
                <select
                  aria-label="按拍摄时间关系筛选"
                  value={query.timeRelation}
                  disabled={batchBusy}
                  onChange={(e) =>
                    onChangeQuery({
                      timeRelation: e.target.value as SimilarTimeRelation,
                      page: 1,
                    })
                  }
                >
                  {TIME_RELATION_OPTIONS.map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="sw-select-chip">
                <span>相片集</span>
                <select
                  aria-label="按相片集关系筛选"
                  value={query.albumRelation}
                  disabled={batchBusy}
                  onChange={(e) =>
                    onChangeQuery({
                      albumRelation: e.target.value as SimilarAlbumRelation,
                      page: 1,
                    })
                  }
                >
                  {ALBUM_RELATION_OPTIONS.map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="sw-select-chip">
                <span>排序</span>
                <select
                  aria-label="候选排序方式"
                  value={query.sort}
                  disabled={batchBusy}
                  onChange={(e) =>
                    onChangeQuery({
                      sort: e.target.value as SimilarSortMode,
                      page: 1,
                    })
                  }
                >
                  {SORT_OPTIONS.map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              {hasActiveFilters && (
                <button
                  type="button"
                  className="sw-reset-btn"
                  disabled={batchBusy}
                  onClick={() =>
                    onChangeQuery({
                      scoreRange: [0.7, 1],
                      timeRelation: "all",
                      albumRelation: "all",
                      sort: "default",
                      page: 1,
                    })
                  }
                >
                  <RotateCcw size={12} />
                  <span>重置</span>
                </button>
              )}
            </div>
          </div>

          <div className="sw-top-pager">
            <span className="sw-status-dot" role="status" aria-busy={loading}>
              {loading && <LoaderCircle size={13} className="spin" aria-label="正在更新候选" />}
            </span>
            <span className="sw-total-label">
              {effectiveTotal?.toLocaleString("zh-CN") ?? "-"} 组
            </span>
            {pageCount > 1 && (
              <div className="sw-mini-nav">
                <button
                  type="button"
                  aria-label="上一页"
                  disabled={controlsDisabled || currentPage <= 1}
                  onClick={() => onChangeQuery({ page: currentPage - 1 })}
                >
                  <ChevronLeft size={14} />
                </button>
                <span>
                  {currentPage} / {pageCount}
                </span>
                <button
                  type="button"
                  aria-label="下一页"
                  disabled={controlsDisabled || currentPage >= pageCount}
                  onClick={() => onChangeQuery({ page: currentPage + 1 })}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>
        </div>

        <MotionPresence present={!!indexNote} variant="panel">
          {indexNote && dinoIndex && (
            <div className="similar-index-banner">
              {dinoIndex.state === "processing" && <LoaderCircle size={14} className="spin" />}
              <span>{indexNote}</span>
              {dinoIndex.engine && <span className="index-engine-pill">{dinoIndex.engine}</span>}
              {!!dinoIndex.errors && (
                <span>
                  {dinoIndex.errors} {isVideo ? "条" : "张"}稍后重试
                </span>
              )}
            </div>
          )}
        </MotionPresence>

        {error && (
          <div className="inline-alert" role="alert">
            <span>{error}</span>
            <ActionButton disabled={loading} onClick={onRetry}>
              重试
            </ActionButton>
          </div>
        )}

        <MotionPresence present={!!lastUndo} variant="panel">
          {lastUndo && (
            <div className="similar-undo-banner">
              <span>
                {lastUndo.count > 1
                  ? `已批量确认 ${lastUndo.count} 组候选不同，后续不再提示。`
                  : "已确认一组候选不同，后续不再提示。"}
              </span>
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => void onUndoDismiss(lastUndo)}
              >
                撤销
              </button>
            </div>
          )}
        </MotionPresence>

        {/* Results Region */}
        <div
          className={`similar-results${resultsStale && hasResults ? " is-updating" : ""}`}
          aria-busy={loading}
          inert={resultsStale || undefined}
        >
          {loading && !hasResults ? (
            <div className="loading-inline">
              <LoaderCircle className="spin" size={20} />
              <span>{isVideo ? "正在查找相似视频" : "正在查找相似照片"}</span>
            </div>
          ) : !resolvedPairs.length && !error ? (
            <div className="empty-state">
              <div className="empty-icon-ring">
                <Copy size={28} strokeWidth={1.3} />
              </div>
              <h2>
                {hasActiveFilters
                  ? "没有符合当前筛选条件的候选"
                  : resultsVideo
                    ? !resultsStale && dinoIndex?.pending
                      ? "索引更新后会显示相似视频"
                      : "未找到相似视频"
                    : resultsSource === "dino" && !resultsStale && dinoIndex?.pending
                      ? "分析完成后会显示推荐照片"
                      : resultsSource === "dino"
                        ? "暂无智能推荐"
                        : "没有算法判定相似的照片"}
              </h2>
              {hasActiveFilters && (
                <ActionButton
                  onClick={() =>
                    onChangeQuery({
                      scoreRange: [0.7, 1],
                      timeRelation: "all",
                      albumRelation: "all",
                      sort: "default",
                      page: 1,
                    })
                  }
                >
                  重置筛选条件
                </ActionButton>
              )}
            </div>
          ) : (
            <div className="sw-grid" aria-busy={loading}>
              {resolvedPairs.map(({ pair, key, left, right }, idx) => (
                <SimilarPairCard
                  key={key}
                  pair={pair}
                  left={left}
                  right={right}
                  isVideo={resultsVideo}
                  selected={selectedKeys.has(key)}
                  selecting={selecting}
                  busy={busyPairKeys.has(key)}
                  disabled={resultsStale || batchBusy}
                  onToggleSelect={() => toggleCardSelection(key)}
                  onCompare={() => onOpenCompareQueue(queueItems, idx)}
                  onMerge={() => onMergePair(left, right)}
                  onDismiss={() => void onDismissPair(pair)}
                  onOpenSingle={(asset) => onOpenAsset(asset, [left, right])}
                />
              ))}
            </div>
          )}

          {resultsVideo && (
            <p className="video-similarity-note">
              按抽样画面判断，不比较音轨；归并后所有原件均保留。
            </p>
          )}
        </div>

        {hasResults && (effectiveTotal || 0) > 0 && fullPager}

        {/* Floating Batch Selection Dock for Similar Pairs */}
        <MotionPresence present={selecting || selectedKeys.size > 0} variant="dock">
          {(selecting || selectedKeys.size > 0) && (
            <div className="selection-action-dock sw-batch-dock" role="region" aria-label="相似候选批量操作">
              <div className="dock-summary">
                <strong>
                  已选{" "}
                  <span className="motion-count" key={selectedKeys.size}>
                    {selectedKeys.size}
                  </span>{" "}
                  组
                </strong>
                <button type="button" disabled={batchBusy} onClick={toggleSelectPage}>
                  {resolvedPairs.length > 0 &&
                  resolvedPairs.every((x) => selectedKeys.has(x.key))
                    ? "取消全选本页"
                    : `全选本页 (${resolvedPairs.length})`}
                </button>
                {selectedKeys.size > 0 && (
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => setSelectedKeys(new Set())}
                  >
                    清空
                  </button>
                )}
              </div>

              <div className="dock-buttons">
                <ActionButton
                  variant="primary"
                  disabled={batchBusy || !selectedKeys.size}
                  onClick={() => void commitBatchDismiss()}
                >
                  {batchBusy ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />}
                  <span>批量确认不同 ({selectedKeys.size})</span>
                </ActionButton>
                <ActionButton
                  disabled={batchBusy}
                  onClick={() => {
                    setSelecting(false);
                    setSelectedKeys(new Set());
                  }}
                >
                  <X size={14} />
                  <span>完成</span>
                </ActionButton>
              </div>
            </div>
          )}
        </MotionPresence>
      </div>
    </CurrentAlbumContext>
  );
}
