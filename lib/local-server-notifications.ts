import { AppState, Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import * as IntentLauncher from "expo-intent-launcher";
import * as Application from "expo-application";
import { localModelServer } from "@/lib/local-model-server";

export const SERVER_NOTIFICATION_CHANNEL = "gassar-server-service-v1";
const PERMISSION_REQUESTED_KEY = "gassar_server_notifications_requested_v1";
let configured = false;
let pendingRequest: Promise<boolean> | null = null;

if (Platform.OS !== "web")
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });

async function configure(): Promise<void> {
  if (Platform.OS !== "android" || configured) return;
  await Notifications.setNotificationChannelAsync(SERVER_NOTIFICATION_CHANNEL, {
    name: "خادم Gassar.AI المحلي",
    importance: Notifications.AndroidImportance.HIGH,
    sound: null,
    vibrationPattern: [0, 0],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
  configured = true;
}

export async function getLocalServerNotificationPermission(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  const permission = await Notifications.getPermissionsAsync();
  if (
    !(
      permission.granted ||
      permission.ios?.status ===
        Notifications.IosAuthorizationStatus.PROVISIONAL
    )
  )
    return false;
  if (Platform.OS === "android") {
    const channel = await Notifications.getNotificationChannelAsync(
      SERVER_NOTIFICATION_CHANNEL,
    );
    if (channel?.importance === Notifications.AndroidImportance.NONE)
      return false;
    const native = await import("gassar-device-telemetry");
    if (
      native.hasNativeServerService() &&
      !native.isNotificationChannelEnabled()
    )
      return false;
  }
  return true;
}

export function requestLocalServerNotificationPermission(): Promise<boolean> {
  if (pendingRequest) return pendingRequest;
  pendingRequest = requestOnce().finally(() => {
    pendingRequest = null;
  });
  return pendingRequest;
}
async function requestOnce(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  await configure();
  if (await getLocalServerNotificationPermission()) return true;
  const permission = await Notifications.getPermissionsAsync();
  if (
    (await AsyncStorage.getItem(PERMISSION_REQUESTED_KEY)) === "1" ||
    !permission.canAskAgain
  )
    return false;
  await AsyncStorage.setItem(PERMISSION_REQUESTED_KEY, "1");
  await Notifications.requestPermissionsAsync();
  return getLocalServerNotificationPermission();
}

export async function openLocalServerNotificationSettings(): Promise<void> {
  if (Platform.OS === "web") return;
  if (Platform.OS !== "android") {
    await Linking.openSettings();
    return;
  }
  const packageName = Application.applicationId;
  if (!packageName) {
    await Linking.openSettings();
    return;
  }
  try {
    await IntentLauncher.startActivityAsync(
      IntentLauncher.ActivityAction.APP_NOTIFICATION_SETTINGS,
      {
        extra: { "android.provider.extra.APP_PACKAGE": packageName },
      },
    );
  } catch {
    await Linking.openSettings();
  }
}
export async function canShowServerOverlay(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  const native = await import("gassar-device-telemetry");
  return native.canDrawOverlays();
}
export async function openServerOverlaySettings(): Promise<void> {
  if (Platform.OS !== "android" || !Application.applicationId) return;
  try {
    await IntentLauncher.startActivityAsync(
      "android.settings.action.MANAGE_OVERLAY_PERMISSION",
      { data: `package:${Application.applicationId}` },
    );
  } catch {
    await Linking.openSettings();
  }
}
export async function setupLocalServerNotifications(): Promise<() => void> {
  if (Platform.OS !== "android") return () => undefined;
  await configure();
  const native = await import("gassar-device-telemetry");
  const dispose = native.subscribeServerActions(({ action }) => {
    if (action === "pause") localModelServer.pause();
    if (action === "resume") localModelServer.resume();
    if (action === "stop" && localModelServer.getState().status !== "stopped")
      localModelServer.stop();
  });
  // Re-check consent in the UI on return; never re-prompt or recreate an ongoing notification for metric updates.
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active")
      void getLocalServerNotificationPermission().catch(() => false);
  });
  return () => {
    dispose();
    subscription.remove();
  };
}
