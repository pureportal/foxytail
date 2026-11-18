import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "@foxytail/sdk";
import type { BookFile } from "@foxytail/contracts";
import {
  askBookAssistant,
  assistantActive,
  assistantConnectionLabel,
  assistantConnectionStatus,
  assistantDayLabel,
  assistantDays,
  assistantRunOutcome,
  assistantRunSeconds,
  assistantVendors,
  bookAssistantScope,
  formatAssistantSeconds,
  preferredTranslationLanguage,
  textFraction,
  type AssistantConnection,
  type AssistantOverview,
  type AssistantRun,
} from "../packages/features/src/assistant.ts";

function connection(change: Partial<AssistantConnection>): AssistantConnection {
  return {
    id: "codex-id",
    provider: "codex",
    state: "ready",
    sign_in: null,
    error: null,
    paused_until: null,
    model: null,
    models: [],
    recommended_model: null,
    ...change,
  };
}

const overview: AssistantOverview = {
  autopilot: true,
  speech: { state: "off", progress: null, download_size: 670_576_784 },
  active: "claude-id",
  providers: [
    {
      provider: "codex",
      vendor: "OpenAI",
      account: "ChatGPT account",
      access: "sign_in",
      key_page: null,
      available: true,
      web_search: true,
    },
    {
      provider: "openai",
      vendor: "OpenAI",
      account: "API key",
      access: "api_key",
      key_page: "https://platform.openai.com/api-keys",
      available: true,
      web_search: true,
    },
    {
      provider: "claude_code",
      vendor: "Anthropic",
      account: "Claude account",
      access: "sign_in",
      key_page: null,
      available: true,
      web_search: true,
    },
    {
      provider: "copilot",
      vendor: "GitHub",
      account: "GitHub account",
      access: "sign_in",
      key_page: null,
      available: false,
      web_search: false,
    },
  ],
  connections: [
    connection({}),
    connection({ id: "claude-id", provider: "claude_code" }),
    connection({ id: "key-id", provider: "openai", state: "failed", error: "ai_signed_out" }),
  ],
};

test("providers are grouped by vendor with their connections and unavailable ones hidden", () => {
  const vendors = assistantVendors(overview);
  assert.deepEqual(
    vendors.map(({ vendor, methods }) => [
      vendor,
      methods.map(({ provider }) => provider.provider),
    ]),
    [
      ["OpenAI", ["codex", "openai"]],
      ["Anthropic", ["claude_code"]],
    ],
  );
  assert.equal(vendors[0]!.methods[1]!.connection?.id, "key-id");
});

test("the active connection is the chosen ready one and falls back to the first ready one", () => {
  assert.equal(assistantActive(overview).active?.id, "claude-id");
  assert.deepEqual(
    assistantActive(overview).ready.map((entry) => entry.id),
    ["codex-id", "claude-id"],
  );
  assert.equal(assistantActive({ ...overview, active: null }).active?.id, "codex-id");
  assert.equal(assistantActive({ ...overview, connections: [] }).active, null);
});

test("connection states describe sign-in, failure and pauses", () => {
  assert.equal(assistantConnectionLabel(undefined), null);
  assert.equal(assistantConnectionStatus(undefined), "off");
  assert.equal(assistantConnectionLabel(connection({ state: "signing_in" })), "Preparing…");
  assert.equal(
    assistantConnectionLabel(
      connection({ state: "signing_in", sign_in: { phase: "installing", progress: 0.424 } }),
    ),
    "Downloading 42%",
  );
  assert.equal(
    assistantConnectionLabel(
      connection({
        state: "signing_in",
        sign_in: {
          phase: "waiting",
          url: "https://github.com/login/device",
          code: "ABCD-1234",
          code_rejected: false,
        },
      }),
    ),
    "Waiting for sign-in",
  );
  assert.equal(
    assistantConnectionLabel(connection({ state: "signing_in", sign_in: { phase: "testing" } })),
    "Testing connection…",
  );
  assert.equal(assistantConnectionStatus(connection({ state: "failed" })), "failed");
  const paused = connection({ paused_until: new Date(Date.now() + 60_000).toISOString() });
  assert.match(assistantConnectionLabel(paused) ?? "", /^Paused until /);
  assert.equal(assistantConnectionStatus(paused), "checking");
  assert.equal(assistantConnectionStatus(connection({})), "connected");
});

test("book features follow the reader and the text format", () => {
  const epub = { reader: "reflowable", format: "epub" } as BookFile;
  const mobi = { reader: "reflowable", format: "mobi" } as BookFile;
  const pdf = { reader: "pdf", format: "pdf" } as BookFile;
  assert.deepEqual(bookAssistantScope(epub, true), { selection: true, reading: true });
  assert.deepEqual(bookAssistantScope(mobi, true), { selection: true, reading: false });
  assert.deepEqual(bookAssistantScope(pdf, true), { selection: false, reading: false });
  assert.deepEqual(bookAssistantScope(epub, false), { selection: false, reading: false });
});

test("translations default to a supported device language", () => {
  assert.equal(preferredTranslationLanguage("de-AT"), "de");
  assert.equal(preferredTranslationLanguage("PT-br"), "pt");
  assert.equal(preferredTranslationLanguage("xx"), "en");
});

