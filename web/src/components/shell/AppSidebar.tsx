import React from "react";
import {
  CheckCheck,
  CloudUpload,
  FolderOpen,
  HardDrive,
  Images,
  Layers,
  Layers3,
  ListChecks,
  LoaderCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { formatByteSize } from "../../core/client";
import { MotionPresence, useSlidingIndicator } from "../../core/motion";
import type { LibraryTelemetry, WorkspaceViewId } from "../../core/types";
import { WORKSPACE_MODULES } from "../../core/workspace";
import { LiveRingsIcon } from "../Icons";

function ModuleIcon({ id }: { id: WorkspaceViewId }) {
  switch (id) {
    case "all":
      return <Images size={17} />;
    case "live":
      return <LiveRingsIcon size={17} />;
    case "videos":
      return <Video size={17} />;
    case "albums":
      return <FolderOpen size={17} />;
    case "automatic":
      return <Layers size={17} />;
    case "merged":
      return <Layers3 size={17} />;
    case "similar":
      return <Sparkles size={17} />;
    case "jobs":
      return <ListChecks size={17} />;
    case "trash":
      return <Trash2 size={17} />;
  }
}

type StorageSegmentKey = "photo" | "live" | "video";

interface StorageSegment {
  key: StorageSegmentKey;
  label: string;
  count: number;
  color: string;
  className: string;
}

function formatSharePercent(count: number, total: number): string {
  if (count <= 0 || total <= 0) return "0%";
  const pct = (count / total) * 100;
  if (pct >= 99.95) return "100%";
  if (pct < 0.1) return "< 0.1%";
  return `${pct.toFixed(1)}%`;
}

export function AppSidebar({
  activeView,
  collapsed,
  mobileOpen,
  compact,
  telemetry,
  albumsCount,
  uploadActivity,
  onToggleCollapse,
  onCloseMobile,
  onSelectModule,
  onOpenUpload,
  onOpenJobs,
}: {
  activeView: WorkspaceViewId;
  collapsed: boolean;
  mobileOpen: boolean;
  compact: boolean;
  telemetry?: LibraryTelemetry;
  albumsCount: number;
  uploadActivity: { total: number; completed: number; running: boolean; scanning: boolean };
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSelectModule: (id: WorkspaceViewId) => void;
  onOpenUpload: () => void;
  onOpenJobs: () => void;
}) {
  const navIndicator = useSlidingIndicator<HTMLElement>(
    `${activeView}:${collapsed}:${mobileOpen}`,
  );
  const isRail = collapsed && !compact;

  const photoPending = telemetry?.similarityIndex?.pending || 0;
  const videoPending = telemetry?.videoSimilarityIndex?.pending || 0;
  const dinoPending = photoPending + videoPending;
  const serverQueued = telemetry?.queued || 0;

  const storageBarRef = React.useRef<HTMLDivElement>(null);
  const [hoveredSegment, setHoveredSegment] = React.useState<{
    key: StorageSegmentKey;
    arrowX: number;
  } | null>(null);
  const [lastSegment, setLastSegment] = React.useState<{
    key: StorageSegmentKey;
    arrowX: number;
  } | null>(null);

  React.useEffect(() => {
    if (compact || isRail) {
      setHoveredSegment(null);
    }
  }, [compact, isRail]);

  const liveCount = telemetry?.live || 0;
  const videoCount = telemetry?.videos || 0;
  const photoCount = telemetry ? Math.max(0, telemetry.total - liveCount - videoCount) : 0;
  const breakdownSum = Math.max(1, photoCount + liveCount + videoCount);
  const allStorageSegments: StorageSegment[] = [
    { key: "photo", label: "静态照片", count: photoCount, color: "#475569", className: "is-photo" },
    { key: "live", label: "实况照片", count: liveCount, color: "#0284c7", className: "is-live" },
    { key: "video", label: "视频", count: videoCount, color: "#d97706", className: "is-video" },
  ];
  const storageSegments = allStorageSegments.filter((seg) => seg.count > 0);

  const activeSegment =
    !compact && !isRail && hoveredSegment
      ? storageSegments.find((seg) => seg.key === hoveredSegment.key)
      : undefined;
  const displayKey = activeSegment?.key ?? lastSegment?.key;
  const displaySegment = displayKey
    ? storageSegments.find((seg) => seg.key === displayKey)
    : undefined;
  const tooltipArrowX = activeSegment
    ? hoveredSegment!.arrowX
    : (lastSegment?.arrowX ?? 96);

  const handleSegmentPointerEnter = (
    segKey: StorageSegmentKey,
    e: React.PointerEvent<HTMLSpanElement>,
  ) => {
    if (compact || isRail || e.pointerType === "touch") return;
    const card = storageBarRef.current?.closest(".storage-card");
    const segEl = e.currentTarget;
    const cardRect = card?.getBoundingClientRect();
    const segRect = segEl.getBoundingClientRect();
    const cardWidth = cardRect ? cardRect.width : 212;
    const rawArrowX = cardRect
      ? segRect.left - cardRect.left + segRect.width / 2
      : segEl.offsetLeft + segEl.offsetWidth / 2 + 10;
    const arrowX = Math.min(Math.max(rawArrowX, 16), Math.max(16, cardWidth - 16));
    const next = { key: segKey, arrowX };
    setHoveredSegment(next);
    setLastSegment(next);
  };

  return (
    <>
      <aside
        className={`aura-sidebar ${mobileOpen ? "is-open" : ""}`}
        inert={compact && !mobileOpen}
        aria-hidden={(compact && !mobileOpen) || undefined}
      >
        <div className="sidebar-brand">
          <div className="sidebar-brand-top">
            <div className="brand-mark">
              <img src="/aura/favicon.svg" alt="Aura" />
              <strong>Aura</strong>
            </div>

            <button
              type="button"
              className="icon-btn sidebar-collapse-btn"
              title={collapsed ? "展开侧边栏 ([)" : "收起侧边栏 ([)"}
              aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
              aria-expanded={!collapsed}
              onClick={onToggleCollapse}
            >
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>

            <button
              type="button"
              className="icon-btn mobile-sidebar-close"
              aria-label="关闭导航菜单"
              onClick={onCloseMobile}
            >
              <X size={20} />
            </button>
          </div>

          <button
            type="button"
            className="btn sidebar-upload-cta"
            title={isRail ? "导入照片" : undefined}
            aria-label="导入照片"
            onClick={() => {
              onCloseMobile();
              onOpenUpload();
            }}
          >
            <CloudUpload size={16} />
            <span>导入照片</span>
          </button>
        </div>

        <nav
          className="sidebar-nav motion-tabs"
          ref={navIndicator.ref}
          style={navIndicator.style}
          aria-label="主导航"
        >
          {(
            [
              ["browse", "浏览与相片集"],
              ["curation", "版本与智能整理"],
              ["system", "处理与维护"],
            ] as const
          ).map(([secKey, secTitle]) => (
            <div className="nav-section" key={secKey}>
              <span className="nav-section-title">{secTitle}</span>
              {WORKSPACE_MODULES.filter((m) => m.section === secKey).map((mod) => {
                const rawBadge = mod.badgeCount?.(telemetry, albumsCount);
                const badge = mod.id === "trash" && rawBadge === 0 ? undefined : rawBadge;
                const isActive = activeView === mod.id;
                const isJobsError = mod.id === "jobs" && (telemetry?.errors || 0) > 0;
                const isJobsRunning = mod.id === "jobs" && !isJobsError && (telemetry?.queued || 0) > 0;
                const badgeClass = isJobsError
                  ? "nav-badge is-status-error"
                  : isJobsRunning
                    ? "nav-badge is-status-running"
                    : "nav-badge";
                const tooltip = isRail
                  ? `${mod.title}${badge !== undefined ? ` (${badge.toLocaleString("zh-CN")})` : ""}`
                  : undefined;

                return (
                  <button
                    type="button"
                    key={mod.id}
                    className={`nav-item ${isActive ? "is-active" : ""}`}
                    aria-current={isActive ? "page" : undefined}
                    aria-label={mod.title}
                    title={tooltip}
                    onClick={() => onSelectModule(mod.id)}
                  >
                    <span className="nav-item-label">
                      <ModuleIcon id={mod.id} />
                      <span>{mod.title}</span>
                    </span>
                    {badge !== undefined && (
                      <small className={badgeClass}>{badge.toLocaleString("zh-CN")}</small>
                    )}
                    {(isJobsError || isJobsRunning) && (
                      <i
                        className={`nav-dot-collapsed ${isJobsError ? "is-error" : ""}`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <footer className="sidebar-footer">
          {uploadActivity.total > 0 && (
            <button
              type="button"
              className="sidebar-activity-pill"
              title={
                isRail
                  ? `上传队列 ${uploadActivity.completed} / ${uploadActivity.total}`
                  : undefined
              }
              onClick={() => {
                onCloseMobile();
                onOpenUpload();
              }}
            >
              {uploadActivity.running || uploadActivity.scanning ? (
                <LoaderCircle size={15} className="spin" />
              ) : (
                <CheckCheck size={15} />
              )}
              <span>
                上传队列 {uploadActivity.completed} / {uploadActivity.total}
              </span>
            </button>
          )}

          {serverQueued > 0 ? (
            <button
              type="button"
              className="sidebar-activity-pill"
              title={isRail ? `正在处理 ${serverQueued} 项` : undefined}
              onClick={() => {
                onCloseMobile();
                onOpenJobs();
              }}
            >
              <LoaderCircle size={15} className="spin" />
              <span>正在处理 {serverQueued} 项</span>
            </button>
          ) : dinoPending > 0 ? (
            <button
              type="button"
              className="sidebar-activity-pill is-subtle"
              title={isRail ? `智能索引分析中 (${dinoPending})` : undefined}
              onClick={() => {
                onCloseMobile();
                onSelectModule("similar");
              }}
            >
              <Sparkles size={14} />
              <span>智能索引分析中 ({dinoPending.toLocaleString("zh-CN")})</span>
            </button>
          ) : null}

          {telemetry &&
            (isRail ? (
              <div
                className="storage-collapsed-chip"
                title={`原件存储 ${formatByteSize(telemetry.bytes)} · ${telemetry.originals.toLocaleString("zh-CN")} 份原件 / ${telemetry.total.toLocaleString("zh-CN")} 项`}
              >
                <HardDrive size={14} />
                <span>{formatByteSize(telemetry.bytes)}</span>
              </div>
            ) : (
              <div className={`storage-card ${activeSegment ? "is-inspecting" : ""}`}>
                {!compact && displaySegment && (
                  <div
                    className={`storage-tooltip ${activeSegment ? "is-visible" : ""}`}
                    role="tooltip"
                    aria-hidden={!activeSegment}
                    style={
                      {
                        "--tooltip-accent": displaySegment.color,
                        "--tooltip-arrow-x": `${tooltipArrowX}px`,
                      } as React.CSSProperties
                    }
                  >
                    <div className="storage-tooltip-head">
                      <span className="storage-tooltip-label">
                        <i className="storage-tooltip-dot" aria-hidden="true" />
                        <span>{displaySegment.label}</span>
                      </span>
                      <strong className="storage-tooltip-value">
                        {displaySegment.count.toLocaleString("zh-CN")} 项
                      </strong>
                    </div>
                    <div className="storage-tooltip-meta">
                      <span>图库项目占比</span>
                      <span>{formatSharePercent(displaySegment.count, breakdownSum)}</span>
                    </div>
                  </div>
                )}
                <div className="storage-row">
                  <span>原件存储</span>
                  <strong>{formatByteSize(telemetry.bytes)}</strong>
                </div>
                <div className="storage-bar-wrap">
                  <div
                    ref={storageBarRef}
                    className={`storage-bar ${activeSegment ? "has-hover" : ""}`}
                    aria-label={`项目分布：静态照片 ${photoCount.toLocaleString("zh-CN")} 项，实况照片 ${liveCount.toLocaleString("zh-CN")} 项，视频 ${videoCount.toLocaleString("zh-CN")} 项`}
                    onPointerLeave={!compact ? () => setHoveredSegment(null) : undefined}
                  >
                    {storageSegments.map((seg) => {
                      const isHovered = activeSegment?.key === seg.key;
                      return (
                        <span
                          key={seg.key}
                          className={`storage-seg ${seg.className} ${isHovered ? "is-hovered" : ""}`}
                          style={{ width: `${(seg.count / breakdownSum) * 100}%` }}
                          onPointerEnter={
                            !compact ? (e) => handleSegmentPointerEnter(seg.key, e) : undefined
                          }
                          onPointerMove={
                            !compact
                              ? (e) => {
                                  if (hoveredSegment?.key !== seg.key) {
                                    handleSegmentPointerEnter(seg.key, e);
                                  }
                                }
                              : undefined
                          }
                        >
                          <span className="storage-seg-fill" />
                        </span>
                      );
                    })}
                  </div>
                </div>
                <small>
                  {telemetry.originals.toLocaleString("zh-CN")} 份原件 ·{" "}
                  {telemetry.total.toLocaleString("zh-CN")} 项
                </small>
              </div>
            ))}
        </footer>
      </aside>

      <MotionPresence present={mobileOpen}>
        {mobileOpen && (
          <div className="mobile-sidebar-backdrop" onClick={onCloseMobile} />
        )}
      </MotionPresence>
    </>
  );
}
