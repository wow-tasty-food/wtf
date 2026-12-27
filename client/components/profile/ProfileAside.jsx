"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { profileAPI } from "@/lib/axios";
import AddressCard from "./AddressCard";
import AddressMapPicker from "./AddressMapPicker";
import { useShopHours } from "@/lib/useOpenNow";
import Button from "@/components/ui/Button";
import ErrorText from "@/components/ui/ErrorText";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { InstallAppMenuItem } from "@/components/pwa/InstallApp";
import { useOwnerNotifications } from "@/components/owner/OwnerNotificationsProvider";

/**
 * Left aside: customer identity, WhatsApp number and saved addresses.
 * No previous-orders list — My Orders already shows the full history
 * (Amit, 2026-12-27). Rendered persistently on account pages (desktop)
 * and inside a slide-in drawer from the navbar (all sizes).
 */
export default function ProfileAside({ onNavigate }) {
  const router = useRouter();
  const { customer, loading, logout, refreshCustomer } = useAuth();
  const [error, setError] = useState("");
  const [picker, setPicker] = useState({ open: false, address: null });
  const { open: openNow, openLabel, closeLabel } = useShopHours();
  const { unreadCount } = useOwnerNotifications();
  const confirm = useConfirm();


  if (loading) return <div className="h-full bg-ink p-5 text-cream/70">Loading profile…</div>;

  if (!customer) {
    return (
      // bg-ink: the guest drawer previously had no background, so its
      // cream text sat on the cream page. Same dark aside as logged-in.
      <div className="flex h-full flex-col bg-ink p-5 text-cream">
        <p className="text-4xl" aria-hidden>👋</p>
        <h2 className="mt-3 font-display text-2xl font-extrabold">Hungry?</h2>
        <p className="mt-1 text-cream/70">Log in to order, track deliveries and save your addresses.</p>
        <Link href="/auth" onClick={onNavigate}>
          <Button className="mt-4 w-full">Login / Sign up</Button>
        </Link>
        {/* Install is browser-level — guests can install too. */}
        <nav className="mt-6 border-t border-white/10 pt-4" aria-label="App">
          <InstallAppMenuItem className="block w-full rounded-xl px-3 py-2.5 text-left font-semibold text-cream/85 hover:bg-white/10 hover:text-cream" />
        </nav>
      </div>
    );
  }

  // Owner mode: owner system only — no addresses, WhatsApp or cart. Dashboard / Orders / History / Expenses / Revenue / Menu / Notification / Settings,
  // plus the "+ Custom order" button above as the single custom-order entry.
  if (customer.isOwner) {
    const ownerName = `${customer.firstName} ${customer.lastName || ""}`.trim();
    return (
      <div className="flex h-full flex-col overflow-y-auto bg-ink text-cream">
        <div className="border-b border-white/10 p-5">
          <div className="flex items-center gap-3">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-flame to-amber-glow font-display text-xl font-extrabold text-white">
              🧑‍🍳
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-xl font-extrabold">{ownerName || "Owner"}</h2>
              <p className="truncate text-sm text-cream/65">{customer.email}</p>
              <p className="mt-0.5 text-xs font-bold uppercase tracking-wide text-amber-glow">Restaurant owner</p>
              <p className={`mt-1 text-xs font-bold ${openNow ? "text-leaf" : "text-red-400"}`}>
                WTF — Wow Tasty Food · {openNow ? `● Open · till ${closeLabel}` : `○ Closed · opens ${openLabel}`}
              </p>
            </div>
          </div>
          <Link href="/owner/custom-orders?new=1" onClick={onNavigate}>
            <Button className="mt-4 w-full">+ Custom order</Button>
          </Link>
        </div>
        <nav className="flex-1 space-y-1 p-4" aria-label="Owner">
          {[
            ["/owner", "📊 Dashboard"],
            ["/owner/orders", "🧾 Orders"],
            ["/owner/history", "🕘 History"],
            ["/owner/expenses", "💸 Expenses"],
            ["/owner/revenue", "📈 Revenue"],
            ["/owner/menu", "🍽️ Menu"],
            // Notification tab replaces the bell icon (Amit, 2026-12-27).
            ["/owner/notifications", "🔔 Notification"],
            ["/owner/settings", "⚙️ Settings"],
          ].map(([href, label]) => (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 font-semibold text-cream/85 hover:bg-white/10 hover:text-cream"
            >
              {label}
              {href === "/owner/notifications" && unreadCount > 0 && (
                <span
                  aria-label={`${unreadCount} unread`}
                  className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-flame px-1 text-[11px] font-extrabold text-white"
                >
                  {unreadCount}
                </span>
              )}
            </Link>
          ))}
          <InstallAppMenuItem className="block w-full rounded-xl px-3 py-2.5 text-left font-semibold text-cream/85 hover:bg-white/10 hover:text-cream" />
        </nav>
        <div className="border-t border-white/10 p-4">
          <button
            type="button"
            onClick={async () => {
              await logout();
              onNavigate?.();
              router.push("/");
            }}
            className="block w-full rounded-xl px-3 py-2 text-left font-semibold text-red-300 hover:bg-white/10"
          >
            ⎋ Logout
          </button>
        </div>
      </div>
    );
  }

  const name = `${customer.firstName} ${customer.lastName || ""}`.trim();
  const initials = name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const addresses = customer.addresses || [];

  const selectAddress = async (address) => {
    if (address.isDefault) return;
    try {
      await profileAPI.setDefaultAddress(address._id);
      await refreshCustomer();
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteAddress = async (address) => {
    if (!(await confirm({ title: `Delete your ${address.label} address?`, message: "You can add it again anytime.", confirmLabel: "Yes, delete", cancelLabel: "Keep it", danger: true }))) return;
    try {
      await profileAPI.deleteAddress(address._id);
      await refreshCustomer();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-ink text-cream">
      {/* Identity */}
      <div className="border-b border-white/10 p-5">
        <div className="flex items-center gap-3">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-flame to-amber-glow font-display text-xl font-extrabold text-white">
            {initials}
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-display text-xl font-extrabold">{name}</h2>
            <p className="truncate text-sm text-cream/65">{customer.email}</p>
          </div>
        </div>
        <dl className="mt-4 space-y-1.5 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-cream/55">WhatsApp</dt>
            <dd className="font-semibold">{customer.whatsappNumber || "Not added"}</dd>
          </div>
        </dl>
        {!customer.profileComplete && (
          <Link
            href="/profile"
            onClick={onNavigate}
            className="mt-3 block rounded-xl bg-amber-glow/15 border border-amber-glow/40 px-3 py-2 text-sm font-semibold text-amber-glow"
          >
            ⚠️ Complete your profile to place orders →
          </Link>
        )}
      </div>

      {/* Addresses */}
      <section className="border-b border-white/10 p-5" aria-label="Saved addresses">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display font-bold">📍 My addresses</h3>
          <button
            type="button"
            onClick={() => setPicker({ open: true, address: null })}
            className="text-sm font-bold text-amber-glow hover:underline"
          >
            + Add new
          </button>
        </div>
        <div className="space-y-2.5">
          {addresses.map((a) => (
            <AddressCard
              key={a._id}
              address={a}
              dark
              selected={a.isDefault}
              onSelect={selectAddress}
              onEdit={(addr) => setPicker({ open: true, address: addr })}
              onDelete={deleteAddress}
            />
          ))}
          {addresses.length === 0 && (
            <button
              type="button"
              onClick={() => setPicker({ open: true, address: null })}
              className="w-full rounded-2xl border-2 border-dashed border-white/25 px-4 py-5 text-center font-semibold text-cream/75 hover:border-flame hover:text-cream"
            >
              🗺️ Add your address on the map
            </button>
          )}
        </div>
        <div className="mt-3"><ErrorText>{error}</ErrorText></div>
      </section>

      {/* Quick links */}
      <nav className="space-y-1 border-t border-white/10 p-4" aria-label="Account">
        {[
          ["/menu", "🍽️ Menu"],
          ["/orders", "📦 My orders"],
          ["/profile", "👤 Profile & settings"],
          ["/cart", "🛒 Cart"],
        ].map(([href, label]) => (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            className="block rounded-xl px-3 py-2 font-semibold text-cream/85 hover:bg-white/10 hover:text-cream"
          >
            {label}
          </Link>
        ))}
        <InstallAppMenuItem className="block w-full rounded-xl px-3 py-2 text-left font-semibold text-cream/85 hover:bg-white/10 hover:text-cream" />
        <button
          type="button"
          onClick={async () => {
            await logout();
            onNavigate?.();
            router.push("/");
          }}
          className="block w-full rounded-xl px-3 py-2 text-left font-semibold text-red-300 hover:bg-white/10"
        >
          ⎋ Logout
        </button>
      </nav>

      <AddressMapPicker
        open={picker.open}
        address={picker.address}
        onClose={() => setPicker({ open: false, address: null })}
        onSaved={() => refreshCustomer()}
      />
    </div>
  );
}
