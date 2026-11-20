import type { components } from "@foxytail/contracts";

type Vpn = components["schemas"]["Vpn"];
type DownloaderUpdate = components["schemas"]["DownloaderUpdate"];
type DownloaderSpaceUpdate = components["schemas"]["DownloaderSpaceUpdate"];

const gigabyte = 1_000_000_000;

export const keepFreeGigabytes = { lowest: 1, highest: 100_000 };

export function gigabytesOf(bytes: number) {
  return Math.round(bytes / gigabyte);
}

export function downloaderSpaceUpdate(gigabytes: number): DownloaderSpaceUpdate {
  return { keep_free: gigabytes * gigabyte };
}

export type DownloaderDraft = {
  host: string;
  port: number;
  username: string;
  password: string;
  connections: number;
  vpn: Vpn;
  vpnSecret: string;
  vpnCountry: string;
};

export const vpnChoices: { id: Vpn; label: string }[] = [
  { id: "none", label: "None" },
  { id: "nordvpn", label: "NordVPN" },
  { id: "wireguard", label: "WireGuard" },
];

const nordvpnCountries = [
  "AD",
  "AE",
  "AF",
  "AG",
  "AL",
  "AM",
  "AO",
  "AR",
  "AT",
  "AU",
  "AZ",
  "BA",
  "BB",
  "BD",
  "BE",
  "BF",
  "BG",
  "BH",
  "BJ",
  "BM",
  "BN",
  "BO",
  "BR",
  "BS",
  "BT",
  "BW",
  "BZ",
  "CA",
  "CH",
  "CL",
  "CO",
  "CR",
  "CV",
  "CY",
  "CZ",
  "DE",
  "DK",
  "DO",
  "DZ",
  "EC",
  "EE",
  "EG",
  "ES",
  "ET",
  "FI",
  "FJ",
  "FR",
  "GB",
  "GE",
  "GH",
  "GL",
  "GM",
  "GR",
  "GT",
  "GU",
  "GY",
  "HK",
  "HN",
  "HR",
  "HU",
  "ID",
  "IE",
  "IL",
  "IM",
  "IN",
  "IQ",
  "IS",
  "IT",
  "JE",
  "JM",
  "JO",
  "JP",
  "KE",
  "KG",
  "KH",
  "KM",
  "KR",
  "KW",
  "KY",
  "KZ",
  "LA",
  "LB",
  "LC",
  "LI",
  "LK",
  "LR",
  "LT",
  "LU",
  "LV",
  "LY",
  "MA",
  "MC",
  "MD",
  "ME",
  "MG",
  "MK",
  "MM",
  "MN",
  "MR",
  "MT",
  "MU",
  "MV",
  "MW",
  "MX",
  "MY",
  "MZ",
  "NG",
  "NL",
  "NO",
  "NP",
  "NZ",
  "PA",
  "PE",
  "PG",
  "PH",
  "PK",
  "PL",
  "PR",
  "PT",
  "PY",
  "QA",
  "RO",
  "RS",
  "SC",
  "SE",
  "SG",
  "SI",
  "SK",
  "SL",
  "SN",
  "SO",
  "SR",
  "SV",
  "TD",
  "TH",
  "TJ",
  "TN",
  "TR",
  "TT",
  "TW",
  "TZ",
  "UA",
  "US",
  "UY",
  "UZ",
  "VE",
  "VN",
  "YE",
  "ZA",
  "ZM",
];

export function nordvpnCountryOptions(locales?: string[]) {
  const names = new Intl.DisplayNames(locales, { type: "region" });
  return nordvpnCountries
    .map((code) => ({ code, name: names.of(code) ?? code }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function downloaderUpdate(draft: DownloaderDraft): DownloaderUpdate {
  const secret = draft.vpn === "none" ? "" : draft.vpnSecret.trim();
  const country = draft.vpnCountry.trim();
  return {
    host: draft.host.trim(),
    port: draft.port,
    username: draft.username.trim(),
    ...(draft.password ? { password: draft.password } : {}),
    connections: draft.connections,
    tls: true,
    vpn: draft.vpn,
    ...(secret ? { vpn_secret: secret } : {}),
    ...(draft.vpn === "nordvpn" && country ? { vpn_country: country } : {}),
  };
}
