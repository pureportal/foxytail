import { useMemo } from "react";
import { Platform, View } from "react-native";
import type { components } from "@foxytail/contracts";
import { nordvpnCountryOptions, vpnChoices, type DownloaderDraft } from "@foxytail/features";
import { Button, Chip, ChipRow, Field, useStyles } from "../controls";
import { Choice } from "../Choice";
import Media from "../specs/NativeMedia";
import { Text } from "../ThemedText";
import { useDocumentPicking } from "../useDocumentPicking";

type Settings = components["schemas"]["DownloaderSettings"];
type VpnDraft = Pick<DownloaderDraft, "vpn" | "vpnSecret" | "vpnCountry">;

export function DownloaderVpn({
  draft,
  settings,
  disabled,
  change,
  run,
}: {
  draft: VpnDraft;
  settings: Settings;
  disabled: boolean;
  change: (draft: VpnDraft) => void;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const documents = useDocumentPicking();
  const countries = useMemo(
    () => [
      { id: "", label: "Fastest" },
      ...nordvpnCountryOptions(["en"]).map((country) => ({
        id: country.code,
        label: country.name,
      })),
    ],
    [],
  );
  const keep = settings.has_vpn_secret && settings.vpn === draft.vpn;
  return (
    <View style={styles.form}>
      <Text accessibilityRole="header" style={styles.section}>
        VPN
      </Text>
      <ChipRow>
        {vpnChoices.map((choice) => (
          <Chip
            key={choice.id}
            title={choice.label}
            selected={draft.vpn === choice.id}
            disabled={disabled}
            action={() =>
              change({ vpn: choice.id, vpnSecret: "", vpnCountry: settings.vpn_country ?? "" })
            }
          />
        ))}
      </ChipRow>
      {draft.vpn === "nordvpn" && (
        <>
          <Field
            label="Access token"
            value={draft.vpnSecret}
            onChangeText={(vpnSecret) => change({ ...draft, vpnSecret })}
            maxLength={512}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            placeholder={keep ? "Unchanged" : undefined}
            editable={!disabled}
          />
          <View style={styles.row}>
            <Choice
              label="Country"
              value={draft.vpnCountry}
              options={countries}
              disabled={disabled}
              change={(vpnCountry) => change({ ...draft, vpnCountry })}
            />
          </View>
        </>
      )}
      {draft.vpn === "wireguard" && (
        <>
          <Field
            label="Configuration file"
            value={draft.vpnSecret}
            onChangeText={(vpnSecret) => change({ ...draft, vpnSecret })}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            placeholder={keep ? "Unchanged" : "[Interface]\nPrivateKey = …"}
            editable={!disabled}
            returnKeyType={Platform.isTV ? "done" : undefined}
            submitBehavior={Platform.isTV ? "blurAndSubmit" : "newline"}
            style={{ minHeight: 160, maxHeight: 320, textAlignVertical: "top" }}
          />
          {documents && (
            <View style={styles.row}>
              <Button
                title="Load .conf file"
                disabled={disabled}
                action={() =>
                  void run(async () => {
                    const vpnSecret = await Media.pickTextDocument();
                    if (vpnSecret !== null) change({ ...draft, vpnSecret });
                  })
                }
              />
            </View>
          )}
        </>
      )}
    </View>
  );
}
