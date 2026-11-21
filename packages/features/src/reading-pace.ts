const idleGapMs = 5 * 60_000;
const largestTurn = 0.05;
const minimumReadingMs = 60_000;

export class ReadingPace {
  private last: { fraction: number; at: number } | null = null;
  private readingMs = 0;
  private readFraction = 0;

  record(fraction: number, at: number) {
    const last = this.last;
    this.last = { fraction, at };
    if (!last) return;
    const elapsed = at - last.at;
    const advanced = fraction - last.fraction;
    if (elapsed <= 0 || elapsed > idleGapMs || advanced <= 0 || advanced > largestTurn) return;
    this.readingMs += elapsed;
    this.readFraction += advanced;
  }

  minutesLeft(fraction: number) {
    if (this.readingMs < minimumReadingMs || this.readFraction <= 0 || fraction >= 1) return null;
    return Math.max(1, Math.round(((1 - fraction) * this.readingMs) / this.readFraction / 60_000));
  }
}

export function readingTimeLeft(minutes: number) {
  if (minutes < 60) return `${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min left` : `${hours} h left`;
}
