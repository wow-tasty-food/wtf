"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { profileAPI, configAPI } from "@/lib/axios";
import { haversineKm, deliveryFeeForDistance, formatKm, formatINR, FALLBACK_SHOP } from "@/lib/format";
import { useAuth } from "@/context/AuthContext";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import ErrorText from "@/components/ui/ErrorText";

// Kolkata localities for quick pin drops / search suggestions.
const LOCALITIES = [
  { name: "Esplanade", lat: 22.5645, lng: 88.3517, pincode: "700069" },
  { name: "College Street", lat: 22.5749, lng: 88.3639, pincode: "700073" },
  { name: "Lake Market", lat: 22.5119, lng: 88.3494, pincode: "700029" },
  { name: "Jadavpur", lat: 22.4995, lng: 88.3697, pincode: "700032" },
  { name: "Salt Lake", lat: 22.5867, lng: 88.4172, pincode: "700091" },
  { name: "New Town", lat: 22.5756, lng: 88.4798, pincode: "700156" },
  { name: "Howrah", lat: 22.5958, lng: 88.2636, pincode: "711101" },
  { name: "Dum Dum", lat: 22.6213, lng: 88.4179, pincode: "700028" },
];
const KOLKATA = { lat: 22.5726, lng: 88.3639 };
const LABELS = ["Home", "Hostel", "Office", "Other"];

/**
 * Amazon-style address picker: map with a centre pin, area search,
 * current location, then label / house / landmark / area / PIN form.
 * Saves through the profile API and selects the address as default
 * when `selectOnSave` is set.
 */
