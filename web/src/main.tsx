import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import {
  CheckSquare,
  CloudUpload,
  Columns2,
  FolderInput,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  History,
  Images,
  Layers3,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  MoreHorizontal,
} from "lucide-react";
import { captureLocalDay, formatByteSize, requestJson } from "./core/client";
import {
  clearCompletedUploads,
  enqueueUploadFiles,
  getUploadActivitySummary,
  markAssetsPurgedInQueue,
  subscribeUploadEngine,
} from "./core/importer";
import { ConfirmPurgeModal, PurgeStatusBanner, usePurgeTracker } from "./core/purge-tracker";
import { CollapsibleRegion, MotionPresence, prefersReducedMotion, useSlidingIndicator } from "./core/motion";
import { useCompactShell, usePageScrollLock } from "./core/photo-view";
import type {
  AlbumGroup,
  AlbumItem,
  BatchIgnoreResponse,
  CandidatePair,
  CatalogAsset,
  ComparisonQueueItem,
  CurationHistoryType,
  DinoIndexStatus,
  LibraryTelemetry,
  PurgeRequestReceipt,
  SimilarCandidatesPage,
  TimelineSummary,
  WorkspaceViewId,
} from "./core/types";
import {
  buildActiveFilterChips,
  computeMatchedCountText,
  createEmptyFilters,
  type FilterParameterKey,
  readRouteFromWindow,
  serializeFilterParams,
  syncRouteToWindow,
  WORKSPACE_MODULES,
  type WorkspaceRouteState,
} from "./core/workspace";
import {
  AlbumActionModal,
  type AlbumModalState,
  AlbumsCollectionGrid,
} from "./components/AlbumsStudio";
import { ComparisonStudio } from "./components/similar/ComparisonStudio";
import { CurationHistoryModal } from "./components/similar/CurationHistoryModal";
import { MergePhotosModal } from "./components/similar/MergePhotosModal";
import { SimilarPhotosModal } from "./components/similar/SimilarPhotosModal";
import {
  SimilarWorkspace,
  type UndoDismissBatch,
} from "./components/similar/SimilarWorkspace";
import {
  canonicalPairKey,
  type ComparisonSession,
  type SimilarQueryState,
} from "./components/similar/types";
import { MobileViewSettingsSheet } from "./components/gallery/MobileViewSettingsSheet";
import { MonthScrubberBar } from "./components/gallery/MonthScrubberBar";
import { SelectionActionDock } from "./components/gallery/SelectionActionDock";
import { TimelineDatePill } from "./components/gallery/TimelineDatePill";
import { AppHeader } from "./components/shell/AppHeader";
import { AppSidebar } from "./components/shell/AppSidebar";
import { DropImportOverlay } from "./components/shell/DropImportOverlay";
import { GlobalToast, type ToastMessage } from "./components/shell/GlobalToast";
import { ActiveFiltersBar, FilterSheet } from "./components/FilterSheet";
import { ActionButton } from "./components/Icons";
import { ImportHubModal } from "./components/ImportHub";
import { LightboxStudio } from "./components/LightboxStudio";
import { PipelineTaskCenter } from "./components/PipelineCenter";
import { CurrentAlbumContext } from "./components/AssetAlbumBadges";
import { MobileActionSheet } from "./components/MobileActionSheet";
import {
  type TimelineAssetGroup,
  timelineGroupKey,
  type TimelineJump,
  GridDensityControls,
  useGridDisplayPreferences,
  VirtualizedTimelineCanvas,
} from "./components/TimelineCanvas";
import "./styles/aura.css";
import "./styles/video-similarity.css";
import "./styles/motion.css";
import "./styles/motion-gallery.css";
import "./styles/motion-studios.css";
import "./styles/motion-viewer.css";
import "./styles/mobile-media.css";
import "./styles/mobile-home.css";
import "./styles/shell.css";
import "./styles/similar-studio.css";

// ============================================================================
// Global Keyboard Focus & Tab Interception Policy
// ============================================================================

function installKeyboardFocusGuard(): void {
  window.addEventListener(
    "keydown",
    (e: KeyboardEvent) => {
      if (
        e.key === "Tab" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.isComposing &&
        e.keyCode !== 229
      ) {
        e.preventDefault();
      }
    },
    true,
  );
}

installKeyboardFocusGuard();

// ============================================================================
// Main Aura Application Shell
// ============================================================================

const SIDEBAR_COLLAPSED_KEY = "aura-sidebar-collapsed";

