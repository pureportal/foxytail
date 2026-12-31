import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  ProviderRequests,
  bookRequestLanguages,
  isBookKind,
  languageTag,
} from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { Disclosure } from "./Disclosure";
import { LanguageChoices } from "./LanguageChoices";
import type { RequestScope, SearchHit, SearchProvider } from "@foxytail/contracts";

export function ProviderRequestForm({
  api,
  run,
  created,
  providers,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  created: () => Promise<void>;
  providers: SearchProvider[];
}) {
  const model = useMemo(() => new ProviderRequests(api), [api]);
  const snapshot = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [kind, setKind] = useState(() =>
    providers.some((provider) => provider.kinds.includes("movie"))
      ? "movie"
      : (providers[0]?.kinds[0] ?? "movie"),
  );
  const [provider, setProvider] = useState("");
  const [query, setQuery] = useState("");
  const [locale, setLocale] = useState(navigator.language);
  const [entity, setEntity] = useState("release-group");
  const [scope, setScope] = useState<RequestScope["type"]>("title");
  const [season, setSeason] = useState("1");
  const [episode, setEpisode] = useState("1");
  const wanted = useMemo(() => navigator.languages.map(languageTag), []);
  const languageChoices = useMemo(() => bookRequestLanguages(null, null, wanted), [wanted]);
  const [languages, setLanguages] = useState(() => wanted.filter(Boolean).slice(0, 1));
  const validScope =
    ((scope !== "season" && scope !== "episode") ||
      (/^\d{1,4}$/.test(season) && Number(season) <= 1000)) &&
    ((scope !== "episode" && scope !== "absolute_episode") ||
      (/^\d{1,5}$/.test(episode) && Number(episode) >= 1 && Number(episode) <= 10000));
  const busy = snapshot.searching || snapshot.requesting || snapshot.cancelling;
  useEffect(() => () => model.clear(), [model]);
  const configured = providers?.filter((provider) => provider.kinds.includes(kind)) ?? [];
  const selectedProvider =
    configured.find((entry) => entry.id === provider)?.id ?? configured[0]?.id ?? "";
  function input(page: number) {
    return {
      integrationId: selectedProvider,
      query,
      kind,
      locale,
      entity: kind === "music" ? entity : null,
      page,
    };
  }
  async function request(hit: SearchHit) {
    const selected: RequestScope =
      scope === "season"
        ? { type: scope, season: Number(season) }
        : scope === "episode"
          ? { type: scope, season: Number(season), episode: Number(episode) }
          : scope === "absolute_episode"
            ? { type: scope, episode: Number(episode) }
            : { type: "title" };
    const result = await model.request({
      integrationId: selectedProvider,
      reference: hit.reference,
      kind: hit.kind,
      scope: selected,
      languages: isBookKind(hit.kind) ? languages : [],
    });
    if (result) await created();
  }
  if (!providers?.length) return null;
  return (
    <section className="request-panel" aria-label="Provider requests" aria-busy={busy}>
      <form
        className="provider-request-fields"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => model.search(input(1)));
        }}
      >
        <label>
          Search
          <input
            value={query}
            onChange={(event) => {
              model.clear();
              setQuery(event.target.value);
            }}
            required
            maxLength={200}
            disabled={busy}
          />
        </label>
        <label>
          Media type
          <select
            value={kind}
            disabled={busy}
            onChange={(event) => {
              model.clear();
              setKind(event.target.value);
              setProvider("");
              setScope("title");
            }}
          >
            {[
              ["movie", "Movie"],
              ["series", "Series"],
              ["anime", "Anime"],
              ["music", "Album"],
              ["book", "Book"],
              ["children", "Children's book"],
              ["comic", "Comic"],
              ["manga", "Manga"],
            ]
              .filter(([kind]) => providers.some((provider) => provider.kinds.includes(kind!)))
              .map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
          </select>
        </label>
        {configured.length > 1 && (
          <label>
            Search provider
            <select
              value={selectedProvider}
              disabled={busy}
              required
              onChange={(event) => {
                model.clear();
                setProvider(event.target.value);
              }}
            >
              <option value="" disabled>
                Select provider
              </option>
              {configured.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <Disclosure label="Search options" expandedLabel="Search options">
          {kind === "music" && (
            <label>
              Album type
              <select
                value={entity}
                disabled={busy}
                onChange={(event) => {
                  model.clear();
                  setEntity(event.target.value);
                }}
              >
                <option value="release-group">Any edition</option>
                <option value="release">Specific edition</option>
              </select>
            </label>
          )}
          <label>
            Language
            <input
              value={locale}
              maxLength={35}
              disabled={busy}
              required
              onChange={(event) => {
                model.clear();
                setLocale(event.target.value);
              }}
            />
          </label>
        </Disclosure>
        <div className="stable-slot">
          <button
            className="primary"
            data-shown={!busy || undefined}
            disabled={busy || !configured.length}
          >
            Search titles
          </button>
          <button
            type="button"
            data-shown={busy || undefined}
            onClick={() =>
              void run(async () => {
                await model.cancel();
                await created();
              })
            }
          >
            Cancel operation
          </button>
        </div>
        {!configured.length && <p>Add a metadata provider in Settings.</p>}
      </form>
      {snapshot.page && (
        <>
          {kind === "series" && (
            <label>
              Request scope
              <select
                value={scope}
                disabled={busy}
                onChange={(event) => setScope(event.target.value as RequestScope["type"])}
              >
                <option value="title">Series</option>
                <option value="season">Season</option>
                <option value="episode">Episode</option>
              </select>
            </label>
          )}
          {kind === "anime" && (
            <label>
              Request scope
              <select
                value={scope}
                disabled={busy}
                onChange={(event) => setScope(event.target.value as RequestScope["type"])}
              >
                <option value="title">Title</option>
                <option value="absolute_episode">Absolute episode</option>
              </select>
            </label>
          )}
          {(scope === "season" || scope === "episode") && (
            <label>
              Season
              <input
                type="number"
                min={0}
                max={1000}
                value={season}
                onChange={(event) => setSeason(event.target.value)}
              />
            </label>
          )}
          {(scope === "episode" || scope === "absolute_episode") && (
            <label>
              Episode
              <input
                type="number"
                min={1}
                max={10000}
                value={episode}
                onChange={(event) => setEpisode(event.target.value)}
              />
            </label>
          )}
          {isBookKind(kind) && (
            <LanguageChoices
              choices={languageChoices}
              chosen={languages}
              disabled={busy}
              onChange={setLanguages}
            />
          )}
          {!snapshot.page.items.length && <p>No titles found.</p>}
          <ul>
            {snapshot.page.items.map((hit) => (
              <li key={`${hit.provider}:${hit.reference.entity}:${hit.reference.id}`}>
                <h3>
                  {hit.title}
                  {hit.year ? ` (${hit.year})` : ""}
                </h3>
                {hit.originalTitle && hit.originalTitle !== hit.title && (
                  <span>{hit.originalTitle}</span>
                )}
                {(hit.artist ?? hit.author) && <span>{hit.artist ?? hit.author}</span>}
                {hit.disambiguation && <p>{hit.disambiguation}</p>}
                <button
                  disabled={busy || !validScope || (isBookKind(hit.kind) && !languages.length)}
                  onClick={() => void run(() => request(hit))}
                >
                  Request title
                </button>
              </li>
            ))}
          </ul>
          {snapshot.page.nextPage && (
            <button
              disabled={busy}
              onClick={() => void run(() => model.search(input(snapshot.page!.nextPage!)))}
            >
              Next titles
            </button>
          )}
        </>
      )}
    </section>
  );
}
