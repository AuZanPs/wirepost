import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "@/lib/cx";

export interface TabItem<K extends string> {
  key: K;
  label: ReactNode;
}

/** ARIA tablist with roving focus and arrow-key navigation. Render panels with `tabPanelProps`. */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  label,
  className,
  idBase,
}: {
  items: TabItem<K>[];
  value: K;
  onChange: (k: K) => void;
  label: string;
  className?: string;
  idBase?: string;
}) {
  const auto = useId();
  const base = idBase ?? auto;
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % items.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const item = items[next];
    if (!item) return;
    onChange(item.key);
    refs.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className={cx("flex items-center gap-xs overflow-x-auto scrollbar-none", className)}>
      {items.map((it, i) => {
        const active = it.key === value;
        return (
          <button
            key={it.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`${base}-tab-${it.key}`}
            role="tab"
            type="button"
            aria-selected={active}
            aria-controls={`${base}-panel-${it.key}`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(it.key)}
            onKeyDown={(e) => onKey(e, i)}
            className={cx(
              "h-9 rounded-md px-3 font-mono text-[12.5px] font-medium whitespace-nowrap transition-colors duration-150",
              active ? "bg-accent text-on-accent" : "text-fg-muted hover:bg-input hover:text-fg",
            )}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

export function tabPanelProps(base: string, key: string) {
  return { id: `${base}-panel-${key}`, role: "tabpanel" as const, "aria-labelledby": `${base}-tab-${key}`, tabIndex: 0 };
}

/** Compact segmented control (radio group semantics). */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: Array<{ key: K; label: ReactNode }>;
  value: K;
  onChange: (k: K) => void;
  label: string;
  className?: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  return (
    <div role="radiogroup" aria-label={label} className={cx("inline-flex rounded-lg border border-line bg-bg-deep p-[3px]", className)}>
      {options.map((o, i) => {
        const active = o.key === value;
        return (
          <button
            key={o.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.key)}
            onKeyDown={(e) => {
              const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
              if (!d) return;
              e.preventDefault();
              const n = (i + d + options.length) % options.length;
              const opt = options[n];
              if (opt) onChange(opt.key);
              refs.current[n]?.focus();
            }}
            className={cx(
              "h-[30px] rounded-md px-3 font-mono text-[12px] font-medium transition-colors duration-150",
              active ? "bg-bg-elevated text-fg shadow-[0_1px_2px_rgb(0_0_0/0.08)] ring-1 ring-line" : "text-fg-muted hover:text-fg",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
