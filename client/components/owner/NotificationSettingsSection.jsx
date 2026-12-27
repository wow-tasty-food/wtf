"use client";

import { useEffect, useState } from "react";
import {
  disableNotifications,
  enableNotifications,
  ensureNotificationsOn,
  notificationState,
  notificationsOn,
} from "@/lib/ownerNotifications";

// Settings → Notifications: one enable/disable toggle, ON by default
// (Amit, 2026-12-27). No Test button, no separate chime toggle — the
// switch covers push (locked phone) + in-page chime together. The one
// extra tap that can appear is the browser's own Allow permission,
// which no site can grant silently.
export default function NotificationSettingsSection() {
  const [on, setOn] = useState(true); // default ON
  const [state, setState] = useState("checking");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      setOn(notificationsOn());
      await ensureNotificationsOn();
      const next = await notificationState();
      if (!cancelled) setState(next);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, []);

  const turnOn = async () => {
    setBusy(true);
    setMessage("");
    setOn(true);
    try {
      setState(await enableNotifications());
    } catch (err) {
      setMessage(err?.message || "Could not turn notifications on.");
      setState(await notificationState());
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    setMessage("");
    setOn(false);
    try {
      await disableNotifications();
    } catch (err) {
      setMessage(err?.message || "Could not turn notifications off.");
    } finally {
      setBusy(false);
    }
  };

  const statusLine = !on
    ? "Off — this phone won't ring for new orders."
    : {
        checking: "Checking…",
        enabled: "✅ On — new orders ring on this phone, even locked.",
        "needs-allow": "On — one tap below so the browser allows it on this phone.",
        blocked: "Blocked in browser settings — allow notifications for this site.",
        "not-configured": "Not configured on the server yet (VAPID keys missing).",
        unsupported: "This browser does not support push notifications.",
      }[state];

  return (
    <section
      aria-label="Notifications"
      className="space-y-3 rounded-3xl border border-ink/10 bg-paper p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">🔔 Notifications</h2>
          <p className="mt-0.5 text-sm text-ink/60">{statusLine}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Notifications"
          disabled={busy}
          onClick={() => (on ? void turnOff() : void turnOn())}
          className={`relative h-8 w-14 shrink-0 rounded-full transition disabled:opacity-50 ${
            on ? "bg-leaf" : "bg-ink/20"
          }`}
        >
          <span
            className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${
              on ? "left-[26px]" : "left-1"
            }`}
          />
        </button>
      </div>

      {on && state === "needs-allow" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void turnOn()}
          className="rounded-xl bg-flame px-4 py-2.5 font-bold text-white transition hover:bg-flame-dark disabled:opacity-50"
        >
          Allow notifications on this phone
        </button>
      )}
      {message && <p className="text-sm font-semibold">{message}</p>}
    </section>
  );
}
