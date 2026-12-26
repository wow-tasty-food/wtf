"use client";
import { useShopHours } from "@/lib/useOpenNow";
/** Live shop-hours range from owner settings, e.g. "5 PM – 7 PM". */
export default function ShopHoursText() {
  const { rangeLabel } = useShopHours();
  return <>{rangeLabel}</>;
}
