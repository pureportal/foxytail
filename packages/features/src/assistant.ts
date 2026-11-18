import { ApiError, books_assistant_answer, books_assistant_ask, type Api } from "@foxytail/sdk";
import type { BookFile, components } from "@foxytail/contracts";
import { message } from "./api-errors.ts";

export type AssistantOverview = components["schemas"]["AssistantOverview"];
export type AssistantProvider = components["schemas"]["ProviderOption"];
export type AssistantConnection = components["schemas"]["AssistantConnection"];
export type AssistantRun = components["schemas"]["AssistantRun"];
export type AssistantHistory = components["schemas"]["AssistantHistory"];
export type AssistantTask = components["schemas"]["AssistantTask"];
export type AssistanceTask = components["schemas"]["AssistanceTask"];
export type AssistanceAnswer = components["schemas"]["AssistanceAnswer"];
export type RequestSearch = components["schemas"]["RequestSearch"];

export type AssistanceResult =
  | { task: AssistanceTask; state: "loading" }
  | { task: AssistanceTask; state: "done"; answer: AssistanceAnswer }
  | { task: AssistanceTask; state: "failed"; error: string };

export type AssistanceQuestion = {
  task: AssistanceTask;
  language: string;
  text?: string;
  context?: string;
  question?: string;
  fraction?: number;
};

const connectionErrors: Record<string, string> = {
  ai_signed_out: "Signed out. Sign in again.",
  ai_sign_in_failed: "Sign-in did not finish. Try again.",
  ai_sign_in_expired: "Sign-in timed out. Try again.",
  ai_install_failed: "The download failed. Check the server's internet connection and try again.",
  ai_test_failed: "Signed in, but the account could not answer. Check its plan and try again.",
};

export const assistantTaskLabels: Record<AssistantTask, string> = {
  import_identity: "Checked a download",
  release_names: "Planned the next search",
  release_pick: "Chose a download",
  book_explain: "Explained text",
  book_translate: "Translated text",
  book_recap: "Story so far",
  book_chapter: "Chapter summary",
  book_question: "Answered a question",
  recommendations: "Recommended titles",
  request_recovery: "Checked a stuck download",
  connection_test: "Connection test",
};

const runResults: Record<NonNullable<AssistantRun["result"]>, string> = {
  imported: "Imported",
  rejected: "Wrong file, searching again",
  review: "Left for review",
  names_found: "Searching with new names",
  nothing_found: "No other names found",
  answered: "Answered",
  passed: "Kept the first choice",
  switched: "Picked a better download",
  retried: "Trying again",
  waiting: "Waiting before the next try",
};

const passedLabels: Partial<Record<AssistantTask, string>> = {
  connection_test: "Working",
};

export const assistantAttemptLabels: Record<AssistantRun["attempts"][number]["status"], string> = {
  answered: "Answered",
  signed_out: "Signed out",
  limited: "Usage limit reached",
  failed: "No answer",
  invalid_answer: "Unusable answer",
};

export const assistantProviderNames: Record<AssistantConnection["provider"], string> = {
  codex: "ChatGPT",
  openai: "OpenAI API",
  claude_code: "Claude",
  anthropic: "Anthropic API",
  copilot: "GitHub Copilot",
  openrouter: "OpenRouter",
};

export function assistantRunOutcome(run: AssistantRun) {
  if (run.state === "running") return { label: "Working…", status: "running" as const };
  if (run.state === "waiting") return { label: "Usage limit reached", status: "waiting" as const };
  if (run.state === "failed") return { label: "Failed", status: "failed" as const };
  const label =
    run.result === "passed"
      ? (passedLabels[run.task] ?? runResults.passed)
      : run.result
        ? runResults[run.result]
        : "Answered";
  return {
    label,
    status:
      run.result === "review" || run.result === "nothing_found"
        ? ("neutral" as const)
        : ("done" as const),
  };
}

export function assistantRunSeconds(run: AssistantRun) {
  if (!run.finished_at) return null;
  return Math.max(0, (Date.parse(run.finished_at) - Date.parse(run.created_at)) / 1000);
}

export function formatAssistantSeconds(seconds: number) {
  if (seconds < 10) return `${seconds.toFixed(1)} s`;
  if (seconds < 90) return `${Math.round(seconds)} s`;
  return `${Math.round(seconds / 60)} min`;
}

export type AssistantRunGroup = { key: string; runs: AssistantRun[] };
export type AssistantDay = { day: string; groups: AssistantRunGroup[] };