test("the reading position counts the characters before the current paragraph", () => {
  const blocks = [{ text: "aaaa" }, { text: "bbbb" }, { text: "cccc" }, { text: "dddd" }];
  assert.equal(textFraction(blocks, 0), 0);
  assert.equal(textFraction(blocks, 2), 0.5);
  assert.equal(textFraction(blocks, 9), 1);
  assert.equal(textFraction([], 3), 0);
});

test("answers are polled until the worker finishes and stale requests are dropped", async () => {
  const calls: string[] = [];
  const states = ["running", "done"];
  const api = {
    request: async (path: string, method?: string) => {
      calls.push(`${method ?? "GET"} ${path}`);
      if (method === "POST")
        return { id: "request-id", state: "queued", answer: null, error: null };
      const state = states.shift();
      return {
        id: "request-id",
        state,
        answer: state === "done" ? { term: "amiable", meaning: "Friendly." } : null,
        error: null,
      };
    },
  } as unknown as Api;
  const answered = await askBookAssistant(
    api,
    "book-id",
    "file-id",
    { task: "explain", language: "en", text: "amiable" },
    () => true,
  );
  assert.deepEqual(answered, {
    task: "explain",
    state: "done",
    answer: { term: "amiable", meaning: "Friendly." },
  });
  assert.deepEqual(calls, [
    "POST /api/v1/books/book-id/assistant",
    "GET /api/v1/books/book-id/assistant/request-id",
    "GET /api/v1/books/book-id/assistant/request-id",
  ]);
  let current = true;
  const dropped = askBookAssistant(
    {
      request: async () => {
        current = false;
        return { id: "request-id", state: "queued", answer: null, error: null };
      },
    } as unknown as Api,
    "book-id",
    "file-id",
    { task: "recap", language: "en", fraction: 0.5 },
    () => current,
  );
  assert.equal(await dropped, null);
});

test("failed answers explain what went wrong", async () => {
  const api = {
    request: async () => ({
      id: "request-id",
      state: "failed",
      answer: null,
      error: "assistant_busy",
    }),
  } as unknown as Api;
  const answered = await askBookAssistant(
    api,
    "book-id",
    "file-id",
    { task: "recap", language: "en", fraction: 0.5 },
    () => true,
  );
  assert.deepEqual(answered, {
    task: "recap",
    state: "failed",
    error: "AI is busy. Try again in a few minutes.",
  });
});

test("history entries say what Foxytail did with each answer", () => {
  const run = (change: Partial<AssistantRun>): AssistantRun => ({
    id: "run-id",
    task: "import_identity",
    title: "Alien 3",
    state: "answered",
    result: null,
    summary: null,
    provider: "codex",
    model: null,
    attempts: [],
    sources: [],
    request_id: null,
    created_at: new Date().toISOString(),
    finished_at: null,
    ...change,
  });
  assert.deepEqual(assistantRunOutcome(run({ result: "imported" })), {
    label: "Imported",
    status: "done",
  });
  assert.deepEqual(assistantRunOutcome(run({ result: "review" })), {
    label: "Left for review",
    status: "neutral",
  });
  assert.deepEqual(assistantRunOutcome(run({ state: "failed" })), {
    label: "Failed",
    status: "failed",
  });
  assert.deepEqual(assistantRunOutcome(run({ state: "waiting" })), {
    label: "Usage limit reached",
    status: "waiting",
  });
  assert.equal(
    assistantRunOutcome(run({ task: "release_pick", result: "passed" })).label,
    "Kept the first choice",
  );
  assert.equal(
    assistantRunOutcome(run({ task: "connection_test", result: "passed" })).label,
    "Working",
  );
});

test("history is grouped by day and repeated runs collapse", () => {
  const run = (
    id: string,
    created_at: string,
    change: Partial<AssistantRun> = {},
  ): AssistantRun => ({
    id,
    task: "release_pick",
    title: "South Park",
    state: "answered",
    result: "passed",
    summary: null,
    provider: "claude_code",
    model: "sonnet",
    attempts: [],
    sources: [],
    request_id: null,
    created_at,
    finished_at: null,
    ...change,
  });
  const days = assistantDays([
    run("a", new Date(2026, 10, 18, 9, 30).toISOString()),
    run("b", new Date(2026, 10, 18, 9, 10).toISOString()),
    run("c", new Date(2026, 10, 18, 8, 0).toISOString(), { title: "Zodiac" }),
    run("d", new Date(2026, 10, 18, 7, 0).toISOString(), { result: "switched" }),
    run("e", new Date(2026, 10, 17, 22, 0).toISOString()),
  ]);
  assert.deepEqual(
    days.map(({ day, groups }) => [
      day,
      groups.map((group) => group.runs.map((entry) => entry.id)),
    ]),
    [
      ["2026-11-18", [["a", "b"], ["c"], ["d"]]],
      ["2026-11-17", [["e"]]],
    ],
  );
  assert.equal(days[0].groups[0].key, "b");
  const now = new Date(2026, 10, 18, 12);
  assert.equal(assistantDayLabel("2026-11-18", now), "Today");
  assert.equal(assistantDayLabel("2026-11-17", now), "Yesterday");
  assert.equal(
    assistantRunSeconds(
      run("f", "2026-11-18T10:00:00.000Z", { finished_at: "2026-11-18T10:00:12.500Z" }),
    ),
    12.5,
  );
  assert.equal(formatAssistantSeconds(4.25), "4.3 s");
  assert.equal(formatAssistantSeconds(42), "42 s");
  assert.equal(formatAssistantSeconds(300), "5 min");
});
