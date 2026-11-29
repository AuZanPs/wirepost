import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { StatsBucket } from "@/lib/api";
import { formatBucket, formatDateTime, formatNumber, formatPercent } from "@/lib/format";

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nf * exp;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setW(Math.floor(entry.contentRect.width));
    });
    ro.observe(el);
    setW(Math.floor(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/**
 * Stacked bars of succeeded (ink) and failed (error) deliveries per bucket.
 * Hand-drawn SVG, keyboard navigable (arrow keys), with an accessible table fallback.
 */
export function StackedBars({
  series,
  window,
  height = 240,
  label = "Deliveries over time",
  compact = false,
}: {
  series: StatsBucket[];
  window: string;
  height?: number;
  label?: string;
  compact?: boolean;
}) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const padL = compact ? 0 : 44;
  const padR = compact ? 0 : 8;
  const padT = 12;
  const padB = compact ? 4 : 28;
  const innerW = Math.max(0, width - padL - padR);
  const innerH = height - padT - padB;

  const max = useMemo(() => niceMax(Math.max(1, ...series.map((b) => (b.succeeded ?? 0) + (b.failed ?? 0)))), [series]);
  const n = series.length;
  const slot = n > 0 ? innerW / n : 0;
  const gap = slot > 12 ? Math.min(6, slot * 0.25) : slot > 4 ? 1 : 0;
  const barW = Math.max(1, slot - gap);
  const y = (v: number) => padT + innerH - (v / max) * innerH;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 72))));

  const onKey = (e: KeyboardEvent) => {
    if (!n) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setActive((a) => {
        if (e.key === "Home") return 0;
        if (e.key === "End") return n - 1;
        const cur = a ?? (e.key === "ArrowRight" ? -1 : n);
        return Math.min(n - 1, Math.max(0, cur + (e.key === "ArrowRight" ? 1 : -1)));
      });
    } else if (e.key === "Escape") setActive(null);
  };

  const cur = active !== null ? series[active] : undefined;
  const curTotal = cur ? cur.succeeded + cur.failed : 0;
  const tipLeft = active !== null ? padL + active * slot + slot / 2 : 0;

  return (
    <div className="relative" ref={wrapRef}>
      <div
        role="img"
        tabIndex={n ? 0 : -1}
        aria-label={`${label}. ${n} buckets. Use the left and right arrow keys to read each bucket.`}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        onMouseLeave={() => setActive(null)}
        className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        {width > 0 && (
          <svg width={width} height={height} className="block overflow-visible" aria-hidden="true">
            {!compact &&
              ticks.map((t) => (
                <g key={t}>
                  <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : "2 4"} />
                  <text x={padL - 10} y={y(t)} dy="0.32em" textAnchor="end" fill="var(--fg-faint)" fontSize="11" fontFamily="var(--font-mono-stack)">
                    {t >= 1000 ? `${Math.round(t / 100) / 10}k` : Math.round(t)}
                  </text>
                </g>
              ))}
            {series.map((b, i) => {
              const x = padL + i * slot + gap / 2;
              const sH = ((b.succeeded ?? 0) / max) * innerH;
              const fH = ((b.failed ?? 0) / max) * innerH;
              const dim = active !== null && active !== i;
              return (
                <g key={b.bucket + i} opacity={dim ? 0.35 : 1} style={{ transition: "opacity 150ms" }}>
                  <rect x={x} y={padT + innerH - sH} width={barW} height={sH} fill="var(--fg)" rx={barW > 6 ? 1.5 : 0} />
                  {fH > 0 && <rect x={x} y={padT + innerH - sH - fH} width={barW} height={Math.max(fH, 1.5)} fill="var(--error)" rx={barW > 6 ? 1.5 : 0} />}
                  {active === i && <rect x={x} y={padT + innerH + 3} width={barW} height={2} fill="var(--signal)" />}
                  <rect
                    x={padL + i * slot}
                    y={padT}
                    width={slot}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => setActive(i)}
                  />
                  {!compact && i % labelEvery === 0 && (
                    <text x={x + barW / 2} y={height - 8} textAnchor="middle" fill="var(--fg-faint)" fontSize="11" fontFamily="var(--font-mono-stack)">
                      {formatBucket(b.bucket, window)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {cur && (
        <div
          className="pointer-events-none absolute top-0 z-10 w-[188px] rounded-lg border border-line bg-bg-elevated p-sm text-[12px] shadow-soft"
          style={{ left: Math.min(Math.max(tipLeft - 94, 0), Math.max(0, width - 188)) }}
          aria-live="polite"
        >
          <p className="font-mono text-[11px] text-fg-faint">{formatDateTime(cur.bucket)}</p>
          <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-sm gap-y-[2px] tabular">
            <dt className="flex items-center gap-1.5 text-fg-muted">
              <span className="size-2 rounded-[2px] bg-fg" aria-hidden="true" /> Succeeded
            </dt>
            <dd className="text-right font-medium">{formatNumber(cur.succeeded)}</dd>
            <dt className="flex items-center gap-1.5 text-fg-muted">
              <span className="size-2 rounded-[2px] bg-error" aria-hidden="true" /> Failed
            </dt>
            <dd className="text-right font-medium">{formatNumber(cur.failed)}</dd>
            <dt className="text-fg-muted">Attempts</dt>
            <dd className="text-right font-medium">{formatNumber(cur.attempts)}</dd>
            <dt className="text-fg-muted">Success</dt>
            <dd className="text-right font-medium">{curTotal ? formatPercent(cur.succeeded / curTotal) : "n/a"}</dd>
          </dl>
        </div>
      )}

      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Bucket</th>
            <th scope="col">Succeeded</th>
            <th scope="col">Failed</th>
            <th scope="col">Attempts</th>
          </tr>
        </thead>
        <tbody>
          {series.map((b, i) => (
            <tr key={b.bucket + i}>
              <th scope="row">{formatDateTime(b.bucket)}</th>
              <td>{b.succeeded}</td>
              <td>{b.failed}</td>
              <td>{b.attempts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Ring showing a 0..1 ratio, drawn in the signal colour. */
export function RatioRing({ value, size = 56, label }: { value: number | null; size?: number; label: string }) {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const v = value === null || !Number.isFinite(value) ? 0 : Math.max(0, Math.min(1, value));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="flex-none -rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="4" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--signal)"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={`${c * v} ${c}`}
        style={{ transition: "stroke-dasharray 400ms var(--ease)" }}
      />
    </svg>
  );
}

/** Horizontal meter (usage vs quota). */
export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const ratio = max > 0 ? Math.min(1, value / max) : 0;
  const tone = ratio >= 0.9 ? "var(--error)" : ratio >= 0.75 ? "var(--signal)" : "var(--fg)";
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${formatNumber(value)} of ${formatNumber(max)}`}
      className="h-2 w-full overflow-hidden rounded-full bg-input"
    >
      <div className="h-full rounded-full" style={{ width: `${Math.max(ratio * 100, value > 0 ? 1 : 0)}%`, background: tone, transition: "width 400ms var(--ease)" }} />
    </div>
  );
}
