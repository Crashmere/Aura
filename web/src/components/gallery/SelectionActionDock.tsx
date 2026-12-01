import React from "react";
import {
  Columns2,
  FolderMinus,
  FolderPlus,
  Images,
  Layers3,
  MoreHorizontal,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { MotionPresence } from "../../core/motion";
import { ActionButton } from "../Icons";

/**
 * Editorial dark warm-ink floating batch selection dock.
 * Desktop centers dynamically with `--sidebar-active-width` (236px or 64px);
 * mobile omits duplicate selection count text and renders a single crisp 44px row.
 */
export function SelectionActionDock({
  visible,
  compact,
  isTrash,
  isAlbumDetail,
  selectedCount,
  selectableLoadedCount,
  busy,
  onSelectAllLoaded,
  onClearSelection,
  onCompareSelected,
  onMergeSelected,
  onAddToAlbum,
  onRemoveFromAlbum,
  onSetAlbumCover,
  onTrashSelected,
  onRestoreSelected,
  onPurgeSelected,
  onOpenMobileMore,
  onClose,
}: {
  visible: boolean;
  compact: boolean;
  isTrash: boolean;
  isAlbumDetail: boolean;
  selectedCount: number;
  selectableLoadedCount: number;
  busy: boolean;
  onSelectAllLoaded: () => void;
  onClearSelection: () => void;
  onCompareSelected: () => void;
  onMergeSelected: () => void;
  onAddToAlbum: () => void;
  onRemoveFromAlbum: () => void;
  onSetAlbumCover: () => void;
  onTrashSelected: () => void;
  onRestoreSelected: () => void;
  onPurgeSelected: () => void;
  onOpenMobileMore: () => void;
  onClose: () => void;
}) {
  return (
    <MotionPresence present={visible} variant="dock">
      {visible && (
        <div className="selection-action-dock" role="region" aria-label="批量操作栏">
          {!compact && (
            <div className="dock-summary">
              <strong>
                已选择{" "}
                <span className="motion-count" key={selectedCount}>
                  {selectedCount}
                </span>{" "}
                项
              </strong>
              <button type="button" onClick={onSelectAllLoaded}>
                全选已加载 ({selectableLoadedCount})
              </button>
              {selectedCount > 0 && (
                <button type="button" onClick={onClearSelection}>
                  清空
                </button>
              )}
            </div>
          )}

          <div className="dock-buttons">
            <div className="dock-secondary-actions">
              {!isTrash && selectedCount === 2 && (
                <>
                  <ActionButton
                    className="dock-btn-ghost"
                    disabled={busy}
                    onClick={onCompareSelected}
                  >
                    <Columns2 size={15} />
                    <span>对比所选</span>
                  </ActionButton>
                  <ActionButton
                    className="dock-btn-ghost"
                    disabled={busy}
                    onClick={onMergeSelected}
                  >
                    <Layers3 size={15} />
                    <span>归并为一项</span>
                  </ActionButton>
                </>
              )}
              {!isTrash && (
                <>
                  <ActionButton
                    className="dock-btn-ghost"
                    disabled={busy || !selectedCount}
                    onClick={onRemoveFromAlbum}
                  >
                    <FolderMinus size={15} />
                    <span>移出相片集</span>
                  </ActionButton>
                  {isAlbumDetail && (
                    <ActionButton
                      className="dock-btn-ghost"
                      disabled={busy || selectedCount !== 1}
                      onClick={onSetAlbumCover}
                    >
                      <Images size={15} />
                      <span>设为封面</span>
                    </ActionButton>
                  )}
                </>
              )}
            </div>

            {isTrash ? (
              <>
                <ActionButton
                  className="dock-btn-primary"
                  disabled={busy || !selectedCount}
                  onClick={onRestoreSelected}
                >
                  <RotateCcw size={15} />
                  <span>恢复所选</span>
                </ActionButton>
                <ActionButton
                  className="dock-btn-danger"
                  disabled={busy || !selectedCount}
                  onClick={onPurgeSelected}
                >
                  <Trash2 size={15} />
                  <span>永久删除</span>
                </ActionButton>
              </>
            ) : (
              <>
                <ActionButton
                  className="dock-btn-primary"
                  disabled={busy || !selectedCount}
                  onClick={onAddToAlbum}
                >
                  <FolderPlus size={15} />
                  <span>加入相片集</span>
                </ActionButton>
                <ActionButton
                  className="dock-btn-danger"
                  disabled={busy || !selectedCount}
                  onClick={onTrashSelected}
                >
                  <Trash2 size={15} />
                  <span>移入最近删除</span>
                </ActionButton>
              </>
            )}

            {compact && (
              <ActionButton
                className="dock-btn-ghost"
                disabled={busy}
                onClick={onOpenMobileMore}
              >
                <MoreHorizontal size={17} />
                <span>更多</span>
              </ActionButton>
            )}

            <button
              type="button"
              className="icon-btn dock-close-btn"
              aria-label="退出选择"
              title="退出选择"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}
    </MotionPresence>
  );
}
