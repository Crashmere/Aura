import { describeOriginalRole } from "../../core/client";
import type { StoredFile } from "../../core/types";

/** Pick the first non-empty metadata value matching any exact key or `group:key` suffix. */
export function pickMetaValue(meta: Record<string, unknown>, suffixes: string[]): string {
  for (const suffix of suffixes) {
    const key = Object.keys(meta).find(
      (k) => k === suffix || k.endsWith(`:${suffix}`),
    );
    if (key && meta[key] !== undefined && meta[key] !== null && String(meta[key]).trim()) {
      return String(meta[key]).trim();
    }
  }
  return "";
}

/** Map raw adjustment editor identifiers to readable labels. */
export function describeEditorSource(editor?: string): string {
  if (!editor) return "原生编辑记录";
  const lower = editor.toLowerCase();
  if (lower.includes("camera")) return "Apple 相机";
  if (lower.includes("mobileslideshow") || lower.includes("photos")) return "Apple 照片";
  return editor;
}

/** Format focal length with `mm` unit without duplicating existing suffixes. */
export function formatFocalLength(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/mm$/i.test(trimmed)) return trimmed.replace(/\s*mm$/i, " mm");
  const num = Number(trimmed);
  if (Number.isFinite(num) && num > 0) {
    const rounded = Number(num.toFixed(2));
    return `${rounded} mm`;
  }
  return `${trimmed} mm`;
}

/** Format aperture as `ƒ/N`. */
export function formatAperture(raw: string): string {
  const trimmed = raw.trim().replace(/^f\//i, "").replace(/^ƒ\//i, "");
  if (!trimmed) return "";
  const num = Number(trimmed);
  if (Number.isFinite(num) && num > 0) {
    return `ƒ/${Number(num.toFixed(2))}`;
  }
  return `ƒ/${trimmed}`;
}

/** Format shutter speed into standard fractional or second notation (e.g. `1/33 s`). */
export function formatShutterSpeed(raw: string): string {
  const trimmed = raw.trim().replace(/\s*s$/i, "");
  if (!trimmed) return "";
  if (/^\d+\s*\/\s*\d+$/.test(trimmed)) {
    return `${trimmed.replace(/\s+/g, "")} s`;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return `${trimmed} s`;
  if (num >= 0.5) {
    const rounded = num >= 10 ? Math.round(num) : Number(num.toFixed(2));
    return `${rounded} s`;
  }
  const denom = Math.max(1, Math.round(1 / num));
  return `1/${denom} s`;
}

/** Parse GPS coordinate pairs into 5-decimal display text and clean copyable string. */
export function formatGpsCoordinates(raw: string): { display: string; copyValue: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/[\s,;]+/).filter(Boolean);
  if (parts.length === 2) {
    const lat = Number(parts[0]);
    const lon = Number(parts[1]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      const latFixed = lat.toFixed(5);
      const lonFixed = lon.toFixed(5);
      const latAbs = Math.abs(lat).toFixed(5);
      const lonAbs = Math.abs(lon).toFixed(5);
      const latDir = lat >= 0 ? "N" : "S";
      const lonDir = lon >= 0 ? "E" : "W";
      return {
        display: `${latAbs}° ${latDir}, ${lonAbs}° ${lonDir}`,
        copyValue: `${latFixed}, ${lonFixed}`,
      };
    }
  }
  return { display: trimmed, copyValue: trimmed };
}

function shortFormatBadge(file: StoredFile): string {
  const extMatch = file.name.match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toUpperCase() : "";
  if (ext === "JPEG") return "JPG";
  if (ext) return ext;
  const sub = file.mime.split("/")[1]?.toUpperCase() || "";
  if (sub === "JPEG") return "JPG";
  if (sub === "QUICKTIME") return "MOV";
  return sub || "FILE";
}

function shortPixelBadge(file: StoredFile): string {
  if (file.width > 0 && file.height > 0) {
    const mp = (file.width * file.height) / 1_000_000;
    if (mp >= 1) return `${Math.round(mp)}MP`;
    return `${file.width}×${file.height}`;
  }
  return "";
}

/**
 * Build a concise, unambiguous version pill label with format/resolution/primary disambiguation.
 */
export function describeVersionPillLabel(
  file: StoredFile,
  siblings: StoredFile[],
  isPrimary: boolean,
): string {
  const role = describeOriginalRole(file);
  const fmt = shortFormatBadge(file);
  const sameRoleCount = siblings.filter((s) => describeOriginalRole(s) === role).length;

  let base: string;
  if (sameRoleCount > 1) {
    const sameRoleAndFmt = siblings.filter(
      (s) => describeOriginalRole(s) === role && shortFormatBadge(s) === fmt,
    );
    if (sameRoleAndFmt.length > 1) {
      const px = shortPixelBadge(file);
      const samePxCount = px
        ? sameRoleAndFmt.filter((s) => shortPixelBadge(s) === px).length
        : sameRoleAndFmt.length;
      if (px && samePxCount === 1) {
        base = `${fmt} · ${px}`;
      } else {
        const idx = sameRoleAndFmt.findIndex((s) => s.hash === file.hash) + 1;
        base = `${fmt} #${idx}`;
      }
    } else {
      base = fmt;
    }
  } else {
    base = `${role} (${fmt})`;
  }

  return isPrimary ? `${base} · 主` : base;
}
