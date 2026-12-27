"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { ownerAPI } from "@/lib/axios";
import { formatDateTime } from "@/lib/format";
import OwnerShell from "@/components/owner/OwnerShell";
import NotificationSettingsSection from "@/components/owner/NotificationSettingsSection";
import DiscountSettingsSection from "@/components/owner/DiscountSettingsSection";
import Spinner from "@/components/ui/Spinner";
import ErrorText from "@/components/ui/ErrorText";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";

const hourLabel = (h) => {
  const hour = Number(h);
  if (hour === 0) return "12 AM (midnight)";
  if (hour === 12) return "12 PM (noon)";
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
};

/**
 * Shop pin map: centre pin, drag the map under it. Standalone on
 * purpose — AddressMapPicker saves customer addresses through the
 * profile API, so it can't be reused for the shop location.
 */
function ShopPinMap({ lat, lng, onChange }) {
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Build the Leaflet map once (dynamic import: Leaflet needs window).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const L = (await import("leaflet")).default;
        if (cancelled || !mapEl.current || mapRef.current) return;
        const startLat = Number.isFinite(Number(lat)) ? Number(lat) : 22.5726;
        const startLng = Number.isFinite(Number(lng)) ? Number(lng) : 88.3639;
        const map = L.map(mapEl.current, { zoomControl: true }).setView([startLat, startLng], 16);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        })
          .on("tileerror", () => setMapFailed(true))
          .addTo(map);
        map.on("moveend", () => {
          const c = map.getCenter();
          onChangeRef.current(Number(c.lat.toFixed(6)), Number(c.lng.toFixed(6)));
        });
        mapRef.current = map;
        setMapReady(true);
        setTimeout(() => map.invalidateSize(), 60);
      } catch {
        setMapFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        setMapReady(false);
      }
    };
    // Initial pin only — later moves sync through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the map centred when lat/lng change from the inputs or GPS.
  useEffect(() => {
    const map = mapRef.current;
    const [nextLat, nextLng] = [Number(lat), Number(lng)];
    if (!map || !Number.isFinite(nextLat) || !Number.isFinite(nextLng)) return;
    const c = map.getCenter();
    if (Math.abs(c.lat - nextLat) > 1e-6 || Math.abs(c.lng - nextLng) > 1e-6) {
      map.setView([nextLat, nextLng], Math.max(map.getZoom(), 16));
    }
  }, [lat, lng]);

  return (
    <div className="relative overflow-hidden rounded-3xl border-2 border-ink/15">
      <div
        ref={mapEl}
        className="h-64 w-full bg-orange-100 sm:h-72"
        aria-label="Map — move it so the pin sits on your restaurant"
      />
      <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
        <span className="-translate-y-3 text-4xl drop-shadow-[0_6px_6px_rgba(0,0,0,0.35)]">📍</span>
      </div>
      {(!mapReady || mapFailed) && (
        <p className="absolute left-3 top-3 z-[500] max-w-[70%] rounded-xl bg-paper/95 px-3 py-2 text-xs font-medium text-ink/70 shadow">
          {mapFailed
            ? "Map tiles couldn't load — type the latitude/longitude below instead."
            : "Loading map…"}
        </p>
      )}
    </div>
  );
}

