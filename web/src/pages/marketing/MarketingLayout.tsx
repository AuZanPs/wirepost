import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { Menu, X } from "lucide-react";
import { ModeToggle, Wordmark } from "@/components/ui/Brand";
import { session } from "@/lib/session";
import { cx } from "@/lib/cx";
import { config } from "@/config";

const NAV = [
  { to: "/#features", label: "Product" },
  { to: "/docs", label: "Docs" },
  { to: "/pricing", label: "Pricing" },
  { to: "/security", label: "Security" },
];

function Nav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const loc = useLocation();
  const signedIn = !!session.getSecretKey();

  useEffect(() => setOpen(false), [loc.pathname, loc.hash]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className={cx("sticky top-0 z-40 border-b bg-bg/90 backdrop-blur-md transition-colors duration-200", scrolled || open ? "border-line" : "border-transparent")}>
      <div className="wrap flex h-16 items-center justify-between gap-md">
        <Wordmark />
        <nav aria-label="Main" className="hidden items-center gap-xs md:flex">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                cx("rounded-md px-3 py-2 text-[14px] font-medium transition-colors duration-150 hover:text-fg", isActive && !n.to.includes("#") ? "text-fg" : "text-fg-muted")
              }
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-xs">
          <ModeToggle />
          {signedIn ? (
            <Link to="/app" className="btn btn-primary btn-sm hidden sm:inline-flex">
              Dashboard
            </Link>
          ) : (
            <>
              <Link to="/login" className="btn btn-ghost btn-sm hidden sm:inline-flex">
                Sign in
              </Link>
              <Link to="/signup" className="btn btn-primary btn-sm hidden sm:inline-flex">
                Start free
              </Link>
            </>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-icon md:hidden"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Main" className="border-t border-line md:hidden">
          <ul className="wrap flex flex-col py-sm">
            {NAV.map((n) => (
              <li key={n.to}>
                <Link to={n.to} className="block border-b border-line py-md text-[17px] font-medium">
                  {n.label}
                </Link>
              </li>
            ))}
            <li className="flex gap-sm py-md">
              {signedIn ? (
                <Link to="/app" className="btn btn-primary flex-1">
                  Dashboard
                </Link>
              ) : (
                <>
                  <Link to="/login" className="btn btn-secondary flex-1">
                    Sign in
                  </Link>
                  <Link to="/signup" className="btn btn-primary flex-1">
                    Start free
                  </Link>
                </>
              )}
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}

const FOOTER: Array<{ title: string; links: Array<{ to: string; label: string; external?: boolean }> }> = [
  {
    title: "Product",
    links: [
      { to: "/#features", label: "Features" },
      { to: "/pricing", label: "Pricing" },
      { to: "/docs", label: "Quickstart" },
      { to: "/docs#retries", label: "Retry schedule" },
    ],
  },
  {
    title: "Developers",
    links: [
      { to: "/docs#verify", label: "Verify signatures" },
      { to: "/docs#portal", label: "Customer portal" },
      { to: "/docs#errors", label: "Errors" },
      ...(config.repoUrl ? [{ to: config.repoUrl, label: "Source code", external: true }] : []),
    ],
  },
  {
    title: "Legal",
    links: [
      { to: "/terms", label: "Terms of Service" },
      { to: "/privacy", label: "Privacy Policy" },
      { to: "/dpa", label: "Data Processing Addendum" },
      { to: "/security", label: "Security" },
    ],
  },
];

function Footer() {
  return (
    <footer className="mt-2xl border-t border-line">
      <div className="wrap grid gap-2xl py-2xl md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <Wordmark />
          <p className="mt-md max-w-[20rem] text-[14px] text-fg-muted">
            Signed, retried, replayable webhook delivery. Running on Google Cloud in <span className="font-mono text-[13px] text-fg">asia-southeast2</span>, Jakarta.
          </p>
        </div>
        {FOOTER.map((col) => (
          <div key={col.title}>
            <h2 className="eyebrow">{col.title}</h2>
            <ul className="mt-md space-y-sm">
              {col.links.map((l) => (
                <li key={l.to}>
                  {l.external ? (
                    <a href={l.to} className="text-[14px] text-fg-muted hover:text-fg" rel="noreferrer" target="_blank">
                      {l.label}
                    </a>
                  ) : (
                    <Link to={l.to} className="text-[14px] text-fg-muted hover:text-fg">
                      {l.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="wrap flex flex-col gap-sm py-lg text-[12.5px] text-fg-faint sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Wirepost. All prices in USD.</p>
          <p className="font-mono">Standard Webhooks · OpenTelemetry · Terraform</p>
        </div>
      </div>
      <div aria-hidden="true" className="overflow-hidden border-t border-line">
        <p className="wrap -mb-[0.2em] font-brand text-[clamp(72px,19vw,248px)] leading-none tracking-[-0.03em] text-fg select-none">Wirepost</p>
      </div>
    </footer>
  );
}

export default function MarketingLayout() {
  const { hash, pathname } = useLocation();
  // Scroll to in-page anchors after client-side navigation (e.g. /#features from another page).
  useEffect(() => {
    if (!hash) return;
    const id = decodeURIComponent(hash.slice(1));
    const t = window.setTimeout(() => document.getElementById(id)?.scrollIntoView(), 30);
    return () => window.clearTimeout(t);
  }, [hash, pathname]);
  return (
    <div className="flex min-h-dvh flex-col">
      <Nav />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}
