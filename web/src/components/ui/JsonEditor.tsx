import { Wand2 } from "lucide-react";
import { useId } from "react";

export function parseJsonObject(text: string): { value?: Record<string, unknown>; error?: string } {
  if (!text.trim()) return { value: undefined };
  try {
    const v: unknown = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) return { error: "Must be a JSON object, for example {\"id\": \"inv_123\"}." };
    return { value: v as Record<string, unknown> };
  } catch (e) {
    return { error: e instanceof Error ? e.message.replace(/^JSON\.parse: /, "") : "Invalid JSON." };
  }
}

export function JsonEditor({
  label,
  value,
  onChange,
  rows = 10,
  hint,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  hint?: string;
  required?: boolean;
}) {
  const id = useId();
  const { error } = parseJsonObject(value);
  const missing = required && !value.trim();
  return (
    <div className="min-w-0">
      <div className="mb-[6px] flex items-center justify-between">
        <label htmlFor={id} className="field-label !mb-0">
          {label}
        </label>
        <button
          type="button"
          className="btn btn-ghost btn-sm !h-7"
          disabled={!!error || !value.trim()}
          onClick={() => {
            const r = parseJsonObject(value);
            if (r.value) onChange(JSON.stringify(r.value, null, 2));
          }}
        >
          <Wand2 aria-hidden="true" /> Format
        </button>
      </div>
      <textarea
        id={id}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={!!error || undefined}
        aria-describedby={`${id}-msg`}
        className="input font-mono text-[12.5px] leading-[1.6]"
      />
      <p id={`${id}-msg`} className={error ? "field-error" : "field-hint"}>
        {error ? `Invalid JSON: ${error}` : missing ? "Required." : (hint ?? "Valid JSON object.")}
      </p>
    </div>
  );
}
