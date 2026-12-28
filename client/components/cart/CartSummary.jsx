"use client";

import { useCart } from "@/context/CartContext";
import { formatINR, formatKm, FREE_RADIUS_KM, DELIVERY_PER_KM } from "@/lib/format";
import { useDiscount } from "@/lib/useOpenNow";

/**
 * Bill details. Delivery is distance-based (free within 1.5 km of the
 * shop, ₹12/km beyond), so at cart stage the fee is unknown until an
 * address is picked at checkout — pass distanceKm/deliveryFee there.
 */
export default function CartSummary({ distanceKm = null, deliveryFee: feeProp, total: totalProp }) {
  const cart = useCart();
  const { percent, purpose } = useDiscount();
  const { subtotal, discount, totalItems } = cart;
  const deliveryFee = feeProp !== undefined ? feeProp : cart.deliveryFee;
  const total = totalProp !== undefined ? totalProp : cart.total;

  return (
    <div className="rounded-3xl border border-ink/10 bg-paper p-5">
      <h3 className="font-display text-lg font-bold">Bill details</h3>

      <p className="mt-3 rounded-xl bg-orange-50 px-3 py-2 text-sm font-medium text-ink/70">
        🛵 Free delivery within {FREE_RADIUS_KM} km · ₹{DELIVERY_PER_KM}/km beyond.
        {distanceKm == null && subtotal > 0 && " Pick your address at checkout to see your fee."}
      </p>

      <dl className="mt-4 space-y-2 text-[15px]">
        <div className="flex justify-between">
          <dt className="text-ink/65">Subtotal ({totalItems} item{totalItems === 1 ? "" : "s"})</dt>
          <dd className="font-semibold">{formatINR(subtotal)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-ink/65">
            Delivery fee{distanceKm != null && ` (${formatKm(distanceKm)} away)`}
          </dt>
          <dd className={`font-semibold ${deliveryFee === 0 && subtotal > 0 ? "text-leaf" : ""}`}>
            {subtotal === 0 || deliveryFee == null
              ? "—"
              : deliveryFee === 0
                ? "FREE"
                : formatINR(deliveryFee)}
          </dd>
        </div>
        {discount > 0 && (
          <div className="flex justify-between text-leaf">
            <dt>Discount{percent > 0 ? ` (${percent}%${purpose ? ` · ${purpose}` : ""})` : ""}</dt>
            <dd className="font-semibold">−{formatINR(discount)}</dd>
          </div>
        )}
        <div className="flex justify-between border-t border-dashed border-ink/20 pt-3 text-lg font-extrabold">
          <dt>{deliveryFee == null && subtotal > 0 ? "Subtotal to pay" : "To pay"}</dt>
          <dd>{formatINR(total)}</dd>
        </div>
      </dl>

      <p className="mt-4 text-sm text-ink/60">
        💵 Cash on delivery — pay when your food arrives.
      </p>
      {discount === 0 && (
        <p className="mt-2 rounded-xl bg-orange-50 px-3 py-2 text-sm text-ink/65">
          🎟️ Offers &amp; coupons are coming soon.
        </p>
      )}
    </div>
  );
}
