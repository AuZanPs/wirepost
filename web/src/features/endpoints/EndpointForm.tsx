import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Endpoint, EndpointInput } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/api";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { EventTypePicker } from "@/components/ui/EventTypePicker";
import { KeyValueEditor, mapToRows, rowsToMap, type KVRow } from "@/components/ui/KeyValueEditor";
import { Notice } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import type { EndpointsAdapter } from "../adapters";

const RESERVED_HEADERS = ["webhook-id", "webhook-timestamp", "webhook-signature", "content-type", "content-length", "host", "user-agent"];

function validateUrl(v: string): string | null {
  if (!v.trim()) return "Enter the URL that should receive webhooks.";
  try {
    const u = new URL(v.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return "Use an http or https URL.";
    return null;
  } catch {
    return "That does not look like a full URL. Include the scheme, for example https://example.com/webhooks.";
  }
}

export function EndpointFormDialog({
  adapter,
  open,
  onClose,
  endpoint,
  onSaved,
}: {
  adapter: EndpointsAdapter;
  open: boolean;
  onClose: () => void;
  endpoint?: Endpoint | null;
  onSaved?: (ep: Endpoint) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const editing = !!endpoint;

  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [eventTypes, setEventTypes] = useState<string[]>([]);
  const [rateLimit, setRateLimit] = useState("");
  const [headers, setHeaders] = useState<KVRow[]>([]);
  const [touched, setTouched] = useState(false);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setUrl(endpoint?.url ?? "");
    setDescription(endpoint?.description ?? "");
    setEventTypes(endpoint?.eventTypes ?? []);
    setRateLimit(endpoint?.rateLimitPerSec ? String(endpoint.rateLimitPerSec) : "");
    setHeaders(mapToRows(endpoint?.headers));
    setTouched(false);
    setServerFields({});
  }, [open, endpoint]);

  const types = useQuery({ queryKey: [...adapter.scope, "event-types"], queryFn: adapter.eventTypes, enabled: open, staleTime: 60_000 });

  const urlError = touched ? validateUrl(url) : null;
  const rl = rateLimit.trim() ? Number(rateLimit) : null;
  const rateError = rl !== null && (!Number.isInteger(rl) || rl < 1 || rl > 1000) ? "Use a whole number from 1 to 1000, or leave empty for no limit." : null;
  const reserved = headers.map((h) => h.key.trim().toLowerCase()).filter((k) => RESERVED_HEADERS.includes(k));
  const headerError = reserved.length ? `These headers are set by Wirepost and cannot be overridden: ${reserved.join(", ")}.` : null;

  const save = useMutation({
    mutationFn: (input: EndpointInput) => (endpoint ? adapter.update(endpoint.id, input) : adapter.create(input)),
    onSuccess: (ep) => {
      qc.invalidateQueries({ queryKey: [...adapter.scope, "endpoints"] });
      qc.setQueryData([...adapter.scope, "endpoint", ep.id], ep);
      toast({ tone: "success", title: editing ? "Endpoint updated" : "Endpoint created", description: ep.url });
      onSaved?.(ep);
      onClose();
    },
    onError: (err) => {
      if (isApiError(err) && err.fields) setServerFields(err.fields);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (validateUrl(url) || rateError || headerError) return;
    save.mutate({
      url: url.trim(),
      description: description.trim(),
      eventTypes,
      rateLimitPerSec: rl,
      headers: rowsToMap(headers),
    });
  };

  const insecure = /^http:\/\//i.test(url.trim()) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url.trim());

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? "Edit endpoint" : "Add endpoint"}
      description={editing ? endpoint?.id : "Wirepost will sign and deliver matching events to this URL."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="endpoint-form" loading={save.isPending}>
            {editing ? "Save changes" : "Create endpoint"}
          </Button>
        </>
      }
    >
      <form id="endpoint-form" className="flex flex-col gap-lg" onSubmit={submit} noValidate>
        {save.isError && !Object.keys(serverFields).length && (
          <Notice tone="error" title="Could not save the endpoint">
            {errorMessage(save.error)}
          </Notice>
        )}
        <Field
          label="Endpoint URL"
          error={urlError ?? serverFields.url ?? null}
          hint={insecure ? "Plain http is only accepted in development. Production requires https." : "Must be reachable from the public internet. Private and internal addresses are blocked."}
        >
          <input
            className="input font-mono"
            type="url"
            inputMode="url"
            placeholder="https://api.example.com/webhooks/wirepost"
            value={url}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => setTouched(true)}
          />
        </Field>
        <Field label="Description" optional error={serverFields.description ?? null}>
          <input className="input" placeholder="Production billing listener" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <EventTypePicker eventTypes={types.data ?? []} loading={types.isLoading} value={eventTypes} onChange={setEventTypes} />
        <Field
          label="Rate limit"
          optional
          error={rateError ?? serverFields.rateLimitPerSec ?? null}
          hint="Maximum requests per second sent to this endpoint. Leave empty for no limit."
        >
          <input
            className="input max-w-[12rem] tabular"
            type="number"
            min={1}
            max={1000}
            step={1}
            inputMode="numeric"
            placeholder="No limit"
            value={rateLimit}
            onChange={(e) => setRateLimit(e.target.value)}
          />
        </Field>
        <div>
          <KeyValueEditor label="Custom headers" rows={headers} onChange={setHeaders} keyPlaceholder="X-Header-Name" valuePlaceholder="value" addLabel="Add header" />
          {headerError ? <p className="field-error">{headerError}</p> : <p className="field-hint">Sent with every request, for example a static token your load balancer checks.</p>}
          {serverFields.headers && <p className="field-error">{serverFields.headers}</p>}
        </div>
      </form>
    </Dialog>
  );
}
