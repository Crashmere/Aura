import React, { useEffect, useMemo, useState } from "react";
import {
  groupMonthsByYear,
  resolveMonthBounds,
  resolveYearBounds,
  type MonthBucket,
} from "../../core/workspace";

/**
 * Two-tier Year -> Month scrubber bar (also reusable inside mobile sheets).
 * Clicking a year only expands its months without triggering a catalog refetch;
 * clicking "全部时间", "<YEAR> 全年", or a month pill applies the date bounds.
 */
export function MonthScrubberBar({
  months,
  from,
  to,
  variant = "bar",
  preferredYear = "",
  onSelectRange,
}: {
  months: MonthBucket[];
  from: string;
  to: string;
  variant?: "bar" | "sheet";
  preferredYear?: string;
  onSelectRange: (nextFrom: string, nextTo: string) => void;
}) {
  const yearGroups = useMemo(() => groupMonthsByYear(months), [months]);

  const activeYearFromFilter = useMemo(() => {
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      const y = from.slice(0, 4);
      if (!to || to.startsWith(y)) return y;
    }
    return "";
  }, [from, to]);

  const [expandedYear, setExpandedYear] = useState<string>(
    () => preferredYear || activeYearFromFilter || yearGroups[0]?.year || "",
  );

  useEffect(() => {
    if (preferredYear && yearGroups.some((g) => g.year === preferredYear)) {
      setExpandedYear(preferredYear);
    }
  }, [preferredYear, yearGroups]);

  useEffect(() => {
    if (activeYearFromFilter && yearGroups.some((g) => g.year === activeYearFromFilter)) {
      setExpandedYear(activeYearFromFilter);
    }
  }, [activeYearFromFilter, yearGroups]);

  useEffect(() => {
    if (!yearGroups.length) return;
    if (!expandedYear || !yearGroups.some((g) => g.year === expandedYear)) {
      setExpandedYear(yearGroups[0].year);
    }
  }, [yearGroups, expandedYear]);

  if (!yearGroups.length) return null;

  const currentGroup =
    yearGroups.find((g) => g.year === expandedYear) || yearGroups[0];
  const isAllTime = !from && !to;
  const yearBounds = resolveYearBounds(currentGroup.year);
  const isWholeYearSelected =
    !!yearBounds.from && from === yearBounds.from && to === yearBounds.to;

  return (
    <div
      className={`month-scrubber ${variant === "sheet" ? "is-sheet" : ""}`}
      aria-label="按拍摄年月筛选"
    >
      <div className="month-years-row" role="tablist" aria-label="选择年份">
        <button
          type="button"
          className={`month-pill ${isAllTime ? "is-active" : ""}`}
          aria-pressed={isAllTime}
          onClick={() => onSelectRange("", "")}
        >
          <span>全部时间</span>
        </button>

        {yearGroups.map((group) => {
          const isExpanded = group.year === currentGroup.year;
          const hasSelection = activeYearFromFilter === group.year;
          return (
            <button
              type="button"
              key={group.year}
              role="tab"
              aria-selected={isExpanded}
              className={`month-pill month-year-pill ${isExpanded ? "is-expanded" : ""} ${hasSelection ? "has-selection" : ""}`}
              onClick={() => setExpandedYear(group.year)}
            >
              <strong>{group.year}</strong>
              <small>{group.count.toLocaleString("zh-CN")}</small>
            </button>
          );
        })}
      </div>

      <div className="month-pills-row" aria-label={`${currentGroup.year} 年月份`}>
        {yearBounds.from && (
          <button
            type="button"
            className={`month-pill ${isWholeYearSelected ? "is-active" : ""}`}
            aria-pressed={isWholeYearSelected}
            onClick={() =>
              isWholeYearSelected
                ? onSelectRange("", "")
                : onSelectRange(yearBounds.from, yearBounds.to)
            }
          >
            <strong>{currentGroup.year} 全年</strong>
            <small>{currentGroup.count.toLocaleString("zh-CN")}</small>
          </button>
        )}

        {currentGroup.months.map((m) => {
          const bounds = resolveMonthBounds(m.month);
          const isSelected = from === bounds.from && to === bounds.to;
          const monthNum = Number(m.month.slice(5, 7));
          const label = Number.isFinite(monthNum) ? `${monthNum}月` : m.month;
          return (
            <button
              type="button"
              key={m.month}
              className={`month-pill ${isSelected ? "is-active" : ""}`}
              aria-pressed={isSelected}
              onClick={() =>
                isSelected
                  ? onSelectRange("", "")
                  : onSelectRange(bounds.from, bounds.to)
              }
            >
              <strong>{label}</strong>
              <small>{m.count.toLocaleString("zh-CN")}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