function localDay(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function repeats(latest: AssistantRun, run: AssistantRun) {
  return (
    latest.task === run.task &&
    latest.title === run.title &&
    latest.state !== "running" &&
    assistantRunOutcome(latest).label === assistantRunOutcome(run).label
  );
}

export function assistantDays(runs: AssistantRun[]) {
  const days: AssistantDay[] = [];
  for (const run of runs) {
    const day = localDay(new Date(run.created_at));
    let current = days.at(-1);
    if (current?.day !== day) {
      current = { day, groups: [] };
      days.push(current);
    }
    const group = current.groups.at(-1);
    if (group && repeats(group.runs[0], run)) {
      group.runs.push(run);
      group.key = run.id;
    } else current.groups.push({ key: run.id, runs: [run] });
  }
  return days;
}

export function assistantDayLabel(day: string, now = new Date()) {
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(year, month - 1, date);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const difference = Math.round((today.getTime() - value.getTime()) / 86_400_000);
  if (difference === 0) return "Today";
  if (difference === 1) return "Yesterday";
  return value.toLocaleDateString(undefined, {
    weekday: difference < 7 ? "long" : undefined,
    day: "numeric",
    month: "long",
    year: year === now.getFullYear() ? undefined : "numeric",
  });
}

export const assistantTextFormats = ["epub", "fb2", "fbz", "txt"];

export const translationLanguages = [
  "en",
  "de",
  "fr",
  "es",
  "it",
  "pt",
  "nl",
  "pl",
  "cs",
  "sv",
  "da",
  "nb",
  "fi",
  "el",
  "tr",
  "ru",
  "uk",
  "ar",
  "he",
  "hi",
  "zh",
  "ja",
  "ko",
];

export function assistantConnectionError(connection: AssistantConnection) {
  return connectionErrors[connection.error ?? ""] ?? "Connection failed. Try again.";
}

export function assistantSignInLabel(connection: AssistantConnection) {
  const step = connection.sign_in;
  switch (step?.phase) {
    case "installing":
      return `Downloading ${Math.round((step.progress ?? 0) * 100)}%`;
    case "waiting":
      return "Waiting for sign-in";
    case "testing":
      return "Testing connection…";
    default:
      return "Preparing…";
  }
}

export function assistantConnectionLabel(connection: AssistantConnection | undefined) {
  if (!connection) return null;
  if (connection.state === "failed") return "Not connected";
  if (connection.state === "signing_in") return assistantSignInLabel(connection);
  if (connection.paused_until)
    return `Paused until ${new Date(connection.paused_until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  return "Connected";
}

export function assistantConnectionStatus(connection: AssistantConnection | undefined) {
  if (!connection) return "off" as const;
  if (connection.state === "failed") return "failed" as const;
  return connection.state === "ready" && !connection.paused_until
    ? ("connected" as const)
    : ("checking" as const);
}

export function assistantVendors(overview: AssistantOverview) {
  const available = overview.providers.filter((provider) => provider.available);
  return [...new Set(available.map((provider) => provider.vendor))].map((vendor) => ({
    vendor,
    methods: available
      .filter((provider) => provider.vendor === vendor)
      .map((provider) => ({
        provider,
        connection: overview.connections.find(
          (connection) => connection.provider === provider.provider,
        ),
      })),
  }));
}

export function assistantActive(overview: AssistantOverview) {
  const ready = overview.connections.filter((connection) => connection.state === "ready");
  return {
    ready,
    active: ready.find((connection) => connection.id === overview.active) ?? ready[0] ?? null,
  };
}

export function assistantConnectionName(
  overview: AssistantOverview,
  connection: AssistantConnection,
) {
  const provider = overview.providers.find((entry) => entry.provider === connection.provider);
  return provider ? `${provider.vendor} · ${provider.account}` : connection.provider;
}

export function assistantRecommendedLabel(connection: AssistantConnection) {
  return connection.recommended_model
    ? `Recommended (${connection.recommended_model})`
    : "Recommended";
}

export function bookAssistantScope(file: BookFile, available: boolean) {
  return {
    selection: available && file.reader === "reflowable",
    reading: available && assistantTextFormats.includes(file.format),
  };
}

export function preferredTranslationLanguage(locale: string) {
  const primary = locale.split("-")[0]!.toLowerCase();
  return translationLanguages.includes(primary) ? primary : "en";
}

export function textFraction(blocks: { text: string }[], index: number) {
  const sizes = blocks.map((block) => block.text.length + 1);
  const total = sizes.reduce((sum, size) => sum + size, 0);
  if (!total) return 0;
  const before = sizes.slice(0, Math.max(0, index)).reduce((sum, size) => sum + size, 0);
  return Math.min(1, before / total);
}

export async function askBookAssistant(
  api: Api,
  book: string,
  file: string,
  question: AssistanceQuestion,
  current: () => boolean,
): Promise<AssistanceResult | null> {
  const { task } = question;
  try {
    let response = await books_assistant_ask(api, { id: book }, { ...question, file });
    const started = Date.now();
    while (
      (response.state === "queued" || response.state === "running") &&
      Date.now() - started < 300_000
    ) {
      await new Promise<void>((resolve) => setTimeout(resolve, 800));
      if (!current()) return null;
      response = await books_assistant_answer(api, { id: book, request: response.id });
    }
    if (!current()) return null;
    return response.state === "done" && response.answer
      ? { task, state: "done", answer: response.answer }
      : {
          task,
          state: "failed",
          error: message(new ApiError(response.error ?? "assistant_failed", 200)),
        };
  } catch (error) {
    return current() ? { task, state: "failed", error: message(error) } : null;
  }
}
