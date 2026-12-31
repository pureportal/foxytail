export async function connectionArguments(flavor, api, origin) {
  const address = ["-e", "serverUrl", origin.origin];
  if (flavor === "tv") return address;
  const { invitationUri } = await api("/api/v1/device-invitations", "POST");
  return [...address, "-e", "invitation", invitationUri];
}
