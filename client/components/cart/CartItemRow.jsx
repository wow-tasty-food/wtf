"use client";

import { useCart } from "@/context/CartContext";
import { categoryMeta } from "@/lib/format";
import Price from "@/components/ui/Price";
import QtyStepper from "@/components/ui/QtyStepper";
import VegDot from "@/components/ui/VegDot";

export default function CartItemRow({ item }) {
  const { updateQuantity, removeFromCart } = useCart();
  const meta = categoryMeta(item.category);
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-ink/10 bg-paper p-3">
      <span className={`grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-2xl ${meta.gradient}`} aria-hidden>
        {meta.emoji}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 font-semibold leading-tight">
          {item.isVeg !== undefined && <VegDot isVeg={item.isVeg} />}
          <span className="truncate">{item.name}</span>
        </p>
        <p className="text-sm text-ink/55">
          {item.variantLabel} · <Price price={item.price} />
        </p>
        <button
          type="button"
          onClick={() => removeFromCart(item.itemId, item.variantId)}
          className="mt-0.5 text-sm font-medium text-red-600 hover:underline"
        >
          Remove
        </button>
      </div>
      <div className="flex flex-col items-end gap-1.5">
        <QtyStepper small qty={item.qty} onChange={(q) => updateQuantity(item.itemId, item.variantId, q)} />
        <Price price={item.price} qty={item.qty} className="font-bold" />
      </div>
    </div>
  );
}
