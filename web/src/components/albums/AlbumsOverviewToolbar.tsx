import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Search,
  X,
} from "lucide-react";
import { ALBUM_SORT_OPTIONS, type AlbumSortMode } from "./albumHelpers";

export function AlbumsOverviewToolbar({
  query,
  onQueryChange,
  sortMode,
  onSortModeChange,
  sections,
  totalAlbums,
  activeGroupFilter,
  onGroupFilterChange,
  allCollapsed,
  canToggleCollapseAll,
  onToggleCollapseAll,
  compact,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  sortMode: AlbumSortMode;
  onSortModeChange: (next: AlbumSortMode) => void;
  sections: { id: string; name: string; count: number }[];
  totalAlbums: number;
  activeGroupFilter: string | null;
  onGroupFilterChange: (groupId: string | null) => void;
  allCollapsed: boolean;
  canToggleCollapseAll: boolean;
  onToggleCollapseAll: () => void;
  compact: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const sortBtnRef = useRef<HTMLButtonElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const [sortOpen, setSortOpen] = useState(false);
  const [sortPos, setSortPos] = useState({ top: 0, left: 0 });

  useEffect(() => {
    if (compact) return;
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
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [compact]);

  useLayoutEffect(() => {
    if (!sortOpen) return;
    const anchor = sortBtnRef.current;
    const menu = sortMenuRef.current;
    if (!anchor || !menu) return;
    const rect = anchor.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    setSortPos({
      left: Math.max(12, Math.min(rect.right - menuRect.width, window.innerWidth - menuRect.width - 12)),
      top:
        rect.bottom + menuRect.height + 8 <= window.innerHeight - 12
          ? rect.bottom + 6
          : Math.max(12, rect.top - menuRect.height - 6),
    });
  }, [sortOpen]);

  useEffect(() => {
    if (!sortOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        e.target instanceof Node &&
        !sortBtnRef.current?.contains(e.target) &&
        !sortMenuRef.current?.contains(e.target)
      ) {
        setSortOpen(false);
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
        setSortOpen(false);
      }
    };
    const onDismiss = () => setSortOpen(false);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("scroll", onDismiss, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("scroll", onDismiss, true);
    };
  }, [sortOpen]);

  const activeSortLabel =
    ALBUM_SORT_OPTIONS.find((opt) => opt.value === sortMode)?.label || "默认顺序";

  return (
    <div className="albums-overview-toolbar" role="region" aria-label="相片集筛选与排序">
      <div className="albums-toolbar-main">
        <div className="albums-search-box">
          <Search size={15} />
          <input
            ref={inputRef}
            type="search"
            aria-label="搜索相片集或分组"
            placeholder="搜索相片集或分组…"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                if (query) {
                  onQueryChange("");
                } else {
                  inputRef.current?.blur();
                }
              }
            }}
          />
          {query ? (
            <button
              type="button"
              aria-label="清空相片集搜索"
              onClick={() => onQueryChange("")}
            >
              <X size={14} />
            </button>
          ) : (
            !compact && (
              <kbd className="header-search-kbd" aria-hidden="true">
                /
              </kbd>
            )
          )}
        </div>

        <div className="albums-toolbar-actions">
          {canToggleCollapseAll && (
            <button
              type="button"
              className="btn btn-subtle albums-collapse-all-btn"
              onClick={onToggleCollapseAll}
              title={allCollapsed ? "展开全部分组" : "折叠全部分组"}
            >
              {allCollapsed ? <ChevronsUpDown size={15} /> : <ChevronsDownUp size={15} />}
              <span>{allCollapsed ? "全部展开" : "全部折叠"}</span>
            </button>
          )}

          <div className="albums-sort-control">
            <button
              ref={sortBtnRef}
              type="button"
              className={`btn ${sortMode !== "default" ? "btn-active-filter" : ""}`}
              aria-haspopup="menu"
              aria-expanded={sortOpen}
              onClick={() => setSortOpen((v) => !v)}
            >
              <ArrowUpDown size={14} />
              <span>{activeSortLabel}</span>
              <ChevronDown size={14} className={sortOpen ? "is-open" : ""} />
            </button>
          </div>
        </div>
      </div>

      {sections.length >= 2 && (
        <div className="albums-group-pills" role="tablist" aria-label="按分组快速筛选">
          <button
            type="button"
            role="tab"
            aria-selected={activeGroupFilter === null}
            className={`albums-group-pill ${activeGroupFilter === null ? "is-active" : ""}`}
            onClick={() => onGroupFilterChange(null)}
          >
            <span>全部</span>
            <small>{totalAlbums}</small>
          </button>
          {sections.map((section) => {
            const active = activeGroupFilter === section.id;
            return (
              <button
                key={section.id || "__ungrouped"}
                type="button"
                role="tab"
                aria-selected={active}
                className={`albums-group-pill ${active ? "is-active" : ""}`}
                onClick={() => onGroupFilterChange(active ? null : section.id)}
              >
                <span>{section.name}</span>
                <small>{section.count}</small>
              </button>
            );
          })}
        </div>
      )}

      {sortOpen &&
        createPortal(
          <div
            ref={sortMenuRef}
            className="shell-popover-surface albums-sort-menu"
            role="menu"
            aria-label="相片集排序方式"
            style={sortPos}
          >
            {ALBUM_SORT_OPTIONS.map((opt) => {
              const selected = opt.value === sortMode;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={selected ? "is-selected" : ""}
                  onClick={() => {
                    onSortModeChange(opt.value);
                    setSortOpen(false);
                  }}
                >
                  <span>{opt.label}</span>
                  {selected && <Check size={14} />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
