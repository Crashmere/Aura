import { useEffect, useEffectEvent, useRef } from "react";
import { buildMediaUrl } from "../../core/client";
import type { CatalogAsset, StoredFile } from "../../core/types";
import { CollapsibleRegion, useSlidingIndicator } from "../../core/motion";
import { isMouseWheelEvent, WHEEL_BURST_RESET_MS } from "../../core/trackpad-swipe";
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
  wheelNavigateEnabled,
  onSelectVersion,
  onSetAsPrimary,
  onOpenCompare,
  onSelectNeighbor,
  onNavigateBy,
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
  wheelNavigateEnabled: boolean;
  onSelectVersion: (hash: string) => void;
  onSetAsPrimary: (hash: string) => void;
  onOpenCompare: (left: CatalogAsset, right: CatalogAsset) => void;
  onSelectNeighbor: (item: CatalogAsset, dir: "next" | "prev" | "fade") => void;
  onNavigateBy: (delta: -1 | 1) => void;
}) {
  const versionTabs = useSlidingIndicator(
    `${effectiveAsset.primary}:${versionSelectableFiles.length}:${playingVideoFile?.hash || ""}`,
    ".version-pill.is-active",
  );
  const hasFilmstrip = positionIndex >= 0 && neighbors.length > 1;
  const railRef = useRef<HTMLDivElement>(null);
  const wheelBurstRef = useRef<{ time: number; trackpad: boolean } | null>(null);

  useEffect(() => {
    if (!wheelNavigateEnabled || !hasFilmstrip) {
      wheelBurstRef.current = null;
    }
  }, [wheelNavigateEnabled, hasFilmstrip]);

  const handleFilmstripWheel = useEffectEvent((event: WheelEvent) => {
    if (!wheelNavigateEnabled || !hasFilmstrip) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (!event.deltaX && !event.deltaY) return;

    const now = performance.now();
    const mouseWheel = isMouseWheelEvent(event);
    let burst = wheelBurstRef.current;
    if (!burst || now - burst.time > WHEEL_BURST_RESET_MS) {
      burst = { time: now, trackpad: !mouseWheel };
      wheelBurstRef.current = burst;
    } else {
      burst.time = now;
      if (!mouseWheel) burst.trackpad = true;
    }

    if (burst.trackpad || !mouseWheel) return;

    event.preventDefault();
    onNavigateBy(event.deltaY > 0 ? 1 : -1);
  });

  useEffect(() => {
    const rail = railRef.current;
    if (!rail || !hasFilmstrip) return;
    rail.addEventListener("wheel", handleFilmstripWheel, { passive: false });
    return () => {
      rail.removeEventListener("wheel", handleFilmstripWheel);
    };
  }, [hasFilmstrip]);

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

        {hasFilmstrip && (
          <div
            ref={railRef}
            className="filmstrip-rail"
            role="navigation"
            aria-label="相邻照片快速跳转"
          >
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
