import { useSyncExternalStore } from "react";

export type Mode = "light" | "dark";
const KEY = "wirepost.mode";

const mq = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

function systemMode(): Mode {
  return mq?.matches ? "dark" : "light";
}

function storedMode(): Mode | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

let current: Mode = storedMode() ?? systemMode();
const listeners = new Set<() => void>();

function apply(mode: Mode) {
  current = mode;
  document.documentElement.setAttribute("data-mode", mode);
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((m) => m.setAttribute("content", mode === "dark" ? "#111316" : "#ffffff"));
  listeners.forEach((fn) => fn());
}

mq?.addEventListener("change", () => {
  if (!storedMode()) apply(systemMode());
});

export function setMode(m: Mode) {
  try {
    if (m === systemMode()) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, m);
  } catch {
    /* storage blocked: the choice lasts for this page view */
  }
  apply(m);
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useMode() {
  const mode = useSyncExternalStore(subscribe, () => current);
  return { mode, setMode, toggle: () => setMode(mode === "dark" ? "light" : "dark") };
}
