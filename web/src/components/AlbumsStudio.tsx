import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  Folder,
  FolderInput,
  FolderOpen,
  GripVertical,
  Images,
  Inbox,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { buildMediaUrl, requestJson } from "../core/client";
import { CollapsibleRegion, MotionPresence, useIsPresent } from "../core/motion";
import { usePageScrollLock } from "../core/photo-view";
import type { AlbumGroup, AlbumItem, CatalogAsset } from "../core/types";
import { MobileActionSheet } from "./MobileActionSheet";
import { PhotoTile } from "./TimelineCanvas";
import { createAlbumDragMotion } from "./albumDragMotion";
import {
  buildAlbumSections,
  formatAlbumCounts,
  groupAssetsByDay,
  sortAlbums,
  type AlbumSortMode,
} from "./albums/albumHelpers";
import { AlbumsOverviewToolbar } from "./albums/AlbumsOverviewToolbar";
import { AlbumSelectionDock } from "./albums/AlbumSelectionDock";
import { AlbumGroupFieldCustom } from "./albums/AlbumGroupFieldCustom";

export type AlbumModalState =
  | { kind: "create"; assets?: string[]; groupId?: string }
  | { kind: "rename"; album: AlbumItem }
  | { kind: "add"; assets: string[] }
  | { kind: "remove"; assets: string[] }
  | { kind: "pick"; album: AlbumItem }
  | { kind: "delete"; album: AlbumItem }
  | { kind: "group-create" }
  | { kind: "group-rename"; group: AlbumGroup }
  | { kind: "group-delete"; group: AlbumGroup }
  | { kind: "move"; albums: AlbumItem[] };

function AlbumCoverThumb({
  album,
  retrySeq = 0,
  onBrokenChange,
}: {
  album: AlbumItem;
  retrySeq?: number;
  onBrokenChange?: (broken: boolean) => void;
}) {
  const [broken, setBroken] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const coverSrc = album.cover
    ? buildMediaUrl(
        album.cover.primary,
        "thumb",
        album.cover.rotation,
        album.cover.cover?.revision,
      ) + (retrySeq ? `&retry=${retrySeq}` : "")
    : "";

  useEffect(() => {
    setBroken(false);
    setLoaded(false);
    onBrokenChange?.(false);
  }, [coverSrc]);

  useEffect(() => {
    if (!broken) return;
    const handleOnline = () => {
      setBroken(false);
      setLoaded(false);
      onBrokenChange?.(false);
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [broken, onBrokenChange]);

  const hasCover = !!album.cover && !broken;

  return (
    <span
      className={`album-cover${hasCover && !loaded ? " is-loading" : ""}${!hasCover ? " is-empty" : ""}`}
    >
      {hasCover ? (
        <img
          src={coverSrc}
          alt=""
          draggable={false}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setBroken(true);
            setLoaded(true);
            onBrokenChange?.(true);
          }}
        />
      ) : (
        <Images size={30} strokeWidth={1.3} />
      )}
    </span>
  );
}

function AlbumGridCard({
  album,
  compact,
  onSelect,
  onAction,
  selecting,
  selected,
  onDrag,
  dragging,
}: {
  album: AlbumItem;
  compact: boolean;
  onSelect: (album: AlbumItem) => void;
  onAction: (state: AlbumModalState) => void;
  selecting: boolean;
  selected: boolean;
  onDrag: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  dragging: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const [retrySeq, setRetrySeq] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 });
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const isPresent = useIsPresent();
  const showMenu = menuOpen && isPresent && !selecting && !dragging;

  useEffect(() => {
    if (!isPresent || selecting || dragging) setMenuOpen(false);
  }, [isPresent, selecting, dragging]);

  useLayoutEffect(() => {
    if (!showMenu || compact) return;
    const button = menuButtonRef.current;
    const menu = menuRef.current;
    if (!button || !menu) return;
    const rect = button.getBoundingClientRect();
    const below = rect.bottom + menu.offsetHeight + 8 <= window.innerHeight - 8;
    setMenuPosition({
      top: below
        ? rect.bottom + 6
        : Math.max(8, rect.top - menu.offsetHeight - 6),
      left: Math.max(
        8,
        Math.min(rect.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8),
      ),
    });
  }, [showMenu, compact]);

  useEffect(() => {
    if (!showMenu || compact) return;
    const close = () => setMenuOpen(false);
    const onPointerDown = (e: PointerEvent) => {
      if (
        e.target instanceof Node &&
        !menuRef.current?.contains(e.target) &&
        !menuButtonRef.current?.contains(e.target)
      ) {
        close();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node) || !menuRef.current?.contains(e.target)) close();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [showMenu, compact]);

  function runAction(state: AlbumModalState) {
    setMenuOpen(false);
    onAction(state);
  }

  return (
    <div
      className="album-card-wrapper"
      data-album-id={album.id}
      data-album-dragging={dragging || undefined}
    >
      <button
        type="button"
        className={`album-card ${selected ? "is-selected" : ""}`}
        onPointerDown={onDrag}
        aria-pressed={selecting ? selected : undefined}
        onClick={() => onSelect(album)}
      >
        <AlbumCoverThumb
          album={album}
          retrySeq={retrySeq}
          onBrokenChange={setBroken}
        />
        <div className="album-card-meta">
          <strong title={album.name}>{album.name}</strong>
          <small>{formatAlbumCounts(album)}</small>
        </div>
      </button>

      {selecting ? (
        <span
          className={`album-selection-mark ${selected ? "is-selected" : ""}`}
          aria-hidden="true"
        >
          {selected && <Check size={14} strokeWidth={2.5} />}
        </span>
      ) : (
        <button
          ref={menuButtonRef}
          type="button"
          className="album-more-btn"
          title="更多操作"
          aria-label={`“${album.name}”的更多操作`}
          aria-haspopup={compact ? "dialog" : "menu"}
          aria-expanded={showMenu}
          aria-controls={!compact && showMenu ? menuId : undefined}
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((open) => !open);
          }}
        >
          <MoreHorizontal size={16} />
        </button>
      )}

      {!compact &&
        showMenu &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            className="album-card-menu"
            role="menu"
            aria-label={`“${album.name}”的更多操作`}
            style={menuPosition}
          >
            <button type="button" role="menuitem" onClick={() => runAction({ kind: "pick", album })}>
              <Plus size={16} />
              <span>添加照片</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => runAction({ kind: "move", albums: [album] })}
            >
              <FolderInput size={16} />
              <span>移动到分组</span>
            </button>
            <button type="button" role="menuitem" onClick={() => runAction({ kind: "rename", album })}>
              <Pencil size={16} />
              <span>重命名相片集</span>
            </button>
            <hr />
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              onClick={() => runAction({ kind: "delete", album })}
            >
              <Trash2 size={16} />
              <span>删除相片集</span>
            </button>
          </div>,
          document.body,
        )}

      <MotionPresence present={compact && showMenu} variant="menu">
        {compact && showMenu && (
          <MobileActionSheet title={album.name} onClose={() => setMenuOpen(false)}>
            <div className="mobile-view-actions">
              <button
                type="button"
                className="btn"
                onClick={() => runAction({ kind: "pick", album })}
              >
                <Plus size={17} />
                <span>添加照片</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => runAction({ kind: "move", albums: [album] })}
              >
                <FolderInput size={17} />
                <span>移动到分组</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => runAction({ kind: "rename", album })}
              >
                <Pencil size={17} />
                <span>重命名相片集</span>
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => runAction({ kind: "delete", album })}
              >
                <Trash2 size={17} />
                <span>删除相片集</span>
              </button>
            </div>
          </MobileActionSheet>
        )}
      </MotionPresence>

      {broken && (
        <button
          type="button"
          className="album-cover-retry"
          title="重新加载封面"
          aria-label="重新加载封面"
          onClick={(e) => {
            e.stopPropagation();
            setRetrySeq((n) => n + 1);
          }}
        >
          <RefreshCw size={14} />
        </button>
      )}
    </div>
  );
}

