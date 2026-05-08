import React, { createContext, useContext, useReducer, useCallback, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { localModelManager, LocalModel } from './local-model-manager';

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  attachments?: Array<{ type: string; data: string }>;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  model: LocalModel | null;
  createdAt: number;
  updatedAt: number;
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
  | { type: 'CLEAR_CONVERSATIONS' };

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
  sendMessage: (content: string) => Promise<void>;
  createNewConversation: () => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  updateModelSettings: (settings: Partial<ModelSettings>) => Promise<void>;
  showUserMessage: (message: string) => void;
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
          state.conversations.find((c) => c.id === action.payload) || null,
      };
    case 'ADD_MESSAGE':
      if (!state.currentConversation) return state;
      return {
        ...state,
        currentConversation: {
          ...state.currentConversation,
          messages: [...state.currentConversation.messages, action.payload],
          updatedAt: Date.now(),
        },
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
    case 'CLEAR_CONVERSATIONS':
      return {
        ...state,
        conversations: [],
        currentConversation: null,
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
  });

  // تحميل المحادثات المحفوظة
  useEffect(() => {
    loadConversations();
    loadModelSettings();
  }, []);

  const loadConversations = async () => {
    try {
      const saved = await AsyncStorage.getItem('conversations');
      if (saved) {
        const conversations = JSON.parse(saved);
        dispatch({ type: 'SET_CONVERSATIONS', payload: conversations });
      }
    } catch (error) {
      console.error('خطأ في تحميل المحادثات:', error);
    }
  };

  const loadModelSettings = async () => {
    try {
      const saved = await AsyncStorage.getItem('modelSettings');
      if (saved) {
        const settings = JSON.parse(saved);
        dispatch({ type: 'UPDATE_MODEL_SETTINGS', payload: settings });
      }
    } catch (error) {
      console.error('خطأ في تحميل إعدادات النموذج:', error);
    }
  };

  const selectModel = useCallback(
    async (model: LocalModel) => {
      try {
        // رسالة 1: هل تريد اختيار نموذج؟
        dispatch({
          type: 'SHOW_USER_MESSAGE',
          payload: 'هل تريد اختيار نموذج؟',
        });

        dispatch({ type: 'SET_LOADING', payload: true });

        // رسالة 2: تم تحميل النموذج بنجاح
        dispatch({
          type: 'SHOW_USER_MESSAGE',
          payload: 'تم تحميل النموذج بنجاح',
        });

        // رسالة 3: هل تريد تفعيل النموذج المحدد؟
        dispatch({
          type: 'SHOW_USER_MESSAGE',
          payload: 'هل تريد تفعيل النموذج المحدد؟',
        });

        // تفعيل النموذج
        await localModelManager.activateModel(model.id);

        // رسالة 4: جاري تهيئة الشبكة العصبية للنموذج
        dispatch({
          type: 'SHOW_USER_MESSAGE',
          payload: 'جاري تهيئة الشبكة العصبية للنموذج',
        });

        // انتظار قليل لمحاكاة التهيئة
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // رسالة 5: تم تفعيل النموذج بنجاح
        dispatch({
          type: 'SHOW_USER_MESSAGE',
          payload: 'تم تفعيل النموذج بنجاح',
        });

        dispatch({ type: 'SET_ACTIVE_MODEL', payload: model });
        dispatch({ type: 'SET_LOADING', payload: false });
        dispatch({ type: 'SET_ERROR', payload: null });

        // حفظ النموذج النشط
        await AsyncStorage.setItem('activeModel', JSON.stringify(model));
      } catch (error) {
        dispatch({ type: 'SET_LOADING', payload: false });
        dispatch({
          type: 'SET_ERROR',
          payload: `خطأ في تفعيل النموذج: ${String(error)}`,
        });
        dispatch({
          type: 'SHOW_USER_MESSAGE',
          payload: `خطأ في تفعيل النموذج: ${String(error)}`,
        });
      }
    },
    []
  );

  const sendMessage = useCallback(
    async (content: string) => {
      if (!state.currentConversation || !state.activeModel) {
        dispatch({
          type: 'SET_ERROR',
          payload: 'يرجى اختيار محادثة ونموذج أولاً',
        });
        return;
      }

      try {
        dispatch({ type: 'SET_LOADING', payload: true });

        // إضافة رسالة المستخدم
        const userMessage: Message = {
          id: `msg_${Date.now()}`,
          role: 'user',
          content,
          timestamp: Date.now(),
        };

        dispatch({ type: 'ADD_MESSAGE', payload: userMessage });

        // معالجة الرسالة باستخدام النموذج المحلي
        const response = await localModelManager.generateResponseWithModel(content);

        // إضافة رد المساعد
        const assistantMessage: Message = {
          id: `msg_${Date.now() + 1}`,
          role: 'assistant',
          content: response,
          timestamp: Date.now(),
        };

        dispatch({ type: 'ADD_MESSAGE', payload: assistantMessage });
        dispatch({ type: 'SET_LOADING', payload: false });
        dispatch({ type: 'SET_ERROR', payload: null });

        // حفظ المحادثة
        await saveConversations();
      } catch (error) {
        dispatch({ type: 'SET_LOADING', payload: false });
        dispatch({
          type: 'SET_ERROR',
          payload: `خطأ في إرسال الرسالة: ${String(error)}`,
        });
      }
    },
    [state.currentConversation, state.activeModel]
  );

  const createNewConversation = useCallback(async () => {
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
      await saveConversations();
    } catch (error) {
      dispatch({
        type: 'SET_ERROR',
        payload: `خطأ في إنشاء محادثة جديدة: ${String(error)}`,
      });
    }
  }, [state.activeModel]);

  const deleteConversation = useCallback(async (id: string) => {
    try {
      const updated = state.conversations.filter((c) => c.id !== id);
      dispatch({ type: 'SET_CONVERSATIONS', payload: updated });
      if (state.currentConversation?.id === id) {
        dispatch({ type: 'SELECT_CONVERSATION', payload: updated[0]?.id || '' });
      }
      await saveConversations();
    } catch (error) {
      dispatch({
        type: 'SET_ERROR',
        payload: `خطأ في حذف المحادثة: ${String(error)}`,
      });
    }
  }, [state.conversations, state.currentConversation]);

  const updateModelSettings = useCallback(
    async (settings: Partial<ModelSettings>) => {
      try {
        dispatch({ type: 'UPDATE_MODEL_SETTINGS', payload: settings });
        await AsyncStorage.setItem(
          'modelSettings',
          JSON.stringify({ ...state.modelSettings, ...settings })
        );
      } catch (error) {
        dispatch({
          type: 'SET_ERROR',
          payload: `خطأ في تحديث الإعدادات: ${String(error)}`,
        });
      }
    },
    [state.modelSettings]
  );

  const showUserMessage = useCallback((message: string) => {
    dispatch({ type: 'SHOW_USER_MESSAGE', payload: message });
  }, []);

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
        deleteConversation,
        updateModelSettings,
        showUserMessage,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
}

export function useChatContext() {
  const context = useContext(ChatContext);
  if (!context) {
    throw new Error('useChatContext يجب أن يكون مستخدماً داخل ChatProvider');
  }
  return context;
}

// Alias for compatibility
export const AppProvider = ChatProvider;
