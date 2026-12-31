import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { hasFeature, loadPlan, type PlanFeature, type PlanState } from "@foxytail/features";
import { storeChannel } from "./channel";

const PLAN_CHANGED = "foxytail:plan-changed";

let current: { api: Api; plan: Promise<PlanState> } | null = null;

function planOf(api: Api) {
  if (current?.api !== api) {
    const plan = loadPlan(api, storeChannel);
    current = { api, plan };
    plan.catch(() => {
      if (current?.plan === plan) current = null;
    });
  }
  return current.plan;
}

export function preparePlan(api: Api) {
  return planOf(api).then(
    () => undefined,
    () => undefined,
  );
}

export function announcePlan(api: Api, plan: PlanState) {
  current = { api, plan: Promise.resolve(plan) };
  window.dispatchEvent(new CustomEvent<PlanState>(PLAN_CHANGED, { detail: plan }));
}

export function openPlan() {
  window.history.pushState(
    {
      parent: `${window.location.pathname}${window.location.search}`,
      pane: (window.history.state?.pane ?? 0) + 1,
    },
    "",
    "/settings/plan",
  );
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function usePlan(api: Api | null) {
  const [plan, setPlan] = useState<PlanState | null>(null);
  useEffect(() => {
    if (!api) return;
    let active = true;
    planOf(api).then(
      (loaded) => active && setPlan(loaded),
      () => undefined,
    );
    const changed = (event: Event) => setPlan((event as CustomEvent<PlanState>).detail);
    window.addEventListener(PLAN_CHANGED, changed);
    return () => {
      active = false;
      window.removeEventListener(PLAN_CHANGED, changed);
    };
  }, [api]);
  return plan;
}

export function useLocked(api: Api | null, feature: PlanFeature) {
  const plan = usePlan(api);
  return plan !== null && !hasFeature(plan, feature);
}
