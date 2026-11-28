import { useCallback, useEffect, useState } from "react";
import { Image, Platform, View } from "react-native";
import { ApiError, youtube_account, youtube_sign_out, type Api } from "@foxytail/sdk";
import type { Identity, YoutubeAccount } from "@foxytail/contracts";
import { parseYoutubeLink, type YoutubeView } from "@foxytail/features";
import { Button, IconButton, SearchField, useStyles } from "../controls";
import { Tabs } from "../PageHeading";
import { Icon } from "../Icon";
import { Text } from "../ThemedText";
import { usePalette } from "../palette";
import { textStyles } from "../typography";
import { useBack } from "../useBack";
import {
  YoutubeHistory,
  YoutubeHome,
  YoutubeLibrary,
  YoutubeResults,
  YoutubeSubscriptions,
} from "./YoutubeBrowse";
import { Loading } from "./YoutubeCards";
import { YoutubeChannel, YoutubePlaylistView } from "./YoutubeChannel";
import { YoutubeSignIn } from "./YoutubeSignIn";
import { YoutubeWatch } from "./YoutubeWatch";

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

export function YouTube({
  api,
  identity,
  run,
  openSettings,
}: {
  api: Api;
  identity: Identity;
  run: Run;
  openSettings: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [account, setAccount] = useState<YoutubeAccount | null>(null);
  const [stack, setStack] = useState<YoutubeView[]>([{ kind: "home" }]);
  const [query, setQuery] = useState("");
  const view = stack.at(-1)!;
  const guarded = useCallback<Run>(
    (work) =>
      run(async () => {
        try {
          await work();
        } catch (error) {
          if (error instanceof ApiError && accountErrors.has(error.code)) {
            setAccount(await youtube_account(api));
            return;
          }
          throw error;
        }
      }),
    [api, run],
  );
  useEffect(() => {
    void run(async () => setAccount(await youtube_account(api)));
  }, [api, run]);
  useBack(() => setStack((current) => current.slice(0, -1)), stack.length > 1);
  const open = useCallback((next: YoutubeView) => setStack((current) => [...current, next]), []);
  const replace = useCallback(
    (next: YoutubeView) => setStack((current) => [...current.slice(0, -1), next]),
    [],
  );
  if (!account) return <Loading />;
  if (!account.configured)
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12 }}>
        <Icon name="youtube" size={40} color={palette.muted} />
        <Text style={textStyles.section}>YouTube is not set up</Text>
        {identity.admin ? (
          <Button primary icon="settings" title="Set up YouTube" action={openSettings} />
        ) : (
          <Text style={styles.muted}>An administrator can set it up in Settings.</Text>
        )}
      </View>
    );
  if (!account.profile) return <YoutubeSignIn api={api} account={account} onChange={setAccount} />;
  const submit = () => {
    const text = query.trim();
    if (text) open(parseYoutubeLink(text) ?? { kind: "results", query: text.slice(0, 200) });
  };
  const signOut = () =>
    void run(async () => {
      await youtube_sign_out(api);
      setStack([{ kind: "home" }]);
      setAccount(await youtube_account(api));
    });
  const tab = activeTab(view);
  const profile = account.profile;
  return (
    <View style={{ flex: 1, minHeight: 0, gap: 12 }}>
      <View style={[styles.row, { gap: 8 }]}>
        {stack.length > 1 && (
          <IconButton
            icon="back"
            label="Back"
            action={() => setStack((current) => current.slice(0, -1))}
          />
        )}
        <Tabs
          options={(Object.keys(tabs) as Tab[]).map((name) => [name, tabs[name]] as const)}
          value={tab}
          change={(name) => setStack([{ kind: name }])}
        />
        <SearchField
          style={{ flex: 1, minWidth: Platform.isTV ? 280 : 200 }}
          accessibilityLabel="Search YouTube or paste a link"
          placeholder="Search YouTube"
          value={query}
          maxLength={500}
          returnKeyType="search"
          onChangeText={setQuery}
          onSubmitEditing={submit}
        />
        {profile.avatar && (
          <Image
            accessible={false}
            source={{ uri: profile.avatar }}
            style={{ width: 32, height: 32, borderRadius: 16 }}
          />
        )}
        <IconButton icon="signOut" label="Sign out of YouTube" action={signOut} />
      </View>
      <View style={{ flex: 1, minHeight: 0 }}>
        {view.kind === "home" && <YoutubeHome api={api} open={open} run={guarded} />}
        {view.kind === "subscriptions" && (
          <YoutubeSubscriptions api={api} open={open} run={guarded} />
        )}
        {view.kind === "library" && <YoutubeLibrary api={api} open={open} run={guarded} />}
        {view.kind === "history" && <YoutubeHistory api={api} open={open} run={guarded} />}
        {view.kind === "results" && (
          <YoutubeResults api={api} query={view.query} open={open} run={guarded} />
        )}
        {view.kind === "watch" && (
          <YoutubeWatch
            api={api}
            video={view.video}
            list={view.list}
            start={view.start}
            open={open}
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
          <YoutubePlaylistView
            key={view.list}
            api={api}
            list={view.list}
            open={open}
            run={guarded}
          />
        )}
      </View>
    </View>
  );
}
