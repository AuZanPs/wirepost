import { useEffect, useState } from "react";
import { cx } from "@/lib/cx";
import { useReducedMotion } from "@/lib/hooks";

/** The default retry schedule: delay before each of the 8 attempts. */
export const SCHEDULE = [
  { delay: "0s", label: "Immediately", seconds: 0 },
  { delay: "5s", label: "5 seconds", seconds: 5 },
  { delay: "5m", label: "5 minutes", seconds: 300 },
  { delay: "30m", label: "30 minutes", seconds: 1800 },
  { delay: "2h", label: "2 hours", seconds: 7200 },
  { delay: "5h", label: "5 hours", seconds: 18000 },
  { delay: "10h", label: "10 hours", seconds: 36000 },
  { delay: "10h", label: "10 hours", seconds: 36000 },
];

export function cumulative(i: number): number {
  return SCHEDULE.slice(0, i + 1).reduce((s, x) => s + x.seconds, 0);
}

export function humanDuration(sec: number): string {
  if (sec === 0) return "0s";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h && `${h}h`, m && `${m}m`, s && `${s}s`].filter(Boolean).join(" ");
}

const OUTCOMES = [
  { code: "503", text: "Service Unavailable", ms: "212ms", ok: false },
  { code: "---", text: "Timed out after 15s", ms: "15.0s", ok: false },
  { code: "502", text: "Bad Gateway", ms: "88ms", ok: false },
  { code: "200", text: "OK", ms: "64ms", ok: true },
];
const SUCCESS_AT = OUTCOMES.length - 1;

/**
 * Animated hero visual: a webhook failing three times and landing on the fourth attempt,
 * plotted on the real retry schedule. Static (final state) when reduced motion is requested.
 */
export function DeliveryTimeline() {
  const reduced = useReducedMotion();
  // step: number of attempts revealed so far (0..4), then a pause before looping
  const [step, setStep] = useState(reduced ? OUTCOMES.length : 0);

  useEffect(() => {
    if (reduced) {
      setStep(OUTCOMES.length);
      return;
    }
    const id = window.setInterval(() => setStep((s) => (s >= OUTCOMES.length + 3 ? 0 : s + 1)), 1100);
    return () => window.clearInterval(id);
  }, [reduced]);

  const shown = Math.min(step, OUTCOMES.length);
  const delivered = shown > SUCCESS_AT;
  const inFlight = !delivered && shown < OUTCOMES.length ? shown : -1;

  return (
    <figure className="card overflow-hidden shadow-soft" aria-label="Example delivery: three failed attempts, delivered on the fourth after 35 minutes and 5 seconds.">
      <div className="flex flex-wrap items-center justify-between gap-sm border-b border-line px-md py-sm sm:px-lg">
        <div className="flex min-w-0 items-center gap-sm">
          <span className={cx("size-2 flex-none rounded-full", delivered ? "bg-success" : "")} aria-hidden="true">
            {!delivered && <span className="live-dot" />}
          </span>
          <code className="truncate font-mono text-[12.5px] text-fg">invoice.paid</code>
          <span className="hidden truncate font-mono text-[12.5px] text-fg-faint sm:inline">→ https://api.acme.co/webhooks</span>
        </div>
        <span className="font-mono text-[11.5px] text-fg-faint">dlv_2Q8nM4kXr</span>
      </div>

      <div className="px-md pt-lg pb-md sm:px-lg" aria-hidden="true">
        <div className="relative">
          <div className="absolute top-[9px] right-[6.25%] left-[6.25%] h-px bg-line" />
          <div
            className="absolute top-[9px] left-[6.25%] h-[2px] -translate-y-[0.5px] bg-signal"
            style={{
              width: `${((delivered ? SUCCESS_AT : Math.min(shown, SCHEDULE.length - 1)) / (SCHEDULE.length - 1)) * 87.5}%`,
              transition: reduced ? undefined : "width 600ms var(--ease)",
            }}
          />
          <ol className="relative grid grid-cols-8">
            {SCHEDULE.map((s, i) => {
              const done = i < shown;
              const outcome = OUTCOMES[i];
              const skipped = delivered && i > SUCCESS_AT;
              return (
                <li key={i} className="flex flex-col items-center">
                  <span
                    className={cx(
                      "relative grid size-[19px] place-items-center rounded-full border-2 bg-bg-elevated transition-colors duration-300",
                      done && outcome?.ok && "border-success bg-success",
                      done && outcome && !outcome.ok && "border-error",
                      i === inFlight && "border-signal",
                      !done && i !== inFlight && (skipped ? "border-line" : "border-line-strong"),
                    )}
                  >
                    {i === inFlight && <span className="live-dot !size-[7px]" />}
                    {done && outcome && !outcome.ok && <span className="size-[7px] rounded-full bg-error" />}
                  </span>
                  <span className={cx("mt-sm font-mono text-[11px] font-medium sm:text-[12px]", skipped ? "text-fg-faint/60 line-through" : "text-fg")}>{s.delay}</span>
                  <span className="mt-[2px] hidden font-mono text-[10.5px] text-fg-faint sm:block">#{i + 1}</span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      <div className="border-t border-line bg-bg-deep px-md py-md font-mono text-[11.5px] sm:px-lg sm:text-[12.5px]">
        <ul className="space-y-[6px]" aria-label="Attempt log">
          {OUTCOMES.map((o, i) => {
            const visible = i < shown;
            return (
              <li
                key={i}
                className={cx(
                  "grid grid-cols-[28px_72px_minmax(0,1fr)_auto] items-baseline gap-x-sm transition-opacity duration-300 sm:grid-cols-[32px_92px_minmax(0,1fr)_64px_auto]",
                  visible ? "opacity-100" : "opacity-0",
                )}
                aria-hidden={!visible}
              >
                <span className="text-fg-faint">#{i + 1}</span>
                <span className="text-fg-faint tabular">T+{humanDuration(cumulative(i))}</span>
                <span className="truncate">
                  <span className={o.ok ? "text-success" : "text-error"}>{o.code}</span> <span className="text-fg-muted">{o.text}</span>
                </span>
                <span className="hidden text-right text-fg-faint tabular sm:block">{o.ms}</span>
                <span className={cx("text-right", o.ok ? "text-success" : "text-fg-faint")}>{o.ok ? "delivered" : `retry +${SCHEDULE[i + 1]?.delay}`}</span>
              </li>
            );
          })}
        </ul>
        <p className={cx("mt-md border-t border-line pt-sm text-fg-muted transition-opacity duration-300", delivered ? "opacity-100" : "opacity-0")}>
          Delivered after <span className="text-fg">{humanDuration(cumulative(SUCCESS_AT))}</span> and 4 attempts. Same <span className="text-fg">webhook-id</span> on every try.
        </p>
      </div>
    </figure>
  );
}
