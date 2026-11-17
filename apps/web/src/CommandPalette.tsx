import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Command } from "cmdk";
import type { Api } from "@foxytail/sdk";
import type { ArtworkRef } from "@foxytail/contracts";
import {
  catalogSearchScopes,
  emptyCatalogSearch,
  searchCatalog,
  type CatalogSearchResults,
  type CatalogSearchScope,
  type TitleTarget,
} from "@foxytail/features";
import { ArtworkImage } from "./ArtworkImage";
import { DiscoverImageView } from "./DiscoverPoster";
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

type Results = CatalogSearchResults & { query: string; scope: CatalogSearchScope };

type Entry = {
  key: string;
  title: string;
  detail: string;
  icon: IconName;
  artwork?: ArtworkRef | null;
  poster?: string | null;
  open: () => void;
};

export function CommandPalette({
  api,
  open,
  admin,
  settings,
  actions,
  onOpenChange,
  onNavigate,
  onOpenTitle,
  onAsk,
}: {
  api: Api;
  open: boolean;
  admin: boolean;
  settings: boolean;
  actions: PaletteAction[];
  onOpenChange: (open: boolean) => void;
  onNavigate: (screen: Screen, detail?: string) => void;
  onOpenTitle: (target: TitleTarget) => void;
  onAsk?: (question: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<CatalogSearchScope>("all");
  const [results, setResults] = useState<Results>({
    ...emptyCatalogSearch,
    query: "",
    scope: "all",
  });
  const query = search.trim();
  const returnFocus = useRef<Element | null>(null);
  useEffect(() => {
    if (open) return;
    setSearch("");
    setScope("all");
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
      void searchCatalog(api, query, scope).then((found) => {
        if (current) setResults({ ...found, query, scope });
      });
    }, 160);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [api, query, scope]);
  const close = () => onOpenChange(false);
  const go = (screen: Screen, detail?: string) => {
    close();
    onNavigate(screen, detail);
  };
  const advanced = localStorage.getItem("foxytail.settings.advanced") === "true";
  const titles =
    results.query === query && results.scope === scope && query.length >= 2 ? results : null;
  const scopeLabel = catalogSearchScopes.find(([value]) => value === scope)?.[1] ?? "";
  const groups: [string, Entry[]][] = titles
    ? [
        [
          "Franchises",
          titles.franchises.map((franchise) => ({
            key: `franchise:${franchise.id}`,
            title: franchise.name,
            detail: `${franchise.owned_count} of ${franchise.part_count} in library`,
            icon: "franchises",
            poster: franchise.poster,
            open: () => go("Franchises", franchise.id),
          })),
        ],
        [
          "Movies",
          titles.movies.map((movie) => ({
            key: `movie:${movie.id}`,
            title: movie.title,
            detail: ["Movie", movie.year].filter(Boolean).join(" · "),
            icon: "movies",
            artwork: movie.artwork,
            open: () => go("Movies", movie.id),
          })),
        ],
        [
          "Series",
          titles.series.map((show) => ({
            key: `series:${show.id}`,
            title: show.title,
            detail: show.kind === "anime" ? "Anime" : "Series",
            icon: "series",
            artwork: show.artwork,
            open: () => go("Series", show.id),
          })),
        ],
        [
          "Books",
          titles.books.map((book) => ({
            key: `book:${book.id}`,
            title: book.title,
            detail: [book.authors[0] ?? "Book", book.year].filter(Boolean).join(" · "),
            icon: "book",
            artwork: book.artwork,
            open: () => go("Books", book.id),
          })),
        ],
        [
          "Albums",
          titles.albums.map((album) => ({
            key: `album:${album.id}`,
            title: album.title,
            detail: [album.artists[0]?.name ?? "Album", album.year].filter(Boolean).join(" · "),
            icon: "music",
            artwork: album.artwork,
            open: () => {
              close();
              onOpenTitle({ type: "release", id: album.id });
            },
          })),
        ],
      ]
    : [];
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
          placeholder={
            scope === "all"
              ? "Search titles, pages and actions"
              : `Search ${scopeLabel.toLowerCase()}`
          }
        />
        <kbd>Esc</kbd>
      </div>
      <div className="command-scopes" role="group" aria-label="Search in">
        {catalogSearchScopes.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={scope === value}
            onClick={() => setScope(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <Command.List className="command-list">
        <Command.Empty>No results</Command.Empty>
        {onAsk && scope === "all" && query.length >= 3 && (
          <Command.Group heading="Ask AI">
            <Command.Item
              value={`ask ${query}`}
              keywords={[query]}
              onSelect={() => {
                close();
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
        {groups
          .filter(([, entries]) => entries.length > 0)
          .map(([heading, entries]) => (
            <Command.Group key={heading} heading={heading}>
              {entries.map((entry) => (
                <Command.Item
                  key={entry.key}
                  value={`${entry.key}:${entry.title}`}
                  keywords={[query]}
                  onSelect={entry.open}
                >
                  <span className="command-poster">
                    {entry.artwork ? (
                      <ArtworkImage api={api} artwork={entry.artwork} />
                    ) : entry.poster ? (
                      <DiscoverImageView api={api} file={entry.poster} size="w185" />
                    ) : (
                      <Icon name={entry.icon} />
                    )}
                  </span>
                  <span className="command-title">
                    <span>{entry.title}</span>
                    <small>{entry.detail}</small>
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          ))}
        {scope === "all" && (
          <>
            <Command.Group heading="Go to">
              {destinations
                .filter(
                  ([screen]) =>
                    (screen !== "Downloads" || admin) &&
                    (screen !== "Ask AI" || onAsk) &&
                    (screen !== "Settings" || settings),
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
              {(settings ? settingsGroups(admin, advanced) : []).flatMap((group) =>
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
                      close();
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
          </>
        )}
      </Command.List>
    </Command.Dialog>
  );
}
