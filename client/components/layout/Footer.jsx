"use client";

import { useShopHours } from "@/lib/useOpenNow";

export default function Footer() {
  const { rangeLabel } = useShopHours();
  return (
    <footer className="mt-16 bg-ink text-cream">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:grid-cols-2">
        <div>
          <p className="font-display text-2xl font-extrabold">
            WTF <span className="text-amber-glow">· Wow Tasty Food</span>
          </p>
          <p className="mt-2 max-w-xs text-cream/65">
            Big flavour, small prices. Kolkata-style rolls, momo, noodles and coffee — everything ₹100 or less.
          </p>
        </div>
        <div className="text-cream/75 sm:justify-self-end sm:text-right">
          <p className="font-display font-bold text-cream">Open hours</p>
          <p className="mt-2">Every day · {rangeLabel}</p>
          <p className="mt-1">Free delivery within 1.5 km · ₹12/km beyond · Cash on delivery</p>
        </div>
      </div>
      <p className="border-t border-white/10 py-4 text-center text-sm text-cream/50">
        Made with 🔥 in Kolkata · WTF — Wow Tasty Food
      </p>
    </footer>
  );
}
