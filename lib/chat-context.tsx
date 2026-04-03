import React, { createContext, useContext, useReducer, useEffect, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  isLoading?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
  modelId?: string;
}

export interface ModelSettings {
  systemInstructions: string;
  temperature: number;
  topK: number;
  topP: number;
  minP: number;
  xtcThreshold: number;
  typicalP: number;
  penaltyRepeat: number;
  penaltyLastN: number;
  nPredict: number;
}

export interface AIModel {
  id: string;
  name: string;
  description: string;
  type: 'language' | 'multimodal' | 'embedding' | 'image';
  size?: string;
  status: 'installed' | 'cloud' | 'available';
  filePath?: string;
  downloadUrl?: string;
  isActive?: boolean;
  settings?: ModelSettings;
}

export type ConnectionMode = 'offline' | 'online' | 'auto';
export type AppTheme = 'light' | 'dark' | 'system';

interface AppState {
  conversations: Conversation[];
  activeConversationId: string | null;
  models: AIModel[];
  activeModelId: string | null;
  connectionMode: ConnectionMode;
  theme: AppTheme;
  userName: string;
  isTyping: boolean;
  isSidebarOpen: boolean;
}

type AppAction =
  | { type: 'SET_CONVERSATIONS'; payload: Conversation[] }
  | { type: 'ADD_CONVERSATION'; payload: Conversation }
  | { type: 'UPDATE_CONVERSATION'; payload: Conversation }
  | { type: 'DELETE_CONVERSATION'; payload: string }
  | { type: 'SET_ACTIVE_CONVERSATION'; payload: string | null }
  | { type: 'ADD_MESSAGE'; payload: { conversationId: string; message: Message } }
  | { type: 'UPDATE_MESSAGE'; payload: { conversationId: string; message: Message } }
  | { type: 'SET_MODELS'; payload: AIModel[] }
  | { type: 'SET_ACTIVE_MODEL'; payload: string | null }
  | { type: 'SET_CONNECTION_MODE'; payload: ConnectionMode }
  | { type: 'SET_THEME'; payload: AppTheme }
  | { type: 'SET_USER_NAME'; payload: string }
  | { type: 'SET_TYPING'; payload: boolean }
  | { type: 'TOGGLE_SIDEBAR' }
  | { type: 'SET_SIDEBAR'; payload: boolean };

const defaultModels: AIModel[] = [
  {
    id: 'gemini-pro-cloud',
    name: 'Gemini 2.0 Flash',
    description: 'نموذج سريع ومتعدد الوسائط من Google',
    type: 'multimodal',
    status: 'cloud',
    isActive: false,
  },
  {
    id: 'gemini-nano-local',
    name: 'Gemini Nano (محلي)',
    description: 'نموذج خفيف يعمل على الجهاز',
    type: 'language',
    size: '1.8 GB',
    status: 'available',
    downloadUrl: 'https://ai.google.dev/edge/gemma',
    isActive: false,
  },
  {
    id: 'gemma-2b',
    name: 'Gemma 2B',
    description: 'نموذج لغوي خفيف من Google',
    type: 'language',
    size: '1.4 GB',
    status: 'available',
    downloadUrl: 'https://ai.google.dev/gemma',
    isActive: false,
  },
  {
    id: 'gemma-7b',
    name: 'Gemma 7B',
    description: 'نموذج لغوي متوسط من Google',
    type: 'language',
    size: '3.8 GB',
    status: 'available',
    downloadUrl: 'https://ai.google.dev/gemma',
    isActive: false,
  },
  {
    id: 'text-embedding-004',
    name: 'Text Embedding 004',
    description: 'نموذج تضمين النصوص',
    type: 'embedding',
    status: 'cloud',
    isActive: false,
  },
  {
    id: 'imagen-3',
    name: 'Imagen 3',
    description: 'نموذج توليد الصور من Google',
    type: 'image',
    status: 'cloud',
    isActive: false,
  },
];

const initialState: AppState = {
  conversations: [],
  activeConversationId: null,
  models: defaultModels,
  activeModelId: 'gemini-pro-cloud',
  connectionMode: 'auto',
  theme: 'system',
  userName: 'المستخدم',
  isTyping: false,
  isSidebarOpen: false,
};

