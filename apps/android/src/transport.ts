import type { FetchOptions, Transport } from "@foxytail/sdk";
import Media from "./specs/NativeMedia";

type NativeBlob = Blob & { data: { blobId: string; offset: number; size: number } };

function nativeOptions({ body, ...options }: FetchOptions) {
  if (typeof body === "object" && !(body instanceof Blob)) {
    const { document: uri, offset, size } = body;
    return JSON.stringify({ ...options, document: { uri, offset, size } });
  }
  if (!(body instanceof Blob)) return JSON.stringify({ ...options, body });
  const { blobId, offset, size } = (body as NativeBlob).data;
  return JSON.stringify({ ...options, blob: { blobId, offset, size } });
}

export const nativeTransport: Transport = async (url, options) => {
  let response: string;
  try {
    response = await Media.request(url, nativeOptions(options));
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
