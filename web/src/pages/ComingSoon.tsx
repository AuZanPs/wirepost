import { Link } from "react-router";
import { Wordmark } from "@/components/ui/Brand";
import { useDocumentTitle } from "@/lib/hooks";

export function ComingSoon({ title, note }: { title: string; note?: string }) {
  useDocumentTitle(title);
  return (
    <main id="main" className="wrap flex min-h-[70dvh] flex-col justify-center py-2xl">
      <Wordmark />
      <p className="eyebrow mt-2xl">Coming soon</p>
      <h1 className="mt-sm text-[clamp(36px,6vw,64px)] leading-[1] font-semibold tracking-[-0.035em]">{title}</h1>
      <p className="mt-md max-w-[34rem] text-fg-muted">{note ?? "This page is still being built. Check back shortly."}</p>
      <div className="mt-xl flex flex-wrap gap-sm">
        <Link to="/" className="btn btn-primary">
          Back to home
        </Link>
        <Link to="/docs" className="btn btn-secondary">
          Docs
        </Link>
      </div>
    </main>
  );
}
