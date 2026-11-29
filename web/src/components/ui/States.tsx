import type { ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { cx } from "@/lib/cx";
import { errorMessage, isApiError } from "@/lib/api";

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={cx("animate-spin motion-reduce:animate-none", className)}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={cx("skeleton", className)} style={style} aria-hidden="true" />;
}

export function SkeletonRows({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-line" role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-md px-md py-[14px]">
          {Array.from({ length: cols }).map((__, c) => (
            <Skeleton key={c} className="h-[14px]" style={{ width: `${c === 0 ? 28 : 12 + ((r * 7 + c * 13) % 18)}%` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col items-center px-lg py-2xl text-center", className)}>
      {icon && (
        <div className="mb-md grid size-12 place-items-center rounded-xl border border-line bg-bg-deep text-fg-muted [&_svg]:size-5">
          {icon}
        </div>
      )}
      <h3 className="text-[16px] font-semibold text-fg">{title}</h3>
      {children && <div className="mt-xs max-w-[26rem] text-[14px] text-fg-muted text-pretty">{children}</div>}
      {action && <div className="mt-lg flex flex-wrap justify-center gap-sm">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const reqId = isApiError(error) ? error.requestId : undefined;
  return (
    <div role="alert" className={cx("flex flex-col items-center px-lg py-xl text-center", className)}>
      <div className="mb-md grid size-12 place-items-center rounded-xl border border-line bg-bg-deep text-error">
        <AlertTriangle className="size-5" aria-hidden="true" />
      </div>
      <h3 className="text-[16px] font-semibold">Could not load this</h3>
      <p className="mt-xs max-w-[28rem] text-[14px] text-fg-muted">{errorMessage(error)}</p>
      {reqId && <p className="mt-xs font-mono text-[12px] text-fg-faint">Request ID {reqId}</p>}
      {onRetry && (
        <button type="button" className="btn btn-secondary btn-sm mt-md" onClick={onRetry}>
          <RotateCcw aria-hidden="true" /> Try again
        </button>
      )}
    </div>
  );
}

export function LoadMore({
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  count,
  noun = "items",
}: {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
  count: number;
  noun?: string;
}) {
  if (count === 0) return null;
  return (
    <div className="flex items-center justify-between gap-md border-t border-line px-md py-sm">
      <span className="font-mono text-[12px] text-fg-faint tabular">
        {count} {noun} loaded
      </span>
      {hasNextPage ? (
        <button type="button" className="btn btn-secondary btn-sm" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
          {isFetchingNextPage && <Spinner size={14} />}
          {isFetchingNextPage ? "Loading" : "Load more"}
        </button>
      ) : (
        <span className="font-mono text-[12px] text-fg-faint">End of list</span>
      )}
    </div>
  );
}

export function Notice({
  tone = "neutral",
  title,
  children,
  icon,
  className,
}: {
  tone?: "neutral" | "error" | "signal" | "success";
  title?: string;
  children?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  const toneClass = {
    neutral: "border-line bg-bg-deep",
    error: "border-error/40 bg-bg-deep",
    signal: "border-signal/40 bg-signal-soft",
    success: "border-success/40 bg-bg-deep",
  }[tone];
  const iconTone = { neutral: "text-fg-muted", error: "text-error", signal: "text-signal", success: "text-success" }[tone];
  return (
    <div className={cx("flex gap-sm rounded-lg border px-md py-sm text-[14px]", toneClass, className)}>
      {icon && <span className={cx("mt-[2px] flex-none [&_svg]:size-4", iconTone)}>{icon}</span>}
      <div className="min-w-0">
        {title && <p className="font-semibold text-fg">{title}</p>}
        {children && <div className="text-fg-muted">{children}</div>}
      </div>
    </div>
  );
}
