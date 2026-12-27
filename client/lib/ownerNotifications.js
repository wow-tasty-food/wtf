"use client";

import { ownerAPI } from "@/lib/axios";

// Owner notifications, one simple switch (Amit, 2026-12-27):
// Settings has an enable/disable toggle, ON by default. ON = Web Push
// subscription (locked phone rings) + in-page soft chime. OFF =
// unsubscribe + no chime. The bell itself only lists recent orders.
//
// Browser rule: permission can never be granted silently. Default ON
// auto-subscribes when permission was already granted; otherwise the
// owner taps Allow once in Settings.

const PREF_KEY = "wtf-owner-notifications"; // "on" | "off", absent = on
const LEGACY_SOUND_KEY = "wtf-owner-sound";
const DISMISSED_KEY = "wtf-owner-notifications-dismissed";
const READ_KEY = "wtf-owner-notifications-read";
export const PREF_EVENT = "wtf-owner-notifications-pref";

export function notificationsOn() {
  try {
    return window.localStorage.getItem(PREF_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setNotificationsOn(on) {
  try {
    window.localStorage.setItem(PREF_KEY, on ? "on" : "off");
    window.localStorage.removeItem(LEGACY_SOUND_KEY);
  } catch {
    // Preference is best-effort; push state still applies this session.
  }
  window.dispatchEvent(new CustomEvent(PREF_EVENT, { detail: { on } }));
}

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function subscribe(publicKey) {
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ||
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));
  const json = sub.toJSON();
  await ownerAPI.subscribePush({
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  });
}

/**
 * Current state for the Settings toggle:
 * enabled | needs-allow | blocked | not-configured | unsupported
 */
export async function notificationState() {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  try {
    const { data } = await ownerAPI.getPushConfig();
    if (!data.configured) return "not-configured";
    if (Notification.permission !== "granted") return "needs-allow";
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub ? "enabled" : "needs-allow";
  } catch {
    return "needs-allow";
  }
}

/** Turn ON: asks permission (must come from a tap), then subscribes. */
export async function enableNotifications() {
  setNotificationsOn(true);
  if (!pushSupported()) return "unsupported";
  const { data } = await ownerAPI.getPushConfig();
  if (!data.configured || !data.publicKey) return "not-configured";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return permission === "denied" ? "blocked" : "needs-allow";
  }
  await subscribe(data.publicKey);
  return "enabled";
}

/** Turn OFF: unsubscribe this phone + stop the in-page chime. */
export async function disableNotifications() {
  setNotificationsOn(false);
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    await ownerAPI.unsubscribePush({ endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
}

/**
 * Default ON: if the toggle is on and permission was already granted,
 * make sure this phone is subscribed — no tap needed. Never prompts.
 */
export async function ensureNotificationsOn() {
  try {
    if (!notificationsOn() || !pushSupported()) return;
    if (Notification.permission !== "granted") return;
    const { data } = await ownerAPI.getPushConfig();
    if (!data.configured || !data.publicKey) return;
    await subscribe(data.publicKey);
  } catch {
    // Best-effort; Settings shows the real state and the Allow tap.
  }
}

// ---- Bell list read/dismissed state (per device) ---------------------
// Dismissing only hides the bell entry — the order itself is untouched
// and stays in Orders/History. Stored locally, so another phone keeps
// its own list state.

function loadIds(key) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return null; // never stored
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

function saveIds(key, ids) {
  try {
    window.localStorage.setItem(key, JSON.stringify([...ids].slice(-100)));
  } catch {
    // Best-effort.
  }
}

export const loadDismissedIds = () => loadIds(DISMISSED_KEY) || new Set();
export const saveDismissedIds = (ids) => saveIds(DISMISSED_KEY, ids);
// null = first run ever; caller seeds it so old orders don't badge.
export const loadReadIds = () => loadIds(READ_KEY);
export const saveReadIds = (ids) => saveIds(READ_KEY, ids);
