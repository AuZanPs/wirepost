import { useState } from "react";
import { ChevronRight, Plus, Webhook } from "lucide-react";
import type { Endpoint } from "@/lib/api";
import { useCursorList } from "@/lib/pagination";
import { useParamState } from "@/lib/params";
import { hostOf } from "@/lib/format";
import { cx } from "@/lib/cx";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorState, LoadMore, SkeletonRows } from "@/components/ui/States";
import { RelativeTime } from "@/components/ui/RelativeTime";
import type { EndpointsAdapter } from "../adapters";
import { EndpointDrawer, EndpointStatusBadge } from "./EndpointDrawer";
import { EndpointFormDialog } from "./EndpointForm";

export function EndpointsPanel({
  adapter,
  deliveriesHref,
  intro,
}: {
  adapter: EndpointsAdapter;
  deliveriesHref?: (endpointId: string) => string;
  intro?: string;
}) {
  const [selected, setSelected] = useParamState("endpoint");
  const [createOpen, setCreateOpen] = useState(false);
  const list = useCursorList<Endpoint>([...adapter.scope, "endpoints"], (cursor) => adapter.list(cursor));

  return (
    <div>
      <div className="mb-md flex flex-wrap items-end justify-between gap-md">
        <div>
          <h2 className="text-[18px] font-semibold tracking-[-0.01em]">Endpoints</h2>
          <p className="text-[14px] text-fg-muted">{intro ?? "URLs that receive webhooks for this application."}</p>
        </div>
        <Button variant="primary" icon={<Plus aria-hidden="true" />} onClick={() => setCreateOpen(true)}>
          Add endpoint
        </Button>
      </div>

      <div className="card overflow-hidden">
        {list.isLoading && <SkeletonRows rows={3} cols={4} />}
        {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
        {list.isSuccess && list.items.length === 0 && (
          <EmptyState
            icon={<Webhook aria-hidden="true" />}
            title="No endpoints yet"
            action={
              <Button variant="primary" icon={<Plus aria-hidden="true" />} onClick={() => setCreateOpen(true)}>
                Add your first endpoint
              </Button>
            }
          >
            Add an HTTPS URL and Wirepost will start delivering signed events to it, retrying for up to 28 hours.
          </EmptyState>
        )}
        {list.items.length > 0 && (
          <ul className="divide-y divide-line" aria-label="Endpoints">
            {list.items.map((ep) => (
              <li key={ep.id}>
                <button
                  type="button"
                  onClick={() => setSelected(ep.id)}
                  className={cx(
                    "group flex w-full items-center gap-md px-md py-[14px] text-left transition-colors duration-150 hover:bg-bg-deep focus-visible:-outline-offset-2",
                    selected === ep.id && "bg-bg-deep",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cx("size-2 flex-none rounded-full", ep.disabled ? "bg-line-strong" : ep.failingSince ? "bg-error" : "bg-success")}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-[13.5px] text-fg">{ep.url}</span>
                    <span className="mt-[2px] block truncate text-[12.5px] text-fg-faint">
                      {ep.description || hostOf(ep.url)} · {ep.eventTypes.length ? `${ep.eventTypes.length} event type${ep.eventTypes.length === 1 ? "" : "s"}` : "All events"}
                    </span>
                  </span>
                  <span className="hidden sm:block">
                    <EndpointStatusBadge endpoint={ep} />
                  </span>
                  <span className="hidden w-[110px] text-right text-[12.5px] text-fg-faint md:block">
                    <RelativeTime iso={ep.createdAt} />
                  </span>
                  <ChevronRight className="size-4 flex-none text-fg-faint transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <LoadMore
          count={list.items.length}
          noun="endpoints"
          hasNextPage={!!list.hasNextPage}
          isFetchingNextPage={list.isFetchingNextPage}
          fetchNextPage={list.fetchNextPage}
        />
      </div>

      <EndpointFormDialog adapter={adapter} open={createOpen} onClose={() => setCreateOpen(false)} onSaved={(ep) => setSelected(ep.id)} />
      <EndpointDrawer adapter={adapter} endpointId={selected} onClose={() => setSelected(null)} deliveriesHref={deliveriesHref} />
    </div>
  );
}
