import { Plus, Trash2 } from "lucide-react";
import { useId } from "react";

export interface KVRow {
  key: string;
  value: string;
}

export function mapToRows(map: Record<string, string> | null | undefined): KVRow[] {
  return Object.entries(map ?? {}).map(([key, value]) => ({ key, value }));
}

export function rowsToMap(rows: KVRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    const k = r.key.trim();
    if (k) out[k] = r.value;
  }
  return out;
}

export function KeyValueEditor({
  rows,
  onChange,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  addLabel = "Add row",
  label,
}: {
  rows: KVRow[];
  onChange: (rows: KVRow[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
  label: string;
}) {
  const id = useId();
  const update = (i: number, patch: Partial<KVRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <fieldset className="min-w-0">
      <legend className="field-label">{label}</legend>
      <div className="flex flex-col gap-sm">
        {rows.map((r, i) => (
          <div key={i} className="flex items-center gap-sm">
            <input
              aria-label={`${keyPlaceholder} ${i + 1}`}
              id={`${id}-k${i}`}
              className="input input-sm min-w-0 flex-1 font-mono"
              placeholder={keyPlaceholder}
              value={r.key}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => update(i, { key: e.target.value })}
            />
            <input
              aria-label={`${valuePlaceholder} ${i + 1}`}
              className="input input-sm min-w-0 flex-[1.4] font-mono"
              placeholder={valuePlaceholder}
              value={r.value}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => update(i, { value: e.target.value })}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-icon flex-none"
              aria-label={`Remove row ${i + 1}`}
              onClick={() => onChange(rows.filter((_, j) => j !== i))}
            >
              <Trash2 aria-hidden="true" />
            </button>
          </div>
        ))}
        <div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange([...rows, { key: "", value: "" }])}>
            <Plus aria-hidden="true" /> {addLabel}
          </button>
        </div>
      </div>
    </fieldset>
  );
}
