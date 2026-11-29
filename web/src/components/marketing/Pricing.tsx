import { Link } from "react-router";
import { Check } from "lucide-react";
import { cx } from "@/lib/cx";
import { config } from "@/config";
import { Segmented } from "@/components/ui/Tabs";
import type { BillingInterval } from "@/lib/api";

export interface PlanDef {
  key: "free" | "starter" | "growth" | "enterprise";
  name: string;
  monthly: number | null;
  tagline: string;
  messages: string;
  retention: string;
  features: string[];
  highlight?: boolean;
}

export const PLANS: PlanDef[] = [
  {
    key: "free",
    name: "Free",
    monthly: 0,
    tagline: "For side projects and staging.",
    messages: "50,000 messages / mo",
    retention: "7-day log retention",
    features: ["Unlimited applications and endpoints", "Standard Webhooks signing", "8 retries over 28 hours", "Delivery log and replay"],
  },
  {
    key: "starter",
    name: "Starter",
    monthly: 19,
    tagline: "For your first paying customers.",
    messages: "500,000 messages / mo",
    retention: "30-day log retention",
    features: ["Everything in Free", "Embeddable customer portal", "Recover failed since any time", "Email support"],
    highlight: true,
  },
  {
    key: "growth",
    name: "Growth",
    monthly: 149,
    tagline: "For products where webhooks are the API.",
    messages: "5,000,000 messages / mo",
    retention: "90-day log retention",
    features: ["Everything in Starter", "SSO for your team", "Priority support", "Per-endpoint rate limits at scale"],
  },
  {
    key: "enterprise",
    name: "Enterprise",
    monthly: null,
    tagline: "For regulated and high-volume teams.",
    messages: "Custom volume",
    retention: "Custom retention",
    features: ["Dedicated region or your own GCP project", "Uptime SLA", "Security review and DPA", "Named engineer on call"],
  },
];

export function priceFor(plan: PlanDef, interval: BillingInterval): { amount: string; unit: string; note?: string } {
  if (plan.monthly === null) return { amount: "Custom", unit: "" };
  if (plan.monthly === 0) return { amount: "$0", unit: "forever" };
  if (interval === "month") return { amount: `$${plan.monthly}`, unit: "/ month" };
  const yearly = plan.monthly * 10;
  return { amount: `$${yearly.toLocaleString("en-US")}`, unit: "/ year", note: `$${(yearly / 12).toFixed(2)} per month, 2 months free` };
}

function planCta(plan: PlanDef, interval: BillingInterval) {
  if (plan.key === "enterprise") {
    return config.contactEmail
      ? { href: `mailto:${config.contactEmail}?subject=${encodeURIComponent("Wirepost Enterprise")}`, label: "Contact sales", external: true }
      : { href: "/docs#self-hosting", label: "Self-host with Terraform", external: false };
  }
  if (plan.key === "free") return { href: "/signup", label: "Start free", external: false };
  return { href: `/signup?plan=${plan.key}&interval=${interval}`, label: `Start with ${plan.name}`, external: false };
}

export function IntervalToggle({ value, onChange }: { value: BillingInterval; onChange: (v: BillingInterval) => void }) {
  return (
    <div className="flex items-center gap-sm">
      <Segmented
        label="Billing interval"
        value={value}
        onChange={onChange}
        options={[
          { key: "month", label: "Monthly" },
          { key: "year", label: "Annual" },
        ]}
      />
      <span className="font-mono text-[12px] text-fg-muted">2 months free on annual</span>
    </div>
  );
}

export function PricingCards({ interval }: { interval: BillingInterval }) {
  return (
    <div className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
      {PLANS.map((p) => {
        const price = priceFor(p, interval);
        const cta = planCta(p, interval);
        const ctaClass = cx("btn mt-lg w-full", p.highlight ? "btn-primary" : "btn-secondary");
        return (
          <article key={p.key} className="relative flex flex-col bg-bg-elevated p-lg" aria-labelledby={`plan-${p.key}`}>
            <div className="flex items-center justify-between">
              <h3 id={`plan-${p.key}`} className="text-[15px] font-semibold">
                {p.name}
              </h3>
              {p.highlight && <span className="chip !bg-accent !text-on-accent">Most picked</span>}
            </div>
            <p className="mt-xs text-[13.5px] text-fg-muted">{p.tagline}</p>
            <p className="mt-lg flex items-baseline gap-1">
              <span className="text-[40px] leading-none font-semibold tracking-[-0.03em] tabular">{price.amount}</span>
              {price.unit && <span className="text-[13px] text-fg-faint">{price.unit}</span>}
            </p>
            <p className="mt-1 h-5 font-mono text-[11.5px] text-fg-faint">{price.note ?? (p.monthly ? "Billed monthly, cancel any time" : p.monthly === 0 ? "No card required" : "Annual contract")}</p>
            <dl className="mt-lg space-y-1 border-y border-line py-md font-mono text-[12.5px]">
              <div className="flex justify-between gap-sm">
                <dt className="sr-only">Volume</dt>
                <dd className="text-fg">{p.messages}</dd>
              </div>
              <div className="flex justify-between gap-sm">
                <dt className="sr-only">Retention</dt>
                <dd className="text-fg-muted">{p.retention}</dd>
              </div>
            </dl>
            <ul className="mt-md flex-1 space-y-sm text-[13.5px]">
              {p.features.map((f) => (
                <li key={f} className="flex gap-sm text-fg-muted">
                  <Check className="mt-[3px] size-[14px] flex-none text-fg" aria-hidden="true" />
                  {f}
                </li>
              ))}
            </ul>
            {cta.external ? (
              <a href={cta.href} className={ctaClass}>
                {cta.label}
              </a>
            ) : (
              <Link to={cta.href} className={ctaClass}>
                {cta.label}
              </Link>
            )}
          </article>
        );
      })}
    </div>
  );
}

export function PriceComparisonLine() {
  return (
    <p className="max-w-[46rem] font-quote text-[20px] leading-[1.45] text-fg-muted italic sm:text-[22px]">
      Most hosted webhook platforms jump from a free tier straight to roughly $490 a month. Wirepost has a $19 and a $149 step in between, so you pay for the volume you actually send.
    </p>
  );
}
