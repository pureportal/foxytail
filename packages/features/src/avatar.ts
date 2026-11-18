import {
  ApiError,
  auth_avatar,
  auth_remove_account_avatar,
  auth_remove_avatar,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";

type Avatar = components["schemas"]["Avatar"];

export const avatarUploadLimit = 16 * 1024 * 1024;

export async function loadAvatar(api: Api) {
  return (await auth_avatar(api)).data_url ?? null;
}

export async function uploadAvatar(api: Api, file: Blob, accountId?: string) {
  if (!file.type.startsWith("image/") || file.size === 0 || file.size > avatarUploadLimit)
    throw new ApiError("invalid_avatar", 400);
  const path = accountId
    ? `/api/v1/accounts/${encodeURIComponent(accountId)}/avatar`
    : "/api/v1/auth/me/avatar";
  return (await api.sendBytes<Avatar>(path, file)).data_url ?? null;
}

export async function removeAvatar(api: Api, accountId?: string) {
  if (accountId) await auth_remove_account_avatar(api, { id: accountId });
  else await auth_remove_avatar(api);
}

export function viewerInitial(name: string) {
  return name.trim().charAt(0).toUpperCase();
}
