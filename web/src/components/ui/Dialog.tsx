import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cx } from "@/lib/cx";

interface BaseProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}

let openCount = 0;
function lockScroll() {
  openCount++;
  document.documentElement.style.overflow = "hidden";
}
function unlockScroll() {
  openCount = Math.max(0, openCount - 1);
  if (openCount === 0) document.documentElement.style.overflow = "";
}

function useNativeDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    if (!el.open) el.showModal();
    lockScroll();
    return () => {
      unlockScroll();
      if (el.open) el.close();
    };
  }, [open]);
  return ref;
}

/** Centered modal built on the native <dialog> element (focus trap, Esc and top layer for free). */
export function Dialog({ open, onClose, title, description, children, footer, className, size = "md" }: BaseProps & { size?: "sm" | "md" | "lg" }) {
  const ref = useNativeDialog(open);
  const titleId = useId();
  const descId = useId();
  if (!open) return null;
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={cx(
        "anim-dialog m-auto max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] overflow-hidden rounded-xl border border-line bg-bg-elevated p-0 shadow-soft",
        size === "sm" && "max-w-[26rem]",
        size === "md" && "max-w-[34rem]",
        size === "lg" && "max-w-[46rem]",
        className,
      )}
    >
      <div className="flex max-h-[calc(100dvh-34px)] flex-col">
        <header className="flex items-start justify-between gap-md border-b border-line px-lg py-md">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[17px] font-semibold tracking-[-0.01em] text-fg">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-[2px] text-[13.5px] text-fg-muted">
                {description}
              </p>
            )}
          </div>
          <button type="button" className="btn btn-ghost btn-sm btn-icon -mr-2" onClick={onClose} aria-label="Close dialog">
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-lg py-lg">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-sm border-t border-line bg-bg-deep px-lg py-md">{footer}</footer>}
      </div>
    </dialog>
  );
}

/** Right-hand sheet for detail views. */
export function Drawer({ open, onClose, title, description, children, footer, className, actions }: BaseProps & { actions?: ReactNode }) {
  const ref = useNativeDialog(open);
  const titleId = useId();
  if (!open) return null;
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={cx(
        "anim-drawer fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-[44rem] border-l border-line bg-bg-elevated p-0 shadow-soft",
        className,
      )}
    >
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-md border-b border-line px-lg py-md">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-[17px] font-semibold tracking-[-0.01em]">
              {title}
            </h2>
            {description && <div className="mt-[2px] text-[13px] text-fg-muted">{description}</div>}
          </div>
          <div className="flex flex-none items-center gap-xs">
            {actions}
            <button type="button" className="btn btn-ghost btn-sm btn-icon -mr-2" onClick={onClose} aria-label="Close panel">
              <X aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-sm border-t border-line bg-bg-deep px-lg py-md">{footer}</footer>}
      </div>
    </dialog>
  );
}
