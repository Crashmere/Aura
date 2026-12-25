import { captureLocalDay } from "../../core/client";
import type { AlbumGroup, AlbumItem, CatalogAsset } from "../../core/types";

export type AlbumSortMode = "default" | "updated" | "name" | "count";

export const ALBUM_SORT_OPTIONS: { value: AlbumSortMode; label: string }[] = [
  { value: "default", label: "默认顺序" },
  { value: "updated", label: "最近更新" },
  { value: "name", label: "名称 A–Z" },
  { value: "count", label: "内容数量" },
];

export interface AlbumSectionBucket {
  id: string;
  name: string;
  group?: AlbumGroup;
  albums: AlbumItem[];
}

export function formatAlbumCounts(
  album: Pick<AlbumItem, "count" | "photos" | "videos">,
): string {
  if (album.count === 0) return "空相片集";
  if (album.photos > 0 && album.videos > 0) {
    return `${album.photos.toLocaleString("zh-CN")} 张照片 · ${album.videos.toLocaleString("zh-CN")} 个视频`;
  }
  if (album.photos > 0) {
    return `${album.photos.toLocaleString("zh-CN")} 张照片`;
  }
  if (album.videos > 0) {
    return `${album.videos.toLocaleString("zh-CN")} 个视频`;
  }
  return `${album.count.toLocaleString("zh-CN")} 项`;
}

export function sortAlbums(
  albums: AlbumItem[],
  sortMode: AlbumSortMode,
): AlbumItem[] {
  const copy = [...albums];
  if (sortMode === "default") return copy;
  if (sortMode === "updated") {
    return copy.sort(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) ||
        a.name.localeCompare(b.name, "zh-CN", { numeric: true }),
    );
  }
  if (sortMode === "name") {
    return copy.sort((a, b) =>
      a.name.localeCompare(b.name, "zh-CN", {
        numeric: true,
        sensitivity: "base",
      }),
    );
  }
  return copy.sort(
    (a, b) =>
      b.count - a.count || b.updatedAt.localeCompare(a.updatedAt),
  );
}

export function buildAlbumSections(
  albums: AlbumItem[],
  groups: AlbumGroup[],
  options?: {
    includeEmptyGroups?: boolean;
    includeEmptyUngrouped?: boolean;
  },
): AlbumSectionBucket[] {
  const includeEmptyGroups = options?.includeEmptyGroups ?? true;
  const includeEmptyUngrouped = options?.includeEmptyUngrouped ?? false;
  const groupIds = new Set(groups.map((g) => g.id));

  const sections: AlbumSectionBucket[] = [];
  for (const group of groups) {
    const items = albums.filter((album) => album.groupId === group.id);
    if (!includeEmptyGroups && items.length === 0) continue;
    sections.push({
      id: group.id,
      name: group.name,
      group,
      albums: items,
    });
  }

  const ungrouped = albums.filter((album) => !groupIds.has(album.groupId));
  if (ungrouped.length > 0 || includeEmptyUngrouped) {
    sections.push({
      id: "",
      name: "未分组",
      albums: ungrouped,
    });
  }

  return sections;
}

export function formatPickerDayLabel(dateKey: string): string {
  if (!dateKey || dateKey === "未知日期") return "未知日期";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  return `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
}

export function groupAssetsByDay(
  assets: CatalogAsset[],
): { key: string; label: string; assets: CatalogAsset[] }[] {
  const groups: { key: string; label: string; assets: CatalogAsset[] }[] = [];
  const map = new Map<string, { key: string; label: string; assets: CatalogAsset[] }>();
  for (const asset of assets) {
    const key = captureLocalDay(asset.capturedAt || "") || "未知日期";
    let bucket = map.get(key);
    if (!bucket) {
      bucket = { key, label: formatPickerDayLabel(key), assets: [] };
      map.set(key, bucket);
      groups.push(bucket);
    }
    bucket.assets.push(asset);
  }
  return groups;
}
