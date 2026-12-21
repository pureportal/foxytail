import {
  ApiError,
  authorizationCode,
  claim_device_invitation,
  credentialFromTokens,
  invitationChallenge,
  type Api,
  type AuthorizationSecrets,
  type DeviceChallenge,
  type ServerConnection,
} from "@foxytail/sdk";
import type { Identity } from "@foxytail/contracts";
import { invoke } from "./native";
import { windowsDeviceVault } from "./windows-credentials";

const windowsClient = "foxytail-windows";

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function createAuthorizationSecrets(): Promise<AuthorizationSecrets> {
  const random = (length: number) => base64Url(crypto.getRandomValues(new Uint8Array(length)));
  const verifier = random(32);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)), state: random(16) };
}

export async function claimInvitation(
  api: Api,
  invitation: NonNullable<ServerConnection["invitation"]>,
  serverId: string,
): Promise<DeviceChallenge> {
  const claimed = await claim_device_invitation(api, {
    clientId: windowsClient,
    deviceName: "Windows",
    invitationCode: invitation.code,
    serverId: invitation.serverId,
  });
  return invitationChallenge(claimed, windowsClient, serverId, import.meta.env.DEV);
}

export async function signInWithBrowser(
  api: Api,
  origin: string,
  serverId: string,
): Promise<Identity | null> {
  const secrets = await createAuthorizationSecrets();
  let browser: { redirect_uri: string; callback: string };
  try {
    browser = await invoke("authorize_in_browser", {
      origin,
      codeChallenge: secrets.challenge,
      state: secrets.state,
    });
  } catch (error) {
    throw typeof error === "string" ? new Error(error) : error;
  }
  const code = authorizationCode(browser.callback, origin, browser.redirect_uri, secrets.state);
  const token = JSON.stringify(
    credentialFromTokens(
      await api.oauth("/oauth/token", {
        grant_type: "authorization_code",
        client_id: windowsClient,
        code,
        redirect_uri: browser.redirect_uri,
        code_verifier: secrets.verifier,
      }),
      windowsClient,
      serverId,
    ),
  );
  await invoke("save_credential", { serverId, origin, token });
  try {
    return await api.useDeviceCredential(
      token,
      windowsDeviceVault(serverId, origin),
      import.meta.env.DEV,
    );
  } catch (error) {
    if (error instanceof ApiError && error.code === "session_locked") return null;
    throw error;
  }
}
