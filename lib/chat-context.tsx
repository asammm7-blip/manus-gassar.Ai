import React, { createContext, useContext, useReducer, useCallback, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { localModelManager, LocalModel } from './local-model-manager';
import { geminiService } from './gemini-service';
import { cloudModelService } from './cloud-model-service';
import { canSendMessage, type ConnectionMode } from '@/src/chat/connection-mode';
import { buildAttachmentContext, extractTextAttachments, prepareInlineAttachments, validateAttachments, type AttachmentProgressCallback, type ChatAttachment } from './attachment-service';

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  attachments?: ChatAttachment[];
  feedback?: 'up' | 'down' | null;
  versions?: string[];
  activeVersion?: number;
  modelName?: string;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  model: LocalModel | null;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  favorite?: boolean;
}

export interface ModelSettings {
  temperature: number;
  topK: number;
  topP: number;
  minP: number;
  xtcThreshold: number;
  typicalP: number;
  penaltyRepeat: number;
  penaltyLastN: number;
  nPredict: number;
  systemInstructions: string;
}

interface ChatState {
  conversations: Conversation[];
  currentConversation: Conversation | null;
  activeModel: LocalModel | null;
  modelSettings: ModelSettings;
  isLoading: boolean;
  error: string | null;
  userMessages: string[];
  connectionMode: ConnectionMode;
}

type ChatAction =
  | { type: 'SET_CONVERSATIONS'; payload: Conversation[] }
  | { type: 'CREATE_CONVERSATION'; payload: Conversation }
  | { type: 'SELECT_CONVERSATION'; payload: string }
  | { type: 'ADD_MESSAGE'; payload: Message }
  | { type: 'SET_ACTIVE_MODEL'; payload: LocalModel | null }
  | { type: 'UPDATE_MODEL_SETTINGS'; payload: Partial<ModelSettings> }
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_ERROR'; payload: string | null }
  | { type: 'SHOW_USER_MESSAGE'; payload: string }
  | { type: 'SET_CONNECTION_MODE'; payload: ConnectionMode }
  | { type: 'CLEAR_CONVERSATIONS' }
  | { type: 'UPDATE_MESSAGE'; payload: { messageId: string; patch: Partial<Message> } }
  | { type: 'UPDATE_CONVERSATION'; payload: { conversationId: string; patch: Partial<Conversation> } };

const defaultModelSettings: ModelSettings = {
  temperature: 0.7,
  topK: 40,
  topP: 0.95,
  minP: 0.05,
  xtcThreshold: 0.1,
  typicalP: 0.97,
  penaltyRepeat: 1.0,
  penaltyLastN: 64,
  nPredict: 2048,
  systemInstructions: 'أنت مساعد ذكي مفيد وودود.',
};

const ChatContext = createContext<{
  state: ChatState;
  selectModel: (model: LocalModel) => Promise<void>;
  sendMessage: (content: string, attachments?: Message['attachments'], onAttachmentProgress?: AttachmentProgressCallback) => Promise<void>;
  createNewConversation: () => string;
  selectConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  clearConversations: () => Promise<void>;
  updateModelSettings: (settings: Partial<ModelSettings>) => void;
  showUserMessage: (message: string) => void;
  setConnectionMode: (mode: ConnectionMode) => Promise<void>;
  updateMessage: (messageId: string, patch: Partial<Message>) => Promise<void>;
  regenerateResponse: (messageId: string) => Promise<void>;
  updateConversation: (conversationId: string, patch: Partial<Conversation>) => Promise<void>;
  renameConversation: (conversationId: string, title: string) => Promise<void>;
  toggleConversationPinned: (conversationId: string) => Promise<void>;
  toggleConversationFavorite: (conversationId: string) => Promise<void>;
} | null>(null);