type OrganizationDrag =
  | { kind: "albums"; ids: string[] }
  | { kind: "group"; id: string };

type OrganizationPointer = {
  item: OrganizationDrag;
  pointerId: number;
  source: HTMLElement;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  target: string | null;
  after: boolean;
  pointerType: string;
  pressTimer?: number;
};

function useOrganizationDrag(
  onDrop: (drag: OrganizationDrag, target: string, after: boolean) => void,
) {
  const [drag, setDrag] = useState<{
    item: OrganizationDrag;
    target: string | null;
    after: boolean;
  } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [motion] = useState(() => createAlbumDragMotion(() => root.current));
  const landing = useRef<(() => void) | null>(null);
  const tracking = useRef<OrganizationPointer | null>(null);
  const frame = useRef(0);
  const ignoreClick = useRef(false);

  function locate() {
    const current = tracking.current;
    if (!current?.active) return;
    motion.move(current.x, current.y);
    const section = document
      .elementFromPoint(current.x, current.y)
      ?.closest<HTMLElement>("[data-album-group-id]");
    let target = section?.dataset.albumGroupId ?? null;
    if (current.item.kind === "group" && (!target || target === current.item.id)) {
      target = null;
    }
    const bounds = section?.getBoundingClientRect();
    const after = !!bounds && current.y > bounds.top + bounds.height / 2;
    if (target !== current.target || after !== current.after) {
      current.target = target;
      current.after = after;
      setDrag({ item: current.item, target, after });
    }
  }

  function scroll() {
    const current = tracking.current;
    if (!current?.active) return;
    const edge = 65;
    const delta = current.y < edge ? -10 : current.y > innerHeight - edge ? 10 : 0;
    if (delta) window.scrollBy({ top: delta, behavior: "instant" });
    locate();
    frame.current = requestAnimationFrame(scroll);
  }

  function cancel() {
    const current = tracking.current;
    tracking.current = null;
    cancelAnimationFrame(frame.current);
    clearTimeout(current?.pressTimer);
    motion.clearPreview();
    if (current?.active) ignoreClick.current = true;
    if (current?.source.hasPointerCapture(current.pointerId)) {
      current.source.releasePointerCapture(current.pointerId);
    }
    if (current && root.current?.hasPointerCapture(current.pointerId)) {
      root.current.releasePointerCapture(current.pointerId);
    }
    setDrag(null);
  }

  function activate(current: OrganizationPointer) {
    current.active = true;
    root.current?.setPointerCapture(current.pointerId);
    motion.start(
      current.source,
      current.x,
      current.y,
      current.item.kind === "albums" ? current.item.ids.length : 1,
    );
    setDrag({ item: current.item, target: null, after: false });
    frame.current = requestAnimationFrame(scroll);
  }

  useLayoutEffect(() => {
    const land = landing.current;
    landing.current = null;
    land?.();
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tracking.current && e.key === "Escape" && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (tracking.current?.active && tracking.current.pointerType === "touch") {
        e.preventDefault();
      }
    };
    const cancelPending = () => {
      if (tracking.current && !tracking.current.active) cancel();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("pointerup", cancelPending);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("pointerup", cancelPending);
      cancelAnimationFrame(frame.current);
      clearTimeout(tracking.current?.pressTimer);
      motion.dispose();
    };
  }, []);

  return {
    drag,
    root,
    prepareDrop(ids: string[]) {
      landing.current = motion.captureDrop(ids);
    },
    start(e: ReactPointerEvent<HTMLButtonElement>, item: OrganizationDrag) {
      if (e.button !== 0 || tracking.current) return;
      if (e.pointerType !== "touch") {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      e.stopPropagation();
      const current: OrganizationPointer = {
        item,
        pointerId: e.pointerId,
        source: e.currentTarget,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        active: false,
        target: null,
        after: false,
        pointerType: e.pointerType,
      };
      tracking.current = current;
      if (e.pointerType === "touch" && item.kind === "albums") {
        current.pressTimer = window.setTimeout(() => {
          if (tracking.current === current) activate(current);
        }, 350);
      }
    },
    events: {
      onContextMenu(e: React.MouseEvent<HTMLDivElement>) {
        if (tracking.current) e.preventDefault();
      },
      onPointerDownCapture() {
        if (!tracking.current) ignoreClick.current = false;
      },
      onClickCapture(e: React.MouseEvent<HTMLDivElement>) {
        if (ignoreClick.current) {
          e.preventDefault();
          e.stopPropagation();
          ignoreClick.current = false;
        }
      },
      onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
        const current = tracking.current;
        if (!current || current.pointerId !== e.pointerId) return;
        current.x = e.clientX;
        current.y = e.clientY;
        if (
          !current.active &&
          Math.hypot(current.x - current.startX, current.y - current.startY) >= 6
        ) {
          if (current.pointerType === "touch" && current.item.kind === "albums") {
            cancel();
            return;
          }
          activate(current);
        }
        if (current.active) {
          e.preventDefault();
          locate();
        }
      },
      onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
        const current = tracking.current;
        if (!current || current.pointerId !== e.pointerId) return;
        locate();
        const { item, target, after, active } = current;
        if (active) {
          setTimeout(() => {
            ignoreClick.current = false;
          }, 0);
        }
        cancel();
        if (active && target !== null) onDrop(item, target, after);
      },
      onPointerCancel: cancel,
      onLostPointerCapture(e: ReactPointerEvent<HTMLDivElement>) {
        if (e.target === root.current && tracking.current?.pointerId === e.pointerId) {
          cancel();
        }
      },
    },
  };
}

