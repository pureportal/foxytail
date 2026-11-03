import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { animate, createScope } from "animejs";
import { useTheme } from "./theme/ThemeProvider";

export function Reveal({ show = true, children }: { show?: boolean; children: ReactNode }) {
  const { theme } = useTheme();
  const element = useRef<HTMLDivElement>(null);
  const [present, setPresent] = useState(show);

  useLayoutEffect(() => {
    if (show && !present) {
      setPresent(true);
      return;
    }
    const panel = element.current;
    if (!panel) return;

    const scope = createScope({
      mediaQueries: { reducedMotion: "(prefers-reduced-motion: reduce)" },
    });
    scope.add(() => {
      panel.style.overflow = "hidden";
      animate(panel, {
        height: show ? [0, panel.scrollHeight] : [panel.offsetHeight, 0],
        opacity: show ? [0, 1] : [1, 0],
        translateY: show ? [8, 0] : [0, -4],
        duration:
          scope.matches.reducedMotion || theme.layout.motion === "reduced" ? 0 : show ? 240 : 160,
        ease: show ? "out(3)" : "in(2)",
        onComplete: () => {
          panel.style.height = "auto";
          panel.style.overflow = "";
          panel.style.transform = "";
          if (!show) setPresent(false);
        },
      });
    });
    return () => scope.revert();
  }, [show, present, theme.layout.motion]);

  if (!show && !present) return null;

  return (
    <div ref={element} className="reveal" inert={!show} aria-hidden={show ? undefined : true}>
      {children}
    </div>
  );
}
