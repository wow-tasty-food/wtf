"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ownerAPI } from "@/lib/axios";
import { usePolling } from "@/lib/usePolling";
import OwnerShell from "@/components/owner/OwnerShell";
import OwnerOrderCard from "@/components/owner/OwnerOrderCard";
import Spinner from "@/components/ui/Spinner";
import ErrorText from "@/components/ui/ErrorText";
import Button from "@/components/ui/Button";

const TABS = [
  { key: "new", label: "⏳ New" },
  { key: "completed", label: "✅ Completed" },
  { key: "rejected", label: "🚫 Rejected" },
];

const EMPTY = {
  new: ["😌", "No new orders", "New orders land here and stay here while you accept, cook and deliver them."],
  completed: ["🧾", "No completed orders yet", "Delivered orders will pile up here."],
  rejected: ["🚫", "No rejected orders", "Orders you turn down will be listed here."],
};

// Which statuses belong to each tab — used to drop a card locally after
// an action moves it to another tab, without a full reload.
const TAB_STATUSES = {
  new: ["pending", "accepted", "preparing", "out_for_delivery"],
  completed: ["delivered"],
  rejected: ["rejected"],
};

const PAGE_SIZE = 20;

export default function OwnerOrdersPage() {
  const [tab, setTab] = useState("new");
  const [orders, setOrders] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const tabRef = useRef(tab);

  const load = useCallback(async (filter, offset = 0) => {
    try {
      const { data } = await ownerAPI.getOrders({ filter, limit: PAGE_SIZE, offset });
      if (tabRef.current !== filter) return; // tab changed mid-flight
      const fetched = data.orders || [];
      setOrders((list) => (offset === 0 ? fetched : [...list, ...fetched]));
      setHasMore(!!data.pagination?.hasMore);
      setError("");
    } catch (err) {
      if (tabRef.current === filter) setError(err.message || "Could not load orders.");
    } finally {
      if (tabRef.current === filter) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);

  // Poll the visible tab every 10s so new orders appear without a
  // manual refresh.
  usePolling(() => load(tab), [tab, load]);

  const switchTab = (key) => {
    if (key === tab) return;
    setLoading(true);
    setOrders([]);
    setHasMore(false);
    setTab(key);
  };

  const onOrderChanged = (updated) => {
    setOrders((list) =>
      TAB_STATUSES[tab].includes(updated.status)
        ? list.map((o) => (o._id === updated._id ? updated : o))
        : list.filter((o) => o._id !== updated._id)
    );
  };

  const [emptyIcon, emptyTitle, emptyText] = EMPTY[tab];

  return (
    <OwnerShell
      title="Orders 🧾"
      subtitle="Accept, cook, deliver, collect the cash."
      actions={
        <Button variant="outline" onClick={() => load(tab)}>
          ↻ Refresh
        </Button>
      }
    >
      <div className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:px-0" role="tablist" aria-label="Order filters">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => switchTab(t.key)}
            className={`shrink-0 rounded-full px-4 py-2 font-semibold transition ${
              tab === t.key
                ? "bg-flame text-white shadow-[0_8px_18px_-8px_rgba(240,78,18,0.9)]"
                : "border-2 border-ink/15 bg-paper text-ink/75 hover:border-flame hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-5"><ErrorText>{error}</ErrorText></div>

      {loading ? (
        <Spinner label="Loading orders…" />
      ) : orders.length === 0 ? (
        <div className="mt-2 rounded-3xl border-2 border-dashed border-ink/20 bg-paper px-6 py-14 text-center">
          <p className="text-5xl" aria-hidden>{emptyIcon}</p>
          <p className="mt-3 font-display text-xl font-bold">{emptyTitle}</p>
          <p className="mt-1 text-ink/60">{emptyText}</p>
        </div>
      ) : (
        <>
          <div className="mt-2 space-y-4">
            {orders.map((order) => (
              <OwnerOrderCard key={order._id} order={order} onChanged={onOrderChanged} />
            ))}
          </div>
          {hasMore && (
            <div className="mt-6 text-center">
              <Button
                variant="outline"
                loading={loadingMore}
                onClick={() => {
                  setLoadingMore(true);
                  load(tab, orders.length);
                }}
              >
                Load more orders
              </Button>
            </div>
          )}
        </>
      )}
    </OwnerShell>
  );
}
