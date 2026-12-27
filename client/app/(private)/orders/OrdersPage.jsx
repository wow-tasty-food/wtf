"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { orderAPI } from "@/lib/axios";
import OrderCard from "@/components/orders/OrderCard";
import Spinner from "@/components/ui/Spinner";
import ErrorText from "@/components/ui/ErrorText";
import Button from "@/components/ui/Button";

export default function OrdersPage() {
  const [ongoing, setOngoing] = useState([]);
  const [past, setPast] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const { data } = await orderAPI.getOrders();
      setOngoing(data.ongoing || []);
      setPast(data.past || []);
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const { data } = await orderAPI.getOrders();
        if (cancelled) return;
        setOngoing(data.ongoing || []);
        setPast(data.past || []);
        setError("");
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    run();
    const t = setInterval(run, 20_000); // keep tracking fresh
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  if (loading) return <Spinner label="Loading your orders…" />;

  return (
    <div className="px-4 py-10">
      <h1 className="font-display text-4xl font-extrabold">My orders 📦</h1>
      <p className="mt-1.5 text-ink/60">Track your live orders and view past ones.</p>
      <div className="mt-5"><ErrorText>{error}</ErrorText></div>

      {ongoing.length > 0 && (
        <section className="mt-8" aria-label="Ongoing orders">
          <h2 className="mb-4 font-display text-2xl font-bold">🔥 Ongoing</h2>
          <div className="space-y-4">
            {ongoing.map((o) => (
              <OrderCard key={o._id} order={o} onChanged={load} />
            ))}
          </div>
        </section>
      )}

      <section className="mt-10" aria-label="Past orders">
        <h2 className="mb-4 font-display text-2xl font-bold">🧾 Past orders</h2>
        {past.length === 0 && ongoing.length === 0 ? (
          <div className="rounded-3xl border-2 border-dashed border-ink/20 bg-paper px-6 py-14 text-center">
            <p className="text-5xl" aria-hidden>🥟</p>
            <p className="mt-3 font-display text-xl font-bold">No orders yet</p>
            <p className="mt-1 text-ink/60">Your first Steam Momo is ₹50. Just saying.</p>
            <Link href="/menu">
              <Button className="mt-5">Browse the menu</Button>
            </Link>
          </div>
        ) : past.length === 0 ? (
          <p className="text-ink/60">Nothing here yet — finished orders will land here.</p>
        ) : (
          <div className="space-y-4">
            {past.map((o) => (
              <OrderCard key={o._id} order={o} onChanged={load} compact />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
