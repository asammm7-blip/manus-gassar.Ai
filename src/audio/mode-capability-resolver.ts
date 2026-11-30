import type { ConnectionMode } from '../chat/connection-mode';

export type ExecutionSource = 'local' | 'online';
export type ResolvedRoute = {
  allowed: boolean;
  source?: ExecutionSource;
  reasonCode?: 'OK' | 'OFFLINE_MODE_MISSING_LOCAL_ENGINE' | 'ONLINE_MODE_NO_NETWORK' | 'AUTO_MODE_NO_AVAILABLE_ENGINE';
  userMessageAr?: string;
};

export function resolveSpeechRoute(
  mode: ConnectionMode,
  options: { isOnline: boolean; localReady: boolean; allowFallback: boolean },
): ResolvedRoute {
  if (mode === 'offline') {
    return options.localReady
      ? { allowed: true, source: 'local', reasonCode: 'OK' }
      : { allowed: false, reasonCode: 'OFFLINE_MODE_MISSING_LOCAL_ENGINE', userMessageAr: 'الوضع الأوفلاين يتطلب محرك تعرف صوتي محلياً ومثبتاً على الجهاز.' };
  }
  if (mode === 'online') {
    if (options.isOnline) return { allowed: true, source: 'online', reasonCode: 'OK' };
    if (options.allowFallback && options.localReady) return { allowed: true, source: 'local', reasonCode: 'OK' };
    return { allowed: false, reasonCode: 'ONLINE_MODE_NO_NETWORK', userMessageAr: 'الوضع الأونلاين يتطلب اتصالاً بالإنترنت.' };
  }
  if (options.localReady) return { allowed: true, source: 'local', reasonCode: 'OK' };
  if (options.isOnline) return { allowed: true, source: 'online', reasonCode: 'OK' };
  return { allowed: false, reasonCode: 'AUTO_MODE_NO_AVAILABLE_ENGINE', userMessageAr: 'لا يوجد محرك صوتي محلي جاهز ولا اتصال شبكي متاح.' };
}
