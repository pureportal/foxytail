import { PermissionsAndroid, Platform } from "react-native";
import Notifications from "../specs/NativeNotifications";

const permissionRequiredSince = 33;

async function permitted() {
  if (Number(Platform.Version) < permissionRequiredSince) return true;
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  return (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
}

export async function showSystemNotifications(enabled: boolean) {
  const allowed = enabled && (await permitted());
  await Notifications.choose(allowed);
  return allowed;
}

export async function offerSystemNotifications() {
  if (Platform.isTV || (await Notifications.choice()) !== null) return;
  await showSystemNotifications(true);
}
