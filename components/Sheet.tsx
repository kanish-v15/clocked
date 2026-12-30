"use client";

import { useEffect, useRef, useState } from "react";

// A bottom sheet on phones, a centred card on wide screens. Escape or a tap outside closes it.
export function Sheet({ onClose, label, children }: { onClose: () => void; label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = ""; prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={ref}>
        <span className="grab" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

export type ToastState = { text: string; action?: { label: string; run: () => void }; ms?: number } | null;

/** One toast at a time. A new one replaces the old one, and each closes itself. */
export function useToast() {
  const [toast, setToast] = useState<ToastState>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (t: ToastState) => {
    if (timer.current) clearTimeout(timer.current);
    setToast(t);
    if (t) timer.current = setTimeout(() => setToast(null), t.ms ?? (t.action ? 5000 : 2800));
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const view = toast ? (
    <div className="toast" role="status">
      <span>{toast.text}</span>
      {toast.action && <button type="button" onClick={() => { toast.action!.run(); show(null); }}>{toast.action.label}</button>}
    </div>
  ) : null;
  return { show, view };
}
