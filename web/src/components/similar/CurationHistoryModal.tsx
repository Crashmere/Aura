import { useEffect, useRef, useState } from "react";
import { Columns2, History, LoaderCircle, RotateCcw, X } from "lucide-react";
import {
  formatByteSize,
  formatHumanDate,
  orientedDimensions,
  requestJson,
} from "../../core/client";
import { useIsPresent, useSlidingIndicator } from "../../core/motion";
import { usePageScrollLock } from "../../core/photo-view";
import type {
  CatalogAsset,
  CurationHistoryPage,
  CurationHistoryRecord,
  CurationHistoryType,
} from "../../core/types";
import { CurrentAlbumContext } from "../AssetAlbumBadges";
import { ActionButton, RoundIconButton } from "../Icons";
import { PhotoTile } from "../TimelineCanvas";

export function CurationHistoryModal({
  initialKind,
  onClose,
  onCatalogMutated,
  onOpenAsset,
  onComparePair,
  onNotify,
  covered = false,
  elevated = false,
}: {
  initialKind: CurationHistoryType;
  onClose: () => void;
  onCatalogMutated: () => Promise<void>;
  onOpenAsset: (asset: CatalogAsset) => void;
  onComparePair: (left: CatalogAsset, right: CatalogAsset) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  covered?: boolean;
  elevated?: boolean;
}) {
  const [kind, setKind] = useState<CurationHistoryType>(initialKind);
  const [pageData, setPageData] = useState<CurationHistoryPage>({
    items: [],
    assets: {},
    next: "",
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [restoringId, setRestoringId] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const isPresent = useIsPresent();
  usePageScrollLock(isPresent);
  const presentRef = useRef(isPresent);
  presentRef.current = isPresent;
  const tabsIndicator = useSlidingIndicator<HTMLElement>(kind, '[aria-pressed="true"]');

  const abortRef = useRef<AbortController | null>(null);
  const modalRef = useRef<HTMLElement>(null);
  const closeCb = useRef(onClose);
  closeCb.current = onClose;
  const blockedRef = useRef(false);
  blockedRef.current = covered || !!restoringId;
  const activeKindRef = useRef(kind);
  activeKindRef.current = kind;

  useEffect(() => {
    const prevFocus = document.activeElement;
    modalRef.current?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        presentRef.current &&
        !e.isComposing &&
        !e.defaultPrevented &&
        !blockedRef.current
      ) {
        e.preventDefault();
        closeCb.current();
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      abortRef.current?.abort();
      if (prevFocus instanceof HTMLElement && prevFocus.isConnected) {
        prevFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  async function fetchHistory(append = false) {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await requestJson<CurationHistoryPage>(
        `review-history?${new URLSearchParams({
          kind,
          limit: "20",
          ...(append && pageData.next ? { cursor: pageData.next } : {}),
        }).toString()}`,
        undefined,
        undefined,
        ctrl.signal,
      );
      if (!ctrl.signal.aborted) {
        setPageData((prev) =>
          append
            ? {
                items: [...prev.items, ...res.items],
                assets: { ...prev.assets, ...res.assets },
                next: res.next,
              }
            : res,
        );
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    setPageData({ items: [], assets: {}, next: "" });
    void fetchHistory();
    return () => abortRef.current?.abort();
  }, [kind, reloadTick]);

  async function handleRestoreRecord(record: CurationHistoryRecord) {
    if (restoringId) return;
    const requestedKind = kind;
    setRestoringId(record.id);
    try {
      if (kind === "similar") {
        await requestJson(
          "similar/ignore",
          { left: record.left, right: record.right },
          "DELETE",
        );
      } else {
        await requestJson(`splits/${record.id}/restore`, {}, "POST");
      }
      if (activeKindRef.current === requestedKind) {
        setPageData((prev) => ({
          ...prev,
          items: prev.items.filter((x) => x.id !== record.id),
        }));
      }
      onNotify(
        kind === "similar"
          ? "已撤销确认不同，可重新参与推荐"
          : "已重新组合，所有原件均已保留",
      );
      await onCatalogMutated();
      if (activeKindRef.current === requestedKind) {
        setReloadTick((v) => v + 1);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
      setReloadTick((v) => v + 1);
    } finally {
      setRestoringId("");
    }
  }

  return (
    <CurrentAlbumContext value="">
      <div
        className={`modal-scrim review-history-scrim ${elevated ? "is-elevated" : ""}`}
        onClick={() => {
          if (!restoringId) onClose();
        }}
      >
        <section
          ref={modalRef}
          className="modal-card review-history-modal"
          role="dialog"
          aria-modal={!covered}
          aria-label="整理记录"
          inert={covered}
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
        >
          <header className="modal-header">
            <h2>
              <History size={18} />
              <span>整理记录</span>
            </h2>
            <RoundIconButton
              title="关闭整理记录"
              disabled={!!restoringId}
              onClick={onClose}
            >
              <X size={20} />
            </RoundIconButton>
          </header>

          <nav
            className="review-history-tabs motion-tabs"
            aria-label="记录类型"
            ref={tabsIndicator.ref}
            style={tabsIndicator.style}
          >
            <button
              type="button"
              aria-pressed={kind === "similar"}
              disabled={!!restoringId}
              onClick={() => setKind("similar")}
            >
              已确认不同
            </button>
            <button
              type="button"
              aria-pressed={kind === "split"}
              disabled={!!restoringId}
              onClick={() => setKind("split")}
            >
              分离记录
            </button>
          </nav>

          <div className="modal-body review-history-body" key={kind}>
            {errorMsg && (
              <div className="inline-alert">
                <span>{errorMsg}</span>
                <ActionButton onClick={() => void fetchHistory()}>重试</ActionButton>
              </div>
            )}

            {!pageData.items.length && !loading && !errorMsg && (
              <p className="review-history-empty">
                {kind === "similar"
                  ? "没有已确认不同的候选"
                  : "没有待恢复的分离记录"}
              </p>
            )}

            {pageData.items.map((rec) => {
              const leftAsset = pageData.assets[rec.left];
              const rightAsset = pageData.assets[rec.right];
              const lDims = leftAsset ? orientedDimensions(leftAsset) : null;
              const rDims = rightAsset ? orientedDimensions(rightAsset) : null;
              return (
                <article
                  className="review-history-item"
                  key={rec.id}
                  aria-busy={restoringId === rec.id}
                >
                  <div className="review-history-photos">
                    {[leftAsset, rightAsset].map((asset, idx) =>
                      asset ? (
                        <PhotoTile
                          key={idx}
                          asset={asset}
                          originalAspect
                          onClick={() => onOpenAsset(asset)}
                          disabled={!!restoringId || !!asset.deletionPending}
                        />
                      ) : (
                        <div key={idx} className="history-photo-unavailable">
                          照片已不在图库中
                        </div>
                      ),
                    )}
                  </div>
                  <div className="review-history-info">
                    <strong>
                      {kind === "similar"
                        ? leftAsset && rightAsset
                          ? `${leftAsset.name} · ${rightAsset.name}`
                          : "已确认不同"
                        : rec.name || "分离的版本"}
                    </strong>
                    <small>
                      {formatHumanDate(rec.createdAt, true)}{" "}
                      {new Date(rec.createdAt).toLocaleTimeString("zh-CN")}
                    </small>
                    {leftAsset && rightAsset && lDims && rDims && (
                      <small className="history-specs">
                        {lDims.width}×{lDims.height} ({formatByteSize(leftAsset.size)}) ·{" "}
                        {rDims.width}×{rDims.height} ({formatByteSize(rightAsset.size)})
                      </small>
                    )}
                    {rec.reason && <p className="history-reason">{rec.reason}</p>}
                    <div className="review-history-actions">
                      {leftAsset && rightAsset && leftAsset.id !== rightAsset.id && (
                        <ActionButton
                          disabled={
                            !!restoringId ||
                            !!leftAsset.deletionPending ||
                            !!rightAsset.deletionPending
                          }
                          onClick={() => onComparePair(leftAsset, rightAsset)}
                        >
                          <Columns2 size={14} />
                          <span>对比</span>
                        </ActionButton>
                      )}
                      <ActionButton
                        disabled={!!restoringId || !rec.canRestore}
                        onClick={() => void handleRestoreRecord(rec)}
                      >
                        {restoringId === rec.id ? (
                          <LoaderCircle size={14} className="spin" />
                        ) : (
                          <RotateCcw size={14} />
                        )}
                        <span>
                          {kind === "similar" ? "撤销确认不同" : "重新组合"}
                        </span>
                      </ActionButton>
                    </div>
                  </div>
                </article>
              );
            })}

            {loading && (
              <p className="review-history-empty">
                <LoaderCircle size={18} className="spin" />
                <span>正在读取记录</span>
              </p>
            )}

            {!loading && pageData.next && (
              <ActionButton
                disabled={!!restoringId}
                onClick={() => void fetchHistory(true)}
              >
                加载更多记录
              </ActionButton>
            )}
          </div>
        </section>
      </div>
    </CurrentAlbumContext>
  );
}
