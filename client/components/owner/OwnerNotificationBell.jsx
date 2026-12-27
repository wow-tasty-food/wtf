"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ownerAPI } from "@/lib/axios";
import { usePolling } from "@/lib/usePolling";

// Owner notification bell: Web Push for the locked phone (OS default
// sound — web push cannot play a custom sound) + the B soft chime
// in-page while the dashboard is open. Badge = pending orders,
// refreshed on the same 10s cadence as the dashboard/orders pages.

const SOUND_KEY = "wtf-owner-sound";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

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
  const [status, setStatus] = useState("checking"); // enabled|disabled|blocked|not-configured|unsupported|checking
  const [pendingCount, setPendingCount] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [installed, setInstalled] = useState(false);
  const rootRef = useRef(null);
  const audioCtxRef = useRef(null);
  const seenPendingRef = useRef(null); // null = first load, never chime
  const soundOnRef = useRef(true);

  const refreshStatus = useCallback(async () => {
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      setStatus("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setStatus("blocked");
      return;
    }
    try {
      const { data } = await ownerAPI.getPushConfig();
      if (!data.configured) {
        setStatus("not-configured");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setStatus(sub ? "enabled" : "disabled");
    } catch {
      setStatus("disabled");
    }
  }, []);

  useEffect(() => {
    const stored = window.localStorage.getItem(SOUND_KEY);
    const on = stored !== "off";
    soundOnRef.current = on;
    // Deferred so the first render matches SSR, then syncs preference.
    const t = setTimeout(() => {
      setSoundOn(on);
      setInstalled(
        window.matchMedia("(display-mode: standalone)").matches ||
          window.navigator.standalone === true
      );
      void refreshStatus();
    }, 0);
    // Unlock WebAudio on the owner's first tap anywhere.
    const unlock = () => {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx && !audioCtxRef.current) audioCtxRef.current = new Ctx();
      if (audioCtxRef.current?.state === "suspended") {
        void audioCtxRef.current.resume();
      }
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", unlock);
    };
  }, [refreshStatus]);

  // Pending badge + in-page chime on a *new* pending order ID.
  // Count-growth missed order #2 when the owner accepted #1 and the
  // next order landed inside the same poll window (count 1 -> 1).
  const refreshPending = useCallback(async () => {
    try {
      const { data } = await ownerAPI.getSummary();
      const ids = data.summary?.pendingOrderIds;
      const count = data.summary?.pendingCount ?? ids?.length ?? 0;
      if (Array.isArray(ids)) {
        const seen = seenPendingRef.current;
        if (seen !== null && ids.some((id) => !seen.has(id)) && soundOnRef.current) {
          playSoftChime(audioCtxRef);
        }
        seenPendingRef.current = new Set(ids);
      }
      setPendingCount(count);
    } catch {
      // Keep last known badge; dashboard pages surface API errors.
    }
  }, []);
  usePolling(refreshPending, [refreshPending]);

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

  const enable = async () => {
    setBusy(true);
    setMessage("");
    try {
      const { data } = await ownerAPI.getPushConfig();
      if (!data.configured || !data.publicKey) {
        setStatus("not-configured");
        setMessage("Server is not configured for push yet (VAPID keys).");
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "blocked" : "disabled");
        setMessage("Notification permission was not granted.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(data.publicKey),
        }));
      const json = sub.toJSON();
      await ownerAPI.subscribePush({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      });
      setStatus("enabled");
      setMessage("On — new orders will ring on this phone, even locked.");
    } catch (err) {
      setMessage(err?.message || "Could not enable notifications.");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    setMessage("");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await ownerAPI.unsubscribePush({ endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setStatus("disabled");
      setMessage("Off on this phone.");
    } catch (err) {
      setMessage(err?.message || "Could not turn notifications off.");
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMessage("");
    try {
      await ownerAPI.testPush();
      setMessage("Test sent — lock the phone and check it rings.");
    } catch (err) {
      setMessage(err?.message || "Test failed.");
    } finally {
      setBusy(false);
    }
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    soundOnRef.current = next;
    window.localStorage.setItem(SOUND_KEY, next ? "on" : "off");
    if (next) playSoftChime(audioCtxRef);
  };

  const statusText = {
    checking: "Checking…",
    enabled: "✅ On — rings even when the phone is locked",
    disabled: "Not enabled on this phone yet",
    blocked: "Blocked in browser settings — allow notifications for this site",
    "not-configured": "Not configured on the server yet (VAPID keys missing)",
    unsupported: "This browser does not support push notifications",
  }[status];

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={`Notifications${pendingCount ? `, ${pendingCount} pending orders` : ""}`}
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          void refreshStatus();
        }}
        className="relative flex h-11 w-11 items-center justify-center rounded-full bg-white text-xl shadow-sm ring-1 ring-ink/10 transition hover:ring-flame/40"
      >
        <span aria-hidden>🔔</span>
        {pendingCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-flame px-1 text-[11px] font-extrabold text-white">
            {pendingCount}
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
          <p className="font-display text-lg font-extrabold">Order alerts</p>
          <p className="mt-1 text-sm text-ink/65">{statusText}</p>

          {!installed && status !== "unsupported" && (
            <p className="mt-3 rounded-xl bg-cream px-3 py-2 text-sm text-ink/75">
              📱 Android: Chrome <strong>⋮ menu → Install app</strong>, then
              open WTF from the home-screen icon. No file to download.
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            {status === "disabled" && (
              <button
                type="button"
                disabled={busy}
                onClick={enable}
                className="rounded-xl bg-flame px-4 py-2.5 font-bold text-white transition hover:bg-flame-dark disabled:opacity-50"
              >
                Enable notifications
              </button>
            )}
            {status === "enabled" && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={test}
                  className="rounded-xl bg-flame px-4 py-2.5 font-bold text-white transition hover:bg-flame-dark disabled:opacity-50"
                >
                  Test notification
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={disable}
                  className="rounded-xl px-4 py-2.5 font-semibold text-ink/70 ring-1 ring-ink/15 transition hover:bg-cream disabled:opacity-50"
                >
                  Turn off
                </button>
              </>
            )}
          </div>

          <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 border-t border-ink/10 pt-3 text-sm font-semibold">
            In-page soft chime
            <input
              type="checkbox"
              checked={soundOn}
              onChange={toggleSound}
              className="h-5 w-5 accent-[#f04e12]"
            />
          </label>
          <p className="mt-1 text-xs text-ink/55">
            Locked phone uses the phone&apos;s own notification sound; the
            soft chime plays while this page is open.
          </p>

          {message && <p className="mt-3 text-sm font-semibold">{message}</p>}
        </div>
      )}
    </div>
  );
}
