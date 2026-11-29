import { Moon, Sun } from "lucide-react";
import { Link } from "react-router";
import { useMode } from "@/lib/mode";
import { cx } from "@/lib/cx";

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cx("size-7", className)} aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-accent" />
      <path d="M7 20.5h6.5l4.5-9h4" fill="none" className="stroke-on-accent" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="24.5" cy="11.5" r="3.2" className="fill-signal" />
    </svg>
  );
}

export function Wordmark({ to = "/", className, suffix }: { to?: string; className?: string; suffix?: string }) {
  return (
    <Link to={to} className={cx("inline-flex items-center gap-[10px] rounded-md", className)} aria-label="Wirepost home">
      <Mark />
      <span className="font-brand text-[21px] leading-none tracking-[-0.01em] text-fg">Wirepost</span>
      {suffix && <span className="font-mono text-[11px] tracking-[0.08em] text-fg-faint uppercase">{suffix}</span>}
    </Link>
  );
}

export function ModeToggle({ className }: { className?: string }) {
  const { mode, toggle } = useMode();
  const next = mode === "dark" ? "light" : "dark";
  return (
    <button type="button" onClick={toggle} className={cx("btn btn-ghost btn-sm btn-icon", className)} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      {mode === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </button>
  );
}
