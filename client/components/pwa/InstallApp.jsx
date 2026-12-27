"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Modal from "@/components/ui/Modal";

/**
 * "Install app" menu option (Amit chose menu-only, 2026-12-27 — no
 * carousel, no header pill, no floating button).
 *
 * Install is browser-level, not account-level: the same row works for
 * guest, customer and owner. The deferred `beforeinstallprompt` event
 * is captured as early as possible (an inline beforeInteractive script
 * in the root layout stashes it on window; this provider adopts it and
 * also listens directly) and spent on tap for Chrome's native popup.
 * Where no prompt exists (iOS Safari, in-app browsers, Chrome
 * cooldown after a dismissal) the tap opens plain instructions —
 * never a dead tap. Once installed (standalone display mode or the
 * appinstalled event) the row hides itself everywhere.
 */

const InstallContext = createContext(null);

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true // iOS Safari
  );
}

function helpKind() {
  const ua = window.navigator.userAgent || "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    // iPadOS reports as MacIntel but has touch points.
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  if (isIOS) return "ios";
  // In-app webviews (WhatsApp, Facebook, Instagram…) cannot install;
  // the link has to be opened in the real browser first.
  if (/FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|; wv\)/.test(ua)) return "inapp";
  return "browser";
}

const HELP = {
  ios: {
    title: "Install WTF on iPhone / iPad",
    steps: [
      "Tap the Share button in Safari (the square with an arrow).",
      "Scroll down and tap “Add to Home Screen”.",
      "Tap “Add” — WTF now sits on your home screen like an app.",
    ],
  },
  inapp: {
    title: "Open in Chrome to install",
    steps: [
      "This page is open inside another app, which can't install WTF.",
      "Tap the ⋮ (or share) menu and choose “Open in Chrome” (Android) or “Open in Safari” (iPhone).",
      "Then open the ☰ menu here and tap “Install app” again.",
    ],
  },
  browser: {
    title: "Install the WTF app",
    steps: [
      "Tap Chrome's ⋮ menu (top right).",
      "Tap “Install app” (or “Add to Home screen”).",
      "Confirm — WTF now sits on your home screen like an app.",
    ],
  },
};

function subscribeStandalone(onChange) {
  const mq = window.matchMedia("(display-mode: standalone)");
  mq.addEventListener?.("change", onChange);
  return () => mq.removeEventListener?.("change", onChange);
}

export function InstallProvider({ children }) {
  const deferredRef = useRef(null);
  // Already running as the installed app? (Server snapshot: false, so
  // hydration matches; the row then hides itself on mount.)
  const standalone = useSyncExternalStore(subscribeStandalone, isStandalone, () => false);
  const [installedNow, setInstalled] = useState(false);
  const installed = standalone || installedNow;
  const [help, setHelp] = useState(null); // HELP key or null
  const [toast, setToast] = useState("");

  useEffect(() => {
    const adoptStashed = () => {
      if (window.__wtfInstallPrompt) {
        deferredRef.current = window.__wtfInstallPrompt;
        window.__wtfInstallPrompt = null;
      }
    };
    adoptStashed();

    const onPrompt = (e) => {
      e.preventDefault();
      deferredRef.current = e;
    };
    const onInstalled = () => {
      deferredRef.current = null;
      setInstalled(true);
      setHelp(null);
      setToast("🎉 WTF app installed — find it on your home screen.");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("wtf-install-prompt-ready", adoptStashed);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("wtf-install-prompt-ready", adoptStashed);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const install = useCallback(async () => {
    const deferred = deferredRef.current;
    if (!deferred) {
      setHelp(helpKind());
      return;
    }
    // The event is single-use: clear it whatever the user picks.
    deferredRef.current = null;
    try {
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      if (outcome === "accepted") {
        // appinstalled will confirm; hide the row now so a second
        // tap can't land on the help modal mid-install.
        setInstalled(true);
      } else {
        setHelp(helpKind());
      }
    } catch {
      setHelp(helpKind());
    }
  }, []);

  const helpContent = help ? HELP[help] : null;

  return (
    <InstallContext.Provider value={{ installed, install }}>
      {children}

      {/* Portal modal (z-200) — renders above the menu drawer. */}
      <Modal open={!!helpContent} onClose={() => setHelp(null)} title={helpContent?.title}>
        {helpContent && (
          <div className="text-ink">
            <ol className="space-y-3">
              {helpContent.steps.map((step, i) => (
                <li key={step} className="flex gap-3">
                  <span
                    aria-hidden
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-flame text-sm font-extrabold text-white"
                  >
                    {i + 1}
                  </span>
                  <p className="pt-0.5 font-medium text-ink/85">{step}</p>
                </li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => setHelp(null)}
              className="mt-5 w-full rounded-full bg-ink px-4 py-3 font-bold text-cream hover:bg-coal"
            >
              Got it
            </button>
          </div>
        )}
      </Modal>

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-[210] w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 rounded-2xl bg-ink px-4 py-3 text-center font-semibold text-cream shadow-2xl"
        >
          {toast}
        </div>
      )}
    </InstallContext.Provider>
  );
}

/**
 * The menu row itself. Callers pass their own menu-row classes so it
 * matches the surrounding links; renders nothing once installed.
 */
export function InstallAppMenuItem({ className = "" }) {
  const ctx = useContext(InstallContext);
  if (!ctx || ctx.installed) return null;
  return (
    <button type="button" onClick={ctx.install} className={className}>
      <span aria-hidden>⬇️</span> Install app
    </button>
  );
}
