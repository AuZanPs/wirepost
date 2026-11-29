import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Dialog } from "./Dialog";
import { Button } from "./Button";

export interface ConfirmOptions {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** When set, the user must type this text to enable the confirm button. */
  typeToConfirm?: string;
}

const ConfirmContext = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false);

export function useConfirm() {
  return useContext(ConfirmContext);
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const [typed, setTyped] = useState("");
  const resolver = useRef<((v: boolean) => void) | null>(null);

  const confirm = useCallback((o: ConfirmOptions) => {
    setTyped("");
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const finish = (v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpts(null);
  };

  const blocked = !!opts?.typeToConfirm && typed !== opts.typeToConfirm;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog
        open={!!opts}
        onClose={() => finish(false)}
        size="sm"
        title={opts?.title ?? ""}
        footer={
          <>
            <Button variant="secondary" onClick={() => finish(false)}>
              {opts?.cancelLabel ?? "Cancel"}
            </Button>
            <Button variant={opts?.danger ? "danger-solid" : "primary"} disabled={blocked} onClick={() => finish(true)} autoFocus={!opts?.typeToConfirm}>
              {opts?.confirmLabel ?? "Confirm"}
            </Button>
          </>
        }
      >
        {opts?.description && <div className="text-[14px] text-fg-muted">{opts.description}</div>}
        {opts?.typeToConfirm && (
          <form
            className="mt-md"
            onSubmit={(e) => {
              e.preventDefault();
              if (!blocked) finish(true);
            }}
          >
            <label className="field-label" htmlFor="confirm-type">
              Type <code className="font-mono">{opts.typeToConfirm}</code> to confirm
            </label>
            <input id="confirm-type" className="input font-mono" value={typed} autoFocus autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
          </form>
        )}
      </Dialog>
    </ConfirmContext.Provider>
  );
}
