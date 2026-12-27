"use client";

import { discountedPrice, formatINR } from "@/lib/format";
import { useDiscount } from "@/lib/useOpenNow";

/**
 * Flipkart-style price: discounted bold, original strikethrough,
 * green "% off". Percent defaults to the live shop discount; order
 * views pass the order's snapshot percent so history never changes.
 * qty multiplies both prices (per-unit rounding, server rule).
 */
export default function Price({ price, qty = 1, percent, className = "", strikeClassName = "" }) {
  const live = useDiscount();
  const pct = percent === undefined ? live.percent : percent;
  const unit = discountedPrice(price, pct);
  if (!pct || unit >= price) {
    return <span className={className}>{formatINR(price * qty)}</span>;
  }
  return (
    <span className={`inline-flex flex-wrap items-baseline gap-x-1.5 ${className}`}>
      <span>{formatINR(unit * qty)}</span>
      <s className={`text-[0.72em] font-semibold text-ink/45 ${strikeClassName}`}>
        {formatINR(price * qty)}
      </s>
      <span className="text-[0.72em] font-bold text-leaf">{pct}% off</span>
    </span>
  );
}
