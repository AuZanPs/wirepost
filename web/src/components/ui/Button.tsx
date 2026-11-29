import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { Spinner } from "./States";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "signal" | "danger" | "danger-solid";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "md" | "sm";
  icon?: ReactNode;
  iconOnly?: boolean;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", icon, iconOnly, loading, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx("btn", `btn-${variant}`, size === "sm" && "btn-sm", iconOnly && "btn-icon", className)}
      {...rest}
    >
      {loading ? <Spinner size={16} /> : icon}
      {iconOnly ? <span className="sr-only">{children}</span> : children}
    </button>
  );
});

export function buttonClass(variant: ButtonVariant = "secondary", size: "md" | "sm" = "md", extra?: string) {
  return cx("btn", `btn-${variant}`, size === "sm" && "btn-sm", extra);
}
