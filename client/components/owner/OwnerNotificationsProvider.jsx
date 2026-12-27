"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "@/context/AuthContext";
import { ownerAPI } from "@/lib/axios";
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

// Owner notifications, tab edition (Amit, 2026-12-27): no bell icon.
// Recent customer orders live on the Notification tab in the left
// aside (mobile drawer + desktop sidebar) with an unread badge on
// the tab. This provider is the single watcher behind it: polls
// every 10s while the owner is logged in, plays the in-page B soft
// chime on a new pending order, and keeps the list/read/dismissed
// state. Enable/disable stays in Settings (default ON); locked
// phone rings via Web Push (OS default sound). Dismissing or
// clearing only hides entries here — orders stay in Orders/History.

const OwnerNotificationsContext = createContext({
  notifications: [],
  unreadCount: 0,
  loaded: false,
  dismiss: () => {},
  clearAll: () => {},
  markAllRead: () => {},
});

export function useOwnerNotifications() {
  return useContext(OwnerNotificationsContext);
}

const entryId = (e) => String(e.id ?? e._id);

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

export default function OwnerNotificationsProvider({ children }) {
  const { customer } = useAuth();
  const isOwner = Boolean(customer?.isOwner);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const audioCtxRef = useRef(null);
  const seenPendingRef = useRef(null); // null = first load, never chime
  const dismissedRef = useRef(null); // null until loaded from storage
  const readRef = useRef(null); // null = first run, seed on first fetch

  useEffect(() => {
    if (!isOwner) return;
    if (dismissedRef.current === null) {
      dismissedRef.current = loadDismissedIds();
      readRef.current = loadReadIds();
    }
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
  }, [isOwner]);

  const refresh = useCallback(async () => {
    if (!isOwner) return;
    if (dismissedRef.current === null) {
      dismissedRef.current = loadDismissedIds();
      readRef.current = loadReadIds();
    }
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
      const recent = entries.filter((e) => !dismissedRef.current.has(entryId(e)));
      // First run ever: old orders start read (only still-pending ones
      // badge), so the owner doesn't open the app to a huge count.
      if (readRef.current === null) {
        readRef.current = new Set(
          recent.filter((e) => e.status !== "pending").map(entryId)
        );
        saveReadIds(readRef.current);
      }
      setNotifications(recent);
      setUnreadCount(recent.filter((e) => !readRef.current.has(entryId(e))).length);
      setLoaded(true);
    }
  }, [isOwner]);
  usePolling(refresh, [refresh]);

  // Settings toggle flipped: re-check so the chime preference and
  // subscription state are never stale.
  useEffect(() => {
    if (!isOwner) return;
    const onPref = () => void refresh();
    window.addEventListener(PREF_EVENT, onPref);
    return () => window.removeEventListener(PREF_EVENT, onPref);
  }, [isOwner, refresh]);

  const dismiss = useCallback(
    (id) => {
      const key = String(id);
      dismissedRef.current = new Set(dismissedRef.current || []).add(key);
      saveDismissedIds(dismissedRef.current);
      const next = notifications.filter((e) => entryId(e) !== key);
      setNotifications(next);
      setUnreadCount(
        next.filter((e) => !(readRef.current || new Set()).has(entryId(e))).length
      );
    },
    [notifications]
  );

  // Clear all: dismiss every entry currently listed. New orders after
  // this still appear; the orders themselves are never deleted.
  const clearAll = useCallback(() => {
    const dismissed = new Set(dismissedRef.current || []);
    notifications.forEach((e) => dismissed.add(entryId(e)));
    dismissedRef.current = dismissed;
    saveDismissedIds(dismissed);
    setNotifications([]);
    setUnreadCount(0);
  }, [notifications]);

  const markAllRead = useCallback(() => {
    const read = new Set(readRef.current || []);
    let changed = false;
    notifications.forEach((e) => {
      if (!read.has(entryId(e))) {
        read.add(entryId(e));
        changed = true;
      }
    });
    if (changed) {
      readRef.current = read;
      saveReadIds(read);
      setUnreadCount(0);
    }
  }, [notifications]);

  const value = useMemo(
    () => ({ notifications, unreadCount, loaded, dismiss, clearAll, markAllRead }),
    [notifications, unreadCount, loaded, dismiss, clearAll, markAllRead]
  );

  return (
    <OwnerNotificationsContext.Provider value={value}>
      {children}
    </OwnerNotificationsContext.Provider>
  );
}
