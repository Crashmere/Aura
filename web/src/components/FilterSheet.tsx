import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  FileImage,
  Layers3,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { formatIsoDayLocal, requestJson } from "../core/client";
import { CollapsibleRegion, useIsPresent } from "../core/motion";
import { useCompactShell, usePageScrollLock } from "../core/photo-view";
import type { WorkspaceViewId } from "../core/types";
import {
  type ActiveFilterChip,
  createEmptyFilters,
  FILTER_ENUM_OPTIONS,
  formatDateRangeLabel,
  type FilterParameterKey,
  type LibraryFilterDraft,
} from "../core/workspace";
import { MonthScrubberBar } from "./gallery/MonthScrubberBar";

export function ActiveFiltersBar({
  query,
  from,
  to,
  chips,
  isAlbumOverview,
  matchedSummary,
  onClearSearch,
  onClearDates,
  onClearChip,
  onClearAll,
}: {
  query: string;
  from: string;
  to: string;
  chips: ActiveFilterChip[];
  isAlbumOverview: boolean;
  matchedSummary?: string | null;
  onClearSearch: () => void;
  onClearDates: () => void;
  onClearChip: (keys: FilterParameterKey[]) => void;
  onClearAll: () => void;
}) {
  return (
    <div className="active-filters-strip" aria-label="当前筛选条件">
      <div className="active-filters-chips">
        {query && (
          <button type="button" onClick={onClearSearch} aria-label="清除搜索条件">
            <Search size={13} />
            <span>{query}</span>
            <X size={13} />
          </button>
        )}
        {(from || to) && !isAlbumOverview && (
          <button type="button" onClick={onClearDates} aria-label="清除日期条件">
            <CalendarDays size={13} />
            <span>{formatDateRangeLabel(from, to)}</span>
            <X size={13} />
          </button>
        )}
        {!isAlbumOverview &&
          chips.map((chip) => (
            <button
              type="button"
              key={chip.keys.join("-")}
              aria-label={`清除${chip.text}`}
              onClick={() => onClearChip(chip.keys)}
            >
              <span>{chip.text}</span>
              <X size={13} />
            </button>
          ))}
        <button type="button" className="clear-filters-btn" onClick={onClearAll}>
          清除筛选
        </button>
      </div>
      {matchedSummary && (
        <span className="active-filters-summary" aria-live="polite">
          {matchedSummary}
        </span>
      )}
    </div>
  );
}

