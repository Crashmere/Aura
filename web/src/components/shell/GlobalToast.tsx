import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { MotionPresence } from "../../core/motion";

export interface ToastMessage {
  id: number;
  text: string;
  isError?: boolean;
  action?: { label: string; onClick: () => void | Promise<void> };
}

export function GlobalToast({
  toast,
  onDismiss,
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
}) {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(0);
  const startedAtRef = useRef(0);

  useEffect(() => {
    if (!toast) {
      remainingRef.current = 0;
      setPaused(false);
      return;
    }
    remainingRef.current = toast.action ? 6500 : 4000;
    setPaused(false);
  }, [toast?.id]);

  useEffect(() => {
    if (!toast || paused) return;
    const wait = Math.max(400, remainingRef.current);
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(onDismiss, wait);
    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [toast, paused, onDismiss]);

  return (
    <MotionPresence present={!!toast} variant="toast">
      {toast && (
        <div
          className={`aura-toast ${toast.isError ? "is-error" : ""}`}
          role="status"
          aria-live="polite"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onPointerDown={() => setPaused(true)}
        >
          <span className="aura-toast-icon" aria-hidden="true">
            {toast.isError ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
          </span>
          <span className="aura-toast-text">{toast.text}</span>
          {toast.action && (
            <button
              type="button"
              className="aura-toast-action"
              onClick={() => {
                const fn = toast.action!.onClick;
                onDismiss();
                void fn();
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            className="aura-toast-close"
            aria-label="关闭提示"
            onClick={onDismiss}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </MotionPresence>
  );
}
