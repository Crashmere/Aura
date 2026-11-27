import React from "react";
import { FolderInput, X } from "lucide-react";
import { MotionPresence } from "../../core/motion";
import { ActionButton } from "../Icons";

/**
 * Editorial dark warm-ink floating batch dock for Albums Overview.
 * Syncs horizontal centering dynamically with `--sidebar-active-width` (236px or 64px).
 */
export function AlbumSelectionDock({
  visible,
  compact,
  selectedCount,
  selectableCount,
  busy,
  onSelectAll,
  onClear,
  onMoveToGroup,
  onClose,
}: {
  visible: boolean;
  compact: boolean;
  selectedCount: number;
  selectableCount: number;
  busy: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onMoveToGroup: () => void;
  onClose: () => void;
}) {
  return (
    <MotionPresence present={visible} variant="dock">
      {visible && (
        <div
          className="selection-action-dock"
          role="region"
          aria-label="相片集批量整理栏"
        >
          {!compact && (
            <div className="dock-summary">
              <strong>
                已选择{" "}
                <span className="motion-count" key={selectedCount}>
                  {selectedCount}
                </span>{" "}
                个相片集
              </strong>
              <button type="button" onClick={onSelectAll}>
                全选 ({selectableCount})
              </button>
              {selectedCount > 0 && (
                <button type="button" onClick={onClear}>
                  清空
                </button>
              )}
              {selectedCount > 0 && (
                <span className="dock-drag-hint">可直接拖动卡片至目标分组</span>
              )}
            </div>
          )}

          <div className="dock-buttons">
            {compact && (
              <ActionButton
                className="dock-btn-ghost"
                disabled={busy}
                onClick={selectedCount > 0 ? onClear : onSelectAll}
              >
                <span>{selectedCount > 0 ? "清空选择" : `全选 (${selectableCount})`}</span>
              </ActionButton>
            )}

            <ActionButton
              className="dock-btn-primary"
              disabled={busy || !selectedCount}
              onClick={onMoveToGroup}
            >
              <FolderInput size={15} />
              <span>移动到分组</span>
            </ActionButton>

            {!compact && (
              <button
                type="button"
                className="icon-btn dock-close-btn"
                aria-label="退出整理"
                title="退出整理 (Esc)"
                onClick={onClose}
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      )}
    </MotionPresence>
  );
}