function FilterChoiceField({
  label,
  value,
  options,
  onChange,
  disabled = false,
  className = "",
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <fieldset className={`filter-field filter-choice-field ${className}`} disabled={disabled}>
      <legend>{label}</legend>
      <div className="filter-presets filter-choice-options">
        {options.map(([id, text]) => {
          const isSelected = value === id;
          const stateClass = isSelected
            ? id === ""
              ? "is-default-active"
              : "is-filter-active"
            : "";
          return (
            <button
              key={id}
              type="button"
              className={stateClass}
              aria-pressed={isSelected}
              onClick={() => onChange(id)}
            >
              {text}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Keyword-searchable dropdown replacing native <select> for equipment lists. */
function SearchableSelectField({
  label,
  value,
  options,
  loading,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  loading: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedLabel =
    options.find(([id]) => id === value)?.[1] ||
    (value.startsWith("value:") ? value.slice(6) : `全部${label}`);
  const isFiltered = value !== "";

  useEffect(() => {
    if (!open) {
      setKeyword("");
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onPointerDown = (ev: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !ev.isComposing) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      ([id, text]) => id === "" || text.toLowerCase().includes(q),
    );
  }, [options, keyword]);

  return (
    <div className="filter-field filter-searchable-select" ref={rootRef}>
      <span className="filter-field-label">{label}</span>
      <button
        type="button"
        className={`filter-select-trigger ${isFiltered ? "is-filter-active" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={loading}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{selectedLabel}</span>
        <ChevronDown size={14} className={open ? "is-open" : undefined} />
      </button>

      {open && (
        <div className="filter-select-menu" role="listbox" aria-label={label}>
          <div className="filter-select-search">
            <Search size={13} />
            <input
              ref={inputRef}
              type="search"
              placeholder={`搜索${label}…`}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            {keyword && (
              <button
                type="button"
                aria-label="清空关键词"
                onClick={() => setKeyword("")}
              >
                <X size={12} />
              </button>
            )}
          </div>
          <div className="filter-select-options">
            {filteredOptions.length > 0 ? (
              filteredOptions.map(([id, text]) => {
                const selected = id === value;
                return (
                  <button
                    type="button"
                    key={id || "__all__"}
                    role="option"
                    aria-selected={selected}
                    className={selected ? "is-selected" : undefined}
                    onClick={() => {
                      onChange(id);
                      setOpen(false);
                    }}
                  >
                    <span>{text}</span>
                    {selected && <Check size={13} />}
                  </button>
                );
              })
            ) : (
              <div className="filter-select-empty">无匹配{label}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function FilterSheet({
  value,
  anchorRef,
  view,
  isAlbumDetail,
  onApply,
  onClose,
  months = [],
}: {
  value: LibraryFilterDraft;
  anchorRef: RefObject<HTMLButtonElement | null>;
  view: WorkspaceViewId;
  isAlbumDetail: boolean;
  onApply: (draft: LibraryFilterDraft) => void;
  onClose: () => void;
  months?: { month: string; count: number }[];
}) {
  const compact = useCompactShell();
  usePageScrollLock();
  const isPresent = useIsPresent();
  const [draft, setDraft] = useState<LibraryFilterDraft>(value);
  const [mbInputs, setMbInputs] = useState({
    minSize: value.minSize ? String(Number((Number(value.minSize) / 1048576).toFixed(6))) : "",
    maxSize: value.maxSize ? String(Number((Number(value.maxSize) / 1048576).toFixed(6))) : "",
  });
  const [equipment, setEquipment] = useState<{
    cameras: string[];
    lenses: string[];
  }>();
  const [equipError, setEquipError] = useState("");
  const [equipLoading, setEquipLoading] = useState(true);
  const [retrySeq, setRetrySeq] = useState(0);

  const hideKind = view === "videos" || view === "live";
  const hideAlbumState = isAlbumDetail;
  const hideVersions = view === "automatic";
  const hideGrouping = view === "automatic" || view === "merged";
  const hideSimilarity = view === "trash";

  const countVersionsSection = (d: LibraryFilterDraft) =>
    [
      hideVersions ? "" : d.versions,
      hideGrouping ? "" : d.grouping,
      hideSimilarity ? "" : d.dhashState,
      hideSimilarity ? "" : d.dinoState,
      !hideSimilarity && (d.minDHashCount || d.maxDHashCount) ? "1" : "",
      !hideSimilarity && (d.minDINOCount || d.maxDINOCount) ? "1" : "",
    ].filter(Boolean).length;

  const countSpecsSection = (d: LibraryFilterDraft) =>
    [
      d.minMP || d.maxMP ? "1" : "",
      d.minSize || d.maxSize ? "1" : "",
      d.addedFrom || d.addedTo ? "1" : "",
      d.status,
    ].filter(Boolean).length;

  const [versionsOpen, setVersionsOpen] = useState(() => countVersionsSection(value) > 0);
  const [specsOpen, setSpecsOpen] = useState(() => countSpecsSection(value) > 0);

  useEffect(() => {
    let alive = true;
    setEquipLoading(true);
    setEquipError("");
    requestJson<{ cameras: string[]; lenses: string[] }>("filter-options")
      .then((res) => {
        if (alive) setEquipment(res);
      })
      .catch((err) => {
        if (alive) setEquipError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (alive) setEquipLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [retrySeq]);

  const [coords, setCoords] = useState({ top: 96, right: 24, maxHeight: 660 });
  const sheetRef = useRef<HTMLElement>(null);

  const updateField = (key: keyof LibraryFilterDraft, nextVal: string) => {
    setDraft((prev) => ({ ...prev, [key]: nextVal }));
  };

  useEffect(() => {
    const prev = document.activeElement;
    sheetRef.current?.focus({ preventScroll: true });
    return () => {
      if (prev instanceof HTMLElement && prev.isConnected) {
        prev.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (!isPresent) return;
      if (e.key === "Escape" && !e.isComposing) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKey, true);
    return () => document.removeEventListener("keydown", handleKey, true);
  });

  useLayoutEffect(() => {
    const updatePosition = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      const width = Math.min(580, window.innerWidth - 32);
      const top = Math.max(16, Math.min((rect?.bottom || 76) + 10, window.innerHeight - 420));
      const left = Math.max(16, Math.min(rect?.left || 24, window.innerWidth - width - 16));
      setCoords({
        top,
        right: window.innerWidth - left - width,
        maxHeight: Math.min(760, window.innerHeight - top - 16),
      });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => window.removeEventListener("resize", updatePosition);
  }, [anchorRef]);

  function applyQuickDays(days?: number) {
    const end = new Date();
    const start = new Date(end);
    if (days) {
      start.setDate(start.getDate() - days + 1);
    } else {
      start.setMonth(0, 1);
    }
    setDraft((prev) => ({
      ...prev,
      from: formatIsoDayLocal(start),
      to: formatIsoDayLocal(end),
    }));
  }

  const renderEnumField = (key: keyof typeof FILTER_ENUM_OPTIONS, label: string) => (
    <FilterChoiceField
      label={label}
      value={draft[key]}
      options={[["", "全部"], ...FILTER_ENUM_OPTIONS[key]]}
      onChange={(nextValue) => updateField(key, nextValue)}
    />
  );

  const renderEquipmentField = (
    key: "camera" | "lens",
    label: string,
    options: string[] | undefined,
  ) => (
    <SearchableSelectField
      label={label}
      value={draft[`${key}Match`] === "missing" ? "missing" : draft[key] ? `value:${draft[key]}` : ""}
      loading={equipLoading && !equipment}
      options={[
        ["", equipLoading && !equipment ? "正在读取照片库…" : `全部${label}`],
        ["missing", `无${label}记录`],
        ...[...(draft[key] && !options?.includes(draft[key]) ? [draft[key]] : []), ...(options || [])]
          .map((option) => [`value:${option}`, option] as const),
      ]}
      onChange={(nextValue) => {
        const isMissing = nextValue === "missing";
        const chosen = nextValue.startsWith("value:") ? nextValue.slice(6) : "";
        setDraft((prev) => ({
          ...prev,
          [key]: chosen,
          [`${key}Match`]: isMissing ? "missing" : chosen ? "exact" : "",
        }));
      }}
    />
  );

  const renderNumericRange = (
    lowKey: "minSize" | "minMP" | "minDHashCount" | "minDINOCount",
    highKey: "maxSize" | "maxMP" | "maxDHashCount" | "maxDINOCount",
    label: string,
    unit: string,
    multiplier: number,
    step: "any" | number = "any",
  ) => (
    <fieldset className="filter-range">
      <legend>
        {label} <small>{unit}</small>
      </legend>
      <div>
        <input
          aria-label={`最小${label}`}
          type="number"
          min="0"
          step={step}
          placeholder="最小"
          value={lowKey === "minSize" ? mbInputs.minSize : draft[lowKey]}
          onChange={(e) => {
            const raw = e.target.value;
            if (lowKey === "minSize") {
              setMbInputs((p) => ({ ...p, minSize: raw }));
            }
            updateField(
              lowKey,
              raw === "" || multiplier === 1 ? raw : String(Math.round(Number(raw) * multiplier)),
            );
          }}
        />
        <span>—</span>
        <input
          aria-label={`最大${label}`}
          type="number"
          min="0"
          step={step}
          placeholder="最大"
          value={highKey === "maxSize" ? mbInputs.maxSize : draft[highKey]}
          onChange={(e) => {
            const raw = e.target.value;
            if (highKey === "maxSize") {
              setMbInputs((p) => ({ ...p, maxSize: raw }));
            }
            updateField(
              highKey,
              raw === "" || multiplier === 1 ? raw : String(Math.round(Number(raw) * multiplier)),
            );
          }}
        />
      </div>
    </fieldset>
  );

  const renderDateRange = (
    lowKey: "from" | "addedFrom",
    highKey: "to" | "addedTo",
    label: string,
  ) => (
    <fieldset className="filter-range filter-dates">
      <legend>{label}</legend>
      <div>
        <input
          aria-label={`${label}开始`}
          type="date"
          value={draft[lowKey]}
          max={draft[highKey] || undefined}
          onChange={(e) => updateField(lowKey, e.target.value)}
        />
        <span>—</span>
        <input
          aria-label={`${label}结束`}
          type="date"
          value={draft[highKey]}
          min={draft[lowKey] || undefined}
          onChange={(e) => updateField(highKey, e.target.value)}
        />
      </div>
    </fieldset>
  );

  const invalidCounts = [draft.minDHashCount, draft.maxDHashCount, draft.minDINOCount, draft.maxDINOCount]
    .some((raw) => raw !== "" && (!Number.isSafeInteger(Number(raw)) || Number(raw) < 0));
  const hasInvalidBounds =
    (draft.from && draft.to && draft.from > draft.to) ||
    (draft.addedFrom && draft.addedTo && draft.addedFrom > draft.addedTo) ||
    (draft.minSize && draft.maxSize && Number(draft.minSize) > Number(draft.maxSize)) ||
    (draft.minMP && draft.maxMP && Number(draft.minMP) > Number(draft.maxMP)) ||
    (draft.minDHashCount && draft.maxDHashCount && Number(draft.minDHashCount) > Number(draft.maxDHashCount)) ||
    (draft.minDINOCount && draft.maxDINOCount && Number(draft.minDINOCount) > Number(draft.maxDINOCount));

  const versionsActiveCount = countVersionsSection(draft);
  const specsActiveCount = countSpecsSection(draft);

  const draftFilterCount =
    [
      hideKind ? "" : draft.kind,
      draft.format,
      draft.orientation,
      draft.location,
      hideAlbumState ? "" : draft.albumState,
      draft.camera || draft.cameraMatch === "missing" ? "1" : "",
      draft.lens || draft.lensMatch === "missing" ? "1" : "",
      draft.from || draft.to ? "1" : "",
    ].filter(Boolean).length +
    versionsActiveCount +
    specsActiveCount;

  return createPortal(
    <div
      className={`filter-scrim ${!isPresent ? "is-closing" : ""}`}
      onClick={onClose}
      inert={!isPresent}
      aria-hidden={!isPresent || undefined}
    >
      <section
        ref={sheetRef}
        className="filter-panel"
        style={compact ? undefined : coords}
        id="library-filters"
        role="dialog"
        aria-modal="true"
        aria-labelledby="filter-panel-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!hasInvalidBounds && !invalidCounts && isPresent) {
              const applied = { ...draft };
              if (hideVersions) applied.versions = "";
              if (hideGrouping) applied.grouping = "";
              if (hideSimilarity) {
                applied.dhashState = "";
                applied.dinoState = "";
                applied.minDHashCount = "";
                applied.maxDHashCount = "";
                applied.minDINOCount = "";
                applied.maxDINOCount = "";
              }
              for (const key of ["minDHashCount", "maxDHashCount", "minDINOCount", "maxDINOCount"] as const) {
                if (applied[key]) applied[key] = String(Number(applied[key]));
              }
              onApply(applied);
              onClose();
            }
          }}
        >
          <header>
            <h2 id="filter-panel-title">
              <SlidersHorizontal size={17} />
              <span>筛选照片</span>
            </h2>
            <button type="button" className="icon-btn" aria-label="关闭筛选" onClick={onClose}>
              <X size={19} />
            </button>
          </header>

          <div className="filter-panel-content">
            {/* High-Frequency Section 1: Date Range */}
            <section className="filter-section">
              <h3>
                <CalendarDays size={15} />
                <span>日期范围</span>
              </h3>
              <div className="filter-presets">
                <button type="button" onClick={() => applyQuickDays(7)}>
                  最近 7 天
                </button>
                <button type="button" onClick={() => applyQuickDays(30)}>
                  最近 30 天
                </button>
                <button type="button" onClick={() => applyQuickDays(90)}>
                  最近 90 天
                </button>
                <button type="button" onClick={() => applyQuickDays()}>
                  今年
                </button>
              </div>
              {compact && months.length > 0 && (
                <MonthScrubberBar
                  months={months}
                  from={draft.from}
                  to={draft.to}
                  variant="sheet"
                  onSelectRange={(nextFrom, nextTo) =>
                    setDraft((previous) => ({ ...previous, from: nextFrom, to: nextTo }))
                  }
                />
              )}
              {renderDateRange("from", "to", "拍摄日期")}
            </section>

            {/* High-Frequency Section 2: Content & Membership */}
            <section className="filter-section">
              <h3>
                <FileImage size={15} />
                <span>照片内容与归属</span>
              </h3>
              <div className="filter-fields">
                {!hideKind && renderEnumField("kind", "媒体类型")}
                {renderEnumField("format", "原件格式")}
                {renderEnumField("orientation", "构图")}
                {!hideAlbumState && renderEnumField("albumState", "相片集归属")}
                {renderEnumField("location", "定位信息")}
              </div>
            </section>

            {/* High-Frequency Section 3: Searchable Equipment */}
            <section className="filter-section">
              <h3>
                <Camera size={15} />
                <span>拍摄设备与镜头</span>
              </h3>
              <div className="filter-fields filter-fields-2col">
                {renderEquipmentField("camera", "设备", equipment?.cameras)}
                {renderEquipmentField("lens", "镜头", equipment?.lenses)}
              </div>
              {equipError && (
                <p className="equipment-error" role="alert">
                  <span>{equipError}</span>
                  <button
                    type="button"
                    disabled={equipLoading}
                    onClick={() => setRetrySeq((n) => n + 1)}
                  >
                    {equipLoading ? "正在重试" : "重新加载"}
                  </button>
                </p>
              )}
            </section>

            {/* Low-Frequency Collapsible Section 4: Versions & Similarity */}
            <section className="filter-section filter-section-collapsible">
              <button
                type="button"
                className="filter-collapse-toggle"
                aria-expanded={versionsOpen}
                onClick={() => setVersionsOpen((v) => !v)}
              >
                <span className="filter-collapse-title">
                  <Layers3 size={15} />
                  <span>{hideSimilarity ? "版本与组合" : "版本与相似度"}</span>
                  {versionsActiveCount > 0 && (
                    <small className="filter-section-badge">{versionsActiveCount}</small>
                  )}
                </span>
                <ChevronDown size={15} className={versionsOpen ? "is-open" : undefined} />
              </button>
              <CollapsibleRegion open={versionsOpen}>
                <div className="filter-collapse-body">
                  <div className="filter-fields">
                    {!hideVersions && renderEnumField("versions", "照片版本")}
                    {!hideGrouping && renderEnumField("grouping", "组合方式")}
                    {!hideSimilarity && (
                      <>
                        {renderEnumField("dhashState", "近似版本判定")}
                        {renderEnumField("dinoState", "内容相似判定")}
                        {renderNumericRange("minDHashCount", "maxDHashCount", "近似版本数量", "项", 1, 1)}
                        {renderNumericRange("minDINOCount", "maxDINOCount", "内容相似数量", "项", 1, 1)}
                      </>
                    )}
                  </div>
                  {!hideSimilarity && (
                    <p className="filter-field-note">数量按整个照片库的当前相似结果统计，已忽略和最近删除的项目不计入。</p>
                  )}
                </div>
              </CollapsibleRegion>
            </section>

            {/* Low-Frequency Collapsible Section 5: File Specs & Status */}
            <section className="filter-section filter-section-collapsible">
              <button
                type="button"
                className="filter-collapse-toggle"
                aria-expanded={specsOpen}
                onClick={() => setSpecsOpen((v) => !v)}
              >
                <span className="filter-collapse-title">
                  <SlidersHorizontal size={15} />
                  <span>文件规格与状态</span>
                  {specsActiveCount > 0 && (
                    <small className="filter-section-badge">{specsActiveCount}</small>
                  )}
                </span>
                <ChevronDown size={15} className={specsOpen ? "is-open" : undefined} />
              </button>
              <CollapsibleRegion open={specsOpen}>
                <div className="filter-collapse-body">
                  <div className="filter-fields">
                    {renderNumericRange("minMP", "maxMP", "像素数", "MP", 1)}
                    {renderNumericRange("minSize", "maxSize", "原件大小", "MB", 1048576)}
                    {renderDateRange("addedFrom", "addedTo", "导入日期")}
                    {renderEnumField("status", "处理状态")}
                  </div>
                  <p className="filter-field-note">像素数、构图、大小和处理状态按主版本筛选。</p>
                </div>
              </CollapsibleRegion>
            </section>

            {hasInvalidBounds && (
              <p className="filter-validation" role="alert">
                范围的起点不能大于终点
              </p>
            )}
            {invalidCounts && (
              <p className="filter-validation" role="alert">
                相似数量必须是非负整数
              </p>
            )}
          </div>

          <footer>
            <button
              type="button"
              className="filter-reset"
              onClick={() => {
                setDraft({ ...createEmptyFilters(), from: "", to: "" });
                setMbInputs({ minSize: "", maxSize: "" });
              }}
            >
              重置
            </button>
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!!hasInvalidBounds || invalidCounts || !isPresent}
            >
              <Check size={15} />
              <span>{draftFilterCount > 0 ? `应用筛选 (${draftFilterCount})` : "应用筛选"}</span>
            </button>
          </footer>
        </form>
      </section>
    </div>,
    document.body,
  );
}
