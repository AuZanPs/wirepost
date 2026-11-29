import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Clock, RotateCw } from "lucide-react";
import type { Attempt, DeliveryDetail } from "@/lib/api";
import { errorMessage } from "@/lib/api";
import { formatDateTime, formatMs, prettyJson } from "@/lib/format";
import { cx } from "@/lib/cx";
import { Drawer } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { StatusBadge, StatusCode } from "@/components/ui/Badge";
import { CodeBlock } from "@/components/ui/Code";
import { Mono } from "@/components/ui/Copy";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import type { DeliveriesAdapter } from "../adapters";

const TRIGGER_LABEL: Record<string, string> = { scheduled: "Scheduled", manual: "Manual retry", recover: "Recovery" };

function attemptOk(a: Attempt) {
  return a.statusCode !== null && a.statusCode >= 200 && a.statusCode < 300 && !a.error;
}

function AttemptItem({ a, last, defaultOpen }: { a: Attempt; last: boolean; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const ok = attemptOk(a);
  const hasDetail = !!a.responseBody || !!a.error || Object.keys(a.responseHeaders ?? {}).length > 0;
  return (
    <li className="relative pl-[34px]">
      {!last && <span aria-hidden="true" className="absolute top-[22px] bottom-[-6px] left-[11px] w-px bg-line" />}
      <span
        aria-hidden="true"
        className={cx(
          "absolute top-[6px] left-0 grid size-[23px] place-items-center rounded-full border font-mono text-[10.5px] font-semibold",
          ok ? "border-success bg-bg-elevated text-success" : "border-error bg-bg-elevated text-error",
        )}
      >
        {a.attemptNumber}
      </span>
      <div className="rounded-lg border border-line">
        <button
          type="button"
          className="flex w-full flex-wrap items-center gap-x-md gap-y-1 px-md py-sm text-left disabled:cursor-default"
          aria-expanded={hasDetail ? open : undefined}
          disabled={!hasDetail}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="text-[13.5px] font-semibold">Attempt {a.attemptNumber}</span>
          <StatusCode code={a.statusCode} />
          <span className="font-mono text-[12.5px] text-fg-muted tabular">{formatMs(a.durationMs)}</span>
          <span className="chip !h-[22px]">{TRIGGER_LABEL[a.trigger] ?? a.trigger}</span>
          <span className="ml-auto flex items-center gap-sm text-[12.5px] text-fg-faint">
            <RelativeTime iso={a.createdAt} />
            {hasDetail && <ChevronDown className={cx("size-4 transition-transform duration-150", open && "rotate-180")} aria-hidden="true" />}
          </span>
        </button>
        {open && hasDetail && (
          <div className="space-y-sm border-t border-line px-md py-sm">
            {a.error && (
              <p className="font-mono text-[12.5px] break-words text-error">
                <span className="text-fg-faint">error </span>
                {a.error}
              </p>
            )}
            {Object.keys(a.responseHeaders ?? {}).length > 0 && (
              <CodeBlock
                lang="http"
                copy={false}
                maxHeight={160}
                code={Object.entries(a.responseHeaders)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join("\n")}
              />
            )}
            {a.responseBody && <CodeBlock lang={looksJson(a.responseBody) ? "json" : "text"} code={maybePretty(a.responseBody)} maxHeight={240} title="Response body (first 4 KiB)" />}
          </div>
        )}
      </div>
    </li>
  );
}

function looksJson(s: string) {
  const t = s.trim();
  return t.startsWith("{") || t.startsWith("[");
}
function maybePretty(s: string) {
  if (!looksJson(s)) return s;
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

export function AttemptTimeline({ delivery }: { delivery: DeliveryDetail }) {
  const attempts = [...(delivery.attemptLog ?? [])].sort((a, b) => b.attemptNumber - a.attemptNumber || b.createdAt.localeCompare(a.createdAt));
  const upcoming = delivery.nextAttemptAt && (delivery.status === "pending" || delivery.status === "failed" || delivery.status === "sending");
  if (!attempts.length && !upcoming) return <p className="text-[13px] text-fg-faint">No attempts yet. The first one runs immediately after publishing.</p>;
  return (
    <ol className="space-y-sm" aria-label="Attempts, newest first">
      {upcoming && (
        <li className="relative pl-[34px]">
          {attempts.length > 0 && <span aria-hidden="true" className="absolute top-[22px] bottom-[-6px] left-[11px] w-px border-l border-dashed border-line-strong" />}
          <span aria-hidden="true" className="absolute top-[8px] left-[4px] grid size-[15px] place-items-center">
            <span className="live-dot" />
          </span>
          <div className="flex flex-wrap items-center gap-x-md gap-y-1 rounded-lg border border-dashed border-line-strong px-md py-sm text-[13px]">
            <Clock className="size-4 text-signal" aria-hidden="true" />
            <span className="font-semibold">Next attempt</span>
            <span className="text-fg-muted">
              <RelativeTime iso={delivery.nextAttemptAt} />
            </span>
            <span className="ml-auto font-mono text-[12px] text-fg-faint">{formatDateTime(delivery.nextAttemptAt)}</span>
          </div>
        </li>
      )}
      {attempts.map((a, i) => (
        <AttemptItem key={a.id} a={a} last={i === attempts.length - 1} defaultOpen={i === 0} />
      ))}
    </ol>
  );
}

export function DeliveryDrawer({ adapter, deliveryId, onClose }: { adapter: DeliveriesAdapter; deliveryId: string | null; onClose: () => void }) {
  const open = !!deliveryId;
  const id = deliveryId ?? "";
  const qc = useQueryClient();
  const toast = useToast();
  const d = useQuery({
    queryKey: [...adapter.scope, "delivery", id],
    queryFn: () => adapter.get(id),
    enabled: open,
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "pending" || s === "sending" ? 4000 : false;
    },
  });
  const retry = useMutation({
    mutationFn: () => adapter.retry(id),
    onSuccess: () => {
      toast({ tone: "success", title: "Retry queued", description: "A manual attempt will run right away." });
      qc.invalidateQueries({ queryKey: [...adapter.scope, "delivery", id] });
      qc.invalidateQueries({ queryKey: [...adapter.scope, "deliveries"] });
    },
    onError: (e) => toast({ tone: "error", title: "Could not retry", description: errorMessage(e) }),
  });
  const v = d.data;
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={v ? v.eventType : "Delivery"}
      description={v ? <span className="font-mono text-[12px]">{v.id}</span> : undefined}
      footer={
        v && (
          <>
            <span className="mr-auto text-[12.5px] text-fg-faint">
              {v.status === "sending" ? "An attempt is in flight." : v.status === "canceled" ? "Canceled deliveries can still be retried." : "Retrying sends a new attempt now."}
            </span>
            <Button variant="primary" icon={<RotateCw aria-hidden="true" />} loading={retry.isPending} disabled={v.status === "sending"} onClick={() => retry.mutate()}>
              Retry now
            </Button>
          </>
        )
      }
    >
      {d.isLoading && (
        <div className="space-y-md p-lg">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}
      {d.isError && <ErrorState error={d.error} onRetry={() => d.refetch()} />}
      {v && (
        <>
          <section className="border-b border-line px-lg py-lg">
            <div className="flex flex-wrap items-center gap-sm">
              <StatusBadge status={v.status} />
              <span className="chip">
                {v.attempts} attempt{v.attempts === 1 ? "" : "s"}
              </span>
              {v.lastStatusCode !== null && (
                <span className="chip">
                  last <StatusCode code={v.lastStatusCode} />
                </span>
              )}
            </div>
            <dl className="mt-lg grid grid-cols-1 gap-x-lg gap-y-md text-[13.5px] sm:grid-cols-2">
              <div className="min-w-0 sm:col-span-2">
                <dt className="eyebrow mb-1">Endpoint</dt>
                <dd className="truncate font-mono text-[13px]" title={v.endpointUrl}>
                  {v.endpointUrl}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="eyebrow mb-1">Message</dt>
                <dd>
                  <Mono value={v.messageId} />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="eyebrow mb-1">Endpoint ID</dt>
                <dd>
                  <Mono value={v.endpointId} />
                </dd>
              </div>
              <div>
                <dt className="eyebrow mb-1">Created</dt>
                <dd>{formatDateTime(v.createdAt)}</dd>
              </div>
              <div>
                <dt className="eyebrow mb-1">Last update</dt>
                <dd>
                  <RelativeTime iso={v.updatedAt} />
                </dd>
              </div>
            </dl>
            {v.lastError && <p className="mt-md rounded-lg bg-bg-deep px-md py-sm font-mono text-[12.5px] break-words text-error">{v.lastError}</p>}
          </section>
          <section className="border-b border-line px-lg py-lg">
            <h3 className="mb-md text-[14px] font-semibold">Attempt timeline</h3>
            <AttemptTimeline delivery={v} />
          </section>
          {v.requestHeaders && Object.keys(v.requestHeaders).length > 0 && (
            <section className="border-b border-line px-lg py-lg">
              <h3 className="mb-md text-[14px] font-semibold">Request headers</h3>
              <CodeBlock
                lang="http"
                code={Object.entries(v.requestHeaders)
                  .map(([k, val]) => `${k}: ${val}`)
                  .join("\n")}
              />
            </section>
          )}
          {v.payload !== undefined && (
            <section className="px-lg py-lg">
              <h3 className="mb-md text-[14px] font-semibold">Payload</h3>
              <CodeBlock lang="json" code={prettyJson(v.payload)} maxHeight={420} />
            </section>
          )}
        </>
      )}
    </Drawer>
  );
}
