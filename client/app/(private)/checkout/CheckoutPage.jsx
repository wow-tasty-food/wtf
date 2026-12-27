"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePolling } from "@/lib/usePolling";
import { configAPI, orderAPI } from "@/lib/axios";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import {
  calculateBill,
  FALLBACK_SHOP,
  formatINR,
  formatKm,
  haversineKm,
} from "@/lib/format";
import { useShopHours } from "@/lib/useOpenNow";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import AddressCard from "@/components/profile/AddressCard";
import AddressMapPicker from "@/components/profile/AddressMapPicker";
import CartItemRow from "@/components/cart/CartItemRow";
import CartSummary from "@/components/cart/CartSummary";
import StatusTimeline from "@/components/orders/StatusTimeline";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ErrorText from "@/components/ui/ErrorText";

export default function CheckoutPage() {
  const confirm = useConfirm();
  const { customer, refreshCustomer } = useAuth();
  const { items, subtotal, discount, clearCart } = useCart();
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [note, setNote] = useState("");
  const [picker, setPicker] = useState({ open: false, address: null });
  const [placing, setPlacing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState("");
  const [placed, setPlaced] = useState(null);
  const [shopConfig, setShopConfig] = useState(null);
  const { open, openLabel, rangeLabel } = useShopHours();

  // Shop location + delivery rates for the fee preview (server recalculates).
  useEffect(() => {
    let cancelled = false;
    configAPI
      .getConfig()
      .then(({ data }) => {
        if (!cancelled) setShopConfig(data);
      })
      .catch(() => {}); // fallback shop/rates in format.js still preview fine
    return () => {
      cancelled = true;
    };
  }, []);

  // Second-order fix (render gate below): once the customer adds new
  // items, the old "Order placed" screen must not block checkout
  // again. The router cache can keep this component (and `placed`)
  // alive across menu -> checkout navigation.

  // Keep the placed order's status fresh on the success screen so the
  // Cancel button disappears the moment the owner accepts.
  const placedId = placed?._id;
  const refreshPlaced = useCallback(async () => {
    if (!placedId) return;
    try {
      const { data } = await orderAPI.getOrder(placedId);
      setPlaced((prev) => (prev && prev._id === placedId ? data.order : prev));
    } catch {
      // Keep last known status; Track page surfaces errors.
    }
  }, [placedId]);
  usePolling(refreshPlaced, [refreshPlaced]);

  const cancelPlaced = async () => {
    if (!placed) return;
    if (!(await confirm({ title: "Cancel this order?", message: "This works only before the restaurant accepts it.", confirmLabel: "Yes, cancel order", cancelLabel: "Keep my order", danger: true }))) return;
    setCancelling(true);
    setError("");
    try {
      const { data } = await orderAPI.cancelOrder(placed._id);
      setPlaced(data.order);
    } catch (err) {
      setError(err.message);
      void refreshPlaced();
    } finally {
      setCancelling(false);
    }
  };

  if (!customer) return null;

  if (placed && items.length === 0) {
    return (
      <div className="px-4 py-12">
        <div className="mx-auto max-w-xl rounded-[2rem] border border-ink/10 bg-paper p-7 text-center shadow-[0_24px_50px_-24px_rgba(23,19,16,0.45)]">
          <p className="text-6xl" aria-hidden>{placed.status === "cancelled" ? "🚫" : "🎉"}</p>
          <h1 className="mt-3 font-display text-3xl font-extrabold">
            {placed.status === "cancelled" ? "Order cancelled" : `Order placed, ${customer.firstName}!`}
          </h1>
          <p className="mt-2 text-ink/65">
            Order <b className="text-ink">{placed.orderNumber}</b> · {formatINR(placed.total)} ·{" "}
            Cash on delivery — keep {formatINR(placed.total)} ready
          </p>
          <p className="mt-1 text-ink/65">Estimated delivery: 35–45 minutes 🛵 The owner himself will bring your food.</p>
          <div className="mt-7 text-left">
            <StatusTimeline status={placed.status} />
          </div>
          {placed.status === "pending" ? (
            <p className="mt-5 text-sm text-ink/55">
              You can cancel free of charge until the restaurant accepts your order.
            </p>
          ) : placed.status === "cancelled" ? (
            <p className="mt-5 text-sm font-semibold text-red-700">
              This order was cancelled. No cash to pay.
            </p>
          ) : (
            <p className="mt-5 text-sm text-ink/55">
              The restaurant has accepted your order, so it can no longer be cancelled here.
            </p>
          )}
          <div className="mt-3"><ErrorText>{error}</ErrorText></div>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href={`/orders/${placed._id}`}>
              <Button className="px-7 py-3">Track my order</Button>
            </Link>
            <Link href="/menu" onClick={() => setPlaced(null)}>
              <Button variant="outline" className="px-7 py-3">Order more food</Button>
            </Link>
            {placed.status === "pending" && (
              <Button variant="danger" onClick={cancelPlaced} loading={cancelling} className="px-7 py-3">
                Cancel order
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const addresses = customer.addresses || [];
  const defaultAddressId =
    addresses.find((a) => a.isDefault)?._id || addresses[0]?._id || "";
  const effectiveAddressId = selectedAddressId || defaultAddressId;
  const effectiveWhatsapp = whatsappNumber || customer.whatsappNumber || "";
  const phoneOptions = [customer.whatsappNumber, customer.altWhatsappNumber].filter(Boolean);
  const selectedAddress = addresses.find((a) => a._id === effectiveAddressId) || null;
  const shop = shopConfig?.shop || FALLBACK_SHOP;
  const distanceKm = selectedAddress ? haversineKm(shop, selectedAddress) : null;
  const bill = calculateBill(subtotal, distanceKm, shopConfig?.delivery || {}, discount);
  const total = bill.total;

  const placeOrder = async () => {
    setError("");
    if (!open) return setError(`We're closed right now — ordering runs ${rangeLabel}.`);
    if (items.length === 0) return setError("Your cart is empty.");
    if (!effectiveAddressId) return setError("Pick a delivery address first — or add one on the map.");
    if (distanceKm == null)
      return setError(
        "This address has no map pin yet — edit it on the map so we can calculate the delivery charge (free within 1.5 km, ₹16/km beyond)."
      );
    if (!customer.profileComplete)
      return setError("Complete your profile first (WhatsApp number + age confirmation).");
    setPlacing(true);
    try {
      const { data } = await orderAPI.createOrder({
        items: items.map((i) => ({ itemId: i.itemId, variantId: i.variantId, qty: i.qty })),
        addressId: effectiveAddressId,
        whatsappNumber: effectiveWhatsapp || undefined,
        note,
        paymentMethod: "cod", // Cash on Delivery only
      });
      clearCart();
      setPlaced(data.order);
    } catch (err) {
      setError(err.errors?.[0]?.message || err.message);
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div className="px-4 py-10">
      <h1 className="font-display text-4xl font-extrabold">Checkout 🧾</h1>

      {!open && (
        <p role="status" className="mt-5 rounded-2xl bg-ink px-4 py-3 text-center font-semibold text-cream">
          🌙 We&apos;re closed right now — ordering runs {rangeLabel}.
        </p>
      )}
      {!customer.profileComplete && (
        <p className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 font-semibold text-amber-800">
          ⚠️ Finish your profile (WhatsApp number + age confirmation) to place orders.{" "}
          <Link href="/profile" className="underline">Complete it now →</Link>
        </p>
      )}
      <div className="mt-5"><ErrorText>{error}</ErrorText></div>

      {items.length === 0 ? (
        <div className="mt-8 rounded-3xl border-2 border-dashed border-ink/20 bg-paper px-6 py-14 text-center">
          <p className="text-5xl" aria-hidden>🛒</p>
          <p className="mt-3 font-display text-xl font-bold">Your cart is empty</p>
          <Link href="/menu">
            <Button className="mt-5">Browse the menu</Button>
          </Link>
        </div>
      ) : (
        <div className="mt-7 grid items-start gap-5 xl:grid-cols-[1.5fr_1fr]">
          <div className="space-y-5">
            {/* Address */}
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-xl font-bold">📍 Delivery address</h2>
                <Button variant="outline" onClick={() => setPicker({ open: true, address: null })}>
                  🗺️ Add on map
                </Button>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {addresses.map((a) => (
                  <AddressCard
                    key={a._id}
                    address={a}
                    selected={effectiveAddressId === a._id}
                    onSelect={(addr) => setSelectedAddressId(addr._id)}
                    onEdit={(addr) => setPicker({ open: true, address: addr })}
                  />
                ))}
                {addresses.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setPicker({ open: true, address: null })}
                    className="rounded-2xl border-2 border-dashed border-ink/25 px-4 py-8 text-center font-semibold text-ink/60 hover:border-flame hover:text-flame sm:col-span-2"
                  >
                    🗺️ No saved address — drop a pin on the map
                  </button>
                )}
              </div>

              {phoneOptions.length > 0 && (
                <div className="mt-5">
                  <span className="mb-2 block text-sm font-semibold">WhatsApp number for this order</span>
                  <div className="flex flex-wrap gap-2">
                    {phoneOptions.map((phone) => (
                      <button
                        key={phone}
                        type="button"
                        aria-pressed={effectiveWhatsapp === phone}
                        onClick={() => setWhatsappNumber(phone)}
                        className={`rounded-full border-2 px-4 py-2 font-semibold transition ${
                          effectiveWhatsapp === phone
                            ? "border-flame bg-flame text-white"
                            : "border-ink/15 bg-paper hover:border-flame"
                        }`}
                      >
                        {phone}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </Card>

            {/* Payment — Cash on Delivery only */}
            <Card>
              <h2 className="font-display text-xl font-bold">💵 Payment</h2>
              <div className="mt-4 rounded-2xl border-2 border-flame bg-orange-50 p-4">
                <span className="block font-bold">Cash on delivery</span>
                <span className="mt-0.5 block text-sm text-ink/60">
                  The only way we take payment — the owner delivers your food himself,
                  just keep {formatINR(total)} ready when he arrives.
                </span>
              </div>
              {selectedAddress && (
                <p className="mt-3 text-sm font-medium text-ink/65">
                  {distanceKm == null ? (
                    <>📍 This address needs a map pin to calculate delivery — tap edit on it above.</>
                  ) : bill.deliveryFee === 0 ? (
                    <>🛵 You&apos;re {formatKm(distanceKm)} away — inside 1.5 km, so delivery is <b className="text-leaf">FREE</b>.</>
                  ) : (
                    <>🛵 You&apos;re {formatKm(distanceKm)} away — delivery is {formatINR(bill.deliveryFee)} (₹16/km beyond 1.5 km).</>
                  )}
                </p>
              )}
              <label className="mt-5 block">
                <span className="mb-1.5 block text-sm font-semibold">Note for the kitchen (optional)</span>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={300}
                  rows={2}
                  placeholder="Less spicy, extra chutney, ring the bell…"
                  className="w-full rounded-xl border-2 border-ink/15 bg-paper px-3.5 py-2.5 outline-none focus:border-flame"
                />
              </label>
            </Card>

            {/* Items */}
            <Card>
              <h2 className="font-display text-xl font-bold">Your items</h2>
              <div className="mt-4 space-y-3">
                {items.map((item) => (
                  <CartItemRow key={`${item.itemId}-${item.variantId}`} item={item} />
                ))}
              </div>
            </Card>
          </div>

          <div className="isolate z-0 xl:sticky xl:top-24">
            <CartSummary distanceKm={distanceKm} deliveryFee={bill.deliveryFee} total={total} />
            <Button
              onClick={placeOrder}
              loading={placing}
              disabled={!open}
              className="mt-4 w-full py-4 text-lg"
            >
              {open ? `Place order · ${formatINR(total)}` : `Closed · opens ${openLabel}`}
            </Button>
            <p className="mt-3 text-center text-sm text-ink/55">
              Cancel free until the restaurant accepts your order.
            </p>
          </div>
        </div>
      )}

      <AddressMapPicker
        open={picker.open}
        address={picker.address}
        onClose={() => setPicker({ open: false, address: null })}
        onSaved={(_addresses, savedId) => {
          if (savedId) setSelectedAddressId(savedId);
          refreshCustomer();
        }}
      />
    </div>
  );
}
