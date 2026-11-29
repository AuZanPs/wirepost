import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import { cx } from "@/lib/cx";

interface FieldControlProps {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
}

/** Label + control + hint/error, wired up with ids for assistive tech. */
export function Field({
  label,
  hint,
  error,
  children,
  className,
  optional,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: ReactElement<FieldControlProps>;
  className?: string;
  optional?: boolean;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const describedBy = [hint ? hintId : null, error ? errId : null].filter(Boolean).join(" ") || undefined;
  const control = isValidElement(children)
    ? cloneElement(children, { id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })
    : children;
  return (
    <div className={cx("min-w-0", className)}>
      <label htmlFor={id} className="field-label">
        {label}
        {optional && <span className="ml-1 font-normal text-fg-faint">(optional)</span>}
      </label>
      {control}
      {error ? (
        <p id={errId} className="field-error">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-md">
      <div className="min-w-0">
        <label htmlFor={id} className="text-[14px] font-semibold text-fg">
          {label}
        </label>
        {description && <p className="text-[13px] text-fg-muted">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative h-6 w-10 flex-none rounded-full border transition-colors duration-150 disabled:cursor-not-allowed",
          checked ? "border-accent bg-accent" : "border-line-strong bg-input",
        )}
      >
        <span
          aria-hidden="true"
          className={cx(
            "absolute top-[2px] left-[2px] size-[18px] rounded-full shadow-sm transition-transform duration-150 motion-reduce:transition-none",
            checked ? "translate-x-4 bg-on-accent" : "bg-fg-faint",
          )}
        />
      </button>
    </div>
  );
}