function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_CONVERSATIONS':
      return { ...state, conversations: action.payload };
    case 'ADD_CONVERSATION':
      return { ...state, conversations: [action.payload, ...state.conversations] };
    case 'UPDATE_CONVERSATION':
      return {
        ...state,
        conversations: state.conversations.map(c =>
          c.id === action.payload.id ? action.payload : c
        ),
      };
    case 'DELETE_CONVERSATION':
      return {
        ...state,
        conversations: state.conversations.filter(c => c.id !== action.payload),
        activeConversationId:
          state.activeConversationId === action.payload ? null : state.activeConversationId,
      };
    case 'SET_ACTIVE_CONVERSATION':
      return { ...state, activeConversationId: action.payload };
    case 'ADD_MESSAGE': {
      const conv = state.conversations.find(c => c.id === action.payload.conversationId);
      if (!conv) return state;
      const updated = {
        ...conv,
        messages: [...conv.messages, action.payload.message],
        updatedAt: Date.now(),
        title: conv.messages.length === 0 ? action.payload.message.content.slice(0, 40) : conv.title,
      };
      return {
        ...state,
        conversations: state.conversations.map(c =>
          c.id === action.payload.conversationId ? updated : c
        ),
      };
    }
    case 'UPDATE_MESSAGE': {
      const conv = state.conversations.find(c => c.id === action.payload.conversationId);
      if (!conv) return state;
      const updated = {
        ...conv,
        messages: conv.messages.map(m =>
          m.id === action.payload.message.id ? action.payload.message : m
        ),
        updatedAt: Date.now(),
      };
      return {
        ...state,
        conversations: state.conversations.map(c =>
          c.id === action.payload.conversationId ? updated : c
        ),
      };
    }
    case 'SET_MODELS':
      return { ...state, models: action.payload };
    case 'SET_ACTIVE_MODEL':
      return { ...state, activeModelId: action.payload };
    case 'SET_CONNECTION_MODE':
      return { ...state, connectionMode: action.payload };
    case 'SET_THEME':
      return { ...state, theme: action.payload };
    case 'SET_USER_NAME':
      return { ...state, userName: action.payload };
    case 'SET_TYPING':
      return { ...state, isTyping: action.payload };
    case 'TOGGLE_SIDEBAR':
      return { ...state, isSidebarOpen: !state.isSidebarOpen };
    case 'SET_SIDEBAR':
      return { ...state, isSidebarOpen: action.payload };
    default:
      return state;
  }
}

interface AppContextType {
  state: AppState;
  dispatch: React.Dispatch<AppAction>;
  createNewConversation: () => string;
  sendMessage: (conversationId: string, content: string) => Promise<void>;
  deleteConversation: (id: string) => void;
  getActiveConversation: () => Conversation | null;
}

