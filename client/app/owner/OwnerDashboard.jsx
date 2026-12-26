"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ownerAPI } from "@/lib/axios";
import { formatINR, formatHour } from "@/lib/format";
import OwnerShell from "@/components/owner/OwnerShell";
import OwnerOrderCard from "@/components/owner/OwnerOrderCard";
import UpcomingFeaturesCarousel from "@/components/owner/UpcomingFeaturesCarousel";
import Spinner from "@/components/ui/Spinner";
import ErrorText from "@/components/ui/ErrorText";
import Button from "@/components/ui/Button";

const CARDS = [
  { key: "ordersToday", label: "Orders today", icon: "🧾" },
  { key: "revenueToday", label: "Revenue today", icon: "💰", money: true },
  { key: "deliveryFeesToday", label: "Delivery fees today", icon: "🛵", money: true },
  { key: "pendingCount", label: "Waiting to accept", icon: "⏳", href: "/owner/orders", highlight: true },
  { key: "activeCount", label: "In progress", icon: "🔥", href: "/owner/orders" },
  { key: "completedToday", label: "Completed today", icon: "✅" },
  { key: "customPendingCount", label: "Custom: cash pending", icon: "✏️", href: "/owner/custom-orders", highlight: true },
];

export default function OwnerDashboard() {
  const [summary, setSummary] = useState(null);
  const [settings, setSettings] = useState(null);
  const [pending, setPending] = useState([]);
  const [loading, setLoading] = useState(true);
  const [togglingShop, setTogglingShop] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [summaryRes, ordersRes, settingsRes] = await Promise.allSettled([
      ownerAPI.getSummary(),
      ownerAPI.getOrders({ filter: "new", limit: 5, offset: 0 }),
      ownerAPI.getSettings(),
    ]);
    if (summaryRes.status === "fulfilled") setSummary(summaryRes.value.data.summary || null);
    if (ordersRes.status === "fulfilled") setPending(ordersRes.value.data.orders || []);
    if (settingsRes.status === "fulfilled") setSettings(settingsRes.value.data.settings || null);
    const failed = [summaryRes, ordersRes].find((r) => r.status === "rejected");
    setError(failed ? failed.reason?.message || "Could not load the dashboard." : "");
    setLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!cancelled) await load();
    };
    run();
    const t = setInterval(run, 30_000); // keep new orders + counts fresh
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [load]);

  const toggleShop = async () => {
    if (!settings) return;
    setTogglingShop(true);
    setError("");
    try {
      const { data } = await ownerAPI.updateSettings({ isOpen: !settings.isOpen });
      setSettings(data.settings || { ...settings, isOpen: !settings.isOpen });
    } catch (err) {
      setError(err.errors?.[0]?.message || err.message || "Could not update the shop status.");
    } finally {
      setTogglingShop(false);
    }
  };

  // After accepting/rejecting from the preview, drop the card and
  // refresh the counts.
  const onOrderChanged = (updated) => {
    setPending((list) => list.filter((o) => o._id !== updated._id));
    load();
  };

  return (
    <OwnerShell
      title="Dashboard 📊"
      subtitle="Today at WTF — orders, cash and what's waiting on you."
      actions={
        <Button variant="outline" onClick={load}>
          ↻ Refresh
        </Button>
      }
    >
      <div className="mt-5"><ErrorText>{error}</ErrorText></div>

      {loading ? (
        <Spinner label="Loading today's numbers…" />
      ) : (
        <>
          {/* Top row: shop status left, coming-soon carousel top-right
              where the duplicate top nav used to be (Amit, 2026-12-22). */}
          <div className="mt-5 grid gap-4 lg:grid-cols-5">
          {settings && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-ink/10 bg-ink p-5 text-cream lg:col-span-2">
              <div>
                <p className="font-display text-lg font-bold">
                  {settings.isOpen ? "🟢 Shop is open" : "🔴 Shop is closed"}
                </p>
                <p className="text-sm text-cream/65">
                  {settings.shopName || "WTF"} · hours {formatHour(settings.openHour ?? 11)}–{formatHour(settings.closeHour ?? 22)}
                </p>
              </div>
              <Button
                variant={settings.isOpen ? "danger" : "primary"}
                onClick={toggleShop}
                loading={togglingShop}
              >
                {settings.isOpen ? "Close shop" : "Open shop"}
              </Button>
            </div>
          )}
          <div className={settings ? "lg:col-span-3" : "lg:col-span-5"}>
            <UpcomingFeaturesCarousel />
          </div>
          </div>

          <section aria-label="Today's summary" className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
            {CARDS.map((card) => {
              const value = summary?.[card.key] ?? 0;
              const body = (
                <>
                  <p className="text-sm font-semibold text-ink/55">
                    <span aria-hidden>{card.icon}</span> {card.label}
                  </p>
                  <p
                    className={`mt-1 font-display text-3xl font-extrabold sm:text-4xl ${
                      card.highlight && value > 0 ? "text-flame" : ""
                    }`}
                  >
                    {card.money ? formatINR(value) : value}
                  </p>
                </>
              );
              const className =
                "block rounded-3xl border border-ink/10 bg-paper p-4 shadow-[0_10px_30px_-18px_rgba(23,19,16,0.35)] sm:p-5";
              return card.href ? (
                <Link key={card.key} href={card.href} className={`${className} transition hover:-translate-y-0.5 hover:border-flame/50`}>
                  {body}
                </Link>
              ) : (
                <div key={card.key} className={className}>
                  {body}
                </div>
              );
            })}
          </section>

          <section aria-label="New orders" className="mt-10">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-2xl font-bold">⏳ New orders waiting</h2>
              <Link href="/owner/orders" className="font-bold text-flame hover:underline">
                View all orders →
              </Link>
            </div>
            {pending.length === 0 ? (
              <div className="rounded-3xl border-2 border-dashed border-ink/20 bg-paper px-6 py-12 text-center">
                <p className="text-5xl" aria-hidden>😌</p>
                <p className="mt-3 font-display text-xl font-bold">All caught up</p>
                <p className="mt-1 text-ink/60">New orders will show up here the moment they land.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {pending.map((order) => (
                  <OwnerOrderCard key={order._id} order={order} onChanged={onOrderChanged} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </OwnerShell>
  );
}
