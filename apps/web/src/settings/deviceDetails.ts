export function deviceClient(userAgent: string | null | undefined) {
  const agent = userAgent ?? "";
  const browserPatterns: [string, RegExp][] = [
    ["Edge", /(?:Edg|EdgA|EdgiOS)\/([\d.]+)/],
    ["Opera", /(?:OPR|OPiOS)\/([\d.]+)/],
    ["Samsung Internet", /SamsungBrowser\/([\d.]+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/],
    ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/],
    ["Safari", /Version\/([\d.]+).*Safari\//],
  ];
  let browser: string | undefined;
  let version: string | undefined;
  for (const [name, pattern] of browserPatterns) {
    const match = agent.match(pattern);
    if (match) {
      browser = name;
      version = match[1];
      break;
    }
  }
  const os = /Android/.test(agent)
    ? "Android"
    : /iPhone|iPad|iPod/.test(agent)
      ? "iOS"
      : /Windows/.test(agent)
        ? "Windows"
        : /CrOS/.test(agent)
          ? "ChromeOS"
          : /Macintosh|Mac OS X/.test(agent)
            ? "macOS"
            : /Linux/.test(agent)
              ? "Linux"
              : undefined;
  return { browser, version, os };
}
