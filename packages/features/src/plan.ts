import { ApiError, type Api } from "@foxytail/sdk";

export const planFeatures = {
  hardwareTranscoding: "transcoding.hardware",
  offlineDownloads: "offline.downloads",
  storageBalancing: "storage.balancing",
  qualityUpgrades: "acquisition.upgrades",
  smartPlaylists: "music.smart_playlists",
} as const;

export type PlanFeature = (typeof planFeatures)[keyof typeof planFeatures];

export type PlanChannel = "web" | "msstore" | "google-play";

export type PlanOffer = {
  offer_id: string;
  plan: string;
  kind: "subscription" | "one_time";
  interval: "month" | "year" | null;
  amount_minor: number;
  currency: string;
};

export type PlanState = {
  plan: string;
  entitlements: string[];
  valid_until: string | null;
  subscription: boolean;
  linked: boolean;
  account_url: string;
  offers: PlanOffer[];
};

export type PlanCheckout = { id: string; url: string; status: string };

export type PlanCheckoutProgress = { status: string; plan: PlanState };

export type PlayPurchaseIds = {
  obfuscated_account_id: string;
  obfuscated_profile_id: string;
  binding: string;
};

export const paymentsUnavailable = "Payments are unavailable right now. Try again later.";

const PLAY_PACKAGE = "net.foxytail.media";
const CHECKOUT_POLL_MS = 2_000;
const CHECKOUT_TIMEOUT_MS = 60_000;

export function hasFeature(plan: PlanState | null, feature: PlanFeature) {
  return plan?.entitlements.includes(feature) ?? false;
}

export function planName(plan: string) {
  return plan.charAt(0).toUpperCase() + plan.slice(1);
}

export function offerPrice(offer: PlanOffer, locale?: string) {
  const price = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: offer.currency,
    minimumFractionDigits: offer.amount_minor % 100 === 0 ? 0 : 2,
  }).format(offer.amount_minor / 100);
  if (offer.kind === "one_time") return `${price} lifetime`;
  return `${price} / ${offer.interval ?? "month"}`;
}

export function offerLabel(offer: PlanOffer, locale?: string) {
  return `${planName(offer.plan)} · ${offerPrice(offer, locale)}`;
}

export type PlanLink = { label: string; url: string };

export function planLinks(plan: PlanState, channel: PlanChannel) {
  const account = plan.account_url.replace(/\/+$/, "");
  const legal: PlanLink[] = [
    { label: "Terms", url: `${account}/legal/terms/foxytail` },
    { label: "Privacy", url: `${account}/legal/privacy/foxytail` },
    { label: "EULA", url: `${account}/legal/eula/foxytail` },
  ];
  if (channel === "google-play")
    return {
      manage: `https://play.google.com/store/account/subscriptions?package=${PLAY_PACKAGE}`,
      cancel: null,
      legal,
    };
  return {
    manage: `${account}/apps/foxytail`,
    cancel: plan.subscription ? `${account}/cancel` : null,
    legal,
  };
}

export function planChannelQuery(channel: PlanChannel) {
  return channel === "web" ? "" : `?channel=${channel}`;
}

export function loadPlan(api: Api, channel: PlanChannel) {
  return api.request<PlanState>(`/api/v1/plan${planChannelQuery(channel)}`);
}

export function refreshPlan(api: Api, channel: PlanChannel) {
  return api.request<PlanState>(`/api/v1/plan/refresh${planChannelQuery(channel)}`, "POST");
}

export function startCheckout(api: Api, offerId: string, channel: "web" | "msstore") {
  return api.request<PlanCheckout>("/api/v1/plan/checkouts", "POST", {
    offer_id: offerId,
    channel,
  });
}

export async function awaitCheckout(
  api: Api,
  checkout: PlanCheckout,
  channel: "web" | "msstore",
  wait: (milliseconds: number) => Promise<void>,
) {
  const deadline = Date.now() + CHECKOUT_TIMEOUT_MS;
  for (;;) {
    const progress = await api.request<PlanCheckoutProgress>(
      `/api/v1/plan/checkouts/${encodeURIComponent(checkout.id)}${planChannelQuery(channel)}`,
    );
    if (!["open", "checkout"].includes(progress.status) || Date.now() + CHECKOUT_POLL_MS > deadline)
      return progress;
    await wait(CHECKOUT_POLL_MS);
  }
}

export function restoreLink(api: Api) {
  return api.request<{ url: string }>("/api/v1/plan/restore", "POST");
}

export function playPurchaseIds(api: Api, offerId: string | null) {
  return api.request<PlayPurchaseIds>("/api/v1/plan/play-purchase-ids", "POST", {
    offer_id: offerId,
  });
}

export function importLicence(api: Api, licence: string, channel: PlanChannel) {
  return api.request<PlanState>(`/api/v1/plan/licence-file${planChannelQuery(channel)}`, "PUT", {
    licence,
  });
}

export function lockedFeature(error: unknown) {
  return error instanceof ApiError && error.code === "entitlement_required";
}
