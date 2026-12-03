"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** While something runs in the background, refresh the page's server data every `every` seconds. */
export function AutoRefresh({ every = 20 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, every * 1000);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}
