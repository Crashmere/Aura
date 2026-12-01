import type { RefObject } from "react";
import {
  Check,
  Download,
  Film,
  FolderPlus,
  History,
  Info,
  Layers3,
  MoreHorizontal,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  APP_BASE,
  buildMediaUrl,
  formatByteSize,
  formatHumanDate,
} from "../../core/client";
import type { AlbumReference, CatalogAsset } from "../../core/types";
import type { NetworkMediaMode } from "../../core/workspace";
import { MotionPresence } from "../../core/motion";
import {
  CompatibilityPlaybackGlyph,
  LiveRingsIcon,
  RoundIconButton,
  TimelineCrosshairIcon,
} from "../Icons";

/** Minimalist darkroom top bar with grouped overflow menu. */
export function LightboxTopbar({
  asset,
  effectiveAsset,
  dims,
  positionIndex,
  totalLoaded,
  assetAlbums,
  currentAlbumId,
  totalSimilarCount,
  isLocked,
  locating,
  isVideoStage,
  playingLive,
  coverPickerOpen,
  canPickCover,
  longPhoto,
  zoomScale,
  filmstripOpen,
  infoOpen,
  moreMenuOpen,
  moreMenuRef,
  mediaMode,
  onClose,
  onToggleLive,
  onOpenAlbumAdd,
  onOpenSimilar,
  onUpdateAsset,
  onRequestPurge,
  onToggleMoreMenu,
  onCloseMoreMenu,
  onToggleInfo,
  onZoomToWidth,
  onResetZoom,
  onRotateBy,
  onOpenCoverEditor,
  onToggleFilmstrip,
  onLocateAsset,
  onRemoveFromAlbum,
  onOpenSplitHistory,
  onTriggerCompatibilityPlayback,
  onOpenDiagnostics,
  onChangeMediaMode,
}: {
  asset: CatalogAsset;
  effectiveAsset: CatalogAsset;
  dims: { width: number; height: number };
  positionIndex: number;
  totalLoaded: number;
  assetAlbums: AlbumReference[];
  currentAlbumId?: string;
  totalSimilarCount: number;
  isLocked: boolean;
  locating: boolean;
  isVideoStage: boolean;
  playingLive: boolean;
  coverPickerOpen: boolean;
  canPickCover: boolean;
  longPhoto: boolean;
  zoomScale: number;
  filmstripOpen: boolean;
  infoOpen: boolean;
  moreMenuOpen: boolean;
  moreMenuRef: RefObject<HTMLDivElement | null>;
  mediaMode: NetworkMediaMode;
  onClose: () => void;
  onToggleLive: () => void;
  onOpenAlbumAdd: () => void;
  onOpenSimilar: () => void;
  onUpdateAsset: (patch: Record<string, unknown>) => Promise<void>;
  onRequestPurge: () => void;
  onToggleMoreMenu: () => void;
  onCloseMoreMenu: () => void;
  onToggleInfo: () => void;
  onZoomToWidth: () => void;
  onResetZoom: () => void;
  onRotateBy: (step: -90 | 90) => void;
  onOpenCoverEditor: () => void;
  onToggleFilmstrip: () => void;
  onLocateAsset: (albumId: string) => void;
  onRemoveFromAlbum?: () => Promise<void>;
  onOpenSplitHistory: () => void;
  onTriggerCompatibilityPlayback: () => void;
  onOpenDiagnostics: () => void;
  onChangeMediaMode: (mode: NetworkMediaMode) => void;
}) {
  const downloadHref =
    asset.variants > 1
      ? `${APP_BASE}api/assets/${asset.id}/download`
      : buildMediaUrl(effectiveAsset.primary, "original");

  return (
    <header className="lightbox-topbar">
      <div className="lightbox-title-group">
        <RoundIconButton title="返回照片库（Esc）" onClick={onClose}>
          <X size={20} />
        </RoundIconButton>
        <div className="lightbox-title-text">
          <strong>{effectiveAsset.name}</strong>
          <small>
            {formatHumanDate(effectiveAsset.capturedAt, true)} · {dims.width} ×{" "}
            {dims.height} · {formatByteSize(effectiveAsset.size)}
            {totalLoaded > 0 ? ` · ${positionIndex + 1} / ${totalLoaded}` : ""}
          </small>
        </div>
      </div>

      <div className="lightbox-toolbar">
        {effectiveAsset.kind === "live" && !!effectiveAsset.motion && !coverPickerOpen && (
          <button
            type="button"
            className={`lightbox-pill-btn lightbox-live-btn ${playingLive ? "is-active" : ""}`}
            onClick={onToggleLive}
            title="播放实况照片"
          >
            <LiveRingsIcon size={15} />
            <span>{playingLive ? "停止实况" : "实况"}</span>
          </button>
        )}

        {!asset.trashedAt && (
          <RoundIconButton
            className="desktop-only-action"
            title="加入相片集"
            disabled={isLocked}
            onClick={onOpenAlbumAdd}
          >
            <FolderPlus size={18} />
          </RoundIconButton>
        )}

        {!asset.trashedAt && totalSimilarCount > 0 && (
          <button
            type="button"
            className="icon-btn lightbox-similar-btn mobile-viewer-similar has-similar"
            title={`查看相似照片（${totalSimilarCount} 项候选）`}
            aria-label={`查看相似照片，共 ${totalSimilarCount} 项候选`}
            disabled={isLocked}
            onClick={onOpenSimilar}
          >
            <Sparkles size={17} />
            <span className="lightbox-similar-count">{totalSimilarCount}</span>
          </button>
        )}

        {asset.trashedAt ? (
          <>
            <button
              type="button"
              className="darkroom-btn darkroom-btn-primary desktop-only-action"
              disabled={isLocked}
              onClick={() => void onUpdateAsset({ trash: false })}
            >
              恢复照片
            </button>
            <button
              type="button"
              className="darkroom-btn darkroom-btn-danger desktop-only-action"
              disabled={isLocked}
              onClick={onRequestPurge}
            >
              <Trash2 size={15} />
              <span>永久删除</span>
            </button>
          </>
        ) : (
          <RoundIconButton
            className="desktop-only-action"
            title="移入最近删除"
            disabled={isLocked}
            onClick={() => void onUpdateAsset({ trash: true })}
          >
            <Trash2 size={18} />
          </RoundIconButton>
        )}

        <div className="lightbox-more-wrap" ref={moreMenuRef}>
          <RoundIconButton
            title="更多操作与画质策略"
            active={moreMenuOpen}
            onClick={onToggleMoreMenu}
          >
            <MoreHorizontal size={18} />
          </RoundIconButton>

          <MotionPresence present={moreMenuOpen} variant="menu">
            {moreMenuOpen && (
              <div className="lightbox-dropdown" role="menu">
                <div className="dropdown-group-label">编辑与视图</div>
                {longPhoto && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isLocked}
                    onClick={() => {
                      onZoomToWidth();
                      onCloseMoreMenu();
                    }}
                  >
                    <span className="menu-item-label">
                      <ZoomIn size={15} />
                      适应宽度阅读
                    </span>
                  </button>
                )}
                {!isVideoStage && zoomScale > 1.01 && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onResetZoom();
                      onCloseMoreMenu();
                    }}
                  >
                    <span className="menu-item-label">
                      <ZoomOut size={15} />
                      查看整图
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={isLocked || coverPickerOpen}
                  onClick={() => {
                    onRotateBy(-90);
                    onCloseMoreMenu();
                  }}
                >
                  <span className="menu-item-label">
                    <RotateCcw size={15} />
                    向左旋转 90°
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={isLocked || coverPickerOpen}
                  onClick={() => {
                    onRotateBy(90);
                    onCloseMoreMenu();
                  }}
                >
                  <span className="menu-item-label">
                    <RotateCw size={15} />
                    向右旋转 90°
                  </span>
                  <kbd className="menu-shortcut">R</kbd>
                </button>
                {canPickCover && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isLocked}
                    onClick={() => {
                      onOpenCoverEditor();
                      onCloseMoreMenu();
                    }}
                  >
                    <span className="menu-item-label">
                      <Film size={15} />
                      {effectiveAsset.kind === "live" ? "选择实况主画面" : "选择视频封面"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="mobile-only-menu-item"
                  onClick={() => {
                    onToggleFilmstrip();
                    onCloseMoreMenu();
                  }}
                >
                  <span className="menu-item-label">
                    <Layers3 size={15} />
                    {filmstripOpen ? "收起相邻照片" : "显示相邻照片"}
                  </span>
                </button>

                <hr />
                <div className="dropdown-group-label">整理与发现</div>
                {!asset.trashedAt && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="mobile-only-menu-item"
                      disabled={isLocked}
                      onClick={() => {
                        onCloseMoreMenu();
                        onOpenAlbumAdd();
                      }}
                    >
                      <span className="menu-item-label">
                        <FolderPlus size={15} />
                        加入相片集
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isLocked || locating}
                      onClick={() => {
                        onCloseMoreMenu();
                        onLocateAsset("");
                      }}
                    >
                      <span className="menu-item-label">
                        <TimelineCrosshairIcon />
                        定位到照片库
                      </span>
                    </button>
                    {assetAlbums.map((album) => (
                      <button
                        key={album.id}
                        type="button"
                        role="menuitem"
                        disabled={isLocked || locating}
                        title={album.name}
                        onClick={() => {
                          onCloseMoreMenu();
                          onLocateAsset(album.id);
                        }}
                      >
                        <span className="menu-item-label">
                          <TimelineCrosshairIcon />
                          定位：{album.name}
                        </span>
                      </button>
                    ))}
                    {totalSimilarCount === 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isLocked}
                        onClick={() => {
                          onCloseMoreMenu();
                          onOpenSimilar();
                        }}
                      >
                        <span className="menu-item-label">
                          <Sparkles size={15} />
                          {`查看相似${asset.kind === "video" ? "视频" : "照片"}`}
                        </span>
                      </button>
                    )}
                  </>
                )}
                <a
                  role="menuitem"
                  href={downloadHref}
                  download
                  onClick={onCloseMoreMenu}
                >
                  <span className="menu-item-label">
                    <Download size={15} />
                    {asset.variants > 1 ? "打包下载原件（ZIP）" : "下载原件"}
                  </span>
                </a>
                {onRemoveFromAlbum && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onCloseMoreMenu();
                      void onRemoveFromAlbum();
                    }}
                  >
                    <span className="menu-item-label">
                      <X size={15} />
                      从当前相片集移除
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseMoreMenu();
                    onOpenSplitHistory();
                  }}
                >
                  <span className="menu-item-label">
                    <History size={15} />
                    查看分离与整理记录
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="mobile-only-menu-item"
                  disabled={isLocked}
                  onClick={() => {
                    onCloseMoreMenu();
                    void onUpdateAsset({ trash: !asset.trashedAt });
                  }}
                >
                  <span className="menu-item-label">
                    <Trash2 size={15} />
                    {asset.trashedAt ? "恢复照片" : "移入最近删除"}
                  </span>
                </button>
                {asset.trashedAt && (
                  <button
                    type="button"
                    role="menuitem"
                    className="mobile-only-menu-item"
                    disabled={isLocked}
                    onClick={() => {
                      onCloseMoreMenu();
                      onRequestPurge();
                    }}
                  >
                    <span className="menu-item-label">
                      <Trash2 size={15} />
                      永久删除
                    </span>
                  </button>
                )}

                {isVideoStage && !coverPickerOpen && (
                  <>
                    <hr />
                    <div className="dropdown-group-label">播放与诊断</div>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isLocked}
                      onClick={() => {
                        onTriggerCompatibilityPlayback();
                        onCloseMoreMenu();
                      }}
                    >
                      <span className="menu-item-label">
                        <CompatibilityPlaybackGlyph size={15} />
                        使用兼容模式播放
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onOpenDiagnostics();
                        onCloseMoreMenu();
                      }}
                    >
                      <span className="menu-item-label">
                        <Info size={15} />
                        播放诊断
                      </span>
                    </button>
                  </>
                )}

                <hr />
                <div className="dropdown-group-label">清晰图加载策略</div>
                {(
                  [
                    ["auto", "自动（按网络状况）"],
                    ["quality", "始终高清并预读相邻"],
                    ["save", "省流（手动点按加载）"],
                  ] as [NetworkMediaMode, string][]
                ).map(([modeKey, label]) => (
                  <button
                    type="button"
                    key={modeKey}
                    role="menuitemradio"
                    aria-checked={mediaMode === modeKey}
                    onClick={() => {
                      onChangeMediaMode(modeKey);
                      onCloseMoreMenu();
                    }}
                  >
                    <span>{label}</span>
                    {mediaMode === modeKey && <Check size={14} />}
                  </button>
                ))}
              </div>
            )}
          </MotionPresence>
        </div>

        <RoundIconButton
          className="mobile-viewer-info"
          title="信息与原始资源面板（I）"
          active={infoOpen}
          onClick={onToggleInfo}
        >
          <Info size={18} />
        </RoundIconButton>
      </div>
    </header>
  );
}
