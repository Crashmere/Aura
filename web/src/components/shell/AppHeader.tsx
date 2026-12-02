import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  CalendarDays,
  CheckSquare,
  CloudUpload,
  Columns2,
  FolderInput,
  FolderPlus,
  History,
  Info,
  Menu,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { MotionPresence } from "../../core/motion";
import type { AlbumItem, WorkspaceViewId } from "../../core/types";
import type { WorkspaceModuleDescriptor } from "../../core/workspace";
import { GridDensityControls, type GridAspectMode, type GridGroupingMode } from "../TimelineCanvas";
import { ActionButton } from "../Icons";

function computePopoverPosition(anchor: HTMLElement, width: number, height: number) {
  const rect = anchor.getBoundingClientRect();
  return {
    left: Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12)),
    top:
      rect.bottom + height + 8 <= window.innerHeight - 12
        ? rect.bottom + 6
        : Math.max(12, rect.top - height - 6),
  };
}

export function AppHeader({
  compact,
  view,
  currentModule,
  isAlbumOverview,
  isAlbumDetail,
  isGalleryView,
  activeAlbumDetail,
  selecting,
  selectedCount,
  hasAssets,
  hasAlbums,
  albumSelecting,
  albumSelectedCount,
  monthsCount,
  monthRailOpen,
  activeChipCount,
  hasDateFilter,
  searchDraft,
  gridZoom,
  gridMaxZoom,
  desktopColumnSteps,
  mobileColumnSteps,
  gridLayout,
  gridGrouping,
  similarHasPairs,
  similarSelecting,
  similarSelectedCount,
  jobsBusy,
  filterBtnRef,
  headerRightSlot,
  onOpenMobileNav,
  onReturnToAlbums,
  onToggleMonthRail,
  onOpenFilterSheet,
  onOpenViewSettings,
  onSearchDraftChange,
  onClearSearch,
  onGridZoomChange,
  onGridLayoutChange,
  onGridGroupingChange,
  onToggleSelecting,
  onToggleAlbumSelecting,
  onOpenMobileAlbumCreate,
  onOpenGroupCreate,
  onOpenAlbumCreate,
  onOpenAlbumPick,
  onOpenAlbumMove,
  onOpenAlbumRename,
  onOpenAlbumDelete,
  onOpenSplitHistory,
  onOpenUploadHub,
  onOpenMobileAlbumSheet,
  onToggleSimilarSelecting,
  onOpenSimilarHistory,
  onRefreshJobs,
}: {
  compact: boolean;
  view: WorkspaceViewId;
  currentModule: WorkspaceModuleDescriptor;
  isAlbumOverview: boolean;
  isAlbumDetail: boolean;
  isGalleryView: boolean;
  activeAlbumDetail: AlbumItem | null;
  selecting: boolean;
  selectedCount: number;
  hasAssets: boolean;
  hasAlbums: boolean;
  albumSelecting: boolean;
  albumSelectedCount: number;
  monthsCount: number;
  monthRailOpen: boolean;
  activeChipCount: number;
  hasDateFilter: boolean;
  searchDraft: string;
  gridZoom: number;
  gridMaxZoom: number;
  desktopColumnSteps: number[];
  mobileColumnSteps: number[];
  gridLayout: GridAspectMode;
  gridGrouping: GridGroupingMode;
  similarHasPairs: boolean;
  similarSelecting: boolean;
  similarSelectedCount: number;
  jobsBusy: boolean;
  filterBtnRef: RefObject<HTMLButtonElement | null>;
  headerRightSlot?: ReactNode;
  onOpenMobileNav: () => void;
  onReturnToAlbums: () => void;
  onToggleMonthRail: () => void;
  onOpenFilterSheet: () => void;
  onOpenViewSettings: () => void;
  onSearchDraftChange: (value: string) => void;
  onClearSearch: () => void;
  onGridZoomChange: (next: number) => void;
  onGridLayoutChange: (next: GridAspectMode) => void;
  onGridGroupingChange: (next: GridGroupingMode) => void;
  onToggleSelecting: () => void;
  onToggleAlbumSelecting: () => void;
  onOpenMobileAlbumCreate: () => void;
  onOpenGroupCreate: () => void;
  onOpenAlbumCreate: () => void;
  onOpenAlbumPick: () => void;
  onOpenAlbumMove: () => void;
  onOpenAlbumRename: () => void;
  onOpenAlbumDelete: () => void;
  onOpenSplitHistory: () => void;
  onOpenUploadHub: () => void;
  onOpenMobileAlbumSheet: () => void;
  onToggleSimilarSelecting: () => void;
  onOpenSimilarHistory: () => void;
  onRefreshJobs: () => void;
}) {
  const headerRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const infoBtnRef = useRef<HTMLButtonElement>(null);
  const infoPopoverRef = useRef<HTMLDivElement>(null);
  const viewBtnRef = useRef<HTMLButtonElement>(null);
  const viewPopoverRef = useRef<HTMLDivElement>(null);
  const overflowBtnRef = useRef<HTMLButtonElement>(null);
  const overflowMenuRef = useRef<HTMLDivElement>(null);

  const [headerWidth, setHeaderWidth] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoPos, setInfoPos] = useState({ left: 0, top: 0 });
  const [viewPopoverOpen, setViewPopoverOpen] = useState(false);
  const [viewPopoverPos, setViewPopoverPos] = useState({ left: 0, top: 0 });
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [overflowPos, setOverflowPos] = useState({ left: 0, top: 0 });
  const [scrolled, setScrolled] = useState(false);
  const [showQuickSearch, setShowQuickSearch] = useState(false);

  const showSearch = currentModule.supportsSearch && !isAlbumOverview;
  const showTimelineControls = currentModule.supportsTimelineFilters && !isAlbumOverview;
  const isHighDensity = isAlbumDetail || view === "automatic" || view === "merged";

  // Close transient popovers on view/album/compact transitions
  useEffect(() => {
    setInfoOpen(false);
    setViewPopoverOpen(false);
    setOverflowOpen(false);
  }, [view, activeAlbumDetail?.id, compact]);

  // Measure header width on desktop without causing feedback loops
  useEffect(() => {
    if (compact) return;
    const el = headerRef.current;
    if (!el) return;
    const update = () => setHeaderWidth(el.getBoundingClientRect().width);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [compact]);

  // Mobile scroll-aware divider & quick-search button
  useEffect(() => {
    if (!compact) {
      setScrolled(false);
      setShowQuickSearch(false);
      return;
    }
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 8);
      setShowQuickSearch(y > 56);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [compact]);

  // Global search shortcuts ('/' and Cmd/Ctrl+K)
  useEffect(() => {
    if (!showSearch || compact) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      const isSlash = e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey;
      const isCmdK = e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey;
      if (!isSlash && !isCmdK) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showSearch, compact]);

  // Helper to attach outside-click & Esc dismissal to floating popovers
  function usePopoverLifecycle(
    open: boolean,
    setOpen: (v: boolean) => void,
    anchorRef: RefObject<HTMLElement | null>,
    panelRef: RefObject<HTMLElement | null>,
    setPos: (p: { left: number; top: number }) => void,
    alignLeft = false,
  ) {
    useLayoutEffect(() => {
      if (!open) return;
      const anchor = anchorRef.current;
      const panel = panelRef.current;
      if (!anchor || !panel) return;
      const rect = anchor.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      if (alignLeft) {
        setPos({
          left: Math.max(12, Math.min(rect.left, window.innerWidth - panelRect.width - 12)),
          top:
            rect.bottom + panelRect.height + 8 <= window.innerHeight - 12
              ? rect.bottom + 6
              : Math.max(12, rect.top - panelRect.height - 6),
        });
      } else {
        setPos(computePopoverPosition(anchor, panelRect.width, panelRect.height));
      }

      const onPointerDown = (ev: PointerEvent) => {
        if (!anchor.contains(ev.target as Node) && !panel.contains(ev.target as Node)) {
          setOpen(false);
        }
      };
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === "Escape" && !ev.isComposing && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
          ev.preventDefault();
          ev.stopPropagation();
          setOpen(false);
        }
      };
      const onDismiss = () => setOpen(false);
      document.addEventListener("pointerdown", onPointerDown);
      document.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("resize", onDismiss);
      window.addEventListener("scroll", onDismiss, true);
      return () => {
        document.removeEventListener("pointerdown", onPointerDown);
        document.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("resize", onDismiss);
        window.removeEventListener("scroll", onDismiss, true);
      };
    }, [open]);
  }

  usePopoverLifecycle(infoOpen, setInfoOpen, infoBtnRef, infoPopoverRef, setInfoPos, true);
  usePopoverLifecycle(viewPopoverOpen, setViewPopoverOpen, viewBtnRef, viewPopoverRef, setViewPopoverPos);
  usePopoverLifecycle(overflowOpen, setOverflowOpen, overflowBtnRef, overflowMenuRef, setOverflowPos);

  const showInlineDensity =
    !compact &&
    (headerWidth === 0 ? true : isHighDensity ? headerWidth >= 980 : headerWidth >= 820);
  const foldSecondary =
    !compact &&
    (headerWidth === 0 ? false : isHighDensity ? headerWidth < 780 : headerWidth < 660);

  const hasOverflowItems =
    !compact &&
    ((isAlbumDetail && !!activeAlbumDetail) ||
      (foldSecondary &&
        ((showTimelineControls && monthsCount > 0) ||
          view === "automatic" ||
          view === "merged")));

  const densityControl = (
    <GridDensityControls
      zoom={gridZoom}
      maxZoom={gridMaxZoom}
      desktopColumnSteps={desktopColumnSteps}
      mobileColumnSteps={mobileColumnSteps}
      onZoomChange={onGridZoomChange}
      layout={gridLayout}
      onLayoutChange={onGridLayoutChange}
      grouping={gridGrouping}
      onGroupingChange={onGridGroupingChange}
    />
  );

  return (
    <header
      ref={headerRef}
      className={`aura-header ${scrolled ? "is-scrolled" : ""}`}
    >
      <div className="header-left">
        <button
          type="button"
          className="icon-btn mobile-menu-trigger"
          aria-label={compact && isAlbumDetail ? "返回相片集" : "打开导航菜单"}
          aria-expanded={compact && isAlbumDetail ? undefined : false}
          onClick={() => (compact && isAlbumDetail ? onReturnToAlbums() : onOpenMobileNav())}
        >
          {compact && isAlbumDetail ? <ArrowLeft size={20} /> : <Menu size={20} />}
        </button>

        {compact && selecting ? (
          <div className="header-title-block">
            <h1>已选 {selectedCount} 项</h1>
          </div>
        ) : compact && isAlbumOverview && albumSelecting ? (
          <div className="header-title-block">
            <h1>已选 {albumSelectedCount} 个相片集</h1>
          </div>
        ) : isAlbumDetail ? (
          <div className="album-breadcrumb" key={`album:${activeAlbumDetail?.id || "detail"}`}>
            {!compact && (
              <button
                type="button"
                className="btn btn-subtle"
                title="返回相片集 (Esc)"
                onClick={onReturnToAlbums}
              >
                <ArrowLeft size={16} />
                <span>相片集</span>
              </button>
            )}
            <div className="header-title-stack">
              <h1 title={activeAlbumDetail?.name || "相片集"}>
                {activeAlbumDetail?.name || "相片集"}
              </h1>
              {activeAlbumDetail && (
                <small className="header-title-subcount">
                  {activeAlbumDetail.count} 项
                </small>
              )}
            </div>
            {activeAlbumDetail && (
              <small className="header-count-pill">{activeAlbumDetail.count} 项</small>
            )}
          </div>
        ) : (
          <div className="header-title-block" key={`view:${view}`}>
            <h1>{currentModule.title}</h1>
            {currentModule.subtitle && (
              <span className="header-info-wrap">
                <button
                  ref={infoBtnRef}
                  type="button"
                  className={`icon-btn header-info-btn ${infoOpen ? "is-active" : ""}`}
                  aria-label="查看页面说明"
                  aria-expanded={infoOpen}
                  title="查看页面说明"
                  onClick={() => setInfoOpen((v) => !v)}
                >
                  <Info size={15} />
                </button>
              </span>
            )}
          </div>
        )}

        {compact && showSearch && !selecting && showQuickSearch && (
          <button
            type="button"
            className="icon-btn mobile-quick-search"
            aria-label="回到顶部搜索"
            onClick={() => {
              window.scrollTo({ top: 0, behavior: "smooth" });
              window.setTimeout(() => searchInputRef.current?.focus(), 220);
            }}
          >
            <Search size={18} />
          </button>
        )}

        {compact && (
          <div className="mobile-header-actions">
            {selecting ? (
              <ActionButton variant="primary" onClick={onToggleSelecting}>
                完成
              </ActionButton>
            ) : view === "all" || view === "live" || view === "videos" ? (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="导入照片"
                  title="导入照片"
                  onClick={onOpenUploadHub}
                >
                  <CloudUpload size={18} />
                </button>
                {hasAssets && (
                  <ActionButton onClick={onToggleSelecting}>选择</ActionButton>
                )}
              </>
            ) : isAlbumOverview ? (
              albumSelecting ? (
                <ActionButton variant="primary" onClick={onToggleAlbumSelecting}>
                  完成
                </ActionButton>
              ) : (
                <>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="新建相片集或分组"
                    title="新建"
                    onClick={onOpenMobileAlbumCreate}
                  >
                    <Plus size={18} />
                  </button>
                  {hasAlbums && (
                    <ActionButton onClick={onToggleAlbumSelecting}>整理</ActionButton>
                  )}
                </>
              )
            ) : isAlbumDetail ? (
              <>
                {hasAssets && (
                  <ActionButton onClick={onToggleSelecting}>选择</ActionButton>
                )}
                {activeAlbumDetail && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="相片集操作"
                    onClick={onOpenMobileAlbumSheet}
                  >
                    <MoreHorizontal size={18} />
                  </button>
                )}
              </>
            ) : view === "automatic" || view === "merged" ? (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="分离记录"
                  title="分离记录"
                  onClick={onOpenSplitHistory}
                >
                  <History size={18} />
                </button>
                {hasAssets && (
                  <ActionButton onClick={onToggleSelecting}>选择</ActionButton>
                )}
              </>
            ) : view === "similar" ? (
              <>
                {similarHasPairs && (
                  <ActionButton
                    variant={similarSelecting ? "primary" : "default"}
                    onClick={onToggleSimilarSelecting}
                  >
                    <CheckSquare size={15} />
                    <span>{similarSelecting ? `完成 (${similarSelectedCount})` : "批量"}</span>
                  </ActionButton>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="已确认不同"
                  title="已确认不同"
                  onClick={onOpenSimilarHistory}
                >
                  <History size={18} />
                </button>
              </>
            ) : view === "jobs" ? (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="导入照片"
                  onClick={() => onOpenUploadHub()}
                >
                  <CloudUpload size={18} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="刷新任务"
                  disabled={jobsBusy}
                  onClick={onRefreshJobs}
                >
                  <RefreshCw size={18} className={jobsBusy ? "spin" : undefined} />
                </button>
              </>
            ) : view === "trash" && hasAssets ? (
              <ActionButton onClick={onToggleSelecting}>选择</ActionButton>
            ) : null}
          </div>
        )}
      </div>

      <div className="header-controls">
        {showSearch && (
          <div className="header-search">
            <Search size={15} />
            <input
              ref={searchInputRef}
              type="search"
              aria-label="搜索照片文件名、相机或元数据"
              placeholder={compact ? "搜索照片…" : "搜索文件名、相机、镜头…"}
              value={searchDraft}
              onChange={(e) => onSearchDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.stopPropagation();
                  if (searchDraft) {
                    onClearSearch();
                  } else {
                    searchInputRef.current?.blur();
                  }
                }
              }}
            />
            {searchDraft ? (
              <button type="button" aria-label="清空搜索" onClick={onClearSearch}>
                <X size={14} />
              </button>
            ) : (
              <kbd className="header-search-kbd" aria-hidden="true">/</kbd>
            )}
          </div>
        )}

        {showTimelineControls && (
          <>
            <button
              ref={filterBtnRef}
              type="button"
              className={`btn ${activeChipCount || hasDateFilter ? "btn-active-filter" : ""}`}
              onClick={onOpenFilterSheet}
            >
              <SlidersHorizontal size={15} />
              <span>筛选</span>
              {activeChipCount > 0 && <small className="chip-counter">{activeChipCount}</small>}
            </button>

            {!compact && monthsCount > 0 && !foldSecondary && (
              <button
                type="button"
                className={`btn ${monthRailOpen ? "btn-active-filter" : ""}`}
                onClick={onToggleMonthRail}
                title="按月份快速定位"
              >
                <CalendarDays size={15} />
                <span>月份</span>
              </button>
            )}

            {!compact &&
              (showInlineDensity ? (
                densityControl
              ) : (
                <button
                  ref={viewBtnRef}
                  type="button"
                  className={`btn ${viewPopoverOpen ? "btn-active-filter" : ""}`}
                  aria-haspopup="dialog"
                  aria-expanded={viewPopoverOpen}
                  onClick={() => setViewPopoverOpen((v) => !v)}
                >
                  <Columns2 size={15} />
                  <span>视图</span>
                </button>
              ))}

            {compact && (
              <button
                type="button"
                className="btn mobile-view-settings"
                onClick={onOpenViewSettings}
                aria-label="照片视图设置"
              >
                <Columns2 size={17} />
                <span>视图</span>
              </button>
            )}
          </>
        )}

        {!compact && isAlbumOverview && (
          <>
            {hasAlbums && (
              <ActionButton
                variant={albumSelecting ? "primary" : "default"}
                onClick={onToggleAlbumSelecting}
              >
                {albumSelecting ? `退出整理 (${albumSelectedCount})` : "批量整理"}
              </ActionButton>
            )}
            <ActionButton onClick={onOpenGroupCreate}>
              <FolderPlus size={16} />
              <span>新建分组</span>
            </ActionButton>
            <ActionButton variant="primary" onClick={onOpenAlbumCreate}>
              <Plus size={16} />
              <span>新建相片集</span>
            </ActionButton>
          </>
        )}

        {!compact && isAlbumDetail && activeAlbumDetail && (
          <ActionButton variant="primary" onClick={onOpenAlbumPick}>
            <Plus size={15} />
            <span>添加照片</span>
          </ActionButton>
        )}

        {!compact && !foldSecondary && (view === "automatic" || view === "merged") && (
          <ActionButton onClick={onOpenSplitHistory}>
            <History size={15} />
            <span>分离记录</span>
          </ActionButton>
        )}

        {!compact && currentModule.supportsBatchSelection && !isAlbumOverview && hasAssets && (
          <ActionButton
            variant={selecting ? "primary" : "default"}
            onClick={onToggleSelecting}
          >
            {selecting ? `退出选择 (${selectedCount})` : "选择"}
          </ActionButton>
        )}

        {hasOverflowItems && (
          <button
            ref={overflowBtnRef}
            type="button"
            className={`icon-btn ${overflowOpen ? "is-active" : ""}`}
            title="更多操作"
            aria-label="更多操作"
            aria-haspopup="menu"
            aria-expanded={overflowOpen}
            onClick={() => setOverflowOpen((v) => !v)}
          >
            <MoreHorizontal size={17} />
          </button>
        )}

        {!compact && headerRightSlot}
      </div>

      {createPortal(
        <MotionPresence present={infoOpen} variant="menu">
          {infoOpen && currentModule.subtitle && (
            <div
              ref={infoPopoverRef}
              className="shell-popover-surface shell-info-popover"
              role="dialog"
              aria-label="页面说明"
              style={infoPos}
            >
              {currentModule.subtitle}
            </div>
          )}
        </MotionPresence>,
        document.body,
      )}

      {createPortal(
        <MotionPresence present={viewPopoverOpen && !compact} variant="menu">
          {viewPopoverOpen && !compact && (
            <div
              ref={viewPopoverRef}
              className="shell-popover-surface shell-view-popover"
              role="dialog"
              aria-label="网格视图设置"
              style={viewPopoverPos}
            >
              {densityControl}
            </div>
          )}
        </MotionPresence>,
        document.body,
      )}

      {createPortal(
        <MotionPresence present={overflowOpen && !compact} variant="menu">
          {overflowOpen && !compact && (
            <div
              ref={overflowMenuRef}
              className="shell-popover-surface shell-overflow-menu"
              role="menu"
              aria-label="更多操作"
              style={overflowPos}
            >
              {foldSecondary && showTimelineControls && monthsCount > 0 && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOverflowOpen(false);
                    onToggleMonthRail();
                  }}
                >
                  <CalendarDays size={15} />
                  <span>{monthRailOpen ? "收起月份栏" : "按月份定位"}</span>
                </button>
              )}
              {foldSecondary && (view === "automatic" || view === "merged") && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOverflowOpen(false);
                    onOpenSplitHistory();
                  }}
                >
                  <History size={15} />
                  <span>分离记录</span>
                </button>
              )}
              {isAlbumDetail && activeAlbumDetail && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOverflowOpen(false);
                      onOpenAlbumMove();
                    }}
                  >
                    <FolderInput size={15} />
                    <span>移动到分组</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOverflowOpen(false);
                      onOpenAlbumRename();
                    }}
                  >
                    <Pencil size={15} />
                    <span>重命名相片集</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="is-danger"
                    onClick={() => {
                      setOverflowOpen(false);
                      onOpenAlbumDelete();
                    }}
                  >
                    <Trash2 size={15} />
                    <span>删除相片集</span>
                  </button>
                </>
              )}
            </div>
          )}
        </MotionPresence>,
        document.body,
      )}
    </header>
  );
}
