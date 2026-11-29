import { formatDateTime, relativeTime } from "@/lib/format";
import { useNowTick } from "@/lib/hooks";

export function RelativeTime({ iso, className }: { iso: string | null | undefined; className?: string }) {
  useNowTick();
  if (!iso) return <span className={className}>never</span>;
  return (
    <time dateTime={iso} title={formatDateTime(iso)} className={className}>
      {relativeTime(iso)}
    </time>
  );
}
