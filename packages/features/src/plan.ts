import {
  ApiError,
  create_plan_checkout,
  create_play_purchase,
  get_plan,
  get_plan_checkout,
  import_licence,
  refresh_plan,
  restore_plan,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";

export const planFeatures = {
  hardwareTranscoding: "transcoding.hardware",
  offlineDownloads: "offline.downloads",
  storageBalancing: "storage.balancing",
  qualityUpgrades: "acquisition.upgrades",
  smartPlaylists: "music.smart_playlists",
} as const;

export type PlanFeature = (typeof planFeatures)[keyof typeof planFeatures];

export type PlanChannel = "web" | "msstore" | "google-play";

export type PlanOffer = components["schemas"]["PlanOffer"];

export type PlanState = components["schemas"]["Plan"];

export type PlanCheckout = components["schemas"]["Checkout"];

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
    minimumFractionDigits: offer.amountMinor % 100 === 0 ? 0 : 2,
  }).format(offer.amountMinor / 100);
  if (offer.kind === "one_time") return `${price} lifetime`;
  return `${price} / ${offer.interval ?? "month"}`;
}

export function offerLabel(offer: PlanOffer, locale?: string) {
  return `${planName(offer.plan)} · ${offerPrice(offer, locale)}`;
}

export type PlanLink = { label: string; url: string };

export function planLinks(plan: PlanState, channel: PlanChannel) {
  const account = plan.accountUrl.replace(/\/+$/, "");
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

function planChannel(channel: PlanChannel) {
  return channel === "web" ? {} : { channel };
}

export function loadPlan(api: Api, channel: PlanChannel) {
  return get_plan(api, planChannel(channel));
}

export function refreshPlan(api: Api, channel: PlanChannel) {
  return refresh_plan(api, planChannel(channel));
}

export function startCheckout(api: Api, offerId: string, channel: "web" | "msstore") {
  return create_plan_checkout(api, { offerId, channel });
}

export async function awaitCheckout(
  api: Api,
  checkout: PlanCheckout,
  channel: "web" | "msstore",
  wait: (milliseconds: number) => Promise<void>,
) {
  const deadline = Date.now() + CHECKOUT_TIMEOUT_MS;
  for (;;) {
    const progress = await get_plan_checkout(api, { id: checkout.id }, planChannel(channel));
    if (!["open", "checkout"].includes(progress.status) || Date.now() + CHECKOUT_POLL_MS > deadline)
      return progress;
    await wait(CHECKOUT_POLL_MS);
  }
}

export function restoreLink(api: Api) {
  return restore_plan(api);
}

export function playPurchaseIds(api: Api, offerId: string | null) {
  return create_play_purchase(api, { offerId });
}

export function importLicence(api: Api, licence: string, channel: PlanChannel) {
  return import_licence(api, { licence }, planChannel(channel));
}

export function lockedFeature(error: unknown) {
  return error instanceof ApiError && error.code === "entitlement_required";
}
