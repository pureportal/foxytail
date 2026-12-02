import { useState } from "react";
import { View } from "react-native";
import { ApiError, type Api } from "@foxytail/sdk";
import {
  autoRequestRatingLabel,
  autoRequestRatings,
  autoRequestTops,
  message,
  saveAutoRequest,
  type AutoRequestRule,
  type AutoRequestTarget,
} from "@foxytail/features";
import { ActionRow, Button, Chip, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";

const checked = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function AutoRequest({
  api,
  target,
  label,
  rule,
  run,
  saved,
}: {
  api: Api;
  target: AutoRequestTarget;
  label: string;
  rule: AutoRequestRule | null;
  run: (work: () => Promise<void>) => Promise<void>;
  saved: (rules: AutoRequestRule[]) => void;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [top, setTop] = useState<number>(rule?.top ?? 10);
  const [minimumRating, setMinimumRating] = useState<number | null>(rule?.minimum_rating ?? null);
  const [busy, setBusy] = useState(false);
  const enabled = rule?.enabled ?? false;
  const save = (on: boolean) =>
    void run(async () => {
      setBusy(true);
      try {
        saved(await saveAutoRequest(api, target, on, { top, minimumRating }));
        setOpen(false);
      } finally {
        setBusy(false);
      }
    });
  return (
    <>
      <Button
        icon="download"
        title="Auto request"
        label={`Auto request ${label.toLowerCase()}`}
        selected={enabled}
        action={() => {
          setTop(rule?.top ?? 10);
          setMinimumRating(rule?.minimum_rating ?? null);
          setOpen(true);
        }}
      />
      {open && (
        <ThemedModal title={`Auto request ${label}`} close={() => setOpen(false)}>
          <Text style={styles.text}>
            The top titles on this list are requested and downloaded automatically. The list is
            checked every 6 hours.
          </Text>
          <View accessibilityLabel="Titles to request" style={[styles.row, { gap: 6 }]}>
            {autoRequestTops.map((count) => (
              <Chip
                key={count}
                title={`Top ${count}`}
                selected={top === count}
                disabled={busy}
                action={() => setTop(count)}
              />
            ))}
          </View>
          <Text style={styles.label}>Minimum median rating</Text>
          <View
            accessibilityLabel="Minimum median rating"
            style={[styles.row, { gap: 6, flexWrap: "wrap" }]}
          >
            {autoRequestRatings.map((rating) => (
              <Chip
                key={rating ?? "any"}
                title={autoRequestRatingLabel(rating)}
                selected={minimumRating === rating}
                disabled={busy}
                action={() => setMinimumRating(rating)}
              />
            ))}
          </View>
          {rule?.last_run_at && (
            <Text style={styles.muted}>
              {rule.requested} requested so far · Last checked{" "}
              {checked.format(new Date(rule.last_run_at))}
            </Text>
          )}
          {rule?.last_error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {message(new ApiError(rule.last_error, 400))}
            </Text>
          )}
          <ActionRow>
            <Button
              primary
              preferredFocus
              title={enabled ? "Save" : "Turn on"}
              busy={busy}
              action={() => save(true)}
            />
            {enabled && (
              <Button destructive title="Turn off" busy={busy} action={() => save(false)} />
            )}
          </ActionRow>
        </ThemedModal>
      )}
    </>
  );
}
