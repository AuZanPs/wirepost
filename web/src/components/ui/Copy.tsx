import { useEffect, useState } from "react";
import { Check, Copy as CopyIcon } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import { cx } from "@/lib/cx";
import { useToast } from "./Toast";

export function CopyButton({
  value,
  label = "Copy",
  className,
  size = "sm",
  showLabel = false,
}: {
  value: string;
  label?: string;
  className?: string;
  size?: "sm" | "md";
  showLabel?: boolean;
}) {
  const [done, setDone] = useState(false);
  const toast = useToast();
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(false), 1600);
    return () => window.clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className={cx("btn btn-ghost", size === "sm" && "btn-sm", !showLabel && "btn-icon", className)}
      onClick={async (e) => {
        e.stopPropagation();
        const ok = await copyText(value);
        if (ok) setDone(true);
        else toast({ tone: "error", title: "Could not copy", description: "Your browser blocked clipboard access." });
      }}
      aria-label={showLabel ? undefined : done ? "Copied" : label}
      title={label}
    >
      {done ? <Check aria-hidden="true" className="text-success" /> : <CopyIcon aria-hidden="true" />}
      {showLabel && <span>{done ? "Copied" : label}</span>}
      <span className="sr-only" aria-live="polite">
        {done ? "Copied to clipboard" : ""}
      </span>
    </button>
  );
}

/** Monospace identifier with an inline copy button. */
export function Mono({ value, className, copy = true, display }: { value: string; className?: string; copy?: boolean; display?: string }) {
  return (
    <span className={cx("inline-flex min-w-0 items-center gap-1", className)}>
      <code className="truncate font-mono text-[12.5px] text-fg-muted" title={value}>
        {display ?? value}
      </code>
      {copy && <CopyButton value={value} label={`Copy ${value}`} className="!h-7 !w-7 -my-1" />}
    </span>
  );
}
