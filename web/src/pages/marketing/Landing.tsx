import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  Activity,
  ArrowRight,
  Boxes,
  FileClock,
  Fingerprint,
  History,
  KeyRound,
  LayoutPanelTop,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { DeliveryTimeline, SCHEDULE, cumulative, humanDuration } from "@/components/marketing/DeliveryTimeline";
import { IntervalToggle, PriceComparisonLine, PricingCards } from "@/components/marketing/Pricing";
import { landingSamples } from "@/components/marketing/samples";
import { CodeTabs } from "@/components/ui/Code";
import { useDocumentTitle } from "@/lib/hooks";
import type { BillingInterval } from "@/lib/api";
import { FAQ, Faq } from "./faq";

function SectionHead({ index, eyebrow, title, children, id }: { index: string; eyebrow: string; title: ReactNode; children?: ReactNode; id?: string }) {
  return (
    <div className="grid gap-md border-t border-line pt-lg md:grid-cols-[180px_1fr]">
      <p className="eyebrow">
        <span className="text-fg">{index}</span> / {eyebrow}
      </p>
      <div>
        <h2 id={id} className="max-w-[44rem] text-[clamp(30px,4.6vw,52px)] leading-[1.02] font-semibold tracking-[-0.035em] text-balance">
          {title}
        </h2>
        {children && <div className="mt-md max-w-[40rem] text-[16px] text-fg-muted text-pretty">{children}</div>}
      </div>
    </div>
  );
}

function Hero() {
  return (
    <section className="wrap pt-xl pb-2xl sm:pt-2xl" aria-labelledby="hero-title">
      <div className="anim-rise flex flex-wrap items-center gap-sm">
        <span className="chip">
          <span className="live-dot !size-[6px]" aria-hidden="true" /> asia-southeast2 · Jakarta
        </span>
        <span className="chip">Standard Webhooks</span>
      </div>
      <h1 id="hero-title" className="anim-rise mt-lg text-[clamp(52px,11.5vw,148px)] leading-[0.9] font-semibold tracking-[-0.055em] text-balance">
        Webhooks that <span className="font-quote font-normal tracking-[-0.03em] italic">arrive.</span>
      </h1>
      <div className="mt-xl grid gap-xl lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-end">
        <div className="anim-rise">
          <p className="max-w-[34rem] text-[18px] leading-[1.55] text-fg-muted text-pretty">
            Signed, retried, replayable webhook delivery for your product. Publish an event once and Wirepost signs it, fans it out to every customer endpoint, retries for 28 hours and logs every
            attempt. Built on Google Cloud, with a region in Jakarta.
          </p>
          <div className="mt-xl flex flex-wrap gap-sm">
            <Link to="/signup" className="btn btn-signal">
              Start free <ArrowRight aria-hidden="true" />
            </Link>
            <Link to="/docs" className="btn btn-secondary">
              Read the quickstart
            </Link>
          </div>
          <p className="mt-md font-mono text-[12px] text-fg-faint">50,000 messages a month free. No card required.</p>
        </div>
        <DeliveryTimeline />
      </div>
    </section>
  );
}

const TICKER = [
  ["invoice.paid", "200", "64ms"],
  ["customer.created", "200", "41ms"],
  ["subscription.renewed", "503", "retry +5s"],
  ["order.shipped", "200", "118ms"],
  ["payout.settled", "204", "37ms"],
  ["user.deleted", "200", "52ms"],
  ["refund.issued", "timeout", "retry +5m"],
  ["invoice.overdue", "200", "73ms"],
];

