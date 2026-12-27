"use client";

import { useEffect } from "react";

// Registers the push-only service worker (public/sw.js). Production
// only, so local dev/HMR is never shadowed by a worker. The worker
// does no fetch caching — it exists for Web Push + installability.
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Push simply stays unavailable; the bell panel explains status.
    });
  }, []);
  return null;
}
