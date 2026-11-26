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

  const liveCount = telemetry?.live || 0;
  const videoCount = telemetry?.videos || 0;
  const photoCount = telemetry ? Math.max(0, telemetry.total - liveCount - videoCount) : 0;
  const breakdownSum = Math.max(1, photoCount + liveCount + videoCount);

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
              <div className="storage-card">
                <div className="storage-row">
                  <span>原件存储</span>
                  <strong>{formatByteSize(telemetry.bytes)}</strong>
                </div>
                <div
                  className="storage-bar"
                  title={`照片 ${photoCount.toLocaleString("zh-CN")} · 实况 ${liveCount.toLocaleString("zh-CN")} · 视频 ${videoCount.toLocaleString("zh-CN")}`}
                >
                  {photoCount > 0 && (
                    <span
                      className="storage-seg is-photo"
                      style={{ width: `${(photoCount / breakdownSum) * 100}%` }}
                    />
                  )}
                  {liveCount > 0 && (
                    <span
                      className="storage-seg is-live"
                      style={{ width: `${(liveCount / breakdownSum) * 100}%` }}
                    />
                  )}
                  {videoCount > 0 && (
                    <span
                      className="storage-seg is-video"
                      style={{ width: `${(videoCount / breakdownSum) * 100}%` }}
                    />
                  )}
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
