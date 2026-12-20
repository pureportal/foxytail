import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, get_youtube_account, sign_out_youtube, type Api } from "@foxytail/sdk";
import type { Identity, YoutubeAccount } from "@foxytail/contracts";
import {
  parseYoutubeLink,
  readYoutubeView,
  youtubeRoute,
  type YoutubeView,
} from "@foxytail/features";
import { Icon } from "../Icon";
import { MediaGridSkeleton } from "../MediaGridSkeleton";
import { TabIndicator } from "../TabIndicator";
import { Avatar } from "./YoutubeCards";
import { YoutubeChannel } from "./YoutubeChannel";
import { YoutubeHome } from "./YoutubeHome";
import { YoutubeHistory, YoutubeLibrary, YoutubeSubscriptions } from "./YoutubeLibrary";
import { YoutubePlaylist } from "./YoutubePlaylist";
import { YoutubeResults } from "./YoutubeResults";
import { YoutubeSignIn } from "./YoutubeSignIn";
import { YoutubeWatch } from "./YoutubeWatch";
import "./youtube.css";

type Run = (work: () => Promise<void>) => Promise<void>;
type Tab = "home" | "subscriptions" | "library";

const tabs: Record<Tab, string> = {
  home: "Home",
  subscriptions: "Subscriptions",
  library: "Library",
};

const accountErrors = new Set(["youtube_signed_out", "youtube_not_configured"]);

function activeTab(view: YoutubeView): Tab | null {
  if (view.kind === "home" || view.kind === "subscriptions" || view.kind === "library")
    return view.kind;
  return view.kind === "history" ? "library" : null;
}

function Account({ account, onSignOut }: { account: YoutubeAccount; onSignOut: () => void }) {
  const profile = account.profile;
  return (
    <details className="yt-account">
      <summary aria-label="YouTube account">
        <Avatar src={profile?.avatar} />
      </summary>
      <div className="yt-account-menu">
        {profile?.name && <strong>{profile.name}</strong>}
        <button type="button" className="button-with-icon" onClick={onSignOut}>
          <Icon name="signOut" />
          Sign out of YouTube
        </button>
      </div>
    </details>
  );
}

export function YouTube({
  api,
  identity,
  run,
  detail,
  search,
  onRoute,
  openSettings,
}: {
  api: Api;
  identity: Identity;
  run: Run;
  detail: string | null;
  search: string;
  onRoute: (next: { detail: string | null; search: string }, replace: boolean) => void;
  openSettings: () => void;
}) {
  const [account, setAccount] = useState<YoutubeAccount | null>(null);
  const view = readYoutubeView(detail, search);
  const [query, setQuery] = useState(view.kind === "results" ? view.query : "");
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      searchInput.current?.focus();
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);
  const guarded = useCallback<Run>(
    (work) =>
      run(async () => {
        try {
          await work();
        } catch (error) {
          if (error instanceof ApiError && accountErrors.has(error.code)) {
            setAccount(await get_youtube_account(api));
            return;
          }
          throw error;
        }
      }),
    [api, run],
  );
  useEffect(() => {
    void run(async () => setAccount(await get_youtube_account(api)));
  }, [api, run]);
  const viewQuery = view.kind === "results" ? view.query : null;
  useEffect(() => {
    if (viewQuery !== null) setQuery(viewQuery);
  }, [viewQuery]);
  const open = useCallback((next: YoutubeView) => onRoute(youtubeRoute(next), false), [onRoute]);
  const replace = useCallback((next: YoutubeView) => onRoute(youtubeRoute(next), true), [onRoute]);
  if (!account) return <MediaGridSkeleton count={8} />;
  if (!account.configured)
    return (
      <section className="media-catalog" aria-label="YouTube">
        <div className="empty-state">
          <Icon name="youtube" />
          <h2>YouTube is not set up</h2>
          {identity.admin ? (
            <button type="button" className="primary" onClick={openSettings}>
              Set up YouTube
            </button>
          ) : (
            <p>An administrator can set it up in Settings.</p>
          )}
        </div>
      </section>
    );
  if (!account.profile) return <YoutubeSignIn api={api} account={account} onChange={setAccount} />;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    open(parseYoutubeLink(text) ?? { kind: "results", query: text });
  };
  const signOut = () =>
    run(async () => {
      await sign_out_youtube(api);
      setAccount(await get_youtube_account(api));
    });
  const tab = activeTab(view);
  return (
    <section className="media-catalog yt" aria-label="YouTube">
      <header className="yt-header">
        <nav className="view-tabs" aria-label="YouTube">
          <TabIndicator />
          {(Object.keys(tabs) as Tab[]).map((name) => (
            <button
              key={name}
              aria-current={tab === name ? "page" : undefined}
              onClick={() => open({ kind: name })}
            >
              {tabs[name]}
            </button>
          ))}
        </nav>
        <form className="yt-search" role="search" onSubmit={submit}>
          <Icon name="search" />
          <input
            ref={searchInput}
            aria-keyshortcuts="/"
            type="search"
            aria-label="Search YouTube or paste a link"
            placeholder="Search YouTube or paste a link"
            value={query}
            maxLength={500}
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
        <Account account={account} onSignOut={() => void signOut()} />
      </header>
      {view.kind === "home" && <YoutubeHome api={api} open={open} run={guarded} />}
      {view.kind === "subscriptions" && (
        <YoutubeSubscriptions api={api} open={open} run={guarded} />
      )}
      {view.kind === "library" && <YoutubeLibrary api={api} open={open} run={guarded} />}
      {view.kind === "history" && <YoutubeHistory api={api} open={open} run={guarded} />}
      {view.kind === "watch" && (
        <YoutubeWatch
          api={api}
          video={view.video}
          list={view.list}
          start={view.start}
          open={open}
          replace={replace}
          run={guarded}
        />
      )}
      {view.kind === "channel" && (
        <YoutubeChannel
          api={api}
          channel={view.channel}
          tab={view.tab}
          open={open}
          replace={replace}
          run={guarded}
        />
      )}
      {view.kind === "playlist" && (
        <YoutubePlaylist key={view.list} api={api} list={view.list} open={open} run={guarded} />
      )}
      {view.kind === "results" && (
        <YoutubeResults api={api} query={view.query} open={open} run={guarded} />
      )}
    </section>
  );
}
