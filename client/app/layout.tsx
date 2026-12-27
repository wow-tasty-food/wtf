import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Suspense } from "react";
import { Bricolage_Grotesque, Inter } from "next/font/google";
import "./globals.css";

import { AuthProvider } from "@/context/AuthContext";
import { CartProvider } from "@/context/CartContext";

import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import CartDrawer from "@/components/cart/CartDrawer";
import MobileCartBar from "@/components/layout/MobileCartBar";
import ServiceWorkerRegister from "@/components/pwa/ServiceWorkerRegister";
import { InstallProvider } from "@/components/pwa/InstallApp";
import OwnerNotificationsProvider from "@/components/owner/OwnerNotificationsProvider";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";

const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-bricolage",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#f04e12",
};

export const metadata: Metadata = {
  title: "WTF | Wow Tasty Food",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/pwa-icon?size=192" },
  description:
    "Big flavour, small prices. Order Kolkata-style rolls, momo, noodles, coffee and more — everything ₹100 or less.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${bricolage.variable} ${inter.variable}`}>
      <body className="min-h-dvh antialiased">
        {/* Capture Chrome's install prompt before hydration — it can
            fire before React mounts, and it is single-use. The
            InstallProvider adopts the stashed event; the menu row
            spends it on tap. preventDefault also stops Chrome's own
            mini-infobar: install is menu-only (Amit, 2026-12-27). */}
        <Script id="wtf-install-prompt-capture" strategy="beforeInteractive">
          {`window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__wtfInstallPrompt=e;window.dispatchEvent(new Event('wtf-install-prompt-ready'));});`}
        </Script>
        <InstallProvider>
        <ConfirmProvider>
        <AuthProvider>
          {/* Single owner-notification watcher (chime + unread badge
              for the Notification tab); inert unless owner logged in. */}
          <OwnerNotificationsProvider>
          <CartProvider>
            <Suspense fallback={<div className="h-16 sm:h-[72px]" />}>
              <ServiceWorkerRegister />
            <Navbar />
            </Suspense>
            <main className="min-h-[70dvh]">{children}</main>
            <Footer />
            <CartDrawer />
            <Suspense fallback={null}>
              <MobileCartBar />
            </Suspense>
          </CartProvider>
          </OwnerNotificationsProvider>
        </AuthProvider>
        </ConfirmProvider>
        </InstallProvider>
      </body>
    </html>
  );
}
