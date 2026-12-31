import { useEffect, useRef, useState } from "react";
import { DeviceEventEmitter } from "react-native";
import type { Api } from "@foxytail/sdk";
import { hasFeature, loadPlan, type PlanFeature, type PlanState } from "@foxytail/features";
import { distribution } from "../distribution";

const PLAN_CHANGED = "foxytail.planChanged";
const OPEN_PLAN = "foxytail.openPlan";

let current: { api: Api; plan: Promise<PlanState> } | null = null;

function planOf(api: Api) {
  if (current?.api !== api) {
    const plan = loadPlan(api, distribution.channel);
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
  DeviceEventEmitter.emit(PLAN_CHANGED, plan);
}

export function openPlan() {
  DeviceEventEmitter.emit(OPEN_PLAN);
}

export function useOpenPlan(open: () => void) {
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(OPEN_PLAN, () => latest.current());
    return () => subscription.remove();
  }, []);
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
    const subscription = DeviceEventEmitter.addListener(PLAN_CHANGED, setPlan);
    return () => {
      active = false;
      subscription.remove();
    };
  }, [api]);
  return plan;
}

export function useLocked(api: Api | null, feature: PlanFeature) {
  const plan = usePlan(api);
  return plan !== null && !hasFeature(plan, feature);
}
