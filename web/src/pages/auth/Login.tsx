import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Wordmark, ModeToggle } from "@/components/ui/Brand";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/States";
import { errorMessage } from "@/lib/api";
import { SECRET_KEY_PATTERN, secretApiFor, session } from "@/lib/session";
import { useDocumentTitle } from "@/lib/hooks";

export default function Login() {
  useDocumentTitle("Sign in");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const k = key.trim();
    if (!SECRET_KEY_PATTERN.test(k)) {
      setError("Secret keys start with wp_sk_.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await secretApiFor(k).me();
      session.setSecretKey(k);
      const next = params.get("next");
      navigate(next && next.startsWith("/app") ? next : "/app", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main id="main" className="flex min-h-dvh flex-col">
      <header className="wrap flex h-16 items-center justify-between">
        <Wordmark />
        <ModeToggle />
      </header>
      <div className="wrap flex flex-1 items-center justify-center py-2xl">
        <form onSubmit={submit} className="card w-full max-w-[26rem] p-lg sm:p-xl" noValidate>
          <h1 className="text-[28px] font-semibold tracking-[-0.03em]">Sign in</h1>
          <p className="mt-xs text-[14px] text-fg-muted">Paste a secret key. It is kept in this tab only and cleared when you close it.</p>
          {params.get("expired") && (
            <Notice tone="neutral" className="mt-md" title="Your session ended">
              Sign in again to continue.
            </Notice>
          )}
          <Field label="Secret key" error={error} className="mt-lg" hint="Local development: run `wirepost seed` to print a key.">
            <input
              className="input font-mono"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="wp_sk_..."
              value={key}
              onChange={(e) => setKey(e.target.value)}
              autoFocus
            />
          </Field>
          <Button type="submit" variant="primary" className="mt-lg w-full" loading={busy}>
            Continue
          </Button>
          <p className="mt-md text-center text-[13px] text-fg-muted">
            No key yet?{" "}
            <Link to="/signup" className="link">
              Create an account
            </Link>
          </p>
        </form>
      </div>
    </main>
  );
}
