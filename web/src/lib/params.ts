import { useCallback } from "react";
import { useSearchParams } from "react-router";

/** A single URL search param as state. Drawers and filters use it so views are linkable. */
export function useParamState(name: string): [string | null, (v: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get(name);
  const set = useCallback(
    (v: string | null) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (v === null || v === "") next.delete(name);
          else next.set(name, v);
          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [name, setParams],
  );
  return [value, set];
}
