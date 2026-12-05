import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  CheckCheck,
  CloudUpload,
  FolderOpen,
  Image as ImageIcon,
  ListChecks,
  LoaderCircle,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { APP_BASE, formatByteSize, requestJson } from "../core/client";
import {
  clearCompletedUploads,
  enqueueUploadFiles,
  getUploadSnapshot,
  pauseUploads,
  resolveUploadedAssetId,
  restoreTrashedUploadEntry,
  resumeUploads,
  setUploadDateBounds,
  startDirectoryWatch,
  stopDirectoryWatch,
  subscribeUploadEngine,
  type UploadQueueEntry,
  type UploadTaskPhase,
} from "../core/importer";
import { useIsPresent, useSlidingIndicator } from "../core/motion";
import { usePageScrollLock } from "../core/photo-view";
import { formatUploadRate } from "../core/upload-rate";
import type { StoredFile } from "../core/types";
import { ActionButton, RoundIconButton } from "./Icons";

const UPLOAD_PHASE_LABELS: Record<UploadTaskPhase, string> = {
  waiting: "等待上传",
  reading: "读取原件",
  unpacking: "解包实况照片",
  uploading: "上传中",
  verifying: "服务器校验中",
  adding: "等待加入相片集",
  done: "已保存",
  duplicate: "原件已存在",
  trashed: "已在最近删除中",
  skipped: "不在日期范围",
  error: "上传失败",
};

function UploadQueueItem({
  entry,
  onLocateAsset,
}: {
  entry: UploadQueueEntry;
  onLocateAsset: (entryId: string) => void;
}) {
  const active = ["reading", "unpacking", "uploading", "verifying", "adding"].includes(entry.state);
  return (
    <div className="queue-item">
      <span key={entry.state} className={`queue-state ${entry.state}`}>
        {entry.state === "trashed" ? (
          <Trash2 size={16} />
        ) : entry.state === "done" || entry.state === "duplicate" ? (
          <Check size={16} />
        ) : entry.state === "error" ? (
          <X size={16} />
        ) : active ? (
          <LoaderCircle className="spin" size={16} />
        ) : (
          <ImageIcon size={16} />
        )}
      </span>
      <div className="queue-info">
        <strong title={entry.name}>{entry.name}</strong>
        <small>
          {entry.error || UPLOAD_PHASE_LABELS[entry.state]} · {formatByteSize(entry.file.size)}
          {entry.state === "reading" && (
            <span>
              {entry.readProgress
                ? ` · 本地校验 ${Math.round(entry.readProgress * 100)}%`
                : " · 等待系统提供文件"}
            </span>
          )}
          {entry.state === "uploading" && (
            <span className="upload-rate"> · {formatUploadRate(entry.bytesPerSecond)}</span>
          )}
        </small>
        {entry.restoreError && (
          <small className="queue-restore-error">{entry.restoreError}</small>
        )}
        {entry.assetId && ["done", "duplicate", "trashed"].includes(entry.state) && (
          <div className="queue-actions">
            <button type="button" className="btn btn-sm" onClick={() => onLocateAsset(entry.id)}>
              定位照片
            </button>
            {entry.state === "trashed" && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={entry.restoring}
                onClick={() => void restoreTrashedUploadEntry(entry.id)}
              >
                {entry.restoring ? "正在恢复" : "恢复照片"}
              </button>
            )}
          </div>
        )}
        {active && (
          <div className={`progress-track${entry.state === "verifying" || entry.state === "adding" ? " is-verifying" : ""}`}>
            <i style={{ width: `${entry.progress * 100}%` }} />
          </div>
        )}
      </div>
      <small className="queue-progress">{Math.round(entry.progress * 100)}%</small>
    </div>
  );
}

