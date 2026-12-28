import type { Person } from "@foxytail/contracts";

export function runtimeLabel(minutes: number | null | undefined): string {
  if (!minutes) return "";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? (rest ? `${hours}h ${rest}m` : `${hours}h`) : `${rest}m`;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

export function clockLabel(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function endsAtLabel(
  durationSeconds: number,
  resume: { position: number; duration: number } | null | undefined,
  now: Date,
): string {
  const remaining =
    resume && resume.position > 0 && resume.duration > resume.position
      ? resume.duration - resume.position
      : durationSeconds;
  if (remaining <= 0) return "";
  return `Ends at ${clockLabel(new Date(now.getTime() + remaining * 1000))}`;
}

export function fileSizeLabel(bytes: number): string {
  if (bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** exponent;
  return `${value >= 100 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

export function releaseDateLabel(date: string | null | undefined): string {
  if (!date) return "";
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString("en", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      });
}

export function crewByRole(crew: Person[]): [string, string[]][] {
  const roles = new Map<string, string[]>();
  for (const person of crew) {
    const role = person.role ?? "";
    if (!role) continue;
    roles.set(role, [...(roles.get(role) ?? []), person.name]);
  }
  return [...roles];
}
