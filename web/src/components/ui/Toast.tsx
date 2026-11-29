import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cx } from "@/lib/cx";

export interface ToastInput {
  title: string;
  description?: string;
  tone?: "success" | "error" | "info";
  duration?: number;
}
interface ToastItem extends ToastInput {
  id: number;
}

const ToastContext = createContext<(t: ToastInput) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);

  const push = useCallback(
    (t: ToastInput) => {
      const id = nextId.current++;
      setItems((xs) => [...xs.slice(-3), { ...t, id }]);
      window.setTimeout(() => dismiss(id), t.duration ?? (t.tone === "error" ? 7000 : 4000));
    },
    [dismiss],
  );

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-sm p-md sm:items-end sm:p-lg"
      >
        {items.map((t) => (
          <div
            key={t.id}
            role={t.tone === "error" ? "alert" : "status"}
            className="anim-toast pointer-events-auto flex w-full max-w-[24rem] items-start gap-sm rounded-xl border border-line bg-bg-elevated p-md shadow-soft"
          >
            <span className={cx("mt-[1px] flex-none", t.tone === "error" ? "text-error" : t.tone === "success" ? "text-success" : "text-fg-muted")}>
              {t.tone === "error" ? <XCircle className="size-[18px]" aria-hidden="true" /> : t.tone === "success" ? <CheckCircle2 className="size-[18px]" aria-hidden="true" /> : <Info className="size-[18px]" aria-hidden="true" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-semibold text-fg">{t.title}</p>
              {t.description && <p className="mt-[2px] text-[13px] break-words text-fg-muted">{t.description}</p>}
            </div>
            <button type="button" onClick={() => dismiss(t.id)} className="-m-1 rounded-md p-1 text-fg-faint hover:text-fg" aria-label="Dismiss notification">
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
