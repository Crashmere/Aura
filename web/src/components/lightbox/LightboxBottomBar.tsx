import { buildMediaUrl } from "../../core/client";
import type { CatalogAsset, StoredFile } from "../../core/types";
import { CollapsibleRegion, useSlidingIndicator } from "../../core/motion";
import { describeVersionPillLabel } from "./formatters";

/** Bottom version switcher pills and adjacent photo filmstrip rail. */
export function LightboxBottomBar({
  asset,
  effectiveAsset,
  primaryAssetHash,
  primaryAssetView,
  versionSelectableFiles,
  playingVideoFile,
  neighbors,
  positionIndex,
  coverPickerOpen,
  isLocked,
  onSelectVersion,
  onSetAsPrimary,
  onOpenCompare,
  onSelectNeighbor,
}: {
  asset: CatalogAsset;
  effectiveAsset: CatalogAsset;
  primaryAssetHash: string;
  primaryAssetView: CatalogAsset;
  versionSelectableFiles: StoredFile[];
  playingVideoFile: StoredFile | null;
  neighbors: CatalogAsset[];
  positionIndex: number;
  coverPickerOpen: boolean;
  isLocked: boolean;
  onSelectVersion: (hash: string) => void;
  onSetAsPrimary: (hash: string) => void;
  onOpenCompare: (left: CatalogAsset, right: CatalogAsset) => void;
  onSelectNeighbor: (item: CatalogAsset, dir: "next" | "prev" | "fade") => void;
}) {
  const versionTabs = useSlidingIndicator(
    `${effectiveAsset.primary}:${versionSelectableFiles.length}:${playingVideoFile?.hash || ""}`,
    ".version-pill.is-active",
  );

  return (
    <CollapsibleRegion
      open={!coverPickerOpen}
      className="lightbox-bar-reveal lightbox-footer-reveal"
    >
      <footer className="lightbox-bottom-bar">
        {versionSelectableFiles.length > 1 && (
          <div
            className="version-selector-strip motion-tabs"
            role="group"
            aria-label="照片版本切换"
            ref={versionTabs.ref}
            style={versionTabs.style}
          >
            {versionSelectableFiles.map((file) => {
              const active = file.hash === effectiveAsset.primary && !playingVideoFile;
              const isPrimary = file.hash === primaryAssetHash;
              const pillLabel = describeVersionPillLabel(
                file,
                versionSelectableFiles,
                isPrimary,
              );
              return (
                <button
                  type="button"
                  key={file.hash}
                  className={`version-pill ${active ? "is-active" : ""}`}
                  title={`${file.name}${file.width > 0 && file.height > 0 ? ` (${file.width}×${file.height})` : ""}`}
                  onClick={() => onSelectVersion(file.hash)}
                >
                  <img
                    src={buildMediaUrl(
                      file.hash,
                      "thumb",
                      file.rotation,
                      file.cover?.revision,
                    )}
                    alt=""
                  />
                  <span>{pillLabel}</span>
                </button>
              );
            })}
            {effectiveAsset.primary !== primaryAssetHash && (
              <div className="version-quick-actions">
                <button
                  type="button"
                  disabled={isLocked}
                  onClick={() => onSetAsPrimary(effectiveAsset.primary)}
                >
                  设为主版本
                </button>
                <button
                  type="button"
                  onClick={() => onOpenCompare(primaryAssetView, effectiveAsset)}
                >
                  对比主版本
                </button>
              </div>
            )}
          </div>
        )}

        {positionIndex >= 0 && neighbors.length > 1 && (
          <div className="filmstrip-rail" role="navigation" aria-label="相邻照片快速跳转">
            {neighbors
              .slice(
                Math.max(0, positionIndex - 9),
                Math.min(neighbors.length, positionIndex + 10),
              )
              .map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`filmstrip-thumb ${item.id === asset.id ? "is-current" : ""}`}
                  aria-label={item.name}
                  onClick={() => {
                    const targetIdx = neighbors.findIndex((x) => x.id === item.id);
                    const dir =
                      targetIdx >= 0 && positionIndex >= 0 && targetIdx !== positionIndex
                        ? targetIdx > positionIndex
                          ? "next"
                          : "prev"
                        : "fade";
                    onSelectNeighbor(item, dir);
                  }}
                >
                  <img
                    src={buildMediaUrl(
                      item.primary,
                      "thumb",
                      item.rotation,
                      item.cover?.revision,
                    )}
                    alt=""
                    loading="lazy"
                  />
                </button>
              ))}
          </div>
        )}
      </footer>
    </CollapsibleRegion>
  );
}
