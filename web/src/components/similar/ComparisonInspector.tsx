import { useEffect, useState } from "react";
import { LoaderCircle, Star, X } from "lucide-react";
import {
  describeOriginalRole,
  fileExtensionLabel,
  formatByteSize,
  formatCaptureTime,
  formatCaptureTimeDelta,
  formatDurationClock,
  formatLocalCaptureTime,
  orientedDimensions,
  requestJson,
  summarizeNativeAdjustments,
} from "../../core/client";
import type { AssetDetailPayload, CatalogAsset } from "../../core/types";
import { RoundIconButton } from "../Icons";

function pickMeta(meta: Record<string, unknown>, suffixes: string[]): string {
  for (const suffix of suffixes) {
    const key = Object.keys(meta).find((k) => k === suffix || k.endsWith(`:${suffix}`));
    if (key && meta[key] !== undefined && meta[key] !== null && String(meta[key]).trim()) {
      return String(meta[key]).trim();
    }
  }
  return "";
}

function summarizeEdits(detail: AssetDetailPayload | null): string {
  if (!detail?.edits?.length) return "无";
  const labels = new Set<string>();
  for (const rec of detail.edits) {
    if (rec.state === "parsed") {
      for (const row of summarizeNativeAdjustments(rec)) {
        labels.add(row.label);
      }
    } else if (rec.state === "unsupported") {
      labels.add("原生私有编辑记录");
    }
  }
  return labels.size ? [...labels].join("、") : "无启用项";
}

