"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { calculateBill, discountForItems } from "@/lib/format";
import { useDiscount } from "@/lib/useOpenNow";

const CartContext = createContext(null);
const STORAGE_KEY = "wtf-cart";

export function CartProvider({ children }) {
  const [items, setItems] = useState([]);
  const [hydrated, setHydrated] = useState(false);
  const [isCartOpen, setCartOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrating from localStorage
      if (Array.isArray(saved)) setItems(saved);
    } catch {
      /* ignore corrupt cart */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, [items, hydrated]);

  const addToCart = useCallback((item, variant, qty = 1) => {
    setItems((prev) => {
      const existing = prev.find(
        (c) => c.itemId === item._id && c.variantId === variant._id
      );
      if (existing) {
        return prev.map((c) =>
          c.itemId === item._id && c.variantId === variant._id
            ? { ...c, qty: Math.min(20, c.qty + qty) }
            : c
        );
      }
      return [
        ...prev,
        {
          itemId: item._id,
          variantId: variant._id,
          name: item.name,
          slug: item.slug,
          image: item.image,
          category: item.category,
          isVeg: item.isVeg,
          variantLabel: variant.label,
          price: variant.price,
          qty,
        },
      ];
    });
  }, []);

  const updateQuantity = useCallback((itemId, variantId, qty) => {
    setItems((prev) =>
      qty <= 0
        ? prev.filter((c) => !(c.itemId === itemId && c.variantId === variantId))
        : prev.map((c) =>
            c.itemId === itemId && c.variantId === variantId
              ? { ...c, qty: Math.min(20, qty) }
              : c
          )
    );
  }, []);

  const removeFromCart = useCallback((itemId, variantId) => {
    setItems((prev) =>
      prev.filter((c) => !(c.itemId === itemId && c.variantId === variantId))
    );
  }, []);

  const clearCart = useCallback(() => setItems([]), []);

  const qtyOf = useCallback(
    (itemId, variantId) =>
      items.find((c) => c.itemId === itemId && c.variantId === variantId)?.qty || 0,
    [items]
  );

  const { percent: discountPercent } = useDiscount();
  const totalItems = items.reduce((sum, i) => sum + i.qty, 0);
  const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  const discount = discountForItems(items, discountPercent);
  const bill = useMemo(
    () => calculateBill(subtotal, null, {}, discount),
    [subtotal, discount]
  );

  const value = {
    items,
    totalItems,
    subtotal,
    deliveryFee: bill.deliveryFee,
    discount: bill.discount,
    total: bill.total,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    qtyOf,
    isCartOpen,
    openCart: () => setCartOpen(true),
    closeCart: () => setCartOpen(false),
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside CartProvider");
  return context;
}
