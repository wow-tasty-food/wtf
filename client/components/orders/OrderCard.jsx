"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { orderAPI } from "@/lib/axios";
import { formatDateTime, formatINR, statusLabel } from "@/lib/format";
import Price from "@/components/ui/Price";
import StatusTimeline from "./StatusTimeline";
import Button from "@/components/ui/Button";
import ErrorText from "@/components/ui/ErrorText";
import { useConfirm } from "@/components/ui/ConfirmDialog";

const badgeClass = (status) =>
  ({
    pending: "bg-amber-100 text-amber-800",
    accepted: "bg-sky-100 text-sky-800",
    preparing: "bg-orange-100 text-orange-800",
    out_for_delivery: "bg-violet-100 text-violet-800",
    delivered: "bg-green-100 text-green-800",
    cancelled: "bg-red-100 text-red-700",
    rejected: "bg-red-100 text-red-700",
  })[status] || "bg-ink/10 text-ink";

export default function OrderCard({ order, onChanged, compact = false }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const cancel = async () => {
    if (!(await confirm({ title: "Cancel this order?", message: "This works only before the restaurant accepts it.", confirmLabel: "Yes, cancel order", cancelLabel: "Keep my order", danger: true }))) return;
    setBusy("cancel");
    setError("");
    try {
      const { data } = await orderAPI.cancelOrder(order._id);
      onChanged?.(data.order);
    } catch (err) {
      setError(err.message);
      onChanged?.();
    } finally {
      setBusy("");
    }
  };

  return (
    <article className="rounded-3xl border border-ink/10 bg-paper p-5 shadow-[0_12px_30px_-22px_rgba(23,19,16,0.5)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-bold">{order.orderNumber}</h3>
          <p className="text-sm text-ink/55">{formatDateTime(order.createdAt)}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-bold ${badgeClass(order.status)}`}>
          {statusLabel(order.status)}
        </span>
      </div>

      <ul className="mt-3 space-y-1 text-[15px]">
        {order.items?.map((i, idx) => (
          <li key={idx} className="flex justify-between gap-3">
            <span>
              {i.name} <span className="text-ink/50">({i.variantLabel}) × {i.qty}</span>
            </span>
            <Price price={i.price} qty={i.qty} percent={order.discountPercent || 0} className="font-semibold" />
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-dashed border-ink/15 pt-3 text-sm">
        <span className="text-ink/60">
          Cash on delivery
          {order.discount > 0 && (
            <> · <span className="font-semibold text-leaf">
              {order.discountPercent}% off{order.discountPurpose ? ` (${order.discountPurpose})` : ""} −{formatINR(order.discount)}
            </span></>
          )}
          {order.deliveryFee > 0 && <> · delivery {formatINR(order.deliveryFee)}</>}
          {order.deliveryFee === 0 && <> · free delivery</>}
        </span>
        <span className="text-base font-extrabold">{formatINR(order.total)}</span>
      </div>

      {!compact && (
        <div className="mt-5">
          <StatusTimeline status={order.status} />
        </div>
      )}

      <div className="mt-3"><ErrorText>{error}</ErrorText></div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="ghost" onClick={() => router.push(`/orders/${order._id}`)}>
          Track / details
        </Button>
        {order.status === "pending" && (
          <Button variant="danger" onClick={cancel} loading={busy === "cancel"} className="ml-auto">
            Cancel order
          </Button>
        )}
      </div>
      {order.status !== "pending" && !["delivered", "cancelled", "rejected"].includes(order.status) && (
        <p className="mt-2 text-xs text-ink/50">Cancellation is available only before the restaurant accepts your order.</p>
      )}
      <Link href={`/orders/${order._id}`} className="sr-only">View order {order.orderNumber}</Link>
    </article>
  );
}