export function ImportHubModal({
  activeTab,
  compact = false,
  targetAlbum = null,
  onSelectTab,
  onClose,
  onLocateAsset,
  onOpenJobsView,
}: {
  activeTab: string;
  compact?: boolean;
  targetAlbum?: { id: string; name: string } | null;
  onSelectTab: (tab: string) => void;
  onClose: () => void;
  onLocateAsset: (assetId: string) => void;
  onOpenJobsView: () => void;
}) {
  const present = useIsPresent();
  usePageScrollLock(present);

  const supportsDirectoryPicker =
    typeof window !== "undefined" && "showDirectoryPicker" in window;
  const effectiveTab = compact && activeTab === "sources" ? "files" : activeTab;

  const tabsIndicator = useSlidingIndicator(effectiveTab, ".active");
  const engine = useSyncExternalStore(subscribeUploadEngine, getUploadSnapshot);
  const modalRef = useRef<HTMLElement>(null);
  const filePickerRef = useRef<HTMLInputElement>(null);
  const dirPickerRef = useRef<HTMLInputElement>(null);

  const [serverJobs, setServerJobs] = useState<StoredFile[]>([]);
  const [serverJobError, setServerJobError] = useState("");
  const [locateError, setLocateError] = useState("");
  const [bindAlbum, setBindAlbum] = useState(true);

  useEffect(() => {
    setBindAlbum(true);
  }, [targetAlbum?.id]);

  const effectiveAlbum = bindAlbum && targetAlbum ? targetAlbum : null;

  useEffect(() => {
    if (compact && activeTab === "sources") {
      onSelectTab("files");
    }
  }, [compact, activeTab, onSelectTab]);

  useEffect(() => {
    modalRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const isBusy = engine.running || engine.scanning;
  const hasServerJobs = serverJobs.length > 0;

  useEffect(() => {
    if (effectiveTab === "apple") return;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const pollJobs = async () => {
      if (disposed || document.hidden) return;
      controller?.abort();
      const nextController = new AbortController();
      controller = nextController;
      try {
        const res = await requestJson<StoredFile[]>(
          "jobs",
          undefined,
          "GET",
          nextController.signal,
        );
        if (!disposed && !nextController.signal.aborted) {
          setServerJobs(res);
          setServerJobError("");
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!disposed) {
          setServerJobError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    const scheduleNext = () => {
      if (disposed || document.hidden) return;
      const delay = isBusy || hasServerJobs ? 4000 : 15000;
      timer = setTimeout(() => {
        void pollJobs().finally(() => {
          scheduleNext();
        });
      }, delay);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        controller?.abort();
      } else {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        void pollJobs().finally(() => {
          scheduleNext();
        });
      }
    };

    void pollJobs().finally(() => {
      scheduleNext();
    });
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [effectiveTab, isBusy, hasServerJobs]);

  const tabItems = compact
    ? [
        ["files", "文件上传"],
        ["apple", "Apple 照片库"],
      ]
    : [
        ["files", "文件上传"],
        ["sources", "持续导入"],
        ["apple", "Apple 照片库"],
      ];
  const doneCount = engine.items.filter((x) =>
    ["done", "duplicate", "trashed", "skipped"].includes(x.state),
  ).length;
  const errorCount = engine.items.filter((x) => x.state === "error").length;
  const current: UploadQueueEntry[] = [];
  const preparing: UploadQueueEntry[] = [];
  const waiting: UploadQueueEntry[] = [];
  const completed: UploadQueueEntry[] = [];
  for (const entry of engine.items) {
    if (entry.state === "uploading" || entry.state === "verifying") current.push(entry);
    else if (["reading", "unpacking", "adding", "error"].includes(entry.state)) preparing.push(entry);
    else if (entry.state === "waiting") waiting.push(entry);
    else completed.push(entry);
  }
  const pending = [...preparing, ...waiting].slice(0, 150);
  const recentSlots = 150 - pending.length;
  const remaining = [...pending, ...(recentSlots ? completed.slice(-recentSlots) : [])];
  const hiddenCount = engine.items.length - current.length - remaining.length;
  const locateEntry = (entryId: string) => {
    void resolveUploadedAssetId(entryId)
      .then(onLocateAsset)
      .catch((err) => setLocateError(err instanceof Error ? err.message : String(err)));
  };

  return (
    <div className="modal-scrim upload-scrim" onClick={onClose}>
      <section
        ref={modalRef}
        tabIndex={-1}
        className="modal-card upload-modal"
        role="dialog"
        aria-modal="true"
        aria-label="添加到 Aura"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-header">
          <div>
            <h2>添加到 Aura</h2>
          </div>
          <RoundIconButton title="关闭" onClick={onClose}>
            <X size={20} />
          </RoundIconButton>
        </header>

        <div
          className="modal-tabs motion-tabs"
          ref={tabsIndicator.ref}
          style={tabsIndicator.style}
        >
          {tabItems.map(([id, title]) => (
            <button
              type="button"
              key={id}
              onClick={() => onSelectTab(id)}
              className={effectiveTab === id ? "active" : ""}
              aria-pressed={effectiveTab === id}
            >
              {title}
            </button>
          ))}
        </div>

        <div className="modal-body" key={effectiveTab}>
          {effectiveTab !== "apple" && effectiveAlbum && (
            <div className="upload-target-album-bar">
              <span>
                导入后自动加入相簿 <strong>{effectiveAlbum.name}</strong>
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setBindAlbum(false)}
              >
                改为仅存照片库
              </button>
            </div>
          )}

          {effectiveTab !== "apple" && (
            <div className="upload-dates">
              <label>
                <span>拍摄日期</span>
                <input
                  type="date"
                  disabled={isBusy}
                  value={engine.from}
                  max={engine.to || undefined}
                  onChange={(e) => setUploadDateBounds(e.target.value, engine.to)}
                />
              </label>
              <span>—</span>
              <label>
                <span>结束日期</span>
                <input
                  type="date"
                  disabled={isBusy}
                  min={engine.from || undefined}
                  value={engine.to}
                  onChange={(e) => setUploadDateBounds(engine.from, e.target.value)}
                />
              </label>
              {(engine.from || engine.to) && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setUploadDateBounds("", "")}
                >
                  不限日期
                </button>
              )}
            </div>
          )}

          {effectiveTab === "files" && (
            <>
              <button
                type="button"
                className="dropzone"
                onClick={() => filePickerRef.current?.click()}
              >
                <div className="upload-symbol">
                  <CloudUpload size={28} strokeWidth={1.5} />
                </div>
                <strong>选择照片与视频</strong>
                <span>也可以直接将文件拖入窗口</span>
              </button>
              <div className="upload-options">
                <button
                  type="button"
                  onClick={() => dirPickerRef.current?.click()}
                >
                  <FolderOpen size={15} />
                  <span>选择整个文件夹</span>
                </button>
                <span>HEIC · RAW · JPEG · MOV · MP4 · LIVP</span>
              </div>
              <p className="upload-note">
                LIVP 会自动解包为实况照片。iPhone 照片库原件可使用 Apple 客户端导入；系统选图器可能只提供静态照片。
              </p>
            </>
          )}

          {effectiveTab === "sources" && (
            <div className="source-panel">
              <div className="source-icon">
                <FolderOpen size={28} />
              </div>
              <h3>
                {engine.watching ? engine.sourceName : "持续读取一个文件夹"}
              </h3>
              <p>
                页面保持打开时，每 30 秒检查新增文件，按上方拍摄日期范围上传。中断后可继续。
              </p>
              <div className="source-actions">
                {engine.watching ? (
                  <ActionButton onClick={stopDirectoryWatch}>
                    <Pause size={15} />
                    <span>停止监测</span>
                  </ActionButton>
                ) : (
                  <>
                    <ActionButton
                      variant="primary"
                      disabled={!supportsDirectoryPicker}
                      onClick={() => void startDirectoryWatch()}
                    >
                      <FolderOpen size={15} />
                      <span>选择文件夹</span>
                    </ActionButton>
                    <ActionButton
                      disabled={!supportsDirectoryPicker}
                      onClick={() => void startDirectoryWatch(true)}
                    >
                      <RefreshCw size={15} />
                      <span>重新连接</span>
                    </ActionButton>
                  </>
                )}
              </div>
              {!supportsDirectoryPicker && (
                <div className="source-compat-note">
                  <p>
                    当前浏览器不支持文件夹持续监测（需桌面端 Chrome / Edge 的 File System Access API）。
                  </p>
                  <div className="source-compat-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onSelectTab("files")}
                    >
                      改用文件上传
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onSelectTab("apple")}
                    >
                      使用 Apple 客户端
                    </button>
                  </div>
                </div>
              )}
              <small>Chrome 支持文件夹持续读取；Apple 照片库请使用客户端。</small>
            </div>
          )}

          {effectiveTab === "apple" && (
            <div className="apple-panel">
              <div className="apple-illustration">
                <Monitor size={58} strokeWidth={1.1} />
                <Smartphone size={32} strokeWidth={1.3} />
                <span className="connection-line" />
                <img src={`${APP_BASE}favicon.svg`} alt="Aura" />
              </div>
              <h3>原样上传你的 Apple 照片库</h3>
              <p>
                按拍摄日期持续导入，直接读取原始照片、实况视频、RAW 和编辑资源。客户端沿用门户设备授权。
              </p>
              <div className="apple-download-row">
                <a
                  className="btn btn-primary"
                  href="https://github.com/Crashmere/Aura/releases/latest/download/Aura-macOS.dmg"
                >
                  <ArrowDownToLine size={16} />
                  <span>下载 Mac 客户端</span>
                </a>
                <a
                  className="btn"
                  href="https://github.com/Crashmere/Aura/releases/latest/download/Aura-iOS.ipa"
                >
                  <Smartphone size={16} />
                  <span>下载 iOS 安装包</span>
                </a>
              </div>
              <ol>
                <li>打开客户端，输入此服务器地址并完成门户授权。</li>
                <li>允许访问照片，选择日期范围，开始持续上传。</li>
              </ol>
              <div className="platform-note">
                <Smartphone size={18} />
                <p>
                  iOS 安装包使用 AltStore 或 Sideloadly 自签安装。网页无法后台扫描系统照片库。
                </p>
              </div>
              <a
                className="text-link"
                href="https://github.com/Crashmere/Aura/blob/main/docs/APPLE.md"
                target="_blank"
                rel="noreferrer"
              >
                <span>客户端说明</span>
                <ArrowUpRight size={14} />
              </a>
            </div>
          )}

          {engine.error && <div className="inline-alert">{engine.error}</div>}
          {locateError && (
            <div className="inline-alert" role="alert">
              {locateError}
            </div>
          )}

          {effectiveTab !== "apple" && engine.items.length > 0 && (
            <div className="upload-queue">
              <div className="queue-header">
                <span className="queue-summary">
                  <strong>{doneCount} / {engine.items.length} 个文件</strong>
                  <small className="upload-rate" title="最近 2 秒浏览器发送字节的合计速率">
                    总上传速率 {formatUploadRate(engine.totalBytesPerSecond)}
                  </small>
                </span>
                <div>
                  {isBusy && !engine.paused ? (
                    <button type="button" className="btn btn-sm" onClick={pauseUploads}>
                      <Pause size={14} />
                      <span>暂停</span>
                    </button>
                  ) : engine.paused || errorCount ? (
                    <button type="button" className="btn btn-sm" onClick={resumeUploads}>
                      <Play size={14} />
                      <span>继续{errorCount ? " / 重试" : ""}</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!doneCount}
                    onClick={clearCompletedUploads}
                  >
                    清除已完成
                  </button>
                </div>
              </div>

              <div className="queue-items">
                {current.length > 0 && (
                  <div className="queue-current-items">
                    {current.map((entry) => (
                      <UploadQueueItem key={entry.id} entry={entry} onLocateAsset={locateEntry} />
                    ))}
                  </div>
                )}
                <div className="queue-remaining-items">
                  {remaining.map((entry) => (
                    <UploadQueueItem key={entry.id} entry={entry} onLocateAsset={locateEntry} />
                  ))}
                  {hiddenCount > 0 && (
                    <div className="queue-more">另有 {hiddenCount} 个文件未显示</div>
                  )}
                </div>
              </div>
            </div>
          )}

          {effectiveTab !== "apple" && serverJobError && (
            <div className="inline-alert" role="alert">
              {serverJobError}
            </div>
          )}

          {effectiveTab !== "apple" && (
            <button
              type="button"
              className="text-link processing-link"
              onClick={onOpenJobsView}
            >
              <ListChecks size={15} />
              <span>查看全部导入与处理任务</span>
            </button>
          )}

          {effectiveTab !== "apple" && serverJobs.length > 0 && (
            <details className="processing-jobs">
              <summary>服务器处理 · {serverJobs.length} 项</summary>
              {serverJobs.map((f) => (
                <div key={f.hash}>
                  <span>
                    {f.name}
                    <small>
                      {f.status === "error"
                        ? f.error || "预览处理失败，原件已保存"
                        : f.status === "queued"
                          ? "等待整理"
                          : "正在生成预览"}
                    </small>
                  </span>
                  {f.status === "error" && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        void requestJson(`files/${f.hash}/retry`, {})
                          .then(() =>
                            requestJson<StoredFile[]>("jobs").then(setServerJobs),
                          )
                          .catch((err) =>
                            setServerJobError(
                              err instanceof Error ? err.message : String(err),
                            ),
                          )
                      }
                    >
                      重试
                    </button>
                  )}
                </div>
              ))}
            </details>
          )}
        </div>

        <footer className="modal-footer">
          <span className="upload-footer-badge">
            <CheckCheck size={15} />
            <span>原件校验 · 自动去重 · 断点续传</span>
          </span>
          <ActionButton onClick={onClose}>
            {isBusy ? "收起" : "完成"}
          </ActionButton>
        </footer>

        <input
          ref={filePickerRef}
          hidden
          type="file"
          multiple
          onChange={(e) => {
            enqueueUploadFiles(Array.from(e.target.files || []), effectiveAlbum?.id || "");
            e.target.value = "";
          }}
        />
        <input
          ref={dirPickerRef}
          hidden
          type="file"
          multiple
          {...({
            webkitdirectory: "",
          } as React.InputHTMLAttributes<HTMLInputElement>)}
          onChange={(e) => {
            enqueueUploadFiles(Array.from(e.target.files || []), effectiveAlbum?.id || "");
            e.target.value = "";
          }}
        />
      </section>
    </div>
  );
}
