export function integrationUrl(value: string) {
  const address = value.trim();
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(address)) return address;
  return `https://${address}`;
}
