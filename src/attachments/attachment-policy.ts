import type { ConnectionMode } from '../chat/connection-mode';
import type { ChatAttachmentType } from '../../lib/attachment-service';

export type AttachmentRoute = 'local' | 'online' | 'passthrough';
export type AttachmentDecision = {
  allowed: boolean;
  route?: AttachmentRoute;
  as: 'text' | 'inline' | 'url';
  reasonCode?: 'OK' | 'OFFLINE_WEB_BLOCKED' | 'NO_NETWORK' | 'MODEL_UNSUPPORTED' | 'LOCAL_MEDIA_UNAVAILABLE';
  message?: string;
};

export type AttachmentCapabilities = {
  vision?: boolean;
  audio?: boolean;
  video?: boolean;
  multimodalProjector?: boolean;
};

export function evaluateAttachmentCapability(
  kind: ChatAttachmentType,
  mode: ConnectionMode,
  capabilities: AttachmentCapabilities,
  isOnline: boolean,
): AttachmentDecision {
  if (kind === 'link') {
    if (mode === 'offline') return { allowed: false, as: 'url', reasonCode: 'OFFLINE_WEB_BLOCKED', message: 'جلب روابط الويب غير متاح في الوضع الأوفلاين.' };
    if (!isOnline) return { allowed: false, as: 'url', reasonCode: 'NO_NETWORK', message: 'هذا الرابط يحتاج اتصالاً بالإنترنت.' };
    return { allowed: true, route: 'online', as: 'url', reasonCode: 'OK' };
  }
  if (kind === 'image' || kind === 'camera') {
    if (!capabilities.vision) return { allowed: false, as: 'text', reasonCode: 'MODEL_UNSUPPORTED', message: 'النموذج النشط لا يدعم الصور.' };
    return { allowed: true, route: mode === 'offline' ? 'local' : 'passthrough', as: 'inline', reasonCode: 'OK' };
  }
  if (kind === 'audio') {
    if (capabilities.audio && mode !== 'offline') return { allowed: true, route: 'passthrough', as: 'inline', reasonCode: 'OK' };
    return { allowed: false, as: 'text', reasonCode: 'LOCAL_MEDIA_UNAVAILABLE', message: 'لا يوجد مسار تفريغ صوتي محلي مثبت لهذا المرفق.' };
  }
  if (kind === 'video') {
    if (capabilities.video && mode !== 'offline') return { allowed: true, route: 'passthrough', as: 'inline', reasonCode: 'OK' };
    return { allowed: false, as: 'text', reasonCode: 'LOCAL_MEDIA_UNAVAILABLE', message: 'لا يوجد مسار تحليل فيديو محلي مثبت لهذا المرفق.' };
  }
  return { allowed: true, route: mode === 'offline' ? 'local' : 'online', as: 'text', reasonCode: 'OK' };
}
