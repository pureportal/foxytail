import { useEffect, useState } from "react";
import { Command } from "cmdk";
import type { Api } from "@foxytail/sdk";
import type { Movie, TelevisionSeries } from "@foxytail/contracts";
import { ArtworkImage } from "./ArtworkImage";
import { Icon, type IconName } from "./Icon";
import type { Screen } from "./routes";
import { settingsGroups, settingsSlug } from "./settings/pages";
import "./command-palette.css";

const destinations: [Screen, IconName][] = [
  ["Library", "home"],
  ["Movies", "movies"],
  ["Series", "series"],
  ["Discover", "discover"],
  ["Music", "music"],
  ["Collections", "collections"],
  ["Requests", "requests"],
  ["Downloads", "download"],
  ["Settings", "settings"],
];

export type PaletteAction = { label: string; icon: IconName; run: () => void };

type Results = { query: string; movies: Movie[]; series: TelevisionSeries[] };

export function CommandPalette({
  api,
  open,
  admin,
  actions,
  onOpenChange,
  onNavigate,
}: {
  api: Api;
  open: boolean;
  admin: boolean;
  actions: PaletteAction[];
  onOpenChange: (open: boolean) => void;
  onNavigate: (screen: Screen, detail?: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Results>({ query: "", movies: [], series: [] });
  const query = search.trim();
  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);
  useEffect(() => {
    if (query.length < 2) return;
    let current = true;
    const timer = window.setTimeout(() => {
      const parameters = new URLSearchParams({ query, limit: "6" });
      void Promise.all([
        api.request<{ items: Movie[] }>(`/api/v1/movies?${parameters}`),
        api.request<{ items: TelevisionSeries[] }>(`/api/v1/television/series?${parameters}`),
      ])
        .then(([movies, series]) => {
          if (current) setResults({ query, movies: movies.items, series: series.items });
        })
        .catch(() => {
          if (current) setResults({ query, movies: [], series: [] });
        });
    }, 160);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [api, query]);
  const go = (screen: Screen, detail?: string) => {
    onOpenChange(false);
    onNavigate(screen, detail);
  };
  const advanced = localStorage.getItem("foxytail.settings.advanced") === "true";
  const titles = results.query === query && query.length >= 2 ? results : null;
  const title = (kind: "Movies" | "Series", entry: Movie | TelevisionSeries) => (
    <Command.Item
      key={`${kind}:${entry.id}`}
      value={`${kind}:${entry.id}:${entry.title}`}
      keywords={[query]}
      onSelect={() => go(kind, entry.id)}
    >
      <span className="command-poster">
        {entry.artwork ? (
          <ArtworkImage api={api} artwork={entry.artwork} />
        ) : (
          <Icon name={kind === "Movies" ? "movies" : "series"} />
        )}
      </span>
      <span className="command-title">
        <span>{entry.title}</span>
        <small>
          {[kind === "Movies" ? "Movie" : "Series", "year" in entry ? entry.year : null]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </span>
    </Command.Item>
  );
  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Search"
      overlayClassName="command-overlay"
      contentClassName="command-dialog"
      loop
    >
      <div className="command-input">
        <Icon name="search" />
        <Command.Input
          value={search}
          onValueChange={setSearch}
          placeholder="Search titles, pages and actions"
        />
        <kbd>Esc</kbd>
      </div>
      <Command.List className="command-list">
        <Command.Empty>No results</Command.Empty>
        {titles && titles.movies.length > 0 && (
          <Command.Group heading="Movies">
            {titles.movies.map((movie) => title("Movies", movie))}
          </Command.Group>
        )}
        {titles && titles.series.length > 0 && (
          <Command.Group heading="Series">
            {titles.series.map((show) => title("Series", show))}
          </Command.Group>
        )}
        <Command.Group heading="Go to">
          {destinations
            .filter(([screen]) => screen !== "Downloads" || admin)
            .map(([screen, icon]) => (
              <Command.Item key={screen} value={`go ${screen}`} onSelect={() => go(screen)}>
                <span className="command-icon">
                  <Icon name={icon} />
                </span>
                <span className="command-title">{screen}</span>
              </Command.Item>
            ))}
        </Command.Group>
        <Command.Group heading="Settings">
          {settingsGroups(admin, advanced).flatMap((group) =>
            group.pages.map((page) => (
              <Command.Item
                key={page.name}
                value={`settings ${page.name}`}
                keywords={[group.name]}
                onSelect={() => go("Settings", settingsSlug(page.name))}
              >
                <span className="command-icon">
                  <Icon name={page.icon} />
                </span>
                <span className="command-title">
                  <span>{page.name}</span>
                  <small>{group.name}</small>
                </span>
              </Command.Item>
            )),
          )}
        </Command.Group>
        {actions.length > 0 && (
          <Command.Group heading="Actions">
            {actions.map((action) => (
              <Command.Item
                key={action.label}
                value={`action ${action.label}`}
                onSelect={() => {
                  onOpenChange(false);
                  action.run();
                }}
              >
                <span className="command-icon">
                  <Icon name={action.icon} />
                </span>
                <span className="command-title">{action.label}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>
    </Command.Dialog>
  );
}
