import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Image, Linking, Platform, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type {
  AiModel,
  AiModelsView,
  AiProvider,
  AiProviderView,
  AiSelectionView,
  AiSettingsOverview,
  AiSignInView,
  AiTaskView,
  ReasoningEffort,
} from "@pureportal/ai/contract";
import { Choice } from "./Choice";
import { Button, Field, Loading, useStyles } from "./controls";
import { ErrorNotice } from "./Notices";
import { usePalette } from "./palette";
import Media from "./specs/NativeMedia";
import { Text } from "./ThemedText";

type Run = (work: () => Promise<void>) => Promise<void>;
type Update = (overview: AiSettingsOverview) => void;

const base = "/api/v1/ai/settings";
const providerPath = (provider: AiProvider) => `${base}/providers/${encodeURIComponent(provider)}`;
const taskPath = (task: string) => `${base}/tasks/${encodeURIComponent(task)}`;

const effortNames: Record<ReasoningEffort, string> = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

function statusLabel(view: AiProviderView) {
  if (view.kind === "api") return view.apiKey ? "API key saved" : "No API key";
  if (!view.status?.installed) return "Not installed";
  return view.status.signedIn ? "Signed in" : "Not signed in";
}

function TaskSelection({
  api,
  run,
  task,
  providers,
  update,
}: {
  api: Api;
  run: Run;
  task: AiTaskView;
  providers: AiProviderView[];
  update: Update;
}) {
  const styles = useStyles();
  const [draft, setDraft] = useState<AiSelectionView | null>(task.selection);
  const [models, setModels] = useState<AiModel[]>([]);
  const provider = draft?.provider;
  useEffect(() => setDraft(task.selection), [task.selection]);
  useEffect(() => {
    if (!provider) return;
    let active = true;
    void run(async () => {
      const listed = await api.request<AiModelsView>(`${providerPath(provider)}/models`);
      if (active) setModels(listed.models);
    });
    return () => {
      active = false;
    };
  }, [api, run, provider]);
  const options = providers.filter((view) =>
    task.needs.every((need) => view.capabilities.includes(need)),
  );
  const efforts = options.find((view) => view.provider === provider)?.efforts ?? [];
  const save = (selection: AiSelectionView | null) =>
    void run(async () =>
      update(
        selection
          ? await api.request<AiSettingsOverview>(taskPath(task.id), "PUT", selection)
          : await api.request<AiSettingsOverview>(taskPath(task.id), "DELETE"),
      ),
    );
  return (
    <View style={styles.form}>
      <Text accessibilityRole="header" style={styles.section}>
        {task.label.en}
      </Text>
      <Choice<string>
        label="Provider"
        value={provider ?? ""}
        options={options.map((view) => ({ id: view.provider, label: view.label }))}
        change={(id) => {
          const next = options.find((view) => view.provider === id);
          if (!next) return;
          setModels([]);
          setDraft({ provider: next.provider, model: "", effort: null, voice: null });
        }}
      />
      <Choice<string>
        label="Model"
        value={draft?.model ?? ""}
        disabled={!models.length}
        options={models.map((model) => ({ id: model.id, label: model.label }))}
        change={(model) => draft && setDraft({ ...draft, model })}
      />
      <Choice<string>
        label="Effort"
        value={draft?.effort ?? ""}
        disabled={!efforts.length}
        options={[
          { id: "", label: "Default" },
          ...efforts.map((effort) => ({ id: effort, label: effortNames[effort] })),
        ]}
        change={(id) =>
          draft && setDraft({ ...draft, effort: efforts.find((effort) => effort === id) ?? null })
        }
      />
      <View style={[styles.row, { gap: 8 }]}>
        <Button primary title="Save" disabled={!draft?.model} action={() => save(draft)} />
        {task.selection && <Button title="Remove" action={() => save(null)} />}
      </View>
    </View>
  );
}

function SignInPrompt({
  api,
  run,
  view,
  signIn,
  update,
}: {
  api: Api;
  run: Run;
  view: AiProviderView;
  signIn: AiSignInView;
  update: Update;
}) {
  const styles = useStyles();
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const { url } = signIn;
  useEffect(() => {
    if (!Platform.isTV) return;
    let active = true;
    setQr("");
    void run(async () => {
      const encoded = await Media.connectionQrCode(url);
      if (active) setQr(encoded);
    });
    return () => {
      active = false;
    };
  }, [url, run]);
  return (
    <View style={styles.form}>
      <View style={[styles.row, { gap: 16 }]}>
        {Platform.isTV && (
          <View style={{ width: 160, height: 160 }}>
            {qr !== "" && (
              <Image
                source={{ uri: qr }}
                style={{ width: 160, height: 160 }}
                resizeMode="contain"
                accessible={false}
              />
            )}
          </View>
        )}
        <View style={{ flex: 1, minWidth: 220, gap: 6 }}>
          {signIn.code && (
            <Text
              selectable={!Platform.isTV}
              accessibilityLabel="Sign-in code"
              style={[styles.heading, { fontSize: 32, letterSpacing: 3, marginVertical: 0 }]}
            >
              {signIn.code}
            </Text>
          )}
          {Platform.isTV && (
            <Text selectable={false} style={styles.muted}>
              {url}
            </Text>
          )}
        </View>
      </View>
      {!Platform.isTV && (
        <Button
          title="Open sign-in page"
          primary
          action={() =>
            void run(async () => {
              if (signIn.code) await Media.copyText(signIn.code);
              await Linking.openURL(url);
            })
          }
        />
      )}
      {signIn.needsCode && (
        <>
          <Field
            label="Code"
            value={code}
            onChangeText={setCode}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={512}
          />
          <Button
            title="Continue"
            disabled={!code.trim()}
            action={() =>
              void run(async () => {
                update(
                  await api.request<AiSettingsOverview>(
                    `${providerPath(view.provider)}/sign-in/code`,
                    "POST",
                    { code: code.trim() },
                  ),
                );
                setCode("");
              })
            }
          />
        </>
      )}
      <Button
        title="Cancel"
        action={() =>
          void run(async () =>
            update(
              await api.request<AiSettingsOverview>(
                `${providerPath(view.provider)}/sign-in`,
                "DELETE",
              ),
            ),
          )
        }
      />
    </View>
  );
}

