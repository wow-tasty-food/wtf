"use client";

import { useAuth } from "@/context/AuthContext";
import { useShopHours } from "@/lib/useOpenNow";
import Link from "next/link";

export default function Footer() {
  const { customer } = useAuth();
  const { rangeLabel } = useShopHours();
  const isOwner = !!customer?.isOwner;
  return (
    <footer className="mt-16 bg-ink text-cream">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:grid-cols-3">
        <div>
          <p className="font-display text-2xl font-extrabold">
            WTF <span className="text-amber-glow">· Wow Tasty Food</span>
          </p>
          <p className="mt-2 max-w-xs text-cream/65">
            Big flavour, small prices. Kolkata-style rolls, momo, noodles and coffee — everything ₹100 or less.
          </p>
        </div>
        <nav aria-label="Footer" className="space-y-2 font-semibold">
          {isOwner ? (
            <>
              <Link href="/owner" className="block hover:text-amber-glow">Dashboard</Link>
              <Link href="/owner/orders" className="block hover:text-amber-glow">Orders</Link>
              <Link href="/owner/custom-orders" className="block hover:text-amber-glow">Custom Orders</Link>
              <Link href="/owner/expenses" className="block hover:text-amber-glow">Expenses</Link>
              <Link href="/owner/revenue" className="block hover:text-amber-glow">Revenue</Link>
              <Link href="/owner/menu" className="block hover:text-amber-glow">Menu</Link>
              <Link href="/owner/settings" className="block hover:text-amber-glow">Settings</Link>
            </>
          ) : (
            <>
              <Link href="/menu" className="block hover:text-amber-glow">Menu</Link>
              <Link href="/orders" className="block hover:text-amber-glow">My orders</Link>
              <Link href="/about" className="block hover:text-amber-glow">About</Link>
              <Link href="/contact" className="block hover:text-amber-glow">Contact</Link>
            </>
          )}
        </nav>
        <div className="text-cream/75">
          <p className="font-display font-bold text-cream">Open hours</p>
          <p className="mt-2">Every day · {rangeLabel}</p>
          <p className="mt-1">Free delivery within 1.5 km · ₹16/km beyond · Cash on delivery</p>
        </div>
      </div>
      <p className="border-t border-white/10 py-4 text-center text-sm text-cream/50">
        Made with 🔥 in Kolkata · WTF — Wow Tasty Food
      </p>
    </footer>
  );
}
