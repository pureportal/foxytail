import type {
  AssistantHistory,
  AssistantOverview,
  AssistantTask,
  ConnectionOptions,
  Lyrics,
  ServerCapabilities,
} from "@foxytail/contracts";
import type { Api, RequestOptions } from "./index.ts";

export function serverCapabilities(
  api: Api,
  options?: RequestOptions,
): Promise<ServerCapabilities> {
  return api.request<ServerCapabilities>("/api/v1/server/capabilities", "GET", undefined, options);
}

export function connectionOptions(api: Api, options?: RequestOptions): Promise<ConnectionOptions> {
  return api.request<ConnectionOptions>(
    "/api/v1/server/connection-options",
    "GET",
    undefined,
    options,
  );
}

export function playback_lyrics(
  api: Api,
  parameters: { id: string },
  options?: RequestOptions,
): Promise<Lyrics | null> {
  return api.request<Lyrics | null>(
    `/api/v1/playback/sessions/${encodeURIComponent(parameters.id)}/lyrics`,
    "GET",
    undefined,
    options,
  );
}

export function ai_overview(api: Api, options?: RequestOptions): Promise<AssistantOverview> {
  return api.request<AssistantOverview>("/api/v1/ai", "GET", undefined, options);
}

export function ai_autopilot(
  api: Api,
  body: { enabled: boolean },
  options?: RequestOptions,
): Promise<void> {
  return api.request<void>("/api/v1/ai/autopilot", "PUT", body, options);
}

export function ai_history(
  api: Api,
  query?: { before?: string; task?: AssistantTask; request?: string; failed?: boolean },
  options?: RequestOptions,
): Promise<AssistantHistory> {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<AssistantHistory>(
    search.size ? `/api/v1/ai/history?${search}` : "/api/v1/ai/history",
    "GET",
    undefined,
    options,
  );
}
