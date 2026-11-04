import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Spinner } from "./Spinner";

type InfiniteScrollProps = {
  cursor: string;
  loading: boolean;
  label: string;
  onMore: () => void;
};

export function InfiniteScroll(props: InfiniteScrollProps) {
  return <PageSentinel key={props.cursor} {...props} />;
}

function PageSentinel({ loading, label, onMore }: InfiniteScrollProps) {
  const sentinel = useRef<HTMLDivElement>(null);
  const requested = useRef(false);
  const [stalled, setStalled] = useState(false);
  const more = useEffectEvent(() => {
    requested.current = true;
    onMore();
  });
  useEffect(() => {
    if (loading || stalled) return;
    if (requested.current) {
      setStalled(true);
      return;
    }
    const node = sentinel.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) more();
      },
      { rootMargin: "0px 0px 150% 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loading, stalled]);
  return (
    <div ref={sentinel} className="infinite-scroll">
      {loading && <Spinner label={label} />}
      {stalled && !loading && (
        <button
          onClick={() => {
            setStalled(false);
            more();
          }}
        >
          Try again
        </button>
      )}
    </div>
  );
}
