"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useShopHours } from "@/lib/useOpenNow";
import { useMounted } from "@/lib/useMounted";
import ProfileAside from "@/components/profile/ProfileAside";
import AddressMapPicker from "@/components/profile/AddressMapPicker";

export default function Navbar() {
  const pathname = usePathname();
  const { customer, loading, refreshCustomer } = useAuth();
  const { totalItems, openCart } = useCart();
  const [asideOpen, setAsideOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const { open: openNow, openLabel, closeLabel } = useShopHours();
  // Navbar hydrates inside a Suspense boundary, possibly after the auth/cart
  // providers resolved — gate client-only state so the hydration render
  // matches the server HTML (no customer, empty cart, open snapshot).
  const mounted = useMounted();
  const shownCustomer = mounted ? customer : null;
  const open = mounted ? openNow : true;
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setAsideOpen(false);
  }

  // Owner mode: the shop system replaces customer chrome entirely —
  // no Deliver to, no cart, no My Orders (Amit, 2026-12-22).
  const isOwner = !!shownCustomer?.isOwner;
  const defaultAddress =
    shownCustomer?.addresses?.find((a) => a.isDefault) || shownCustomer?.addresses?.[0];
  const deliverLabel = defaultAddress
    ? `${defaultAddress.label}${defaultAddress.area ? ` · ${defaultAddress.area}` : ""}`
    : "Set your address";

  const linkClass = (href) =>
    `whitespace-nowrap rounded-full px-3.5 py-2 font-semibold transition ${
      pathname === href ? "bg-ink text-cream" : "text-ink/75 hover:bg-ink/5 hover:text-ink"
    }`;

  return (
    <>
      {/* Owner: top-left identity only (logo, shop name, Open/Closed) —
          no top nav links; left aside/sidebar is the nav
          (Amit, 2026-12-22). */}
      {/* Header controls scale down below 430px: at full size the
          burger + brand + cart + Login row needs ~422px, which widened
          the whole page on phones and let it scroll sideways with the
          hero shifted left (Amit's screenshot, 2026-12-27). */}
      <header className="sticky top-0 z-50 border-b border-ink/10 bg-cream/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-1 px-2 min-[390px]:gap-1.5 min-[390px]:px-3 min-[430px]:gap-2 min-[430px]:px-4 sm:h-[72px] sm:gap-3">
          <button
            type="button"
            onClick={() => setAsideOpen(true)}
            aria-label="Open profile panel"
            className={`grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full border-2 border-ink/15 bg-paper text-base hover:border-flame min-[390px]:h-10 min-[390px]:w-10 min-[430px]:h-11 min-[430px]:w-11 min-[430px]:text-lg ${
              // Desktop owner mode: left sticky sidebar is the only nav —
              // no profile aside (Amit, 2026-12-22). Mobile keeps it.
              isOwner ? "lg:hidden" : ""
            }`}
          >
            {shownCustomer ? shownCustomer.firstName?.[0]?.toUpperCase() : "☰"}
          </button>

          <Link href={isOwner ? "/owner" : "/"} className="flex min-w-0 items-center gap-1.5 min-[390px]:gap-2">
            <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-xl bg-flame font-display text-xs font-extrabold text-white shadow-[0_8px_18px_-8px_rgba(240,78,18,0.9)] min-[390px]:h-10 min-[390px]:w-10 min-[430px]:h-11 min-[430px]:w-11 min-[430px]:rounded-2xl min-[430px]:text-sm">
              WTF
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate whitespace-nowrap font-display text-sm font-extrabold min-[390px]:text-base min-[430px]:text-lg">Wow Tasty Food</span>
              <span className={`block truncate whitespace-nowrap text-[11px] font-bold min-[430px]:text-xs ${open ? "text-leaf" : "text-red-600"}`}>
                {open ? `● Open · till ${closeLabel}` : `○ Closed · opens ${openLabel}`}
              </span>
            </span>
          </Link>

          {!isOwner && (
          <button
            type="button"
            onClick={() => (shownCustomer ? setPickerOpen(true) : setAsideOpen(true))}
            className="ml-1 hidden min-w-0 items-center gap-1.5 rounded-full px-3 py-2 text-left hover:bg-ink/5 lg:flex"
            aria-label="Change delivery address"
          >
            <span aria-hidden>📍</span>
            <span className="min-w-0 leading-tight">
              <span className="block text-[11px] font-bold uppercase tracking-wide text-ink/50">Deliver to</span>
              <span className="block max-w-40 truncate text-sm font-bold">{deliverLabel}</span>
            </span>
            <span aria-hidden className="text-ink/40">▾</span>
          </button>
          )}

          {/* Owner: NO top nav at any width — left sidebar/aside is the
              only nav. Not rendered at all: a `hidden` class here was
              overridden by `sm:flex` in Tailwind's cascade, which is
              why the pill links reappeared on desktop (Amit, 2026-12-22). */}
          {!isOwner && (
            <nav className="ml-auto hidden items-center gap-1 sm:flex" aria-label="Main">
              <Link href="/menu" className={linkClass("/menu")}>Menu</Link>
              <Link href="/orders" className={linkClass("/orders")}>My orders</Link>
              <Link href="/about" className={`${linkClass("/about")} hidden lg:block`}>About</Link>
            </nav>
          )}

          {isOwner ? null : (
          <button
            type="button"
            onClick={openCart}
            aria-label={`Open cart, ${mounted ? totalItems : 0} items`}
            className="relative ml-auto grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-ink text-base text-cream transition hover:bg-coal min-[390px]:h-10 min-[390px]:w-10 min-[430px]:h-11 min-[430px]:w-11 min-[430px]:text-lg sm:ml-2"
          >
            🛒
            {mounted && totalItems > 0 && (
              <span className="absolute -right-1 -top-1 grid h-6 min-w-6 place-items-center rounded-full bg-flame px-1 text-xs font-extrabold text-white ring-2 ring-cream">
                {totalItems}
              </span>
            )}
          </button>
          )}

          {(!mounted || loading) && (
            <span
              aria-hidden
              className="invisible shrink-0 rounded-full bg-flame px-2.5 py-2 text-sm font-bold text-white min-[390px]:px-3.5 min-[430px]:px-4 min-[430px]:py-2.5 min-[430px]:text-base"
            >
              Login
            </span>
          )}
          {mounted && !loading && !customer && (
            <Link
              href="/auth"
              className="shrink-0 rounded-full bg-flame px-2.5 py-2 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(240,78,18,0.9)] hover:bg-flame-dark min-[390px]:px-3.5 min-[430px]:px-4 min-[430px]:py-2.5 min-[430px]:text-base"
            >
              Login
            </Link>
          )}
        </div>
      </header>

      {/* Left aside drawer */}
      {asideOpen && (
        <div className={`fixed inset-0 z-[75] ${isOwner ? "lg:hidden" : ""}`}>
          <button aria-label="Close profile panel" onClick={() => setAsideOpen(false)} className="absolute inset-0 bg-ink/60 backdrop-blur-sm" />
          <aside aria-label="Your profile" className="animate-slide-left absolute left-0 top-0 h-full w-[88vw] max-w-sm shadow-2xl">
            <button
              onClick={() => setAsideOpen(false)}
              aria-label="Close profile panel"
              className="absolute right-3 top-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-white/10 text-cream hover:bg-white/20"
            >
              ✕
            </button>
            <ProfileAside onNavigate={() => setAsideOpen(false)} />
          </aside>
        </div>
      )}

      {!isOwner && (
      <AddressMapPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSaved={() => refreshCustomer()}
      />
      )}
    </>
  );
}
