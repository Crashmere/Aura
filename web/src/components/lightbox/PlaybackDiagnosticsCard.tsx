import { X } from "lucide-react";

/** Compact floating diagnostics card rendered in the top-right corner of the player stage. */
export function PlaybackDiagnosticsCard({
  diagnostics,
  copyStatus,
  onCopy,
  onClose,
}: {
  diagnostics: unknown;
  copyStatus: string;
  onCopy: () => void;
  onClose?: () => void;
}) {
  return (
    <section className="player-diagnostics" role="region" aria-label="播放诊断">
      <div className="player-diagnostics-actions">
        <strong>播放诊断</strong>
        {copyStatus && <small role="status">{copyStatus}</small>}
        <button type="button" onClick={onCopy}>
          复制诊断
        </button>
        <button type="button" onClick={onClose} aria-label="关闭播放诊断">
          <X size={16} />
        </button>
      </div>
      <pre>{JSON.stringify(diagnostics, null, 2)}</pre>
    </section>
  );
}
