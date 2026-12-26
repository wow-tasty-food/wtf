"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { menuAPI } from "@/lib/axios";
import { categoryMeta } from "@/lib/format";
import { useShopHours } from "@/lib/useOpenNow";
import MenuCategory from "./MenuCategory";
import Spinner from "@/components/ui/Spinner";
import ErrorText from "@/components/ui/ErrorText";
import Button from "@/components/ui/Button";

const ALL = "All";

/**
 * Swipeable single-line category rail of small rounded bordered boxes.
 * Tapping a box shows that category's items beneath; "All" shows everything.
 */
export default function MenuSection() {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(ALL);
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const { open, rangeLabel } = useShopHours();
  const railRef = useRef(null);

  const load = async () => {
    setError("");
    try {
      const { data } = await menuAPI.getMenu();
      setCategories(data.categories || []);
    } catch (err) {
      setError(err.message || "Could not load the menu. Is the server running?");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    menuAPI
      .getMenu()
      .then(({ data }) => {
        if (!cancelled) setCategories(data.categories || []);
      })
      .catch((err) => {
        if (!cancelled)
          setError(err.message || "Could not load the menu. Is the server running?");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const railItems = useMemo(
    () => [{ name: ALL, emoji: "🍽️" }, ...categories.map((c) => ({ name: c.name, emoji: categoryMeta(c.name).emoji }))],
    [categories]
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categories
      .filter((c) => selected === ALL || c.name === selected)
      .map((c) => ({
        ...c,
        items: c.items.filter(
          (i) =>
            (!vegOnly || i.isVeg) &&
            (!q || i.name.toLowerCase().includes(q) || (i.description || "").toLowerCase().includes(q))
        ),
      }))
      .filter((c) => c.items.length > 0);
  }, [categories, selected, query, vegOnly]);

  const pick = (name, el) => {
    setSelected(name);
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };

  // Mouse drag-to-swipe on desktop (touch already swipes natively).
  const drag = useRef(null);
  const onPointerDown = (e) => {
    drag.current = { x: e.clientX, left: railRef.current.scrollLeft, moved: false };
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    if (Math.abs(dx) > 4) drag.current.moved = true;
    railRef.current.scrollLeft = drag.current.left - dx;
  };
  const endDrag = () => setTimeout(() => (drag.current = null), 0);

  if (loading) return <Spinner label="Loading the menu…" />;
  if (error)
    return (
      <div className="space-y-4">
        <ErrorText>{error}</ErrorText>
        <Button onClick={() => { setLoading(true); load(); }}>Try again</Button>
      </div>
    );

  return (
    <div>
      {!open && (
        <p role="status" className="mb-4 rounded-2xl bg-ink px-4 py-3 text-center font-semibold text-cream">
          🌙 We&apos;re closed right now — ordering runs {rangeLabel}. Browse the menu meanwhile!
        </p>
      )}

      {/* Search + veg toggle */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">Search the menu</span>
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" aria-hidden>🔍</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search momo, rolls, cold coffee…"
            className="w-full rounded-full border-2 border-ink/15 bg-paper py-2.5 pl-11 pr-4 outline-none transition focus:border-flame"
          />
        </label>
        <button
          type="button"
          aria-pressed={vegOnly}
          onClick={() => setVegOnly((v) => !v)}
          className={`inline-flex items-center gap-2 rounded-full border-2 px-4 py-2.5 font-semibold transition ${
            vegOnly ? "border-leaf bg-leaf text-white" : "border-ink/15 bg-paper hover:border-leaf"
          }`}
        >
          <span className={`grid h-4 w-4 place-items-center rounded-[4px] border-2 ${vegOnly ? "border-white" : "border-leaf"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${vegOnly ? "bg-white" : "bg-leaf"}`} />
          </span>
          Veg only
        </button>
      </div>

      {/* Swipeable category rail */}
      <div className="sticky top-16 z-30 -mx-4 bg-cream/90 px-4 py-3 backdrop-blur sm:top-[72px]">
        <div
          ref={railRef}
          role="tablist"
          aria-label="Menu categories"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
          className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1"
        >
          {railItems.map(({ name, emoji }) => {
            const active = selected === name;
            return (
              <button
                key={name}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={(e) => {
                  if (drag.current?.moved) return;
                  pick(name, e.currentTarget);
                }}
                className={`flex w-[84px] shrink-0 snap-start flex-col items-center gap-1.5 rounded-2xl border-2 px-2 py-3 transition active:scale-95 ${
                  active
                    ? "border-flame bg-flame text-white shadow-[0_10px_22px_-10px_rgba(240,78,18,0.8)]"
                    : "border-ink/15 bg-paper hover:border-flame"
                }`}
              >
                <span className="text-3xl leading-none" aria-hidden>{emoji}</span>
                <span className="text-center text-[13px] font-bold leading-tight">{name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Items beneath the rail */}
      <div className="mt-6 space-y-10">
        {visible.map((category) => (
          <MenuCategory key={category.name} category={category} orderingOpen={open} />
        ))}
        {visible.length === 0 && (
          <div className="rounded-3xl border-2 border-dashed border-ink/20 bg-paper px-6 py-14 text-center">
            <p className="text-4xl" aria-hidden>🍽️</p>
            <p className="mt-3 font-display text-xl font-bold">Nothing matches that craving</p>
            <p className="mt-1 text-ink/60">Try another search, or turn off Veg only.</p>
            <Button
              className="mt-5"
              variant="outline"
              onClick={() => {
                setQuery("");
                setVegOnly(false);
                setSelected(ALL);
              }}
            >
              Show everything
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
