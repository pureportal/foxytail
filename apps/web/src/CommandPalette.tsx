import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Command } from "cmdk";
import type { Api } from "@foxytail/sdk";
import type { Book, Movie, TelevisionSeries } from "@foxytail/contracts";
import { ArtworkImage } from "./ArtworkImage";
import { Icon, type IconName } from "./Icon";
import type { Screen } from "./routes";
import { settingsGroups, settingsSlug } from "./settings/pages";
import "./command-palette.css";
import { navigationGroups, settingsDestination } from "./navigation";

const destinations = [
  ...navigationGroups.flatMap((group) => group.destinations),
  settingsDestination,
].filter(([screen]) => screen !== "Offline");

export type PaletteAction = { label: string; icon: IconName; run: () => void };

type Results = { query: string; movies: Movie[]; series: TelevisionSeries[]; books: Book[] };

export function CommandPalette({
  api,
  open,
  admin,
  actions,
  onOpenChange,
  onNavigate,
  onAsk,
}: {
  api: Api;
  open: boolean;
  admin: boolean;
  actions: PaletteAction[];
  onOpenChange: (open: boolean) => void;
  onNavigate: (screen: Screen, detail?: string) => void;
  onAsk?: (question: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Results>({
    query: "",
    movies: [],
    series: [],
    books: [],
  });
  const query = search.trim();
  const returnFocus = useRef<Element | null>(null);
  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);
  useLayoutEffect(() => {
    if (open) {
      returnFocus.current = document.activeElement;
      return;
    }
    const target = returnFocus.current;
    returnFocus.current = null;
    if (!(target instanceof HTMLElement)) return;
    const frame = requestAnimationFrame(() => {
      if (target.isConnected && document.activeElement === document.body)
        target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);
  useEffect(() => {
    if (query.length < 2) return;
    let current = true;
    const timer = window.setTimeout(() => {
      const parameters = new URLSearchParams({ query, limit: "6" });
      void Promise.all([
        api.request<{ items: Movie[] }>(`/api/v1/movies?${parameters}`),
        api.request<{ items: TelevisionSeries[] }>(`/api/v1/television/series?${parameters}`),
        api.request<{ items: Book[] }>(`/api/v1/books?${parameters}`),
      ])
        .then(([movies, series, books]) => {
          if (current)
            setResults({ query, movies: movies.items, series: series.items, books: books.items });
        })
        .catch(() => {
          if (current) setResults({ query, movies: [], series: [], books: [] });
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
  const title = (kind: "Movies" | "Series" | "Books", entry: Movie | TelevisionSeries | Book) => (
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
          <Icon name={kind === "Movies" ? "movies" : kind === "Books" ? "book" : "series"} />
        )}
      </span>
      <span className="command-title">
        <span>{entry.title}</span>
        <small>
          {[
            kind === "Books" && "authors" in entry
              ? (entry.authors[0] ?? "Book")
              : kind === "Movies"
                ? "Movie"
                : "Series",
            "year" in entry ? entry.year : null,
          ]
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
        {onAsk && query.length >= 3 && (
          <Command.Group heading="Ask AI">
            <Command.Item
              value={`ask ${query}`}
              keywords={[query]}
              onSelect={() => {
                onOpenChange(false);
                onAsk(query);
              }}
            >
              <span className="command-icon">
                <Icon name="sparkles" />
              </span>
              <span className="command-title">Ask AI: {query}</span>
            </Command.Item>
          </Command.Group>
        )}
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
        {titles && titles.books.length > 0 && (
          <Command.Group heading="Books">
            {titles.books.map((book) => title("Books", book))}
          </Command.Group>
        )}
        <Command.Group heading="Go to">
          {destinations
            .filter(
              ([screen]) => (screen !== "Downloads" || admin) && (screen !== "Ask AI" || onAsk),
            )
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