function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'SET_CONVERSATIONS':
      return { ...state, conversations: action.payload };
    case 'CREATE_CONVERSATION':
      return {
        ...state,
        conversations: [...state.conversations, action.payload],
        currentConversation: action.payload,
      };
    case 'SELECT_CONVERSATION':
      return {
        ...state,
        currentConversation:
          state.conversations.find((conversation) => conversation.id === action.payload) || null,
      };
    case 'ADD_MESSAGE':
      if (!state.currentConversation) return state;
      const shouldNameConversation = action.payload.role === 'user'
        && (!state.currentConversation.messages.length || state.currentConversation.title.startsWith('محادثة جديدة'));
      const automaticTitle = action.payload.content.trim().replace(/\s+/g, ' ').slice(0, 56);
      const updatedConversation = {
        ...state.currentConversation,
        title: shouldNameConversation && automaticTitle ? automaticTitle : state.currentConversation.title,
        messages: [...state.currentConversation.messages, action.payload],
        updatedAt: Date.now(),
      };
      return {
        ...state,
        conversations: state.conversations.map((conversation) =>
          conversation.id === updatedConversation.id ? updatedConversation : conversation,
        ),
        currentConversation: updatedConversation,
      };
    case 'SET_ACTIVE_MODEL':
      return { ...state, activeModel: action.payload };
    case 'UPDATE_MODEL_SETTINGS':
      return {
        ...state,
        modelSettings: { ...state.modelSettings, ...action.payload },
      };
    case 'SET_LOADING':
      return { ...state, isLoading: action.payload };
    case 'SET_ERROR':
      return { ...state, error: action.payload };
    case 'SHOW_USER_MESSAGE':
      return { ...state, userMessages: [...state.userMessages, action.payload] };
    case 'SET_CONNECTION_MODE':
      return { ...state, connectionMode: action.payload };
    case 'CLEAR_CONVERSATIONS':
      return { ...state, conversations: [], currentConversation: null };
    case 'UPDATE_MESSAGE':
      if (!state.currentConversation) return state;
      return {
        ...state,
        currentConversation: {
          ...state.currentConversation,
          messages: state.currentConversation.messages.map((message) =>
            message.id === action.payload.messageId ? { ...message, ...action.payload.patch } : message,
          ),
          updatedAt: Date.now(),
        },
      };
    case 'UPDATE_CONVERSATION':
      return {
        ...state,
        conversations: state.conversations.map((conversation) =>
          conversation.id === action.payload.conversationId
            ? { ...conversation, ...action.payload.patch, updatedAt: Date.now() }
            : conversation,
        ),
        currentConversation:
          state.currentConversation?.id === action.payload.conversationId
            ? { ...state.currentConversation, ...action.payload.patch, updatedAt: Date.now() }
            : state.currentConversation,
      };
    default:
      return state;
  }
}

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(chatReducer, {
    conversations: [],
    currentConversation: null,
    activeModel: null,
    modelSettings: defaultModelSettings,
    isLoading: false,
    error: null,
    userMessages: [],
    connectionMode: 'auto',
  });

  useEffect(() => {
    void loadConversations();
    void loadModelSettings();
    void loadConnectionMode();
    void loadActiveModel();
  }, []);

  useEffect(() => {
    void AsyncStorage.getItem('gassar_save_history')
      .then((saveHistory) => {
        if (saveHistory === 'false') return;
        return AsyncStorage.setItem('conversations', JSON.stringify(state.conversations));
      })
      .catch((error) => {
        console.error('خطأ في حفظ المحادثات:', error);
      });
  }, [state.conversations]);

  const loadConversations = async () => {
    try {
      const saved = await AsyncStorage.getItem('conversations');
      if (saved) dispatch({ type: 'SET_CONVERSATIONS', payload: JSON.parse(saved) as Conversation[] });
    } catch (error) {
      console.error('خطأ في تحميل المحادثات:', error);
    }
  };

  const loadModelSettings = async () => {
    try {
      const saved = await AsyncStorage.getItem('modelSettings');
      if (saved) dispatch({ type: 'UPDATE_MODEL_SETTINGS', payload: JSON.parse(saved) as Partial<ModelSettings> });
    } catch (error) {
      console.error('خطأ في تحميل الإعدادات:', error);
    }
  };

  const loadActiveModel = async () => {
    try {
      const saved = await AsyncStorage.getItem('activeModel');
      if (saved) dispatch({ type: 'SET_ACTIVE_MODEL', payload: JSON.parse(saved) as LocalModel });
    } catch (error) {
      console.error('خطأ في تحميل النموذج النشط:', error);
    }
  };

  const loadConnectionMode = async () => {
    try {
      const saved = await AsyncStorage.getItem('connectionMode');
      const mode: ConnectionMode = saved === 'offline' ? 'offline' : saved === 'online' ? 'online' : 'auto';
      dispatch({ type: 'SET_CONNECTION_MODE', payload: mode });
      await geminiService.setOnlineStatus(mode !== 'offline');
    } catch (error) {
      console.error('خطأ في تحميل وضع الاتصال:', error);
    }
  };

  const setConnectionMode = useCallback(async (mode: ConnectionMode) => {
    dispatch({ type: 'SET_CONNECTION_MODE', payload: mode });
    await geminiService.setOnlineStatus(mode !== 'offline');
    await AsyncStorage.setItem('connectionMode', mode);
  }, []);

  const selectModel = useCallback(async (model: LocalModel) => {
    try {
      if (model.source === 'cloud' && model.provider && model.remoteModel) {
        dispatch({ type: 'SET_LOADING', payload: true });
        await geminiService.setOnlineStatus(true);
        dispatch({ type: 'SET_CONNECTION_MODE', payload: 'online' });
        dispatch({ type: 'SET_ACTIVE_MODEL', payload: model });
        dispatch({ type: 'SET_LOADING', payload: false });
        dispatch({ type: 'SET_ERROR', payload: null });
        await AsyncStorage.setItem('connectionMode', 'online');
        await AsyncStorage.setItem('activeModel', JSON.stringify(model));
        return;
      }
      dispatch({ type: 'SHOW_USER_MESSAGE', payload: 'هل تريد اختيار نموذج؟' });
      dispatch({ type: 'SET_LOADING', payload: true });
      dispatch({ type: 'SHOW_USER_MESSAGE', payload: 'تم تحميل النموذج بنجاح' });
      dispatch({ type: 'SHOW_USER_MESSAGE', payload: 'هل تريد تفعيل النموذج المحدد؟' });

      await localModelManager.activateModel(model.id);

      dispatch({ type: 'SHOW_USER_MESSAGE', payload: 'جاري تهيئة الشبكة العصبية للنموذج' });
      dispatch({ type: 'SHOW_USER_MESSAGE', payload: 'تم تفعيل النموذج بنجاح' });
      dispatch({ type: 'SET_ACTIVE_MODEL', payload: model });
      dispatch({ type: 'SET_LOADING', payload: false });
      dispatch({ type: 'SET_ERROR', payload: null });
      await AsyncStorage.setItem('activeModel', JSON.stringify(model));
    } catch (error) {
      dispatch({ type: 'SET_LOADING', payload: false });
      dispatch({ type: 'SET_ERROR', payload: `خطأ في تفعيل النموذج: ${String(error)}` });
      dispatch({ type: 'SHOW_USER_MESSAGE', payload: `خطأ في تفعيل النموذج: ${String(error)}` });
      throw error;
    }
  }, []);

  const sendMessage = useCallback(
    async (content: string, attachments: Message['attachments'] = [], onAttachmentProgress?: AttachmentProgressCallback) => {
      if (!state.currentConversation || !canSendMessage(state.connectionMode, !!state.activeModel)) {
        dispatch({ type: 'SET_ERROR', payload: 'يرجى اختيار محادثة ونموذج أولاً' });
        return;
      }

      try {
        const validatedAttachments = validateAttachments(attachments || []);
        const extractedText = await extractTextAttachments(validatedAttachments, onAttachmentProgress);
        const attachmentContext = buildAttachmentContext(validatedAttachments, extractedText);
        const modelPrompt = `${content}${attachmentContext}`;
        const inlineAttachments = state.connectionMode !== 'offline' && state.activeModel?.source === 'cloud'
          ? await prepareInlineAttachments(validatedAttachments, onAttachmentProgress)
          : [];
        dispatch({ type: 'SET_LOADING', payload: true });
        const userMessage: Message = {
          id: `msg_${Date.now()}`,
          role: 'user',
          content,
          timestamp: Date.now(),
          attachments: validatedAttachments.length > 0 ? validatedAttachments : undefined,
        };
        dispatch({ type: 'ADD_MESSAGE', payload: userMessage });

        const effectiveConnectionMode = state.connectionMode === 'auto'
          ? (state.activeModel?.source === 'cloud' ? 'online' : 'offline')
          : state.connectionMode;
        const response = effectiveConnectionMode === 'offline'
          ? await localModelManager.generateResponseWithModel(modelPrompt, {
              systemInstructions: state.modelSettings.systemInstructions,
              temperature: state.modelSettings.temperature,
              topK: state.modelSettings.topK,
              topP: state.modelSettings.topP,
              nPredict: state.modelSettings.nPredict,
              history: state.currentConversation.messages
                .filter((message) => message.content.trim().length > 0)
                .slice(-12)
                .map((message) => ({ role: message.role, content: message.content })),
            })
          : state.activeModel?.source === 'cloud' && state.activeModel.provider && state.activeModel.remoteModel
            ? await cloudModelService.generateResponse({
                provider: state.activeModel.provider,
                model: state.activeModel.remoteModel,
                userMessage: modelPrompt,
                systemPrompt: state.modelSettings.systemInstructions,
                history: state.currentConversation.messages.slice(-12).map((message) => ({ role: message.role, content: message.content })),
                temperature: state.modelSettings.temperature,
                topP: state.modelSettings.topP,
                maxOutputTokens: state.modelSettings.nPredict,
                attachments: inlineAttachments,
              })
            : (await geminiService.generateResponse(
                modelPrompt,
                state.activeModel?.name || 'gemini-pro',
                state.modelSettings.systemInstructions,
              )).text;

        const assistantMessage: Message = {
          id: `msg_${Date.now() + 1}`,
          role: 'assistant',
          content: response,
          timestamp: Date.now(),
          modelName: state.activeModel?.name || 'Gassar.AI',
        };
        dispatch({ type: 'ADD_MESSAGE', payload: assistantMessage });
        dispatch({ type: 'SET_LOADING', payload: false });
        dispatch({ type: 'SET_ERROR', payload: null });
        void saveConversations();
      } catch (error) {
        dispatch({ type: 'SET_LOADING', payload: false });
        dispatch({ type: 'SET_ERROR', payload: `خطأ في إرسال الرسالة: ${String(error)}` });
      }
    },
    [state.currentConversation, state.activeModel, state.connectionMode, state.modelSettings.systemInstructions],
  );

  const selectConversation = useCallback((id: string) => {
    dispatch({ type: 'SELECT_CONVERSATION', payload: id });
  }, []);

  const clearConversations = useCallback(async () => {
    dispatch({ type: 'CLEAR_CONVERSATIONS' });
    await AsyncStorage.removeItem('conversations');
    geminiService.clearConversationHistory();
  }, []);

  const createNewConversation = useCallback(() => {
    try {
      const newConversation: Conversation = {
        id: `conv_${Date.now()}`,
        title: `محادثة جديدة - ${new Date().toLocaleDateString('ar-SA')}`,
        messages: [],
        model: state.activeModel,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      dispatch({ type: 'CREATE_CONVERSATION', payload: newConversation });
      void saveConversations();
      return newConversation.id;
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: `خطأ في إنشاء محادثة جديدة: ${String(error)}` });
      return '';
    }
  }, [state.activeModel]);

  const deleteConversation = useCallback((id: string) => {
    try {
      const updated = state.conversations.filter((conversation) => conversation.id !== id);
      dispatch({ type: 'SET_CONVERSATIONS', payload: updated });
      if (state.currentConversation?.id === id) {
        dispatch({ type: 'SELECT_CONVERSATION', payload: updated[0]?.id || '' });
      }
      void saveConversations();
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: `خطأ في حذف المحادثة: ${String(error)}` });
    }
  }, [state.conversations, state.currentConversation]);

  const updateModelSettings = useCallback(
    (settings: Partial<ModelSettings>) => {
      try {
        dispatch({ type: 'UPDATE_MODEL_SETTINGS', payload: settings });
        void AsyncStorage.setItem('modelSettings', JSON.stringify({ ...state.modelSettings, ...settings }));
        void geminiService.updateModelSettings(settings);
      } catch (error) {
        dispatch({ type: 'SET_ERROR', payload: `خطأ في تحديث الإعدادات: ${String(error)}` });
      }
    },
    [state.modelSettings],
  );

  const showUserMessage = useCallback((message: string) => {
    dispatch({ type: 'SHOW_USER_MESSAGE', payload: message });
  }, []);

  const updateMessage = useCallback(async (messageId: string, patch: Partial<Message>) => {
    dispatch({ type: 'UPDATE_MESSAGE', payload: { messageId, patch } });
    const conversation = state.currentConversation;
    if (!conversation) return;
    const updatedMessages = conversation.messages.map((message) =>
      message.id === messageId ? { ...message, ...patch } : message,
    );
    await AsyncStorage.setItem(
      'conversations',
      JSON.stringify(state.conversations.map((item) =>
        item.id === conversation.id ? { ...item, messages: updatedMessages, updatedAt: Date.now() } : item,
      )),
    );
  }, [state.currentConversation, state.conversations]);

  const updateConversation = useCallback(async (conversationId: string, patch: Partial<Conversation>) => {
    dispatch({ type: 'UPDATE_CONVERSATION', payload: { conversationId, patch } });
    const updated = state.conversations.map((conversation) =>
      conversation.id === conversationId ? { ...conversation, ...patch, updatedAt: Date.now() } : conversation,
    );
    await AsyncStorage.setItem('conversations', JSON.stringify(updated));
  }, [state.conversations]);

  const renameConversation = useCallback(async (conversationId: string, title: string) => {
    const cleanTitle = title.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (cleanTitle) await updateConversation(conversationId, { title: cleanTitle });
  }, [updateConversation]);

  const toggleConversationPinned = useCallback(async (conversationId: string) => {
    const conversation = state.conversations.find((item) => item.id === conversationId);
    if (conversation) await updateConversation(conversationId, { pinned: !conversation.pinned });
  }, [state.conversations, updateConversation]);

  const toggleConversationFavorite = useCallback(async (conversationId: string) => {
    const conversation = state.conversations.find((item) => item.id === conversationId);
    if (conversation) await updateConversation(conversationId, { favorite: !conversation.favorite });
  }, [state.conversations, updateConversation]);

  const regenerateResponse = useCallback(async (messageId: string) => {
    const conversation = state.currentConversation;
    const assistant = conversation?.messages.find((message) => message.id === messageId);
    if (!conversation || !assistant || assistant.role !== 'assistant') return;
    const assistantIndex = conversation.messages.findIndex((message) => message.id === messageId);
    const userMessage = [...conversation.messages.slice(0, assistantIndex)].reverse().find((message) => message.role === 'user');
    if (!userMessage) return;
    dispatch({ type: 'SET_LOADING', payload: true });
    try {
      const response = state.connectionMode === 'offline'
        ? await localModelManager.generateResponseWithModel(userMessage.content, {
            systemInstructions: state.modelSettings.systemInstructions,
            temperature: state.modelSettings.temperature,
            topK: state.modelSettings.topK,
            topP: state.modelSettings.topP,
            nPredict: state.modelSettings.nPredict,
            history: conversation.messages.slice(0, assistantIndex - 1).slice(-12).map((message) => ({ role: message.role, content: message.content })),
          })
        : state.activeModel?.source === 'cloud' && state.activeModel.provider && state.activeModel.remoteModel
          ? await cloudModelService.generateResponse({
              provider: state.activeModel.provider,
              model: state.activeModel.remoteModel,
              userMessage: userMessage.content,
              systemPrompt: state.modelSettings.systemInstructions,
              history: conversation.messages.slice(0, assistantIndex).slice(-12).map((message) => ({ role: message.role, content: message.content })),
              temperature: state.modelSettings.temperature,
              topP: state.modelSettings.topP,
              maxOutputTokens: state.modelSettings.nPredict,
            })
          : (await geminiService.generateResponse(userMessage.content, state.activeModel?.name || 'gemini-pro', state.modelSettings.systemInstructions)).text;
      const versions = [...(assistant.versions ?? [assistant.content]), response];
      await updateMessage(messageId, {
        content: response,
        versions,
        activeVersion: versions.length - 1,
        feedback: null,
        modelName: state.activeModel?.name || assistant.modelName || 'Gassar.AI',
      });
    } finally {
      dispatch({ type: 'SET_LOADING', payload: false });
    }
  }, [state.currentConversation, state.connectionMode, state.modelSettings, state.activeModel, updateMessage]);

  const saveConversations = async () => {
    try {
      await AsyncStorage.setItem('conversations', JSON.stringify(state.conversations));
    } catch (error) {
      console.error('خطأ في حفظ المحادثات:', error);
    }
  };

  return (
    <ChatContext.Provider
      value={{
        state,
        selectModel,
        sendMessage,
        createNewConversation,
        selectConversation,
        deleteConversation,
        clearConversations,
        updateModelSettings,
        showUserMessage,
        setConnectionMode,
        updateMessage,
        regenerateResponse,
        updateConversation,
        renameConversation,
        toggleConversationPinned,
        toggleConversationFavorite,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
}

export function useChatContext() {
  const context = useContext(ChatContext);
  if (!context) throw new Error('useChatContext يجب أن يكون مستخدماً داخل ChatProvider');
  return context;
}

export const AppProvider = ChatProvider;