const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(appReducer, initialState);

  // Load persisted data
  useEffect(() => {
    const loadData = async () => {
      try {
        const [convsData, settingsData] = await Promise.all([
          AsyncStorage.getItem('gassar_conversations'),
          AsyncStorage.getItem('gassar_settings'),
        ]);
        if (convsData) {
          dispatch({ type: 'SET_CONVERSATIONS', payload: JSON.parse(convsData) });
        }
        if (settingsData) {
          const settings = JSON.parse(settingsData);
          if (settings.connectionMode) dispatch({ type: 'SET_CONNECTION_MODE', payload: settings.connectionMode });
          if (settings.theme) dispatch({ type: 'SET_THEME', payload: settings.theme });
          if (settings.userName) dispatch({ type: 'SET_USER_NAME', payload: settings.userName });
          if (settings.activeModelId) dispatch({ type: 'SET_ACTIVE_MODEL', payload: settings.activeModelId });
        }
      } catch (e) {
        console.error('Error loading data:', e);
      }
    };
    loadData();
  }, []);

  // Persist conversations
  useEffect(() => {
    AsyncStorage.setItem('gassar_conversations', JSON.stringify(state.conversations)).catch(console.error);
  }, [state.conversations]);

  // Persist settings
  useEffect(() => {
    const settings = {
      connectionMode: state.connectionMode,
      theme: state.theme,
      userName: state.userName,
      activeModelId: state.activeModelId,
    };
    AsyncStorage.setItem('gassar_settings', JSON.stringify(settings)).catch(console.error);
  }, [state.connectionMode, state.theme, state.userName, state.activeModelId]);

  const createNewConversation = useCallback((): string => {
    const id = `conv_${Date.now()}`;
    const newConv: Conversation = {
      id,
      title: 'محادثة جديدة',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    dispatch({ type: 'ADD_CONVERSATION', payload: newConv });
    dispatch({ type: 'SET_ACTIVE_CONVERSATION', payload: id });
    return id;
  }, []);

  const generateAIResponse = useCallback(async (messages: Message[], modelId: string | null): Promise<string> => {
    // Simulate AI response for offline mode
    const lastMessage = messages[messages.length - 1];
    const userText = lastMessage?.content || '';
    
    // Simple offline responses
    const offlineResponses: Record<string, string> = {
      'مرحبا': 'مرحباً! أنا Gassar.AI، مساعدك الذكي. كيف يمكنني مساعدتك اليوم؟',
      'كيف حالك': 'أنا بخير، شكراً لسؤالك! أنا هنا لمساعدتك في أي شيء تحتاجه.',
      'ما اسمك': 'اسمي Gassar.AI، مساعد ذكاء اصطناعي متطور يعمل محلياً وعبر الإنترنت.',
      'مساعدة': 'يمكنني مساعدتك في: الإجابة على الأسئلة، كتابة النصوص، تحليل المعلومات، والمزيد!',
    };

    // Check for keyword matches
    for (const [key, response] of Object.entries(offlineResponses)) {
      if (userText.includes(key)) {
        await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 1000));
        return response;
      }
    }

    // Default response
    await new Promise(resolve => setTimeout(resolve, 1500 + Math.random() * 1500));
    
    const defaultResponses = [
      `شكراً على رسالتك! لقد استلمت: "${userText.slice(0, 50)}${userText.length > 50 ? '...' : ''}"\n\nأنا Gassar.AI، مساعد ذكاء اصطناعي يعمل محلياً. في الوضع الأوفلاين، تكون قدراتي محدودة. لتجربة أفضل، قم بتفعيل الوضع الأونلاين أو تحميل نموذج محلي متقدم.`,
      `فهمت سؤالك حول: "${userText.slice(0, 40)}${userText.length > 40 ? '...' : ''}"\n\nللحصول على إجابات أكثر دقة وتفصيلاً، يُنصح بتفعيل الاتصال بالإنترنت أو تحميل أحد النماذج المتقدمة من قسم النماذج في الإعدادات.`,
      `تلقيت رسالتك! أنا أعمل حالياً في الوضع المحلي. يمكنني المساعدة في المهام الأساسية.\n\nللحصول على قدرات متقدمة مثل: تحليل الصور، الترجمة المتقدمة، وكتابة الأكواد، يُرجى تفعيل الوضع الأونلاين.`,
    ];
    
    return defaultResponses[Math.floor(Math.random() * defaultResponses.length)];
  }, []);

  const sendMessage = useCallback(async (conversationId: string, content: string) => {
    const userMessage: Message = {
      id: `msg_${Date.now()}`,
      role: 'user',
      content,
      timestamp: Date.now(),
    };

    dispatch({ type: 'ADD_MESSAGE', payload: { conversationId, message: userMessage } });
    dispatch({ type: 'SET_TYPING', payload: true });

    const loadingMessage: Message = {
      id: `msg_loading_${Date.now()}`,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      isLoading: true,
    };

    dispatch({ type: 'ADD_MESSAGE', payload: { conversationId, message: loadingMessage } });

    try {
      const conv = state.conversations.find(c => c.id === conversationId);
      const messages = conv ? [...conv.messages, userMessage] : [userMessage];
      
      const response = await generateAIResponse(messages, state.activeModelId);

      const aiMessage: Message = {
        id: loadingMessage.id,
        role: 'assistant',
        content: response,
        timestamp: Date.now(),
        isLoading: false,
      };

      dispatch({ type: 'UPDATE_MESSAGE', payload: { conversationId, message: aiMessage } });
    } catch (error) {
      const errorMessage: Message = {
        id: loadingMessage.id,
        role: 'assistant',
        content: 'عذراً، حدث خطأ أثناء معالجة طلبك. يرجى المحاولة مرة أخرى.',
        timestamp: Date.now(),
        isLoading: false,
      };
      dispatch({ type: 'UPDATE_MESSAGE', payload: { conversationId, message: errorMessage } });
    } finally {
      dispatch({ type: 'SET_TYPING', payload: false });
    }
  }, [state.conversations, state.activeModelId, generateAIResponse]);

  const deleteConversation = useCallback((id: string) => {
    dispatch({ type: 'DELETE_CONVERSATION', payload: id });
  }, []);

  const getActiveConversation = useCallback((): Conversation | null => {
    if (!state.activeConversationId) return null;
    return state.conversations.find(c => c.id === state.activeConversationId) || null;
  }, [state.conversations, state.activeConversationId]);

  return (
    <AppContext.Provider value={{
      state,
      dispatch,
      createNewConversation,
      sendMessage,
      deleteConversation,
      getActiveConversation,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within AppProvider');
  return context;
}
