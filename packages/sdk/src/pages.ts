export type CursorQuery = { cursor?: string; limit: number };
export type CursorPage<T> = { items: T[]; nextCursor?: string | null };

export async function allPages<T>(
  load: (query: CursorQuery) => Promise<CursorPage<T>>,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await load(cursor ? { cursor, limit: 100 } : { limit: 100 });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}
