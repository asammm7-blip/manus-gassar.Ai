import React, { createContext, useContext, useEffect, useRef, useSyncExternalStore, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { localModelManager, type LocalModel } from './local-model-manager';
import { cloudModelService } from './cloud-model-service';
import { authService } from './auth-service';
import { allowModelSettingsNamespaceRecreation, getModelSettings, saveModelSettings } from './model-settings-storage';
import { clearChatDrafts } from './chat-drafts';
import { ChatRepository, type DataIdentity } from '@/src/chat/chat-repository';
import { ChatController } from '@/src/chat/chat-controller';
import { selectConversations } from '@/src/chat/chat-data';
import { exportBackup, exportEncryptedBackup, parseBackup, parseEncryptedBackup, previewBackup } from '@/src/chat/backup';
import { createPortableBackupArchive, parsePortableBackupArchive, encryptPortableBackupArchive, decryptPortableBackupArchive } from '@/src/chat/portable-backup';
import { collectPortableBackupFiles, persistPortableBackupFiles } from './portable-backup-files';
import type { ConnectionMode } from '@/src/chat/connection-mode';
import { formatWebContext, searchWeb } from './web-search-service';
import { generateMockResponse } from './mock-model-service';
import { cleanupOrphanedAttachmentFiles, persistAttachmentFiles } from './attachment-storage';
import { resolveLocalAudioFormat } from './local-audio-format';
import { cleanupLocalChatTempFiles } from './local-chat-temp-files';
export type { Message, Conversation, ModelSettings } from '@/src/chat/chat-data';
export type { SendResult } from '@/src/chat/chat-controller';

function throwIfChatAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  const error = new Error('cancelled');
  error.name = 'AbortError';
  throw error;
}