function ProviderCard({
  api,
  run,
  view,
  update,
}: {
  api: Api;
  run: Run;
  view: AiProviderView;
  update: Update;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const path = providerPath(view.provider);
  const act = (work: () => Promise<AiSettingsOverview>) => {
    setBusy(true);
    void run(async () => {
      try {
        update(await work());
      } finally {
        setBusy(false);
      }
    });
  };
  const saveKey = (apiKey: string | null) =>
    act(async () => {
      const next = await api.request<AiSettingsOverview>(`${path}/credential`, "PUT", { apiKey });
      setKey("");
      return next;
    });
  return (
    <View
      style={{
        gap: 8,
        padding: 16,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: palette.hairlineStrong,
        backgroundColor: palette.surface,
      }}
    >
      <View style={[styles.row, { gap: 12 }]}>
        <Text style={[styles.label, { fontWeight: "700" }]}>{view.label}</Text>
        <Text style={styles.muted}>{statusLabel(view)}</Text>
      </View>
      {view.kind === "api" ? (
        <>
          <Field
            label="API key"
            value={key}
            onChangeText={setKey}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={4096}
          />
          <View style={[styles.row, { gap: 8 }]}>
            <Button
              title="Save"
              primary
              busy={busy}
              disabled={!key.trim()}
              action={() => saveKey(key.trim())}
            />
            {view.apiKey && (
              <Button
                title="Remove"
                label={`Remove ${view.label} API key`}
                disabled={busy}
                action={() => saveKey(null)}
              />
            )}
          </View>
        </>
      ) : view.signIn ? (
        <SignInPrompt api={api} run={run} view={view} signIn={view.signIn} update={update} />
      ) : !view.status?.installed ? (
        <Button
          title="Install"
          busy={busy}
          action={() => act(() => api.request<AiSettingsOverview>(`${path}/install`, "POST", {}))}
        />
      ) : view.status.signedIn ? (
        <Button
          title="Sign out"
          busy={busy}
          action={() => act(() => api.request<AiSettingsOverview>(`${path}/sign-out`, "POST", {}))}
        />
      ) : (
        <Button
          title="Sign in"
          primary
          busy={busy}
          action={() =>
            act(async () => {
              await api.request<AiSignInView>(`${path}/sign-in`, "POST", {});
              return api.request<AiSettingsOverview>(base);
            })
          }
        />
      )}
    </View>
  );
}

export function AiSettings({
  api,
  run,
  changed,
  children,
}: {
  api: Api;
  run: Run;
  changed: () => Promise<void>;
  children: ReactNode;
}) {
  const styles = useStyles();
  const [overview, setOverview] = useState<AiSettingsOverview | null>(null);
  const [stale, setStale] = useState(false);
  const load = useCallback(async () => {
    setOverview(await api.request<AiSettingsOverview>(base));
    setStale(false);
  }, [api]);
  const update = useCallback(
    (next: AiSettingsOverview) => {
      setOverview(next);
      void run(changed);
    },
    [run, changed],
  );
  const signingIn = overview?.providers.some((view) => view.signIn !== null) ?? false;
  useEffect(() => {
    void run(load);
  }, [run, load]);
  useEffect(() => {
    if (!signingIn) return;
    const timer = setInterval(() => void load().catch(() => setStale(true)), 3_000);
    return () => clearInterval(timer);
  }, [load, signingIn]);
  if (!overview) return <Loading />;
  return (
    <>
      {stale && (
        <ErrorNotice message="Status could not be refreshed." dismiss={() => setStale(false)} />
      )}
      {overview.tasks.map((task) => (
        <TaskSelection
          key={task.id}
          api={api}
          run={run}
          task={task}
          providers={overview.providers}
          update={update}
        />
      ))}
      <Text accessibilityRole="header" style={styles.section}>
        Providers
      </Text>
      {overview.providers.map((view) => (
        <ProviderCard key={view.provider} api={api} run={run} view={view} update={update} />
      ))}
      {children}
    </>
  );
}
