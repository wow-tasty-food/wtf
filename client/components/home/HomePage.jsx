"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import MenuSection from "@/components/menu/MenuSection";
import { useDiscount, useShopHours } from "@/lib/useOpenNow";
import { discountedPrice } from "@/lib/format";

const marqueeItems = (percent) => [
  "Everything ₹100 or less",
  "Free delivery within 1.5 km",
  "Cash on delivery",
  `Steam momo ₹${discountedPrice(50, percent)}`,
  `Chicken roll ₹${discountedPrice(60, percent)}`,
  `Cold coffee ₹${discountedPrice(50, percent)}`,
  "__HOURS__",
];

// A marquee loop translates the track by -50%, so the track must be two
// identical halves AND each half must be wider than the screen — otherwise
// a blank gap scrolls in from the right before the loop restarts. Duration
// is set from the measured half-width so every marquee moves at the same
// px/second no matter how short/long its text is (a fixed duration made
// the short discount text crawl at half the speed of the offer marquee).
const MARQUEE_SPEED_PX_PER_SEC = 80;

function useMarqueeTrack(deps) {
  const ref = useRef(null);
  useEffect(() => {
    const track = ref.current;
    if (!track) return undefined;
    const fit = () => {
      const half = track.scrollWidth / 2;
      if (half > 0) {
        track.style.animationDuration = `${half / MARQUEE_SPEED_PX_PER_SEC}s`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(track);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

export default function HomePage() {
  const { open, openLabel, closeLabel, rangeLabel } = useShopHours();
  const { percent, purpose } = useDiscount();
  const marquee = marqueeItems(percent);
  const discountText = percent > 0
    ? `🎉 ${percent}% OFF${purpose ? ` — ${purpose}` : ""} 🎉`
    : "";
  const offerTrackRef = useMarqueeTrack([percent, rangeLabel]);
  const discountTrackRef = useMarqueeTrack([discountText]);

  return (
    <>
      {/* Offer marquee */}
      <div className="overflow-hidden bg-ink py-2 text-cream" aria-hidden>
        <div ref={offerTrackRef} className="animate-marquee flex w-max gap-8 pr-8 font-display text-sm font-bold uppercase tracking-wide">
          {[...marquee, ...marquee, ...marquee, ...marquee].map((text, i) => (
            <span key={i} className="flex items-center gap-8">
              {text === "__HOURS__" ? `Open ${rangeLabel}` : text} <span className="text-amber-glow">✦</span>
            </span>
          ))}
        </div>
      </div>

      {/* Discount marquee — only while a discount is live */}
      {percent > 0 && (
        <div className="overflow-hidden bg-flame py-2 text-white" aria-label={discountText}>
          <div ref={discountTrackRef} className="animate-marquee flex w-max gap-8 pr-8 font-display text-sm font-bold uppercase tracking-wide" aria-hidden>
            {/* 24 copies: each loop half stays wider than wide desktop
                screens even with short text like "🎉 20% OFF 🎉" */}
            {Array.from({ length: 24 }, (_, i) => (
              <span key={i} className="flex items-center gap-8">
                {discountText} <span>✦</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Hero */}
      <section className="relative overflow-hidden bg-ink text-cream">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-flame/30 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-32 left-1/3 h-80 w-80 rounded-full bg-amber-glow/20 blur-3xl"
          aria-hidden
        />
        <div className="relative mx-auto grid grid-cols-1 max-w-7xl items-center gap-8 px-4 py-12 sm:py-16 lg:grid-cols-[1.15fr_1fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-3.5 py-1.5 text-sm font-bold">
              <span className={`h-2 w-2 rounded-full ${open ? "bg-leaf" : "bg-red-500"}`} />
              {open ? `Open now · ordering till ${closeLabel}` : `Closed · opens ${openLabel}`}
            </p>
            <h1 className="mt-5 font-display text-[clamp(2.5rem,13vw,3rem)] font-extrabold leading-[0.95] tracking-tight sm:text-7xl">
              Big flavour.
              <span className="block text-transparent bg-clip-text bg-gradient-to-r from-amber-glow to-flame">
                Small prices.
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-cream/75">
              Kolkata-style rolls, juicy momo, wok noodles and cold coffee —
              every single item on the menu is ₹100 or less. No drama, just tasty.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a
                href="#menu"
                className="rounded-full bg-flame px-6 py-3.5 font-display text-base font-extrabold text-white shadow-[0_14px_28px_-10px_rgba(240,78,18,0.9)] transition hover:bg-flame-dark active:scale-95 min-[390px]:px-7 min-[390px]:text-lg"
              >
                Order now ↓
              </a>
              <Link
                href="/orders"
                className="rounded-full border-2 border-white/25 px-6 py-3.5 font-display text-base font-bold transition hover:border-amber-glow hover:text-amber-glow min-[390px]:px-7 min-[390px]:text-lg"
              >
                Track my order
              </Link>
            </div>
            <dl className="mt-9 flex flex-wrap gap-x-6 gap-y-3 sm:gap-x-8">
              {[
                ["19", "items, all ≤ ₹100"],
                ["1.5 km", "free delivery"],
                ["11–10", "open every day"],
              ].map(([value, label]) => (
                <div key={label}>
                  <dt className="sr-only">{label}</dt>
                  <dd className="font-display text-2xl font-extrabold text-amber-glow">{value}</dd>
                  <dd className="text-sm text-cream/60">{label}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="relative mx-auto hidden w-full max-w-md lg:block" aria-hidden>
            <div className="grid grid-cols-2 gap-4">
              {[
                ["🥟", "Steam Momo", 50, "from-rose-500 to-orange-400"],
                ["🌯", "Chicken Roll", 60, "from-red-600 to-orange-400"],
                ["🍜", "Egg Chicken Noodles", 100, "from-orange-600 to-amber-400"],
                ["☕", "Cold Coffee", 50, "from-amber-700 to-yellow-500"],
              ].map(([emoji, name, price, gradient], i) => (
                <div
                  key={name}
                  className={`rounded-3xl bg-gradient-to-br ${gradient} p-5 shadow-2xl ${i % 2 ? "translate-y-6" : ""}`}
                >
                  <span className="text-6xl drop-shadow-lg">{emoji}</span>
                  <p className="mt-3 font-display font-extrabold leading-tight">{name}</p>
                  <p className="font-bold text-white/85">
                    ₹{discountedPrice(price, percent)}
                    {percent > 0 && (
                      <> <s className="text-white/60">₹{price}</s>{" "}
                      <span className="text-green-200">{percent}% off</span></>
                    )}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Menu */}
      <section id="menu" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-10">
        <div className="mb-6">
          <h2 className="font-display text-3xl font-extrabold sm:text-4xl">
            What are you craving? 😋
          </h2>
          <p className="mt-1.5 text-ink/60">
            Swipe the categories, tap one, and its items appear right below.
          </p>
        </div>
        <MenuSection />
      </section>
    </>
  );
}
