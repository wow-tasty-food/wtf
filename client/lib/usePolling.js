"use client";

import { useEffect, useRef } from "react";

// Live order polling cadence (Amit, 2026-12-27): 10s instead of 30s,
// so a new order shows on the owner side within ~10s worst case
// without WebSocket complexity. At 30–35 orders/day the extra
// requests are negligible (6/min vs 2/min per open page).
export const POLL_INTERVAL_MS = 10_000;

/**
 * Run `fn` immediately, then every `intervalMs`, with guardrails:
 * - skips ticks while the tab is hidden (Web Push covers the locked
 *   phone; a hidden tab needs no fresh pixels),
 * - refetches immediately when the tab becomes visible / regains
 *   focus, so returning never waits for the next tick,
 * - never overlaps: a slow request just skips the next tick.
 *
 * `deps` re-arms the poll (e.g. when the owner switches order tab).
 */
export function usePolling(fn, deps = [], intervalMs = POLL_INTERVAL_MS) {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;

    const run = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        await fnRef.current();
      } catch {
        // Callers surface their own errors; polling must not die.
      } finally {
        inFlight = false;
      }
    };

    const tick = () => {
      if (document.visibilityState === "hidden") return;
      void run();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void run();
    };

    void run();
    const t = setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, ...deps]);
}
