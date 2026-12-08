import { useCallback, useEffect, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { ApiError, type Api } from "@foxytail/sdk";
import {
  loadPlan,
  message,
  offerLabel,
  paymentsUnavailable,
  planLinks,
  planName,
  refreshPlan,
  restoreLink,
  startCheckout,
  type PlanOffer,
  type PlanState,
} from "@foxytail/features";
import { Button, listEndPadding, Loading, useStyles } from "../controls";
import { Text } from "../ThemedText";
import { distribution } from "../distribution";
import { announcePlan } from "../plan/usePlan";
import { useForegroundReturn } from "../useForegroundReturn";

export function PlanSettings({ api, admin }: { api: Api; admin: boolean }) {
  const styles = useStyles();
  const channel = distribution.channel;
  const [plan, setPlan] = useState<PlanState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [returning, setReturning] = useState(false);

  const show = useCallback(
    (next: PlanState) => {
      setPlan(next);
      announcePlan(api, next);
    },
    [api],
  );

  useEffect(() => {
    let active = true;
    loadPlan(api, channel).then(
      (loaded) => {
        if (!active) return;
        show(loaded);
        if (admin)
          refreshPlan(api, channel).then(
            (fresh) => active && show(fresh),
            () => undefined,
          );
      },
      (reason) => active && setError(message(reason)),
    );
    return () => {
      active = false;
    };
  }, [api, admin, channel, show]);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (reason) {
      setError(reason instanceof ApiError ? message(reason) : paymentsUnavailable);
    } finally {
      setBusy(false);
    }
  }

  useForegroundReturn(() => {
    if (!returning) return;
    setReturning(false);
    void act(async () => show(await refreshPlan(api, channel)));
  });

  const upgrade = (current: PlanState, offer: PlanOffer) =>
    act(async () => {
      if (distribution.playBilling) {
        await distribution.playBilling(api, current.account_url).purchase(offer.offer_id);
        show(await refreshPlan(api, channel));
        return;
      }
      const checkout = await startCheckout(api, offer.offer_id, "web");
      setReturning(true);
      await Linking.openURL(checkout.url);
    });

  const restore = (current: PlanState) =>
    act(async () => {
      if (distribution.playBilling) {
        await distribution.playBilling(api, current.account_url).restore();
        show(await refreshPlan(api, channel));
        return;
      }
      const link = await restoreLink(api);
      setReturning(true);
      await Linking.openURL(link.url);
    });

  if (!plan)
    return error ? (
      <Text accessibilityRole="alert" style={styles.error}>
        {error}
      </Text>
    ) : (
      <Loading />
    );
  const links = planLinks(plan, channel);
  return (
    <ScrollView contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}>
      <Text style={styles.label}>{planName(plan.plan)}</Text>
      {admin &&
        plan.plan === "free" &&
        plan.offers.map((offer) => (
          <View key={offer.offer_id} style={styles.row}>
            <Text style={[styles.text, { flex: 1 }]}>{offerLabel(offer)}</Text>
            <Button
              primary
              title="Upgrade"
              label={`Upgrade: ${offerLabel(offer)}`}
              disabled={busy}
              action={() => void upgrade(plan, offer)}
            />
          </View>
        ))}
      {admin && (
        <View style={styles.row}>
          {plan.linked && (
            <Button title="Manage plan" action={() => void Linking.openURL(links.manage)} />
          )}
          <Button title="Restore purchase" disabled={busy} action={() => void restore(plan)} />
        </View>
      )}
      {error !== "" && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.row}>
        {links.legal.map((link) => (
          <Button key={link.url} title={link.label} action={() => void Linking.openURL(link.url)} />
        ))}
      </View>
    </ScrollView>
  );
}
