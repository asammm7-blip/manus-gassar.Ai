import React, { createContext, useContext, useEffect, useRef, useSyncExternalStore, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { localModelManager, type LocalModel } from './local-model-manager';
import { cloudModelService } from './cloud-model-service';
import { authService } from './auth-service';
import { getModelSettings, saveModelSettings } from './model-settings-storage';
import { clearChatDrafts } from './chat-drafts';
import { ChatRepository, type DataIdentity } from '@/src/chat/chat-repository';
import { ChatController } from '@/src/chat/chat-controller';
import { selectConversations } from '@/src/chat/chat-data';
import { exportBackup, parseBackup, previewBackup } from '@/src/chat/backup';
import type { ConnectionMode } from '@/src/chat/connection-mode';
import { formatWebContext, searchWeb } from './web-search-service';
import { generateMockResponse } from './mock-model-service';
export type { Message, Conversation, ModelSettings } from '@/src/chat/chat-data';
export type { SendResult } from '@/src/chat/chat-controller';

function makeController() {
  const repository = new ChatRepository(AsyncStorage);
  const controller: ChatController = new ChatController({ repository, uuid: () => Crypto.randomUUID(),
    activate: model => localModelManager.activateModel(model.id).then(() => undefined),
    cancelLocal: () => localModelManager.stopGeneration(),
    readSettings: (id, namespace) => getModelSettings(id, namespace),
    saveSettings: (id, settings, namespace) => saveModelSettings(id, settings, namespace),
    generate: async (request, signal, onDelta) => {
      if (signal.aborted) throw new Error('cancelled');
      const s = request.settings;
      if (request.route === 'local' && request.model.source === 'mock') {
        return generateMockResponse(request.prompt, signal, onDelta);
      }
      const webContext = request.features.web ? formatWebContext(await searchWeb(request.prompt)) : '';
      const promptWithWeb = request.prompt + webContext;
      if (request.route === 'local') {
        const makeContent = (text: string, attachments?: { type: 'image' | 'file' | 'audio' | 'video'; mimeType: string; base64: string }[]) => {
          const images = (attachments ?? []).filter((attachment) => attachment.type === 'image');
          const unsupportedMedia = (attachments ?? []).some((attachment) => attachment.type === 'audio' || attachment.type === 'video');
          if (unsupportedMedia) throw new Error('النموذج المحلي الحالي لا يدعم تمرير الصوت أو الفيديو مباشرة؛ اختر نموذجاً سحابياً داعماً أو أرسل تفريغاً نصياً.');
          return images.length
            ? [{ type: 'text' as const, text }, ...images.map((image) => ({ type: 'image_url' as const, image_url: { url: `data:${image.mimeType};base64,${image.base64}` } }))]
            : text;
        };
        return localModelManager.generateResponseWithModelDetailed(promptWithWeb, {
          systemInstructions: s.systemInstructions, temperature: s.temperature, topK: s.topK, topP: s.topP, nPredict: s.nPredict,
          userContent: makeContent(promptWithWeb, request.attachments),
          history: request.history.map((item) => ({ ...item, content: makeContent(item.content, item.attachments) })),
          tools: request.features.web ? [{ type: 'web_search', description: 'استخدم البحث الويب المهيأ فقط إن كان متاحاً' }] : undefined,
          onToken: (token) => onDelta?.({ text: token }),
          onReasoning: (reasoning) => onDelta?.({ reasoning }),
        });
      }
      return cloudModelService.generateResponse({ provider: request.model.provider!, model: request.model.remoteModel!,
        userMessage: promptWithWeb, systemPrompt: s.systemInstructions, history: request.history, attachments: request.attachments,
        temperature: s.temperature, topP: s.topP, maxOutputTokens: s.nPredict, thinking: request.features.thinking, signal,
        onDelta });
    },
  });
  return controller;
}
function useChatValue(controller: ChatController) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const api = useMemo(() => ({
    selectModel: async (model: LocalModel) => { await controller.selectModel(model); await AsyncStorage.setItem('activeModel', JSON.stringify(model)); },
    sendMessage: controller.sendMessage.bind(controller),
    createNewConversation: controller.createNewConversation.bind(controller), selectConversation: controller.selectConversation.bind(controller),
    deleteConversation: controller.deleteConversation.bind(controller), clearConversations: controller.clearConversations.bind(controller),
    updateModelSettings: controller.updateModelSettings.bind(controller), showUserMessage: controller.showUserMessage.bind(controller),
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
    exportBackup: () => exportBackup(controller.exportData()), previewBackup,
    importBackup: async (text: string, mode: 'merge' | 'replace') => { await controller.importData(parseBackup(text).data, mode); },
  }), [controller]);
  return { ...api, state: { ...snapshot, conversationsById: snapshot.store.byId, currentId: snapshot.store.currentId,
    conversations: Object.values(snapshot.store.byId), currentConversation: snapshot.store.currentId ? snapshot.store.byId[snapshot.store.currentId] : null,
    isLoading: snapshot.pending !== null,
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
