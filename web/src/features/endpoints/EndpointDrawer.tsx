import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Eye, EyeOff, History, KeyRound, Pencil, Power, RefreshCw, Send, Trash2 } from "lucide-react";
import type { Endpoint, StatsWindow } from "@/lib/api";
import { errorMessage } from "@/lib/api";
import { formatDateTime, formatMs, formatNumber, formatPercent, localInputToIso, toLocalInput } from "@/lib/format";
import { Drawer } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { CopyButton } from "@/components/ui/Copy";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { ErrorState, Notice, Skeleton } from "@/components/ui/States";
import { Segmented } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/Confirm";
import { StackedBars } from "@/components/charts/StackedBars";
import type { EndpointsAdapter } from "../adapters";
import { EndpointFormDialog } from "./EndpointForm";

function Section({ title, icon, children, aside }: { title: string; icon?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="border-b border-line px-lg py-lg last:border-b-0">
      <div className="mb-md flex items-center justify-between gap-md">
        <h3 className="flex items-center gap-sm text-[14px] font-semibold text-fg [&_svg]:size-4 [&_svg]:text-fg-faint">
          {icon}
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function EndpointStatusBadge({ endpoint }: { endpoint: Pick<Endpoint, "disabled" | "failingSince"> }) {
  if (endpoint.disabled) return <Badge tone="neutral">Disabled</Badge>;
  if (endpoint.failingSince) return <Badge tone="error">Failing</Badge>;
  return <Badge tone="success">Active</Badge>;
}

export function EndpointDrawer({
  adapter,
  endpointId,
  onClose,
  deliveriesHref,
}: {
  adapter: EndpointsAdapter;
  endpointId: string | null;
  onClose: () => void;
  deliveriesHref?: (endpointId: string) => string;
}) {
  const open = !!endpointId;
  const id = endpointId ?? "";
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [editOpen, setEditOpen] = useState(false);

  const ep = useQuery({ queryKey: [...adapter.scope, "endpoint", id], queryFn: () => adapter.get(id), enabled: open });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: [...adapter.scope, "endpoints"] });
    qc.invalidateQueries({ queryKey: [...adapter.scope, "endpoint", id] });
  };

  const toggle = useMutation({
    mutationFn: (disabled: boolean) => adapter.update(id, { disabled }),
    onSuccess: (e) => {
      qc.setQueryData([...adapter.scope, "endpoint", id], e);
      invalidate();
      toast({ tone: "success", title: e.disabled ? "Endpoint disabled" : "Endpoint enabled", description: e.disabled ? "New events will not be delivered here." : "Deliveries will resume." });
    },
    onError: (e) => toast({ tone: "error", title: "Could not update the endpoint", description: errorMessage(e) }),
  });

  const remove = useMutation({
    mutationFn: () => adapter.remove(id),
    onSuccess: () => {
      invalidate();
      toast({ tone: "success", title: "Endpoint deleted", description: "Pending deliveries to it were canceled." });
      onClose();
    },
    onError: (e) => toast({ tone: "error", title: "Could not delete the endpoint", description: errorMessage(e) }),
  });

  const e = ep.data;

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={e ? e.url : "Endpoint"}
        description={e ? <span className="font-mono text-[12px]">{e.id}</span> : undefined}
        actions={e && <CopyButton value={e.url} label="Copy URL" />}
        footer={
          e && (
            <>
              <Button
                variant="danger"
                icon={<Trash2 aria-hidden="true" />}
                loading={remove.isPending}
                onClick={async () => {
                  const ok = await confirm({
                    title: "Delete this endpoint?",
                    description: (
                      <>
                        <span className="font-mono text-fg">{e.url}</span> will stop receiving events and any pending deliveries to it are canceled. This cannot be undone.
                      </>
                    ),
                    confirmLabel: "Delete endpoint",
                    danger: true,
                  });
                  if (ok) remove.mutate();
                }}
              >
                Delete
              </Button>
              <span className="flex-1" />
              <Button
                variant="secondary"
                icon={<Power aria-hidden="true" />}
                loading={toggle.isPending}
                onClick={() => toggle.mutate(!e.disabled)}
              >
                {e.disabled ? "Enable" : "Disable"}
              </Button>
              <Button variant="primary" icon={<Pencil aria-hidden="true" />} onClick={() => setEditOpen(true)}>
                Edit
              </Button>
            </>
          )
        }
      >
        {ep.isLoading && (
          <div className="space-y-md p-lg">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}
        {ep.isError && <ErrorState error={ep.error} onRetry={() => ep.refetch()} />}
        {e && (
          <>
            <section className="border-b border-line px-lg py-lg">
              <div className="flex flex-wrap items-center gap-sm">
                <EndpointStatusBadge endpoint={e} />
                {e.rateLimitPerSec ? <span className="chip">{e.rateLimitPerSec} req/s</span> : <span className="chip">No rate limit</span>}
                {deliveriesHref && (
                  <Link to={deliveriesHref(e.id)} className="ml-auto inline-flex items-center gap-1 text-[13px] font-semibold text-fg hover:underline">
                    View deliveries <ArrowUpRight className="size-4" aria-hidden="true" />
                  </Link>
                )}
              </div>
              {e.description && <p className="mt-md text-[14px] text-fg-muted">{e.description}</p>}
              {(e.failingSince || e.disabledReason) && (
                <Notice tone="error" className="mt-md" title={e.disabled ? "Disabled automatically" : "Deliveries are failing"}>
                  {e.disabledReason ?? (e.failingSince ? <>Every attempt has failed since {formatDateTime(e.failingSince)}.</> : null)}
                </Notice>
              )}
              <dl className="mt-lg grid grid-cols-1 gap-x-lg gap-y-md text-[13.5px] sm:grid-cols-2">
                <div>
                  <dt className="eyebrow mb-1">Event types</dt>
                  <dd className="flex flex-wrap gap-1">
                    {e.eventTypes.length === 0 ? <span className="text-fg-muted">All event types</span> : e.eventTypes.map((t) => <span key={t} className="chip">{t}</span>)}
                  </dd>
                </div>
                <div>
                  <dt className="eyebrow mb-1">Custom headers</dt>
                  <dd className="text-fg-muted">
                    {Object.keys(e.headers ?? {}).length === 0 ? (
                      "None"
                    ) : (
                      <ul className="space-y-[2px] font-mono text-[12.5px]">
                        {Object.entries(e.headers).map(([k, v]) => (
                          <li key={k} className="truncate">
                            <span className="text-fg">{k}</span>: {v}
                          </li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="eyebrow mb-1">Created</dt>
                  <dd>
                    <RelativeTime iso={e.createdAt} />
                  </dd>
                </div>
                <div>
                  <dt className="eyebrow mb-1">Updated</dt>
                  <dd>
                    <RelativeTime iso={e.updatedAt} />
                  </dd>
                </div>
              </dl>
            </section>
            <SecretSection adapter={adapter} endpointId={e.id} />
            <TestSection adapter={adapter} endpointId={e.id} disabled={e.disabled} />
            {adapter.stats && <StatsSection adapter={adapter} endpointId={e.id} />}
            {adapter.recover && <RecoverSection adapter={adapter} endpointId={e.id} />}
          </>
        )}
      </Drawer>
      {e && <EndpointFormDialog adapter={adapter} open={editOpen} onClose={() => setEditOpen(false)} endpoint={e} />}
    </>
  );
}

function SecretSection({ adapter, endpointId }: { adapter: EndpointsAdapter; endpointId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [revealed, setRevealed] = useState(false);
  const key = [...adapter.scope, "secret", endpointId];
  const secret = useQuery({ queryKey: key, queryFn: () => adapter.getSecret(endpointId), enabled: revealed, staleTime: Infinity, gcTime: 60_000 });

  useEffect(() => setRevealed(false), [endpointId]);

  const rotate = useMutation({
    mutationFn: () => adapter.rotateSecret(endpointId),
    onSuccess: (s) => {
      qc.setQueryData(key, s);
      setRevealed(true);
      toast({ tone: "success", title: "Secret rotated", description: "The previous secret keeps signing for 24 hours." });
    },
    onError: (e) => toast({ tone: "error", title: "Could not rotate the secret", description: errorMessage(e) }),
  });

  const value = secret.data?.secret;
  return (
    <Section title="Signing secret" icon={<KeyRound aria-hidden="true" />}>
      <div className="flex items-center gap-xs rounded-lg border border-line bg-bg-deep py-1 pr-1 pl-md">
        <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-fg" aria-live="polite">
          {revealed && value ? value : revealed && secret.isLoading ? "Loading…" : "whsec_" + "•".repeat(24)}
        </code>
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          icon={revealed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          onClick={() => setRevealed((r) => !r)}
        >
          {revealed ? "Hide secret" : "Reveal secret"}
        </Button>
        {revealed && value && <CopyButton value={value} label="Copy secret" />}
      </div>
      {secret.isError && <p className="field-error">{errorMessage(secret.error)}</p>}
      {secret.data?.previousSecretExpiresAt && (
        <p className="field-hint">
          The previous secret also signs requests until {formatDateTime(secret.data.previousSecretExpiresAt)}. Receivers should accept either signature until then.
        </p>
      )}
      <div className="mt-md flex flex-wrap items-center justify-between gap-sm">
        <p className="max-w-[28rem] text-[13px] text-fg-muted">Use this secret to verify the webhook-signature header. Rotation is graceful: both secrets sign for 24 hours.</p>
        <Button
          size="sm"
          icon={<RefreshCw aria-hidden="true" />}
          loading={rotate.isPending}
          onClick={async () => {
            const ok = await confirm({
              title: "Rotate the signing secret?",
              description: "A new secret is generated now. The current one keeps signing alongside it for 24 hours, so you have time to deploy the new value.",
              confirmLabel: "Rotate secret",
            });
            if (ok) rotate.mutate();
          }}
        >
          Rotate
        </Button>
      </div>
    </Section>
  );
}

function TestSection({ adapter, endpointId, disabled }: { adapter: EndpointsAdapter; endpointId: string; disabled: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [eventType, setEventType] = useState("wirepost.test");
  const types = useQuery({ queryKey: [...adapter.scope, "event-types"], queryFn: adapter.eventTypes, enabled: adapter.canChooseTestEventType, staleTime: 60_000 });
  const send = useMutation({
    mutationFn: () => adapter.test(endpointId, adapter.canChooseTestEventType ? eventType : undefined),
    onSuccess: (m) => {
      qc.invalidateQueries({ queryKey: [...adapter.scope, "deliveries"] });
      qc.invalidateQueries({ queryKey: [...adapter.scope, "messages"] });
      toast({ tone: "success", title: "Test event queued", description: `${m.eventType} · ${m.id}` });
    },
    onError: (e) => toast({ tone: "error", title: "Could not send the test event", description: errorMessage(e) }),
  });
  return (
    <Section title="Send a test event" icon={<Send aria-hidden="true" />}>
      <div className="flex flex-col gap-sm sm:flex-row sm:items-end">
        {adapter.canChooseTestEventType ? (
          <div className="min-w-0 flex-1">
            <label htmlFor="test-event-type" className="field-label">
              Event type
            </label>
            <select id="test-event-type" className="input font-mono" value={eventType} onChange={(e) => setEventType(e.target.value)}>
              <option value="wirepost.test">wirepost.test</option>
              {(types.data ?? [])
                .filter((t) => !t.archived)
                .map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
            </select>
          </div>
        ) : (
          <p className="flex-1 text-[13px] text-fg-muted">
            Sends a signed <code className="font-mono text-fg">wirepost.test</code> event to this endpoint only.
          </p>
        )}
        <Button variant="primary" icon={<Send aria-hidden="true" />} loading={send.isPending} onClick={() => send.mutate()} disabled={disabled}>
          Send test
        </Button>
      </div>
      {disabled && <p className="field-hint">Enable the endpoint to send a test event.</p>}
    </Section>
  );
}

const WINDOWS: Array<{ key: StatsWindow; label: string }> = [
  { key: "1h", label: "1h" },
  { key: "24h", label: "24h" },
  { key: "7d", label: "7d" },
  { key: "30d", label: "30d" },
];

function StatsSection({ adapter, endpointId }: { adapter: EndpointsAdapter; endpointId: string }) {
  const [win, setWin] = useState<StatsWindow>("24h");
  const stats = useQuery({
    queryKey: [...adapter.scope, "endpoint-stats", endpointId, win],
    queryFn: () => adapter.stats!(endpointId, win),
    refetchInterval: 30_000,
  });
  const s = stats.data;
  return (
    <Section title="Delivery health" aside={<Segmented label="Stats window" options={WINDOWS} value={win} onChange={setWin} />}>
      {stats.isLoading && <Skeleton className="h-[160px] w-full" />}
      {stats.isError && <ErrorState error={stats.error} onRetry={() => stats.refetch()} className="!py-md" />}
      {s && (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
            {[
              ["Succeeded", formatNumber(s.totals?.succeeded)],
              ["Failed", formatNumber(s.totals?.failed)],
              ["Success rate", formatPercent(s.successRate)],
              ["p95 latency", formatMs(s.latencyMs?.p95)],
            ].map(([k, v]) => (
              <div key={k} className="bg-bg-elevated px-md py-sm">
                <dt className="eyebrow">{k}</dt>
                <dd className="mt-1 text-[20px] font-semibold tracking-[-0.02em] tabular">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-md">
            {(s.series ?? []).length ? (
              <StackedBars series={s.series} window={win} height={120} compact label="Deliveries to this endpoint" />
            ) : (
              <p className="text-[13px] text-fg-faint">No deliveries in this window.</p>
            )}
          </div>
        </>
      )}
    </Section>
  );
}

function RecoverSection({ adapter, endpointId }: { adapter: EndpointsAdapter; endpointId: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [since, setSince] = useState(() => toLocalInput(new Date(Date.now() - 24 * 3600 * 1000)));
  const recover = useMutation({
    mutationFn: () => adapter.recover!(endpointId, localInputToIso(since)),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: [...adapter.scope, "deliveries"] });
      toast({
        tone: "success",
        title: r.requeued ? `Re-queued ${formatNumber(r.requeued)} ${r.requeued === 1 ? "delivery" : "deliveries"}` : "Nothing to recover",
        description: r.requeued ? "They will be attempted again shortly." : "No failed deliveries since that time.",
      });
    },
    onError: (e) => toast({ tone: "error", title: "Recovery failed", description: errorMessage(e) }),
  });
  const invalid = !since || Number.isNaN(Date.parse(since)) || Date.parse(since) > Date.now();
  return (
    <Section title="Recover failed deliveries" icon={<History aria-hidden="true" />}>
      <p className="mb-md text-[13px] text-fg-muted">
        Fixed an outage on your side? Re-queue every failed delivery to this endpoint since a point in time. Messages are replayed with their original IDs, so idempotent receivers stay safe.
      </p>
      <div className="flex flex-col gap-sm sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor="recover-since" className="field-label">
            Failed since <span className="font-normal text-fg-faint">(your local time)</span>
          </label>
          <input id="recover-since" type="datetime-local" className="input tabular" value={since} max={toLocalInput(new Date())} onChange={(e) => setSince(e.target.value)} />
        </div>
        <Button
          icon={<History aria-hidden="true" />}
          loading={recover.isPending}
          disabled={invalid}
          onClick={async () => {
            const ok = await confirm({
              title: "Recover failed deliveries?",
              description: `Every failed delivery to this endpoint since ${formatDateTime(localInputToIso(since))} will be attempted again.`,
              confirmLabel: "Recover",
            });
            if (ok) recover.mutate();
          }}
        >
          Recover
        </Button>
      </div>
    </Section>
  );
}

