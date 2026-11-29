import { useInfiniteQuery, type QueryKey } from "@tanstack/react-query";
import type { Page } from "./api";

/**
 * Cursor pagination over `{ data, nextCursor }` lists.
 * Returns a flat `items` array plus everything needed for a "Load more" control.
 */
export function useCursorList<T>(
  queryKey: QueryKey,
  fetchPage: (cursor: string | undefined) => Promise<Page<T>>,
  options: { enabled?: boolean; refetchInterval?: number | false } = {},
) {
  const q = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last?.nextCursor ?? undefined,
    enabled: options.enabled,
    refetchInterval: options.refetchInterval,
  });
  const items: T[] = q.data ? q.data.pages.flatMap((p) => p?.data ?? []) : [];
  return { ...q, items };
}

/** Follows nextCursor until the list is exhausted (for small lists like event types). */
export async function fetchAll<T>(fetchPage: (cursor?: string) => Promise<Page<T>>, maxPages = 20): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const page = await fetchPage(cursor);
    out.push(...(page?.data ?? []));
    if (!page?.nextCursor) break;
    cursor = page.nextCursor;
  }
  return out;
}
