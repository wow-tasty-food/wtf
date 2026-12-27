"use client";

import { useEffect, useState } from "react";
import { ownerAPI } from "@/lib/axios";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";

const CHIPS = [0, 10, 20, 30, 50];

/**
 * Settings → Discount: owner sets one shop-wide % (0–90, 0 = off)
 * plus a purpose label (required while discount is on — the home
 * marquee shows "🎉 X% OFF — purpose"). Customers see Flipkart-style
 * prices and a scrolling marquee on the home page. The server
 * recomputes every order from this setting — delivery fee is
 * never discounted, custom orders are unchanged.
 */
export default function DiscountSettingsSection() {
  const [percent, setPercent] = useState(0);
  const [purpose, setPurpose] = useState("");
  const [saved, setSaved] = useState(null); // { percent, purpose } live on server
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    ownerAPI
      .getSettings()
      .then(({ data }) => {
        if (cancelled) return;
        const live = {
          percent: data.settings?.discountPercent ?? 0,
          purpose: data.settings?.discountPurpose || "",
        };
        setSaved(live);
        setPercent(live.percent);
        setPurpose(live.purpose);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Could not load discount settings.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dirty =
    saved && (percent !== saved.percent || purpose.trim() !== saved.purpose);
  const purposeMissing = percent > 0 && !purpose.trim();
  const status = loading
    ? "Loading…"
    : dirty
      ? "Unsaved changes"
      : saved?.percent > 0
        ? saved.purpose
          ? `🟢 Live — ${saved.percent}% off (${saved.purpose})`
          : `⚠️ Live — ${saved.percent}% off, purpose missing — add it and save`
        : "Off — normal prices";

  const save = async (nextPercent, nextPurpose) => {
    if (nextPercent > 0 && !nextPurpose.trim()) {
      setError("Add a discount purpose (e.g. New year) — it shows in the home banner.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data } = await ownerAPI.updateSettings({
        discountPercent: nextPercent,
        discountPurpose: nextPurpose.trim(),
      });
      const live = {
        percent: data.settings?.discountPercent ?? nextPercent,
        purpose: data.settings?.discountPurpose || "",
      };
      setSaved(live);
      setPercent(live.percent);
      setPurpose(live.purpose);
      setNotice(
        live.percent > 0
          ? `Discount saved ✓ Customers now see ${live.percent}% off.`
          : "Discount turned off ✓ Normal prices again."
      );
    } catch (err) {
      setError(err.errors?.[0]?.message || err.message || "Could not save discount.");
    } finally {
      setSaving(false);
    }
  };

  const clampPercent = (value) => {
    const n = Math.round(Number(value));
    setPercent(Number.isFinite(n) ? Math.min(90, Math.max(0, n)) : 0);
  };

  return (
    <section
      aria-label="Discount"
      className="space-y-4 rounded-3xl border border-ink/10 bg-paper p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">🏷️ Discount</h2>
          <p className="mt-0.5 text-sm text-ink/60">
            One discount for every item. Customers see the cut price with
            the old price struck through, plus a scrolling banner on the
            home page. Delivery fee stays full.
          </p>
        </div>
        <span
          role="status"
          className={`rounded-full px-3 py-1 text-sm font-bold ${
            dirty ? "bg-amber-100 text-amber-800" : "bg-ink/5 text-ink/65"
          }`}
        >
          {status}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="range"
          min={0}
          max={90}
          step={1}
          value={percent}
          disabled={loading || saving}
          onChange={(e) => clampPercent(e.target.value)}
          aria-label="Discount percentage"
          className="min-w-40 flex-1 accent-flame"
        />
        <label className="flex items-center gap-1 font-display text-lg font-extrabold">
          <input
            type="number"
            min={0}
            max={90}
            step={1}
            inputMode="numeric"
            value={percent}
            disabled={loading || saving}
            onChange={(e) => clampPercent(e.target.value)}
            aria-label="Discount percentage value"
            className="w-20 rounded-xl border-2 border-ink/15 bg-paper px-3 py-2 text-center outline-none transition focus:border-flame"
          />
          % off
        </label>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick discount">
        {CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={loading || saving}
            onClick={() => setPercent(chip)}
            aria-pressed={percent === chip}
            className={`rounded-full border-2 px-3 py-1 text-sm font-semibold transition ${
              percent === chip
                ? "border-flame bg-flame text-white"
                : "border-ink/15 bg-paper hover:border-flame"
            }`}
          >
            {chip === 0 ? "Off" : `${chip}%`}
          </button>
        ))}
      </div>

      <Input
        label="Purpose (required when discount is on)"
        value={purpose}
        error={
          purposeMissing
            ? "Purpose is required — customers see it in the banner, e.g. “🎉 20% OFF — New year”."
            : ""
        }
        maxLength={60}
        disabled={loading || saving}
        onChange={(e) => setPurpose(e.target.value)}
        onKeyDown={(e) => {
          // Inside the big settings <form>: Enter saves the discount,
          // not the whole shop form.
          if (e.key === "Enter") {
            e.preventDefault();
            if (dirty && !saving) save(percent, purpose);
          }
        }}
        placeholder="New year"
      />

      <p className="rounded-xl bg-orange-50 px-3 py-2 text-sm font-medium text-ink/70">
        Customers see:{" "}
        {percent > 0 ? (
          <>
            🎉 {percent}% OFF{purpose.trim() ? ` — ${purpose.trim()}` : ""} · e.g.{" "}
            <b>₹{Math.round(100 * (100 - percent) / 100)}</b>{" "}
            <s className="text-ink/45">₹100</s>{" "}
            <span className="font-bold text-leaf">{percent}% off</span>
          </>
        ) : (
          "normal prices, no banner"
        )}
      </p>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <Button
          onClick={() => save(percent, purpose)}
          loading={saving}
          disabled={loading || !dirty || purposeMissing}
          className="px-6 py-2.5"
        >
          Save discount
        </Button>
        {(saved?.percent > 0 || percent > 0) && (
          <Button
            variant="outline"
            onClick={() => save(0, "")}
            disabled={loading || saving}
            className="px-6 py-2.5"
          >
            Turn off
          </Button>
        )}
      </div>
    </section>
  );
}
