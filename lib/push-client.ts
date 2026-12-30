"use client";

// Browser-side notification helpers, shared by setup, the app and the notification test.

export function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export type PushState = "on" | "off" | "blocked" | "needs-home-screen" | "unsupported";

export async function pushState(): Promise<PushState> {
  if (isIOS() && !isStandalone()) return "needs-home-screen";
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

// Must be called straight from a tap: phones only show the permission prompt in response to one.
export async function enablePush(name: string): Promise<{ ok: boolean; error?: string }> {
  if (isIOS() && !isStandalone()) return { ok: false, error: "On iPhone, add Clocked to your Home Screen first, then open it from there." };
  if (!pushSupported()) return { ok: false, error: "This browser can't show notifications. Try Safari on iPhone or Chrome on Android." };
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return { ok: false, error: permission === "denied" ? "Notifications for Clocked are blocked in your phone's settings." : "Notifications weren't allowed." };
  }
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key) return { ok: false, error: "The app is missing its notification key." };
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  const res = await fetch("/api/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: name || "Clocked user", subscription: sub.toJSON() }) });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: j.error ?? "Couldn't turn on notifications. Try again." };
  }
  return { ok: true };
}