function Ticker() {
  const row = (
    <ul className="flex flex-none items-center gap-2xl pr-2xl">
      {TICKER.map(([t, c, d]) => (
        <li key={t} className="flex items-center gap-sm font-mono text-[12.5px] whitespace-nowrap">
          <span className="text-fg">{t}</span>
          <span className={c!.startsWith("2") ? "text-success" : "text-error"}>{c}</span>
          <span className="text-fg-faint">{d}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="overflow-hidden border-y border-line bg-bg-deep py-md" aria-hidden="true">
      <div className="anim-marquee flex w-max hover:[animation-play-state:paused]">
        {row}
        {row}
      </div>
    </div>
  );
}

function Numbers() {
  const items = [
    ["8", "attempts per delivery"],
    ["28h", "before we give up"],
    ["24h", "secret rotation overlap"],
    ["4 KiB", "of every response kept"],
  ];
  return (
    <section className="wrap py-2xl" aria-label="Delivery guarantees">
      <dl className="grid grid-cols-2 gap-y-xl md:grid-cols-4">
        {items.map(([n, l]) => (
          <div key={l} className="border-l border-line pl-md">
            <dt className="sr-only">{l}</dt>
            <dd>
              <span className="block text-[clamp(40px,6vw,72px)] leading-none font-semibold tracking-[-0.045em] tabular">{n}</span>
              <span className="mt-sm block text-[14px] text-fg-muted">{l}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const STEPS = [
  { n: "01", title: "Publish once", body: "POST one event per occurrence to your app. Idempotency keys make retries on your side safe.", detail: "POST /v1/apps/{app}/messages" },
  { n: "02", title: "Fan out", body: "Wirepost matches the event type against every endpoint your customer subscribed and creates one delivery each.", detail: "1 message → n deliveries" },
  { n: "03", title: "Sign", body: "Each request carries webhook-id, webhook-timestamp and an HMAC-SHA256 signature receivers can verify.", detail: "webhook-signature: v1,…" },
  { n: "04", title: "Retry", body: "Non-2xx responses and timeouts are retried with exponential backoff and jitter for up to 28 hours.", detail: "0s 5s 5m 30m 2h 5h 10h 10h" },
  { n: "05", title: "Log and replay", body: "Every attempt is stored with status, latency and response body. Retry one, or recover everything since an outage.", detail: "POST …/recover {since}" },
];

function HowItWorks() {
  return (
    <section className="wrap py-2xl" aria-labelledby="how-title">
      <SectionHead index="01" eyebrow="How it works" title="One API call in. Every endpoint served." id="how-title">
        You keep publishing events the way you already think about them. Wirepost owns the part that breaks at 3am: queues, signatures, retries and the paper trail.
      </SectionHead>
      <ol className="mt-2xl grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-5">
        {STEPS.map((s) => (
          <li key={s.n} className="flex flex-col bg-bg-elevated p-lg">
            <span className="font-mono text-[12px] text-fg-faint">{s.n}</span>
            <h3 className="mt-xl text-[20px] font-semibold tracking-[-0.02em]">{s.title}</h3>
            <p className="mt-sm flex-1 text-[14px] text-fg-muted">{s.body}</p>
            <code className="mt-lg block truncate border-t border-line pt-sm font-mono text-[11.5px] text-fg-muted" title={s.detail}>
              {s.detail}
            </code>
          </li>
        ))}
      </ol>
    </section>
  );
}

const FEATURES: Array<{ icon: ReactNode; title: string; body: string }> = [
  { icon: <Fingerprint />, title: "Standard Webhooks signing", body: "HMAC-SHA256 signatures your customers can verify with any Standard Webhooks library. Rotate secrets with a 24-hour overlap." },
  { icon: <Timer />, title: "Backoff with jitter", body: "Eight attempts on a fixed exponential schedule with jitter, so a recovering endpoint is not hit by a thundering herd." },
  { icon: <KeyRound />, title: "Idempotency keys", body: "Send the same Idempotency-Key or eventId twice and you get the original message back, never a duplicate delivery." },
  { icon: <History />, title: "Replay and recover", body: "Retry a single delivery, or re-queue every failure to an endpoint since a timestamp after your customer fixes an outage." },
  { icon: <LayoutPanelTop />, title: "Embeddable customer portal", body: "Mint a short-lived portal token and your customers manage their own endpoints, secrets and retries. No support tickets." },
  { icon: <FileClock />, title: "Every attempt, logged", body: "Status code, duration, response headers and the first 4 KiB of the body for each attempt, searchable by status and endpoint." },
  { icon: <ShieldCheck />, title: "SSRF protection", body: "Private, loopback and metadata addresses are blocked at connect time, after DNS resolution, so endpoints cannot reach your network." },
  { icon: <Activity />, title: "OpenTelemetry built in", body: "Traces from publish to final attempt and metrics for attempts, outcomes and latency, exported over OTLP to your stack." },
  { icon: <Boxes />, title: "Terraform on your GCP", body: "Cloud Run, Pub/Sub and Cloud SQL modules. Run Wirepost in your own Google Cloud project when data must stay with you." },
];

function Features() {
  return (
    <section id="features" className="wrap scroll-mt-20 py-2xl" aria-labelledby="features-title">
      <SectionHead index="02" eyebrow="Features" title="The boring parts, done properly." id="features-title">
        Everything a webhook platform needs before a customer trusts it, with no add-on pricing for the basics.
      </SectionHead>
      <ul className="mt-2xl grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f, i) => (
          <li key={f.title} className="bg-bg-elevated p-lg">
            <div className="flex items-center justify-between">
              <span className="grid size-10 place-items-center rounded-lg border border-line text-fg [&_svg]:size-[18px]" aria-hidden="true">
                {f.icon}
              </span>
              <span className="font-mono text-[11.5px] text-fg-faint">{String(i + 1).padStart(2, "0")}</span>
            </div>
            <h3 className="mt-lg text-[17px] font-semibold tracking-[-0.01em]">{f.title}</h3>
            <p className="mt-sm text-[14px] text-fg-muted">{f.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Schedule() {
  return (
    <section className="wrap py-2xl" aria-labelledby="schedule-title">
      <SectionHead index="03" eyebrow="Retry schedule" title="Patient for 28 hours. Then honest about it." id="schedule-title">
        Each delay is measured from the previous attempt. After the eighth failure the delivery is marked failed, and an endpoint that keeps failing for days is disabled automatically with a reason you
        can see.
      </SectionHead>
      <div className="mt-2xl overflow-x-auto rounded-xl border border-line">
        <table className="table min-w-[560px]">
          <thead>
            <tr>
              <th scope="col">Attempt</th>
              <th scope="col">Delay</th>
              <th scope="col">Time since publish</th>
              <th scope="col" className="w-[40%]">
                <span className="sr-only">Position on timeline</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {SCHEDULE.map((s, i) => {
              const total = cumulative(i);
              const pct = (Math.log10(total + 1) / Math.log10(cumulative(SCHEDULE.length - 1) + 1)) * 100;
              return (
                <tr key={i}>
                  <td className="font-mono text-[13px]">#{i + 1}</td>
                  <td className="text-fg">{s.label}</td>
                  <td className="font-mono text-[13px] text-fg-muted tabular">{humanDuration(total)}</td>
                  <td aria-hidden="true">
                    <div className="relative h-[6px] rounded-full bg-input">
                      <span className="absolute top-1/2 size-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-signal" style={{ left: `${Math.max(pct, 1.5)}%` }} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Code() {
  return (
    <section className="wrap py-2xl" aria-labelledby="code-title">
      <SectionHead index="04" eyebrow="Developer experience" title="Publish in one request. Verify in twelve lines." id="code-title">
        No SDK required. Any HTTP client can publish, and receivers verify with the HMAC primitives already in their language. Standard Webhooks libraries work out of the box.
      </SectionHead>
      <CodeTabs samples={landingSamples} label="Code sample language" className="mt-2xl" />
    </section>
  );
}

function Quote() {
  return (
    <section className="border-y border-line bg-bg-deep" aria-label="Principle">
      <div className="wrap py-2xl">
        <blockquote className="max-w-[56rem] font-quote text-[clamp(28px,4.4vw,52px)] leading-[1.15] tracking-[-0.01em] text-fg text-balance">
          “Your customers should never have to ask whether the webhook was sent. They should be able to look it up.”
        </blockquote>
        <p className="eyebrow mt-lg">The Wirepost design principle</p>
      </div>
    </section>
  );
}

function Pricing() {
  const [interval, setInterval] = useState<BillingInterval>("month");
  return (
    <section id="pricing" className="wrap scroll-mt-20 py-2xl" aria-labelledby="pricing-title">
      <SectionHead index="05" eyebrow="Pricing" title="Priced in steps, not cliffs." id="pricing-title">
        All prices in USD. Every plan gets signing, retries, replay and the full delivery log.
      </SectionHead>
      <div className="mt-xl flex flex-wrap items-center justify-between gap-md">
        <IntervalToggle value={interval} onChange={setInterval} />
        <Link to="/pricing" className="link text-[14px] font-medium">
          Compare every feature
        </Link>
      </div>
      <div className="mt-lg">
        <PricingCards interval={interval} />
      </div>
      <div className="mt-xl">
        <PriceComparisonLine />
      </div>
    </section>
  );
}

function CallToAction() {
  return (
    <section className="wrap py-2xl" aria-labelledby="cta-title">
      <div className="rounded-xl border border-line p-xl sm:p-2xl">
        <h2 id="cta-title" className="max-w-[40rem] text-[clamp(34px,5vw,60px)] leading-[0.98] font-semibold tracking-[-0.04em]">
          Ship webhooks your customers can trust this afternoon.
        </h2>
        <div className="mt-xl flex flex-wrap gap-sm">
          <Link to="/signup" className="btn btn-primary">
            Create a free account
          </Link>
          <Link to="/docs" className="btn btn-secondary">
            Five-minute quickstart
          </Link>
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  useDocumentTitle("");
  return (
    <>
      <Hero />
      <Ticker />
      <Numbers />
      <HowItWorks />
      <Features />
      <Schedule />
      <Quote />
      <Code />
      <Pricing />
      <section id="faq" className="wrap scroll-mt-20 py-2xl" aria-labelledby="faq-title">
        <SectionHead index="06" eyebrow="FAQ" title="Questions teams ask before switching." id="faq-title" />
        <Faq items={FAQ} className="mt-2xl" />
      </section>
      <CallToAction />
    </>
  );
}
