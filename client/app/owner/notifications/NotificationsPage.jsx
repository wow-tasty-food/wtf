"use client";

import Link from "next/link";
import { useEffect } from "react";
import OwnerShell from "@/components/owner/OwnerShell";
import { useOwnerNotifications } from "@/components/owner/OwnerNotificationsProvider";
import { formatDateTime, formatINR, statusLabel } from "@/lib/format";
import { useConfirm } from "@/components/ui/ConfirmDialog";

// Notification tab (Amit, 2026-12-27): recent customer orders only,
// replacing the bell icon. Tap an entry to open Orders; ✕ deletes
// that entry, Clear all deletes every listed entry — the orders
// themselves are never deleted and stay in Orders/History.
// Enable/disable lives in Settings (default ON), not here.
export default function NotificationsPage() {
  const { notifications, loaded, dismiss, clearAll, markAllRead } =
    useOwnerNotifications();
  const confirm = useConfirm();

  // Viewing the tab marks what's shown as read (badge clears);
  // entries stay listed until deleted or cleared.
  useEffect(() => {
    markAllRead();
  }, [markAllRead]);

  const onClearAll = async () => {
    if (
      await confirm({
        title: "Clear all notifications?",
        message: "The orders themselves stay in Orders and History.",
        confirmLabel: "Yes, clear all",
        cancelLabel: "Keep them",
        danger: true,
      })
    ) {
      clearAll();
    }
  };

  return (
    <OwnerShell
      title="Notification 🔔"
      subtitle="Recent orders. Deleting here never deletes an order."
      actions={
        notifications.length > 0 ? (
          <button
            type="button"
            onClick={onClearAll}
            className="rounded-full bg-white px-4 py-2.5 font-bold text-ink shadow-sm ring-1 ring-ink/10 transition hover:text-flame hover:ring-flame/40"
          >
            Clear all
          </button>
        ) : null
      }
    >
      {!loaded ? (
        <p className="mt-6 text-ink/60">Loading notifications…</p>
      ) : notifications.length === 0 ? (
        <div className="mt-6 rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-ink/10">
          <p className="text-5xl" aria-hidden>🔔</p>
          <p className="mt-3 font-display text-xl font-extrabold">No notifications</p>
          <p className="mt-1 text-ink/60">New orders will show up here.</p>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {notifications.map((entry) => {
            const id = String(entry.id ?? entry._id);
            return (
              <li
                key={id}
                className="flex items-start gap-2 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-ink/10"
              >
                <Link
                  href="/owner/orders"
                  className="min-w-0 flex-1 rounded-xl px-1 py-0.5 hover:bg-cream"
                >
                  <span className="block font-semibold">
                    🧾 New order ·{" "}
                    {entry.items?.map((i) => `${i.name} ×${i.qty}`).join(", ") || "Order"}
                  </span>
                  <span className="mt-1 block text-sm text-ink/60">
                    {formatINR(entry.total)} COD · {statusLabel(entry.status)} ·{" "}
                    {formatDateTime(entry.createdAt)}
                  </span>
                </Link>
                <button
                  type="button"
                  aria-label="Delete notification"
                  title="Delete notification (order stays in Orders)"
                  onClick={() => dismiss(id)}
                  className="shrink-0 rounded-full px-2.5 py-1.5 font-bold text-ink/45 transition hover:bg-cream hover:text-ink"
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </OwnerShell>
  );
}
