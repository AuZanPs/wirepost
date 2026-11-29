import { Link, Outlet, ScrollRestoration, isRouteErrorResponse, useRouteError } from "react-router";
import { Spinner } from "@/components/ui/States";
import { Wordmark } from "@/components/ui/Brand";

export function RootLayout() {
  return (
    <>
      <a
        href="#main"
        className="sr-only z-[200] rounded-md bg-accent px-md py-sm text-[14px] font-semibold text-on-accent focus:not-sr-only focus:fixed focus:top-sm focus:left-sm"
      >
        Skip to content
      </a>
      <ScrollRestoration />
      <Outlet />
    </>
  );
}

export function PageFallback() {
  return (
    <div className="grid min-h-dvh place-items-center text-fg-faint" role="status" aria-label="Loading">
      <Spinner size={20} />
    </div>
  );
}

export function RouteError() {
  const err = useRouteError();
  const chunkFailed = err instanceof Error && /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(err.message);
  const title = isRouteErrorResponse(err) ? `${err.status} ${err.statusText}` : chunkFailed ? "A new version is available" : "Something broke";
  const body = chunkFailed
    ? "This page was updated while you had it open. Reload to get the latest version."
    : err instanceof Error
      ? err.message
      : "An unexpected error occurred while rendering this page.";
  return (
    <div className="wrap flex min-h-dvh flex-col justify-center py-2xl">
      <Wordmark />
      <p className="eyebrow mt-2xl">Error</p>
      <h1 className="mt-sm text-[40px] leading-[1.05] font-semibold tracking-[-0.03em]">{title}</h1>
      <p className="mt-md max-w-[36rem] text-fg-muted">{body}</p>
      <div className="mt-xl flex gap-sm">
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Reload
        </button>
        <Link to="/" className="btn btn-secondary">
          Go home
        </Link>
      </div>
    </div>
  );
}
