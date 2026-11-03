export function integrationUrl(value: string, kind: string) {
  const address = value.trim();
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(address)) return address;
  return `${kind === "sabnzbd" ? "http" : "https"}://${address}`;
}
