import {
  ambientDelayParts,
  ambientDelayTotal,
  type AmbientController,
  type AmbientReach,
  type AmbientStats,
} from "@foxytail/features";

const chart = { width: 320, height: 48 };
const sendingParts = 2;

function milliseconds(value: number) {
  return value < 10 ? value.toFixed(1) : String(Math.round(value));
}

function DelayHistory({ history, slowest }: { history: number[]; slowest: number }) {
  const ceiling = Math.max(20, ...history) * 1.1;
  const points = history
    .map(
      (value, index) =>
        `${(index / Math.max(1, history.length - 1)) * chart.width},${
          chart.height - (value / ceiling) * chart.height
        }`,
    )
    .join(" ");
  return (
    <div className="test-history">
      <svg viewBox={`0 0 ${chart.width} ${chart.height}`} preserveAspectRatio="none">
        <polyline points={points} vectorEffect="non-scaling-stroke" />
      </svg>
      <span>Slowest {milliseconds(slowest)} ms</span>
    </div>
  );
}

function StripColors({ colors }: { colors: number[] }) {
  const leds = Math.floor(colors.length / 3);
  const stops = Array.from({ length: leds }, (_, led) => {
    const [red, green, blue] = colors.slice(led * 3, led * 3 + 3);
    return `rgb(${red} ${green} ${blue})`;
  });
  return (
    <div
      className="test-strip"
      style={stops.length > 1 ? { background: `linear-gradient(90deg, ${stops})` } : undefined}
    />
  );
}

export function TestStats({
  controllers,
  stats,
  reaches,
  measured,
  heldBack,
}: {
  controllers: AmbientController[];
  stats: AmbientStats;
  reaches: Record<string, AmbientReach | null>;
  measured: number | null;
  heldBack: number;
}) {
  const { reach, parts, partsTotal } = controllers
    .map(({ id, ledCount }) => {
      const reach = reaches[id] ?? null;
      const parts = ambientDelayParts(stats, reach, ledCount);
      return { reach, parts, partsTotal: ambientDelayTotal(parts) };
    })
    .reduce((slowest, strip) => (strip.partsTotal > slowest.partsTotal ? strip : slowest));
  const total =
    measured === null
      ? partsTotal + heldBack
      : measured + ambientDelayTotal(parts.slice(sendingParts));
  const facts = [
    { label: "Pictures", value: `${stats.captured}/s` },
    { label: "Sent", value: `${stats.sent}/s` },
    { label: "Missed", value: String(stats.missed) },
    { label: "Wi-Fi", value: reach?.signal == null ? "–" : `${reach.signal}%` },
    {
      label: "LED refresh",
      value: reach?.refreshRate == null ? "–" : `${reach.refreshRate}/s`,
    },
  ];
  return (
    <>
      <div className="test-delay">
        <span>Delay</span>
        <strong>
          {stats.captured || measured !== null ? milliseconds(total) : "–"}
          <small>ms</small>
        </strong>
      </div>
      <div className="test-parts">
        <div aria-hidden="true">
          {parts.map((part) => (
            <span
              key={part.label}
              style={{
                flexGrow: partsTotal ? part.milliseconds / partsTotal : 0,
              }}
            />
          ))}
        </div>
        <dl>
          {parts.map((part) => (
            <div key={part.label}>
              <dt>{part.label}</dt>
              <dd>{milliseconds(part.milliseconds)} ms</dd>
            </div>
          ))}
        </dl>
      </div>
      <DelayHistory history={stats.history} slowest={stats.slowestMs} />
      <dl className="test-facts">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
      <ul className="test-strips">
        {controllers.map((controller) => (
          <li key={controller.id}>
            <span>{controller.name}</span>
            <StripColors colors={stats.strips[controller.id] ?? []} />
            <span role="status" className="warning-text">
              {reaches[controller.id] === null && "Not reachable"}
              {reaches[controller.id]?.receiving === false && "Not receiving"}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
