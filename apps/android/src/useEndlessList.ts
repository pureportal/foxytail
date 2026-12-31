import { useEffect, useEffectEvent, useState } from "react";

export function useEndlessList(hasMore: boolean, loading: boolean, loadMore: () => void) {
  const [atEnd, setAtEnd] = useState(false);
  const load = useEffectEvent(loadMore);
  useEffect(() => {
    if (!atEnd || loading) return;
    setAtEnd(false);
    if (hasMore) load();
  }, [atEnd, hasMore, loading]);
  return { onEndReachedThreshold: 1.5, onEndReached: () => setAtEnd(true) };
}