export function AlbumsCollectionGrid({
  albums,
  groups,
  compact,
  selecting,
  selectedIds,
  onSelectingChange,
  onSelectedIdsChange,
  onOpenAlbum,
  onAction,
  onUpdated,
  onNotify,
}: {
  albums: AlbumItem[];
  groups: AlbumGroup[];
  compact: boolean;
  selecting: boolean;
  selectedIds: Set<string>;
  onSelectingChange: (next: boolean) => void;
  onSelectedIdsChange: (
    next: Set<string> | ((prev: Set<string>) => Set<string>),
  ) => void;
  onOpenAlbum: (album: AlbumItem) => void;
  onAction: (state: AlbumModalState) => void;
  onUpdated: () => Promise<void>;
  onNotify: (message: string, error?: boolean) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [assignments, setAssignments] = useState<Map<string, string>>(new Map());
  const [groupOrder, setGroupOrder] = useState<string[] | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortMode, setSortMode] = useState<AlbumSortMode>("default");
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const [openGroupMenuId, setOpenGroupMenuId] = useState<string | null>(null);
  const [groupMenuPos, setGroupMenuPos] = useState({ top: 0, left: 0 });
  const groupMenuBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const groupMenuRef = useRef<HTMLDivElement>(null);

  const dragging = useOrganizationDrag((item, target, after) => {
    void drop(item, target, after);
  });

  const shownAlbums = useMemo(
    () =>
      albums.map((album) =>
        assignments.has(album.id)
          ? { ...album, groupId: assignments.get(album.id)! }
          : album,
      ),
    [albums, assignments],
  );

  const shownGroups = useMemo(() => {
    const ranks = new Map(groupOrder?.map((id, index) => [id, index]));
    return [...groups].sort(
      (a, b) =>
        (ranks.get(a.id) ?? groups.length) - (ranks.get(b.id) ?? groups.length),
    );
  }, [groups, groupOrder]);

  const draggedIds = new Set(
    dragging.drag?.item.kind === "albums" ? dragging.drag.item.ids : [],
  );
  const draggedGroups = new Set(
    shownAlbums
      .filter((album) => draggedIds.has(album.id))
      .map((album) => album.groupId),
  );

  function isAlbumDropTarget(id: string) {
    return (
      dragging.drag?.item.kind === "albums" &&
      dragging.drag.target === id &&
      (draggedGroups.size > 1 ||
        (draggedGroups.size === 1 && !draggedGroups.has(id)))
    );
  }

  useEffect(() => {
    const current = new Map(albums.map((album) => [album.id, album.groupId]));
    setAssignments((prev) => {
      const next = new Map(
        [...prev].filter(
          ([id, groupId]) => current.has(id) && current.get(id) !== groupId,
        ),
      );
      return next.size === prev.size ? prev : next;
    });
    setGroupOrder((prev) =>
      prev?.join() === groups.map((group) => group.id).join() ? null : prev,
    );
  }, [albums, groups]);

  useEffect(() => {
    onSelectedIdsChange((prev) => {
      const next = new Set([...prev].filter((id) => albums.some((a) => a.id === id)));
      return next.size === prev.size ? prev : next;
    });
  }, [albums, onSelectedIdsChange]);

  useEffect(() => {
    if (
      groupFilter !== null &&
      groupFilter !== "" &&
      !groups.some((g) => g.id === groupFilter)
    ) {
      setGroupFilter(null);
    }
  }, [groups, groupFilter]);

  useEffect(() => {
    if (!selecting) return;
    setOpenGroupMenuId(null);
  }, [selecting]);

  useEffect(() => {
    if (!selecting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        e.isComposing ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        dragging.drag ||
        openGroupMenuId
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      onSelectingChange(false);
      onSelectedIdsChange(new Set());
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selecting, dragging.drag, openGroupMenuId, onSelectingChange, onSelectedIdsChange]);

  useLayoutEffect(() => {
    if (!openGroupMenuId || compact) return;
    const btn = groupMenuBtnRefs.current.get(openGroupMenuId);
    const menu = groupMenuRef.current;
    if (!btn || !menu) return;
    const rect = btn.getBoundingClientRect();
    const below = rect.bottom + menu.offsetHeight + 8 <= window.innerHeight - 8;
    setGroupMenuPos({
      top: below
        ? rect.bottom + 6
        : Math.max(8, rect.top - menu.offsetHeight - 6),
      left: Math.max(
        8,
        Math.min(rect.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8),
      ),
    });
  }, [openGroupMenuId, compact]);

  useEffect(() => {
    if (!openGroupMenuId || compact) return;
    const close = () => setOpenGroupMenuId(null);
    const onPointerDown = (e: PointerEvent) => {
      const btn = groupMenuBtnRefs.current.get(openGroupMenuId);
      if (
        e.target instanceof Node &&
        !groupMenuRef.current?.contains(e.target) &&
        !btn?.contains(e.target)
      ) {
        close();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.isComposing &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node) || !groupMenuRef.current?.contains(e.target)) {
        close();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [openGroupMenuId, compact]);

  async function commitGroupOrder(order: string[], idsToAnimate: string[] = []) {
    if (busy) return;
    const previousOrder = groupOrder;
    dragging.prepareDrop(idsToAnimate);
    setGroupOrder(order);
    setBusy(true);
    try {
      await requestJson("album-groups/order", { groups: order }, "PATCH");
      onNotify("分组顺序已更新");
      await onUpdated();
    } catch (err) {
      dragging.prepareDrop(idsToAnimate);
      setGroupOrder(previousOrder);
      onNotify(err instanceof Error ? err.message : String(err), true);
      await onUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function moveGroupByOffset(groupId: string, delta: -1 | 1) {
    const order = shownGroups.map((g) => g.id);
    const idx = order.indexOf(groupId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= order.length) return;
    [order[idx], order[nextIdx]] = [order[nextIdx], order[idx]];
    setOpenGroupMenuId(null);
    await commitGroupOrder(order);
  }

  async function drop(item: OrganizationDrag, target: string, after: boolean) {
    if (busy) return;
    const requested = new Set(item.kind === "albums" ? item.ids : []);
    const ids = shownAlbums
      .filter((album) => requested.has(album.id) && album.groupId !== target)
      .map((album) => album.id);
    const order = shownGroups
      .map((group) => group.id)
      .filter((id) => item.kind !== "group" || id !== item.id);
    if (item.kind === "albums" && !ids.length) return;
    if (item.kind === "group") {
      const index = order.indexOf(target);
      if (index < 0) return;
      order.splice(index + (after ? 1 : 0), 0, item.id);
      if (order.every((id, i) => id === shownGroups[i]?.id)) return;
      await commitGroupOrder(order, []);
      return;
    }
    const previousAssignments = assignments;
    dragging.prepareDrop(ids);
    setAssignments((prev) => {
      const next = new Map(prev);
      for (const id of ids) next.set(id, target);
      return next;
    });
    setBusy(true);
    try {
      await requestJson("albums/group", { albums: ids, groupId: target || null }, "PATCH");
      onSelectedIdsChange(new Set());
      onSelectingChange(false);
      const targetName = shownGroups.find((g) => g.id === target)?.name || "未分组";
      onNotify(`已移入“${targetName}”`);
      await onUpdated();
    } catch (err) {
      dragging.prepareDrop(ids);
      setAssignments(previousAssignments);
      onNotify(err instanceof Error ? err.message : String(err), true);
      await onUpdated();
    } finally {
      setBusy(false);
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isFiltered = !!normalizedQuery || groupFilter !== null;

  const baseSections = useMemo(
    () =>
      buildAlbumSections(shownAlbums, shownGroups, {
        includeEmptyGroups: true,
        includeEmptyUngrouped: dragging.drag?.item.kind === "albums",
      }),
    [shownAlbums, shownGroups, dragging.drag],
  );

  const visibleSections = useMemo(() => {
    const sections = baseSections
      .filter((section) => groupFilter === null || section.id === groupFilter)
      .map((section) => {
        const groupMatches =
          !normalizedQuery || section.name.toLowerCase().includes(normalizedQuery);
        const filteredAlbums = groupMatches
          ? section.albums
          : section.albums.filter((album) =>
              album.name.toLowerCase().includes(normalizedQuery),
            );
        return {
          ...section,
          albums: sortAlbums(filteredAlbums, sortMode),
        };
      });

    if (!isFiltered) return sections;
    return sections.filter((section) => section.albums.length > 0);
  }, [baseSections, groupFilter, normalizedQuery, sortMode, isFiltered]);

  const visibleAlbums = useMemo(
    () => visibleSections.flatMap((section) => section.albums),
    [visibleSections],
  );

  const allCollapsed =
    visibleSections.length > 0 &&
    visibleSections.every((section) => collapsed.has(section.id));

  function toggleCollapseAll() {
    if (allCollapsed) {
      setCollapsed(new Set());
    } else {
      setCollapsed(new Set(visibleSections.map((s) => s.id)));
    }
  }

  function selectAlbum(album: AlbumItem) {
    if (!selecting) {
      onOpenAlbum(album);
      return;
    }
    onSelectedIdsChange((prev) => {
      const next = new Set(prev);
      if (next.has(album.id)) next.delete(album.id);
      else if (next.size < 1000) next.add(album.id);
      return next;
    });
  }

  function toggleSectionSelection(sectionAlbums: AlbumItem[]) {
    const allSelected =
      sectionAlbums.length > 0 &&
      sectionAlbums.every((a) => selectedIds.has(a.id));
    onSelectedIdsChange((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const a of sectionAlbums) next.delete(a.id);
      } else {
        for (const a of sectionAlbums) {
          if (next.size >= 1000) break;
          next.add(a.id);
        }
      }
      return next;
    });
  }

  const activeMenuSection = openGroupMenuId
    ? visibleSections.find((s) => s.id === openGroupMenuId && !!s.group)
    : undefined;
  const activeMenuGroupIdx = activeMenuSection
    ? shownGroups.findIndex((g) => g.id === activeMenuSection.id)
    : -1;

  return (
    <div
      ref={dragging.root}
      className={`album-collections ${busy ? "is-busy" : ""}`}
      {...dragging.events}
      data-organizing={!!dragging.drag || undefined}
      aria-busy={busy}
    >
      {(albums.length > 0 || groups.length > 0) && (
        <AlbumsOverviewToolbar
          query={searchQuery}
          onQueryChange={setSearchQuery}
          sortMode={sortMode}
          onSortModeChange={setSortMode}
          sections={baseSections.map((s) => ({
            id: s.id,
            name: s.name,
            count: s.albums.length,
          }))}
          totalAlbums={shownAlbums.length}
          activeGroupFilter={groupFilter}
          onGroupFilterChange={setGroupFilter}
          allCollapsed={allCollapsed}
          canToggleCollapseAll={visibleSections.length > 1}
          onToggleCollapseAll={toggleCollapseAll}
          compact={compact}
        />
      )}

      {visibleSections.length === 0 && isFiltered ? (
        <div className="empty-state">
          <div className="empty-icon-ring">
            <Search size={28} strokeWidth={1.3} />
          </div>
          <h2>没有找到匹配的相片集</h2>
          <p>尝试更换关键词或清除分组筛选条件。</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setSearchQuery("");
              setGroupFilter(null);
            }}
          >
            清除筛选
          </button>
        </div>
      ) : (
        visibleSections.map((section) => {
          const sectionAllSelected =
            section.albums.length > 0 &&
            section.albums.every((a) => selectedIds.has(a.id));
          const isCollapsed = !normalizedQuery && collapsed.has(section.id);

          return (
            <section
              key={section.id}
              className="album-group-section"
              data-album-group-id={section.id}
              data-album-drop={isAlbumDropTarget(section.id) || undefined}
              data-group-dragging={
                (dragging.drag?.item.kind === "group" &&
                  dragging.drag.item.id === section.id) ||
                undefined
              }
              data-sort-edge={
                dragging.drag?.item.kind === "group" &&
                dragging.drag.target === section.id
                  ? dragging.drag.after
                    ? "after"
                    : "before"
                  : undefined
              }
            >
              <header className="album-group-header">
                {section.group && !isFiltered && (
                  <button
                    type="button"
                    className="icon-btn group-drag-handle"
                    title="拖动调整分组顺序"
                    aria-label={`拖动“${section.name}”调整分组顺序`}
                    disabled={busy}
                    onPointerDown={(e) =>
                      dragging.start(e, { kind: "group", id: section.id })
                    }
                  >
                    <GripVertical size={17} />
                  </button>
                )}

                <button
                  type="button"
                  className="album-group-toggle"
                  aria-expanded={!isCollapsed}
                  aria-controls={`album-group-${section.id || "unfiled"}`}
                  onClick={() =>
                    setCollapsed((prev) => {
                      const next = new Set(prev);
                      if (next.has(section.id)) next.delete(section.id);
                      else next.add(section.id);
                      return next;
                    })
                  }
                >
                  <ChevronDown
                    size={16}
                    className={isCollapsed ? "is-collapsed" : ""}
                  />
                  <h2>{section.name}</h2>
                  <small>{section.albums.length} 个相片集</small>
                </button>

                {selecting ? (
                  section.albums.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-subtle album-group-select-btn"
                      onClick={() => toggleSectionSelection(section.albums)}
                    >
                      {sectionAllSelected ? "取消本组" : "全选本组"}
                    </button>
                  )
                ) : (
                  <div className="album-group-actions">
                    <button
                      type="button"
                      className="icon-btn album-group-add-btn"
                      title="在此分组新建相片集"
                      aria-label={`在“${section.name}”新建相片集`}
                      onClick={() =>
                        onAction({ kind: "create", groupId: section.id })
                      }
                    >
                      <Plus size={16} />
                    </button>
                    {section.group && (
                      <button
                        ref={(el) => {
                          if (el) groupMenuBtnRefs.current.set(section.id, el);
                          else groupMenuBtnRefs.current.delete(section.id);
                        }}
                        type="button"
                        className={`icon-btn album-group-more-btn${openGroupMenuId === section.id ? " is-active" : ""}`}
                        title="分组操作"
                        aria-label={`“${section.name}”分组操作`}
                        aria-haspopup={compact ? "dialog" : "menu"}
                        aria-expanded={openGroupMenuId === section.id}
                        onClick={() =>
                          setOpenGroupMenuId((curr) =>
                            curr === section.id ? null : section.id,
                          )
                        }
                      >
                        <MoreHorizontal size={16} />
                      </button>
                    )}
                  </div>
                )}

                {isAlbumDropTarget(section.id) && (
                  <span className="album-group-drop-hint">
                    <FolderInput size={14} />
                    <span>松开以移入“{section.name}”</span>
                  </span>
                )}
              </header>

              <CollapsibleRegion
                open={!isCollapsed}
                id={`album-group-${section.id || "unfiled"}`}
              >
                {section.albums.length ? (
                  <div className="album-grid">
                    {section.albums.map((album) => (
                      <AlbumGridCard
                        key={album.id}
                        album={album}
                        compact={compact}
                        onSelect={selectAlbum}
                        dragging={draggedIds.has(album.id)}
                        onAction={onAction}
                        onDrag={(e) => {
                          if (busy) return;
                          const ids =
                            selecting && selectedIds.has(album.id)
                              ? [...selectedIds]
                              : [album.id];
                          dragging.start(e, { kind: "albums", ids });
                        }}
                        selecting={selecting}
                        selected={selectedIds.has(album.id)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="album-group-empty">此分组还没有相片集</p>
                )}
              </CollapsibleRegion>
            </section>
          );
        })
      )}

      {!compact &&
        activeMenuSection?.group &&
        createPortal(
          <div
            ref={groupMenuRef}
            className="shell-popover-surface album-group-menu"
            role="menu"
            aria-label={`“${activeMenuSection.name}”分组操作`}
            style={groupMenuPos}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const grp = activeMenuSection.group!;
                setOpenGroupMenuId(null);
                onAction({ kind: "group-rename", group: grp });
              }}
            >
              <Pencil size={15} />
              <span>重命名分组</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy || activeMenuGroupIdx <= 0}
              onClick={() => void moveGroupByOffset(activeMenuSection.id, -1)}
            >
              <ArrowUp size={15} />
              <span>上移分组</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={
                busy ||
                activeMenuGroupIdx < 0 ||
                activeMenuGroupIdx >= shownGroups.length - 1
              }
              onClick={() => void moveGroupByOffset(activeMenuSection.id, 1)}
            >
              <ArrowDown size={15} />
              <span>下移分组</span>
            </button>
            <hr />
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              onClick={() => {
                const grp = activeMenuSection.group!;
                setOpenGroupMenuId(null);
                onAction({ kind: "group-delete", group: grp });
              }}
            >
              <Trash2 size={15} />
              <span>删除分组</span>
            </button>
          </div>,
          document.body,
        )}

      <MotionPresence
        present={compact && !!activeMenuSection?.group}
        variant="menu"
      >
        {compact && activeMenuSection?.group && (
          <MobileActionSheet
            title={activeMenuSection.name}
            onClose={() => setOpenGroupMenuId(null)}
          >
            <div className="mobile-view-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const grp = activeMenuSection.group!;
                  setOpenGroupMenuId(null);
                  onAction({ kind: "group-rename", group: grp });
                }}
              >
                <Pencil size={17} />
                <span>重命名分组</span>
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy || activeMenuGroupIdx <= 0}
                onClick={() => void moveGroupByOffset(activeMenuSection.id, -1)}
              >
                <ArrowUp size={17} />
                <span>上移分组</span>
              </button>
              <button
                type="button"
                className="btn"
                disabled={
                  busy ||
                  activeMenuGroupIdx < 0 ||
                  activeMenuGroupIdx >= shownGroups.length - 1
                }
                onClick={() => void moveGroupByOffset(activeMenuSection.id, 1)}
              >
                <ArrowDown size={17} />
                <span>下移分组</span>
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  const grp = activeMenuSection.group!;
                  setOpenGroupMenuId(null);
                  onAction({ kind: "group-delete", group: grp });
                }}
              >
                <Trash2 size={17} />
                <span>删除分组</span>
              </button>
            </div>
          </MobileActionSheet>
        )}
      </MotionPresence>

      <AlbumSelectionDock
        visible={selecting}
        compact={compact}
        selectedCount={selectedIds.size}
        selectableCount={visibleAlbums.length}
        busy={busy}
        onSelectAll={() =>
          onSelectedIdsChange(
            new Set(visibleAlbums.slice(0, 1000).map((a) => a.id)),
          )
        }
        onClear={() => onSelectedIdsChange(new Set())}
        onMoveToGroup={() =>
          onAction({
            kind: "move",
            albums: albums.filter((a) => selectedIds.has(a.id)),
          })
        }
        onClose={() => {
          onSelectingChange(false);
          onSelectedIdsChange(new Set());
        }}
      />
    </div>
  );
}

