import { useQueryClient } from "@tanstack/react-query";
import { Inbox, RefreshCw } from "lucide-react";
import type { Delivery, DeliveryStatus, Endpoint } from "@/lib/api";
import { useCursorList } from "@/lib/pagination";
import { useParamState } from "@/lib/params";
import { hostOf } from "@/lib/format";
import { cx } from "@/lib/cx";
import { StatusBadge, StatusCode } from "@/components/ui/Badge";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { EmptyState, ErrorState, LoadMore, SkeletonRows } from "@/components/ui/States";
import type { DeliveriesAdapter } from "../adapters";
import { DeliveryDrawer } from "./DeliveryDrawer";

const STATUSES: DeliveryStatus[] = ["pending", "sending", "succeeded", "failed", "canceled"];

export function DeliveriesPanel({ adapter, endpoints, title = "Deliveries" }: { adapter: DeliveriesAdapter; endpoints: Endpoint[]; title?: string }) {
  const qc = useQueryClient();
  const [status, setStatus] = useParamState("status");
  const [endpointId, setEndpointId] = useParamState("endpointId");
  const [selected, setSelected] = useParamState("delivery");
  const statusFilter = STATUSES.includes(status as DeliveryStatus) ? (status as DeliveryStatus) : undefined;

  const list = useCursorList<Delivery>(
    [...adapter.scope, "deliveries", { status: statusFilter ?? null, endpointId: endpointId ?? null }],
    (cursor) => adapter.list({ cursor, limit: 50, status: statusFilter, endpointId: endpointId ?? undefined }),
    { refetchInterval: 15_000 },
  );

  const filtered = !!statusFilter || !!endpointId;
  const inFlight = list.items.some((d) => d.status === "pending" || d.status === "sending");

  return (
    <div>
      <div className="mb-md flex flex-wrap items-end justify-between gap-md">
        <div>
          <h2 className="flex items-center gap-sm text-[18px] font-semibold tracking-[-0.01em]">
            {title}
            {inFlight && (
              <span className="inline-flex items-center gap-[6px] font-mono text-[11.5px] font-medium text-fg-muted">
                <span className="live-dot" aria-hidden="true" /> delivering
              </span>
            )}
          </h2>
          <p className="text-[14px] text-fg-muted">One row per message and endpoint pair, with every attempt inside.</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-sm sm:w-auto">
          <label className="sr-only" htmlFor="filter-status">
            Status
          </label>
          <select id="filter-status" className="input input-sm min-w-0 flex-1 sm:w-[150px] sm:flex-none" value={statusFilter ?? ""} onChange={(e) => setStatus(e.target.value || null)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s[0]!.toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="filter-endpoint">
            Endpoint
          </label>
          <select
            id="filter-endpoint"
            className="input input-sm min-w-0 flex-1 font-mono sm:w-[230px] sm:flex-none"
            value={endpointId ?? ""}
            onChange={(e) => setEndpointId(e.target.value || null)}
          >
            <option value="">All endpoints</option>
            {endpointId && !endpoints.some((e) => e.id === endpointId) && <option value={endpointId}>{endpointId}</option>}
            {endpoints.map((e) => (
              <option key={e.id} value={e.id}>
                {hostOf(e.url)}
                {e.description ? ` · ${e.description}` : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-sm btn-icon"
            aria-label="Refresh deliveries"
            onClick={() => qc.invalidateQueries({ queryKey: [...adapter.scope, "deliveries"] })}
          >
            <RefreshCw aria-hidden="true" className={cx(list.isFetching && !list.isFetchingNextPage && "animate-spin motion-reduce:animate-none")} />
          </button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="hidden grid-cols-[120px_minmax(0,1fr)_80px_64px_120px] gap-md border-b border-line bg-bg-deep px-md py-[10px] md:grid" aria-hidden="true">
          {["Status", "Event and endpoint", "Attempts", "Code", "Updated"].map((h) => (
            <span key={h} className="font-mono text-[11.5px] font-medium tracking-[0.06em] text-fg-faint uppercase last:text-right">
              {h}
            </span>
          ))}
        </div>
        {list.isLoading && <SkeletonRows rows={6} cols={5} />}
        {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
        {list.isSuccess && list.items.length === 0 && (
          <EmptyState icon={<Inbox aria-hidden="true" />} title={filtered ? "No deliveries match these filters" : "No deliveries yet"}>
            {filtered ? "Try another status or endpoint." : "Deliveries appear here as soon as a message is published to a subscribed endpoint."}
          </EmptyState>
        )}
        {list.items.length > 0 && (
          <ul className="divide-y divide-line" aria-label="Deliveries">
            {list.items.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => setSelected(d.id)}
                  className={cx(
                    "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-md gap-y-1 px-md py-[12px] text-left transition-colors duration-150 hover:bg-bg-deep focus-visible:-outline-offset-2 md:grid-cols-[120px_minmax(0,1fr)_80px_64px_120px]",
                    selected === d.id && "bg-bg-deep",
                  )}
                >
                  <span className="order-2 md:order-none">
                    <StatusBadge status={d.status} />
                  </span>
                  <span className="order-1 min-w-0 md:order-none">
                    <span className="block truncate font-mono text-[13px] text-fg">{d.eventType}</span>
                    <span className="block truncate text-[12.5px] text-fg-faint">{d.endpointUrl}</span>
                  </span>
                  <span className="order-3 font-mono text-[12.5px] text-fg-muted tabular md:order-none">
                    {d.attempts}
                    <span className="md:hidden"> attempts</span>
                  </span>
                  <span className="order-4 justify-self-end md:order-none md:justify-self-start">
                    <StatusCode code={d.lastStatusCode} />
                  </span>
                  <span className="col-span-2 hidden text-right text-[12.5px] text-fg-faint md:col-span-1 md:block">
                    <RelativeTime iso={d.updatedAt} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <LoadMore count={list.items.length} noun="deliveries" hasNextPage={!!list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} fetchNextPage={list.fetchNextPage} />
      </div>
      <DeliveryDrawer adapter={adapter} deliveryId={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
