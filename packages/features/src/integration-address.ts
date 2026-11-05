export function integrationUrl(value: string, kind: string) {
  const address = value.trim();
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(address)) return address;
  return `${isDownloader(kind) ? "http" : "https"}://${address}`;
}
export function isDownloader(kind: string) {
  return kind === "foxytail" || kind === "sabnzbd";
}
