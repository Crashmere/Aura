import { useEffect, useState } from "react";
import {
  Camera,
  Check,
  Clock,
  Columns2,
  Copy,
  FileImage,
  FolderOpen,
  Layers3,
  LoaderCircle,
  MapPin,
  Play,
  Scissors,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import {
  buildMediaUrl,
  describeOriginalRole,
  formatByteSize,
  formatHumanDate,
  projectVersionAsAsset,
  summarizeNativeAdjustments,
} from "../../core/client";
import type {
  AlbumReference,
  AssetDetailPayload,
  CatalogAsset,
  NativeEditRecord,
  StoredFile,
} from "../../core/types";
import { MotionPresence, useSlidingIndicator } from "../../core/motion";
import { RoundIconButton } from "../Icons";
import {
  describeEditorSource,
  formatAperture,
  formatFocalLength,
  formatGpsCoordinates,
  formatShutterSpeed,
  pickMetaValue,
} from "./formatters";

export type InspectorTabId = "overview" | "versions" | "edits" | "raw";

/** Slide-over (desktop) / fixed half-sheet (mobile) asset detail and EXIF inspector. */
export function LightboxInspector({
  infoOpen,
  compact,
  infoTab,
  onChangeTab,
  onClose,
  asset,
  effectiveAsset,
  detail,
  detailLoading,
  dims,
  assetAlbums,
  files,
  matchedEdits,
  combinedMeta,
  playingVideoFile,
  primaryAssetView,
  isLocked,
  onLocateAlbum,
  onSelectVersion,
  onToggleVideoFile,
  onSetAsPrimary,
  onOpenCompare,
  onSplitVersionOut,
  onNotify,
}: {
  infoOpen: boolean;
  compact: boolean;
  infoTab: InspectorTabId;
  onChangeTab: (tab: InspectorTabId) => void;
  onClose: () => void;
  asset: CatalogAsset;
  effectiveAsset: CatalogAsset;
  detail: AssetDetailPayload | null;
  detailLoading: boolean;
  dims: { width: number; height: number };
  assetAlbums: AlbumReference[];
  files: StoredFile[];
  matchedEdits: NativeEditRecord[];
  combinedMeta: Record<string, unknown>;
  playingVideoFile: StoredFile | null;
  primaryAssetView: CatalogAsset;
  isLocked: boolean;
  onLocateAlbum: (albumId: string) => void;
  onSelectVersion: (hash: string) => void;
  onToggleVideoFile: (file: StoredFile) => void;
  onSetAsPrimary: (hash: string) => void;
  onOpenCompare: (left: CatalogAsset, right: CatalogAsset) => void;
  onSplitVersionOut: (hash: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const inspectorTabs = useSlidingIndicator(`${infoOpen}:${infoTab}`, '[aria-selected="true"]');
  const [metaFilter, setMetaFilter] = useState("");
  const [gpsCopied, setGpsCopied] = useState(false);

  useEffect(() => {
    setGpsCopied(false);
  }, [asset.id, effectiveAsset.primary]);

  const cameraText = pickMetaValue(combinedMeta, ["Model", "Make"]);
  const lensText = pickMetaValue(combinedMeta, [
    "LensModel",
    "Lens",
    "LensID",
    "LensSpecification",
  ]);
  const focalText = formatFocalLength(pickMetaValue(combinedMeta, ["FocalLength"]));
  const apertureText = formatAperture(pickMetaValue(combinedMeta, ["FNumber", "ApertureValue"]));
  const shutterText = formatShutterSpeed(pickMetaValue(combinedMeta, ["ExposureTime", "ShutterSpeedValue"]));
  const isoText = pickMetaValue(combinedMeta, ["ISO", "ISOSpeedRatings"]);
  const gpsInfo = formatGpsCoordinates(pickMetaValue(combinedMeta, ["GPSPosition", "GPSCoordinates"]));

  const q = metaFilter.trim().toLowerCase();
  const filteredMetaEntries = q
    ? Object.entries(combinedMeta).filter(
        ([k, v]) => k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q),
      )
    : Object.entries(combinedMeta);

  async function copyGps(copyValue: string) {
    try {
      await navigator.clipboard.writeText(copyValue);
      setGpsCopied(true);
      window.setTimeout(() => setGpsCopied(false), 1800);
    } catch {
      onNotify("无法访问剪贴板，请手动复制坐标", true);
    }
  }

  return (
    <>
      {compact && infoOpen && (
        <div
          className="inspector-mobile-backdrop"
          aria-hidden="true"
          onClick={onClose}
        />
      )}
      <div
        className="inspector-reveal"
        data-open={infoOpen ? "true" : "false"}
        aria-hidden={!infoOpen}
        inert={!infoOpen}
      >
        <div className="inspector-reveal-inner">
          <MotionPresence present={infoOpen} variant="panel" exitMs={220}>
            {infoOpen && (
              <aside className="lightbox-inspector" aria-label="照片详情与资源管理">
                <header className="inspector-header">
                  <div
                    className="inspector-tabs motion-tabs"
                    role="tablist"
                    ref={inspectorTabs.ref}
                    style={inspectorTabs.style}
                  >
                    {(
                      [
                        ["overview", "概览"],
                        ["versions", `原件 (${files.length || asset.variants})`],
                        ...(matchedEdits.length ? [["edits", "编辑记录"]] : []),
                        ["raw", "EXIF"],
                      ] as [InspectorTabId, string][]
                    ).map(([tabId, label]) => (
                      <button
                        type="button"
                        role="tab"
                        key={tabId}
                        aria-selected={infoTab === tabId}
                        className={infoTab === tabId ? "active" : ""}
                        onClick={() => onChangeTab(tabId)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <RoundIconButton title="收起详情面板" onClick={onClose}>
                    <X size={17} />
                  </RoundIconButton>
                </header>

                <div className="inspector-body" key={infoTab}>
                  {detailLoading && !detail && (
                    <div className="loading-inline">
                      <LoaderCircle size={18} className="spin" />
                      <span>正在读取原件与元数据…</span>
                    </div>
                  )}

                  {infoTab === "overview" && (
                    <div className="inspector-section-list">
                      <section className="inspector-card">
                        <h4>基本属性</h4>
                        <dl className="inspector-kv">
                          <div>
                            <dt>
                              <FileImage size={14} /> 文件名
                            </dt>
                            <dd className="inspector-filename">{effectiveAsset.name}</dd>
                          </div>
                          <div>
                            <dt>
                              <Clock size={14} /> 拍摄时间
                            </dt>
                            <dd>
                              {formatHumanDate(effectiveAsset.capturedAt, true)}{" "}
                              {new Date(effectiveAsset.capturedAt).toLocaleTimeString("zh-CN")}
                            </dd>
                          </div>
                          <div>
                            <dt>尺寸与体积</dt>
                            <dd>
                              {dims.width} × {dims.height} ·{" "}
                              {((dims.width * dims.height) / 1_000_000).toFixed(1)} MP ·{" "}
                              {formatByteSize(effectiveAsset.size)}
                            </dd>
                          </div>
                          {effectiveAsset.grouping && (
                            <div>
                              <dt>
                                <Layers3 size={14} /> 版本组织
                              </dt>
                              <dd>
                                {effectiveAsset.grouping === "manual"
                                  ? `手动归并（共 ${effectiveAsset.variants} 份原件）`
                                  : `自动组合（${effectiveAsset.imageVersions} 个照片版本，共 ${effectiveAsset.variants} 份原件）`}
                              </dd>
                            </div>
                          )}
                          {assetAlbums.length > 0 && (
                            <div>
                              <dt>
                                <FolderOpen size={14} /> 所属相片集
                              </dt>
                              <dd>
                                <div className="inspector-album-list">
                                  {assetAlbums.map((album) => (
                                    <button
                                      key={album.id}
                                      type="button"
                                      className="inspector-album-pill"
                                      disabled={isLocked}
                                      title={`在「${album.name}」中定位`}
                                      onClick={() => onLocateAlbum(album.id)}
                                    >
                                      {album.name}
                                    </button>
                                  ))}
                                </div>
                              </dd>
                            </div>
                          )}
                          {gpsInfo && (
                            <div>
                              <dt>
                                <MapPin size={14} /> 地理位置
                              </dt>
                              <dd className="inspector-gps-row">
                                <span>{gpsInfo.display}</span>
                                <button
                                  type="button"
                                  className="inspector-copy-btn"
                                  onClick={() => void copyGps(gpsInfo.copyValue)}
                                  title="复制经纬度坐标"
                                >
                                  {gpsCopied ? <Check size={12} /> : <Copy size={12} />}
                                  <span>{gpsCopied ? "已复制" : "复制"}</span>
                                </button>
                              </dd>
                            </div>
                          )}
                        </dl>
                      </section>

                      {(cameraText || lensText || focalText || apertureText || shutterText || isoText) && (
                        <section className="inspector-card">
                          <h4>
                            <Camera size={14} /> 拍摄设备与曝光
                          </h4>
                          <div className="camera-badges">
                            {cameraText && <span className="equip-pill">{cameraText}</span>}
                            {lensText && <span className="equip-pill">{lensText}</span>}
                          </div>
                          <div className="exposure-grid">
                            {focalText && (
                              <div>
                                <small>焦距</small>
                                <strong>{focalText}</strong>
                              </div>
                            )}
                            {apertureText && (
                              <div>
                                <small>光圈</small>
                                <strong>{apertureText}</strong>
                              </div>
                            )}
                            {shutterText && (
                              <div>
                                <small>快门</small>
                                <strong>{shutterText}</strong>
                              </div>
                            )}
                            {isoText && (
                              <div>
                                <small>ISO</small>
                                <strong>{isoText}</strong>
                              </div>
                            )}
                          </div>
                        </section>
                      )}
                    </div>
                  )}

                  {infoTab === "versions" && (
                    <div className="inspector-section-list">
                      {files.map((file) => {
                        const isPrimary = file.hash === (detail?.asset.primary || asset.primary);
                        const isCurrent = file.hash === effectiveAsset.primary;
                        const isImg = file.mime.startsWith("image/");
                        const isVid = file.mime.startsWith("video/");
                        return (
                          <article
                            key={file.hash}
                            className={`resource-item-card ${isCurrent ? "is-viewing" : ""}`}
                          >
                            <div className="resource-item-head">
                              <div>
                                <span className="resource-role-badge">
                                  {describeOriginalRole(file)}
                                </span>
                                {isPrimary && (
                                  <span className="resource-primary-badge">
                                    <Star size={11} /> 主版本
                                  </span>
                                )}
                              </div>
                              <small className="mono-hash">{file.hash.slice(0, 10)}</small>
                            </div>
                            <strong className="resource-filename">{file.name}</strong>
                            <small className="resource-specs">
                              {file.width > 0 && file.height > 0
                                ? `${file.width} × ${file.height} · `
                                : ""}
                              {formatByteSize(file.size)} · {file.mime}
                            </small>

                            <div className="resource-actions">
                              {isImg && !isCurrent && (
                                <button
                                  type="button"
                                  onClick={() => onSelectVersion(file.hash)}
                                >
                                  预览此版本
                                </button>
                              )}
                              {isVid && (
                                <button
                                  type="button"
                                  onClick={() => onToggleVideoFile(file)}
                                >
                                  <Play size={12} />
                                  <span>
                                    {playingVideoFile?.hash === file.hash
                                      ? "返回照片"
                                      : "播放视频"}
                                  </span>
                                </button>
                              )}
                              {isImg && !isPrimary && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isLocked}
                                    onClick={() => onSetAsPrimary(file.hash)}
                                  >
                                    设为主版本
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenCompare(
                                        primaryAssetView,
                                        projectVersionAsAsset(
                                          detail?.asset || asset,
                                          file,
                                          files,
                                        ),
                                      )
                                    }
                                  >
                                    <Columns2 size={12} />
                                    <span>对比主版本</span>
                                  </button>
                                </>
                              )}
                              {files.length > 1 && (
                                <button
                                  type="button"
                                  disabled={isLocked}
                                  onClick={() => onSplitVersionOut(file.hash)}
                                >
                                  <Scissors size={12} />
                                  <span>分离为独立项</span>
                                </button>
                              )}
                              <a
                                href={buildMediaUrl(file.hash, "original")}
                                download={file.name}
                              >
                                下载原件
                              </a>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}

                  {infoTab === "edits" && (
                    <div className="inspector-section-list">
                      {matchedEdits.map((rec: NativeEditRecord) => {
                        const summaryRows = summarizeNativeAdjustments(rec);
                        return (
                          <section key={rec.hash} className="inspector-card">
                            <div className="edit-record-header">
                              <strong>
                                <Sparkles size={14} /> {describeEditorSource(rec.editor)}
                              </strong>
                              {rec.timestamp && (
                                <small>{formatHumanDate(rec.timestamp, true)}</small>
                              )}
                            </div>
                            <small className="edit-format-tag">
                              格式 {rec.format || "Apple Adjustment"} · 版本{" "}
                              {rec.version || "1.0"}
                            </small>
                            {rec.state === "parsed" && summaryRows.length > 0 ? (
                              <dl className="inspector-kv">
                                {summaryRows.map((row, idx) => (
                                  <div key={idx}>
                                    <dt>{row.label}</dt>
                                    <dd>{row.value}</dd>
                                  </div>
                                ))}
                              </dl>
                            ) : (
                              <p className="inspector-note">
                                {rec.state === "unsupported"
                                  ? "此原生编辑记录使用私有二进制格式，已完整保留原件供下载。"
                                  : "未包含可识别的启用项。"}
                              </p>
                            )}
                          </section>
                        );
                      })}
                    </div>
                  )}

                  {infoTab === "raw" && (
                    <div className="inspector-raw-meta">
                      <input
                        type="search"
                        placeholder="筛选 EXIF / QuickTime 标签…"
                        value={metaFilter}
                        onChange={(e) => setMetaFilter(e.target.value)}
                      />
                      <dl className="raw-meta-list">
                        {filteredMetaEntries.map(([k, v]) => (
                          <div key={k}>
                            <dt>{k}</dt>
                            <dd>{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </div>
              </aside>
            )}
          </MotionPresence>
        </div>
      </div>
    </>
  );
}
