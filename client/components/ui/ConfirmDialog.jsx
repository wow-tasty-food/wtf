"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Button from "./Button";

/**
 * Custom in-theme replacement for native window.confirm()/alert()
 * (Amit, 2026-12-27 — cancel order showed the browser's grey popup).
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title, message, confirmLabel, danger }))) return;
 *   await confirm.alert({ title, message });   // single OK button
 *
 * Esc / backdrop tap = cancel (false). Destructive dialogs focus the
 * safe button first so an accidental Enter doesn't delete anything.
 */
const ConfirmContext = createContext(null);

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used inside <ConfirmProvider>");
  return ctx;
}

export function ConfirmProvider({ children }) {
  const [dialog, setDialog] = useState(null); // {title,message,confirmLabel,cancelLabel,danger,alertOnly,resolve}
  const cancelRef = useRef(null);
  const okRef = useRef(null);

  const confirmFn = useCallback((opts) => {
    const o = typeof opts === "string" ? { message: opts } : opts || {};
    return new Promise((resolve) => {
      setDialog({
        title: o.title || "Are you sure?",
        message: o.message || "",
        confirmLabel: o.confirmLabel || "Yes, continue",
        cancelLabel: o.cancelLabel || "Keep it",
        danger: Boolean(o.danger),
        alertOnly: false,
        resolve,
      });
    });
  }, []);

  const alertFn = useCallback((opts) => {
    const o = typeof opts === "string" ? { message: opts } : opts || {};
    return new Promise((resolve) => {
      setDialog({
        title: o.title || "Heads up",
        message: o.message || "",
        confirmLabel: o.confirmLabel || "OK",
        cancelLabel: "",
        danger: false,
        alertOnly: true,
        resolve,
      });
    });
  }, []);

  const confirm = useMemo(
    () => Object.assign((opts) => confirmFn(opts), { alert: alertFn }),
    [confirmFn, alertFn]
  );

  const close = useCallback(
    (value) => {
      setDialog((d) => {
        d?.resolve(value);
        return null;
      });
    },
    []
  );

  useEffect(() => {
    if (!dialog) return;
    (dialog.danger ? cancelRef.current : okRef.current?.querySelector('button'))?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") close(false);
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [dialog, close]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {dialog && (
        <div
          className="fixed inset-0 z-[100] grid place-items-center bg-ink/60 p-4 backdrop-blur-[2px]"
          onClick={() => close(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label={dialog.title}
            className="w-full max-w-sm rounded-3xl bg-paper p-6 text-ink shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-3xl" aria-hidden>{dialog.danger ? "⚠️" : "🔥"}</p>
            <h2 className="mt-2 font-display text-xl font-extrabold">{dialog.title}</h2>
            {dialog.message && <p className="mt-1.5 text-sm text-ink/70">{dialog.message}</p>}
            <div className="mt-5 flex gap-2.5">
              {!dialog.alertOnly && (
                <button
                  ref={cancelRef}
                  type="button"
                  onClick={() => close(false)}
                  className="flex-1 rounded-full border-2 border-ink/15 bg-paper px-4 py-2.5 font-semibold hover:border-flame hover:text-flame"
                >
                  {dialog.cancelLabel}
                </button>
              )}
              <span ref={okRef} className="flex-1 [&>button]:w-full">
                <Button
                  variant={dialog.danger ? "danger" : "primary"}
                  onClick={() => close(true)}
                >
                  {dialog.confirmLabel}
                </Button>
              </span>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
