import { ambientZones, type AmbientController } from "@foxytail/features";

export function LayoutPreview({
  controller,
  selected,
  select,
}: {
  controller: AmbientController;
  selected: number;
  select: (segment: number) => void;
}) {
  const zones = ambientZones(controller);
  const active = controller.segments[selected];
  const owner = (led: number) =>
    controller.segments.findIndex(
      (segment) => led >= segment.start && led < segment.start + segment.count,
    );
  return (
    <svg className="ambient-preview" viewBox="0 0 160 90" aria-hidden="true">
      <rect className="ambient-screen" x="0" y="0" width="160" height="90" rx="3" />
      {Array.from({ length: controller.ledCount }, (_, led) => {
        const [x, y, width, height] = zones.slice(led * 4, led * 4 + 4) as [
          number,
          number,
          number,
          number,
        ];
        if (!width) return null;
        const inside = active && led >= active.start && led < active.start + active.count;
        const segment = owner(led);
        return (
          <rect
            key={led}
            x={x * 160}
            y={y * 90}
            width={width * 160}
            height={height * 90}
            className={inside ? (led === active.start ? "ambient-first" : "ambient-active") : ""}
            onClick={segment >= 0 ? () => select(segment) : undefined}
          />
        );
      })}
    </svg>
  );
}
