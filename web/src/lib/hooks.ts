import { useEffect, useState, useSyncExternalStore } from "react";

/** Re-renders every `ms` so relative timestamps stay fresh. Shared single timer. */
let tick = 0;
const subs = new Set<() => void>();
let timer: number | undefined;
function subscribe(cb: () => void) {
  subs.add(cb);
  if (timer === undefined) {
    timer = window.setInterval(() => {
      tick++;
      subs.forEach((fn) => fn());
    }, 30_000);
  }
  return () => {
    subs.delete(cb);
    if (subs.size === 0 && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}
export function useNowTick(): number {
  return useSyncExternalStore(subscribe, () => tick);
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

export function useDocumentTitle(title: string) {
  useEffect(() => {
    const prev = document.title;
    document.title = title ? `${title} · Wirepost` : "Wirepost: webhooks that arrive";
    return () => {
      document.title = prev;
    };
  }, [title]);
}

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return match;
}
