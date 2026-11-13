export type StoredCredential = { session_id: string; name: string };

export function storedCredentials(value: string): StoredCredential[] {
  const parsed: unknown = JSON.parse(value);
  if (
    !Array.isArray(parsed) ||
    !parsed.every(
      (credential: unknown) =>
        typeof credential === "object" &&
        credential !== null &&
        "session_id" in credential &&
        "name" in credential &&
        typeof credential.session_id === "string" &&
        typeof credential.name === "string",
    )
  )
    throw new Error("Saved accounts could not be read.");
  return parsed;
}
