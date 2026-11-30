"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** A random id for this browser (no personal data), so visitors can be counted once. */
function visitorId(): string {
  try {
    let v = localStorage.getItem("sl-vid");
    if (!v) {
      v = crypto.randomUUID();
      localStorage.setItem("sl-vid", v);
    }
    return v;
  } catch {
    return "anon-" + Math.random().toString(36).slice(2, 12);
  }
}

/** Opened inside the Android app (standalone display, or launched by the app). */
function inApp(): boolean {
  try {
    if (sessionStorage.getItem("sl-app")) return true;
    const app = window.matchMedia("(display-mode: standalone)").matches || document.referrer.startsWith("android-app://");
    if (app) sessionStorage.setItem("sl-app", "1");
    return app;
  } catch {
    return false;
  }
}

function send(kind: "view" | "ping", path: string) {
  const body = JSON.stringify({ v: visitorId(), p: path, a: inApp(), k: kind });
  try {
    if (navigator.sendBeacon?.("/api/track", new Blob([body], { type: "application/json" }))) return;
  } catch {}
  void fetch("/api/track", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => undefined);
}

/**
 * Anonymous visit counting for the admin's Analytics page: one "view" per
 * page, and a "still here" ping every 45 seconds while the tab is visible
 * (that's what "live now" counts).
 */
export function Tracker() {
  const path = usePathname();
  useEffect(() => {
    send("view", path);
  }, [path]);
  useEffect(() => {
    const ping = () => document.visibilityState === "visible" && send("ping", window.location.pathname);
    const t = window.setInterval(ping, 45_000);
    document.addEventListener("visibilitychange", ping);
    return () => (window.clearInterval(t), document.removeEventListener("visibilitychange", ping));
  }, []);
  return null;
}
