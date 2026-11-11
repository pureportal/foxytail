import { useEffect, useState } from "react";

const loaded = new Map<string, string>();

export function useCachedImage(key: string, load: () => Promise<string>) {
  const [uri, setUri] = useState(() => loaded.get(key) ?? null);
  const [retried, setRetried] = useState("");
  useEffect(() => {
    const known = loaded.get(key);
    setUri(known ?? null);
    if (known || !key) return;
    let active = true;
    load().then(
      (file) => {
        if (loaded.size >= 4000) loaded.clear();
        loaded.set(key, file);
        if (active) setUri(file);
      },
      () => {
        if (active) setUri(null);
      },
    );
    return () => {
      active = false;
    };
  }, [key, retried]);
  return {
    uri,
    failed: () => {
      loaded.delete(key);
      if (retried === key) setUri(null);
      else setRetried(key);
    },
  };
}
