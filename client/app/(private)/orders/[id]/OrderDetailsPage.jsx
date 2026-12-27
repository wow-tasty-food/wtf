"use client";

import Link from "next/link";
import { use, useCallback, useState } from "react";
import { orderAPI } from "@/lib/axios";
import { usePolling } from "@/lib/usePolling";
import { addressLine, formatDateTime, formatINR, statusLabel } from "@/lib/format";
import OrderCard from "@/components/orders/OrderCard";
import Spinner from "@/components/ui/Spinner";
import ErrorText from "@/components/ui/ErrorText";
import Card from "@/components/ui/Card";

export default function OrderDetailsPage({ params }) {
  const { id } = use(params);
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const { data } = await orderAPI.getOrder(id);
      setOrder(data.order);
      setError("");
    } catch (err) {
      setError(err.message || "Unable to fetch this order.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  // Poll every 10s so status steps move without a manual refresh.
  usePolling(load, [load]);

  if (loading) return <Spinner label="Loading order details…" />;

  return (
    <div className="px-4 py-10">
      <Link href="/orders" className="font-semibold text-flame hover:underline">
        ← All orders
      </Link>
      <h1 className="mt-3 font-display text-4xl font-extrabold">Track your order 🛵</h1>

      <div className="mt-5"><ErrorText>{error}</ErrorText></div>

      {order && (
        <div className="mt-6 space-y-5">
          <OrderCard order={order} onChanged={load} />

          <div className="grid gap-5 md:grid-cols-2">
            <Card>
              <h2 className="font-display text-lg font-bold">📍 Delivering to</h2>
              <p className="mt-1 text-sm text-ink/60">🛵 The owner himself delivers your food.</p>
              <p className="mt-2 font-semibold">
                {order.address?.label} · {addressLine(order.address)}
              </p>
              {order.address?.landmark && (
                <p className="text-ink/60">Near {order.address.landmark}</p>
              )}
              <p className="mt-2 text-ink/65">WhatsApp: {order.whatsappNumber}</p>
              {order.note && <p className="mt-1 text-ink/65">Note: “{order.note}”</p>}
            </Card>

            <Card>
              <h2 className="font-display text-lg font-bold">🧾 Bill</h2>
              <dl className="mt-3 space-y-1.5 text-[15px]">
                <div className="flex justify-between">
                  <dt className="text-ink/65">Subtotal</dt>
                  <dd className="font-semibold">{formatINR(order.subtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink/65">Delivery fee</dt>
                  <dd className="font-semibold">
                    {order.deliveryFee === 0 ? "FREE" : formatINR(order.deliveryFee)}
                  </dd>
                </div>
                {order.discount > 0 && (
                  <div className="flex justify-between text-leaf">
                    <dt>Discount ({order.discountPercent}%{order.discountPurpose ? ` · ${order.discountPurpose}` : ""})</dt>
                    <dd className="font-semibold">−{formatINR(order.discount)}</dd>
                  </div>
                )}
                <div className="flex justify-between border-t border-dashed border-ink/20 pt-2 text-lg font-extrabold">
                  <dt>Total</dt>
                  <dd>{formatINR(order.total)}</dd>
                </div>
              </dl>
              <p className="mt-3 text-sm text-ink/60">
                Cash on delivery{order.distanceKm != null && ` · ${order.distanceKm} km from the shop`}
              </p>
            </Card>
          </div>

          {order.statusHistory?.length > 0 && (
            <Card>
              <h2 className="font-display text-lg font-bold">Status history</h2>
              <ol className="mt-3 space-y-2">
                {[...order.statusHistory].reverse().map((h, i) => (
                  <li key={i} className="flex justify-between gap-3 text-[15px]">
                    <span className="font-semibold">{statusLabel(h.status)}</span>
                    <span className="text-ink/55">{formatDateTime(h.at)}</span>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
