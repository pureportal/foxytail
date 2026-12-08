import type { operations } from "@foxytail/contracts";
import type { Api, RequestOptions } from "./index.ts";

export function acquisition_import_review(
  api: Api,
  parameters: operations["acquisition_import_review"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<
  operations["acquisition_import_review"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/downloads/{download_id}/import-review".replace(
    "{download_id}",
    encodeURIComponent(String(parameters["download_id"])),
  );
  return api.request<
    operations["acquisition_import_review"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function activity_history(
  api: Api,
  query?: operations["activity_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["activity_history"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/activity/history";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["activity_history"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function activity_streams(
  api: Api,
  options?: RequestOptions,
): Promise<operations["activity_streams"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/activity/streams";
  return api.request<
    operations["activity_streams"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function ai_activate(
  api: Api,
  body: NonNullable<operations["ai_activate"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/ai/active";
  return api.request<void>(route, "PUT", body, options);
}

export function ai_autopilot(
  api: Api,
  body: NonNullable<operations["ai_autopilot"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/ai/autopilot";
  return api.request<void>(route, "PUT", body, options);
}

export function ai_connect(
  api: Api,
  body: NonNullable<operations["ai_connect"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["ai_connect"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/ai/connections";
  return api.request<operations["ai_connect"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function ai_disconnect(
  api: Api,
  parameters: operations["ai_disconnect"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/ai/connections/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function ai_history(
  api: Api,
  query?: operations["ai_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["ai_history"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/ai/history";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["ai_history"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function ai_overview(
  api: Api,
  options?: RequestOptions,
): Promise<operations["ai_overview"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/ai";
  return api.request<operations["ai_overview"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function ai_sign_in_code(
  api: Api,
  parameters: operations["ai_sign_in_code"]["parameters"]["path"],
  body: NonNullable<operations["ai_sign_in_code"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/ai/connections/{id}/code".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "POST", body, options);
}

export function androidAppUpdate(
  api: Api,
  parameters: operations["androidAppUpdate"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["androidAppUpdate"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/app-updates/android/{variant}".replace(
    "{variant}",
    encodeURIComponent(String(parameters["variant"])),
  );
  return api.request<
    operations["androidAppUpdate"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function artwork_candidates(
  api: Api,
  parameters: operations["artwork_candidates"]["parameters"]["path"],
  query: operations["artwork_candidates"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["artwork_candidates"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artwork/{kind}/{id}/images"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{id}", encodeURIComponent(String(parameters["id"])));
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["artwork_candidates"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function artwork_choose_image(
  api: Api,
  parameters: operations["artwork_choose_image"]["parameters"]["path"],
  body: NonNullable<
    operations["artwork_choose_image"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["artwork_choose_image"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artwork/{kind}/{id}/images/{variant}"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{variant}", encodeURIComponent(String(parameters["variant"])));
  return api.request<
    operations["artwork_choose_image"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function artwork_refresh_all(
  api: Api,
  options?: RequestOptions,
): Promise<operations["artwork_refresh_all"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/artwork-refresh";
  return api.request<
    operations["artwork_refresh_all"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function artwork_refresh_one(
  api: Api,
  parameters: operations["artwork_refresh_one"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/artwork/{kind}/{id}/refresh"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<void>(route, "POST", undefined, options);
}

export function artwork_refresh_status(
  api: Api,
  options?: RequestOptions,
): Promise<operations["artwork_refresh_status"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/artwork-refresh";
  return api.request<
    operations["artwork_refresh_status"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function artwork_refresh_update(
  api: Api,
  body: NonNullable<
    operations["artwork_refresh_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["artwork_refresh_update"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/artwork-refresh";
  return api.request<
    operations["artwork_refresh_update"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function artwork_remove_image(
  api: Api,
  parameters: operations["artwork_remove_image"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["artwork_remove_image"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artwork/{kind}/{id}/images/{variant}"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{variant}", encodeURIComponent(String(parameters["variant"])));
  return api.request<
    operations["artwork_remove_image"]["responses"][200]["content"]["application/json"]
  >(route, "DELETE", undefined, options);
}

export function artwork_select(
  api: Api,
  parameters: operations["artwork_select"]["parameters"]["path"],
  body: NonNullable<operations["artwork_select"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["artwork_select"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artwork/{kind}/{id}/selection"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["artwork_select"]["responses"][200]["content"]["application/json"]>(
    route,
    "PUT",
    body,
    options,
  );
}

export function artwork_selection(
  api: Api,
  parameters: operations["artwork_selection"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["artwork_selection"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artwork/{kind}/{id}/selection"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<
    operations["artwork_selection"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function auth_accounts(
  api: Api,
  options?: RequestOptions,
): Promise<operations["auth_accounts"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/accounts";
  return api.request<operations["auth_accounts"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function auth_approve_settings(
  api: Api,
  body: NonNullable<
    operations["auth_approve_settings"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["auth_approve_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/approve";
  return api.request<
    operations["auth_approve_settings"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function auth_avatar(
  api: Api,
  options?: RequestOptions,
): Promise<operations["auth_avatar"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/me/avatar";
  return api.request<operations["auth_avatar"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function auth_choose_viewers(
  api: Api,
  body: NonNullable<
    operations["auth_choose_viewers"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["auth_choose_viewers"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/session/viewers";
  return api.request<
    operations["auth_choose_viewers"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function auth_clear_account_pin(
  api: Api,
  parameters: operations["auth_clear_account_pin"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/accounts/{id}/pin".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function auth_create_account(
  api: Api,
  body: NonNullable<
    operations["auth_create_account"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["auth_create_account"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/accounts";
  return api.request<
    operations["auth_create_account"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function auth_create_api_token(
  api: Api,
  body: NonNullable<
    operations["auth_create_api_token"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["auth_create_api_token"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/auth/api-tokens";
  return api.request<
    operations["auth_create_api_token"]["responses"][201]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function auth_delete_account(
  api: Api,
  parameters: operations["auth_delete_account"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/accounts/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function auth_lock(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/protected/lock";
  return api.request<void>(route, "POST", undefined, options);
}

export function auth_lock_session(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/auth/session/lock";
  return api.request<void>(route, "POST", undefined, options);
}

export function auth_login(
  api: Api,
  body: NonNullable<operations["auth_login"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["auth_login"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/login";
  return api.request<operations["auth_login"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function auth_logout(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/auth/logout";
  return api.request<void>(route, "POST", undefined, options);
}

export function auth_me(
  api: Api,
  options?: RequestOptions,
): Promise<operations["auth_me"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/me";
  return api.request<operations["auth_me"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function auth_refresh(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/auth/refresh";
  return api.request<void>(route, "POST", undefined, options);
}

export function auth_remove_account_avatar(
  api: Api,
  parameters: operations["auth_remove_account_avatar"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<
  operations["auth_remove_account_avatar"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/accounts/{id}/avatar".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["auth_remove_account_avatar"]["responses"][200]["content"]["application/json"]
  >(route, "DELETE", undefined, options);
}

export function auth_remove_avatar(
  api: Api,
  options?: RequestOptions,
): Promise<operations["auth_remove_avatar"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/me/avatar";
  return api.request<
    operations["auth_remove_avatar"]["responses"][200]["content"]["application/json"]
  >(route, "DELETE", undefined, options);
}

export function auth_reset_account_password(
  api: Api,
  parameters: operations["auth_reset_account_password"]["parameters"]["path"],
  body: NonNullable<
    operations["auth_reset_account_password"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/accounts/{id}/password".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function auth_resume_session(
  api: Api,
  body: NonNullable<
    operations["auth_resume_session"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["auth_resume_session"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/session/resume";
  return api.request<
    operations["auth_resume_session"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function auth_session_viewers(
  api: Api,
  options?: RequestOptions,
): Promise<operations["auth_session_viewers"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/session/viewers";
  return api.request<
    operations["auth_session_viewers"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function auth_set_pin(
  api: Api,
  body: NonNullable<operations["auth_set_pin"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/protected/pin";
  return api.request<void>(route, "PUT", body, options);
}

export function auth_unlock(
  api: Api,
  body: NonNullable<operations["auth_unlock"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["auth_unlock"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/protected/unlock";
  return api.request<operations["auth_unlock"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function auth_update_account(
  api: Api,
  parameters: operations["auth_update_account"]["parameters"]["path"],
  body: NonNullable<
    operations["auth_update_account"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/accounts/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PATCH", body, options);
}

export function auth_update_me(
  api: Api,
  body: NonNullable<operations["auth_update_me"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["auth_update_me"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/me";
  return api.request<operations["auth_update_me"]["responses"][200]["content"]["application/json"]>(
    route,
    "PATCH",
    body,
    options,
  );
}

export function auto_requests(
  api: Api,
  options?: RequestOptions,
): Promise<operations["auto_requests"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auto-requests";
  return api.request<operations["auto_requests"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function auto_requests_update(
  api: Api,
  parameters: operations["auto_requests_update"]["parameters"]["path"],
  body: NonNullable<
    operations["auto_requests_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["auto_requests_update"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auto-requests/{kind}/{list}"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{list}", encodeURIComponent(String(parameters["list"])));
  return api.request<
    operations["auto_requests_update"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function books_assistant_answer(
  api: Api,
  parameters: operations["books_assistant_answer"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["books_assistant_answer"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/{id}/assistant/{request}"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{request}", encodeURIComponent(String(parameters["request"])));
  return api.request<
    operations["books_assistant_answer"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function books_assistant_ask(
  api: Api,
  parameters: operations["books_assistant_ask"]["parameters"]["path"],
  body: NonNullable<
    operations["books_assistant_ask"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["books_assistant_ask"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/{id}/assistant".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["books_assistant_ask"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function books_clear_progress(
  api: Api,
  parameters: operations["books_clear_progress"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/books/{id}/progress".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function books_detail(
  api: Api,
  parameters: operations["books_detail"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["books_detail"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["books_detail"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function books_facets(
  api: Api,
  query?: operations["books_facets"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["books_facets"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/facets";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["books_facets"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function books_list(
  api: Api,
  query?: operations["books_list"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["books_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["books_list"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function books_save_progress(
  api: Api,
  parameters: operations["books_save_progress"]["parameters"]["path"],
  body: NonNullable<
    operations["books_save_progress"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["books_save_progress"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/{id}/progress".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["books_save_progress"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function books_series(
  api: Api,
  query?: operations["books_series"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["books_series"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/series";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["books_series"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function books_text(
  api: Api,
  parameters: operations["books_text"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["books_text"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/{id}/files/{file}/text"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{file}", encodeURIComponent(String(parameters["file"])));
  return api.request<operations["books_text"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function catalog_add_library_root(
  api: Api,
  parameters: operations["catalog_add_library_root"]["parameters"]["path"],
  body: NonNullable<
    operations["catalog_add_library_root"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/libraries/{id}/roots".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "POST", body, options);
}

export function catalog_continue_watching(
  api: Api,
  options?: RequestOptions,
): Promise<
  operations["catalog_continue_watching"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/continue-watching";
  return api.request<
    operations["catalog_continue_watching"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function catalog_create_library(
  api: Api,
  body: NonNullable<
    operations["catalog_create_library"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["catalog_create_library"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries";
  return api.request<
    operations["catalog_create_library"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function catalog_delete_library(
  api: Api,
  parameters: operations["catalog_delete_library"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/libraries/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function catalog_dismiss_continue_watching(
  api: Api,
  parameters: operations["catalog_dismiss_continue_watching"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/continue-watching/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function catalog_edit_item(
  api: Api,
  parameters: operations["catalog_edit_item"]["parameters"]["path"],
  body: NonNullable<operations["catalog_edit_item"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/items/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<void>(route, "PATCH", body, options);
}

export function catalog_favorite(
  api: Api,
  parameters: operations["catalog_favorite"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/items/{id}/favorite".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", undefined, options);
}

export function catalog_import(
  api: Api,
  parameters: operations["catalog_import"]["parameters"]["path"],
  body: NonNullable<operations["catalog_import"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["catalog_import"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/catalog".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["catalog_import"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function catalog_item(
  api: Api,
  parameters: operations["catalog_item"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["catalog_item"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["catalog_item"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function catalog_items(
  api: Api,
  query?: operations["catalog_items"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["catalog_items"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["catalog_items"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function catalog_libraries(
  api: Api,
  options?: RequestOptions,
): Promise<operations["catalog_libraries"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries";
  return api.request<
    operations["catalog_libraries"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function catalog_purge_removed_titles(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/removed-titles";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function catalog_remove_library_folder(
  api: Api,
  parameters: operations["catalog_remove_library_folder"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/libraries/{id}/folders/{folder_id}"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{folder_id}", encodeURIComponent(String(parameters["folder_id"])));
  return api.request<void>(route, "DELETE", undefined, options);
}

export function catalog_removed_titles(
  api: Api,
  options?: RequestOptions,
): Promise<operations["catalog_removed_titles"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/removed-titles";
  return api.request<
    operations["catalog_removed_titles"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function catalog_scan(
  api: Api,
  parameters: operations["catalog_scan"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["catalog_scan"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/scan".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["catalog_scan"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    undefined,
    options,
  );
}

export function catalog_unfavorite(
  api: Api,
  parameters: operations["catalog_unfavorite"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/items/{id}/favorite".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function catalog_update_library(
  api: Api,
  parameters: operations["catalog_update_library"]["parameters"]["path"],
  body: NonNullable<
    operations["catalog_update_library"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/libraries/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PATCH", body, options);
}

export function catalog_watched(
  api: Api,
  parameters: operations["catalog_watched"]["parameters"]["path"],
  body: NonNullable<operations["catalog_watched"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/items/{id}/watched".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function collections_choices(
  api: Api,
  query: operations["collections_choices"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["collections_choices"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/collections/choices";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["collections_choices"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function collections_create(
  api: Api,
  body: NonNullable<operations["collections_create"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["collections_create"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/collections";
  return api.request<
    operations["collections_create"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function collections_delete(
  api: Api,
  parameters: operations["collections_delete"]["parameters"]["path"],
  body: NonNullable<operations["collections_delete"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/collections/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", body, options);
}

export function collections_edit(
  api: Api,
  parameters: operations["collections_edit"]["parameters"]["path"],
  body: NonNullable<operations["collections_edit"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["collections_edit"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/collections/{id}/entries".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["collections_edit"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function collections_entries(
  api: Api,
  parameters: operations["collections_entries"]["parameters"]["path"],
  query?: operations["collections_entries"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["collections_entries"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/collections/{id}/entries".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["collections_entries"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function collections_list(
  api: Api,
  query?: operations["collections_list"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["collections_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/collections";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["collections_list"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function collections_rename(
  api: Api,
  parameters: operations["collections_rename"]["parameters"]["path"],
  body: NonNullable<operations["collections_rename"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["collections_rename"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/collections/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["collections_rename"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function connectionOptions(
  api: Api,
  options?: RequestOptions,
): Promise<operations["connectionOptions"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/connection-options";
  return api.request<
    operations["connectionOptions"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function device_settings_current(
  api: Api,
  options?: RequestOptions,
): Promise<operations["device_settings_current"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/device/settings";
  return api.request<
    operations["device_settings_current"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function device_settings_inspect(
  api: Api,
  parameters: operations["device_settings_inspect"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["device_settings_inspect"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/devices/{id}/settings".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["device_settings_inspect"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function device_settings_report(
  api: Api,
  body: NonNullable<
    operations["device_settings_report"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["device_settings_report"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/device/settings";
  return api.request<
    operations["device_settings_report"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function device_settings_update(
  api: Api,
  parameters: operations["device_settings_update"]["parameters"]["path"],
  body: NonNullable<
    operations["device_settings_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["device_settings_update"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/devices/{id}/settings".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["device_settings_update"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function discover_browse(
  api: Api,
  query: operations["discover_browse"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["discover_browse"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/discover";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["discover_browse"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function discover_details(
  api: Api,
  query: operations["discover_details"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["discover_details"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/discover/details";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["discover_details"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function discover_genres(
  api: Api,
  query: operations["discover_genres"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["discover_genres"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/discover/genres";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["discover_genres"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function discover_image(
  api: Api,
  parameters: operations["discover_image"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["discover_image"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/discover/images/{size}/{file}"
    .replace("{size}", encodeURIComponent(String(parameters["size"])))
    .replace("{file}", encodeURIComponent(String(parameters["file"])));
  return api.request<operations["discover_image"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function download_submission(
  api: Api,
  parameters: operations["download_submission"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["download_submission"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/acquisitions/{id}/submission".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["download_submission"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function download_submission_cancel(
  api: Api,
  parameters: operations["download_submission_cancel"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/acquisitions/{id}/submission".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function downloader_reconnect(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/downloader/reconnect";
  return api.request<void>(route, "POST", undefined, options);
}

export function downloader_settings(
  api: Api,
  options?: RequestOptions,
): Promise<operations["downloader_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/downloader";
  return api.request<
    operations["downloader_settings"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function downloader_space_update(
  api: Api,
  body: NonNullable<
    operations["downloader_space_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/downloader/space";
  return api.request<void>(route, "PUT", body, options);
}

export function downloader_update(
  api: Api,
  body: NonNullable<operations["downloader_update"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/downloader";
  return api.request<void>(route, "PUT", body, options);
}

export function downloads_action(
  api: Api,
  body: NonNullable<operations["downloads_action"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["downloads_action"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/downloads/action";
  return api.request<
    operations["downloads_action"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function downloads_list(
  api: Api,
  options?: RequestOptions,
): Promise<operations["downloads_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/downloads";
  return api.request<operations["downloads_list"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function franchises_auto_request(
  api: Api,
  parameters: operations["franchises_auto_request"]["parameters"]["path"],
  body: NonNullable<
    operations["franchises_auto_request"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["franchises_auto_request"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/franchises/{id}/auto-request".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["franchises_auto_request"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function franchises_detail(
  api: Api,
  parameters: operations["franchises_detail"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["franchises_detail"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/franchises/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["franchises_detail"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function franchises_list(
  api: Api,
  query?: operations["franchises_list"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["franchises_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/franchises";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["franchises_list"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function imports_create(
  api: Api,
  body: NonNullable<operations["imports_create"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["imports_create"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/imports";
  return api.request<operations["imports_create"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function imports_list(
  api: Api,
  options?: RequestOptions,
): Promise<operations["imports_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/imports";
  return api.request<operations["imports_list"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function indexer_capabilities(
  api: Api,
  parameters: operations["indexer_capabilities"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["indexer_capabilities"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/integrations/{id}/capabilities".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["indexer_capabilities"]["responses"][202]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function indexer_priority_update(
  api: Api,
  body: NonNullable<
    operations["indexer_priority_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/indexer-priority";
  return api.request<void>(route, "PUT", body, options);
}

export function integrations_create(
  api: Api,
  body: NonNullable<
    operations["integrations_create"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["integrations_create"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/integrations";
  return api.request<
    operations["integrations_create"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function integrations_delete(
  api: Api,
  parameters: operations["integrations_delete"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/integrations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function integrations_list(
  api: Api,
  options?: RequestOptions,
): Promise<operations["integrations_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/integrations";
  return api.request<
    operations["integrations_list"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function integrations_set_enabled(
  api: Api,
  parameters: operations["integrations_set_enabled"]["parameters"]["path"],
  body: NonNullable<
    operations["integrations_set_enabled"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/integrations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PATCH", body, options);
}

export function integrations_test(
  api: Api,
  parameters: operations["integrations_test"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["integrations_test"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/integrations/{id}/test".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["integrations_test"]["responses"][202]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function integrations_update(
  api: Api,
  parameters: operations["integrations_update"]["parameters"]["path"],
  body: NonNullable<
    operations["integrations_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/integrations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function item_languages_remember(
  api: Api,
  parameters: operations["item_languages_remember"]["parameters"]["path"],
  body: NonNullable<
    operations["item_languages_remember"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/items/{id}/languages".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "POST", body, options);
}

export function item_tracks(
  api: Api,
  parameters: operations["item_tracks"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["item_tracks"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/tracks".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["item_tracks"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function jobs_list(
  api: Api,
  options?: RequestOptions,
): Promise<operations["jobs_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/jobs";
  return api.request<operations["jobs_list"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function library_scan_schedule(
  api: Api,
  parameters: operations["library_scan_schedule"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["library_scan_schedule"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/scan-schedule".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["library_scan_schedule"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function library_scan_schedule_update(
  api: Api,
  parameters: operations["library_scan_schedule_update"]["parameters"]["path"],
  body: NonNullable<
    operations["library_scan_schedule_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["library_scan_schedule_update"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/libraries/{id}/scan-schedule".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["library_scan_schedule_update"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function metadata_credits(
  api: Api,
  options?: RequestOptions,
): Promise<operations["metadata_credits"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/metadata/credits";
  return api.request<
    operations["metadata_credits"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function metadata_fetch(
  api: Api,
  parameters: operations["metadata_fetch"]["parameters"]["path"],
  body: NonNullable<operations["metadata_fetch"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["metadata_fetch"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/integrations/{id}/metadata".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["metadata_fetch"]["responses"][202]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function metadata_history(
  api: Api,
  parameters: operations["metadata_history"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["metadata_history"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/metadata/history".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["metadata_history"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function metadata_inspect(
  api: Api,
  parameters: operations["metadata_inspect"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["metadata_inspect"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/metadata".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["metadata_inspect"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function metadata_policy(
  api: Api,
  parameters: operations["metadata_policy"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["metadata_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/metadata-policy".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["metadata_policy"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function metadata_providers(
  api: Api,
  options?: RequestOptions,
): Promise<operations["metadata_providers"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/metadata/providers";
  return api.request<
    operations["metadata_providers"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function metadata_refresh(
  api: Api,
  parameters: operations["metadata_refresh"]["parameters"]["path"],
  body: NonNullable<operations["metadata_refresh"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["metadata_refresh"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/metadata/refresh".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["metadata_refresh"]["responses"][202]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function metadata_reset_override(
  api: Api,
  parameters: operations["metadata_reset_override"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/items/{id}/metadata/fields/{field}/override"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{field}", encodeURIComponent(String(parameters["field"])));
  return api.request<void>(route, "DELETE", undefined, options);
}

export function metadata_restore(
  api: Api,
  parameters: operations["metadata_restore"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/items/{id}/metadata/history/{history_id}/restore"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{history_id}", encodeURIComponent(String(parameters["history_id"])));
  return api.request<void>(route, "POST", undefined, options);
}

export function metadata_search_providers(
  api: Api,
  options?: RequestOptions,
): Promise<
  operations["metadata_search_providers"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/metadata/search/providers";
  return api.request<
    operations["metadata_search_providers"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function metadata_search_start(
  api: Api,
  body: NonNullable<
    operations["metadata_search_start"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["metadata_search_start"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/metadata/search";
  return api.request<
    operations["metadata_search_start"]["responses"][202]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function metadata_set_policy(
  api: Api,
  parameters: operations["metadata_set_policy"]["parameters"]["path"],
  body: NonNullable<
    operations["metadata_set_policy"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/libraries/{id}/metadata-policy".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function mimorii_disconnect(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/server/mimorii";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function mimorii_enroll(
  api: Api,
  body: NonNullable<operations["mimorii_enroll"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["mimorii_enroll"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/mimorii";
  return api.request<operations["mimorii_enroll"]["responses"][200]["content"]["application/json"]>(
    route,
    "PUT",
    body,
    options,
  );
}

export function mimorii_preferences(
  api: Api,
  body: NonNullable<
    operations["mimorii_preferences"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["mimorii_preferences"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/mimorii";
  return api.request<
    operations["mimorii_preferences"]["responses"][200]["content"]["application/json"]
  >(route, "PATCH", body, options);
}

export function mimorii_status(
  api: Api,
  options?: RequestOptions,
): Promise<operations["mimorii_status"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/mimorii";
  return api.request<operations["mimorii_status"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function movie_languages(
  api: Api,
  parameters: operations["movie_languages"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["movie_languages"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}/languages".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["movie_languages"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function movie_languages_forget(
  api: Api,
  parameters: operations["movie_languages_forget"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/languages".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function movie_metadata_automatic(
  api: Api,
  parameters: operations["movie_metadata_automatic"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/metadata-links".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function movie_metadata_link(
  api: Api,
  parameters: operations["movie_metadata_link"]["parameters"]["path"],
  body: NonNullable<
    operations["movie_metadata_link"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/metadata-links".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function movie_metadata_links(
  api: Api,
  parameters: operations["movie_metadata_links"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["movie_metadata_links"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}/metadata-links".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["movie_metadata_links"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function movies_delete_file(
  api: Api,
  parameters: operations["movies_delete_file"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/files/{file_id}"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{file_id}", encodeURIComponent(String(parameters["file_id"])));
  return api.request<void>(route, "DELETE", undefined, options);
}

export function movies_delete_files(
  api: Api,
  parameters: operations["movies_delete_files"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/files".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function movies_detail(
  api: Api,
  parameters: operations["movies_detail"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["movies_detail"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["movies_detail"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function movies_facets(
  api: Api,
  query?: operations["movies_facets"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["movies_facets"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/facets";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["movies_facets"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function movies_list(
  api: Api,
  query?: operations["movies_list"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["movies_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["movies_list"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function movies_match(
  api: Api,
  parameters: operations["movies_match"]["parameters"]["path"],
  body: NonNullable<operations["movies_match"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/items/{id}/match".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function movies_playback(
  api: Api,
  parameters: operations["movies_playback"]["parameters"]["path"],
  body: NonNullable<operations["movies_playback"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["movies_playback"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}/playback".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["movies_playback"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function movies_reviews(
  api: Api,
  query?: operations["movies_reviews"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["movies_reviews"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/reviews";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["movies_reviews"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function movies_select_edition(
  api: Api,
  parameters: operations["movies_select_edition"]["parameters"]["path"],
  body: NonNullable<
    operations["movies_select_edition"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/edition".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function movies_state(
  api: Api,
  parameters: operations["movies_state"]["parameters"]["path"],
  body: NonNullable<operations["movies_state"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/state".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function movies_versions(
  api: Api,
  parameters: operations["movies_versions"]["parameters"]["path"],
  query?: operations["movies_versions"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["movies_versions"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}/versions".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["movies_versions"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function music_artist(
  api: Api,
  parameters: operations["music_artist"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["music_artist"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/artists/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["music_artist"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function music_artists(
  api: Api,
  query?: operations["music_artists"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["music_artists"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/artists";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["music_artists"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function music_create_playlist(
  api: Api,
  body: NonNullable<
    operations["music_create_playlist"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["music_create_playlist"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/playlists";
  return api.request<
    operations["music_create_playlist"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function music_delete_playlist(
  api: Api,
  parameters: operations["music_delete_playlist"]["parameters"]["path"],
  query: operations["music_delete_playlist"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/music/playlists/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<void>(
    search.size ? `${route}?${search}` : route,
    "DELETE",
    undefined,
    options,
  );
}

export function music_facets(
  api: Api,
  query?: operations["music_facets"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["music_facets"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/facets";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["music_facets"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function music_metadata(
  api: Api,
  parameters: operations["music_metadata"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["music_metadata"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/metadata/{kind}/{id}"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["music_metadata"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function music_metadata_edit(
  api: Api,
  parameters: operations["music_metadata_edit"]["parameters"]["path"],
  body: NonNullable<
    operations["music_metadata_edit"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["music_metadata_edit"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/metadata/{kind}/{id}"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<
    operations["music_metadata_edit"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function music_metadata_history(
  api: Api,
  parameters: operations["music_metadata_history"]["parameters"]["path"],
  query?: operations["music_metadata_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["music_metadata_history"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/metadata/{kind}/{id}/history"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{id}", encodeURIComponent(String(parameters["id"])));
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["music_metadata_history"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function music_metadata_restore(
  api: Api,
  parameters: operations["music_metadata_restore"]["parameters"]["path"],
  body: NonNullable<
    operations["music_metadata_restore"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["music_metadata_restore"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/metadata/{kind}/{id}/history/{history_id}/restore"
    .replace("{kind}", encodeURIComponent(String(parameters["kind"])))
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{history_id}", encodeURIComponent(String(parameters["history_id"])));
  return api.request<
    operations["music_metadata_restore"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function music_navigate_queue(
  api: Api,
  body: NonNullable<
    operations["music_navigate_queue"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["music_navigate_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/queue/navigate";
  return api.request<
    operations["music_navigate_queue"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function music_playlist(
  api: Api,
  parameters: operations["music_playlist"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["music_playlist"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/playlists/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["music_playlist"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function music_playlists(
  api: Api,
  query?: operations["music_playlists"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["music_playlists"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/playlists";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["music_playlists"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function music_queue(
  api: Api,
  options?: RequestOptions,
): Promise<operations["music_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/queue";
  return api.request<operations["music_queue"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function music_release(
  api: Api,
  parameters: operations["music_release"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["music_release"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/releases/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["music_release"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function music_release_tracks(
  api: Api,
  parameters: operations["music_release_tracks"]["parameters"]["path"],
  query?: operations["music_release_tracks"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["music_release_tracks"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/releases/{id}/tracks".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["music_release_tracks"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function music_releases(
  api: Api,
  query?: operations["music_releases"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["music_releases"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/releases";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["music_releases"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function music_set_queue(
  api: Api,
  body: NonNullable<operations["music_set_queue"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["music_set_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music/queue";
  return api.request<
    operations["music_set_queue"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function music_update_playlist(
  api: Api,
  parameters: operations["music_update_playlist"]["parameters"]["path"],
  body: NonNullable<
    operations["music_update_playlist"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/music/playlists/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function naming_preview(
  api: Api,
  parameters: operations["naming_preview"]["parameters"]["path"],
  body: NonNullable<operations["naming_preview"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["naming_preview"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/naming/{kind}/preview".replace(
    "{kind}",
    encodeURIComponent(String(parameters["kind"])),
  );
  return api.request<operations["naming_preview"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function naming_settings(
  api: Api,
  options?: RequestOptions,
): Promise<operations["naming_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/naming";
  return api.request<
    operations["naming_settings"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function naming_update(
  api: Api,
  parameters: operations["naming_update"]["parameters"]["path"],
  body: NonNullable<operations["naming_update"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/naming/{kind}".replace(
    "{kind}",
    encodeURIComponent(String(parameters["kind"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function offline_complete(
  api: Api,
  parameters: operations["offline_complete"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/offline/downloads/{id}/complete".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "POST", undefined, options);
}

export function offline_prepare(
  api: Api,
  body: NonNullable<operations["offline_prepare"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["offline_prepare"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/offline/downloads";
  return api.request<
    operations["offline_prepare"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function offline_remove(
  api: Api,
  parameters: operations["offline_remove"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/offline/downloads/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function offline_sync(
  api: Api,
  body: NonNullable<operations["offline_sync"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["offline_sync"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/offline/sync";
  return api.request<operations["offline_sync"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function openapi(
  api: Api,
  options?: RequestOptions,
): Promise<operations["openapi"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/openapi.json";
  return api.request<operations["openapi"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function pairing_approve(
  api: Api,
  body: NonNullable<operations["pairing_approve"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["pairing_approve"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/device/approve";
  return api.request<
    operations["pairing_approve"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function pairing_cancel(
  api: Api,
  body: NonNullable<operations["pairing_cancel"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/auth/device/cancel";
  return api.request<void>(route, "POST", body, options);
}

export function pairing_challenge(
  api: Api,
  query: operations["pairing_challenge"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["pairing_challenge"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/device/challenge";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["pairing_challenge"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function pairing_configure_device(
  api: Api,
  parameters: operations["pairing_configure_device"]["parameters"]["path"],
  body: NonNullable<
    operations["pairing_configure_device"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/devices/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function pairing_devices(
  api: Api,
  options?: RequestOptions,
): Promise<operations["pairing_devices"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/devices";
  return api.request<
    operations["pairing_devices"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function pairing_history(
  api: Api,
  query?: operations["pairing_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["pairing_history"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/pairing-history";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["pairing_history"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function pairing_invitation_cancel(
  api: Api,
  parameters: operations["pairing_invitation_cancel"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/auth/device/invitations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function pairing_invitation_claim(
  api: Api,
  body: NonNullable<
    operations["pairing_invitation_claim"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["pairing_invitation_claim"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/auth/device/invitations/claim";
  return api.request<
    operations["pairing_invitation_claim"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function pairing_invitation_create(
  api: Api,
  options?: RequestOptions,
): Promise<
  operations["pairing_invitation_create"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/auth/device/invitations";
  return api.request<
    operations["pairing_invitation_create"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function pairing_invitation_review(
  api: Api,
  parameters: operations["pairing_invitation_review"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<
  operations["pairing_invitation_review"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/auth/device/invitations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["pairing_invitation_review"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function pairing_policy(
  api: Api,
  options?: RequestOptions,
): Promise<operations["pairing_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/pairing-policy";
  return api.request<operations["pairing_policy"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function pairing_poll(
  api: Api,
  body: NonNullable<operations["pairing_poll"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["pairing_poll"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/device/poll";
  return api.request<operations["pairing_poll"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function pairing_refresh(
  api: Api,
  body: NonNullable<operations["pairing_refresh"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["pairing_refresh"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/device/refresh";
  return api.request<
    operations["pairing_refresh"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function pairing_revoke(
  api: Api,
  parameters: operations["pairing_revoke"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/devices/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function pairing_start(
  api: Api,
  body: NonNullable<operations["pairing_start"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["pairing_start"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auth/device/start";
  return api.request<operations["pairing_start"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function pairing_update_policy(
  api: Api,
  body: NonNullable<
    operations["pairing_update_policy"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["pairing_update_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/pairing-policy";
  return api.request<
    operations["pairing_update_policy"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function plan(
  api: Api,
  query?: operations["plan"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["plan"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plan";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["plan"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function plan_checkout(
  api: Api,
  body: NonNullable<operations["plan_checkout"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["plan_checkout"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plan/checkouts";
  return api.request<operations["plan_checkout"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function plan_checkout_progress(
  api: Api,
  parameters: operations["plan_checkout_progress"]["parameters"]["path"],
  query?: operations["plan_checkout_progress"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["plan_checkout_progress"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plan/checkouts/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["plan_checkout_progress"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function plan_import_licence(
  api: Api,
  body: NonNullable<
    operations["plan_import_licence"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["plan_import_licence"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plan/licence-file";
  return api.request<
    operations["plan_import_licence"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function plan_play_purchase_ids(
  api: Api,
  body: NonNullable<
    operations["plan_play_purchase_ids"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["plan_play_purchase_ids"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plan/play-purchase-ids";
  return api.request<
    operations["plan_play_purchase_ids"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function plan_refresh(
  api: Api,
  query?: operations["plan_refresh"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["plan_refresh"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plan/refresh";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["plan_refresh"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "POST",
    undefined,
    options,
  );
}

export function plan_restore(
  api: Api,
  options?: RequestOptions,
): Promise<operations["plan_restore"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plan/restore";
  return api.request<operations["plan_restore"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    undefined,
    options,
  );
}

export function playback_cache_status(
  api: Api,
  options?: RequestOptions,
): Promise<operations["playback_cache_status"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/playback-cache";
  return api.request<
    operations["playback_cache_status"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function playback_cache_update(
  api: Api,
  body: NonNullable<
    operations["playback_cache_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["playback_cache_update"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/playback-cache";
  return api.request<
    operations["playback_cache_update"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function playback_cancel(
  api: Api,
  parameters: operations["playback_cancel"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/playback/sessions/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function playback_create(
  api: Api,
  body: NonNullable<operations["playback_create"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["playback_create"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playback/sessions";
  return api.request<
    operations["playback_create"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function playback_lyrics(
  api: Api,
  parameters: operations["playback_lyrics"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["playback_lyrics"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playback/sessions/{id}/lyrics".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["playback_lyrics"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function playback_plan(
  api: Api,
  body: NonNullable<operations["playback_plan"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["playback_plan"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playback/plans";
  return api.request<operations["playback_plan"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function playback_progress(
  api: Api,
  parameters: operations["playback_progress"]["parameters"]["path"],
  body: NonNullable<operations["playback_progress"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["playback_progress"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playback/sessions/{id}/progress".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["playback_progress"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function playback_renew(
  api: Api,
  parameters: operations["playback_renew"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["playback_renew"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playback/sessions/{id}/renew".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["playback_renew"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    undefined,
    options,
  );
}

export function profile_appearance(
  api: Api,
  options?: RequestOptions,
): Promise<operations["profile_appearance"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/profile/appearance";
  return api.request<
    operations["profile_appearance"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function profile_appearance_update(
  api: Api,
  body: NonNullable<
    operations["profile_appearance_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/profile/appearance";
  return api.request<void>(route, "PUT", body, options);
}

export function profile_playback_languages(
  api: Api,
  options?: RequestOptions,
): Promise<
  operations["profile_playback_languages"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/profile/playback-languages";
  return api.request<
    operations["profile_playback_languages"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function profile_playback_languages_update(
  api: Api,
  body: NonNullable<
    operations["profile_playback_languages_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/profile/playback-languages";
  return api.request<void>(route, "PUT", body, options);
}

export function provider_operation(
  api: Api,
  parameters: operations["provider_operation"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["provider_operation"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/provider-operations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["provider_operation"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function provider_operation_cancel(
  api: Api,
  parameters: operations["provider_operation_cancel"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/provider-operations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function recommendations_answer(
  api: Api,
  parameters: operations["recommendations_answer"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["recommendations_answer"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/recommendations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["recommendations_answer"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function recommendations_ask(
  api: Api,
  body: NonNullable<
    operations["recommendations_ask"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["recommendations_ask"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/recommendations";
  return api.request<
    operations["recommendations_ask"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function remote_receive(
  api: Api,
  body: NonNullable<operations["remote_receive"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["remote_receive"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/remote/receiver";
  return api.request<operations["remote_receive"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function remote_receivers(
  api: Api,
  options?: RequestOptions,
): Promise<operations["remote_receivers"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/remote/receivers";
  return api.request<
    operations["remote_receivers"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function remote_send(
  api: Api,
  parameters: operations["remote_send"]["parameters"]["path"],
  body: NonNullable<operations["remote_send"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/remote/receivers/{id}/commands".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "POST", body, options);
}

export function request_from_provider(
  api: Api,
  body: NonNullable<
    operations["request_from_provider"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["request_from_provider"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/requests/from-provider";
  return api.request<
    operations["request_from_provider"]["responses"][202]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function request_release_search(
  api: Api,
  parameters: operations["request_release_search"]["parameters"]["path"],
  body: NonNullable<
    operations["request_release_search"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["request_release_search"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/release-search".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["request_release_search"]["responses"][202]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function request_release_search_next(
  api: Api,
  parameters: operations["request_release_search_next"]["parameters"]["path"],
  body: NonNullable<
    operations["request_release_search_next"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["request_release_search_next"]["responses"][202]["content"]["application/json"]
> {
  const route = "/api/v1/requests/{id}/release-search/{search_id}/next"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{search_id}", encodeURIComponent(String(parameters["search_id"])));
  return api.request<
    operations["request_release_search_next"]["responses"][202]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function request_release_submit(
  api: Api,
  parameters: operations["request_release_submit"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["request_release_submit"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/releases/{release_id}/submit"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{release_id}", encodeURIComponent(String(parameters["release_id"])));
  return api.request<
    operations["request_release_submit"]["responses"][202]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function request_releases(
  api: Api,
  parameters: operations["request_releases"]["parameters"]["path"],
  query?: operations["request_releases"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["request_releases"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/releases".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["request_releases"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function request_search_monitor(
  api: Api,
  parameters: operations["request_search_monitor"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["request_search_monitor"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/search-monitor".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["request_search_monitor"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function request_search_monitor_update(
  api: Api,
  parameters: operations["request_search_monitor_update"]["parameters"]["path"],
  body: NonNullable<
    operations["request_search_monitor_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["request_search_monitor_update"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/requests/{id}/search-monitor".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["request_search_monitor_update"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function request_searches(
  api: Api,
  parameters: operations["request_searches"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["request_searches"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/searches".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["request_searches"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function requests_create(
  api: Api,
  body: NonNullable<operations["requests_create"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["requests_create"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests";
  return api.request<
    operations["requests_create"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function requests_detail(
  api: Api,
  parameters: operations["requests_detail"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["requests_detail"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["requests_detail"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function requests_list(
  api: Api,
  options?: RequestOptions,
): Promise<operations["requests_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests";
  return api.request<operations["requests_list"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function requests_policy(
  api: Api,
  parameters: operations["requests_policy"]["parameters"]["path"],
  query?: operations["requests_policy"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["requests_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/profiles/{id}/request-policy".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["requests_policy"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function requests_policy_profiles(
  api: Api,
  query?: operations["requests_policy_profiles"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["requests_policy_profiles"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/request-policy-profiles";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["requests_policy_profiles"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function requests_quota(
  api: Api,
  query?: operations["requests_quota"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["requests_quota"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/quota";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["requests_quota"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function requests_summary(
  api: Api,
  options?: RequestOptions,
): Promise<operations["requests_summary"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/summary";
  return api.request<
    operations["requests_summary"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function requests_transition(
  api: Api,
  parameters: operations["requests_transition"]["parameters"]["path"],
  body: NonNullable<
    operations["requests_transition"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/requests/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PATCH", body, options);
}

export function requests_update_policy(
  api: Api,
  parameters: operations["requests_update_policy"]["parameters"]["path"],
  body: NonNullable<
    operations["requests_update_policy"]["requestBody"]
  >["content"]["application/json"],
  query?: operations["requests_update_policy"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["requests_update_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/profiles/{id}/request-policy".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["requests_update_policy"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "PUT", body, options);
}

export function series_languages(
  api: Api,
  parameters: operations["series_languages"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["series_languages"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/series/{id}/languages".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["series_languages"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function series_languages_forget(
  api: Api,
  parameters: operations["series_languages_forget"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/television/series/{id}/languages".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function serverCapabilities(
  api: Api,
  options?: RequestOptions,
): Promise<operations["serverCapabilities"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/server/capabilities";
  return api.request<
    operations["serverCapabilities"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function setup_create(
  api: Api,
  body: NonNullable<operations["setup_create"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["setup_create"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/setup";
  return api.request<operations["setup_create"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function setup_status(
  api: Api,
  options?: RequestOptions,
): Promise<operations["setup_status"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/setup";
  return api.request<operations["setup_status"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function speech_update(
  api: Api,
  body: NonNullable<operations["speech_update"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/speech";
  return api.request<void>(route, "PUT", body, options);
}

export function speech_warmup(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/speech/warmup";
  return api.request<void>(route, "POST", undefined, options);
}

export function storage_balance(
  api: Api,
  options?: RequestOptions,
): Promise<operations["storage_balance"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/storage-balance";
  return api.request<
    operations["storage_balance"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function storage_balance_plan(
  api: Api,
  options?: RequestOptions,
): Promise<operations["storage_balance_plan"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/storage-balance/plan";
  return api.request<
    operations["storage_balance_plan"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function storage_balance_run(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/storage-balance/run";
  return api.request<void>(route, "POST", undefined, options);
}

export function storage_balance_stop(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/storage-balance/stop";
  return api.request<void>(route, "POST", undefined, options);
}

export function storage_balance_update(
  api: Api,
  body: NonNullable<
    operations["storage_balance_update"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["storage_balance_update"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/storage-balance";
  return api.request<
    operations["storage_balance_update"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function storage_disk_folders(
  api: Api,
  query: operations["storage_disk_folders"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["storage_disk_folders"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/storage/disks/folders";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["storage_disk_folders"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function storage_disks(
  api: Api,
  options?: RequestOptions,
): Promise<operations["storage_disks"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/storage/disks";
  return api.request<operations["storage_disks"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function television_create_order(
  api: Api,
  parameters: operations["television_create_order"]["parameters"]["path"],
  body: NonNullable<
    operations["television_create_order"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["television_create_order"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/series/{id}/orders".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["television_create_order"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function television_delete_order(
  api: Api,
  parameters: operations["television_delete_order"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/television/orders/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function television_detail(
  api: Api,
  parameters: operations["television_detail"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["television_detail"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/series/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["television_detail"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function television_episodes(
  api: Api,
  parameters: operations["television_episodes"]["parameters"]["path"],
  query?: operations["television_episodes"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["television_episodes"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/series/{id}/episodes".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["television_episodes"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function television_expected(
  api: Api,
  parameters: operations["television_expected"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["television_expected"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/series/{id}/expected".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["television_expected"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function television_expected_history(
  api: Api,
  parameters: operations["television_expected_history"]["parameters"]["path"],
  query?: operations["television_expected_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["television_expected_history"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/television/series/{id}/expected/history".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["television_expected_history"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function television_facets(
  api: Api,
  query?: operations["television_facets"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["television_facets"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/series/facets";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["television_facets"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function television_match(
  api: Api,
  parameters: operations["television_match"]["parameters"]["path"],
  body: NonNullable<operations["television_match"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/television/items/{id}/match".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function television_next(
  api: Api,
  parameters: operations["television_next"]["parameters"]["path"],
  query?: operations["television_next"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["television_next"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/series/{id}/next".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["television_next"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function television_order(
  api: Api,
  parameters: operations["television_order"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["television_order"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/orders/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["television_order"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function television_order_history(
  api: Api,
  parameters: operations["television_order_history"]["parameters"]["path"],
  query?: operations["television_order_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["television_order_history"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/television/orders/{id}/history".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["television_order_history"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function television_order_members(
  api: Api,
  parameters: operations["television_order_members"]["parameters"]["path"],
  query?: operations["television_order_members"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["television_order_members"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/television/series/{id}/order-members".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["television_order_members"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function television_orders(
  api: Api,
  parameters: operations["television_orders"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["television_orders"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/series/{id}/orders".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["television_orders"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function television_restore_expected(
  api: Api,
  parameters: operations["television_restore_expected"]["parameters"]["path"],
  body: NonNullable<
    operations["television_restore_expected"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/television/series/{id}/expected/history/{history_id}/restore"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{history_id}", encodeURIComponent(String(parameters["history_id"])));
  return api.request<void>(route, "POST", body, options);
}

export function television_restore_order(
  api: Api,
  parameters: operations["television_restore_order"]["parameters"]["path"],
  body: NonNullable<
    operations["television_restore_order"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/television/orders/{id}/history/{history_id}/restore"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{history_id}", encodeURIComponent(String(parameters["history_id"])));
  return api.request<void>(route, "POST", body, options);
}

export function television_reviews(
  api: Api,
  query?: operations["television_reviews"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["television_reviews"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/reviews";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["television_reviews"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function television_select_order(
  api: Api,
  parameters: operations["television_select_order"]["parameters"]["path"],
  body: NonNullable<
    operations["television_select_order"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/television/series/{id}/order".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function television_series(
  api: Api,
  query?: operations["television_series"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["television_series"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/series";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["television_series"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function television_set_expected(
  api: Api,
  parameters: operations["television_set_expected"]["parameters"]["path"],
  body: NonNullable<
    operations["television_set_expected"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/television/series/{id}/expected".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function television_state(
  api: Api,
  parameters: operations["television_state"]["parameters"]["path"],
  body: NonNullable<operations["television_state"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/television/series/{id}/state".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function television_update_order(
  api: Api,
  parameters: operations["television_update_order"]["parameters"]["path"],
  body: NonNullable<
    operations["television_update_order"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/television/orders/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function television_watched(
  api: Api,
  parameters: operations["television_watched"]["parameters"]["path"],
  body: NonNullable<operations["television_watched"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/television/episodes/{id}/watched".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function uploads_cancel(
  api: Api,
  parameters: operations["uploads_cancel"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/uploads/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function uploads_create(
  api: Api,
  body: NonNullable<operations["uploads_create"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["uploads_create"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/uploads";
  return api.request<operations["uploads_create"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function uploads_episode(
  api: Api,
  parameters: operations["uploads_episode"]["parameters"]["path"],
  body: NonNullable<operations["uploads_episode"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["uploads_episode"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/uploads/{id}/episode".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["uploads_episode"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function uploads_inspect(
  api: Api,
  parameters: operations["uploads_inspect"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["uploads_inspect"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/uploads/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["uploads_inspect"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function uploads_list(
  api: Api,
  options?: RequestOptions,
): Promise<operations["uploads_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/uploads";
  return api.request<operations["uploads_list"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function video_attach_queue(
  api: Api,
  body: NonNullable<operations["video_attach_queue"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["video_attach_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/queue/attach";
  return api.request<
    operations["video_attach_queue"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function video_claim_queue(
  api: Api,
  body: NonNullable<operations["video_claim_queue"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["video_claim_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/queue/claim";
  return api.request<
    operations["video_claim_queue"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function video_navigate_queue(
  api: Api,
  body: NonNullable<
    operations["video_navigate_queue"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["video_navigate_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/queue/navigate";
  return api.request<
    operations["video_navigate_queue"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function video_queue(
  api: Api,
  options?: RequestOptions,
): Promise<operations["video_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/queue";
  return api.request<operations["video_queue"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function video_set_queue(
  api: Api,
  body: NonNullable<operations["video_set_queue"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["video_set_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/television/queue";
  return api.request<
    operations["video_set_queue"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function wanted(
  api: Api,
  options?: RequestOptions,
): Promise<operations["wanted"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/wanted";
  return api.request<operations["wanted"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function wanted_update(
  api: Api,
  body: NonNullable<operations["wanted_update"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["wanted_update"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/wanted";
  return api.request<operations["wanted_update"]["responses"][200]["content"]["application/json"]>(
    route,
    "PUT",
    body,
    options,
  );
}

export function watchlist_list(
  api: Api,
  query?: operations["watchlist_list"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["watchlist_list"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/watchlist";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["watchlist_list"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function watchlist_save(
  api: Api,
  body: NonNullable<operations["watchlist_save"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/watchlist";
  return api.request<void>(route, "PUT", body, options);
}

export function windowsAppUpdate(
  api: Api,
  parameters: operations["windowsAppUpdate"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["windowsAppUpdate"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/app-updates/windows/{installer}".replace(
    "{installer}",
    encodeURIComponent(String(parameters["installer"])),
  );
  return api.request<
    operations["windowsAppUpdate"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function youtube_account(
  api: Api,
  options?: RequestOptions,
): Promise<operations["youtube_account"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/account";
  return api.request<
    operations["youtube_account"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function youtube_cancel_sign_in(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/youtube/sign-in";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function youtube_channel(
  api: Api,
  parameters: operations["youtube_channel"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["youtube_channel"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/channels/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["youtube_channel"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function youtube_channel_playlists(
  api: Api,
  parameters: operations["youtube_channel_playlists"]["parameters"]["path"],
  query?: operations["youtube_channel_playlists"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["youtube_channel_playlists"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/youtube/channels/{id}/playlists".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["youtube_channel_playlists"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function youtube_channel_videos(
  api: Api,
  parameters: operations["youtube_channel_videos"]["parameters"]["path"],
  query?: operations["youtube_channel_videos"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["youtube_channel_videos"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/channels/{id}/videos".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["youtube_channel_videos"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function youtube_configure(
  api: Api,
  body: NonNullable<operations["youtube_configure"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["youtube_configure"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/setup";
  return api.request<
    operations["youtube_configure"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function youtube_dismiss_progress(
  api: Api,
  parameters: operations["youtube_dismiss_progress"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/youtube/videos/{id}/progress".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function youtube_feed(
  api: Api,
  options?: RequestOptions,
): Promise<operations["youtube_feed"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/feed";
  return api.request<operations["youtube_feed"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function youtube_history(
  api: Api,
  options?: RequestOptions,
): Promise<operations["youtube_history"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/history";
  return api.request<
    operations["youtube_history"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function youtube_home(
  api: Api,
  query?: operations["youtube_home"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["youtube_home"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/home";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["youtube_home"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function youtube_library(
  api: Api,
  options?: RequestOptions,
): Promise<operations["youtube_library"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/library";
  return api.request<
    operations["youtube_library"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function youtube_playlist(
  api: Api,
  parameters: operations["youtube_playlist"]["parameters"]["path"],
  query?: operations["youtube_playlist"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["youtube_playlist"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/playlists/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["youtube_playlist"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function youtube_rate(
  api: Api,
  parameters: operations["youtube_rate"]["parameters"]["path"],
  body: NonNullable<operations["youtube_rate"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/youtube/videos/{id}/rating".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function youtube_remove_setup(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/youtube/setup";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function youtube_save_progress(
  api: Api,
  parameters: operations["youtube_save_progress"]["parameters"]["path"],
  body: NonNullable<
    operations["youtube_save_progress"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/youtube/videos/{id}/progress".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "PUT", body, options);
}

export function youtube_search(
  api: Api,
  query: operations["youtube_search"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["youtube_search"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/search";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["youtube_search"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function youtube_setup(
  api: Api,
  options?: RequestOptions,
): Promise<operations["youtube_setup"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/setup";
  return api.request<operations["youtube_setup"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function youtube_sign_in(
  api: Api,
  options?: RequestOptions,
): Promise<operations["youtube_sign_in"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/sign-in";
  return api.request<
    operations["youtube_sign_in"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function youtube_sign_in_poll(
  api: Api,
  options?: RequestOptions,
): Promise<operations["youtube_sign_in_poll"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/sign-in/poll";
  return api.request<
    operations["youtube_sign_in_poll"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function youtube_sign_out(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/youtube/account";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function youtube_subscribe(
  api: Api,
  parameters: operations["youtube_subscribe"]["parameters"]["path"],
  body: NonNullable<operations["youtube_subscribe"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["youtube_subscribe"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/channels/{id}/subscription".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["youtube_subscribe"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function youtube_subscriptions(
  api: Api,
  options?: RequestOptions,
): Promise<operations["youtube_subscriptions"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/subscriptions";
  return api.request<
    operations["youtube_subscriptions"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function youtube_video(
  api: Api,
  parameters: operations["youtube_video"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["youtube_video"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube/videos/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["youtube_video"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}
