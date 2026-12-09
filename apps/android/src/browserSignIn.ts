import { Linking } from "react-native";
import {
  ApiError,
  authorizationCode,
  authorizationUrl,
  credentialFromTokens,
  type Api,
  type AuthorizationSecrets,
} from "@foxytail/sdk";
import Media from "./specs/NativeMedia";

const androidClient = "foxytail-android";
const redirectUri = "net.foxytail.media:/oauth/callback";

function browserCallback(signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const subscription = Linking.addEventListener("url", ({ url }) => {
      if (!url.startsWith(`${redirectUri}?`)) return;
      subscription.remove();
      resolve(url);
    });
    signal.addEventListener(
      "abort",
      () => {
        subscription.remove();
        reject(new ApiError("session_changed", 409));
      },
      { once: true },
    );
  });
}

export async function signInWithBrowser(
  api: Api,
  origin: string,
  serverId: string,
  signal: AbortSignal,
): Promise<string> {
  const secrets = JSON.parse(await Media.authorizationSecrets()) as AuthorizationSecrets;
  const callback = browserCallback(signal);
  await Linking.openURL(authorizationUrl(origin, androidClient, redirectUri, secrets));
  const code = authorizationCode(await callback, origin, redirectUri, secrets.state);
  const tokens = await api.oauth("/oauth/token", {
    grant_type: "authorization_code",
    client_id: androidClient,
    code,
    redirect_uri: redirectUri,
    code_verifier: secrets.verifier,
  });
  return JSON.stringify(credentialFromTokens(tokens, androidClient, serverId));
}
