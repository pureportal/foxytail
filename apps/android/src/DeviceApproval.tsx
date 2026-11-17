import { Text } from "./ThemedText";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { ApiError, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { message } from "@foxytail/features";
import { Button, Check, Field, useStyles } from "./controls";

type Review = components["schemas"]["PairingReview"];
type Account = components["schemas"]["Account"];

export function DeviceApproval({
  api,
  admin,
  initialCode,
  changed,
}: {
  api: Api;
  admin: boolean;
  initialCode?: string;
  changed: () => Promise<void>;
}) {
  const styles = useStyles();
  const generation = useRef(0);
  const inFlight = useRef(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<Review | null>(null);
  const [administration, setAdministration] = useState(false);
  const [shared, setShared] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [viewers, setViewers] = useState<string[]>([]);
  const [operation, setOperation] = useState<"review" | "approve" | "deny" | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useEffect(() => {
    if (!initialCode) return;
    setCode(initialCode);
    setPending(null);
    setError("");
    setResult("");
  }, [initialCode]);
  const busy = operation !== null;
  async function perform(action: "review" | "approve" | "deny") {
    if (inFlight.current) return;
    inFlight.current = true;
    const current = generation.current;
    setOperation(action);
    setError("");
    setResult("");
    try {
      if (action === "review") {
        const review = await api.request<Review>(
          `/api/v1/auth/device/challenge?code=${encodeURIComponent(code)}`,
        );
        const found = admin ? await api.request<Account[]>("/api/v1/accounts") : [];
        if (current !== generation.current) return;
        setAdministration(false);
        setShared(false);
        setAccounts(found);
        setViewers(found.map((account) => account.id));
        setPending(review);
      } else if (pending) {
        await api.request("/api/v1/auth/device/approve", "POST", {
          user_code: pending.user_code,
          deny: action === "deny",
          administration: action === "approve" && !shared && administration,
          ...(action === "approve" && shared ? { viewers } : {}),
        });
        if (current !== generation.current) return;
        setPending(null);
        setCode("");
        setAdministration(false);
        setResult(action === "deny" ? "Device denied" : "Device approved");
        await changed();
      }
    } catch (error) {
      if (current !== generation.current) return;
      if (
        error instanceof ApiError &&
        (error.status === 404 || error.code === "invalid_or_expired_code")
      ) {
        setPending(null);
        setError("The code is invalid or expired. Enter a new device code.");
      } else setError(message(error));
    } finally {
      if (current === generation.current) {
        inFlight.current = false;
        setOperation(null);
      }
    }
  }
  return (
    <View style={styles.form}>
      <Field
        label="Device code"
        value={code}
        maxLength={8}
        autoCapitalize="characters"
        autoCorrect={false}
        editable={!busy}
        onChangeText={(value) => {
          setCode(value.toUpperCase());
          setPending(null);
          setError("");
          setResult("");
        }}
      />
      <View style={styles.row}>
        <Button
          title={operation === "review" ? "Reviewing device…" : "Review device"}
          disabled={busy || !/^[A-F0-9]{8}$/.test(code)}
          action={() => void perform("review")}
        />
      </View>
      {!!error && (
        <Text accessibilityRole="alert" style={styles.text}>
          {error}
        </Text>
      )}
      {pending && (
        <View style={styles.item}>
          <Text accessibilityRole="header" style={styles.heading}>
            {pending.device_name}
          </Text>
          {admin && (
            <View style={[styles.row, { gap: 8 }]}>
              <Button
                title="Only me"
                selected={!shared}
                disabled={busy}
                action={() => setShared(false)}
              />
              <Button
                title="Shared"
                selected={shared}
                disabled={busy}
                action={() => setShared(true)}
              />
            </View>
          )}
          {admin && !shared && (
            <Check
              label="Administration"
              value={administration}
              change={setAdministration}
              disabled={busy}
            />
          )}
          {administration && !shared && (
            <Text style={styles.text}>Allows this device to manage the server.</Text>
          )}
          {shared && (
            <View style={[styles.row, { gap: 8 }]}>
              {accounts.map((account) => (
                <Button
                  key={account.id}
                  title={account.name}
                  selected={viewers.includes(account.id)}
                  disabled={busy}
                  action={() =>
                    setViewers((current) =>
                      current.includes(account.id)
                        ? current.filter((id) => id !== account.id)
                        : [...current, account.id],
                    )
                  }
                />
              ))}
            </View>
          )}
          <View style={styles.row}>
            <Button
              title={operation === "approve" ? "Approving device…" : "Approve device"}
              disabled={busy || (shared && viewers.length === 0)}
              action={() => void perform("approve")}
            />
            <Button
              title={operation === "deny" ? "Denying device…" : "Deny device"}
              disabled={busy}
              action={() => void perform("deny")}
            />
          </View>
        </View>
      )}
      {!!result && (
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          {result}
        </Text>
      )}
    </View>
  );
}
