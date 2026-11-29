import { Link } from "react-router";
import { Wordmark } from "@/components/ui/Brand";
import { useDocumentTitle } from "@/lib/hooks";

export default function NotFound() {
  useDocumentTitle("Not found");
  return (
    <main id="main" className="wrap flex min-h-dvh flex-col justify-center py-2xl">
      <Wordmark />
      <p className="eyebrow mt-2xl">404 · Not delivered</p>
      <h1 className="mt-sm text-[clamp(40px,8vw,88px)] leading-[0.95] font-semibold tracking-[-0.04em]">
        This page never <span className="font-quote font-normal italic">arrived.</span>
      </h1>
      <p className="mt-md max-w-[32rem] text-fg-muted">We retried eight times. The address you followed does not exist or has moved.</p>
      <div className="mt-xl flex flex-wrap gap-sm">
        <Link to="/" className="btn btn-primary">
          Back to home
        </Link>
        <Link to="/docs" className="btn btn-secondary">
          Read the docs
        </Link>
      </div>
    </main>
  );
}