function makeController() {
  const repository = new ChatRepository(AsyncStorage);
  // Track temporary local-media staging/cleanup separately from native inference.
  // stopGeneration() cannot see files still being prepared before GGUF dispatch.
  let localCleanupSettled: Promise<void> | null = null;
  const controller: ChatController = new ChatController({ repository, uuid: () => Crypto.randomUUID(),
    activate: (model, settings) => localModelManager.activateModel(model.id, { n_ctx: settings.nCtx, n_gpu_layers: settings.nGpuLayers }).then(() => undefined),
    deactivate: () => localModelManager.deactivateModel(),
    cancelLocal: async () => {
      const cleanup = localCleanupSettled;
      await localModelManager.stopGeneration();
      if (cleanup) await cleanup;
    },
    persistAttachments: (attachments, shouldCommit) => persistAttachmentFiles(attachments, { fileSystem: FileSystem, idFactory: Crypto.randomUUID, shouldCommit }),
    cleanupAttachments: async currentData => { await cleanupOrphanedAttachmentFiles({ fileSystem: FileSystem, storage: AsyncStorage, currentData }); },
    readSettings: async (id, namespace) => {
      await allowModelSettingsNamespaceRecreation(namespace);
      return getModelSettings(id, namespace);
    },
    saveSettings: (id, settings, namespace) => saveModelSettings(id, settings, namespace),
    generate: async (request, signal, onDelta) => {
      throwIfChatAborted(signal);
      const s = request.settings;
      if (request.route === 'local' && request.model.source === 'mock') {
        return generateMockResponse(request.prompt, signal, onDelta);
      }
      const webContext = request.features.web ? formatWebContext(await searchWeb(request.prompt, 8_000, signal)) : '';
      throwIfChatAborted(signal);
      const promptWithWeb = request.prompt + webContext;
      if (request.route === 'local') {
        const mediaRoot = FileSystem.cacheDirectory || FileSystem.documentDirectory;
        const materializedPaths: string[] = [];
        let resolveLocalCleanup!: () => void;
        const localCleanup = new Promise<void>((resolve) => { resolveLocalCleanup = resolve; });
        // Register the full local-media lifecycle before the stale-file scan.
        // Cancellation must wait for this scan too, otherwise an older scan can
        // race a newly accepted request and remove its freshly staged media.
        localCleanupSettled = localCleanup;
        const localMediaPath = async (attachment: { name: string; mimeType: string; base64: string }): Promise<string> => {
          const root = FileSystem.cacheDirectory || FileSystem.documentDirectory;
          if (!root) throw new Error('تعذر الوصول إلى التخزين المؤقت لمعالجة المرفق المحلي.');
          const extension = attachment.mimeType.split('/')[1]?.split(/[;+]/)[0]?.replace(/[^a-z0-9]/gi, '') || 'bin';
          const path = `${root}gassar-chat-${Crypto.randomUUID()}.${extension}`;
          const base64 = attachment.base64.replace(/^data:[^,]+,/, '');
          throwIfChatAborted(signal);
          await FileSystem.writeAsStringAsync(path, base64, { encoding: FileSystem.EncodingType.Base64 });
          // Register immediately after a successful write so cancellation can
          // never bypass the finally cleanup for a newly materialized file.
          materializedPaths.push(path);
          throwIfChatAborted(signal);
          return path;
        };
        const asFileUri = (path: string) => path.startsWith('file://') ? path : `file://${path}`;
        const assertDeadline = (startedAt: number, timeoutMs: number, label: string) => {
          if (Date.now() - startedAt > timeoutMs) throw new Error(`تجاوز ${label} المهلة المحددة؛ لم يبدأ الاستدلال. يمكنك زيادة المهلة أو تقليل حجم المرفقات/السياق.`);
          throwIfChatAborted(signal);
        };
        const makeContent = async (text: string, attachments?: { type: 'image' | 'file' | 'audio' | 'video'; name: string; mimeType: string; base64: string }[], deadline?: { startedAt: number; timeoutMs: number; label: string }) => {
          const images = (attachments ?? []).filter((attachment) => attachment.type === 'image');
          const audio = (attachments ?? []).filter((attachment) => attachment.type === 'audio');
          const unsupportedMedia = (attachments ?? []).some((attachment) => attachment.type === 'video' || attachment.type === 'file');
          if (unsupportedMedia) throw new Error('المرفق المحلي غير مدعوم مباشرة؛ أرسل صورة أو تفريغاً نصياً للمستند.');
          const parts: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } } | { type: 'input_audio'; input_audio: { format: 'wav' | 'mp3'; url: string } }> = [{ type: 'text', text }];
          for (const image of images) {
            parts.push({ type: 'image_url', image_url: { url: asFileUri(await localMediaPath(image)) } });
            if (deadline) assertDeadline(deadline.startedAt, deadline.timeoutMs, deadline.label);
          }
          for (const item of audio) {
            const format = resolveLocalAudioFormat(item);
            parts.push({ type: 'input_audio', input_audio: { format, url: asFileUri(await localMediaPath(item)) } });
            if (deadline) assertDeadline(deadline.startedAt, deadline.timeoutMs, deadline.label);
          }
          return parts.length > 1 ? parts : text;
        };
        try {
          const staleCleanup = await cleanupLocalChatTempFiles(FileSystem, mediaRoot);
          if (staleCleanup.scanFailed || staleCleanup.failed.length > 0) {
            console.warn('[Gassar] Local media cleanup incomplete', { failedCount: staleCleanup.failed.length, scanFailed: staleCleanup.scanFailed });
          }
          // Keep history preparation inside the cleanup scope: a later item may
          // fail validation or cancellation after earlier media files were written.
          const history = [] as { role: 'user' | 'assistant'; content: string | import('@/src/ml/gguf-runtime').GgufContentPart[] }[];
          const contextStartedAt = Date.now();
          for (const item of request.history) {
            throwIfChatAborted(signal);
            history.push({ ...item, content: await makeContent(item.content, item.attachments, { startedAt: Date.now(), timeoutMs: s.attachmentTimeoutSeconds * 1000, label: 'تجهيز المرفق' }) });
            assertDeadline(contextStartedAt, s.contextPreparationTimeoutSeconds * 1000, 'تجهيز سياق المحادثة');
          }
          const userContent = await makeContent(promptWithWeb, request.attachments, { startedAt: Date.now(), timeoutMs: s.attachmentTimeoutSeconds * 1000, label: 'تجهيز المرفق' });
          assertDeadline(contextStartedAt, s.contextPreparationTimeoutSeconds * 1000, 'تجهيز سياق المحادثة');
          throwIfChatAborted(signal);
          return await localModelManager.generateResponseWithModelDetailed(promptWithWeb, {
            systemInstructions: s.systemInstructions, temperature: s.temperature, topK: s.topK, topP: s.topP,
            minP: s.minP, typicalP: s.typicalP, xtcThreshold: s.xtcThreshold, xtcProbability: s.xtcProbability,
            penaltyRepeat: s.penaltyRepeat, penaltyLastN: s.penaltyLastN, nPredict: s.nPredict,
            userContent,
            history,
            signal,
            tools: request.features.web ? [{ type: 'web_search', description: 'استخدم البحث الويب المهيأ فقط إن كان متاحاً' }] : undefined,
            onToken: (token) => onDelta?.({ text: token }),
            onReasoning: (reasoning) => onDelta?.({ reasoning }),
          });
        } finally {
          try {
            const cleanup = await cleanupLocalChatTempFiles(FileSystem, mediaRoot, materializedPaths);
            if (cleanup.failed.length > 0) {
              console.warn('[Gassar] Local media files could not be removed after retry', { failedCount: cleanup.failed.length });
            }
          } finally {
            if (localCleanupSettled === localCleanup) localCleanupSettled = null;
            resolveLocalCleanup();
          }
        }
      }
      return cloudModelService.generateResponse({ provider: request.model.provider!, model: request.model.remoteModel!,
        userMessage: promptWithWeb, systemPrompt: s.systemInstructions, history: request.history, attachments: request.attachments,
        temperature: s.temperature, topP: s.topP, maxOutputTokens: s.nPredict, thinking: request.features.thinking,
        urlContext: request.urlContext, signal, onDelta });
    },
  });
  return controller;
}
function useChatValue(controller: ChatController) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const api = useMemo(() => ({
    selectModel: async (model: LocalModel) => { await controller.selectModel(model); await AsyncStorage.setItem('activeModel', JSON.stringify(model)); },
    clearActiveModel: async () => {
      const mode = controller.getSnapshot().connectionMode;
      controller.restoreModel(null, mode);
      await AsyncStorage.removeItem('activeModel');
    },
    sendMessage: controller.sendMessage.bind(controller),
    createNewConversation: controller.createNewConversation.bind(controller), selectConversation: controller.selectConversation.bind(controller),
    deleteConversation: controller.deleteConversation.bind(controller), clearConversations: controller.clearConversations.bind(controller),
    updateModelSettings: async (patch: Partial<import('@/src/chat/chat-data').ModelSettings>) => { const before = controller.getSnapshot().modelSettings; await controller.updateModelSettings(patch); const snapshot = controller.getSnapshot(); const model = snapshot.activeModel; const runtimeChanged = before.nCtx !== snapshot.modelSettings.nCtx || before.nGpuLayers !== snapshot.modelSettings.nGpuLayers; if (model && model.source !== 'cloud' && model.source !== 'mock' && runtimeChanged) await localModelManager.activateModel(model.id, { n_ctx: snapshot.modelSettings.nCtx, n_gpu_layers: snapshot.modelSettings.nGpuLayers }); }, showUserMessage: controller.showUserMessage.bind(controller),
    setConnectionMode: async (mode: ConnectionMode) => { await AsyncStorage.setItem('connectionMode', mode); controller.setConnectionMode(mode); },
    updateMessage: controller.updateMessage.bind(controller), regenerateResponse: controller.regenerateResponse.bind(controller),
    retryMessage: controller.retryMessage.bind(controller), editUserMessage: controller.editUserMessage.bind(controller),
    cancelGeneration: controller.cancelGeneration.bind(controller), restoreBranch: controller.restoreBranch.bind(controller),
    setSaveHistory: controller.setSaveHistory.bind(controller), switchIdentity: controller.switchIdentity.bind(controller),
    updateConversation: controller.updateConversation.bind(controller),
    renameConversation: async (id: string, title: string) => { const clean = title.trim().replace(/\s+/g, ' ').slice(0, 80); if (clean) await controller.updateConversation(id, { title: clean }); },
    toggleConversationPinned: async (id: string) => { const c = controller.getSnapshot().store.byId[id]; if (c) await controller.updateConversation(id, { pinned: !c.pinned }); },
    toggleConversationFavorite: async (id: string) => { const c = controller.getSnapshot().store.byId[id]; if (c) await controller.updateConversation(id, { favorite: !c.favorite }); },
    toggleConversationArchived: async (id: string) => { const c = controller.getSnapshot().store.byId[id]; if (c) await controller.updateConversation(id, { archived: !c.archived }); },
    exportBackup: () => exportBackup(controller.exportData()),
    exportEncryptedBackup: (password: string) => exportEncryptedBackup(controller.exportData(), password),
    previewBackup,
    importBackup: async (text: string, mode: 'merge' | 'replace') => { await controller.importData(parseBackup(text).data, mode); },
    importEncryptedBackup: async (text: string, password: string, mode: 'merge' | 'replace') => { await controller.importData(parseEncryptedBackup(text, password).data, mode); },
    exportPortableBackup: async () => { const data = controller.exportData(); const files = await collectPortableBackupFiles(data, FileSystem); return createPortableBackupArchive(data, files); },
    exportEncryptedPortableBackup: async (password: string) => { const data = controller.exportData(); const files = await collectPortableBackupFiles(data, FileSystem); return encryptPortableBackupArchive(createPortableBackupArchive(data, files), password); },
    importPortableBackup: async (archive: Uint8Array, mode: 'merge' | 'replace') => {
      const parsed = parsePortableBackupArchive(archive); const materialized = await persistPortableBackupFiles(parsed, FileSystem);
      try { await controller.importData(materialized.data, mode); }
      catch (error) { await Promise.all(materialized.createdUris.map(uri => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined))); throw error; }
      await cleanupOrphanedAttachmentFiles({ fileSystem: FileSystem, storage: AsyncStorage, currentData: controller.exportData() });
    },
    importEncryptedPortableBackup: async (text: string, password: string, mode: 'merge' | 'replace') => {
      const archive = decryptPortableBackupArchive(text, password);
      const parsed = parsePortableBackupArchive(archive); const materialized = await persistPortableBackupFiles(parsed, FileSystem);
      try { await controller.importData(materialized.data, mode); }
      catch (error) { await Promise.all(materialized.createdUris.map(uri => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined))); throw error; }
      await cleanupOrphanedAttachmentFiles({ fileSystem: FileSystem, storage: AsyncStorage, currentData: controller.exportData() });
    },
  }), [controller]);
  return { ...api, state: { ...snapshot, conversationsById: snapshot.store.byId, currentId: snapshot.store.currentId,
    conversations: Object.values(snapshot.store.byId), currentConversation: snapshot.store.currentId ? snapshot.store.byId[snapshot.store.currentId] : null,
    isLoading: snapshot.pending !== null || snapshot.phase === 'stopping',
  }, listConversations: (options: Parameters<typeof selectConversations>[1] = {}) => selectConversations(snapshot.store, options) };
}
const ChatContext = createContext<ReturnType<typeof useChatValue> | null>(null);
export function ChatProvider({ children }: { children: React.ReactNode }) {
  const ref = useRef<ChatController | null>(null); if (!ref.current) ref.current = makeController(); const controller = ref.current;
  const value = useChatValue(controller);
  useEffect(() => {
    let mounted = true;
    const applyIdentity = async (identity: DataIdentity) => { clearChatDrafts(); await controller.switchIdentity(identity); };
    const unsubscribeDeletion = authService.subscribeDataDeletion(identity => controller.deleteIdentity(identity));
    const unsubscribe = authService.subscribeIdentity(identity => { if (mounted) void applyIdentity(identity); });
    void (async () => {
      await authService.initialize(); if (!mounted) return;
      await cleanupOrphanedAttachmentFiles({ fileSystem: FileSystem, storage: AsyncStorage }); if (!mounted) return;
      await applyIdentity(authService.getDataIdentity());
      const mode = await AsyncStorage.getItem('connectionMode');
      if (!mounted) return;
      // Restore only the connection mode. A persisted model is a preference,
      // not permission to allocate a GGUF/Projector session on app startup.
      controller.restoreModel(null, mode === 'offline' || mode === 'online' ? mode : 'auto');
    })().catch(() => controller.showUserMessage('تعذر استعادة النموذج/الإعدادات؛ اختر النموذج مرة أخرى.'));
    return () => { mounted = false; unsubscribe(); unsubscribeDeletion(); void controller.cancelGeneration().catch(() => undefined); };
  }, [controller]);
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}
export function useChatContext() { const context = useContext(ChatContext); if (!context) throw new Error('useChatContext يجب أن يكون مستخدماً داخل ChatProvider'); return context; }
export const AppProvider = ChatProvider;
