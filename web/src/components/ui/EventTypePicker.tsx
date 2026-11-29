import { useId, useMemo, useState } from "react";
import { Check, Search } from "lucide-react";
import type { EventType } from "@/lib/api";
import { cx } from "@/lib/cx";

/** Multi-select for event types. An empty selection means "every event type". */
export function EventTypePicker({
  eventTypes,
  value,
  onChange,
  loading,
}: {
  eventTypes: EventType[];
  value: string[];
  onChange: (v: string[]) => void;
  loading?: boolean;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const all = value.length === 0;
  const active = useMemo(() => eventTypes.filter((e) => !e.archived), [eventTypes]);
  // Keep selected-but-archived (or unknown) names visible so they can be removed.
  const extra = value.filter((v) => !active.some((e) => e.name === v));
  const shown = active.filter((e) => !q || e.name.includes(q.toLowerCase()) || e.description?.toLowerCase().includes(q.toLowerCase()));

  const toggle = (name: string) => onChange(value.includes(name) ? value.filter((v) => v !== name) : [...value, name]);

  return (
    <fieldset className="min-w-0">
      <legend className="field-label">Event types</legend>
      <div className="overflow-hidden rounded-lg border border-line">
        <div className="flex items-center gap-sm border-b border-line bg-bg-deep px-sm py-[6px]">
          <label className="flex flex-1 items-center gap-sm">
            <Search className="size-4 flex-none text-fg-faint" aria-hidden="true" />
            <span className="sr-only">Filter event types</span>
            <input
              id={`${id}-q`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter event types"
              className="h-8 w-full bg-transparent text-[13px] outline-none placeholder:text-fg-faint"
              autoComplete="off"
            />
          </label>
          <button
            type="button"
            onClick={() => onChange([])}
            aria-pressed={all}
            className={cx("h-7 flex-none rounded-md px-2 font-mono text-[11.5px] font-medium", all ? "bg-accent text-on-accent" : "text-fg-muted hover:bg-input")}
          >
            All events
          </button>
        </div>
        <ul className="max-h-[200px] overflow-y-auto py-1" aria-label="Event types">
          {loading && <li className="px-md py-sm text-[13px] text-fg-faint">Loading event types…</li>}
          {!loading && shown.length === 0 && extra.length === 0 && (
            <li className="px-md py-sm text-[13px] text-fg-faint">{q ? "No event types match." : "No event types defined yet. This endpoint will receive every event."}</li>
          )}
          {[...extra.map((name) => ({ name, description: "Archived or unknown", archived: true }) as Pick<EventType, "name" | "description" | "archived">), ...shown].map((e) => {
            const checked = value.includes(e.name);
            return (
              <li key={e.name}>
                <label className="flex cursor-pointer items-center gap-sm px-sm py-[7px] hover:bg-bg-deep">
                  <input type="checkbox" className="peer sr-only" checked={checked} onChange={() => toggle(e.name)} />
                  <span
                    aria-hidden="true"
                    className={cx(
                      "grid size-[18px] flex-none place-items-center rounded-[5px] border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-fg",
                      checked ? "border-accent bg-accent text-on-accent" : "border-line-strong",
                    )}
                  >
                    {checked && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-[13px] text-fg">{e.name}</span>
                    {e.description && <span className="block truncate text-[12px] text-fg-faint">{e.description}</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
      <p className="field-hint">{all ? "Subscribed to every event type, including ones you add later." : `${value.length} selected.`}</p>
    </fieldset>
  );
}
