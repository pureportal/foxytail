export async function needsSignInSetup() {
  const response = await fetch("/auth/config", { headers: { Accept: "application/json" } });
  if (!response.ok) return false;
  const config: { setup?: string } = await response.json();
  return config.setup === "settings";
}
