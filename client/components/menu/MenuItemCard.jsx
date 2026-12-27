"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { categoryMeta } from "@/lib/format";
import Price from "@/components/ui/Price";
import VegDot from "@/components/ui/VegDot";
import QtyStepper from "@/components/ui/QtyStepper";

export default function MenuItemCard({ item, orderingOpen = true }) {
  const router = useRouter();
  const { customer, loading } = useAuth();
  const { addToCart, updateQuantity, qtyOf } = useCart();
  const [variant, setVariant] = useState(item.variants?.[0]);
  const meta = categoryMeta(item.category);

  if (!variant) return null;
  const qty = qtyOf(item._id, variant._id);
  const soldOut = !item.isAvailable;

  const handleAdd = () => {
    if (loading || soldOut || !orderingOpen) return;
    if (!customer) {
      router.push("/auth");
      return;
    }
    addToCart(item, variant);
  };

  return (
    <article className="group flex flex-col overflow-hidden rounded-3xl border border-ink/10 bg-paper shadow-[0_12px_30px_-20px_rgba(23,19,16,0.45)] transition hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-20px_rgba(240,78,18,0.55)]">
      <div className={`relative h-32 bg-gradient-to-br ${meta.gradient}`}>
        {item.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.image} alt={item.name} className="h-full w-full object-cover" />
        ) : (
          <span className="absolute inset-0 grid place-items-center text-6xl drop-shadow-lg transition group-hover:scale-110" aria-hidden>
            {meta.emoji}
          </span>
        )}
        <span className="absolute left-3 top-3"><VegDot isVeg={item.isVeg} /></span>
        {item.isBestseller && (
          <span className="absolute right-3 top-3 rounded-full bg-ink px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-amber-glow">
            ★ Bestseller
          </span>
        )}
        {soldOut && (
          <span className="absolute inset-0 grid place-items-center bg-ink/55 font-display text-lg font-bold uppercase tracking-widest text-cream">
            Sold out
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="font-display text-lg font-bold leading-tight">{item.name}</h3>
        {item.description && (
          <p className="text-sm leading-snug text-ink/60">{item.description}</p>
        )}

        {item.variants.length > 1 && (
          <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Choose size">
            {item.variants.map((v) => (
              <button
                key={v._id}
                type="button"
                onClick={() => setVariant(v)}
                aria-pressed={variant._id === v._id}
                className={`rounded-full border-2 px-3 py-1 text-sm font-semibold transition ${
                  variant._id === v._id
                    ? "border-flame bg-flame text-white"
                    : "border-ink/15 bg-paper hover:border-flame"
                }`}
              >
                {v.label} · <Price price={v.price} />
              </button>
            ))}
          </div>
        )}

        <div className="mt-auto flex items-center justify-between pt-2">
          <Price price={variant.price} className="font-display text-xl font-extrabold" />
          {qty > 0 ? (
            <QtyStepper qty={qty} onChange={(q) => updateQuantity(item._id, variant._id, q)} />
          ) : (
            <button
              type="button"
              onClick={handleAdd}
              disabled={loading || soldOut || !orderingOpen}
              className="rounded-full bg-flame px-5 py-2 font-bold text-white shadow-[0_8px_18px_-8px_rgba(240,78,18,0.8)] transition hover:bg-flame-dark active:scale-95 disabled:cursor-not-allowed disabled:bg-ink/25 disabled:shadow-none"
            >
              {soldOut ? "Sold out" : !orderingOpen ? "Closed" : customer ? "ADD +" : "Login to add"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
