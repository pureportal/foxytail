import { reactNativePlayBilling } from "@pureportal/react-native-play-billing";
import { playPurchaseIds } from "@foxytail/features";
import type { Distribution } from "./distributionTypes";

export const distribution: Distribution = {
  channel: "google-play",
  youtube: null,
  appUpdates: null,
  playBilling: (api, hubUrl) =>
    reactNativePlayBilling({
      app: "foxytail",
      hubUrl,
      purchaseIds: async (offerId) => {
        const ids = await playPurchaseIds(api, offerId);
        return {
          obfuscatedAccountId: ids.obfuscated_account_id,
          obfuscatedProfileId: ids.obfuscated_profile_id,
          binding: ids.binding,
        };
      },
    }),
};
