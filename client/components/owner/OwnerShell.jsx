"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useMounted } from "@/lib/useMounted";
import Spinner from "@/components/ui/Spinner";
import Button from "@/components/ui/Button";
import { useOwnerNotifications } from "@/components/owner/OwnerNotificationsProvider";
import { InstallAppMenuItem } from "@/components/pwa/InstallApp";

const NAV = [
  { href: "/owner", label: "Dashboard", icon: "📊", exact: true },
  { href: "/owner/orders", label: "Orders", icon: "🧾" },
  // No "Custom Orders" nav tab: the "+ Custom order" button below is
  // the single custom-order entry (Amit, 2026-12-27 — two was a duplicate).
  { href: "/owner/history", label: "History", icon: "🕘" },
  { href: "/owner/expenses", label: "Expenses", icon: "💸" },
  { href: "/owner/revenue", label: "Revenue", icon: "📈" },
  { href: "/owner/menu", label: "Menu", icon: "🍽️" },
  // Notification tab replaces the bell icon (Amit, 2026-12-27);
  // badge = unread recent orders.
  { href: "/owner/notifications", label: "Notification", icon: "🔔", badge: true },
  { href: "/owner/settings", label: "Settings", icon: "⚙️" },
];

/**
 * Owner area shell: left aside only — sticky sidebar on desktop,
 * slide-in drawer on small screens (no top nav, Amit 2026-12-22).
 * Same customer OTP session as the shop — no separate owner login.
 * The server enforces isOwner on every /api/owner/* call; this guard
 * only decides what to render.
 */
export default function OwnerShell({ title, subtitle, actions, children }) {
  const pathname = usePathname();
  const { customer, loading, logout } = useAuth();
  const router = useRouter();
  // Gate on mounted so the hydration render (spinner) matches the
  // server HTML even if the auth provider resolved first.
  const mounted = useMounted();
  const { unreadCount } = useOwnerNotifications();

  if (!mounted || loading) return <Spinner label="Checking your session…" />;

  if (!customer) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <p className="text-6xl" aria-hidden>🔐</p>
        <h1 className="mt-4 font-display text-3xl font-extrabold">Owner login</h1>
        <p className="mt-2 text-ink/65">
          Log in with your usual email OTP — the owner dashboard opens
          automatically for the shop owner account.
        </p>
        <Link href="/auth">
          <Button className="mt-6 px-8 py-3.5">Login / Sign up</Button>
        </Link>
      </div>
    );
  }

  if (!customer.isOwner) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <p className="text-6xl" aria-hidden>🧑‍🍳</p>
        <h1 className="mt-4 font-display text-3xl font-extrabold">Owner only</h1>
        <p className="mt-2 text-ink/65">
          This area is for the WTF shop owner. You&apos;re logged in as{" "}
          {customer.email}, which isn&apos;t the owner account.
        </p>
        <Link href="/menu">
          <Button className="mt-6 px-8 py-3.5">Back to the menu</Button>
        </Link>
      </div>
    );
  }

  const isActive = (item) =>
    item.exact ? pathname === item.href : pathname.startsWith(item.href);

  return (
    <div className="mx-auto flex max-w-7xl items-start lg:gap-6 lg:px-4">
      {/* Desktop aside */}
      <aside
        aria-label="Owner"
        className="sticky top-[88px] my-6 hidden w-60 shrink-0 rounded-3xl bg-ink p-4 text-cream lg:block"
      >
        <div className="border-b border-white/10 px-2 pb-4">
          <p className="font-display text-xl font-extrabold">
            WTF <span className="text-amber-glow">Owner</span>
          </p>
          <p className="mt-0.5 truncate text-sm text-cream/60">
            {`${customer.firstName} ${customer.lastName || ""}`.trim()} · {customer.email}
          </p>
        </div>
        <nav className="mt-3 space-y-1" aria-label="Owner sections">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item) ? "page" : undefined}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-2.5 font-semibold transition ${
                isActive(item)
                  ? "bg-flame text-white"
                  : "text-cream/85 hover:bg-white/10 hover:text-cream"
              }`}
            >
              <span aria-hidden>{item.icon}</span> {item.label}
              {item.badge && unreadCount > 0 && (
                <span
                  aria-label={`${unreadCount} unread`}
                  className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-flame px-1 text-[11px] font-extrabold text-white"
                >
                  {unreadCount}
                </span>
              )}
            </Link>
          ))}
          <InstallAppMenuItem className="block w-full rounded-xl px-3 py-2.5 text-left font-semibold text-cream/85 transition hover:bg-white/10 hover:text-cream" />
        </nav>
        <Link
          href="/owner/custom-orders?new=1"
          className="mt-3 block rounded-xl bg-flame px-3 py-2.5 text-center font-bold text-white hover:bg-flame-dark"
        >
          + Custom order
        </Link>
        {/* Logout lives here on desktop — the profile aside is gone
            in desktop owner mode (Amit, 2026-12-22). */}
        <button
          type="button"
          onClick={async () => {
            await logout();
            router.push("/");
          }}
          className="mt-3 block w-full rounded-xl px-3 py-2.5 text-left font-semibold text-red-300 hover:bg-white/10"
        >
          ⎋ Logout
        </button>
      </aside>

      <div className="min-w-0 flex-1 px-4 py-6 sm:pb-8 lg:px-0 lg:py-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-extrabold sm:text-4xl">{title}</h1>
            {subtitle && <p className="mt-1.5 text-ink/60">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>

        {children}
      </div>
    </div>
  );
}
