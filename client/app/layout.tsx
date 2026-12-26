import type { Metadata, Viewport } from "next";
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
        <AuthProvider>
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
        </AuthProvider>
      </body>
    </html>
  );
}
