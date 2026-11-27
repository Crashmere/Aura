import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import type { AlbumGroup } from "../../core/types";

/**
 * Custom searchable group selector replacing native <select> inside AlbumActionModal.
 * Layered Esc: closes dropdown first via window capture listener without dismissing parent modal.
 */
export function AlbumGroupFieldCustom({
  label,
  groups,
  value,
  disabled,
  onChange,
  groupAlbumCounts,
}: {
  label: string;
  groups: AlbumGroup[];
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
  groupAlbumCounts?: Record<string, number>;
}) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedLabel = useMemo(() => {
    if (!value) return "未分组";
    return groups.find((g) => g.id === value)?.name || "未分组";
  }, [groups, value]);

  const filteredGroups = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, keyword]);

  const showUngrouped =
    !keyword.trim() || "未分组".includes(keyword.trim().toLowerCase());

  useEffect(() => {
    if (!open) {
      setKeyword("");
      return;
    }
    const timer = window.setTimeout(() => searchRef.current?.focus(), 10);
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !rootRef.current?.contains(e.target)) {
        setOpen(false);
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
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <div className="album-name-field" ref={rootRef}>
      <span className="filter-field-label">{label}</span>
      <div className="filter-searchable-select">
        <button
          type="button"
          className={`filter-select-trigger ${value ? "is-filter-active" : ""}`}
          aria-label={label}
          aria-haspopup="listbox"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
        >
          <span>{selectedLabel}</span>
          <ChevronDown size={14} className={open ? "is-open" : ""} />
        </button>

        {open && (
          <div className="filter-select-menu" role="listbox" aria-label={label}>
            {groups.length > 6 && (
              <div className="filter-select-search">
                <Search size={13} />
                <input
                  ref={searchRef}
                  type="text"
                  placeholder="搜索分组…"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
              </div>
            )}
            <div className="filter-select-options">
              {showUngrouped && (
                <button
                  type="button"
                  role="option"
                  aria-selected={value === ""}
                  className={value === "" ? "is-selected" : ""}
                  onClick={() => {
                    onChange("");
                    setOpen(false);
                  }}
                >
                  <span>
                    未分组
                    {groupAlbumCounts && groupAlbumCounts[""] !== undefined
                      ? ` (${groupAlbumCounts[""]})`
                      : ""}
                  </span>
                  {value === "" && <Check size={14} />}
                </button>
              )}
              {filteredGroups.map((group) => {
                const isSelected = value === group.id;
                const count = groupAlbumCounts?.[group.id];
                return (
                  <button
                    key={group.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={isSelected ? "is-selected" : ""}
                    onClick={() => {
                      onChange(group.id);
                      setOpen(false);
                    }}
                  >
                    <span>
                      {group.name}
                      {count !== undefined ? ` (${count})` : ""}
                    </span>
                    {isSelected && <Check size={14} />}
                  </button>
                );
              })}
              {!showUngrouped && !filteredGroups.length && (
                <div className="filter-select-empty">没有匹配的分组</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
