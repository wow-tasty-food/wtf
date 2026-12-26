"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";

export default function Modal({ open, onClose, title, children, wide = false }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose?.();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open) return null;

  // Portal to <body>: rendered inline, the modal inherits whatever
  // stacking context its page creates — the checkout Bill details /
  // Place order sticky panel painted ON TOP of the address modal.
  // At body level with a high z-index nothing on the page can cover it.
  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center">
      <button
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-ink/60 backdrop-blur-sm"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ backgroundColor: "#fffdf8" }}
        className={`animate-pop relative isolate w-full ${wide ? "sm:max-w-2xl" : "sm:max-w-md"} max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-paper text-ink shadow-2xl`}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-paper/95 backdrop-blur px-5 py-4 border-b border-ink/10">
          <h2 className="font-display text-lg font-bold">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="grid h-9 w-9 place-items-center rounded-full bg-ink/5 text-lg hover:bg-ink/10"
          >
            ✕
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>,
    document.body
  );
}
