import type { operations } from "@foxytail/contracts";
import type { Api, RequestOptions } from "./index.ts";

export function add_favorite(
  api: Api,
  parameters: operations["add_favorite"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["add_favorite"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/favorite".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["add_favorite"]["responses"][200]["content"]["application/json"]>(
    route,
    "PUT",
    undefined,
    options,
  );
}

export function add_library_folder(
  api: Api,
  parameters: operations["add_library_folder"]["parameters"]["path"],
  body: NonNullable<operations["add_library_folder"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["add_library_folder"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/folders".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["add_library_folder"]["responses"][201]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function approve_device_pairing(
  api: Api,
  body: NonNullable<
    operations["approve_device_pairing"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["approve_device_pairing"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/device-pairings/approve";
  return api.request<
    operations["approve_device_pairing"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function approve_request(
  api: Api,
  parameters: operations["approve_request"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["approve_request"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/approve".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["approve_request"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function approve_settings(
  api: Api,
  body: NonNullable<operations["approve_settings"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["approve_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings-approvals";
  return api.request<
    operations["approve_settings"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function ask_about_book(
  api: Api,
  parameters: operations["ask_about_book"]["parameters"]["path"],
  body: NonNullable<operations["ask_about_book"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["ask_about_book"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/{id}/questions".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["ask_about_book"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function ask_for_recommendations(
  api: Api,
  body: NonNullable<
    operations["ask_for_recommendations"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["ask_for_recommendations"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/recommendations";
  return api.request<
    operations["ask_for_recommendations"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function attach_video_queue(
  api: Api,
  body: NonNullable<operations["attach_video_queue"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["attach_video_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/video-queues/attach";
  return api.request<
    operations["attach_video_queue"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function cancel_device_invitation(
  api: Api,
  parameters: operations["cancel_device_invitation"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/device-invitations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function cancel_device_pairing(
  api: Api,
  body: NonNullable<
    operations["cancel_device_pairing"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["cancel_device_pairing"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/device-pairings/cancel";
  return api.request<
    operations["cancel_device_pairing"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function cancel_job(
  api: Api,
  parameters: operations["cancel_job"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/jobs/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<void>(route, "DELETE", undefined, options);
}

export function cancel_release_submission(
  api: Api,
  parameters: operations["cancel_release_submission"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/acquisitions/{id}/submission".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function cancel_request(
  api: Api,
  parameters: operations["cancel_request"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["cancel_request"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/cancel".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["cancel_request"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    undefined,
    options,
  );
}

export function cancel_upload(
  api: Api,
  parameters: operations["cancel_upload"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/uploads/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function cancel_youtube_sign_in(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/youtube-sign-ins/current";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function change_collection_entries(
  api: Api,
  parameters: operations["change_collection_entries"]["parameters"]["path"],
  body: NonNullable<
    operations["change_collection_entries"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["change_collection_entries"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/collections/{id}/entries".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["change_collection_entries"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function check_indexer_capabilities(
  api: Api,
  parameters: operations["check_indexer_capabilities"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<
  operations["check_indexer_capabilities"]["responses"][202]["content"]["application/json"]
> {
  const route = "/api/v1/integrations/{id}/check-capabilities".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["check_indexer_capabilities"]["responses"][202]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function choose_artwork(
  api: Api,
  parameters: operations["choose_artwork"]["parameters"]["path"],
  body: NonNullable<operations["choose_artwork"]["requestBody"]>["content"]["application/json"],
  query: operations["choose_artwork"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["choose_artwork"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artworks/{id}/choose".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["choose_artwork"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "POST",
    body,
    options,
  );
}

export function choose_item_languages(
  api: Api,
  parameters: operations["choose_item_languages"]["parameters"]["path"],
  body: NonNullable<
    operations["choose_item_languages"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["choose_item_languages"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/languages".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["choose_item_languages"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function choose_session_viewers(
  api: Api,
  body: NonNullable<
    operations["choose_session_viewers"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["choose_session_viewers"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/sessions/viewers";
  return api.request<
    operations["choose_session_viewers"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function claim_device_invitation(
  api: Api,
  body: NonNullable<
    operations["claim_device_invitation"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["claim_device_invitation"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/device-invitations/claim";
  return api.request<
    operations["claim_device_invitation"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function claim_video_queue(
  api: Api,
  body: NonNullable<operations["claim_video_queue"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["claim_video_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/video-queues/claim";
  return api.request<
    operations["claim_video_queue"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function complete_offline_download(
  api: Api,
  parameters: operations["complete_offline_download"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<
  operations["complete_offline_download"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/offline-downloads/{id}/complete".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["complete_offline_download"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function connect_mimorii(
  api: Api,
  body: NonNullable<operations["connect_mimorii"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["connect_mimorii"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/mimorii";
  return api.request<
    operations["connect_mimorii"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function control_download(
  api: Api,
  body: NonNullable<operations["control_download"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["control_download"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/downloads/control";
  return api.request<
    operations["control_download"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function control_playback(
  api: Api,
  parameters: operations["control_playback"]["parameters"]["path"],
  body: NonNullable<operations["control_playback"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["control_playback"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/remote-receivers/{id}/commands".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["control_playback"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function correct_segments(
  api: Api,
  parameters: operations["correct_segments"]["parameters"]["path"],
  body: NonNullable<operations["correct_segments"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["correct_segments"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/media-files/{id}/segments".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["correct_segments"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function count_removed_titles(
  api: Api,
  options?: RequestOptions,
): Promise<operations["count_removed_titles"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/removed-titles";
  return api.request<
    operations["count_removed_titles"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function create_access_token(
  api: Api,
  body: NonNullable<
    operations["create_access_token"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_access_token"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/access-tokens";
  return api.request<
    operations["create_access_token"]["responses"][201]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function create_account(
  api: Api,
  body: NonNullable<operations["create_account"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_account"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/accounts";
  return api.request<operations["create_account"]["responses"][201]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function create_collection(
  api: Api,
  body: NonNullable<operations["create_collection"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_collection"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/collections";
  return api.request<
    operations["create_collection"]["responses"][201]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function create_device_invitation(
  api: Api,
  options?: RequestOptions,
): Promise<
  operations["create_device_invitation"]["responses"][201]["content"]["application/json"]
> {
  const route = "/api/v1/device-invitations";
  return api.request<
    operations["create_device_invitation"]["responses"][201]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function create_episode_order(
  api: Api,
  parameters: operations["create_episode_order"]["parameters"]["path"],
  body: NonNullable<
    operations["create_episode_order"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_episode_order"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}/orders".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["create_episode_order"]["responses"][201]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function create_import(
  api: Api,
  body: NonNullable<operations["create_import"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_import"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/imports";
  return api.request<operations["create_import"]["responses"][201]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function create_integration(
  api: Api,
  body: NonNullable<operations["create_integration"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_integration"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/integrations";
  return api.request<
    operations["create_integration"]["responses"][201]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function create_library(
  api: Api,
  body: NonNullable<operations["create_library"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_library"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/libraries";
  return api.request<operations["create_library"]["responses"][201]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function create_offline_download(
  api: Api,
  body: NonNullable<
    operations["create_offline_download"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_offline_download"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/offline-downloads";
  return api.request<
    operations["create_offline_download"]["responses"][201]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function create_plan_checkout(
  api: Api,
  body: NonNullable<
    operations["create_plan_checkout"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_plan_checkout"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/plan-checkouts";
  return api.request<
    operations["create_plan_checkout"]["responses"][201]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function create_play_purchase(
  api: Api,
  body: NonNullable<
    operations["create_play_purchase"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_play_purchase"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/play-purchases";
  return api.request<
    operations["create_play_purchase"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function create_playlist(
  api: Api,
  body: NonNullable<operations["create_playlist"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_playlist"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/playlists";
  return api.request<
    operations["create_playlist"]["responses"][201]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function create_request(
  api: Api,
  body: NonNullable<operations["create_request"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_request"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/requests";
  return api.request<operations["create_request"]["responses"][201]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function create_upload(
  api: Api,
  body: NonNullable<operations["create_upload"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["create_upload"]["responses"][201]["content"]["application/json"]> {
  const route = "/api/v1/uploads";
  return api.request<operations["create_upload"]["responses"][201]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function create_webhook_subscription(
  api: Api,
  body: NonNullable<
    operations["create_webhook_subscription"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["create_webhook_subscription"]["responses"][201]["content"]["application/json"]
> {
  const route = "/api/v1/webhook-subscriptions";
  return api.request<
    operations["create_webhook_subscription"]["responses"][201]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function decide_app_authorization(
  api: Api,
  body: NonNullable<
    operations["decide_app_authorization"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["decide_app_authorization"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/app-authorizations/decide";
  return api.request<
    operations["decide_app_authorization"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function delete_account(
  api: Api,
  parameters: operations["delete_account"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/accounts/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_account_avatar(
  api: Api,
  parameters: operations["delete_account_avatar"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/accounts/{id}/avatar".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_account_pin(
  api: Api,
  parameters: operations["delete_account_pin"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/accounts/{id}/pin".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_artwork(
  api: Api,
  parameters: operations["delete_artwork"]["parameters"]["path"],
  query: operations["delete_artwork"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/artworks/{id}/images/{variant}"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{variant}", encodeURIComponent(String(parameters["variant"])));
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

export function delete_book_progress(
  api: Api,
  parameters: operations["delete_book_progress"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/books/{id}/progress".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_collection(
  api: Api,
  parameters: operations["delete_collection"]["parameters"]["path"],
  body: NonNullable<operations["delete_collection"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/collections/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", body, options);
}

export function delete_episode_order(
  api: Api,
  parameters: operations["delete_episode_order"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/episode-orders/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_google_push_setup(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/settings/google-push";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_integration(
  api: Api,
  parameters: operations["delete_integration"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/integrations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_library(
  api: Api,
  parameters: operations["delete_library"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/libraries/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_library_folder(
  api: Api,
  parameters: operations["delete_library_folder"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/libraries/{id}/folders/{folderId}"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{folderId}", encodeURIComponent(String(parameters["folderId"])));
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_metadata_override(
  api: Api,
  parameters: operations["delete_metadata_override"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/items/{id}/metadata-overrides/{field}"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{field}", encodeURIComponent(String(parameters["field"])));
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_movie_file(
  api: Api,
  parameters: operations["delete_movie_file"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/files/{fileId}"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{fileId}", encodeURIComponent(String(parameters["fileId"])));
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_movie_files(
  api: Api,
  parameters: operations["delete_movie_files"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/files".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_my_avatar(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/avatars/me";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_offline_download(
  api: Api,
  parameters: operations["delete_offline_download"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/offline-downloads/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_playlist(
  api: Api,
  parameters: operations["delete_playlist"]["parameters"]["path"],
  query: operations["delete_playlist"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/playlists/{id}".replace(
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

export function delete_push_subscription(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/push-subscriptions/current";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_sign_in_provider(
  api: Api,
  parameters: operations["delete_sign_in_provider"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/sign-in-providers/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_webhook_subscription(
  api: Api,
  parameters: operations["delete_webhook_subscription"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/webhook-subscriptions/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_youtube_progress(
  api: Api,
  parameters: operations["delete_youtube_progress"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/youtube-videos/{id}/progress".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function delete_youtube_setup(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/settings/youtube";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function detect_segments(
  api: Api,
  parameters: operations["detect_segments"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/media-files/{id}/segments".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function disconnect_mimorii(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/settings/mimorii";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function discover_titles(
  api: Api,
  query: operations["discover_titles"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["discover_titles"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/featured-titles";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["discover_titles"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function dismiss_continue_watching(
  api: Api,
  parameters: operations["dismiss_continue_watching"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/continue-watching-items/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function download_release(
  api: Api,
  parameters: operations["download_release"]["parameters"]["path"],
  body: NonNullable<operations["download_release"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["download_release"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/download-release".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["download_release"]["responses"][202]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function fetch_provider_metadata(
  api: Api,
  parameters: operations["fetch_provider_metadata"]["parameters"]["path"],
  body: NonNullable<
    operations["fetch_provider_metadata"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["fetch_provider_metadata"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/integrations/{id}/fetch-metadata".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["fetch_provider_metadata"]["responses"][202]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function find_more_releases(
  api: Api,
  parameters: operations["find_more_releases"]["parameters"]["path"],
  body: NonNullable<operations["find_more_releases"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["find_more_releases"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/find-more-releases".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["find_more_releases"]["responses"][202]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function find_releases(
  api: Api,
  parameters: operations["find_releases"]["parameters"]["path"],
  body: NonNullable<operations["find_releases"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["find_releases"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/find-releases".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["find_releases"]["responses"][202]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function find_titles(
  api: Api,
  body: NonNullable<operations["find_titles"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["find_titles"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/title-searches";
  return api.request<operations["find_titles"]["responses"][202]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function find_youtube_videos(
  api: Api,
  query: operations["find_youtube_videos"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["find_youtube_videos"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-videos/search";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["find_youtube_videos"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function follow_series(
  api: Api,
  body: NonNullable<operations["follow_series"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["follow_series"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/followed-series";
  return api.request<operations["follow_series"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function forget_movie_languages(
  api: Api,
  parameters: operations["forget_movie_languages"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/languages".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function forget_series_languages(
  api: Api,
  parameters: operations["forget_series_languages"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/series/{id}/languages".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function get_active_streams(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_active_streams"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/streams";
  return api.request<
    operations["get_active_streams"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_album(
  api: Api,
  parameters: operations["get_album"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_album"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/albums/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["get_album"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_appearance(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_appearance"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/appearance";
  return api.request<operations["get_appearance"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_artist(
  api: Api,
  parameters: operations["get_artist"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_artist"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artists/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["get_artist"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_artwork_candidates(
  api: Api,
  parameters: operations["get_artwork_candidates"]["parameters"]["path"],
  query: operations["get_artwork_candidates"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_artwork_candidates"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artworks/{id}/candidates".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_artwork_candidates"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_artwork_refresh(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_artwork_refresh"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/artwork-refresh";
  return api.request<
    operations["get_artwork_refresh"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_artwork_selection(
  api: Api,
  parameters: operations["get_artwork_selection"]["parameters"]["path"],
  query: operations["get_artwork_selection"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_artwork_selection"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artworks/{id}/selection".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_artwork_selection"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_book(
  api: Api,
  parameters: operations["get_book"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_book"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["get_book"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_book_answer(
  api: Api,
  parameters: operations["get_book_answer"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_book_answer"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/{id}/questions/{questionId}"
    .replace("{id}", encodeURIComponent(String(parameters["id"])))
    .replace("{questionId}", encodeURIComponent(String(parameters["questionId"])));
  return api.request<
    operations["get_book_answer"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_book_facets(
  api: Api,
  query?: operations["get_book_facets"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_book_facets"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/facets";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_book_facets"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_book_text(
  api: Api,
  parameters: operations["get_book_text"]["parameters"]["path"],
  query: operations["get_book_text"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_book_text"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/{id}/text".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["get_book_text"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function get_current_device_settings(
  api: Api,
  options?: RequestOptions,
): Promise<
  operations["get_current_device_settings"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/device-settings/current";
  return api.request<
    operations["get_current_device_settings"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_device_invitation(
  api: Api,
  parameters: operations["get_device_invitation"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_device_invitation"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/device-invitations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_device_invitation"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_device_pairing(
  api: Api,
  query: operations["get_device_pairing"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_device_pairing"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/device-pairings/challenge";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_device_pairing"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_device_settings(
  api: Api,
  parameters: operations["get_device_settings"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_device_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/devices/{id}/settings".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_device_settings"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_download_queue(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_download_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/downloads";
  return api.request<
    operations["get_download_queue"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_downloader_settings(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_downloader_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/downloader";
  return api.request<
    operations["get_downloader_settings"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_episode_order(
  api: Api,
  parameters: operations["get_episode_order"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_episode_order"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/episode-orders/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_episode_order"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_expected_episodes(
  api: Api,
  parameters: operations["get_expected_episodes"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_expected_episodes"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}/expected".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_expected_episodes"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_franchise(
  api: Api,
  parameters: operations["get_franchise"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_franchise"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/franchises/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["get_franchise"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_google_push_setup(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_google_push_setup"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/google-push";
  return api.request<
    operations["get_google_push_setup"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_home_layout(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_home_layout"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/home";
  return api.request<
    operations["get_home_layout"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_import_review(
  api: Api,
  parameters: operations["get_import_review"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_import_review"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/downloads/{downloadId}/import-review".replace(
    "{downloadId}",
    encodeURIComponent(String(parameters["downloadId"])),
  );
  return api.request<
    operations["get_import_review"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_item(
  api: Api,
  parameters: operations["get_item"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_item"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["get_item"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_item_metadata(
  api: Api,
  parameters: operations["get_item_metadata"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_item_metadata"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/metadata".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_item_metadata"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_item_tracks(
  api: Api,
  parameters: operations["get_item_tracks"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_item_tracks"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/tracks".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_item_tracks"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_job(
  api: Api,
  parameters: operations["get_job"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_job"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/jobs/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["get_job"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_me(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_me"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/me";
  return api.request<operations["get_me"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_metadata_policy(
  api: Api,
  parameters: operations["get_metadata_policy"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_metadata_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/metadata-policy".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_metadata_policy"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_mimorii_connection(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_mimorii_connection"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/mimorii";
  return api.request<
    operations["get_mimorii_connection"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_movie(
  api: Api,
  parameters: operations["get_movie"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_movie"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["get_movie"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_movie_facets(
  api: Api,
  query?: operations["get_movie_facets"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_movie_facets"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/facets";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_movie_facets"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_movie_languages(
  api: Api,
  parameters: operations["get_movie_languages"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_movie_languages"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}/languages".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_movie_languages"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_movie_metadata_links(
  api: Api,
  parameters: operations["get_movie_metadata_links"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<
  operations["get_movie_metadata_links"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/movies/{id}/metadata-links".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_movie_metadata_links"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_music_facets(
  api: Api,
  query?: operations["get_music_facets"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_music_facets"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/albums/facets";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_music_facets"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_music_metadata(
  api: Api,
  parameters: operations["get_music_metadata"]["parameters"]["path"],
  query: operations["get_music_metadata"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_music_metadata"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music-entities/{id}/metadata".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_music_metadata"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_music_queue(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_music_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music-queues/current";
  return api.request<
    operations["get_music_queue"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_my_avatar(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_my_avatar"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/avatars/me";
  return api.request<operations["get_my_avatar"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_naming_settings(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_naming_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/naming";
  return api.request<
    operations["get_naming_settings"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_next_episode(
  api: Api,
  parameters: operations["get_next_episode"]["parameters"]["path"],
  query?: operations["get_next_episode"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_next_episode"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}/next".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_next_episode"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_notification_choices(
  api: Api,
  options?: RequestOptions,
): Promise<
  operations["get_notification_choices"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/settings/notifications";
  return api.request<
    operations["get_notification_choices"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_pairing_policy(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_pairing_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/pairing";
  return api.request<
    operations["get_pairing_policy"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_person(
  api: Api,
  parameters: operations["get_person"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_person"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/people/{name}".replace(
    "{name}",
    encodeURIComponent(String(parameters["name"])),
  );
  return api.request<operations["get_person"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_person_details(
  api: Api,
  query: operations["get_person_details"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_person_details"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/person-details";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_person_details"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_plan(
  api: Api,
  query?: operations["get_plan"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_plan"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plans/current";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["get_plan"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function get_plan_checkout(
  api: Api,
  parameters: operations["get_plan_checkout"]["parameters"]["path"],
  query?: operations["get_plan_checkout"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_plan_checkout"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plan-checkouts/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_plan_checkout"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_playback_cache(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_playback_cache"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/playback-cache";
  return api.request<
    operations["get_playback_cache"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_playback_languages(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_playback_languages"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/playback-languages";
  return api.request<
    operations["get_playback_languages"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_playlist(
  api: Api,
  parameters: operations["get_playlist"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_playlist"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playlists/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["get_playlist"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_push_options(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_push_options"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/push-options";
  return api.request<
    operations["get_push_options"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_recommendations(
  api: Api,
  parameters: operations["get_recommendations"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_recommendations"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/recommendations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_recommendations"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_release_submission(
  api: Api,
  parameters: operations["get_release_submission"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_release_submission"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/acquisitions/{id}/submission".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_release_submission"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_request(
  api: Api,
  parameters: operations["get_request"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_request"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["get_request"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_request_policy(
  api: Api,
  parameters: operations["get_request_policy"]["parameters"]["path"],
  query?: operations["get_request_policy"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_request_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/profiles/{profileId}/request-policy".replace(
    "{profileId}",
    encodeURIComponent(String(parameters["profileId"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_request_policy"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_request_quota(
  api: Api,
  query?: operations["get_request_quota"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_request_quota"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/quota";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_request_quota"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_request_summary(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_request_summary"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/summary";
  return api.request<
    operations["get_request_summary"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_scan_schedule(
  api: Api,
  parameters: operations["get_scan_schedule"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_scan_schedule"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/scan-schedule".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_scan_schedule"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_search_monitor(
  api: Api,
  parameters: operations["get_search_monitor"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_search_monitor"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/search-monitor".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_search_monitor"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_series(
  api: Api,
  parameters: operations["get_series"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_series"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["get_series"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_series_facets(
  api: Api,
  query?: operations["get_series_facets"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_series_facets"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/facets";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_series_facets"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_series_languages(
  api: Api,
  parameters: operations["get_series_languages"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_series_languages"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}/languages".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_series_languages"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_storage_balance(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_storage_balance"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/storage-balance";
  return api.request<
    operations["get_storage_balance"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_title_details(
  api: Api,
  query: operations["get_title_details"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_title_details"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/title-details";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_title_details"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_upload(
  api: Api,
  parameters: operations["get_upload"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_upload"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/uploads/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["get_upload"]["responses"][200]["content"]["application/json"]>(
    route,
    "GET",
    undefined,
    options,
  );
}

export function get_video_queue(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_video_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/video-queues/current";
  return api.request<
    operations["get_video_queue"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_wanted_settings(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_wanted_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/wanted";
  return api.request<
    operations["get_wanted_settings"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_youtube_account(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_youtube_account"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/youtube-account";
  return api.request<
    operations["get_youtube_account"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_youtube_channel(
  api: Api,
  parameters: operations["get_youtube_channel"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_youtube_channel"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-channels/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_youtube_channel"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_youtube_channel_playlists(
  api: Api,
  parameters: operations["get_youtube_channel_playlists"]["parameters"]["path"],
  query?: operations["get_youtube_channel_playlists"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["get_youtube_channel_playlists"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/youtube-channels/{id}/playlists".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_youtube_channel_playlists"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_youtube_channel_videos(
  api: Api,
  parameters: operations["get_youtube_channel_videos"]["parameters"]["path"],
  query?: operations["get_youtube_channel_videos"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["get_youtube_channel_videos"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/youtube-channels/{id}/videos".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_youtube_channel_videos"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_youtube_home(
  api: Api,
  query?: operations["get_youtube_home"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_youtube_home"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-videos/home";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_youtube_home"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_youtube_library(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_youtube_library"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-videos/library";
  return api.request<
    operations["get_youtube_library"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_youtube_playlist(
  api: Api,
  parameters: operations["get_youtube_playlist"]["parameters"]["path"],
  query?: operations["get_youtube_playlist"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["get_youtube_playlist"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-playlists/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["get_youtube_playlist"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function get_youtube_setup(
  api: Api,
  options?: RequestOptions,
): Promise<operations["get_youtube_setup"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/youtube";
  return api.request<
    operations["get_youtube_setup"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function get_youtube_video(
  api: Api,
  parameters: operations["get_youtube_video"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["get_youtube_video"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-videos/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["get_youtube_video"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function import_library_catalog(
  api: Api,
  parameters: operations["import_library_catalog"]["parameters"]["path"],
  body: NonNullable<
    operations["import_library_catalog"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["import_library_catalog"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/import".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["import_library_catalog"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function import_licence(
  api: Api,
  body: NonNullable<operations["import_licence"]["requestBody"]>["content"]["application/json"],
  query?: operations["import_licence"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["import_licence"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/licences/import";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["import_licence"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "POST",
    body,
    options,
  );
}

export function list_accounts(
  api: Api,
  query?: operations["list_accounts"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_accounts"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/accounts";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_accounts"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_album_tracks(
  api: Api,
  parameters: operations["list_album_tracks"]["parameters"]["path"],
  query?: operations["list_album_tracks"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_album_tracks"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/albums/{id}/tracks".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_album_tracks"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_albums(
  api: Api,
  query?: operations["list_albums"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_albums"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/albums";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_albums"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_artists(
  api: Api,
  query?: operations["list_artists"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_artists"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artists";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_artists"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_auto_request_rules(
  api: Api,
  query?: operations["list_auto_request_rules"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_auto_request_rules"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auto-request-rules";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_auto_request_rules"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_book_series(
  api: Api,
  query?: operations["list_book_series"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_book_series"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/book-series";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_book_series"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_books(
  api: Api,
  query?: operations["list_books"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_books"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_books"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_collection_entries(
  api: Api,
  parameters: operations["list_collection_entries"]["parameters"]["path"],
  query?: operations["list_collection_entries"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_collection_entries"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/collections/{id}/entries".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_collection_entries"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_collections(
  api: Api,
  query?: operations["list_collections"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_collections"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/collections";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_collections"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_connected_app_audit_records(
  api: Api,
  parameters: operations["list_connected_app_audit_records"]["parameters"]["path"],
  query?: operations["list_connected_app_audit_records"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["list_connected_app_audit_records"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/connected-apps/{id}/audit-records".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_connected_app_audit_records"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_connected_apps(
  api: Api,
  query?: operations["list_connected_apps"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_connected_apps"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/connected-apps";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_connected_apps"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_continue_watching(
  api: Api,
  query?: operations["list_continue_watching"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_continue_watching"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/continue-watching-items";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_continue_watching"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_devices(
  api: Api,
  query?: operations["list_devices"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_devices"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/devices";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_devices"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_disk_folders(
  api: Api,
  query: operations["list_disk_folders"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_disk_folders"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/disks/folders";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_disk_folders"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_disks(
  api: Api,
  query?: operations["list_disks"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_disks"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/disks";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_disks"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_episode_order_history(
  api: Api,
  parameters: operations["list_episode_order_history"]["parameters"]["path"],
  query?: operations["list_episode_order_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["list_episode_order_history"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/episode-orders/{id}/history".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_episode_order_history"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_episode_orders(
  api: Api,
  parameters: operations["list_episode_orders"]["parameters"]["path"],
  query?: operations["list_episode_orders"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_episode_orders"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}/orders".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_episode_orders"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_episodes(
  api: Api,
  parameters: operations["list_episodes"]["parameters"]["path"],
  query?: operations["list_episodes"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_episodes"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}/episodes".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_episodes"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_event_types(
  api: Api,
  query?: operations["list_event_types"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_event_types"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/event-types";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_event_types"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_expected_episode_history(
  api: Api,
  parameters: operations["list_expected_episode_history"]["parameters"]["path"],
  query?: operations["list_expected_episode_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["list_expected_episode_history"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/series/{id}/expected-history".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_expected_episode_history"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_followed_series(
  api: Api,
  query?: operations["list_followed_series"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_followed_series"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/followed-series";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_followed_series"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_franchises(
  api: Api,
  query?: operations["list_franchises"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_franchises"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/franchises";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_franchises"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_genres(
  api: Api,
  query: operations["list_genres"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_genres"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/genres";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_genres"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_imports(
  api: Api,
  query?: operations["list_imports"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_imports"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/imports";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_imports"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_integrations(
  api: Api,
  query?: operations["list_integrations"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_integrations"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/integrations";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_integrations"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_libraries(
  api: Api,
  query?: operations["list_libraries"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_libraries"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_libraries"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_metadata_credits(
  api: Api,
  query?: operations["list_metadata_credits"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_metadata_credits"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/metadata-providers/credits";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_metadata_credits"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_metadata_history(
  api: Api,
  parameters: operations["list_metadata_history"]["parameters"]["path"],
  query?: operations["list_metadata_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_metadata_history"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/metadata-history".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_metadata_history"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_metadata_providers(
  api: Api,
  query?: operations["list_metadata_providers"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_metadata_providers"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/metadata-providers";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_metadata_providers"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_movie_reviews(
  api: Api,
  query?: operations["list_movie_reviews"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_movie_reviews"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/reviews";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_movie_reviews"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_movie_versions(
  api: Api,
  parameters: operations["list_movie_versions"]["parameters"]["path"],
  query?: operations["list_movie_versions"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_movie_versions"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}/versions".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_movie_versions"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_movies(
  api: Api,
  query?: operations["list_movies"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_movies"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_movies"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_music_metadata_history(
  api: Api,
  parameters: operations["list_music_metadata_history"]["parameters"]["path"],
  query: operations["list_music_metadata_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["list_music_metadata_history"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/music-entities/{id}/metadata-history".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_music_metadata_history"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_music_queue_tracks(
  api: Api,
  query?: operations["list_music_queue_tracks"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_music_queue_tracks"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music-queue-tracks";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_music_queue_tracks"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_new_episodes(
  api: Api,
  query?: operations["list_new_episodes"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_new_episodes"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/new-episode-items";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_new_episodes"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_notifications(
  api: Api,
  query?: operations["list_notifications"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_notifications"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/notifications";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_notifications"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_pairing_events(
  api: Api,
  query?: operations["list_pairing_events"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_pairing_events"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/pairing-events";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_pairing_events"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_playback_devices(
  api: Api,
  query?: operations["list_playback_devices"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_playback_devices"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/remote-receivers";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_playback_devices"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_playlists(
  api: Api,
  query?: operations["list_playlists"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_playlists"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playlists";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_playlists"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_plays(
  api: Api,
  query?: operations["list_plays"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_plays"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plays";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_plays"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_profiles(
  api: Api,
  query?: operations["list_profiles"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_profiles"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/profiles";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_profiles"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_release_searches(
  api: Api,
  parameters: operations["list_release_searches"]["parameters"]["path"],
  query?: operations["list_release_searches"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_release_searches"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/release-searches".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_release_searches"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_releases(
  api: Api,
  parameters: operations["list_releases"]["parameters"]["path"],
  query?: operations["list_releases"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_releases"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/releases".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_releases"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_requests(
  api: Api,
  query?: operations["list_requests"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_requests"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_requests"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_series(
  api: Api,
  query?: operations["list_series"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_series"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_series"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_series_reviews(
  api: Api,
  query?: operations["list_series_reviews"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_series_reviews"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/reviews";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_series_reviews"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_session_viewers(
  api: Api,
  query?: operations["list_session_viewers"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_session_viewers"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/sessions/viewers";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_session_viewers"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_sign_in_providers(
  api: Api,
  query?: operations["list_sign_in_providers"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_sign_in_providers"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/sign-in-providers";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_sign_in_providers"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_title_providers(
  api: Api,
  query?: operations["list_title_providers"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_title_providers"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/title-providers";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_title_providers"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_upcoming_episodes(
  api: Api,
  query?: operations["list_upcoming_episodes"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_upcoming_episodes"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/upcoming-episodes";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_upcoming_episodes"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_uploads(
  api: Api,
  query?: operations["list_uploads"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_uploads"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/uploads";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_uploads"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_watchlist(
  api: Api,
  query?: operations["list_watchlist"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_watchlist"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/watchlist-items";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["list_watchlist"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function list_webhook_deliveries(
  api: Api,
  parameters: operations["list_webhook_deliveries"]["parameters"]["path"],
  query?: operations["list_webhook_deliveries"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_webhook_deliveries"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/webhook-subscriptions/{id}/deliveries".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_webhook_deliveries"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_webhook_subscriptions(
  api: Api,
  query?: operations["list_webhook_subscriptions"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["list_webhook_subscriptions"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/webhook-subscriptions";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_webhook_subscriptions"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_worker_jobs(
  api: Api,
  query?: operations["list_worker_jobs"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_worker_jobs"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/worker-jobs";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_worker_jobs"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_youtube_feed(
  api: Api,
  query?: operations["list_youtube_feed"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_youtube_feed"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-videos/feed";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_youtube_feed"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_youtube_history(
  api: Api,
  query?: operations["list_youtube_history"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["list_youtube_history"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-videos/history";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_youtube_history"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function list_youtube_subscriptions(
  api: Api,
  query?: operations["list_youtube_subscriptions"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["list_youtube_subscriptions"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/youtube-subscriptions";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["list_youtube_subscriptions"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function lock_protected_content(
  api: Api,
  options?: RequestOptions,
): Promise<operations["lock_protected_content"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/protected-libraries/lock";
  return api.request<
    operations["lock_protected_content"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function lock_session(
  api: Api,
  options?: RequestOptions,
): Promise<operations["lock_session"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/sessions/lock";
  return api.request<operations["lock_session"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    undefined,
    options,
  );
}

export function mark_episode_watched(
  api: Api,
  parameters: operations["mark_episode_watched"]["parameters"]["path"],
  body: NonNullable<
    operations["mark_episode_watched"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["mark_episode_watched"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/episodes/{id}/watched".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["mark_episode_watched"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function mark_notifications_read(
  api: Api,
  options?: RequestOptions,
): Promise<operations["mark_notifications_read"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/notifications/read";
  return api.request<
    operations["mark_notifications_read"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function mark_season_watched(
  api: Api,
  parameters: operations["mark_season_watched"]["parameters"]["path"],
  body: NonNullable<
    operations["mark_season_watched"]["requestBody"]
  >["content"]["application/json"],
  query?: operations["mark_season_watched"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["mark_season_watched"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}/season-state".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["mark_season_watched"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "PUT", body, options);
}

export function mark_watched(
  api: Api,
  parameters: operations["mark_watched"]["parameters"]["path"],
  body: NonNullable<operations["mark_watched"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["mark_watched"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/watched".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["mark_watched"]["responses"][200]["content"]["application/json"]>(
    route,
    "PUT",
    body,
    options,
  );
}

export function match_movie(
  api: Api,
  parameters: operations["match_movie"]["parameters"]["path"],
  body: NonNullable<operations["match_movie"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["match_movie"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/match-movie".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["match_movie"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function match_series(
  api: Api,
  parameters: operations["match_series"]["parameters"]["path"],
  body: NonNullable<operations["match_series"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["match_series"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/match-series".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["match_series"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function navigate_music_queue(
  api: Api,
  body: NonNullable<
    operations["navigate_music_queue"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["navigate_music_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music-queues/navigate";
  return api.request<
    operations["navigate_music_queue"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function navigate_video_queue(
  api: Api,
  body: NonNullable<
    operations["navigate_video_queue"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["navigate_video_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/video-queues/navigate";
  return api.request<
    operations["navigate_video_queue"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function plan_playback(
  api: Api,
  body: NonNullable<operations["plan_playback"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["plan_playback"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playback-plans";
  return api.request<operations["plan_playback"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function poll_youtube_sign_in(
  api: Api,
  options?: RequestOptions,
): Promise<operations["poll_youtube_sign_in"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-sign-ins/poll";
  return api.request<
    operations["poll_youtube_sign_in"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function preview_naming_scheme(
  api: Api,
  parameters: operations["preview_naming_scheme"]["parameters"]["path"],
  body: NonNullable<
    operations["preview_naming_scheme"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["preview_naming_scheme"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/naming-schemes/{kind}/preview".replace(
    "{kind}",
    encodeURIComponent(String(parameters["kind"])),
  );
  return api.request<
    operations["preview_naming_scheme"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function preview_storage_balance(
  api: Api,
  options?: RequestOptions,
): Promise<operations["preview_storage_balance"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/storage-balance-runs/plan";
  return api.request<
    operations["preview_storage_balance"]["responses"][200]["content"]["application/json"]
  >(route, "GET", undefined, options);
}

export function purge_removed_titles(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/removed-titles";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function rate_youtube_video(
  api: Api,
  parameters: operations["rate_youtube_video"]["parameters"]["path"],
  body: NonNullable<operations["rate_youtube_video"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["rate_youtube_video"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-videos/{id}/rating".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["rate_youtube_video"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function receive_remote_commands(
  api: Api,
  body: NonNullable<
    operations["receive_remote_commands"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["receive_remote_commands"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/remote-receivers";
  return api.request<
    operations["receive_remote_commands"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function reconnect_download_client(
  api: Api,
  options?: RequestOptions,
): Promise<
  operations["reconnect_download_client"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/download-clients/reconnect";
  return api.request<
    operations["reconnect_download_client"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function redeliver_webhook_delivery(
  api: Api,
  parameters: operations["redeliver_webhook_delivery"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<
  operations["redeliver_webhook_delivery"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/webhook-deliveries/{id}/redeliver".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["redeliver_webhook_delivery"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function refresh_all_artwork(
  api: Api,
  options?: RequestOptions,
): Promise<operations["refresh_all_artwork"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artworks/refresh-all";
  return api.request<
    operations["refresh_all_artwork"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function refresh_artwork(
  api: Api,
  parameters: operations["refresh_artwork"]["parameters"]["path"],
  query: operations["refresh_artwork"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["refresh_artwork"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/artworks/{id}/refresh".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["refresh_artwork"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "POST", undefined, options);
}

export function refresh_metadata(
  api: Api,
  parameters: operations["refresh_metadata"]["parameters"]["path"],
  body: NonNullable<operations["refresh_metadata"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["refresh_metadata"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/refresh-metadata".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["refresh_metadata"]["responses"][202]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function refresh_plan(
  api: Api,
  query?: operations["refresh_plan"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["refresh_plan"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plans/refresh";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["refresh_plan"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "POST",
    undefined,
    options,
  );
}

export function register_push_subscription(
  api: Api,
  body: NonNullable<
    operations["register_push_subscription"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["register_push_subscription"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/push-subscriptions/current";
  return api.request<
    operations["register_push_subscription"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function reject_request(
  api: Api,
  parameters: operations["reject_request"]["parameters"]["path"],
  body: NonNullable<operations["reject_request"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["reject_request"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/reject".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["reject_request"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function remove_favorite(
  api: Api,
  parameters: operations["remove_favorite"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/items/{id}/favorite".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function renew_playback_session(
  api: Api,
  parameters: operations["renew_playback_session"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["renew_playback_session"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playback-sessions/{id}/renew".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["renew_playback_session"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function report_device_settings(
  api: Api,
  body: NonNullable<
    operations["report_device_settings"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["report_device_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/device-settings/current";
  return api.request<
    operations["report_device_settings"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function report_playback_progress(
  api: Api,
  parameters: operations["report_playback_progress"]["parameters"]["path"],
  body: NonNullable<
    operations["report_playback_progress"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["report_playback_progress"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/playback-sessions/{id}/progress".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["report_playback_progress"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function report_remote_playback(
  api: Api,
  body: NonNullable<
    operations["report_remote_playback"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["report_remote_playback"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/remote-receivers/playback";
  return api.request<
    operations["report_remote_playback"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function request_title(
  api: Api,
  body: NonNullable<operations["request_title"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["request_title"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/requests/from-provider";
  return api.request<operations["request_title"]["responses"][202]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function reset_movie_metadata_links(
  api: Api,
  parameters: operations["reset_movie_metadata_links"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/movies/{id}/metadata-links".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function resolve_movie_playback(
  api: Api,
  parameters: operations["resolve_movie_playback"]["parameters"]["path"],
  body: NonNullable<
    operations["resolve_movie_playback"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["resolve_movie_playback"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}/play".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["resolve_movie_playback"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function restore_episode_order(
  api: Api,
  parameters: operations["restore_episode_order"]["parameters"]["path"],
  body: NonNullable<
    operations["restore_episode_order"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["restore_episode_order"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/episode-orders/{id}/restore".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["restore_episode_order"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function restore_expected_episodes(
  api: Api,
  parameters: operations["restore_expected_episodes"]["parameters"]["path"],
  body: NonNullable<
    operations["restore_expected_episodes"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["restore_expected_episodes"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/series/{id}/restore-expected".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["restore_expected_episodes"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function restore_metadata(
  api: Api,
  parameters: operations["restore_metadata"]["parameters"]["path"],
  body: NonNullable<operations["restore_metadata"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["restore_metadata"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}/restore-metadata".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["restore_metadata"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function restore_music_metadata(
  api: Api,
  parameters: operations["restore_music_metadata"]["parameters"]["path"],
  body: NonNullable<
    operations["restore_music_metadata"]["requestBody"]
  >["content"]["application/json"],
  query: operations["restore_music_metadata"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["restore_music_metadata"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music-entities/{id}/restore-metadata".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["restore_music_metadata"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "POST", body, options);
}

export function restore_plan(
  api: Api,
  options?: RequestOptions,
): Promise<operations["restore_plan"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/plans/restore";
  return api.request<operations["restore_plan"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    undefined,
    options,
  );
}

export function resume_session(
  api: Api,
  body: NonNullable<operations["resume_session"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["resume_session"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/sessions/resume";
  return api.request<operations["resume_session"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    body,
    options,
  );
}

export function retry_import(
  api: Api,
  parameters: operations["retry_import"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["retry_import"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/imports/{id}/retry".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["retry_import"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    undefined,
    options,
  );
}

export function retry_request(
  api: Api,
  parameters: operations["retry_request"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["retry_request"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/retry".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["retry_request"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    undefined,
    options,
  );
}

export function review_app_authorization(
  api: Api,
  query: operations["review_app_authorization"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["review_app_authorization"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/app-authorizations/review";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["review_app_authorization"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function save_auto_request_rule(
  api: Api,
  body: NonNullable<
    operations["save_auto_request_rule"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["save_auto_request_rule"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/auto-request-rules";
  return api.request<
    operations["save_auto_request_rule"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function save_sign_in_provider(
  api: Api,
  body: NonNullable<
    operations["save_sign_in_provider"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["save_sign_in_provider"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/sign-in-providers";
  return api.request<
    operations["save_sign_in_provider"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function save_watchlist_entry(
  api: Api,
  body: NonNullable<
    operations["save_watchlist_entry"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["save_watchlist_entry"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/watchlist-items";
  return api.request<
    operations["save_watchlist_entry"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function save_youtube_progress(
  api: Api,
  parameters: operations["save_youtube_progress"]["parameters"]["path"],
  body: NonNullable<
    operations["save_youtube_progress"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["save_youtube_progress"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-videos/{id}/progress".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["save_youtube_progress"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function scan_library(
  api: Api,
  parameters: operations["scan_library"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["scan_library"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/scan".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["scan_library"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    undefined,
    options,
  );
}

export function search_collection_choices(
  api: Api,
  query: operations["search_collection_choices"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["search_collection_choices"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/collections/choices";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["search_collection_choices"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function search_library(
  api: Api,
  query?: operations["search_library"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["search_library"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["search_library"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function search_order_members(
  api: Api,
  parameters: operations["search_order_members"]["parameters"]["path"],
  query?: operations["search_order_members"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["search_order_members"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}/order-members".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["search_order_members"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "GET", undefined, options);
}

export function search_people(
  api: Api,
  query: operations["search_people"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["search_people"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/people";
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<operations["search_people"]["responses"][200]["content"]["application/json"]>(
    search.size ? `${route}?${search}` : route,
    "GET",
    undefined,
    options,
  );
}

export function select_episode_order(
  api: Api,
  parameters: operations["select_episode_order"]["parameters"]["path"],
  body: NonNullable<
    operations["select_episode_order"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["select_episode_order"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}/order".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["select_episode_order"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function select_movie_edition(
  api: Api,
  parameters: operations["select_movie_edition"]["parameters"]["path"],
  body: NonNullable<
    operations["select_movie_edition"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["select_movie_edition"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}/edition".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["select_movie_edition"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function set_integration_enabled(
  api: Api,
  parameters: operations["set_integration_enabled"]["parameters"]["path"],
  body: NonNullable<
    operations["set_integration_enabled"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["set_integration_enabled"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/integrations/{id}/enabled".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["set_integration_enabled"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function set_music_queue(
  api: Api,
  body: NonNullable<operations["set_music_queue"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["set_music_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music-queues/current";
  return api.request<
    operations["set_music_queue"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function set_protected_pin(
  api: Api,
  body: NonNullable<operations["set_protected_pin"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["set_protected_pin"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/protected-pin";
  return api.request<
    operations["set_protected_pin"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function set_upload_episode(
  api: Api,
  parameters: operations["set_upload_episode"]["parameters"]["path"],
  body: NonNullable<operations["set_upload_episode"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["set_upload_episode"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/uploads/{id}/episode".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["set_upload_episode"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function set_video_queue(
  api: Api,
  body: NonNullable<operations["set_video_queue"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["set_video_queue"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/video-queues/current";
  return api.request<
    operations["set_video_queue"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function sign_out_device(
  api: Api,
  parameters: operations["sign_out_device"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/devices/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function sign_out_youtube(api: Api, options?: RequestOptions): Promise<void> {
  const route = "/api/v1/settings/youtube-account";
  return api.request<void>(route, "DELETE", undefined, options);
}

export function start_playback_session(
  api: Api,
  body: NonNullable<
    operations["start_playback_session"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["start_playback_session"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playback-sessions";
  return api.request<
    operations["start_playback_session"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function start_storage_balance(
  api: Api,
  options?: RequestOptions,
): Promise<operations["start_storage_balance"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/storage-balance-runs/start";
  return api.request<
    operations["start_storage_balance"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function start_youtube_sign_in(
  api: Api,
  options?: RequestOptions,
): Promise<operations["start_youtube_sign_in"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/youtube-sign-ins";
  return api.request<
    operations["start_youtube_sign_in"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function stop_playback_session(
  api: Api,
  parameters: operations["stop_playback_session"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/playback-sessions/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function stop_storage_balance(
  api: Api,
  options?: RequestOptions,
): Promise<operations["stop_storage_balance"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/storage-balance-runs/stop";
  return api.request<
    operations["stop_storage_balance"]["responses"][200]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function sync_offline_downloads(
  api: Api,
  body: NonNullable<
    operations["sync_offline_downloads"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["sync_offline_downloads"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/offline-downloads/sync";
  return api.request<
    operations["sync_offline_downloads"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function test_integration(
  api: Api,
  parameters: operations["test_integration"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<operations["test_integration"]["responses"][202]["content"]["application/json"]> {
  const route = "/api/v1/integrations/{id}/test".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["test_integration"]["responses"][202]["content"]["application/json"]
  >(route, "POST", undefined, options);
}

export function unfollow_series(
  api: Api,
  parameters: operations["unfollow_series"]["parameters"]["path"],
  options?: RequestOptions,
): Promise<void> {
  const route = "/api/v1/followed-series/{tmdbId}".replace(
    "{tmdbId}",
    encodeURIComponent(String(parameters["tmdbId"])),
  );
  return api.request<void>(route, "DELETE", undefined, options);
}

export function unlock_protected_content(
  api: Api,
  body: NonNullable<
    operations["unlock_protected_content"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["unlock_protected_content"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/protected-libraries/unlock";
  return api.request<
    operations["unlock_protected_content"]["responses"][200]["content"]["application/json"]
  >(route, "POST", body, options);
}

export function update_account(
  api: Api,
  parameters: operations["update_account"]["parameters"]["path"],
  body: NonNullable<operations["update_account"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_account"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/accounts/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["update_account"]["responses"][200]["content"]["application/json"]>(
    route,
    "PATCH",
    body,
    options,
  );
}

export function update_appearance(
  api: Api,
  body: NonNullable<operations["update_appearance"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_appearance"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/appearance";
  return api.request<
    operations["update_appearance"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_artwork_refresh(
  api: Api,
  body: NonNullable<
    operations["update_artwork_refresh"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_artwork_refresh"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/artwork-refresh";
  return api.request<
    operations["update_artwork_refresh"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_artwork_selection(
  api: Api,
  parameters: operations["update_artwork_selection"]["parameters"]["path"],
  body: NonNullable<
    operations["update_artwork_selection"]["requestBody"]
  >["content"]["application/json"],
  query: operations["update_artwork_selection"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<
  operations["update_artwork_selection"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/artworks/{id}/selection".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["update_artwork_selection"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "PUT", body, options);
}

export function update_book_progress(
  api: Api,
  parameters: operations["update_book_progress"]["parameters"]["path"],
  body: NonNullable<
    operations["update_book_progress"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_book_progress"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/books/{id}/progress".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_book_progress"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_collection(
  api: Api,
  parameters: operations["update_collection"]["parameters"]["path"],
  body: NonNullable<operations["update_collection"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_collection"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/collections/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_collection"]["responses"][200]["content"]["application/json"]
  >(route, "PATCH", body, options);
}

export function update_device(
  api: Api,
  parameters: operations["update_device"]["parameters"]["path"],
  body: NonNullable<operations["update_device"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_device"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/devices/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["update_device"]["responses"][200]["content"]["application/json"]>(
    route,
    "PATCH",
    body,
    options,
  );
}

export function update_device_settings(
  api: Api,
  parameters: operations["update_device_settings"]["parameters"]["path"],
  body: NonNullable<
    operations["update_device_settings"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_device_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/devices/{id}/settings".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_device_settings"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_download_space(
  api: Api,
  body: NonNullable<
    operations["update_download_space"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_download_space"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/download-space";
  return api.request<
    operations["update_download_space"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_downloader_settings(
  api: Api,
  body: NonNullable<
    operations["update_downloader_settings"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["update_downloader_settings"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/settings/downloader";
  return api.request<
    operations["update_downloader_settings"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_episode_order(
  api: Api,
  parameters: operations["update_episode_order"]["parameters"]["path"],
  body: NonNullable<
    operations["update_episode_order"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_episode_order"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/episode-orders/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_episode_order"]["responses"][200]["content"]["application/json"]
  >(route, "PATCH", body, options);
}

export function update_expected_episodes(
  api: Api,
  parameters: operations["update_expected_episodes"]["parameters"]["path"],
  body: NonNullable<
    operations["update_expected_episodes"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["update_expected_episodes"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/series/{id}/expected".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_expected_episodes"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_franchise_auto_request(
  api: Api,
  parameters: operations["update_franchise_auto_request"]["parameters"]["path"],
  body: NonNullable<
    operations["update_franchise_auto_request"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["update_franchise_auto_request"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/franchises/{id}/auto-request".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_franchise_auto_request"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_google_push_setup(
  api: Api,
  body: NonNullable<
    operations["update_google_push_setup"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["update_google_push_setup"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/settings/google-push";
  return api.request<
    operations["update_google_push_setup"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_home_layout(
  api: Api,
  body: NonNullable<operations["update_home_layout"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_home_layout"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/home";
  return api.request<
    operations["update_home_layout"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_indexer_priority(
  api: Api,
  body: NonNullable<
    operations["update_indexer_priority"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_indexer_priority"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/indexer-priority";
  return api.request<
    operations["update_indexer_priority"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_integration(
  api: Api,
  parameters: operations["update_integration"]["parameters"]["path"],
  body: NonNullable<operations["update_integration"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_integration"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/integrations/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_integration"]["responses"][200]["content"]["application/json"]
  >(route, "PATCH", body, options);
}

export function update_item(
  api: Api,
  parameters: operations["update_item"]["parameters"]["path"],
  body: NonNullable<operations["update_item"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_item"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/items/{id}".replace("{id}", encodeURIComponent(String(parameters["id"])));
  return api.request<operations["update_item"]["responses"][200]["content"]["application/json"]>(
    route,
    "PATCH",
    body,
    options,
  );
}

export function update_library(
  api: Api,
  parameters: operations["update_library"]["parameters"]["path"],
  body: NonNullable<operations["update_library"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_library"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<operations["update_library"]["responses"][200]["content"]["application/json"]>(
    route,
    "PATCH",
    body,
    options,
  );
}

export function update_me(
  api: Api,
  body: NonNullable<operations["update_me"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_me"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/me";
  return api.request<operations["update_me"]["responses"][200]["content"]["application/json"]>(
    route,
    "PATCH",
    body,
    options,
  );
}

export function update_metadata_policy(
  api: Api,
  parameters: operations["update_metadata_policy"]["parameters"]["path"],
  body: NonNullable<
    operations["update_metadata_policy"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_metadata_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/metadata-policy".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_metadata_policy"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_mimorii_reporting(
  api: Api,
  body: NonNullable<
    operations["update_mimorii_reporting"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["update_mimorii_reporting"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/settings/mimorii";
  return api.request<
    operations["update_mimorii_reporting"]["responses"][200]["content"]["application/json"]
  >(route, "PATCH", body, options);
}

export function update_movie_metadata_links(
  api: Api,
  parameters: operations["update_movie_metadata_links"]["parameters"]["path"],
  body: NonNullable<
    operations["update_movie_metadata_links"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["update_movie_metadata_links"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/movies/{id}/metadata-links".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_movie_metadata_links"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_movie_state(
  api: Api,
  parameters: operations["update_movie_state"]["parameters"]["path"],
  body: NonNullable<operations["update_movie_state"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_movie_state"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/movies/{id}/state".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_movie_state"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_music_metadata(
  api: Api,
  parameters: operations["update_music_metadata"]["parameters"]["path"],
  body: NonNullable<
    operations["update_music_metadata"]["requestBody"]
  >["content"]["application/json"],
  query: operations["update_music_metadata"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["update_music_metadata"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/music-entities/{id}/metadata".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["update_music_metadata"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "PATCH", body, options);
}

export function update_naming_scheme(
  api: Api,
  parameters: operations["update_naming_scheme"]["parameters"]["path"],
  body: NonNullable<
    operations["update_naming_scheme"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_naming_scheme"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/naming-schemes/{kind}".replace(
    "{kind}",
    encodeURIComponent(String(parameters["kind"])),
  );
  return api.request<
    operations["update_naming_scheme"]["responses"][200]["content"]["application/json"]
  >(route, "PATCH", body, options);
}

export function update_notification_choices(
  api: Api,
  body: NonNullable<
    operations["update_notification_choices"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["update_notification_choices"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/settings/notifications";
  return api.request<
    operations["update_notification_choices"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_pairing_policy(
  api: Api,
  body: NonNullable<
    operations["update_pairing_policy"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_pairing_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/pairing";
  return api.request<
    operations["update_pairing_policy"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_playback_cache(
  api: Api,
  body: NonNullable<
    operations["update_playback_cache"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_playback_cache"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/playback-cache";
  return api.request<
    operations["update_playback_cache"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_playback_languages(
  api: Api,
  body: NonNullable<
    operations["update_playback_languages"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["update_playback_languages"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/settings/playback-languages";
  return api.request<
    operations["update_playback_languages"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_playlist(
  api: Api,
  parameters: operations["update_playlist"]["parameters"]["path"],
  body: NonNullable<operations["update_playlist"]["requestBody"]>["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_playlist"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/playlists/{id}".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_playlist"]["responses"][200]["content"]["application/json"]
  >(route, "PATCH", body, options);
}

export function update_request_policy(
  api: Api,
  parameters: operations["update_request_policy"]["parameters"]["path"],
  body: NonNullable<
    operations["update_request_policy"]["requestBody"]
  >["content"]["application/json"],
  query?: operations["update_request_policy"]["parameters"]["query"],
  options?: RequestOptions,
): Promise<operations["update_request_policy"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/profiles/{profileId}/request-policy".replace(
    "{profileId}",
    encodeURIComponent(String(parameters["profileId"])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  return api.request<
    operations["update_request_policy"]["responses"][200]["content"]["application/json"]
  >(search.size ? `${route}?${search}` : route, "PUT", body, options);
}

export function update_scan_schedule(
  api: Api,
  parameters: operations["update_scan_schedule"]["parameters"]["path"],
  body: NonNullable<
    operations["update_scan_schedule"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_scan_schedule"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/libraries/{id}/scan-schedule".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_scan_schedule"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_search_monitor(
  api: Api,
  parameters: operations["update_search_monitor"]["parameters"]["path"],
  body: NonNullable<
    operations["update_search_monitor"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_search_monitor"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/requests/{id}/search-monitor".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_search_monitor"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_series_state(
  api: Api,
  parameters: operations["update_series_state"]["parameters"]["path"],
  body: NonNullable<
    operations["update_series_state"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_series_state"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/series/{id}/state".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_series_state"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_speech_settings(
  api: Api,
  body: NonNullable<
    operations["update_speech_settings"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_speech_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/speech";
  return api.request<
    operations["update_speech_settings"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_storage_balance(
  api: Api,
  body: NonNullable<
    operations["update_storage_balance"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_storage_balance"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/storage-balance";
  return api.request<
    operations["update_storage_balance"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_wanted_settings(
  api: Api,
  body: NonNullable<
    operations["update_wanted_settings"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_wanted_settings"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/wanted";
  return api.request<
    operations["update_wanted_settings"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_youtube_setup(
  api: Api,
  body: NonNullable<
    operations["update_youtube_setup"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<operations["update_youtube_setup"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/settings/youtube";
  return api.request<
    operations["update_youtube_setup"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function update_youtube_subscription(
  api: Api,
  parameters: operations["update_youtube_subscription"]["parameters"]["path"],
  body: NonNullable<
    operations["update_youtube_subscription"]["requestBody"]
  >["content"]["application/json"],
  options?: RequestOptions,
): Promise<
  operations["update_youtube_subscription"]["responses"][200]["content"]["application/json"]
> {
  const route = "/api/v1/youtube-channels/{id}/subscription".replace(
    "{id}",
    encodeURIComponent(String(parameters["id"])),
  );
  return api.request<
    operations["update_youtube_subscription"]["responses"][200]["content"]["application/json"]
  >(route, "PUT", body, options);
}

export function warm_up_speech(
  api: Api,
  options?: RequestOptions,
): Promise<operations["warm_up_speech"]["responses"][200]["content"]["application/json"]> {
  const route = "/api/v1/speech-models/warm-up";
  return api.request<operations["warm_up_speech"]["responses"][200]["content"]["application/json"]>(
    route,
    "POST",
    undefined,
    options,
  );
}
