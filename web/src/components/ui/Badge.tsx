import type { ReactNode } from "react";
import type { DeliveryStatus } from "@/lib/api";
import { cx } from "@/lib/cx";

const STATUS: Record<DeliveryStatus, { label: string; dot: string; text: string }> = {
  pending: { label: "Pending", dot: "bg-fg-faint", text: "text-fg-muted" },
  sending: { label: "Sending", dot: "", text: "text-fg" },
  succeeded: { label: "Succeeded", dot: "bg-success", text: "text-success" },
  failed: { label: "Failed", dot: "bg-error", text: "text-error" },
  canceled: { label: "Canceled", dot: "bg-line-strong", text: "text-fg-faint" },
};

export function StatusBadge({ status, className }: { status: DeliveryStatus; className?: string }) {
  const s = STATUS[status] ?? STATUS.pending;
  return (
    <span
      className={cx(
        "inline-flex h-6 items-center gap-[6px] rounded-md border border-line bg-bg-elevated px-2 text-[12px] font-semibold whitespace-nowrap",
        s.text,
        className,
      )}
    >
      {status === "sending" ? <span className="live-dot" aria-hidden="true" /> : <span className={cx("size-2 rounded-full", s.dot)} aria-hidden="true" />}
      {s.label}
    </span>
  );
}

export function StatusCode({ code }: { code: number | null | undefined }) {
  if (code === null || code === undefined) return <span className="font-mono text-[13px] text-fg-faint">none</span>;
  const tone = code >= 200 && code < 300 ? "text-success" : code >= 500 || code === 0 ? "text-error" : "text-fg";
  return <span className={cx("font-mono text-[13px] font-medium tabular", tone)}>{code}</span>;
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "signal" | "error" | "success" | "ink";
  className?: string;
}) {
  const t = {
    neutral: "bg-input text-fg-muted",
    signal: "bg-signal text-on-signal",
    error: "border border-error/50 text-error",
    success: "border border-success/50 text-success",
    ink: "bg-accent text-on-accent",
  }[tone];
  return (
    <span className={cx("inline-flex h-[22px] items-center gap-1 rounded-md px-[7px] text-[11.5px] font-semibold tracking-[0.02em] whitespace-nowrap", t, className)}>
      {children}
    </span>
  );
}
