import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasFeature,
  offerLabel,
  offerPrice,
  planChannelQuery,
  planFeatures,
  planLinks,
  planName,
  type PlanOffer,
  type PlanState,
} from "../packages/features/src/plan.ts";

const monthly: PlanOffer = {
  offer_id: "foxytail-plus-monthly",
  plan: "plus",
  kind: "subscription",
  interval: "month",
  amount_minor: 1000,
  currency: "EUR",
};

const lifetime: PlanOffer = {
  offer_id: "foxytail-plus-lifetime",
  plan: "plus",
  kind: "one_time",
  interval: null,
  amount_minor: 15000,
  currency: "EUR",
};

const free: PlanState = {
  plan: "free",
  entitlements: [],
  valid_until: null,
  subscription: false,
  linked: false,
  account_url: "https://account.pureportal.io/",
  offers: [monthly, lifetime],
};

const plus: PlanState = {
  ...free,
  plan: "plus",
  entitlements: Object.values(planFeatures),
  subscription: true,
  linked: true,
  offers: [],
};

test("paid features are locked on Free and unlocked by Plus", () => {
  for (const feature of Object.values(planFeatures)) {
    assert.equal(hasFeature(free, feature), false);
    assert.equal(hasFeature(plus, feature), true);
  }
  assert.equal(hasFeature(null, planFeatures.offlineDownloads), false);
});

test("offers show the hub plan name and price", () => {
  assert.equal(planName("plus"), "Plus");
  assert.equal(offerPrice(monthly, "en"), "€10 / month");
  assert.equal(offerPrice(lifetime, "en"), "€150 lifetime");
  assert.equal(offerLabel(monthly, "en"), "Plus · €10 / month");
});

test("plan links follow the purchase channel", () => {
  const web = planLinks(plus, "web");
  assert.equal(web.manage, "https://account.pureportal.io/apps/foxytail");
  assert.equal(web.cancel, "https://account.pureportal.io/cancel");
  assert.deepEqual(
    web.legal.map((link) => link.url),
    [
      "https://account.pureportal.io/legal/terms/foxytail",
      "https://account.pureportal.io/legal/privacy/foxytail",
      "https://account.pureportal.io/legal/eula/foxytail",
    ],
  );
  assert.equal(planLinks(free, "web").cancel, null);
  const play = planLinks(plus, "google-play");
  assert.match(play.manage, /^https:\/\/play\.google\.com\/store\/account\/subscriptions/);
  assert.equal(play.cancel, null);
});

test("plan requests name the offer channel", () => {
  assert.equal(planChannelQuery("web"), "");
  assert.equal(planChannelQuery("msstore"), "?channel=msstore");
  assert.equal(planChannelQuery("google-play"), "?channel=google-play");
});
