import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { localModelServer, type LocalServerState } from '@/lib/local-model-server';

const CHANNEL_ID = 'gassar-local-server';
const CATEGORY_ID = 'gassar-local-server-controls';
let notificationId: string | null = null;
let configured = false;
let notificationsAllowed = false;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function setupLocalServerNotifications(): Promise<() => void> {
  if (Platform.OS === 'web') return () => undefined;

  if (!configured) {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'خادم النموذج المحلي',
      importance: Notifications.AndroidImportance.HIGH,
      sound: null,
      vibrationPattern: [0, 0],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationCategoryAsync(CATEGORY_ID, [
      { identifier: 'pause', buttonTitle: 'إيقاف مؤقت', options: { opensAppToForeground: false } },
      { identifier: 'resume', buttonTitle: 'استئناف', options: { opensAppToForeground: false } },
      { identifier: 'stop', buttonTitle: 'إيقاف', options: { isDestructive: true, opensAppToForeground: false } },
    ]);
    configured = true;
  }

  const permission = await Notifications.getPermissionsAsync();
  const granted = permission.granted || permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
  notificationsAllowed = granted || (await Notifications.requestPermissionsAsync()).granted;

  const actionSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
    if (response.notification.request.content.categoryIdentifier !== CATEGORY_ID) return;
    if (response.actionIdentifier === 'pause') localModelServer.pause();
    if (response.actionIdentifier === 'resume') localModelServer.resume();
    if (response.actionIdentifier === 'stop') localModelServer.stop();
  });
  const serverSubscription = localModelServer.subscribe((state) => { void syncServerNotification(state); });
  return () => {
    actionSubscription.remove();
    serverSubscription();
    if (notificationId) void Notifications.dismissNotificationAsync(notificationId);
    notificationId = null;
  };
}

async function syncServerNotification(state: LocalServerState): Promise<void> {
  if (Platform.OS === 'web') return;
  if (state.status === 'stopped' || state.status === 'error') {
    if (notificationId) await Notifications.dismissNotificationAsync(notificationId);
    notificationId = null;
    return;
  }
  if (!notificationsAllowed) return;
  if (notificationId) await Notifications.dismissNotificationAsync(notificationId);
  const paused = state.status === 'paused';
  notificationId = await Notifications.scheduleNotificationAsync({
    content: {
      title: paused ? 'خادم Gassar.AI متوقف مؤقتاً' : 'خادم Gassar.AI المحلي يعمل',
      body: paused ? 'لن تُقبل طلبات جديدة حتى تستأنف الخادم.' : `${state.url} · النموذج المحلي جاهز للاتصال`,
      channelId: CHANNEL_ID,
      categoryIdentifier: CATEGORY_ID,
      priority: Notifications.AndroidNotificationPriority.HIGH,
      sticky: true,
      autoDismiss: false,
      data: { screen: 'local-server', status: state.status },
    } as Notifications.NotificationContentInput & { channelId: string },
    trigger: null,
  });
}