export default function OwnerSettingsPage() {
  const [form, setForm] = useState(null);
  const [updatedAt, setUpdatedAt] = useState("");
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
        const s = data.settings || {};
        setForm({
          shopName: s.shopName || "",
          address: s.address || "",
          lat: s.lat ?? "",
          lng: s.lng ?? "",
          isOpen: !!s.isOpen,
          openHour: s.openHour ?? 11,
          closeHour: s.closeHour ?? 22,
        });
        setUpdatedAt(s.updatedAt || "");
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Could not load shop settings.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setField = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }));

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError("Location isn't available in this browser — move the pin or type the coordinates.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        setForm((f) => ({
          ...f,
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        })),
      () => setError("Couldn't get your location. Move the pin on the map instead."),
      { timeout: 8000 }
    );
  };

  const save = async (e) => {
    e.preventDefault();
    const lat = Number(form.lat);
    const lng = Number(form.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      return setError("Latitude must be between -90 and 90.");
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      return setError("Longitude must be between -180 and 180.");
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data } = await ownerAPI.updateSettings({
        shopName: form.shopName.trim(),
        address: form.address.trim(),
        lat,
        lng,
        isOpen: form.isOpen,
        openHour: Number(form.openHour),
        closeHour: Number(form.closeHour),
      });
      const s = data.settings;
      if (s) {
        setForm({
          shopName: s.shopName || "",
          address: s.address || "",
          lat: s.lat ?? lat,
          lng: s.lng ?? lng,
          isOpen: !!s.isOpen,
          openHour: s.openHour ?? form.openHour,
          closeHour: s.closeHour ?? form.closeHour,
        });
        setUpdatedAt(s.updatedAt || "");
      }
      setNotice("Settings saved ✓");
    } catch (err) {
      setError(err.errors?.[0]?.message || err.message || "Could not save settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <OwnerShell
      title="Settings ⚙️"
      subtitle="Restaurant name, official address, location pin, hours, open/closed, notifications and discount."
    >
      <div className="mt-5"><ErrorText>{error}</ErrorText></div>

      {loading ? (
        <Spinner label="Loading shop settings…" />
      ) : !form ? (
        <p className="mt-4 text-ink/60">Settings couldn&apos;t be loaded — try refreshing.</p>
      ) : (
        <form onSubmit={save} className="mt-5 max-w-2xl space-y-6">
          {/* Open / closed */}
          <section
            aria-label="Shop status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-ink p-5 text-cream"
          >
            <div>
              <p className="font-display text-lg font-bold">
                {form.isOpen ? "🟢 Shop is open" : "🔴 Shop is closed"}
              </p>
              <p className="text-sm text-cream/65">
                {form.isOpen
                  ? "Customers can place orders (within opening hours)."
                  : "Customers can't place orders while closed."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.isOpen}
              aria-label="Shop open"
              onClick={() => setForm((f) => ({ ...f, isOpen: !f.isOpen }))}
              className={`relative h-8 w-14 shrink-0 rounded-full transition ${
                form.isOpen ? "bg-leaf" : "bg-white/25"
              }`}
            >
              <span
                className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${
                  form.isOpen ? "left-[26px]" : "left-1"
                }`}
              />
            </button>
          </section>

          <NotificationSettingsSection />

          <DiscountSettingsSection />

          {/* Identity + hours */}
          <section aria-label="Shop details" className="space-y-4 rounded-3xl border border-ink/10 bg-paper p-5">
            <Input label="Shop name" value={form.shopName} onChange={setField("shopName")} required />
            <div className="space-y-1">
              <label htmlFor="owner-shop-address" className="block text-sm font-semibold">
                Restaurant address
              </label>
              <textarea
                id="owner-shop-address"
                rows={2}
                placeholder="Street, area, Kolkata, PIN"
                value={form.address}
                onChange={setField("address")}
                className="w-full rounded-xl border-2 border-ink/15 bg-paper px-3.5 py-2.5 outline-none transition focus:border-flame"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                ["openHour", "Opens at"],
                ["closeHour", "Closes at"],
              ].map(([name, label]) => (
                <div key={name} className="space-y-1">
                  <label htmlFor={`owner-${name}`} className="block text-sm font-semibold">
                    {label}
                  </label>
                  <select
                    id={`owner-${name}`}
                    value={form[name]}
                    onChange={setField(name)}
                    className="w-full rounded-xl border-2 border-ink/15 bg-paper px-3.5 py-2.5 outline-none transition focus:border-flame"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </section>

          {/* Location pin */}
          <section aria-label="Shop location" className="space-y-3 rounded-3xl border border-ink/10 bg-paper p-5">
            <div>
              <h2 className="font-display text-lg font-bold">📍 Restaurant location pin</h2>
              <p className="mt-0.5 text-sm text-ink/60">
                Delivery fees are measured from this pin — free within 1.5 km,
                ₹16 per km beyond that. Move the map so the pin sits on your shop.
              </p>
            </div>
            <ShopPinMap
              lat={form.lat}
              lng={form.lng}
              onChange={(lat, lng) => setForm((f) => ({ ...f, lat, lng }))}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Latitude"
                type="number"
                step="any"
                inputMode="decimal"
                value={form.lat}
                onChange={setField("lat")}
                required
              />
              <Input
                label="Longitude"
                type="number"
                step="any"
                inputMode="decimal"
                value={form.lng}
                onChange={setField("lng")}
                required
              />
            </div>
            <Button variant="outline" onClick={useCurrentLocation}>
              ◎ Use my current location
            </Button>
          </section>

          {notice && (
            <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">
              {notice}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" loading={saving} className="px-8 py-3">
              Save settings
            </Button>
            {updatedAt && (
              <p className="text-sm text-ink/50">Last updated {formatDateTime(updatedAt)}</p>
            )}
          </div>
        </form>
      )}
    </OwnerShell>
  );
}