export function AlbumActionModal({
  state,
  groups,
  allAlbums = [],
  compact = false,
  onClose,
  onSaved,
}: {
  state: AlbumModalState;
  groups: AlbumGroup[];
  allAlbums?: AlbumItem[];
  compact?: boolean;
  onClose: () => void;
  onSaved: (album?: AlbumItem, meta?: { addedCount?: number }) => void;
}) {
  const isPresent = useIsPresent();
  usePageScrollLock(isPresent);
  const [nameInput, setNameInput] = useState(
    state.kind === "rename"
      ? state.album.name
      : state.kind === "group-rename"
        ? state.group.name
        : "",
  );
  const commonCurrentGroupId = useMemo(() => {
    if (state.kind !== "move" || state.albums.length === 0) return null;
    const first = state.albums[0]?.groupId || "";
    return state.albums.every((a) => (a.groupId || "") === first) ? first : null;
  }, [state]);

  const [groupId, setGroupId] = useState(
    state.kind === "create"
      ? state.groupId || ""
      : state.kind === "move"
        ? commonCurrentGroupId || ""
        : "",
  );
  const [albumsList, setAlbumsList] = useState<AlbumItem[]>([]);
  const [loadingList, setLoadingList] = useState(
    state.kind === "add" || state.kind === "remove",
  );
  const [choiceQuery, setChoiceQuery] = useState("");
  const [selectedAlbums, setSelectedAlbums] = useState<Set<string>>(new Set());
  const [isCreatingNew, setIsCreatingNew] = useState(
    state.kind === "create" ||
      state.kind === "rename" ||
      state.kind === "group-create" ||
      state.kind === "group-rename",
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const isPhotoPicker = state.kind === "pick";
  const isGroupName =
    state.kind === "group-create" ||
    state.kind === "group-rename" ||
    state.kind === "move";
  const isDeleting = state.kind === "delete" || state.kind === "group-delete";

  const groupAlbumCounts = useMemo(() => {
    const counts: Record<string, number> = { "": 0 };
    for (const g of groups) counts[g.id] = 0;
    const validGroupIds = new Set(groups.map((g) => g.id));
    for (const alb of allAlbums) {
      const key = validGroupIds.has(alb.groupId) ? alb.groupId : "";
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [allAlbums, groups]);

  const modalTitle =
    state.kind === "group-delete"
      ? "删除分组"
      : state.kind === "group-rename"
        ? "重命名分组"
        : state.kind === "group-create" || (state.kind === "move" && isCreatingNew)
          ? "新建分组"
          : state.kind === "move"
            ? "移动到分组"
            : state.kind === "remove"
              ? "移出相片集"
              : state.kind === "pick"
                ? "添加照片"
                : state.kind === "rename"
                  ? "重命名相片集"
                  : state.kind === "delete"
                    ? "删除相片集"
                    : isCreatingNew
                      ? "新建相片集"
                      : "添加到相片集";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        isPresent &&
        e.key === "Escape" &&
        !e.isComposing &&
        !e.defaultPrevented &&
        !busy
      ) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose, isPresent]);

  useEffect(() => {
    if (isPresent && isCreatingNew) inputRef.current?.focus();
  }, [isCreatingNew, isPresent]);

  useEffect(() => {
    if (state.kind !== "add" && state.kind !== "remove") return;
    let alive = true;
    requestJson<AlbumItem[]>(
      state.kind === "remove" ? "albums/common" : "albums",
      state.kind === "remove" ? { assets: state.assets } : undefined,
    )
      .then((res) => {
        if (alive) setAlbumsList(res);
      })
      .catch((err) => {
        if (alive) setErrorMsg(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (alive) setLoadingList(false);
      });
    return () => {
      alive = false;
    };
  }, [state]);

  const filteredChoiceSections = useMemo(() => {
    if (state.kind !== "add" && state.kind !== "remove") return [];
    const q = choiceQuery.trim().toLowerCase();
    const sections = buildAlbumSections(albumsList, groups, {
      includeEmptyGroups: false,
      includeEmptyUngrouped: false,
    });
    if (!q) return sections;
    return sections
      .map((section) => {
        const groupMatches = section.name.toLowerCase().includes(q);
        const matchedAlbums = groupMatches
          ? section.albums
          : section.albums.filter((alb) => alb.name.toLowerCase().includes(q));
        return { ...section, albums: matchedAlbums };
      })
      .filter((section) => section.albums.length > 0);
  }, [albumsList, groups, choiceQuery, state.kind]);

  async function commitAction() {
    if (busy) return;
    setBusy(true);
    setErrorMsg("");
    try {
      if (state.kind === "remove") {
        if (!selectedAlbums.size) {
          setBusy(false);
          return;
        }
        await requestJson(
          "albums/assets",
          { albums: [...selectedAlbums], assets: state.assets },
          "DELETE",
        );
        onSaved();
      } else if (state.kind === "add" && !isCreatingNew) {
        const targets = [...selectedAlbums];
        if (!targets.length) {
          setBusy(false);
          return;
        }
        const results = await Promise.allSettled(
          targets.map((id) =>
            requestJson<AlbumItem>(`albums/${id}/assets`, { assets: state.assets }),
          ),
        );
        const failedIds: string[] = [];
        let lastUpdated: AlbumItem | undefined;
        let firstError = "";
        results.forEach((res, idx) => {
          if (res.status === "fulfilled") {
            lastUpdated = res.value;
          } else {
            failedIds.push(targets[idx]);
            if (!firstError) {
              firstError =
                res.reason instanceof Error ? res.reason.message : String(res.reason);
            }
          }
        });
        if (failedIds.length > 0) {
          setSelectedAlbums(new Set(failedIds));
          setErrorMsg(
            failedIds.length === targets.length
              ? firstError || "添加失败，请重试"
              : `有 ${failedIds.length} 个相片集添加失败（${firstError}），其余已完成`,
          );
          setBusy(false);
          return;
        }
        onSaved(lastUpdated, { addedCount: targets.length });
      } else if (state.kind === "group-delete") {
        await requestJson(`album-groups/${state.group.id}`, undefined, "DELETE");
        onSaved();
      } else if (state.kind === "group-rename") {
        await requestJson(
          `album-groups/${state.group.id}`,
          { name: nameInput.trim() },
          "PATCH",
        );
        onSaved();
      } else if (
        state.kind === "group-create" ||
        (state.kind === "move" && isCreatingNew)
      ) {
        await requestJson("album-groups", {
          name: nameInput.trim(),
          albums: state.kind === "move" ? state.albums.map((a) => a.id) : [],
        });
        onSaved();
      } else if (state.kind === "move") {
        await requestJson(
          "albums/group",
          {
            albums: state.albums.map((a) => a.id),
            groupId: groupId || null,
          },
          "PATCH",
        );
        onSaved();
      } else if (state.kind === "delete") {
        await requestJson(`albums/${state.album.id}`, undefined, "DELETE");
        onSaved();
      } else if (state.kind === "rename") {
        const updated = await requestJson<AlbumItem>(
          `albums/${state.album.id}`,
          { name: nameInput.trim() },
          "PATCH",
        );
        onSaved(updated);
      } else {
        const initialAssets =
          state.kind === "create" || state.kind === "add"
            ? state.assets || []
            : [];
        const created = await requestJson<AlbumItem>("albums", {
          name: nameInput.trim(),
          assets: initialAssets,
          groupId,
        });
        onSaved(created);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const safeDismiss = () => {
    if (!busy) onClose();
  };

  return (
    <div className="modal-scrim album-scrim" onClick={safeDismiss}>
      <section
        className={`modal-card album-modal ${isPhotoPicker ? "photo-picker-modal" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={modalTitle}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-header">
          <h2>{modalTitle}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭相片集弹窗"
            disabled={busy}
            onClick={safeDismiss}
          >
            <X size={20} />
          </button>
        </header>

        {state.kind === "pick" ? (
          <AlbumPhotoPickerBody
            album={state.album}
            busy={busy}
            setBusy={setBusy}
            onClose={onClose}
            onSaved={onSaved}
          />
        ) : (
          <>
            <div className="modal-body" key={isCreatingNew ? "name" : state.kind}>
              {state.kind === "group-delete" ? (
                <div className="album-danger-note">
                  <AlertTriangle size={18} />
                  <div>
                    <strong>确认删除“{state.group.name}”分组？</strong>
                    <p>分组内的相片集将自动移至“未分组”，所有相片集与照片均完整保留。</p>
                  </div>
                </div>
              ) : state.kind === "delete" ? (
                <div className="album-danger-note">
                  <AlertTriangle size={18} />
                  <div>
                    <strong>确认删除“{state.album.name}”？</strong>
                    <p>仅移除该相片集，所有照片与原件仍保留在照片库中。</p>
                  </div>
                </div>
              ) : isCreatingNew ? (
                <form
                  id="album-name-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void commitAction();
                  }}
                >
                  {(state.kind === "move" || state.kind === "add") && (
                    <button
                      type="button"
                      className="album-back-link"
                      disabled={busy}
                      onClick={() => {
                        setIsCreatingNew(false);
                        setErrorMsg("");
                      }}
                    >
                      <ArrowLeft size={14} />
                      <span>
                        {state.kind === "move"
                          ? "返回选择已有分组"
                          : "返回选择已有相片集"}
                      </span>
                    </button>
                  )}

                  <label className="album-name-field">
                    <span className="filter-field-label">
                      {isGroupName ? "分组名称" : "相片集名称"}
                    </span>
                    <input
                      ref={inputRef}
                      aria-label={isGroupName ? "分组名称" : "相片集名称"}
                      placeholder="输入名称"
                      value={nameInput}
                      maxLength={100}
                      disabled={busy}
                      onChange={(e) => setNameInput(e.target.value)}
                    />
                  </label>

                  {!isGroupName && state.kind !== "rename" && groups.length > 0 && (
                    <AlbumGroupFieldCustom
                      label="所属分组"
                      groups={groups}
                      value={groupId}
                      disabled={busy}
                      groupAlbumCounts={groupAlbumCounts}
                      onChange={setGroupId}
                    />
                  )}

                  {state.kind === "move" && (
                    <p className="album-modal-note">
                      创建后将同时移入已选的 {state.albums.length} 个相片集。
                    </p>
                  )}
                  {state.kind === "add" && (
                    <p className="album-modal-note">
                      创建后将同时添加已选的 {state.assets.length} 项。
                    </p>
                  )}
                </form>
              ) : state.kind === "move" ? (
                <>
                  <p className="album-modal-note">
                    {state.albums.length === 1
                      ? `为“${state.albums[0].name}”选择目标分组`
                      : `将已选的 ${state.albums.length} 个相片集移动到分组`}
                  </p>
                  <div className="album-group-radio-list" role="radiogroup" aria-label="目标分组">
                    {groups.map((grp) => {
                      const active = groupId === grp.id;
                      const isCurrent = commonCurrentGroupId === grp.id;
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={busy}
                          className={`album-group-option ${active ? "is-selected" : ""}`}
                          onClick={() => setGroupId(grp.id)}
                        >
                          <Folder size={17} />
                          <span className="album-group-option-meta">
                            <strong>{grp.name}</strong>
                            <small>{groupAlbumCounts[grp.id] ?? 0} 个相片集</small>
                          </span>
                          {isCurrent && (
                            <span className="album-group-current-pill">当前</span>
                          )}
                          <span className="album-choice-radio" aria-hidden="true">
                            {active && <Check size={13} strokeWidth={2.5} />}
                          </span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={groupId === ""}
                      disabled={busy}
                      className={`album-group-option ${groupId === "" ? "is-selected" : ""}`}
                      onClick={() => setGroupId("")}
                    >
                      <Inbox size={17} />
                      <span className="album-group-option-meta">
                        <strong>未分组</strong>
                        <small>{groupAlbumCounts[""] ?? 0} 个相片集</small>
                      </span>
                      {commonCurrentGroupId === "" && (
                        <span className="album-group-current-pill">当前</span>
                      )}
                      <span className="album-choice-radio" aria-hidden="true">
                        {groupId === "" && <Check size={13} strokeWidth={2.5} />}
                      </span>
                    </button>
                  </div>

                  <button
                    type="button"
                    className="album-inline-create-group"
                    disabled={busy}
                    onClick={() => {
                      setIsCreatingNew(true);
                      setErrorMsg("");
                    }}
                  >
                    <Plus size={15} />
                    <span>新建分组并移入</span>
                  </button>
                </>
              ) : (
                <>
                  <p className="album-modal-note">
                    {state.kind === "remove"
                      ? `选择要移出的相片集（${state.assets.length} 项共同所在）`
                      : `选择要将 ${state.kind === "add" ? state.assets.length : 0} 项添加到的相片集（可多选）`}
                  </p>

                  {albumsList.length > 0 && (
                    <div className="album-choice-search">
                      <Search size={15} />
                      <input
                        type="search"
                        aria-label="搜索相片集或分组"
                        placeholder="搜索相片集或分组…"
                        value={choiceQuery}
                        disabled={busy}
                        onChange={(e) => setChoiceQuery(e.target.value)}
                      />
                      {choiceQuery && (
                        <button
                          type="button"
                          aria-label="清空搜索"
                          onClick={() => setChoiceQuery("")}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  )}

                  {loadingList ? (
                    <div className="loading-inline">
                      <LoaderCircle className="spin" size={20} />
                      <span>正在加载</span>
                    </div>
                  ) : (
                    <div className="album-choice-list">
                      {filteredChoiceSections.map((section) => (
                        <div
                          key={section.id || "__ungrouped"}
                          className="album-choice-group"
                        >
                          {(filteredChoiceSections.length > 1 || groups.length > 0) && (
                            <div className="album-choice-group-heading">
                              <FolderOpen size={13} />
                              <span>{section.name}</span>
                            </div>
                          )}
                          {section.albums.map((alb) => {
                            const checked = selectedAlbums.has(alb.id);
                            return (
                              <button
                                type="button"
                                key={alb.id}
                                disabled={busy}
                                aria-pressed={checked}
                                onClick={() => {
                                  setSelectedAlbums((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(alb.id)) next.delete(alb.id);
                                    else if (next.size < 1000) next.add(alb.id);
                                    return next;
                                  });
                                }}
                              >
                                <AlbumCoverThumb album={alb} />
                                <span className="album-choice-meta">
                                  <strong>{alb.name}</strong>
                                  <small>{formatAlbumCounts(alb)}</small>
                                </span>
                                <span className="album-choice-check" aria-hidden="true">
                                  {checked && <Check size={14} strokeWidth={2.5} />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ))}

                      {!filteredChoiceSections.length && !errorMsg && (
                        <p className="album-modal-note">
                          {choiceQuery.trim()
                            ? "没有符合条件的相片集。"
                            : state.kind === "remove"
                              ? "所选照片没有共同所在的相片集。"
                              : "还没有相片集，新建一个开始整理。"}
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}

              {errorMsg && (
                <div className="inline-alert" role="alert">
                  {errorMsg}
                </div>
              )}
            </div>

            <footer className="modal-footer">
              {state.kind === "add" && !isCreatingNew ? (
                <button
                  type="button"
                  className="btn"
                  disabled={busy || loadingList}
                  onClick={() => {
                    setIsCreatingNew(true);
                    setErrorMsg("");
                  }}
                >
                  <Plus size={15} />
                  <span>新建相片集</span>
                </button>
              ) : (
                <span />
              )}

              <div className="modal-footer-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={safeDismiss}
                >
                  取消
                </button>

                {state.kind === "remove" ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || loadingList || !selectedAlbums.size}
                    onClick={() => void commitAction()}
                  >
                    {busy
                      ? "正在移出"
                      : `移出${selectedAlbums.size ? ` (${selectedAlbums.size})` : ""}`}
                  </button>
                ) : isDeleting ? (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busy}
                    onClick={() => void commitAction()}
                  >
                    {state.kind === "group-delete" ? "删除分组" : "删除相片集"}
                  </button>
                ) : isCreatingNew ? (
                  <button
                    type="submit"
                    form="album-name-form"
                    className="btn btn-primary"
                    disabled={busy || !nameInput.trim()}
                  >
                    {busy
                      ? "正在保存"
                      : state.kind === "rename" || state.kind === "group-rename"
                        ? "保存"
                        : "创建"}
                  </button>
                ) : state.kind === "move" ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={
                      busy ||
                      (commonCurrentGroupId !== null &&
                        groupId === commonCurrentGroupId)
                    }
                    onClick={() => void commitAction()}
                  >
                    {busy ? "正在移动" : "移动"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || loadingList || !selectedAlbums.size}
                    onClick={() => void commitAction()}
                  >
                    {busy
                      ? "正在添加"
                      : selectedAlbums.size
                        ? `添加到 ${selectedAlbums.size} 个相片集`
                        : "添加"}
                  </button>
                )}
              </div>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}

const PICKER_KIND_OPTIONS: { value: "" | "photo" | "live" | "video"; label: string }[] = [
  { value: "", label: "全部" },
  { value: "photo", label: "照片" },
  { value: "live", label: "实况" },
  { value: "video", label: "视频" },
];

function AlbumPhotoPickerBody({
  album,
  busy,
  setBusy,
  onClose,
  onSaved,
}: {
  album: AlbumItem;
  busy: boolean;
  setBusy: (b: boolean) => void;
  onClose: () => void;
  onSaved: (album: AlbumItem) => void;
}) {
  const [candidates, setCandidates] = useState<CatalogAsset[]>([]);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [unfiledOnly, setUnfiledOnly] = useState(false);
  const [kindFilter, setKindFilter] = useState<"" | "photo" | "live" | "video">("");
  const [nextCursor, setNextCursor] = useState("");
  const [chosenIds, setChosenIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const reqIdRef = useRef(0);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchInput), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  async function fetchCandidates(cursor = "") {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setErrorMsg("");
    try {
      const params = new URLSearchParams({
        excludeAlbum: album.id,
      });
      if (debouncedQuery) params.set("q", debouncedQuery);
      if (cursor) params.set("cursor", cursor);
      if (unfiledOnly) params.set("albumState", "none");
      if (kindFilter) params.set("kind", kindFilter);

      const page = await requestJson<{ items: CatalogAsset[]; next: string }>(
        `assets?${params.toString()}`,
      );
      if (reqId !== reqIdRef.current) return;
      setCandidates((prev) =>
        cursor
          ? [...prev, ...page.items.filter((a) => !prev.some((b) => a.id === b.id))]
          : page.items,
      );
      setNextCursor(page.next);
    } catch (err) {
      if (reqId === reqIdRef.current) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    setCandidates([]);
    setNextCursor("");
    void fetchCandidates();
    return () => {
      ++reqIdRef.current;
    };
  }, [debouncedQuery, unfiledOnly, kindFilter, album.id]);

  useEffect(() => {
    const root = scrollBodyRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || !nextCursor || loading || errorMsg) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void fetchCandidates(nextCursor);
        }
      },
      { root, rootMargin: "240px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [nextCursor, loading, errorMsg]);

  function togglePick(id: string) {
    setChosenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < 1000) next.add(id);
      return next;
    });
  }

  function toggleDay(dayAssets: CatalogAsset[]) {
    const allSelected =
      dayAssets.length > 0 && dayAssets.every((a) => chosenIds.has(a.id));
    setChosenIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const a of dayAssets) next.delete(a.id);
      } else {
        for (const a of dayAssets) {
          if (next.size >= 1000) break;
          next.add(a.id);
        }
      }
      return next;
    });
  }

  async function submitPicked() {
    if (busy) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const updated = await requestJson<AlbumItem>(`albums/${album.id}/assets`, {
        assets: [...chosenIds],
      });
      onSaved(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const dayGroups = useMemo(() => groupAssetsByDay(candidates), [candidates]);

  return (
    <>
      <div className="modal-body photo-picker-body" ref={scrollBodyRef}>
        <div className="picker-toolbar-stack">
          <div className="picker-toolbar-top">
            <p className="album-modal-note">选择照片加入“{album.name}”</p>
            <div className="search-box picker-search-box">
              <Search size={15} />
              <input
                type="search"
                aria-label="搜索可添加的照片"
                placeholder="搜索文件名、相机…"
                value={searchInput}
                disabled={busy}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              {searchInput && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setSearchInput("")}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <div className="picker-filter-row">
            <button
              type="button"
              className={`picker-filter-pill ${unfiledOnly ? "is-active" : ""}`}
              aria-pressed={unfiledOnly}
              disabled={busy}
              onClick={() => setUnfiledOnly((v) => !v)}
            >
              仅未归入相片集
            </button>

            <div className="picker-kind-pills" role="group" aria-label="媒体类型">
              {PICKER_KIND_OPTIONS.map((opt) => (
                <button
                  key={opt.value || "all"}
                  type="button"
                  className={`picker-filter-pill ${kindFilter === opt.value ? "is-active" : ""}`}
                  aria-pressed={kindFilter === opt.value}
                  disabled={busy}
                  onClick={() => setKindFilter(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="inline-alert" role="alert">
            <span>{errorMsg}</span>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void fetchCandidates(candidates.length ? nextCursor : "")}
            >
              重试
            </button>
          </div>
        )}

        {!candidates.length && !loading && !errorMsg && (
          <p className="album-modal-note">
            {debouncedQuery || unfiledOnly || kindFilter
              ? "没有符合当前筛选条件的可添加照片。"
              : "没有可添加的照片，已有项目不会重复显示。"}
          </p>
        )}

        {dayGroups.map((day) => {
          const dayAllSelected =
            day.assets.length > 0 && day.assets.every((a) => chosenIds.has(a.id));
          return (
            <div key={day.key} className="picker-day-section">
              <div className="picker-day-header">
                <strong>
                  {day.label}
                  <small>{day.assets.length} 项</small>
                </strong>
                <button
                  type="button"
                  className="picker-day-select"
                  disabled={busy}
                  onClick={() => toggleDay(day.assets)}
                >
                  {dayAllSelected ? "取消当日" : "全选当日"}
                </button>
              </div>
              <div className={`photo-grid picker-grid ${busy ? "is-busy" : ""}`}>
                {day.assets.map((asset) => (
                  <PhotoTile
                    key={asset.id}
                    asset={asset}
                    selected={chosenIds.has(asset.id)}
                    selecting
                    disabled={busy}
                    onClick={() => {
                      if (!busy) togglePick(asset.id);
                    }}
                    onToggleSelect={() => {
                      if (!busy) togglePick(asset.id);
                    }}
                  />
                ))}
              </div>
            </div>
          );
        })}

        <div ref={sentinelRef} className="picker-sentinel" aria-hidden="true" />

        {loading ? (
          <div className="loading-inline">
            <LoaderCircle className="spin" size={20} />
            <span>正在加载</span>
          </div>
        ) : (
          nextCursor && (
            <button
              type="button"
              className="btn picker-more-btn"
              disabled={busy}
              onClick={() => void fetchCandidates(nextCursor)}
            >
              加载更多
            </button>
          )
        )}
      </div>

      <footer className="modal-footer">
        <span className="picker-selection-summary">
          <Check size={15} />
          <span>
            已选 {chosenIds.size} 项
            {chosenIds.size === 1000 ? "（已达单次上限）" : ""}
          </span>
          {chosenIds.size > 0 && (
            <button
              type="button"
              className="picker-clear-btn"
              disabled={busy}
              onClick={() => setChosenIds(new Set())}
            >
              清空选择
            </button>
          )}
        </span>
        <div className="modal-footer-actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !chosenIds.size}
            onClick={() => void submitPicked()}
          >
            {busy
              ? "正在添加"
              : chosenIds.size
                ? `添加 ${chosenIds.size} 项`
                : "添加"}
          </button>
        </div>
      </footer>
    </>
  );
}
