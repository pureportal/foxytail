export function validateOrigin(value: string, allowLoopback = false): string {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/")
    throw new Error("Enter a server origin");
  if (
    url.protocol !== "https:" &&
    !(
      allowLoopback &&
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
  )
    throw new Error("Enter an HTTPS server URL");
  return url.origin;
}

export function serverDescriptor(value: unknown): {
  serverId: string;
  name: unknown;
  version: string | null;
} {
  if (
    !value ||
    typeof value !== "object" ||
    !("server_id" in value) ||
    typeof value.server_id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.server_id) ||
    !("api_version" in value) ||
    value.api_version !== "1"
  )
    throw new Error("Invalid server response");
  return {
    serverId: value.server_id,
    name: "display_name" in value ? value.display_name : undefined,
    version: "version" in value && typeof value.version === "string" ? value.version : null,
  };
}
