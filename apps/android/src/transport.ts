import type { Transport } from "@foxytail/sdk";
import Media from "./specs/NativeMedia";
export const nativeTransport: Transport = async (url, options) => {
  let response: string;
  try {
    response = await Media.request(url, JSON.stringify(options));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "network_failed")
      throw new TypeError("Server request failed");
    throw error;
  }
  const value = JSON.parse(response) as {
    status: number;
    body: string;
  };
  return {
    ok: value.status >= 200 && value.status < 300,
    status: value.status,
    json: async () => JSON.parse(value.body) as unknown,
  };
};