function exposureLine(meta: Record<string, unknown>): string {
  const focal = pickMeta(meta, ["FocalLength"]);
  const aperture = pickMeta(meta, ["FNumber", "ApertureValue"]);
  const shutter = pickMeta(meta, ["ExposureTime", "ShutterSpeedValue"]);
  const iso = pickMeta(meta, ["ISO", "ISOSpeedRatings"]);
  return [
    focal,
    aperture ? `ƒ/${aperture.replace(/^f\//i, "")}` : "",
    shutter ? `${shutter}s` : "",
    iso ? `ISO ${iso}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function ComparisonInspector({
  left,
  right,
  open,
  cache,
  onClose,
}: {
  left: CatalogAsset;
  right: CatalogAsset;
  open: boolean;
  cache: Map<string, AssetDetailPayload>;
  onClose: () => void;
}) {
  const [leftDetail, setLeftDetail] = useState<AssetDetailPayload | null>(
    () => cache.get(left.id) || null,
  );
  const [rightDetail, setRightDetail] = useState<AssetDetailPayload | null>(
    () => cache.get(right.id) || null,
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLeftDetail(cache.get(left.id) || null);
    setRightDetail(cache.get(right.id) || null);
    if (!open) return;

    const controller = new AbortController();
    const missingIds = [left.id, right.id].filter((id, idx, arr) => !cache.has(id) && arr.indexOf(id) === idx);
    if (!missingIds.length) {
      setLoading(false);
      return;
    }

    setLoading(true);
    void Promise.all(
      missingIds.map(async (id) => {
        try {
          const payload = await requestJson<AssetDetailPayload>(
            `assets/${id}`,
            undefined,
            undefined,
            controller.signal,
          );
          cache.set(id, payload);
        } catch {
          /* Keep partial fallback metadata from card */
        }
      }),
    ).finally(() => {
      if (!controller.signal.aborted) {
        setLeftDetail(cache.get(left.id) || null);
        setRightDetail(cache.get(right.id) || null);
        setLoading(false);
      }
    });

    return () => controller.abort();
  }, [open, left.id, right.id, cache]);

  if (!open) return null;

  const leftDims = orientedDimensions(left);
  const rightDims = orientedDimensions(right);
  const leftMeta = leftDetail?.metadata || {};
  const rightMeta = rightDetail?.metadata || {};
  const delta = formatCaptureTimeDelta(left.capturedAt, right.capturedAt);

  const leftFile = leftDetail?.files.find((f) => f.hash === left.primary);
  const rightFile = rightDetail?.files.find((f) => f.hash === right.primary);

  const rows: {
    label: string;
    a: string;
    b: string;
    diff?: boolean;
    note?: string;
    mono?: boolean;
  }[] = [
    {
      label: "文件名",
      a: left.name,
      b: right.name,
      diff: left.name !== right.name,
    },
    {
      label: "格式 / 类型",
      a: `${fileExtensionLabel(left.name, leftFile?.mime) || "未知"} · ${left.kind === "live" ? "实况照片" : left.kind === "video" ? "视频" : "静态照片"}`,
      b: `${fileExtensionLabel(right.name, rightFile?.mime) || "未知"} · ${right.kind === "live" ? "实况照片" : right.kind === "video" ? "视频" : "静态照片"}`,
      diff:
        fileExtensionLabel(left.name, leftFile?.mime) !== fileExtensionLabel(right.name, rightFile?.mime) ||
        left.kind !== right.kind,
    },
    {
      label: "原件体积",
      a: formatByteSize(left.size),
      b: formatByteSize(right.size),
      diff: left.size !== right.size,
      mono: true,
    },
    {
      label: "显示分辨率",
      a: `${leftDims.width} × ${leftDims.height} (${((leftDims.width * leftDims.height) / 1_000_000).toFixed(1)} MP)${left.rotation ? ` · 旋转 ${left.rotation}°` : ""}`,
      b: `${rightDims.width} × ${rightDims.height} (${((rightDims.width * rightDims.height) / 1_000_000).toFixed(1)} MP)${right.rotation ? ` · 旋转 ${right.rotation}°` : ""}`,
      diff: leftDims.width !== rightDims.width || leftDims.height !== rightDims.height,
      mono: true,
    },
    {
      label: "拍摄时间（原始）",
      a: formatCaptureTime(left.capturedAt) || "未知时间",
      b: formatCaptureTime(right.capturedAt) || "未知时间",
      diff: left.capturedAt !== right.capturedAt,
      note: delta.detailLabel || undefined,
      mono: true,
    },
    {
      label: "拍摄时间（本地换算）",
      a: formatLocalCaptureTime(left.capturedAt),
      b: formatLocalCaptureTime(right.capturedAt),
      diff: delta.order !== 0 && delta.order !== null,
      mono: true,
    },
  ];

  if (left.kind === "video" || right.kind === "video" || left.kind === "live" || right.kind === "live") {
    const lDur = left.kind === "live" ? left.motionDuration : left.duration;
    const rDur = right.kind === "live" ? right.motionDuration : right.duration;
    const lFps = left.kind === "live" ? left.motionFrameRate : left.frameRate;
    const rFps = right.kind === "live" ? right.motionFrameRate : right.frameRate;
    const aText = lDur ? `${formatDurationClock(lDur)}${lFps ? ` · ${lFps.toFixed(1)} fps` : ""}` : "—";
    const bText = rDur ? `${formatDurationClock(rDur)}${rFps ? ` · ${rFps.toFixed(1)} fps` : ""}` : "—";
    if (aText !== "—" || bText !== "—") {
      rows.push({
        label: left.kind === "video" || right.kind === "video" ? "时长与帧率" : "实况动态",
        a: aText,
        b: bText,
        diff: aText !== bText,
        mono: true,
      });
    }
  }

  const lAlbums = (left.albums || []).map((x) => x.name).join("、") || "未归入相片集";
  const rAlbums = (right.albums || []).map((x) => x.name).join("、") || "未归入相片集";
  rows.push({
    label: "所属相片集",
    a: lAlbums,
    b: rAlbums,
    diff: lAlbums !== rAlbums,
  });

  const lCam = pickMeta(leftMeta, ["Model", "Make"]);
  const rCam = pickMeta(rightMeta, ["Model", "Make"]);
  if (lCam || rCam) {
    rows.push({ label: "拍摄设备", a: lCam || "—", b: rCam || "—", diff: lCam !== rCam });
  }

  const lLens = pickMeta(leftMeta, ["LensModel", "Lens", "LensID", "LensSpecification"]);
  const rLens = pickMeta(rightMeta, ["LensModel", "Lens", "LensID", "LensSpecification"]);
  if (lLens || rLens) {
    rows.push({ label: "镜头", a: lLens || "—", b: rLens || "—", diff: lLens !== rLens });
  }

  const lExp = exposureLine(leftMeta);
  const rExp = exposureLine(rightMeta);
  if (lExp || rExp) {
    rows.push({ label: "曝光参数", a: lExp || "—", b: rExp || "—", diff: lExp !== rExp, mono: true });
  }

  const lGps = pickMeta(leftMeta, ["GPSPosition", "GPSCoordinates"]);
  const rGps = pickMeta(rightMeta, ["GPSPosition", "GPSCoordinates"]);
  if (lGps || rGps) {
    rows.push({ label: "地理位置", a: lGps || "—", b: rGps || "—", diff: lGps !== rGps, mono: true });
  }

  if (leftDetail || rightDetail) {
    const lEdit = summarizeEdits(leftDetail);
    const rEdit = summarizeEdits(rightDetail);
    if (lEdit !== "无" || rEdit !== "无") {
      rows.push({ label: "原生编辑记录", a: lEdit, b: rEdit, diff: lEdit !== rEdit });
    }
  }

  return (
    <aside className="cs-inspector" aria-label="参数对比抽屉">
      <header className="cs-inspector-head">
        <div>
          <strong>参数与原件对比</strong>
          {loading && <LoaderCircle size={13} className="spin" aria-label="正在加载参数" />}
        </div>
        <RoundIconButton title="收起参数对比（I）" onClick={onClose}>
          <X size={17} />
        </RoundIconButton>
      </header>

      <div className="cs-inspector-body">
        <div className="cs-diff-head">
          <span>项目</span>
          <span><i className="cs-side-dot is-a">A</i> 照片 A</span>
          <span><i className="cs-side-dot is-b">B</i> 照片 B</span>
        </div>

        <div className="cs-diff-rows">
          {rows.map((row) => (
            <div key={row.label} className={`cs-diff-row ${row.diff ? "is-diff" : ""}`}>
              <div className="cs-diff-label">
                <span>{row.label}</span>
                {row.note && <small>{row.note}</small>}
              </div>
              <div className={`cs-diff-val ${row.mono ? "is-mono" : ""}`}>{row.a}</div>
              <div className={`cs-diff-val ${row.mono ? "is-mono" : ""}`}>{row.b}</div>
            </div>
          ))}
        </div>

        {(leftDetail?.files.length || rightDetail?.files.length) ? (
          <section className="cs-inspector-versions">
            <h4>已包含原件版本</h4>
            <div className="cs-inspector-versions-cols">
              {([
                ["A", left, leftDetail],
                ["B", right, rightDetail],
              ] as const).map(([tag, asset, detail]) => (
                <div key={tag} className="cs-inspector-version-col">
                  <header>
                    <i className={`cs-side-dot ${tag === "A" ? "is-a" : "is-b"}`}>{tag}</i>
                    <span>共 {detail?.files.length ?? asset.variants} 份原件</span>
                  </header>
                  <ul>
                    {(detail?.files || []).map((file) => (
                      <li key={file.hash}>
                        <div className="cs-ver-role">
                          <span>{describeOriginalRole(file)}</span>
                          {file.hash === asset.primary && (
                            <em className="cs-ver-primary"><Star size={10} /> 主</em>
                          )}
                        </div>
                        <strong>{file.name}</strong>
                        <small>
                          {file.width > 0 && file.height > 0 ? `${file.width}×${file.height} · ` : ""}
                          {formatByteSize(file.size)}
                        </small>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </aside>
  );
}