export default function AddressMapPicker({ open, onClose, address = null, onSaved, selectOnSave = true }) {
  const { refreshCustomer } = useAuth();
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const [pin, setPin] = useState(KOLKATA);
  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [form, setForm] = useState({ label: "Home", house: "", line1: "", area: "", landmark: "", pincode: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [accuracy, setAccuracy] = useState(null);
  const [shop, setShop] = useState(FALLBACK_SHOP);
  const [rates, setRates] = useState({});
  const manualRef = useRef(false); // user chose a spot: late GPS must not override
  const interactedRef = useRef(false); // pin was placed (drag/search/GPS): reverse-geocode allowed
  const reverseTimer = useRef(null);
  const reverseRef = useRef(null);
  const reverseSeqRef = useRef(0); // only the latest reverse-geocode may write the form
  const autoLine1Ref = useRef("");
  const autoPinRef = useRef("");
  // Fields the user typed by hand are never overwritten by map autofill.
  const manualFieldsRef = useRef({ line1: false, area: false, pincode: false });
  const [autofillFailed, setAutofillFailed] = useState(false);
  const [updatingAddress, setUpdatingAddress] = useState(false);

  // Initialise form + pin when opened (adjust state during render,
  // per React docs, instead of an effect).
  const openKey = open ? address?._id || "new" : null;
  const [lastOpenKey, setLastOpenKey] = useState(null);
  if (openKey !== lastOpenKey) {
    setLastOpenKey(openKey);
    if (open) {
      setError("");
      setQuery("");
      setAccuracy(null);
      setAutofillFailed(false);
      if (address) {
        setForm({
          label: address.label || "Home",
          house: address.house || "",
          line1: address.line1 || "",
          area: address.area || "",
          landmark: address.landmark || "",
          pincode: address.pincode || "",
        });
        setPin(address.lat && address.lng ? { lat: address.lat, lng: address.lng } : KOLKATA);
      } else {
        setForm({ label: "Home", house: "", line1: "", area: "", landmark: "", pincode: "" });
        setPin(KOLKATA);
      }
    }
  }

  const scheduleReverse = (point) => {
    clearTimeout(reverseTimer.current);
    setUpdatingAddress(true);
    reverseTimer.current = setTimeout(() => reverseRef.current(point), 600);
  };

  const reverseGeocode = async ({ lat, lng }, retry = true) => {
    // Sequence guard: rapid drags fire overlapping requests and a slow
    // earlier response must never overwrite a newer pin's address (that
    // also desynced autoLine1Ref, freezing autofill for later drags).
    const seq = ++reverseSeqRef.current;
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&zoom=18&addressdetails=1&accept-language=en&lat=${lat}&lon=${lng}`
      );
      if (!res.ok) throw new Error(`nominatim ${res.status}`);
      const data = await res.json();
      if (seq !== reverseSeqRef.current) return; // a newer pin superseded this
      const a = data?.address || {};
      // Rural spots (e.g. Satkhira) often have no suburb/town/city in OSM —
      // fall back through village/county/district/state so the form still fills.
      const area =
        a.suburb || a.neighbourhood || a.city_district || a.town || a.city ||
        a.village || a.hamlet || a.county || a.state_district || a.state || "";
      // Most granular line available, deduped — dragging to a neighbouring
      // village/upazila must visibly change the address.
      const parts = [a.road, a.neighbourhood, a.suburb, a.hamlet, a.village, a.town, a.city, a.county, a.state_district]
        .filter(Boolean)
        .filter((p, i, arr) => arr.indexOf(p) === i);
      let line1 = parts.slice(0, 3).join(", ");
      if (!line1 && data?.display_name) {
        // Last resort: cleaned display_name (drop postcode/country tail parts).
        const cleaned = data.display_name.split(",").map((p) => p.trim()).filter(Boolean)
          .filter((p) => p !== a.postcode && p !== a.country);
        line1 = cleaned.slice(0, 3).join(", ");
      }
      const manual = manualFieldsRef.current;
      setForm((f) => ({
        ...f,
        area: manual.area ? f.area : area || f.area,
        // Clear a stale auto-filled PIN when the new locality has none;
        // a hand-typed PIN is protected.
        pincode: manual.pincode ? f.pincode : a.postcode || (f.pincode === autoPinRef.current ? "" : f.pincode),
        line1: manual.line1 ? f.line1 : line1 || f.line1,
      }));
      if (!manual.line1 && line1) autoLine1Ref.current = line1;
      if (!manual.pincode) autoPinRef.current = a.postcode || "";
      setAutofillFailed(!area && !line1);
      setUpdatingAddress(false);
    } catch {
      if (seq !== reverseSeqRef.current) return;
      // Nominatim rate-limits (429) on rapid drags — retry once, then tell
      // the user instead of silently leaving the form blank.
      if (retry) {
        clearTimeout(reverseTimer.current);
        reverseTimer.current = setTimeout(() => reverseRef.current({ lat, lng }, false), 1500);
      } else {
        setAutofillFailed(true);
        setUpdatingAddress(false);
      }
    }
  };
  // Map handlers are bound once at creation; always call the latest
  // reverseGeocode through a ref so no stale closure can bite.
  useEffect(() => { reverseRef.current = reverseGeocode; });


  // Build the Leaflet map (dynamic import: Leaflet needs window).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const L = (await import("leaflet")).default;
        if (cancelled || !mapEl.current || mapRef.current) return;
        const map = L.map(mapEl.current, { zoomControl: false }).setView([pin.lat, pin.lng], 15);
        L.control.zoom({ position: "bottomleft" }).addTo(map);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        })
          .on("tileerror", () => setMapFailed(true))
          .addTo(map);
        map.on("dragstart", () => { manualRef.current = true; interactedRef.current = true; setLocating(false); });
        map.on("moveend", () => {
          const c = map.getCenter();
          const next = { lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) };
          setPin(next);
          // Always autofill once the pin has been placed. The old
          // programmatic-move flag could stay set when an animated setView
          // fired no moveend, silently swallowing the next real drag.
          if (interactedRef.current) scheduleReverse(next);
        });
        mapRef.current = map;
        setMapReady(true);
        setTimeout(() => map.invalidateSize(), 60);
        // Modal pop animation scales the dialog; re-measure after it
        // settles or Leaflet computes a wrong size and tiles misalign.
        setTimeout(() => map.invalidateSize(), 380);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const movePin = (lat, lng, areaName, pincode, manual = true) => {
    if (manual) { manualRef.current = true; setLocating(false); }
    interactedRef.current = true;
    setPin({ lat, lng });
    mapRef.current?.setView([lat, lng], 16, { animate: true });
    // Always reverse-geocode (even for locality chips) so road/PIN refine;
    // chip line1 is marked auto-filled so the result may overwrite it.
    scheduleReverse({ lat, lng });
    setForm((f) => {
      const chipLine1 = areaName ? `${areaName}, Kolkata` : "";
      const useChip = chipLine1 && !manualFieldsRef.current.line1;
      if (useChip) autoLine1Ref.current = chipLine1;
      if (pincode && !manualFieldsRef.current.pincode) autoPinRef.current = pincode;
      return {
        ...f,
        area: manualFieldsRef.current.area ? f.area : areaName || f.area,
        pincode: manualFieldsRef.current.pincode ? f.pincode : pincode || f.pincode,
        line1: useChip ? chipLine1 : f.line1,
      };
    });
  };

  const locateMe = () => {
    if (!navigator.geolocation) {
      setLocating(false);
      setError("Location isn't available in this browser — search your area instead.");
      return;
    }
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        if (manualRef.current) return; // user already picked a different spot
        setAccuracy(Math.round(pos.coords.accuracy || 0) || null);
        movePin(Number(pos.coords.latitude.toFixed(6)), Number(pos.coords.longitude.toFixed(6)), null, null, false);
      },
      () => {
        setLocating(false);
        if (!manualRef.current)
          setError("Couldn't detect your location — search your area or move the pin instead.");
      },
      { timeout: 10000, enableHighAccuracy: true, maximumAge: 60000 }
    );
  };

  // First-time setup: auto-detect on open for a NEW address only.
  useEffect(() => {
    if (!open) return;
    autoLine1Ref.current = address?.line1 || "";
    autoPinRef.current = address?.pincode || "";
    // Only fields typed in THIS session are protected from autofill;
    // a saved address's prefilled fields still follow the pin on drag.
    manualFieldsRef.current = { line1: false, area: false, pincode: false };
    interactedRef.current = Boolean(address);
    if (address) { manualRef.current = true; return; }
    manualRef.current = false;
    const t = setTimeout(locateMe, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, address]);

  // Shop pin + rates for the distance/fee preview (server stays authoritative).
  useEffect(() => {
    if (!open) return;
    configAPI.getConfig().then(({ data }) => {
      if (data.shop?.lat && data.shop?.lng) setShop({ lat: data.shop.lat, lng: data.shop.lng });
      if (data.delivery) setRates(data.delivery);
    }).catch(() => {});
  }, [open]);

  const distanceKm = haversineKm(shop, pin);
  const feePreview = deliveryFeeForDistance(distanceKm, rates.freeRadiusKm, rates.perKmRate);

  const suggestions = LOCALITIES.filter((l) =>
    l.name.toLowerCase().includes(query.trim().toLowerCase())
  );

  const searchArea = async (e) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    const local = LOCALITIES.find((l) => l.name.toLowerCase() === q.toLowerCase());
    if (local) return movePin(local.lat, local.lng, local.name, local.pincode);
    setSearching(true);
    setError("");
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(q + ", Kolkata")}`
      );
      const data = await res.json();
      if (!data?.length) throw new Error("not found");
      movePin(Number(Number(data[0].lat).toFixed(6)), Number(Number(data[0].lon).toFixed(6)), q);
    } catch {
      setError(`Couldn't find "${q}". Try a locality below or move the pin.`);
    } finally {
      setSearching(false);
    }
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    const payload = {
      ...form,
      line1: form.line1.trim(),
      pincode: form.pincode.trim(),
      lat: pin.lat,
      lng: pin.lng,
    };
    try {
      const { data } = address
        ? await profileAPI.updateAddress(address._id, payload)
        : await profileAPI.addAddress(payload);
      let addresses = data.addresses || [];
      const saved = address
        ? addresses.find((a) => a._id === address._id)
        : addresses[addresses.length - 1];
      if (selectOnSave && saved && !saved.isDefault) {
        const res = await profileAPI.setDefaultAddress(saved._id);
        addresses = res.data.addresses || addresses;
      }
      await refreshCustomer();
      onSaved?.(addresses, saved?._id);
      onClose?.();
    } catch (err) {
      setError(err.errors?.[0]?.message || err.message || "Could not save the address.");
    } finally {
      setSaving(false);
    }
  };

  const set = (name) => (e) => {
    if (name in manualFieldsRef.current) manualFieldsRef.current[name] = true;
    setForm((f) => ({ ...f, [name]: e.target.value }));
  };

  return (
    <Modal open={open} onClose={onClose} title={address ? "Edit address" : "Add delivery address"} wide>
      {/* Search */}
      <form onSubmit={searchArea} className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your area — Salt Lake, Jadavpur…"
          className="min-w-0 flex-1 rounded-full border-2 border-ink/15 bg-paper px-4 py-2.5 text-ink placeholder:text-ink/40 outline-none focus:border-flame"
          aria-label="Search area"
        />
        <Button type="submit" loading={searching}>Search</Button>
      </form>
      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
        {suggestions.map((l) => (
          <button
            key={l.name}
            type="button"
            onClick={() => movePin(l.lat, l.lng, l.name, l.pincode)}
            className="shrink-0 rounded-full border-2 border-ink/15 bg-paper px-3.5 py-1.5 text-sm font-semibold hover:border-flame hover:text-flame"
          >
            📍 {l.name}
          </button>
        ))}
      </div>

      {/* Map with centre pin */}
      <div className="relative isolate z-0 mt-3 overflow-hidden rounded-3xl border-2 border-ink/15" style={{ backgroundColor: "#e9e2d0" }}>
        <div ref={mapEl} className="h-64 w-full sm:h-72" style={{ backgroundColor: "#e9e2d0" }} aria-label="Map — move it so the pin sits on your location" />
        <div className="pointer-events-none absolute inset-0 z-[600] grid place-items-center" aria-hidden>
          <span className="-translate-y-4 text-5xl drop-shadow-[0_6px_6px_rgba(0,0,0,0.45)]">📍</span>
        </div>
        <button
          type="button"
          onClick={locateMe}
          className="absolute bottom-3 right-3 z-[500] rounded-full bg-paper px-4 py-2 text-sm font-bold shadow-lg border border-ink/10 hover:text-flame"
        >
          {locating ? "◎ Detecting…" : "◎ Use my current location"}
        </button>
        {locating && (
          <div className="absolute inset-x-3 top-3 z-[500] flex items-center justify-between gap-3 rounded-2xl bg-paper/95 px-4 py-3 shadow">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-flame border-t-transparent" aria-hidden />
              Finding your location…
            </span>
            <button type="button" onClick={() => { manualRef.current = true; setLocating(false); }}
              className="shrink-0 text-sm font-bold text-flame">Search instead</button>
          </div>
        )}
        {!locating && accuracy != null && (
          <p className="absolute left-3 top-3 z-[500] rounded-full bg-green-100 px-3 py-1.5 text-xs font-bold text-green-800 shadow">
            ✓ Location found{accuracy ? ` · ±${accuracy}m` : ""}
          </p>
        )}
        {(!mapReady || mapFailed) && (
          <p className="absolute left-3 top-3 z-[500] max-w-[70%] rounded-xl bg-paper/95 px-3 py-2 text-xs font-medium text-ink/70 shadow">
            {mapFailed
              ? "Map tiles couldn't load — pick a locality above, the pin still saves."
              : "Loading map of Kolkata…"}
          </p>
        )}
      </div>
      <p className="mt-2 text-center text-sm font-medium text-ink/60">
        Move the map so the pin is on your spot
        {distanceKm != null && (
          <> · {formatKm(distanceKm)} from shop · {feePreview === 0 ? "Free delivery 🎉" : `Delivery ${formatINR(feePreview)}`}</>
        )}
      </p>
      {updatingAddress && !autofillFailed && (
        <p className="mt-1 text-center text-sm font-medium text-ink/50">Updating address for this pin…</p>
      )}
      {autofillFailed && (
        <p className="mt-1 text-center text-sm font-medium text-amber-700">
          Could not auto-fill the address for this spot — please type it below.
        </p>
      )}

      {/* Address form */}
      <form onSubmit={save} className="mt-4 space-y-4">
        <div>
          <span className="mb-2 block text-sm font-semibold">Save as</span>
          <div className="flex flex-wrap gap-2">
            {LABELS.map((label) => (
              <button
                key={label}
                type="button"
                aria-pressed={form.label === label}
                onClick={() => setForm((f) => ({ ...f, label }))}
                className={`rounded-full border-2 px-4 py-1.5 font-semibold transition ${
                  form.label === label ? "border-flame bg-flame text-white" : "border-ink/15 bg-paper hover:border-flame"
                }`}
              >
                {label === "Home" ? "🏠" : label === "Hostel" ? "🎓" : label === "Office" ? "💼" : "📍"} {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="House / flat no." placeholder="Flat 4B, 2nd floor" value={form.house} onChange={set("house")} />
          <Input label="PIN code" placeholder="700091" inputMode="numeric" maxLength={6} value={form.pincode} onChange={set("pincode")} />
        </div>
        <Input
          label="Address"
          placeholder="Street, building, locality"
          value={form.line1}
          onChange={set("line1")}
          required
          minLength={5}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Area" placeholder="Salt Lake" value={form.area} onChange={set("area")} />
          <Input label="Landmark (optional)" placeholder="Near City Centre" value={form.landmark} onChange={set("landmark")} />
        </div>

        <ErrorText>{error}</ErrorText>
        <Button type="submit" loading={saving} className="w-full py-3.5 text-base">
          📍 Deliver to this location
        </Button>
      </form>
    </Modal>
  );
}
