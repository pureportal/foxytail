import { useEffect, useRef } from "react";
import { animate, createScope } from "animejs";

export function Spinner({ label, large = false }: { label?: string; large?: boolean }) {
  const tail = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const scope = createScope({
      mediaQueries: { reducedMotion: "(prefers-reduced-motion: reduce)" },
    });
    scope.add(() => {
      if (!scope.matches.reducedMotion) {
        animate(tail.current!, {
          rotate: [0, 360],
          duration: 1100,
          ease: "linear",
          loop: true,
        });
      }
    });
    return () => scope.revert();
  }, []);

  return (
    <span
      className={`spinner${large ? " spinner-large" : ""}`}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <img ref={tail} src="/brand/foxytail.svg" alt="" width="24" height="24" />
    </span>
  );
}
