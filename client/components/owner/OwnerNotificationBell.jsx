"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ownerAPI } from "@/lib/axios";
import { formatDateTime, formatINR, statusLabel } from "@/lib/format";
import { usePolling } from "@/lib/usePolling";
import {
  PREF_EVENT,
  ensureNotificationsOn,
  loadDismissedIds,
  loadReadIds,
  notificationsOn,
  saveDismissedIds,
  saveReadIds,
} from "@/lib/ownerNotifications";

// Owner bell: recent new-order notifications only (Amit, 2026-12-27).
// Enable/disable lives in Settings (default ON) — no controls here.
// Each entry can be dismissed; that only hides the bell entry, the
// order itself stays in Orders/History. Badge = unread entries.
// In-page B soft chime on a new pending order while the page is open;
// locked phone rings via Web Push (OS default sound).

// B — soft chime: two gentle WebAudio notes, no audio file anywhere.
function playSoftChime(ctxRef) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!ctxRef.current) ctxRef.current = new Ctx();
    const ctx = ctxRef.current;
    if (ctx.state === "suspended") void ctx.resume();
    [784, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + i * 0.18;
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.6);
    });
  } catch {
    // Sound is best-effort; the badge/push still alert the owner.
  }
}

export default function OwnerNotificationBell() {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const rootRef = useRef(null);
  const audioCtxRef = useRef(null);
  const seenPendingRef = useRef(null); // null = first load, never chime
  const dismissedRef = useRef(new Set());
  const readRef = useRef(null); // null until first load seeds it

  useEffect(() => {
    dismissedRef.current = loadDismissedIds();
    readRef.current = loadReadIds();
    // Default ON: subscribe silently if permission already granted.
    void ensureNotificationsOn();
    // Unlock WebAudio on the owner's first tap anywhere.
    const unlock = () => {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx && !audioCtxRef.current) audioCtxRef.current = new Ctx();
      if (audioCtxRef.current?.state === "suspended") {
        void audioCtxRef.current.resume();
      }
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  const refresh = useCallback(async () => {
    const [summaryRes, historyRes] = await Promise.allSettled([
      ownerAPI.getSummary(),
      ownerAPI.getHistory({ type: "customer", limit: 20, offset: 0 }),
    ]);

    // Chime on a *new* pending order ID (count-growth missed order #2
    // when #1 was accepted and #2 landed in the same poll window).
    if (summaryRes.status === "fulfilled") {
      const ids = summaryRes.value.data.summary?.pendingOrderIds;
      if (Array.isArray(ids)) {
        const seen = seenPendingRef.current;
        if (seen !== null && ids.some((id) => !seen.has(id)) && notificationsOn()) {
          playSoftChime(audioCtxRef);
        }
        seenPendingRef.current = new Set(ids);
      }
    }

    if (historyRes.status === "fulfilled") {
      const entries = historyRes.value.data.entries || historyRes.value.data.orders || [];
      const recent = entries.filter((e) => !dismissedRef.current.has(String(e.id ?? e._id)));
      // First run ever: old orders start read (only still-pending ones
      // badge), so the owner doesn't open the app to a huge count.
      if (readRef.current === null) {
        readRef.current = new Set(
          recent.filter((e) => e.status !== "pending").map((e) => String(e.id ?? e._id))
        );
        saveReadIds(readRef.current);
      }
      setNotifications(recent);
      setUnreadCount(
        recent.filter((e) => !readRef.current.has(String(e.id ?? e._id))).length
      );
    }
  }, []);
  usePolling(refresh, [refresh]);

  // Settings toggle flipped in the same tab: nothing to render here,
  // but re-check so the chime preference is never stale.
  useEffect(() => {
    const onPref = () => void refresh();
    window.addEventListener(PREF_EVENT, onPref);
    return () => window.removeEventListener(PREF_EVENT, onPref);
  }, [refresh]);

  // Close on outside tap / Escape — on mobile the panel is a
  // full-width sheet, so tapping anywhere else should dismiss it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      // Opening the bell marks what's shown as read; entries stay
      // listed until dismissed one by one.
      const read = readRef.current || new Set();
      notifications.forEach((e) => read.add(String(e.id ?? e._id)));
      readRef.current = read;
      saveReadIds(read);
      setUnreadCount(0);
      void refresh();
    }
  };

  const dismiss = (id) => {
    const key = String(id);
    dismissedRef.current = new Set(dismissedRef.current).add(key);
    saveDismissedIds(dismissedRef.current);
    setNotifications((list) => list.filter((e) => String(e.id ?? e._id) !== key));
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
        aria-expanded={open}
        onClick={toggleOpen}
        className="relative flex h-11 w-11 items-center justify-center rounded-full bg-white text-xl shadow-sm ring-1 ring-ink/10 transition hover:ring-flame/40"
      >
        <span aria-hidden>🔔</span>
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-flame px-1 text-[11px] font-extrabold text-white">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        // Mobile: viewport-anchored sheet (1rem margins, below the
        // sticky header). Anchoring to the bell clipped the panel off
        // the left edge — on Dashboard the bell sits mid-row beside
        // Refresh, not at the screen's right edge (Amit, 2026-12-27).
        // sm+: anchored dropdown under the bell, as before.
        <div className="fixed inset-x-4 top-20 z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl bg-white p-4 text-ink shadow-xl ring-1 ring-ink/10 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:max-h-none sm:w-[min(20rem,90vw)] sm:overflow-visible">
          <p className="font-display text-lg font-extrabold">Notifications</p>

          {notifications.length === 0 ? (
            <p className="mt-2 text-sm text-ink/60">
              No notifications yet. New orders will show up here.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-ink/10">
              {notifications.map((entry) => {
                const id = String(entry.id ?? entry._id);
                return (
                  <li key={id} className="flex items-start gap-2 py-2.5">
                    <Link
                      href="/owner/orders"
                      onClick={() => setOpen(false)}
                      className="min-w-0 flex-1 rounded-lg px-1 py-0.5 hover:bg-cream"
                    >
                      <span className="block truncate text-sm font-semibold">
                        🧾 New order ·{" "}
                        {entry.items?.map((i) => `${i.name} ×${i.qty}`).join(", ") || "Order"}
                      </span>
                      <span className="mt-0.5 block text-xs text-ink/60">
                        {formatINR(entry.total)} COD · {statusLabel(entry.status)} ·{" "}
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </Link>
                    <button
                      type="button"
                      aria-label="Delete notification"
                      title="Delete notification (order stays in Orders)"
                      onClick={() => dismiss(id)}
                      className="shrink-0 rounded-full px-2 py-1 text-sm font-bold text-ink/45 transition hover:bg-cream hover:text-ink"
                    >
                      ✕
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
