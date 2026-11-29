import { useId, useState, type ReactNode } from "react";
import { tokenize, type Lang } from "@/lib/highlight";
import { cx } from "@/lib/cx";
import { CopyButton } from "./Copy";
import { Tabs, tabPanelProps } from "./Tabs";

export function Highlighted({ code, lang }: { code: string; lang: Lang }) {
  return (
    <>
      {tokenize(code, lang).map((tok, i) =>
        tok.t === "plain" ? <span key={i}>{tok.v}</span> : <span key={i} className={`tok-${tok.t}`}>{tok.v}</span>,
      )}
    </>
  );
}

export function CodeBlock({
  code,
  lang = "text",
  title,
  className,
  maxHeight,
  copy = true,
}: {
  code: string;
  lang?: Lang;
  title?: ReactNode;
  className?: string;
  maxHeight?: number;
  copy?: boolean;
}) {
  return (
    <div className={cx("group relative overflow-hidden rounded-lg border border-line bg-bg-deep", className)}>
      {title && (
        <div className="flex h-10 items-center justify-between border-b border-line pr-1 pl-md">
          <span className="eyebrow">{title}</span>
          {copy && <CopyButton value={code} label="Copy code" />}
        </div>
      )}
      {!title && copy && (
        <div className="absolute top-1 right-1 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
          <CopyButton value={code} label="Copy code" className="bg-bg-deep" />
        </div>
      )}
      <pre
        className="overflow-auto p-md font-mono text-[12.5px] leading-[1.7] text-fg-muted"
        style={maxHeight ? { maxHeight } : undefined}
        tabIndex={0}
      >
        <code>
          <Highlighted code={code} lang={lang} />
        </code>
      </pre>
    </div>
  );
}

export interface CodeSample {
  key: string;
  label: string;
  lang: Lang;
  code: string;
  filename?: string;
}

export function CodeTabs({ samples, label, className }: { samples: CodeSample[]; label: string; className?: string }) {
  const [active, setActive] = useState(samples[0]?.key ?? "");
  const base = useId();
  const current = samples.find((s) => s.key === active) ?? samples[0];
  if (!current) return null;
  return (
    <div className={cx("overflow-hidden rounded-xl border border-line bg-bg-deep", className)}>
      <div className="flex items-center justify-between gap-sm border-b border-line px-sm py-sm">
        <Tabs items={samples.map((s) => ({ key: s.key, label: s.label }))} value={current.key} onChange={setActive} label={label} idBase={base} />
        <div className="flex items-center gap-sm">
          {current.filename && <span className="hidden font-mono text-[12px] text-fg-faint sm:inline">{current.filename}</span>}
          <CopyButton value={current.code} label="Copy code" />
        </div>
      </div>
      <pre {...tabPanelProps(base, current.key)} className="overflow-auto p-md font-mono text-[12.5px] leading-[1.75] text-fg-muted sm:p-lg">
        <code>
          <Highlighted code={current.code} lang={current.lang} />
        </code>
      </pre>
    </div>
  );
}
