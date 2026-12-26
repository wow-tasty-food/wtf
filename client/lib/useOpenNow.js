"use client";

import { useSyncExternalStore } from "react";
import { isOpenNow, formatHour, OPEN_HOUR, CLOSE_HOUR } from "./format";
import { configAPI } from "./axios";

// Owner settings (manual Open/Closed toggle + hours) come from
// GET /api/config; until it loads we fall back to 11 AM–10 PM IST.
// Server enforces the same rules on order creation regardless.
let shop = null;
let fetching = false;
const listeners = new Set();

function notify() {
  listeners.forEach((fn) => fn());
}

function refreshShop() {
  if (fetching) return;
  fetching = true;
  configAPI
    .getConfig()
    .then(({ data }) => {
      shop = data.shop || null;
      notify();
    })
    .catch(() => {})
    .finally(() => {
      fetching = false;
    });
}

function subscribe(onChange) {
  listeners.add(onChange);
  refreshShop();
  const t = setInterval(() => {
    refreshShop();
    onChange();
  }, 60_000);
  return () => {
    listeners.delete(onChange);
    clearInterval(t);
  };
}

/** Live open/closed state (settings-aware), updates every minute. */
export function useOpenNow() {
  return useSyncExternalStore(
    subscribe,
    () => isOpenNow(new Date(), shop),
    () => true
  );
}

let cachedHours = null;
let cachedKey = "";
function hoursSnapshot() {
  const openHour = Number.isInteger(shop?.openHour) ? shop.openHour : OPEN_HOUR;
  const closeHour = Number.isInteger(shop?.closeHour) ? shop.closeHour : CLOSE_HOUR;
  const open = isOpenNow(new Date(), shop);
  const key = `${openHour}|${closeHour}|${open}`;
  if (key !== cachedKey) {
    cachedKey = key;
    cachedHours = {
      open, openHour, closeHour,
      openLabel: formatHour(openHour),
      closeLabel: formatHour(closeHour),
      rangeLabel: `${formatHour(openHour)} – ${formatHour(closeHour)}`,
    };
  }
  return cachedHours;
}
const serverHours = {
  open: true, openHour: OPEN_HOUR, closeHour: CLOSE_HOUR,
  openLabel: formatHour(OPEN_HOUR), closeLabel: formatHour(CLOSE_HOUR),
  rangeLabel: `${formatHour(OPEN_HOUR)} – ${formatHour(CLOSE_HOUR)}`,
};

/** Live shop hours from settings: { open, openHour, closeHour, openLabel, closeLabel, rangeLabel } */
export function useShopHours() {
  return useSyncExternalStore(subscribe, hoursSnapshot, () => serverHours);
}
