import { ApiError, books_assistant_answer, books_assistant_ask, type Api } from "@foxytail/sdk";
import type { Book, BookFile, components } from "@foxytail/contracts";
import { message } from "./api-errors.ts";

export type AssistantOverview = components["schemas"]["AssistantOverview"];
export type AssistantProvider = components["schemas"]["ProviderOption"];
export type AssistantConnection = components["schemas"]["AssistantConnection"];
export type AssistantActivity = components["schemas"]["AssistantActivity"];
export type AssistanceTask = components["schemas"]["AssistanceTask"];

export type AssistanceResult =
  | { task: AssistanceTask; state: "loading" }
  | { task: AssistanceTask; state: "done"; answer: string }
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
};

export const assistantOutcomes: Record<AssistantActivity["outcome"], string> = {
  imported: "Imported",
  rejected: "Wrong file, searching again",
  review: "Needs your review",
};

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

export function assistantConnectionLabel(connection: AssistantConnection | undefined) {
  if (!connection) return null;
  if (connection.state === "failed") return "Not connected";
  if (connection.state === "signing_in") return connection.sign_in ? "Signing in…" : "Preparing…";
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

export function bookAssistantScope(book: Book, file: BookFile, available: boolean) {
  const eligible = available && !book.protected;
  return {
    selection: eligible && file.reader === "reflowable",
    reading: eligible && assistantTextFormats.includes(file.format),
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
