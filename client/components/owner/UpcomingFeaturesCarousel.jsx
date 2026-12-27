"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const SLIDES = [
  {
    icon: "👥",
    title: "Customers",
    text: "Your regulars, their order history and contact details in one place.",
    gradient: "from-[#7c2d12] via-flame to-[#ff7a1a]",
  },
  {
    icon: "🔔",
    title: "Notifications",
    text: "Cancellations and low-stock alerts in the Notification tab — never miss a beat.",
    gradient: "from-ink via-coal to-flame-dark",
  },
  {
    icon: "🎟️",
    title: "Offers & coupons",
    text: "Run discounts your way — first-order treats, combo deals and more.",
    gradient: "from-[#b45309] via-amber-glow to-flame",
  },
  {
    icon: "📦",
    title: "Low-stock alerts",
    text: "Get warned before you run out of chicken, momos or coffee mid-rush.",
    gradient: "from-leaf via-[#22c55e] to-amber-glow",
  },
];

/**
 * Coming-soon poster carousel for the owner dashboard top-right
 * (Amit, 2026-12-22). Purely a poster — no working buttons, every
 * slide is marked "Coming soon". Auto-rotates, pauses on hover/focus,
 * swipeable, and stays still for reduced-motion users.
 */
export default function UpcomingFeaturesCarousel() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchX = useRef(null);

  const go = useCallback((i) => {
    setIndex(((i % SLIDES.length) + SLIDES.length) % SLIDES.length);
  }, []);

  useEffect(() => {
    if (paused) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const t = setInterval(() => setIndex((i) => (i + 1) % SLIDES.length), 4000);
    return () => clearInterval(t);
  }, [paused]);

  const slide = SLIDES[index];

  return (
    <section
      aria-label="Upcoming features"
      aria-roledescription="carousel"
      className="relative overflow-hidden rounded-3xl text-white shadow-[0_18px_40px_-20px_rgba(240,78,18,0.8)]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={(e) => {
        touchX.current = e.touches[0].clientX;
      }}
      onTouchEnd={(e) => {
        if (touchX.current == null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        if (Math.abs(dx) > 40) go(index + (dx < 0 ? 1 : -1));
        touchX.current = null;
      }}
    >
      <div
        key={slide.title}
        className={`animate-pop bg-gradient-to-br ${slide.gradient} flex min-h-44 flex-col justify-between p-5 sm:p-6`}
        aria-live="polite"
      >
        <div className="flex items-start justify-between gap-3">
          <span className="text-5xl drop-shadow" aria-hidden>
            {slide.icon}
          </span>
          <span className="rounded-full bg-ink/35 px-3 py-1 text-xs font-extrabold uppercase tracking-wider">
            Coming soon
          </span>
        </div>
        <div className="mt-4">
          <h2 className="font-display text-2xl font-extrabold sm:text-3xl">{slide.title}</h2>
          <p className="mt-1 max-w-md text-sm font-medium text-white/90 sm:text-base">{slide.text}</p>
        </div>
      </div>

      <div className="absolute bottom-4 right-5 flex items-center gap-1.5">
        {SLIDES.map((s, i) => (
          <button
            key={s.title}
            type="button"
            onClick={() => go(i)}
            aria-label={`Show ${s.title}`}
            aria-current={i === index ? "true" : undefined}
            className={`h-2.5 rounded-full transition-all ${
              i === index ? "w-7 bg-white" : "w-2.5 bg-white/45 hover:bg-white/75"
            }`}
          />
        ))}
      </div>
    </section>
  );
}