function AuraApplication() {
  const [route, setRoute] = useState<WorkspaceRouteState>(readRouteFromWindow);
  const [searchDraft, setSearchDraft] = useState(route.query);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [monthRailOpen, setMonthRailOpen] = useState(false);
  const [viewSettingsOpen, setViewSettingsOpen] = useState(false);
  const [batchMenuOpen, setBatchMenuOpen] = useState(false);
  const [albumActionsSheetOpen, setAlbumActionsSheetOpen] = useState(false);
  const [mobileAlbumCreateOpen, setMobileAlbumCreateOpen] = useState(false);
  const [mobileDateSheetOpen, setMobileDateSheetOpen] = useState(false);
  const [monthPreferredYear, setMonthPreferredYear] = useState("");
  const [visibleTimelineDate, setVisibleTimelineDate] = useState("");
  const [similarSelecting, setSimilarSelecting] = useState(false);
  const [similarSelectedCount, setSimilarSelectedCount] = useState(0);
  const [similarHasPairs, setSimilarHasPairs] = useState(false);
  const [jobsRefreshToken, setJobsRefreshToken] = useState(0);
  const [jobsBusy, setJobsBusy] = useState(false);
  const compact = useCompactShell();
  usePageScrollLock(compact && mobileNavOpen);
  const monthRailRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const monthRailAnchorRef = useRef<number | null>(null);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const prevScopeRef = useRef(`${route.view}:${route.album}`);
  const skipScrollResetRef = useRef(false);

  function toggleMonthRail() {
    monthRailAnchorRef.current = window.scrollY > 0 && contentRef.current
      ? contentRef.current.getBoundingClientRect().top
      : null;
    setMonthRailOpen((open) => !open);
  }

  useLayoutEffect(() => {
    const rail = monthRailRef.current;
    const content = contentRef.current;
    const anchorTop = monthRailAnchorRef.current;
    if (!rail || !content || anchorTop === null) return;

    // Measure viewport drift so native scroll anchoring cannot double the offset.
    const alignContent = () => {
      const drift = content.getBoundingClientRect().top - anchorTop;
      if (Math.abs(drift) >= 0.5) window.scrollBy({ top: drift, behavior: "instant" });
    };
    alignContent();
    if (prefersReducedMotion()) return;

    const observer = new ResizeObserver(alignContent);
    const stop = () => {
      observer.disconnect();
      rail.removeEventListener("transitionend", onTransitionEnd);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
      window.removeEventListener("resize", stop);
    };
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === rail && event.propertyName === "grid-template-rows") {
        alignContent();
        stop();
      }
    };
    observer.observe(rail);
    rail.addEventListener("transitionend", onTransitionEnd);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("pointerdown", stop, { passive: true });
    window.addEventListener("keydown", stop);
    window.addEventListener("resize", stop);
    return stop;
  }, [monthRailOpen]);

  // Telemetry & Catalog
  const [telemetry, setTelemetry] = useState<LibraryTelemetry>();
  const [albums, setAlbums] = useState<AlbumItem[]>([]);
  const [albumGroups, setAlbumGroups] = useState<AlbumGroup[]>([]);
  const [activeAlbumDetail, setActiveAlbumDetail] = useState<AlbumItem | null>(null);
  const [months, setMonths] = useState<{ month: string; count: number }[]>([]);

  const [assets, setAssets] = useState<CatalogAsset[]>([]);
  const [nextCursor, setNextCursor] = useState("");
  const [pageLoadMode, setPageLoadMode] = useState<"idle" | "append" | "replace">("idle");
  const loadingPage = pageLoadMode !== "idle";
  const [loadError, setLoadError] = useState("");
  const [openAssetObj, setOpenAssetObj] = useState<CatalogAsset | null>(null);
  const [viewerGroup, setViewerGroup] = useState<CatalogAsset[] | null>(null);

  // Selection state
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [albumSelecting, setAlbumSelecting] = useState(false);
  const [albumSelectedIds, setAlbumSelectedIds] = useState<Set<string>>(new Set());
  const lastClickedIdRef = useRef<string>("");
  const [batchBusy, setBatchBusy] = useState(false);

  useEffect(() => {
    setViewSettingsOpen(false);
    setBatchMenuOpen(false);
    setAlbumActionsSheetOpen(false);
    setMobileAlbumCreateOpen(false);
    setMobileDateSheetOpen(false);
    setVisibleTimelineDate("");
    setSimilarSelecting(false);
  }, [route.view, route.album, selecting, compact]);

  useEffect(() => {
    setAlbumSelecting(false);
    setAlbumSelectedIds(new Set());
  }, [route.view, route.album]);

  // Persist sidebar collapsed state and support '[' shortcut on desktop
  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        /* Storage optional */
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (compact) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.keyCode === 229 || e.defaultPrevented) {
        return;
      }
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
      toggleSidebarCollapsed();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compact, toggleSidebarCollapsed]);

  // Reset scroll to top on forward view/album navigation (preserve on popstate, Lightbox, or locate-in-timeline)
  useEffect(() => {
    const scope = `${route.view}:${route.album}`;
    if (prevScopeRef.current === scope) return;
    prevScopeRef.current = scope;
    if (skipScrollResetRef.current) {
      skipScrollResetRef.current = false;
      return;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [route.view, route.album]);

  useEffect(() => {
    if (!compact) setMobileNavOpen(false);
    if (!mobileNavOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [compact, mobileNavOpen]);

  // Modals & Studios
  const [uploadHubTab, setUploadHubTab] = useState<string | null>(null);
  const [albumModal, setAlbumModal] = useState<AlbumModalState | null>(null);
  const [purgeTargets, setPurgeTargets] = useState<CatalogAsset[] | null>(null);
  const [compareSession, setCompareSession] = useState<ComparisonSession | null>(null);
  const [mergePair, setMergePair] = useState<{ left: CatalogAsset; right: CatalogAsset } | null>(null);
  const [historySession, setHistorySession] = useState<{
    kind: CurationHistoryType;
    overViewer: boolean;
  } | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastIdRef = useRef(0);
  const [dragHover, setDragHover] = useState(false);
  const internalDrag = useRef(false);

  useEffect(() => {
    let dragTimeout: number | undefined;
    const resetDrag = () => {
      window.clearTimeout(dragTimeout);
      setDragHover(false);
    };
    // Browsers can expose page images as files during a native drag.
    const onDragStart = () => {
      internalDrag.current = true;
      resetDrag();
    };
    const onDragEnd = () => {
      internalDrag.current = false;
      resetDrag();
    };
    const onDragOver = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = internalDrag.current ? "none" : "copy";
      if (internalDrag.current) return;
      setDragHover(true);
      window.clearTimeout(dragTimeout);
      // Native drag cancellation can omit dragend and keyboard events in the page.
      dragTimeout = window.setTimeout(resetDrag, 1200);
    };
    const onDragLeave = (event: DragEvent) => {
      if (
        !event.relatedTarget &&
        (event.clientX <= 0 || event.clientY <= 0 ||
          event.clientX >= window.innerWidth || event.clientY >= window.innerHeight)
      ) resetDrag();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") resetDrag();
    };
    const onVisibilityChange = () => {
      if (document.hidden) resetDrag();
    };

    window.addEventListener("dragstart", onDragStart, true);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", resetDrag);
    window.addEventListener("dragend", onDragEnd);
    window.addEventListener("blur", resetDrag);
    window.addEventListener("pointermove", resetDrag);
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearTimeout(dragTimeout);
      window.removeEventListener("dragstart", onDragStart, true);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", resetDrag);
      window.removeEventListener("dragend", onDragEnd);
      window.removeEventListener("blur", resetDrag);
      window.removeEventListener("pointermove", resetDrag);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // Similar studio state (route-synchronized)
  const similarQuery = useMemo<SimilarQueryState>(
    () => ({
      media: route.similarMedia || "photo",
      source: route.similarSource || "dhash",
      page: route.similarPage || 1,
      pageSize: route.similarPageSize || 20,
      scoreRange: [route.similarMinScore ?? 0.7, route.similarMaxScore ?? 1],
      timeRelation: route.similarTimeRelation || "all",
      albumRelation: route.similarAlbumRelation || "all",
      sort: route.similarSort || "default",
    }),
    [
      route.similarMedia,
      route.similarSource,
      route.similarPage,
      route.similarPageSize,
      route.similarMinScore,
      route.similarMaxScore,
      route.similarTimeRelation,
      route.similarAlbumRelation,
      route.similarSort,
    ],
  );
  const similarQueryRef = useRef(similarQuery);
  similarQueryRef.current = similarQuery;
  const similarMediaRef = useRef<"photo" | "video">("photo");
  const [similarResultQuery, setSimilarResultQuery] = useState<SimilarQueryState | null>(null);
  const [similarPairs, setSimilarPairs] = useState<CandidatePair[]>([]);
  const [similarAssets, setSimilarAssets] = useState<Record<string, CatalogAsset>>({});
  const [similarCounts, setSimilarCounts] = useState<Partial<Record<"photo" | "video", Record<"dhash" | "dino", number>>>>({});
  const [similarTotal, setSimilarTotal] = useState(0);
  const [similarError, setSimilarError] = useState("");
  const [similarIndexes, setSimilarIndexes] = useState<Partial<Record<"photo" | "video", DinoIndexStatus>>>({});
  const [similarLoading, setSimilarLoading] = useState(false);
  const similarRequestIdRef = useRef(0);
  const similarRequestRef = useRef<AbortController | null>(null);
  const [busyPairKeys, setBusyPairKeys] = useState<Set<string>>(new Set());
  const [batchSimilarBusy, setBatchSimilarBusy] = useState(false);
  const [lastSimilarUndo, setLastSimilarUndo] = useState<UndoDismissBatch | null>(null);
  const [similarPhotoRefreshToken, setSimilarPhotoRefreshToken] = useState(0);
  const inFlightDismissRef = useRef(0);
  const settleRefreshTimerRef = useRef<number | undefined>(undefined);
  const [similarPhoto, setSimilarPhoto] = useState<{
    asset: CatalogAsset;
    source: "dhash" | "dino";
    returnAsset: string;
    returnGroup: CatalogAsset[] | null;
    viewing: boolean;
  } | null>(null);

  function openSimilarPhotos(asset: CatalogAsset, source: "dhash" | "dino" = "dhash") {
    const initialSource =
      source === "dhash" &&
      (asset.similarCounts?.dhash || 0) === 0 &&
      (asset.similarCounts?.dino || 0) > 0
        ? "dino"
        : source;
    setSimilarPhoto({
      asset,
      source: initialSource,
      returnAsset: route.asset,
      returnGroup: viewerGroup,
      viewing: false,
    });
  }

  useEffect(() => {
    if (similarPhoto?.viewing && (!route.asset || route.asset === similarPhoto.returnAsset)) {
      setViewerGroup(route.asset === similarPhoto.returnAsset ? similarPhoto.returnGroup : null);
      setSimilarPhoto(previous => previous ? { ...previous, viewing: false } : null);
    }
  }, [route.asset, similarPhoto]);

  useEffect(() => setSimilarPhoto(null), [route.view, route.album, route.similarMedia]);

  useEffect(() => () => window.clearTimeout(settleRefreshTimerRef.current), []);

  const gridPrefs = useGridDisplayPreferences();
  const uploadActivity = useSyncExternalStore(subscribeUploadEngine, getUploadActivitySummary);

  const showToast = useCallback(
    (
      text: string,
      isError = false,
      action?: { label: string; onClick: () => void | Promise<void> },
    ) => {
      setToast({ id: ++toastIdRef.current, text, isError, action });
    },
    [],
  );

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  // Migrate legacy ?unfiled=1 preference if present
  useEffect(() => {
    try {
      if (localStorage.getItem("aura-hide-album-assets") === "1") {
        localStorage.removeItem("aura-hide-album-assets");
        setRoute((prev) =>
          prev.filters.albumState
            ? prev
            : { ...prev, filters: { ...prev.filters, albumState: "none" } },
        );
      }
    } catch {
      /* Storage optional */
    }
  }, []);

  // Browser history popstate sync
  useEffect(() => {
    const onPop = () => {
      skipScrollResetRef.current = true;
      const next = readRouteFromWindow();
      setRoute(next);
      setSearchDraft(next.query);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const updateRoute = useCallback(
    (
      updater: (prev: WorkspaceRouteState) => WorkspaceRouteState,
      historyMode: "push" | "replace" = "replace",
    ) => {
      setRoute((prev) => {
        const next = updater(prev);
        syncRouteToWindow(next, historyMode);
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "similar-videos") {
      syncRouteToWindow(route, "replace");
    }
  }, [route.view, route.similarMedia, route.similarSource]);

  const returnToAlbums = useCallback(() => {
    updateRoute((prev) => ({ ...prev, album: "" }), "push");
  }, [updateRoute]);

  useEffect(() => {
    if (route.view !== "albums" || !route.album) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
      if (route.asset || openAssetObj || mobileNavOpen || filterSheetOpen || uploadHubTab || albumModal || purgeTargets || compareSession || mergePair || historySession) return;
      // Departing overlays retain their DOM during the exit animation.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      returnToAlbums();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [route.view, route.album, route.asset, openAssetObj, mobileNavOpen, filterSheetOpen, uploadHubTab, albumModal, purgeTargets, compareSession, mergePair, historySession, returnToAlbums]);

  // Debounce search box input into route.query
  useEffect(() => {
    if (searchDraft === route.query) return;
    const t = setTimeout(() => {
      updateRoute((prev) => ({ ...prev, query: searchDraft }), "replace");
    }, 260);
    return () => clearTimeout(t);
  }, [searchDraft, route.query, updateRoute]);

  const currentModule = useMemo(
    () => WORKSPACE_MODULES.find((m) => m.id === route.view) || WORKSPACE_MODULES[0],
    [route.view],
  );

  const isAlbumOverview = route.view === "albums" && !route.album;
  const isSimilarityView = route.view === "similar";
  const isGalleryView = !isSimilarityView && route.view !== "jobs" && !isAlbumOverview;

  // Build shared query parameters for /api/assets and /api/timeline
  const buildCatalogQuery = useCallback(
    (includeCaptureDates = true, cursor = "") => {
      const params = new URLSearchParams(serializeFilterParams(route.filters));
      if (route.view !== "all" && route.view !== "similar" && route.view !== "jobs") {
        params.set("view", route.view);
      }
      if (route.view === "albums" && route.album) {
        params.set("album", route.album);
      }
      if (route.query.trim()) {
        params.set("q", route.query.trim());
      }
      if (includeCaptureDates) {
        if (route.from) params.set("from", route.from);
        if (route.to) params.set("to", route.to);
      }
      if (cursor) params.set("cursor", cursor);
      return params;
    },
    [route.filters, route.view, route.album, route.query, route.from, route.to],
  );

  // Fetch global info & albums list
  const fetchOverview = useCallback(async () => {
    try {
      const [infoRes, albumsRes, groupsRes] = await Promise.all([
        requestJson<LibraryTelemetry>("info"),
        requestJson<AlbumItem[]>("albums"),
        requestJson<AlbumGroup[]>("album-groups"),
      ]);
      setTelemetry(infoRes);
      setSimilarIndexes(previous => ({
        ...previous,
        ...(infoRes.similarityIndex ? { photo: infoRes.similarityIndex } : {}),
        ...(infoRes.videoSimilarityIndex ? { video: infoRes.videoSimilarityIndex } : {}),
      }));
      setAlbums(albumsRes);
      setAlbumGroups(groupsRes);
      if (route.view === "albums" && route.album) {
        const found = albumsRes.find((a) => a.id === route.album);
        if (found) {
          setActiveAlbumDetail(found);
        } else {
          const detailRes = await requestJson<AlbumItem>(`albums/${route.album}`).catch(() => null);
          setActiveAlbumDetail(detailRes);
        }
      } else {
        setActiveAlbumDetail(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [route.view, route.album, showToast]);

  // Fetch timeline month counts
  const fetchTimelineMonths = useCallback(async () => {
    if (!isGalleryView) {
      setMonths([]);
      return;
    }
    try {
      const q = buildCatalogQuery(false);
      const res = await requestJson<TimelineSummary>(`timeline?${q.toString()}`);
      setMonths(res.months || []);
    } catch {
      /* Non-critical */
    }
  }, [isGalleryView, buildCatalogQuery]);

  // Fetch gallery page
  const pageReqIdRef = useRef(0);
  const galleryScopeRef = useRef("");
  const preparedGalleryRouteRef = useRef<WorkspaceRouteState | null>(null);
  const timelineNavigationRef = useRef<number | null>(null);
  const [galleryJump, setGalleryJump] = useState<TimelineJump | null>(null);
  const fetchGalleryPage = useCallback(
    async (cursor = "", append = false) => {
      if (!isGalleryView) return;
      const reqId = ++pageReqIdRef.current;
      setPageLoadMode(append ? "append" : "replace");
      setLoadError("");
      try {
        const q = buildCatalogQuery(true, cursor);
        const res = await requestJson<{ items: CatalogAsset[]; next: string }>(
          `assets?${q.toString()}`,
        );
        if (reqId !== pageReqIdRef.current) return;
        setAssets((prev) => {
          if (!append) return res.items;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...res.items.filter((x) => !seen.has(x.id))];
        });
        setNextCursor(res.next);
      } catch (err) {
        if (reqId === pageReqIdRef.current) {
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (reqId === pageReqIdRef.current) {
          setPageLoadMode("idle");
        }
      }
    },
    [isGalleryView, buildCatalogQuery],
  );

  // Bounded refresh of loaded gallery items without resetting scroll
  const refreshBoundedCatalog = useCallback(async () => {
    if (timelineNavigationRef.current !== null) return;
    const galleryRequestId = pageReqIdRef.current;
    const similarRequestId = similarRequestIdRef.current;
    const similarWasLoading = !!similarRequestRef.current;
    await Promise.all([fetchOverview(), fetchTimelineMonths()]);
    if (route.view === "similar") {
      // A delayed background refresh must not replace a page the user just requested or interrupt rapid dismissals.
      if (
        similarWasLoading ||
        similarRequestRef.current ||
        similarRequestId !== similarRequestIdRef.current ||
        inFlightDismissRef.current > 0
      ) {
        return;
      }
      void fetchSimilarCandidates(similarQueryRef.current);
      return;
    }
    if (!isGalleryView || galleryRequestId !== pageReqIdRef.current) return;

    try {
      const firstPageQuery = buildCatalogQuery(true, "");
      const firstPage = await requestJson<{
        items: CatalogAsset[];
        next: string;
      }>(`assets?${firstPageQuery.toString()}`);
      if (galleryRequestId !== pageReqIdRef.current) return;
      setAssets((prev) => {
        if (prev.length <= firstPage.items.length) {
          setNextCursor(firstPage.next);
          return firstPage.items;
        }
        return prev;
      });

      if (assets.length > 0) {
        const boundedIds = [
          ...new Set([
            ...assets.slice(0, 300).map((a) => a.id),
            ...selectedIds,
            ...(route.asset ? [route.asset] : []),
          ]),
        ].slice(0, 900);

        if (boundedIds.length > 0) {
          const idQuery = buildCatalogQuery(true, "");
          idQuery.set("ids", boundedIds.join(","));
          idQuery.set("limit", String(boundedIds.length));
          const refreshed = await requestJson<{ items: CatalogAsset[] }>(
            `assets?${idQuery.toString()}`,
          );
          if (galleryRequestId !== pageReqIdRef.current) return;
          const refreshedMap = new Map(refreshed.items.map((x) => [x.id, x]));
          const requestedIds = new Set(boundedIds);
          const firstIds = new Set(firstPage.items.map((x) => x.id));

          setAssets((prev) => {
            const mergedTop = [...firstPage.items];
            for (const old of prev) {
              if (firstIds.has(old.id)) continue;
              const updated = refreshedMap.get(old.id);
              if (updated) mergedTop.push(updated);
              else if (!requestedIds.has(old.id)) mergedTop.push(old);
            }
            return mergedTop;
          });
        }
      }
    } catch {
      if (galleryRequestId === pageReqIdRef.current) void fetchGalleryPage("", false);
    }
  }, [
    fetchOverview,
    fetchTimelineMonths,
    route.view,
    route.similarMedia,
    route.asset,
    isGalleryView,
    buildCatalogQuery,
    assets,
    selectedIds,
    fetchGalleryPage,
  ]);

  // Initial & filter-change reload
  const filterKey = JSON.stringify({
    view: route.view,
    album: route.album,
    q: route.query.trim(),
    from: route.from,
    to: route.to,
    filters: route.filters,
  });

  useEffect(() => {
    const prepared = preparedGalleryRouteRef.current === route;
    preparedGalleryRouteRef.current = null;
    void fetchOverview();
    void fetchTimelineMonths();
    setSelectedIds(new Set());
    setSelecting(false);
    if (!prepared) setGalleryJump(null);
    if (isGalleryView && !prepared) {
      const scope = `${route.view}:${route.album}`;
      if (galleryScopeRef.current !== scope) setAssets([]);
      galleryScopeRef.current = scope;
      setNextCursor("");
      void fetchGalleryPage("", false);
    }
    return () => { pageReqIdRef.current++; };
  }, [filterKey]);

  // Listen to global library change events (e.g. upload finished)
  useEffect(() => {
    const onChanged = () => {
      void refreshBoundedCatalog();
    };
    window.addEventListener("aura-library-changed", onChanged);
    return () => window.removeEventListener("aura-library-changed", onChanged);
  }, [refreshBoundedCatalog]);

  // Background poll when server has active processing jobs
  useEffect(() => {
    const hasActiveWork =
      (telemetry?.queued || 0) > 0 ||
      (((telemetry?.similarityIndex?.pending || 0) > 0 || (telemetry?.videoSimilarityIndex?.pending || 0) > 0) &&
        (isGalleryView || isSimilarityView));
    if (!hasActiveWork) return;
    const t = setInterval(() => {
      if (!document.hidden) void refreshBoundedCatalog();
    }, 4500);
    return () => clearInterval(t);
  }, [telemetry?.queued, telemetry?.similarityIndex?.pending, telemetry?.videoSimilarityIndex?.pending, isGalleryView, isSimilarityView, refreshBoundedCatalog]);

  // Infinite scroll pagination trigger for gallery
  useEffect(() => {
    if (!isGalleryView || !nextCursor || loadingPage || loadError) return;
    const checkScrollBottom = () => {
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 850) {
        void fetchGalleryPage(nextCursor, true);
      }
    };
    window.addEventListener("scroll", checkScrollBottom, { passive: true });
    return () => window.removeEventListener("scroll", checkScrollBottom);
  }, [isGalleryView, nextCursor, loadingPage, loadError, fetchGalleryPage]);

  // Sync openAssetObj with route.asset
  useEffect(() => {
    if (!route.asset) {
      setOpenAssetObj(null);
      setViewerGroup(null);
      return;
    }
    const inLoaded = assets.find((a) => a.id === route.asset);
    if (inLoaded) {
      setOpenAssetObj(inLoaded);
      return;
    }
    let alive = true;
    requestJson<{ asset: CatalogAsset }>(`assets/${route.asset}`)
      .then((res) => {
        if (alive) setOpenAssetObj(res.asset);
      })
      .catch(() => {
        if (alive) {
          setOpenAssetObj(null);
          updateRoute((prev) => ({ ...prev, asset: "" }), "replace");
        }
      });
    return () => {
      alive = false;
    };
  }, [route.asset, assets, updateRoute]);

  const viewerAssets = viewerGroup?.some(item => item.id === route.asset)
    ? viewerGroup : isGalleryView ? assets : [];
  const openAssetIndex = useMemo(
    () => (openAssetObj ? viewerAssets.findIndex((a) => a.id === openAssetObj.id) : -1),
    [openAssetObj, viewerAssets],
  );

  // Only library browsing can extend the gallery's pagination.
  useEffect(() => {
    if (!isGalleryView || viewerGroup) return;
    if (openAssetIndex >= 0 && assets.length - openAssetIndex <= 5 && nextCursor && !loadingPage) {
      void fetchGalleryPage(nextCursor, true);
    }
  }, [isGalleryView, viewerGroup, openAssetIndex, assets.length, nextCursor, loadingPage, fetchGalleryPage]);

  // Similar Candidates Fetcher (unified numbered pagination, filtering & sorting)
  async function fetchSimilarCandidates(target: SimilarQueryState) {
    const requestId = ++similarRequestIdRef.current;
    similarRequestRef.current?.abort();
    const controller = new AbortController();
    similarRequestRef.current = controller;
    setSimilarLoading(true);
    setSimilarError("");
    try {
      const q = new URLSearchParams({
        source: target.source,
        paged: "true",
        page: String(Math.max(1, target.page)),
        limit: String(target.pageSize),
      });
      if (target.media === "video") q.set("media", "video");
      if (target.source === "dino") {
        q.set("minScore", String(target.scoreRange[0]));
        q.set("maxScore", String(target.scoreRange[1]));
      }
      if (target.timeRelation !== "all") q.set("timeRelation", target.timeRelation);
      if (target.albumRelation !== "all") q.set("albumRelation", target.albumRelation);
      if (target.sort !== "default") q.set("sort", target.sort);

      const res = await requestJson<SimilarCandidatesPage>(
        `similar?${q.toString()}`,
        undefined,
        undefined,
        controller.signal,
      );
      if (requestId !== similarRequestIdRef.current) return;
      const clampedPage = res.page || target.page;
      setSimilarResultQuery({ ...target, page: clampedPage });
      setSimilarPairs(res.items);
      setSimilarAssets(res.assets || {});
      setSimilarCounts((prev) => ({ ...prev, [target.media]: res.counts }));
      setSimilarTotal(res.total);
      if (res.index) setSimilarIndexes((prev) => ({ ...prev, [target.media]: res.index }));
      if (clampedPage !== target.page) {
        updateRoute((prev) => ({ ...prev, similarPage: clampedPage }), "replace");
      }
    } catch (err) {
      if (requestId === similarRequestIdRef.current && !controller.signal.aborted) {
        setSimilarError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (requestId === similarRequestIdRef.current) {
        similarRequestRef.current = null;
        setSimilarLoading(false);
      }
    }
  }

  const updateSimilarQuery = useCallback(
    (patch: Partial<SimilarQueryState>, pushHistory = false) => {
      updateRoute(
        (prev) => {
          const nextMedia = patch.media ?? prev.similarMedia ?? "photo";
          const nextSource = patch.source ?? prev.similarSource ?? "dhash";
          const nextRange = patch.scoreRange ?? [
            prev.similarMinScore ?? 0.7,
            prev.similarMaxScore ?? 1,
          ];
          return {
            ...prev,
            similarMedia: nextMedia,
            similarSource: nextSource,
            similarPage: patch.page ?? prev.similarPage ?? 1,
            similarPageSize: patch.pageSize ?? prev.similarPageSize ?? 20,
            similarMinScore: nextRange[0],
            similarMaxScore: nextRange[1],
            similarTimeRelation: patch.timeRelation ?? prev.similarTimeRelation ?? "all",
            similarAlbumRelation: patch.albumRelation ?? prev.similarAlbumRelation ?? "all",
            similarSort: patch.sort ?? prev.similarSort ?? "default",
          };
        },
        pushHistory ? "push" : "replace",
      );
    },
    [updateRoute],
  );

  function scheduleSettledSimilarRefresh() {
    window.clearTimeout(settleRefreshTimerRef.current);
    settleRefreshTimerRef.current = window.setTimeout(() => {
      if (inFlightDismissRef.current === 0) {
        void refreshBoundedCatalog();
      }
    }, 450);
  }

  async function undoDismissBatch(undo: UndoDismissBatch) {
    setBatchSimilarBusy(true);
    try {
      if (undo.pairs.length === 1) {
        await requestJson("similar/ignore", undo.pairs[0], "DELETE");
      } else {
        await requestJson("similar/ignore/batch", { pairs: undo.pairs }, "DELETE");
      }
      setLastSimilarUndo(null);
      setSimilarPhotoRefreshToken((n) => n + 1);
      showToast(
        undo.count > 1
          ? `已撤销 ${undo.count} 组“确认不同”`
          : "已撤销确认不同，可重新参与推荐",
      );
      await refreshBoundedCatalog();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchSimilarBusy(false);
    }
  }

  async function dismissSimilarPair(pair: CandidatePair) {
    const key = canonicalPairKey(pair.left, pair.right);
    if (busyPairKeys.has(key)) return;
    inFlightDismissRef.current++;
    setBusyPairKeys((prev) => new Set(prev).add(key));
    try {
      await requestJson("similar/ignore", { left: pair.left, right: pair.right });
      const undo: UndoDismissBatch = {
        pairs: [{ left: pair.left, right: pair.right }],
        count: 1,
      };
      setLastSimilarUndo(undo);
      setSimilarPairs((prev) =>
        prev.filter((p) => canonicalPairKey(p.left, p.right) !== key),
      );
      setSimilarTotal((t) => Math.max(0, t - 1));
      const media = similarQueryRef.current.media;
      const src = pair.source || similarQueryRef.current.source;
      setSimilarCounts((prev) => {
        const cur = prev[media];
        if (!cur) return prev;
        return {
          ...prev,
          [media]: { ...cur, [src]: Math.max(0, cur[src] - 1) },
        };
      });
      setSimilarPhotoRefreshToken((n) => n + 1);
      showToast("已确认不同", false, {
        label: "撤销",
        onClick: () => undoDismissBatch(undo),
      });
      scheduleSettledSimilarRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
      throw err;
    } finally {
      inFlightDismissRef.current = Math.max(0, inFlightDismissRef.current - 1);
      setBusyPairKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  async function batchDismissSimilarPairs(pairs: CandidatePair[]) {
    if (batchSimilarBusy || !pairs.length) return;
    setBatchSimilarBusy(true);
    try {
      const res = await requestJson<BatchIgnoreResponse>("similar/ignore/batch", {
        pairs: pairs.map((p) => ({ left: p.left, right: p.right })),
      });
      const removedKeys = new Set(pairs.map((p) => canonicalPairKey(p.left, p.right)));
      setSimilarPairs((prev) =>
        prev.filter((p) => !removedKeys.has(canonicalPairKey(p.left, p.right))),
      );
      const applied = res.pairs?.length
        ? res.pairs
        : pairs.map((p) => ({ left: p.left, right: p.right }));
      const count = res.count || applied.length;
      const undo: UndoDismissBatch = { pairs: applied, count };
      setLastSimilarUndo(undo);
      setSimilarPhotoRefreshToken((n) => n + 1);
      showToast(`已批量确认 ${count} 组不同`, false, {
        label: "撤销",
        onClick: () => undoDismissBatch(undo),
      });
      await refreshBoundedCatalog();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchSimilarBusy(false);
    }
  }

  async function trashAssetWithUndo(asset: CatalogAsset) {
    await requestJson(`assets/${asset.id}`, { trash: true }, "PATCH");
    setSimilarPairs((prev) =>
      prev.filter((p) => p.left !== asset.id && p.right !== asset.id),
    );
    setSimilarPhotoRefreshToken((n) => n + 1);
    showToast(`已将 ${asset.name} 移入最近删除`, false, {
      label: "撤销",
      onClick: async () => {
        try {
          await requestJson(`assets/${asset.id}`, { trash: false }, "PATCH");
          setSimilarPhotoRefreshToken((n) => n + 1);
          showToast(`已恢复 ${asset.name}`);
          await refreshBoundedCatalog();
        } catch (err) {
          showToast(err instanceof Error ? err.message : String(err), true);
        }
      },
    });
    scheduleSettledSimilarRefresh();
  }

  async function mergePairWithPrimary(
    left: CatalogAsset,
    right: CatalogAsset,
    primaryHash: string,
  ) {
    await requestJson(`assets/${left.id}/merge`, {
      other: right.id,
      primary: primaryHash,
    });
    setSelectedIds(new Set());
    setSelecting(false);
    setSimilarPairs((prev) =>
      prev.filter((p) => p.left !== right.id && p.right !== right.id),
    );
    setSimilarPhotoRefreshToken((n) => n + 1);
    showToast("已归并并保留所选主版本，所有原件均保留");
    scheduleSettledSimilarRefresh();
  }

  useEffect(() => {
    if (route.view !== "similar") return;
    if (similarMediaRef.current !== similarQuery.media) setLastSimilarUndo(null);
    similarMediaRef.current = similarQuery.media;
    void fetchSimilarCandidates(similarQuery);
    return () => {
      similarRequestIdRef.current++;
      similarRequestRef.current?.abort();
      similarRequestRef.current = null;
    };
  }, [
    route.view,
    similarQuery.media,
    similarQuery.source,
    similarQuery.page,
    similarQuery.pageSize,
    similarQuery.scoreRange[0],
    similarQuery.scoreRange[1],
    similarQuery.timeRelation,
    similarQuery.albumRelation,
    similarQuery.sort,
  ]);

  const timelineGroups = useMemo<TimelineAssetGroup[]>(() => {
    const map = new Map<string, CatalogAsset[]>();
    for (const item of assets) {
      const date = timelineGroupKey(item.capturedAt || "", gridPrefs.grouping);
      const list = map.get(date);
      if (list) list.push(item);
      else map.set(date, [item]);
    }
    return [...map.entries()].map(([date, items]) => ({ date, items }));
  }, [assets, gridPrefs.grouping]);

  // Selection helpers
  const toggleSelectAsset = useCallback(
    (id: string, shiftRange: boolean) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (shiftRange && lastClickedIdRef.current && lastClickedIdRef.current !== id) {
          const idxA = assets.findIndex((a) => a.id === lastClickedIdRef.current);
          const idxB = assets.findIndex((a) => a.id === id);
          if (idxA >= 0 && idxB >= 0) {
            const [lo, hi] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
            for (let i = lo; i <= hi; i++) {
              if (!assets[i].deletionPending) next.add(assets[i].id);
            }
            lastClickedIdRef.current = id;
            return next;
          }
        }
        if (next.has(id)) next.delete(id);
        else next.add(id);
        lastClickedIdRef.current = id;
        return next;
      });
      if (!selecting) setSelecting(true);
    },
    [assets, selecting],
  );

  const toggleSelectTimelineGroup = useCallback((groupItems: CatalogAsset[]) => {
    const eligible = groupItems.filter((a) => !a.deletionPending);
    if (!eligible.length) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = eligible.every((a) => next.has(a.id));
      for (const item of eligible) {
        if (allSelected) next.delete(item.id);
        else next.add(item.id);
      }
      return next;
    });
    setSelecting(true);
  }, []);

  const selectAllLoaded = () => {
    const eligible = assets.filter((a) => !a.deletionPending).map((a) => a.id);
    if (eligible.every((id) => selectedIds.has(id))) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(eligible));
    }
  };

  // Batch mutations
  async function batchSetTrash(trash: boolean) {
    if (batchBusy || !selectedIds.size) return;
    setBatchBusy(true);
    try {
      const ids = [...selectedIds].slice(0, 1000);
      await requestJson("assets", { ids, trash }, "PATCH");
      setSelectedIds(new Set());
      setSelecting(false);
      showToast(trash ? `已将 ${ids.length} 项移入最近删除` : `已恢复 ${ids.length} 项照片`);
      await refreshBoundedCatalog();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
      await refreshBoundedCatalog();
    } finally {
      setBatchBusy(false);
    }
  }

  function batchMergeSelected() {
    const ids = [...selectedIds];
    if (ids.length !== 2 || batchBusy) return;
    const left = assets.find((asset) => asset.id === ids[0]);
    const right = assets.find((asset) => asset.id === ids[1]);
    if (left && right) setMergePair({ left, right });
  }

  async function setSelectedAlbumCover() {
    if (route.view !== "albums" || !route.album || selectedIds.size !== 1 || batchBusy) return;
    const assetId = [...selectedIds][0];
    if (!assets.some((asset) => asset.id === assetId && !asset.deletionPending)) return;
    setBatchBusy(true);
    try {
      await requestJson(`albums/${route.album}/cover`, { assetId }, "PATCH");
      showToast("相片集封面已更新");
      await refreshBoundedCatalog();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusy(false);
    }
  }

  // Permanent deletion tracker
  const purgeTracker = usePurgeTracker(
    route.view === "trash" || (telemetry?.pendingDeletions || 0) > 0,
    () => {
      void refreshBoundedCatalog();
    },
    (completedTask) => {
      markAssetsPurgedInQueue(completedTask.ids);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of completedTask.ids) next.delete(id);
        return next;
      });
    },
    telemetry?.pendingDeletions,
  );

  // Switch navigation module
  const switchWorkspaceModule = (viewId: WorkspaceViewId) => {
    setMobileNavOpen(false);
    setSelecting(false);
    setSelectedIds(new Set());
    setAlbumSelecting(false);
    setAlbumSelectedIds(new Set());
    setSearchDraft("");
    updateRoute(
      () => ({
        view: viewId,
        album: "",
        query: "",
        from: "",
        to: "",
        asset: "",
        filters: createEmptyFilters(),
      }),
      "push",
    );
  };

  const navigateTimeline = async (
    asset: CatalogAsset,
    view: "all" | "albums",
    album: string,
    viewportTop: number,
    alignAsset = false,
  ) => {
    const requestId = ++pageReqIdRef.current;
    timelineNavigationRef.current = requestId;
    setPageLoadMode("replace");
    setLoadError("");
    try {
      const params = new URLSearchParams({ limit: "240" });
      if (view === "albums") {
        params.set("view", view);
        params.set("album", album);
      }
      const columns = compact ? gridPrefs.mobileColumns : gridPrefs.columns;
      const width = contentRef.current?.querySelector(".virtual-gallery")?.getBoundingClientRect().width || 960;
      const followingItems = (Math.ceil(window.innerHeight / Math.max(1, width / columns - 3)) + 2) * columns;
      const items: CatalogAsset[] = [];
      let cursor = "";
      let targetIndex = -1;
      do {
        if (cursor) params.set("cursor", cursor);
        const page = await requestJson<{ items: CatalogAsset[]; next: string }>(`assets?${params}`);
        if (requestId !== pageReqIdRef.current ||
          (alignAsset && readRouteFromWindow().asset !== asset.id)) return;
        items.push(...page.items);
        cursor = page.next;
        if (targetIndex < 0) targetIndex = items.findIndex((item) => item.id === asset.id);
      } while (cursor && (targetIndex < 0 || items.length - targetIndex - 1 < followingItems));
      if (targetIndex < 0) throw new Error("目标照片已不在此处，请刷新后重试");

      const nextRoute: WorkspaceRouteState = {
        view, album, query: "", from: "", to: "", asset: "", filters: createEmptyFilters(),
      };
      // Publish the destination and its loaded prefix together, without a first-page flash.
      skipScrollResetRef.current = true;
      preparedGalleryRouteRef.current = nextRoute;
      galleryScopeRef.current = `${view}:${album}`;
      setAssets(items);
      setNextCursor(cursor);
      setSearchDraft("");
      setMobileNavOpen(false);
      if (alignAsset) {
        setSimilarPhoto(null);
        setViewerGroup(null);
      }
      setGalleryJump({
        id: requestId, assetId: asset.id,
        date: captureLocalDay(items[targetIndex].capturedAt || "") || "未知日期",
        viewportTop, highlight: alignAsset || view === "albums", alignAsset,
      });
      updateRoute(() => nextRoute, "push");
    } catch (err) {
      if (requestId === pageReqIdRef.current) {
        showToast(err instanceof Error ? err.message : String(err), true);
      }
    } finally {
      if (timelineNavigationRef.current === requestId) timelineNavigationRef.current = null;
      if (requestId === pageReqIdRef.current) setPageLoadMode("idle");
    }
  };

  const closeUploadHub = () => {
    if (uploadHubTab !== null) clearCompletedUploads();
    setUploadHubTab(null);
  };

  // Locate a specific asset from ImportHub or PipelineCenter
  const locateAssetInLibrary = async (assetId: string) => {
    closeUploadHub();
    try {
      const detail = await requestJson<{ asset: CatalogAsset }>(`assets/${assetId}`);
      const targetView: WorkspaceViewId = detail.asset.trashedAt ? "trash" : "all";
      skipScrollResetRef.current = true;
      setSearchDraft("");
      updateRoute(
        () => ({
          view: targetView,
          album: "",
          query: "",
          from: "",
          to: "",
          asset: assetId,
          filters: createEmptyFilters(),
        }),
        "push",
      );
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent("aura-gallery-scroll", { detail: assetId }));
      }, 150);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const activeChips = useMemo(() => buildActiveFilterChips(route.filters), [route.filters]);
  const hasAnyFilter = !!route.query || !!route.from || !!route.to || activeChips.length > 0;

  const extraBatchActions = (
    <>
      {route.view !== "trash" && selectedIds.size === 2 && (
        <>
          <ActionButton disabled={batchBusy} onClick={() => {
            const [idA, idB] = [...selectedIds];
            const left = assets.find((asset) => asset.id === idA);
            const right = assets.find((asset) => asset.id === idB);
            if (left && right) {
              setCompareSession({
                queue: [{ left, right }],
                index: 0,
                allowDismiss: false,
                allowTrash: route.view !== "trash",
                allowMerge: true,
              });
            }
          }}>
            <Columns2 size={15} /><span>对比所选</span>
          </ActionButton>
          <ActionButton disabled={batchBusy} onClick={batchMergeSelected}>
            <Layers3 size={15} /><span>归并为一项</span>
          </ActionButton>
        </>
      )}
      {route.view !== "trash" && (
        <>
          <ActionButton disabled={batchBusy || !selectedIds.size}
            onClick={() => setAlbumModal({ kind: "remove", assets: [...selectedIds] })}>
            <FolderMinus size={15} /><span>移出相片集</span>
          </ActionButton>
          {route.view === "albums" && route.album && (
            <ActionButton disabled={batchBusy || selectedIds.size !== 1}
              onClick={() => void setSelectedAlbumCover()}>
              <Images size={15} /><span>设为相片集封面</span>
            </ActionButton>
          )}
        </>
      )}
    </>
  );

  const isAlbumDetail = route.view === "albums" && !!route.album;
  const anyDockSelecting = (selecting && isGalleryView) || (albumSelecting && isAlbumOverview);

  const headerRightSlot =
    route.view === "similar" ? (
      <div className="header-right-slot" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {similarHasPairs && (
          <ActionButton
            variant={similarSelecting ? "primary" : "default"}
            disabled={batchSimilarBusy}
            onClick={() => setSimilarSelecting((v) => !v)}
          >
            <CheckSquare size={14} />
            <span>{similarSelecting ? `退出批量 (${similarSelectedCount})` : "批量整理"}</span>
          </ActionButton>
        )}
        <ActionButton onClick={() => setHistorySession({ kind: "similar", overViewer: false })}>
          <History size={14} />
          <span>已确认不同</span>
        </ActionButton>
      </div>
    ) : route.view === "jobs" ? (
      <div className="header-right-slot" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <ActionButton
          disabled={jobsBusy}
          onClick={() => setJobsRefreshToken((n) => n + 1)}
        >
          <RefreshCw size={14} className={jobsBusy ? "spin" : undefined} />
          <span>刷新</span>
        </ActionButton>
        <ActionButton variant="primary" onClick={() => setUploadHubTab("files")}>
          <CloudUpload size={15} />
          <span>导入照片</span>
        </ActionButton>
      </div>
    ) : undefined;

  return (
    <CurrentAlbumContext value={route.view === "albums" ? route.album : ""}>
    <div
      className={`aura-shell${anyDockSelecting ? " is-selecting" : ""}${sidebarCollapsed && !compact ? " is-sidebar-collapsed" : ""}${route.view === "similar" && similarSelecting ? " has-similar-batch" : ""}`}
      onDrop={(e) => {
        e.preventDefault();
        setDragHover(false);
        if (internalDrag.current) return;
        const files = Array.from(e.dataTransfer.files || []);
        if (files.length > 0) {
          enqueueUploadFiles(files, route.view === "albums" ? route.album : "");
          setUploadHubTab("files");
        }
      }}
    >
      <AppSidebar
        activeView={route.view}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        compact={compact}
        telemetry={telemetry}
        albumsCount={albums.length}
        uploadActivity={uploadActivity}
        onToggleCollapse={toggleSidebarCollapsed}
        onCloseMobile={() => setMobileNavOpen(false)}
        onSelectModule={switchWorkspaceModule}
        onOpenUpload={() => setUploadHubTab("files")}
        onOpenJobs={() => switchWorkspaceModule("jobs")}
      />

      {/* Main Content Stage */}
      <div className="aura-main">
        <div className="aura-command-region">
          <AppHeader
            compact={compact}
            view={route.view}
            currentModule={currentModule}
            isAlbumOverview={isAlbumOverview}
            isAlbumDetail={isAlbumDetail}
            isGalleryView={isGalleryView}
            activeAlbumDetail={activeAlbumDetail}
            selecting={selecting}
            selectedCount={selectedIds.size}
            hasAssets={assets.length > 0}
            hasAlbums={albums.length > 0}
            albumSelecting={albumSelecting}
            albumSelectedCount={albumSelectedIds.size}
            monthsCount={months.length}
            monthRailOpen={monthRailOpen}
            activeChipCount={activeChips.length + (route.from || route.to ? 1 : 0)}
            hasDateFilter={!!route.from || !!route.to}
            searchDraft={searchDraft}
            gridZoom={gridPrefs.zoom}
            gridMaxZoom={gridPrefs.maxZoom}
            desktopColumnSteps={gridPrefs.desktopColumnSteps}
            mobileColumnSteps={gridPrefs.mobileColumnSteps}
            gridLayout={gridPrefs.layout}
            gridGrouping={gridPrefs.grouping}
            similarHasPairs={similarHasPairs}
            similarSelecting={similarSelecting}
            similarSelectedCount={similarSelectedCount}
            jobsBusy={jobsBusy}
            filterBtnRef={filterBtnRef}
            headerRightSlot={headerRightSlot}
            onOpenMobileNav={() => setMobileNavOpen(true)}
            onReturnToAlbums={returnToAlbums}
            onToggleMonthRail={toggleMonthRail}
            onOpenFilterSheet={() => setFilterSheetOpen(true)}
            onOpenViewSettings={() => setViewSettingsOpen(true)}
            onSearchDraftChange={setSearchDraft}
            onClearSearch={() => {
              setSearchDraft("");
              updateRoute((prev) => ({ ...prev, query: "" }), "replace");
            }}
            onGridZoomChange={gridPrefs.setZoom}
            onGridLayoutChange={gridPrefs.setLayout}
            onGridGroupingChange={gridPrefs.setGrouping}
            onToggleSelecting={() => {
              if (selecting) {
                setSelecting(false);
                setSelectedIds(new Set());
              } else {
                setSelecting(true);
              }
            }}
            onToggleAlbumSelecting={() => {
              if (albumSelecting) {
                setAlbumSelecting(false);
                setAlbumSelectedIds(new Set());
              } else {
                setAlbumSelecting(true);
              }
            }}
            onOpenMobileAlbumCreate={() => setMobileAlbumCreateOpen(true)}
            onOpenGroupCreate={() => setAlbumModal({ kind: "group-create" })}
            onOpenAlbumCreate={() => setAlbumModal({ kind: "create" })}
            onOpenAlbumPick={() => activeAlbumDetail && setAlbumModal({ kind: "pick", album: activeAlbumDetail })}
            onOpenAlbumMove={() => activeAlbumDetail && setAlbumModal({ kind: "move", albums: [activeAlbumDetail] })}
            onOpenAlbumRename={() => activeAlbumDetail && setAlbumModal({ kind: "rename", album: activeAlbumDetail })}
            onOpenAlbumDelete={() => activeAlbumDetail && setAlbumModal({ kind: "delete", album: activeAlbumDetail })}
            onOpenSplitHistory={() => setHistorySession({ kind: "split", overViewer: false })}
            onOpenUploadHub={() => setUploadHubTab("files")}
            onOpenMobileAlbumSheet={() => setAlbumActionsSheetOpen(true)}
            onToggleSimilarSelecting={() => setSimilarSelecting((v) => !v)}
            onOpenSimilarHistory={() => setHistorySession({ kind: "similar", overViewer: false })}
            onRefreshJobs={() => setJobsRefreshToken((n) => n + 1)}
          />

          {/* Active Filters Strip */}
          <CollapsibleRegion open={hasAnyFilter && !isAlbumOverview}>
            <ActiveFiltersBar
              query={route.query}
              from={route.from}
              to={route.to}
              chips={activeChips}
              isAlbumOverview={isAlbumOverview}
              matchedSummary={
                hasAnyFilter && isGalleryView && !loadingPage
                  ? computeMatchedCountText(months, route.from, route.to, assets.length, !!nextCursor)
                  : null
              }
              onClearSearch={() => {
                setSearchDraft("");
                updateRoute((prev) => ({ ...prev, query: "" }));
              }}
              onClearDates={() => updateRoute((prev) => ({ ...prev, from: "", to: "" }))}
              onClearChip={(keys: FilterParameterKey[]) =>
                updateRoute((prev) => {
                  const nextFilters = { ...prev.filters };
                  for (const k of keys) nextFilters[k] = "";
                  return { ...prev, filters: nextFilters };
                })
              }
              onClearAll={() => {
                setSearchDraft("");
                updateRoute((prev) => ({
                  ...prev,
                  query: "",
                  from: "",
                  to: "",
                  filters: createEmptyFilters(),
                }));
              }}
            />
          </CollapsibleRegion>

          {/* Collapsible Two-Tier Month Timeline Strip */}
          <CollapsibleRegion
            ref={monthRailRef}
            className="month-scrubber-region"
            open={!compact && monthRailOpen && months.length > 0 && isGalleryView}
          >
            <MonthScrubberBar
              months={months}
              from={route.from}
              to={route.to}
              preferredYear={monthPreferredYear}
              onSelectRange={(nextFrom, nextTo) =>
                updateRoute((prev) => ({ ...prev, from: nextFrom, to: nextTo }))
              }
            />
          </CollapsibleRegion>
        </div>

        {/* Permanent Deletion Progress Banner */}
        {(route.view === "trash" || (telemetry?.pendingDeletions || 0) > 0) && (
          <PurgeStatusBanner
            tracker={purgeTracker}
            hasServerPending={(telemetry?.pendingDeletions || 0) > 0}
          />
        )}

        {/* Main Workspace Body */}
        <main ref={contentRef} className="aura-content" key={`${route.view}:${route.album}`}>
          {route.view === "jobs" ? (
            <PipelineTaskCenter
              info={telemetry}
              refreshToken={jobsRefreshToken}
              hideInlineRefresh
              onBusyChange={setJobsBusy}
              onOpenUploadHub={() => setUploadHubTab("files")}
              onLocateAsset={(id) => void locateAssetInLibrary(id)}
              onCatalogMutated={() => void refreshBoundedCatalog()}
            />
          ) : isSimilarityView ? (
            <SimilarWorkspace
              query={similarQuery}
              pairs={similarPairs}
              assetsMap={similarAssets}
              counts={similarCounts[similarQuery.media]}
              total={similarTotal}
              resultsQuery={similarResultQuery}
              hasResults={!!similarResultQuery}
              error={similarError}
              photoIndex={similarIndexes.photo}
              videoIndex={similarIndexes.video}
              loading={similarLoading}
              busyPairKeys={busyPairKeys}
              batchBusy={batchSimilarBusy}
              lastUndo={lastSimilarUndo}
              externalToolbar
              selecting={similarSelecting}
              onSelectingChange={setSimilarSelecting}
              onSelectedCountChange={setSimilarSelectedCount}
              onHasPairsChange={setSimilarHasPairs}
              onChangeQuery={updateSimilarQuery}
              onRetry={() => void fetchSimilarCandidates(similarQuery)}
              onOpenHistory={() => setHistorySession({ kind: "similar", overViewer: false })}
              onOpenAsset={(asset, group) => {
                setViewerGroup(group);
                setOpenAssetObj(asset);
                updateRoute((prev) => ({ ...prev, asset: asset.id }), "push");
              }}
              onOpenCompareQueue={(queue, startIndex) =>
                setCompareSession({
                  queue,
                  index: startIndex,
                  allowDismiss: true,
                  allowTrash: true,
                  allowMerge: true,
                })
              }
              onMergePair={(left, right) => setMergePair({ left, right })}
              onDismissPair={dismissSimilarPair}
              onBatchDismiss={batchDismissSimilarPairs}
              onUndoDismiss={undoDismissBatch}
            />
          ) : isAlbumOverview ? (
            albums.length > 0 || albumGroups.length > 0 ? (
              <AlbumsCollectionGrid
                albums={albums}
                groups={albumGroups}
                compact={compact}
                selecting={albumSelecting}
                selectedIds={albumSelectedIds}
                onSelectingChange={setAlbumSelecting}
                onSelectedIdsChange={setAlbumSelectedIds}
                onAction={setAlbumModal}
                onUpdated={fetchOverview}
                onNotify={showToast}
                onOpenAlbum={(alb) => {
                  setActiveAlbumDetail(alb);
                  updateRoute((prev) => ({ ...prev, view: "albums", album: alb.id }), "push");
                }}
              />
            ) : (
              <div className="empty-state">
                <div className="empty-icon-ring">
                  <FolderOpen size={30} strokeWidth={1.3} />
                </div>
                <h2>还没有相片集</h2>
                <p>创建相片集按主题或旅程整理照片，同一张照片可归入多个相片集。</p>
                <ActionButton variant="primary" onClick={() => setAlbumModal({ kind: "create" })}>
                  <Plus size={16} />
                  <span>新建相片集</span>
                </ActionButton>
              </div>
            )
          ) : (
            <div {...gridPrefs.timelineProps} data-gallery-view={route.view}>
              {loadError && (
                <div className="inline-alert" role="alert">
                  <span>{loadError}</span>
                  <ActionButton onClick={() => void fetchGalleryPage(nextCursor, !!nextCursor)}>
                    <RefreshCw size={14} />
                    <span>重试</span>
                  </ActionButton>
                </div>
              )}

              {assets.length > 0 ? (
                <div className="catalog-results" aria-busy={loadingPage} data-loading={pageLoadMode}
                  inert={pageLoadMode === "replace" || (!nextCursor && !!loadError)}>
                  <VirtualizedTimelineCanvas
                    groups={timelineGroups}
                    grouping={gridPrefs.grouping}
                    columns={gridPrefs.columns}
                    mobileColumns={gridPrefs.mobileColumns}
                    selectedIds={selectedIds}
                    selecting={selecting}
                    busy={batchBusy}
                    compact={compact}
                    onToggleGroup={toggleSelectTimelineGroup}
                    onToggleAsset={toggleSelectAsset}
                    onOpenSimilar={openSimilarPhotos}
                    onLocateDate={route.view === "albums" && route.album
                      ? (asset, top) => void navigateTimeline(asset, "all", "", top)
                      : undefined}
                    onOpenAlbum={route.view === "all"
                      ? (asset, albumId, top) => void navigateTimeline(asset, "albums", albumId, top)
                      : undefined}
                    jump={galleryJump}
                    onJumpComplete={(id) => setGalleryJump((current) => current?.id === id ? null : current)}
                    onVisibleDateChange={setVisibleTimelineDate}
                    onOpenAsset={(item) =>
                      updateRoute((prev) => ({ ...prev, asset: item.id }), "push")
                    }
                  />
                </div>
              ) : loadingPage ? (
                <div {...gridPrefs.skeletonProps}>
                  {Array.from({ length: 21 }).map((_, idx) => (
                    <div key={idx} className="skeleton-tile" />
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-icon-ring">
                    {route.view === "trash" ? (
                      <Trash2 size={30} strokeWidth={1.3} />
                    ) : route.view === "automatic" || route.view === "merged" ? (
                      <Layers3 size={30} strokeWidth={1.3} />
                    ) : (
                      <Images size={30} strokeWidth={1.3} />
                    )}
                  </div>
                  <h2>
                    {hasAnyFilter
                      ? "没有符合筛选条件的照片"
                      : isAlbumDetail && activeAlbumDetail
                        ? "此相片集还没有照片"
                        : route.view === "trash"
                          ? "最近删除为空"
                          : route.view === "automatic"
                            ? "还没有自动组合的照片版本"
                            : route.view === "merged"
                              ? "还没有手动归并的照片"
                              : "此处暂无照片"}
                  </h2>
                  {hasAnyFilter ? (
                    <ActionButton
                      onClick={() => {
                        setSearchDraft("");
                        updateRoute((prev) => ({
                          ...prev,
                          query: "",
                          from: "",
                          to: "",
                          filters: createEmptyFilters(),
                        }));
                      }}
                    >
                      清除全部筛选条件
                    </ActionButton>
                  ) : isAlbumDetail && activeAlbumDetail ? (
                    <>
                      <p>从照片库挑选已有照片，或直接导入新照片到此相片集。</p>
                      <div className="empty-state-actions">
                        <ActionButton
                          variant="primary"
                          onClick={() => setAlbumModal({ kind: "pick", album: activeAlbumDetail })}
                        >
                          <Plus size={16} />
                          <span>添加照片</span>
                        </ActionButton>
                        <ActionButton onClick={() => setUploadHubTab("files")}>
                          <CloudUpload size={16} />
                          <span>导入到此相片集</span>
                        </ActionButton>
                      </div>
                    </>
                  ) : route.view === "trash" ? (
                    <>
                      <p>删除的照片会暂存于此，不会自动清空，在永久删除前随时可以恢复。</p>
                      <div className="empty-state-actions">
                        <ActionButton onClick={() => switchWorkspaceModule("all")}>
                          <Images size={16} />
                          <span>返回照片库</span>
                        </ActionButton>
                      </div>
                    </>
                  ) : route.view === "automatic" ? (
                    <>
                      <p>导入同一张照片的原始与编辑版本，或像素完全一致的原件时，会自动合并为多版本并归类于此。</p>
                      <div className="empty-state-actions">
                        <ActionButton onClick={() => setHistorySession({ kind: "split", overViewer: false })}>
                          <History size={16} />
                          <span>查看分离记录</span>
                        </ActionButton>
                      </div>
                    </>
                  ) : route.view === "merged" ? (
                    <>
                      <p>你可以在「相似内容」或照片库中多选两张照片手动归并，归并后的所有原件均可随时查看或分离。</p>
                      <div className="empty-state-actions">
                        <ActionButton variant="primary" onClick={() => switchWorkspaceModule("similar")}>
                          <Columns2 size={16} />
                          <span>前往相似内容</span>
                        </ActionButton>
                        <ActionButton onClick={() => setHistorySession({ kind: "split", overViewer: false })}>
                          <History size={16} />
                          <span>查看分离记录</span>
                        </ActionButton>
                      </div>
                    </>
                  ) : (
                    route.view === "all" && (
                      <ActionButton variant="primary" onClick={() => setUploadHubTab("files")}>
                        <CloudUpload size={16} />
                        <span>导入第一批照片</span>
                      </ActionButton>
                    )
                  )}
                </div>
              )}

              {loadingPage && assets.length > 0 && (
                <div className="loading-inline">
                  <LoaderCircle size={18} className="spin" />
                  <span>{pageLoadMode === "append" ? "正在加载更多照片…" : "正在更新照片…"}</span>
                </div>
              )}
            </div>
          )}
        </main>

        {/* Deep-Scroll Floating Date Pill */}
        {isGalleryView && (
          <TimelineDatePill
            dateKey={visibleTimelineDate}
            hidden={selecting || !!openAssetObj || !!compareSession || !!filterSheetOpen}
            onOpenDatePicker={(year) => {
              if (year) setMonthPreferredYear(year);
              if (compact) {
                setMobileDateSheetOpen(true);
              } else {
                setMonthRailOpen(true);
              }
            }}
            onScrollTop={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          />
        )}

        {/* Floating Batch Selection Action Dock */}
        <SelectionActionDock
          visible={selecting && isGalleryView}
          compact={compact}
          isTrash={route.view === "trash"}
          isAlbumDetail={isAlbumDetail}
          selectedCount={selectedIds.size}
          selectableLoadedCount={assets.filter((a) => !a.deletionPending).length}
          busy={batchBusy}
          onSelectAllLoaded={selectAllLoaded}
          onClearSelection={() => setSelectedIds(new Set())}
          onCompareSelected={() => {
            const [idA, idB] = [...selectedIds];
            const left = assets.find((asset) => asset.id === idA);
            const right = assets.find((asset) => asset.id === idB);
            if (left && right) {
              setCompareSession({
                queue: [{ left, right }],
                index: 0,
                allowDismiss: false,
                allowTrash: route.view !== "trash",
                allowMerge: true,
              });
            }
          }}
          onMergeSelected={batchMergeSelected}
          onAddToAlbum={() => setAlbumModal({ kind: "add", assets: [...selectedIds] })}
          onRemoveFromAlbum={() => setAlbumModal({ kind: "remove", assets: [...selectedIds] })}
          onSetAlbumCover={() => void setSelectedAlbumCover()}
          onTrashSelected={() => void batchSetTrash(true)}
          onRestoreSelected={() => void batchSetTrash(false)}
          onPurgeSelected={() => {
            const targets = assets.filter((a) => selectedIds.has(a.id));
            if (targets.length) setPurgeTargets(targets);
          }}
          onOpenMobileMore={() => setBatchMenuOpen(true)}
          onClose={() => {
            setSelecting(false);
            setSelectedIds(new Set());
          }}
        />
      </div>

      <MotionPresence present={compact && viewSettingsOpen} variant="menu">
        {compact && viewSettingsOpen && (
          <MobileViewSettingsSheet
            zoom={gridPrefs.zoom}
            maxZoom={gridPrefs.maxZoom}
            mobileColumns={gridPrefs.mobileColumns}
            layout={gridPrefs.layout}
            grouping={gridPrefs.grouping}
            onZoomChange={gridPrefs.setZoom}
            onSelectColumns={gridPrefs.setMobileColumns}
            onLayoutChange={gridPrefs.setLayout}
            onGroupingChange={gridPrefs.setGrouping}
            onClose={() => setViewSettingsOpen(false)}
          />
        )}
      </MotionPresence>

      <MotionPresence present={compact && mobileDateSheetOpen && months.length > 0} variant="menu">
        {compact && mobileDateSheetOpen && months.length > 0 && (
          <MobileActionSheet title="按拍摄年月筛选" onClose={() => setMobileDateSheetOpen(false)}>
            <MonthScrubberBar
              months={months}
              from={route.from}
              to={route.to}
              preferredYear={monthPreferredYear}
              variant="sheet"
              onSelectRange={(nextFrom, nextTo) => {
                updateRoute((prev) => ({ ...prev, from: nextFrom, to: nextTo }));
                setMobileDateSheetOpen(false);
              }}
            />
          </MobileActionSheet>
        )}
      </MotionPresence>

      <MotionPresence present={compact && batchMenuOpen && selecting} variant="menu">
        {compact && batchMenuOpen && selecting && <MobileActionSheet title="批量操作" onClose={() => setBatchMenuOpen(false)}>
          <div className="mobile-batch-actions" onClick={() => setBatchMenuOpen(false)}>
            {extraBatchActions}
            <ActionButton disabled={batchBusy} onClick={selectAllLoaded}>全选已加载 ({assets.filter((asset) => !asset.deletionPending).length})</ActionButton>
            <ActionButton disabled={batchBusy || !selectedIds.size} onClick={() => setSelectedIds(new Set())}>清空选择</ActionButton>
          </div>
        </MobileActionSheet>}
      </MotionPresence>

      <MotionPresence present={compact && mobileAlbumCreateOpen && isAlbumOverview} variant="menu">
        {compact && mobileAlbumCreateOpen && isAlbumOverview && (
          <MobileActionSheet title="新建" onClose={() => setMobileAlbumCreateOpen(false)}>
            <div className="mobile-view-actions" onClick={() => setMobileAlbumCreateOpen(false)}>
              <ActionButton onClick={() => setAlbumModal({ kind: "create" })}>
                <Plus size={17} /><span>新建相片集</span>
              </ActionButton>
              <ActionButton onClick={() => setAlbumModal({ kind: "group-create" })}>
                <FolderPlus size={17} /><span>新建分组</span>
              </ActionButton>
            </div>
          </MobileActionSheet>
        )}
      </MotionPresence>

      <MotionPresence present={compact && albumActionsSheetOpen && isAlbumDetail && !!activeAlbumDetail} variant="menu">
        {compact && albumActionsSheetOpen && isAlbumDetail && activeAlbumDetail && (
          <MobileActionSheet title="相片集操作" onClose={() => setAlbumActionsSheetOpen(false)}>
            <div className="mobile-view-actions" onClick={() => setAlbumActionsSheetOpen(false)}>
              <ActionButton onClick={() => setAlbumModal({ kind: "pick", album: activeAlbumDetail })}>
                <Plus size={17} /><span>添加照片</span>
              </ActionButton>
              <ActionButton onClick={() => setUploadHubTab("files")}>
                <CloudUpload size={17} /><span>导入到此相片集</span>
              </ActionButton>
              <ActionButton onClick={() => setAlbumModal({ kind: "move", albums: [activeAlbumDetail] })}>
                <FolderInput size={17} /><span>移动到分组</span>
              </ActionButton>
              <ActionButton onClick={() => setAlbumModal({ kind: "rename", album: activeAlbumDetail })}>
                <Pencil size={17} /><span>重命名相片集</span>
              </ActionButton>
              <ActionButton variant="danger" onClick={() => setAlbumModal({ kind: "delete", album: activeAlbumDetail })}>
                <Trash2 size={17} /><span>删除相片集</span>
              </ActionButton>
            </div>
          </MobileActionSheet>
        )}
      </MotionPresence>

      {/* Filter Popover Sheet */}
      <MotionPresence present={filterSheetOpen} variant="menu">
        {filterSheetOpen && (
          <FilterSheet
            value={{ ...route.filters, from: route.from, to: route.to }}
            anchorRef={filterBtnRef}
            view={route.view}
            isAlbumDetail={isAlbumDetail}
            months={months}
            onClose={() => setFilterSheetOpen(false)}
            onApply={(draft) => {
              const { from, to, ...restFilters } = draft;
              updateRoute(
                (prev) => ({
                  ...prev,
                  from,
                  to,
                  filters: restFilters,
                }),
                "push",
              );
            }}
          />
        )}
      </MotionPresence>

      <MotionPresence present={!!similarPhoto} variant="panel">
        {similarPhoto && (
          <SimilarPhotosModal
            asset={similarPhoto.asset}
            initialSource={similarPhoto.source}
            currentAlbumId={route.view === "albums" ? route.album : undefined}
            covered={similarPhoto.viewing || !!compareSession || !!mergePair}
            refreshToken={similarPhotoRefreshToken}
            busyPairKeys={busyPairKeys}
            onClose={() => setSimilarPhoto(null)}
            onOpenAsset={(target, group) => {
              setSimilarPhoto((previous) => (previous ? { ...previous, viewing: true } : null));
              setViewerGroup(group);
              setOpenAssetObj(target);
              updateRoute((prev) => ({ ...prev, asset: target.id }), "push");
            }}
            onCompareQueue={(queue, startIndex) =>
              setCompareSession({
                queue,
                index: startIndex,
                allowDismiss: true,
                allowTrash: true,
                allowMerge: true,
              })
            }
            onMergePair={(left, right) => setMergePair({ left, right })}
            onDismissPair={dismissSimilarPair}
          />
        )}
      </MotionPresence>

      {/* Lightbox Viewer & Inspector */}
      <MotionPresence present={!!openAssetObj}>
        {openAssetObj && (
          <LightboxStudio
            asset={openAssetObj}
            currentAlbumId={route.view === "albums" ? route.album : undefined}
            covered={
              (!!similarPhoto && !similarPhoto.viewing) ||
              !!compareSession ||
              !!purgeTargets ||
              !!albumModal ||
              !!historySession?.overViewer
            }
            neighbors={viewerAssets}
            positionIndex={openAssetIndex}
            totalLoaded={viewerAssets.length}
            hasMorePages={isGalleryView && !viewerGroup && !!nextCursor}
            onClose={() => {
              if (window.history.state?.auraViewer) {
                window.history.back();
              } else {
                updateRoute((prev) => ({ ...prev, asset: "" }), "replace");
              }
            }}
            onSelectAsset={(target) => {
              setOpenAssetObj(target);
              updateRoute((prev) => ({ ...prev, asset: target.id }), "replace");
            }}
            onLocateAsset={(asset, albumId) => navigateTimeline(
              asset, albumId ? "albums" : "all", albumId, window.innerHeight / 2, true,
            )}
            onUpdateAsset={async (patch) => {
              const updated = await requestJson<CatalogAsset>(
                `assets/${openAssetObj.id}`,
                patch,
                "PATCH",
              );
              if (patch.trash !== undefined) {
                showToast(patch.trash ? "已移入最近删除" : "已恢复到照片库");
                updateRoute((prev) => ({ ...prev, asset: "" }), "replace");
              } else {
                setOpenAssetObj(updated);
                setViewerGroup(previous => previous?.map(item => item.id === updated.id ? updated : item) || null);
              }
              await refreshBoundedCatalog();
            }}
            onRemoveFromAlbum={
              route.view === "albums" && route.album
                ? async () => {
                    await requestJson(
                      `albums/${route.album}/assets`,
                      { assets: [openAssetObj.id] },
                      "DELETE",
                    );
                    showToast("已从当前相片集移除");
                    updateRoute((prev) => ({ ...prev, asset: "" }), "replace");
                    await refreshBoundedCatalog();
                  }
                : undefined
            }
            onOpenAlbumAdd={() => setAlbumModal({ kind: "add", assets: [openAssetObj.id] })}
            onOpenSimilar={openSimilarPhotos}
            onOpenCompare={(left, right) =>
              setCompareSession({
                queue: [{ left, right }],
                index: 0,
                allowDismiss: false,
                allowTrash: left.id !== right.id,
                allowMerge: left.id !== right.id,
              })
            }
            onOpenSplitHistory={() => setHistorySession({ kind: "split", overViewer: true })}
            onRequestPurge={(target) => setPurgeTargets([target])}
            onCatalogMutated={refreshBoundedCatalog}
            onNotify={showToast}
          />
        )}
      </MotionPresence>

      {/* Unified Darkroom Comparison Studio (Photo + Video) */}
      <MotionPresence present={!!compareSession}>
        {compareSession && (
          <ComparisonStudio
            session={compareSession}
            onClose={() => setCompareSession(null)}
            onMergeWithPrimary={mergePairWithPrimary}
            onDismissPair={(pair) => dismissSimilarPair(pair)}
            onTrashAsset={trashAssetWithUndo}
            onNotify={showToast}
          />
        )}
      </MotionPresence>

      <MotionPresence present={!!mergePair}>
        {mergePair && (
          <MergePhotosModal
            left={mergePair.left}
            right={mergePair.right}
            onClose={() => setMergePair(null)}
            onMerge={async (primary) => {
              setBatchBusy(true);
              try {
                await mergePairWithPrimary(mergePair.left, mergePair.right, primary);
              } finally {
                setBatchBusy(false);
              }
            }}
          />
        )}
      </MotionPresence>

      {/* Curation History Modal */}
      <MotionPresence present={!!historySession}>
        {historySession && (
          <CurationHistoryModal
            initialKind={historySession.kind}
            elevated={historySession.overViewer}
            covered={!!compareSession || (!historySession.overViewer && !!openAssetObj)}
            onClose={() => setHistorySession(null)}
            onCatalogMutated={refreshBoundedCatalog}
            onOpenAsset={(item) => {
              if (historySession.overViewer) {
                setHistorySession(null);
                updateRoute((prev) => ({ ...prev, asset: item.id }), "replace");
              } else {
                updateRoute((prev) => ({ ...prev, asset: item.id }), "push");
              }
            }}
            onComparePair={(left, right) => {
              if (historySession.overViewer) setHistorySession(null);
              setCompareSession({
                queue: [{ left, right }],
                index: 0,
                allowDismiss: false,
                allowTrash: true,
                allowMerge: true,
              });
            }}
            onNotify={showToast}
          />
        )}
      </MotionPresence>

      {/* Album Operations Modal */}
      <MotionPresence present={!!albumModal}>
        {albumModal && (
          <AlbumActionModal
            state={albumModal}
            groups={albumGroups}
            allAlbums={albums}
            compact={compact}
            onClose={() => setAlbumModal(null)}
            onSaved={(savedAlbum, meta) => {
              const kind = albumModal.kind;
              setAlbumModal(null);
              if (kind === "group-create") {
                showToast("分组已创建");
              } else if (kind === "remove") {
                setSelectedIds(new Set());
                setSelecting(false);
                showToast(`已从所选相片集移出 ${albumModal.assets.length} 项`);
              } else if (kind === "add") {
                setSelectedIds(new Set());
                setSelecting(false);
                showToast(
                  meta?.addedCount && meta.addedCount > 1
                    ? `已添加到 ${meta.addedCount} 个相片集`
                    : savedAlbum
                      ? `已添加到“${savedAlbum.name}”`
                      : "已添加到相片集",
                );
              } else if (kind === "group-rename") {
                showToast("分组已重命名");
              } else if (kind === "group-delete") {
                showToast("分组已删除，相片集已移至未分组");
              } else if (kind === "move") {
                setAlbumSelectedIds(new Set());
                setAlbumSelecting(false);
                showToast("相片集分组已更新");
              } else if (kind === "delete") {
                showToast("相片集已删除");
                updateRoute((prev) => ({ ...prev, album: "" }), "replace");
              } else if (kind === "create" && savedAlbum) {
                showToast(`已创建“${savedAlbum.name}”`);
                setActiveAlbumDetail(savedAlbum);
                updateRoute((prev) => ({ ...prev, view: "albums", album: savedAlbum.id }), "push");
              } else if (kind === "rename" && savedAlbum) {
                showToast("相片集已重命名");
                setActiveAlbumDetail(savedAlbum);
              } else {
                showToast("相片集已更新");
              }
              void refreshBoundedCatalog();
            }}
          />
        )}
      </MotionPresence>

      {/* Confirm Permanent Deletion Modal */}
      <MotionPresence present={!!purgeTargets}>
        {purgeTargets && (
          <ConfirmPurgeModal
            targets={purgeTargets}
            onClose={() => setPurgeTargets(null)}
            onConfirm={async (ids, confirmation) => {
              const receipt = await requestJson<PurgeRequestReceipt>("assets/purge", {
                ids,
                confirmation,
              });
              purgeTracker.track(receipt.requestId, receipt.accepted, receipt.state);
              setPurgeTargets(null);
              setSelectedIds(new Set());
              setSelecting(false);
              if (openAssetObj && ids.includes(openAssetObj.id)) {
                updateRoute((prev) => ({ ...prev, asset: "" }), "replace");
              }
              showToast(
                receipt.state === "complete"
                  ? "已永久删除所选照片"
                  : "已提交永久删除，正在后台清理原件",
              );
              await refreshBoundedCatalog();
            }}
          />
        )}
      </MotionPresence>

      {/* Import & Continuous Upload Hub */}
      <MotionPresence present={!!uploadHubTab}>
        {uploadHubTab && (
          <ImportHubModal
            activeTab={uploadHubTab}
            compact={compact}
            targetAlbum={
              isAlbumDetail && activeAlbumDetail
                ? { id: activeAlbumDetail.id, name: activeAlbumDetail.name }
                : null
            }
            onSelectTab={setUploadHubTab}
            onClose={closeUploadHub}
            onLocateAsset={(id) => void locateAssetInLibrary(id)}
            onOpenJobsView={() => {
              closeUploadHub();
              switchWorkspaceModule("jobs");
            }}
          />
        )}
      </MotionPresence>

      {/* Drag & Drop Fullscreen Overlay */}
      <DropImportOverlay
        active={dragHover}
        albumName={isAlbumDetail ? activeAlbumDetail?.name : undefined}
      />

      {/* Toast Notification */}
      <GlobalToast toast={toast} onDismiss={dismissToast} />
    </div>
    </CurrentAlbumContext>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuraApplication />
  </React.StrictMode>,
);
