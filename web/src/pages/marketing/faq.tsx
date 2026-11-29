import { ChevronDown } from "lucide-react";
import { cx } from "@/lib/cx";

export const FAQ: Array<{ q: string; a: string }> = [
  { q: "What counts as a message?", a: "One published event counts as one message, no matter how many endpoints it fans out to or how many retries it takes." },
  { q: "Is the signing compatible with Standard Webhooks?", a: "Yes. Requests carry webhook-id, webhook-timestamp and webhook-signature headers, so any Standard Webhooks verification library works." },
  { q: "Where is my data stored?", a: "On Google Cloud in asia-southeast2 (Jakarta). Enterprise customers can get a dedicated region or deploy into their own GCP project with Terraform." },
  { q: "What happens when an endpoint keeps failing?", a: "Each delivery is attempted eight times over about 28 hours. An endpoint that fails for days is disabled automatically, with the reason shown in the dashboard and portal." },
  { q: "Can my customers manage their own endpoints?", a: "Yes. Mint a short-lived portal token and send them to the hosted portal, where they can add endpoints, rotate secrets and retry deliveries." },
  { q: "Can I self-host?", a: "Yes. Wirepost ships as one Go binary with Terraform modules for Cloud Run, Pub/Sub and Cloud SQL, plus a Postgres-only mode for local or small deployments." },
];

export function Faq({ items, className }: { items: Array<{ q: string; a: string }>; className?: string }) {
  return (
    <div className={cx("divide-y divide-line border-y border-line", className)}>
      {items.map((f) => (
        <details key={f.q} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-md py-md text-[17px] font-semibold [&::-webkit-details-marker]:hidden">
            {f.q}
            <ChevronDown className="size-5 flex-none text-fg-faint transition-transform duration-150 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p className="max-w-[44rem] pb-md text-[15px] text-fg-muted">{f.a}</p>
        </details>
      ))}
    </div>
  );
}
