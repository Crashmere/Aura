import type {
  CandidatePair,
  CatalogAsset,
  ComparisonQueueItem,
  SimilarAlbumRelation,
  SimilarSortMode,
  SimilarTimeRelation,
  SimilarityScoreRange,
} from "../../core/types";

export interface ComparisonSession {
  queue: ComparisonQueueItem[];
  index: number;
  allowDismiss?: boolean;
  allowTrash?: boolean;
  allowMerge?: boolean;
  sourceLabel?: string;
}

export interface SimilarQueryState {
  media: "photo" | "video";
  source: "dhash" | "dino";
  page: number;
  pageSize: 20 | 50 | 100;
  scoreRange: SimilarityScoreRange;
  timeRelation: SimilarTimeRelation;
  albumRelation: SimilarAlbumRelation;
  sort: SimilarSortMode;
}

export function canonicalPairKey(leftId: string, rightId: string): string {
  return leftId < rightId ? `${leftId}|${rightId}` : `${rightId}|${leftId}`;
}

export function formatEvidenceBadge(
  pair?: CandidatePair,
  isVideo = false,
): { label: string; detail?: string } | null {
  if (!pair) return null;
  if (isVideo || pair.media === "video") {
    const score = pair.score !== undefined ? `${(100 * Math.min(1, pair.score)).toFixed(1)}%` : "";
    const cov = pair.coverage !== undefined ? `抽样匹配 ${(pair.coverage * 100).toFixed(0)}%` : "";
    if (pair.source === "dino") {
      return { label: score ? `特征 ${score}` : "内容相近", detail: cov || undefined };
    }
    return { label: cov || "时序相近", detail: score ? `得分 ${score}` : undefined };
  }
  if (pair.source === "dino" && pair.score !== undefined) {
    return { label: `特征 ${(100 * Math.min(1, pair.score)).toFixed(1)}%` };
  }
  if (pair.source === "dhash" || pair.distance !== undefined) {
    return { label: `指纹距离 ${pair.distance ?? 0}` };
  }
  return null;
}

export function assetFormatSummary(asset: CatalogAsset): string {
  if (asset.kind === "video") return "视频";
  if (asset.kind === "live") return "实况";
  return "照片";
}
