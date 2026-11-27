import React from "react";
import { CalendarDays, Check, Crop, Maximize2, RotateCcw } from "lucide-react";
import { MobileActionSheet } from "../MobileActionSheet";
import {
  DEFAULT_ZOOM_STEP,
  type GridAspectMode,
  type GridGroupingMode,
} from "../TimelineCanvas";

/**
 * Mobile-native 3-section view settings sheet with >=44px touch targets:
 * 1) Grid columns (2/3/4 presets + full-width slider + reset)
 * 2) Aspect mode (Square crop vs Original aspect)
 * 3) Timeline grouping (Day / Month / Year)
 */
export function MobileViewSettingsSheet({
  zoom,
  maxZoom,
  mobileColumns,
  layout,
  grouping,
  onZoomChange,
  onSelectColumns,
  onLayoutChange,
  onGroupingChange,
  onClose,
}: {
  zoom: number;
  maxZoom: number;
  mobileColumns: number;
  layout: GridAspectMode;
  grouping: GridGroupingMode;
  onZoomChange: (next: number) => void;
  onSelectColumns: (cols: number) => void;
  onLayoutChange: (next: GridAspectMode) => void;
  onGroupingChange: (next: GridGroupingMode) => void;
  onClose: () => void;
}) {
  return (
    <MobileActionSheet title="照片视图" onClose={onClose}>
      <div className="mobile-view-sheet">
        <section className="mobile-view-section">
          <div className="mobile-view-section-head">
            <span>网格列数</span>
            <small>当前 {mobileColumns} 列</small>
          </div>
          <div className="mobile-column-presets" aria-label="照片列数">
            {[2, 3, 4].map((columns) => (
              <button
                type="button"
                key={columns}
                aria-pressed={mobileColumns === columns}
                onClick={() => onSelectColumns(columns)}
              >
                {columns} 列
              </button>
            ))}
          </div>
          <div className="mobile-zoom-slider-row">
            <input
              type="range"
              aria-label="缩略图大小"
              min={0}
              max={maxZoom}
              step={1}
              value={zoom}
              onChange={(e) => onZoomChange(e.currentTarget.valueAsNumber)}
            />
            <button
              type="button"
              className="btn mobile-reset-zoom-btn"
              disabled={zoom === DEFAULT_ZOOM_STEP}
              onClick={() => onZoomChange(DEFAULT_ZOOM_STEP)}
            >
              <RotateCcw size={14} />
              <span>恢复默认</span>
            </button>
          </div>
        </section>

        <section className="mobile-view-section">
          <div className="mobile-view-section-head">
            <span>画面比例</span>
          </div>
          <div className="mobile-segment-grid cols-2" role="group" aria-label="画面比例">
            <button
              type="button"
              aria-pressed={layout === "square"}
              onClick={() => onLayoutChange("square")}
            >
              <Crop size={16} />
              <span>正方形裁剪</span>
              {layout === "square" && <Check size={14} />}
            </button>
            <button
              type="button"
              aria-pressed={layout === "original"}
              onClick={() => onLayoutChange("original")}
            >
              <Maximize2 size={16} />
              <span>完整原始比例</span>
              {layout === "original" && <Check size={14} />}
            </button>
          </div>
        </section>

        <section className="mobile-view-section">
          <div className="mobile-view-section-head">
            <span>时间分组</span>
          </div>
          <div className="mobile-segment-grid cols-3" role="group" aria-label="时间分组">
            {(
              [
                ["day", "按日"],
                ["month", "按月"],
                ["year", "按年"],
              ] as const
            ).map(([mode, label]) => (
              <button
                type="button"
                key={mode}
                aria-pressed={grouping === mode}
                onClick={() => onGroupingChange(mode)}
              >
                <CalendarDays size={15} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </MobileActionSheet>
  );
}
