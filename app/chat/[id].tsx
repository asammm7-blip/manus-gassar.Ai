import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Animated,
  FlatList,
  Alert,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Share,
  Modal,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenContainer } from '@/components/screen-container';
import { useColors } from '@/hooks/use-colors';
import { useChatContext } from '@/lib/chat-context';
import { ModelDropdown } from '@/components/model-dropdown';
import { ConnectionModeDropdown } from '@/components/connection-mode-dropdown';
import { MediaMenu } from '@/components/media-menu';
import { ModelLoadingModal } from '@/components/model-loading-modal';
import { AttachmentPreview } from '@/components/attachment-preview';
import { localModelManager, LocalModel, type ModelLoadingState } from '@/lib/local-model-manager';
import { canSendMessage } from '@/src/chat/connection-mode';
import { AssistantMessageActions } from '@/components/assistant-message-actions';
import { UserMessageActions } from '@/components/user-message-actions';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useAppSettings } from '@/lib/app-settings-context';
import { openSpeechRecognitionSettings } from '@/lib/android-speech-settings';
import type { AttachmentProgressCallback, ChatAttachmentType } from '@/lib/attachment-service';
import { getChatDraft, removeChatDraft } from '@/lib/chat-drafts';
import { ReasoningCodeBlock } from '@/components/processing-bubbles';
import { stopSpeaking } from '@/lib/tts-service';
import * as Network from 'expo-network';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resolveSpeechRoute } from '@/src/audio/mode-capability-resolver';
import { checkLocalSpeechRecognition, getPreferredArabicRecognitionLocale } from '@/lib/speech-engine-service';
import type { Message } from '@/src/chat/chat-data';
import { MarkdownMessage } from '@/components/markdown-message';
import { shareConversationFile, type ConversationExportFormat } from '@/lib/conversation-export-service';
import { appendTranscript, normalizeArabicTranscript, selectBestTranscript } from '@/lib/voice/speech-result';
import { AsyncSessionGuard } from '@/lib/async-session-guard';

export default function ChatScreen() {
  const colors = useColors();
  const isDark = colors.background === '#0D0D1A';
  const { fontScaleFactor, fontFamilyValue } = useAppSettings();
  const { state, sendMessage, selectModel, setConnectionMode, selectConversation, updateMessage, regenerateResponse, retryMessage, editUserMessage, cancelGeneration, restoreBranch, createNewConversation, deleteConversation, renameConversation, toggleConversationPinned, toggleConversationFavorite, toggleConversationArchived } = useChatContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [inputText, setInputText] = useState('');
  const [showModelSelector, setShowModelSelector] = useState(false);
  const [showConnectionDropdown, setShowConnectionDropdown] = useState(false);
  const [attachments, setAttachments] = useState<{ type: ChatAttachmentType; data: any; name?: string }[]>([]);
  const [isMediaMenuOpen, setIsMediaMenuOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [speechInterimText, setSpeechInterimText] = useState('');
  const [showConversationMenu, setShowConversationMenu] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showRenameDialog, setShowRenameDialog] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [attachmentProgress, setAttachmentProgress] = useState<{ current: number; total: number; name: string; stage: 'reading' | 'ready' | 'skipped' | 'cancelled' } | null>(null);
  const [thinkingEnabled, setThinkingEnabled] = useState(false);
  const [webEnabled, setWebEnabled] = useState(false);
  const [showScrollToLatest, setShowScrollToLatest] = useState(false);
  const [inputAreaHeight, setInputAreaHeight] = useState(128);
  const [isAutoSendingDraft, setIsAutoSendingDraft] = useState(false);
  const [modelLoadingState, setModelLoadingState] = useState<ModelLoadingState>(() => localModelManager.getState());
  const [cloudActivation, setCloudActivation] = useState<{ model: LocalModel; progress: number; message: string } | null>(null);
  const [sttDirectSend, setSttDirectSend] = useState(false);
  const [transitionMessageId, setTransitionMessageId] = useState<string | null>(null);
  const transitionMessageOpacity = useRef(new Animated.Value(0)).current;
  const transitionMessageTranslateY = useRef(new Animated.Value(24)).current;
  const speechSessionRef = useRef(false);
  const speechGuardRef = useRef(new AsyncSessionGuard());
  const speechBaseTextRef = useRef('');
  const speechDirectSentRef = useRef(false);
  const scrollViewRef = useRef<FlatList<Message>>(null);
  const shouldStickToBottomRef = useRef(true);
  const inputRef = useRef<TextInput>(null);
  const loadedDraftRef = useRef<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [showBranches, setShowBranches] = useState(false);
  const params = useLocalSearchParams<{ id: string; draftId?: string }>();
  const conversationId = Array.isArray(params.id) ? params.id[0] : params.id;
  const routeLoading = state.pending?.conversationId === conversationId || state.phase === 'stopping';
  const thinkingSupported = Boolean(state.activeModel?.capabilities?.thinking);
  const screenOwner = useRef({ conversationId, namespace: state.namespace });
  screenOwner.current = { conversationId, namespace: state.namespace };
  const notifyFailure = () => Alert.alert('خطأ', 'تعذر إكمال العملية أو حفظها؛ أعد المحاولة.');
  useEffect(() => {
    let cancelled = false;
    try {
      void AsyncStorage.getItem('gassar_stt_direct_send').then((value) => {
        if (!cancelled) setSttDirectSend(value === 'true');
      }).catch(() => undefined);
    } catch {
      // Vitest's native-module shim has no window; Android AsyncStorage does not take this path.
    }
    return () => { cancelled = true; };
  }, []);
  const sendRecognizedText = async (text: string) => {
    if (!text.trim() || state.connectionMode === 'offline' && !state.activeModel) {
      if (state.connectionMode === 'offline' && !state.activeModel) {
        Alert.alert('تنبيه', 'يرجى اختيار نموذج أولاً');
        setShowModelSelector(true);
      }
      return;
    }
    try {
      const result = await sendMessage(text, [], undefined, { thinking: thinkingEnabled && thinkingSupported, web: webEnabled });
      if (result.accepted) setInputText('');
      else Alert.alert('لم يتم الإرسال', result.reason);
    } catch (error) {
      Alert.alert('خطأ', `فشل إرسال النص المفرغ: ${String(error)}`);
    }
  };
  const runGenerationAction = async (action: () => ReturnType<typeof retryMessage>) => {
    try { const result = await action(); if (result.status !== 'complete') Alert.alert('لم يكتمل الطلب', result.reason); }
    catch { notifyFailure(); }
  };
  const renameIdRef = useRef<string | null>(null);

  useSpeechRecognitionEvent('start', () => setIsListening(true));
  useSpeechRecognitionEvent('end', () => {
    setIsListening(false);
    setSpeechInterimText('');
    speechSessionRef.current = false;
  });
  useSpeechRecognitionEvent('result', (event) => {
    const transcript = normalizeArabicTranscript(selectBestTranscript(event));
    if (!transcript) return;
    const combined = appendTranscript(speechBaseTextRef.current, transcript);
    if (event.isFinal) {
      setInputText(combined);
      setSpeechInterimText('');
      if (sttDirectSend && !speechDirectSentRef.current) {
        speechDirectSentRef.current = true;
        void sendRecognizedText(combined);
      }
    } else {
      setSpeechInterimText(transcript);
    }
  });
  useSpeechRecognitionEvent('error', (event) => {
    speechSessionRef.current = false;
    setIsListening(false);
    setSpeechInterimText('');
    speechDirectSentRef.current = false;
    setInputText(speechBaseTextRef.current);
    if (event.error !== 'no-speech' && event.error !== 'aborted' && event.error !== 'speech-timeout') {
      Alert.alert(
        'التعرف الصوتي المحلي غير جاهز',
        event.message || 'ثبّت حزمة التعرف العربية المحلية من إعدادات Google Speech ثم أعد المحاولة.',
        [
          { text: 'إلغاء', style: 'cancel' },
          { text: 'إعدادات محرك الكلام', onPress: () => void openSpeechRecognitionSettings() },
        ],
      );
    }
  });

  useEffect(() => () => {
    speechGuardRef.current.dispose();
    if (Platform.OS !== 'web' && speechSessionRef.current) ExpoSpeechRecognitionModule.abort();
  }, []);

  useEffect(() => {
    speechGuardRef.current.invalidate();
    if (Platform.OS !== 'web' && speechSessionRef.current) ExpoSpeechRecognitionModule.abort();
    speechSessionRef.current = false;
    setIsListening(false);
    setSpeechInterimText('');
    loadedDraftRef.current = null; setInputText(''); setAttachments([]); setEditingMessageId(null);
  }, [conversationId, state.namespace]);

  useEffect(() => {
    let cancelled = false;
    void AsyncStorage.getItem('gassar_thinking_default').then((value) => {
      if (!cancelled) setThinkingEnabled(value === 'true' && thinkingSupported);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [thinkingSupported]);

  useEffect(() => localModelManager.subscribe(setModelLoadingState), []);

  useEffect(() => () => { void stopSpeaking(); }, [conversationId, state.namespace]);

  useEffect(() => {
    if (conversationId && state.hydrated) selectConversation(conversationId);
  }, [conversationId, selectConversation, state.namespace, state.hydrated]);

  useEffect(() => {
    if (!params.draftId || loadedDraftRef.current === params.draftId || !conversationId) return;
    if (state.currentConversation?.id !== conversationId) return;
    const draft = getChatDraft(params.draftId);
    if (!draft) return;
    loadedDraftRef.current = params.draftId;
    setIsAutoSendingDraft(true);
    let cancelled = false;
    const owner = screenOwner.current;
    const isCurrent = () => !cancelled
      && screenOwner.current.conversationId === owner.conversationId
      && screenOwner.current.namespace === owner.namespace;

    const sendDraftAutomatically = async () => {
      try {
        const result = await sendMessage(draft.content, draft.attachments, (progress) => {
          if (isCurrent()) setAttachmentProgress(progress);
        }, { thinking: thinkingEnabled && thinkingSupported, web: webEnabled });
        if (!isCurrent()) return;
        if (result.accepted) {
          setTransitionMessageId(result.userMessageId ?? null);
          setInputText('');
          setAttachments([]);
          removeChatDraft(params.draftId!);
          setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
        } else {
          // Keep the transferred content available for a manual retry.
          setInputText(draft.content);
          setAttachments(draft.attachments);
          Alert.alert('لم يتم الإرسال', result.reason);
        }
      } catch (error) {
        if (isCurrent()) Alert.alert('خطأ', `فشل إرسال السؤال تلقائياً: ${String(error)}`);
      } finally {
        if (isCurrent()) {
          setAttachmentProgress(null);
          setIsAutoSendingDraft(false);
        }
      }
    };

    void sendDraftAutomatically();
    return () => { cancelled = true; };
  }, [conversationId, params.draftId, sendMessage, state.currentConversation?.id, thinkingEnabled, thinkingSupported, webEnabled]);

  useEffect(() => {
    if (!transitionMessageId) return;
    transitionMessageOpacity.setValue(0);
    transitionMessageTranslateY.setValue(24);
    Animated.parallel([
      Animated.timing(transitionMessageOpacity, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.timing(transitionMessageTranslateY, { toValue: 0, duration: 260, useNativeDriver: true }),
    ]).start();
  }, [transitionMessageId, transitionMessageOpacity, transitionMessageTranslateY]);

  const handleSelectModel = async (model: LocalModel) => {
    setShowModelSelector(false);
    const isCloud = model.source === 'cloud';
    if (isCloud) setCloudActivation({ model, progress: 18, message: 'جاري اختبار اتصال مزود النموذج…' });
    try {
      if (isCloud) setCloudActivation({ model, progress: 62, message: 'جاري تفعيل النموذج السحابي…' });
      await selectModel(model);
      if (isCloud) {
        setCloudActivation({ model, progress: 100, message: 'تم تفعيل النموذج بنجاح' });
        setTimeout(() => setCloudActivation(null), 650);
      }
    } catch (error) {
      setCloudActivation(null);
      Alert.alert('خطأ', `فشل في تحديد النموذج: ${String(error)}`);
    }
  };

  const handleSelectConnectionMode = async (mode: typeof state.connectionMode) => {
    try {
      await setConnectionMode(mode);
      setShowConnectionDropdown(false);
    } catch (error) {
      Alert.alert('خطأ', `تعذر تغيير وضع الاتصال: ${String(error)}`);
    }
  };

  const handleSendMessage = async () => {
    if (!inputText.trim()) return;

    if (state.connectionMode === 'offline' && !state.activeModel) {
      Alert.alert('تنبيه', 'يرجى اختيار نموذج أولاً');
      setShowModelSelector(true);
      return;
    }

    const owner = screenOwner.current;
    const isCurrent = () => screenOwner.current.conversationId === owner.conversationId && screenOwner.current.namespace === owner.namespace;
    try {
      const onAttachmentProgress: AttachmentProgressCallback = (progress) => { if (isCurrent()) setAttachmentProgress(progress); };
      const result = editingMessageId
        ? await editUserMessage(editingMessageId, inputText, attachments)
        : await sendMessage(inputText, attachments, onAttachmentProgress, { thinking: thinkingEnabled && thinkingSupported, web: webEnabled });
      if (!isCurrent()) return;
      if (result.accepted) {
        setInputText(''); setAttachments([]); setEditingMessageId(null);
        if (params.draftId) removeChatDraft(params.draftId);
      } else Alert.alert('لم يتم الإرسال', result.reason);
      // التمرير إلى أسفل بعد إرسال الرسالة
      setTimeout(() => {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }, 100);
    } catch (error) {
      if (isCurrent()) Alert.alert('خطأ', `فشل في إرسال الرسالة: ${String(error)}`);
    } finally {
      if (isCurrent()) setAttachmentProgress(null);
    }
  };

  const handleMediaSelected = (type: ChatAttachmentType, data: any) => {
    setAttachments((current) => [...current, { type, data, name: data?.name }]);
    setIsMediaMenuOpen(false);
  };

  const handleNewConversation = () => {
    const id = createNewConversation();
    if (id) router.replace(`/chat/${id}` as any);
  };

  const handleBackToHome = () => {
    // The chat can be opened from a draft, a modal, or a deep link. The tabs
    // route is the stable home destination in all of those cases.
    router.replace('/(tabs)' as any);
  };

  const missingConversation = Boolean(state.hydrated && conversationId
    && !state.conversationsById?.[conversationId]
    && state.currentConversation?.id !== conversationId);

  const handleRename = async () => {
    if (!conversationId || !renameText.trim()) return;
    const id = renameIdRef.current; if (!id) return;
    try { await renameConversation(id, renameText); setShowRenameDialog(false); renameIdRef.current = null; }
    catch { notifyFailure(); }
  };

  const handleShareConversation = async () => {
    const conversation = state.currentConversation;
    if (!conversation) return;
    const transcript = conversation.messages
      .map((message) => `${message.role === 'user' ? 'المستخدم' : (message.modelName || 'Gassar.AI')}: ${message.content}`)
      .join('\n\n');
    try { await Share.share({ message: `${conversation.title}\n\n${transcript}` }); setShowConversationMenu(false); }
    catch { notifyFailure(); }
  };

  const handleExportConversation = async (format: ConversationExportFormat) => {
    const conversation = state.currentConversation;
    if (!conversation) return;
    try { await shareConversationFile(conversation, format); setShowExportMenu(false); setShowConversationMenu(false); }
    catch { Alert.alert('تعذر التصدير', 'لم يتم إنشاء الملف أو مشاركته. تحقق من مساحة التخزين والصلاحيات ثم أعد المحاولة.'); }
  };

  const handleDeleteConversation = () => {
    if (!conversationId) return;
    Alert.alert('حذف المحادثة', 'هل تريد حذف هذه المحادثة نهائياً؟', [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => { void deleteConversation(conversationId).then(() => router.back()).catch(() => Alert.alert('خطأ', 'تعذر حذف السجل؛ لم يُعلن نجاح.')); } },
    ]);
    setShowConversationMenu(false);
  };

  const handleEditUserMessage = (message: typeof state.conversations[0]['messages'][0]) => {
    setEditingMessageId(message.id);
    setInputText(message.content);
    setAttachments(message.attachments ?? []);
    inputRef.current?.focus();
  };

  const handleVoiceInput = async () => {
    if (isListening) {
      speechGuardRef.current.invalidate();
      speechSessionRef.current = false;
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    const isCurrent = speechGuardRef.current.begin();
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!isCurrent()) return;
      if (!permission.granted) {
        Alert.alert('صلاحية الإدخال الصوتي', 'اسمح للتطبيق باستخدام الميكروفون والتعرف على الكلام من إعدادات الجهاز.');
        return;
      }
      if (Platform.OS === 'android' && !ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
        Alert.alert('محرك التعرف غير متاح', 'فعّل Google Speech أو محرك التعرف الصوتي الافتراضي من إعدادات Android ثم حاول مرة أخرى.');
        return;
      }
      const network = await Network.getNetworkStateAsync();
      if (!isCurrent()) return;
      const allowFallback = (await AsyncStorage.getItem('gassar_stt_allow_fallback')) !== 'false';
      if (!isCurrent()) return;
      const localCheck = Platform.OS === 'android' ? await checkLocalSpeechRecognition() : null;
      if (!isCurrent()) return;
      const androidService = localCheck?.defaultService;
      const localReady = Platform.OS !== 'android' || localCheck?.status === 'ready';
      const route = resolveSpeechRoute(state.connectionMode, { isOnline: Boolean(network.isConnected), localReady, allowFallback });
      if (!route.allowed || !route.source) {
        Alert.alert('تعذر تشغيل الإدخال الصوتي', route.userMessageAr || 'لا يوجد مسار صوتي جاهز.', [
          { text: 'إلغاء', style: 'cancel' },
          { text: 'إعدادات محرك الكلام', onPress: () => void openSpeechRecognitionSettings() },
        ]);
        return;
      }
      Keyboard.dismiss();
      speechBaseTextRef.current = inputText;
      speechDirectSentRef.current = false;
      setSpeechInterimText('');
      speechSessionRef.current = true;
      const recognitionLocale = Platform.OS === 'android'
        ? await getPreferredArabicRecognitionLocale({ requireInstalled: route.source === 'local', androidRecognitionServicePackage: androidService })
        : 'ar-SA';
      if (!isCurrent()) return;
      speechSessionRef.current = true;
      ExpoSpeechRecognitionModule.start({
        lang: recognitionLocale,
        interimResults: true,
        maxAlternatives: 1,
        continuous: false,
        addsPunctuation: false,
        ...(Platform.OS === 'android' ? { requiresOnDeviceRecognition: route.source === 'local' } : {}),
        ...(Platform.OS === 'android' ? {
          ...(androidService ? { androidRecognitionServicePackage: androidService } : {}),
          androidIntentOptions: {
            EXTRA_PREFER_OFFLINE: route.source === 'local',
            EXTRA_LANGUAGE_MODEL: 'free_form',
          },
        } : {}),
      });
    } catch (error) {
      if (!isCurrent()) return;
      speechSessionRef.current = false;
      setIsListening(false);
      Alert.alert('تعذر تشغيل الإدخال الصوتي', `تحقق من تثبيت/تفعيل محرك Google Speech في Android.\n${String(error)}`);
    }
  };

  const renderMessage = ({ item: message }: { item: Message }) => (
    <Animated.View
      style={[
        message.role === 'user' ? styles.userMessageGroup : styles.assistantMessageGroup,
        message.id === transitionMessageId && {
          opacity: transitionMessageOpacity,
          transform: [{ translateY: transitionMessageTranslateY }],
        },
      ]}
    >
      <View accessibilityLabel={message.role === 'assistant' ? 'فقاعة رد المساعد' : 'فقاعة رسالة المستخدم'} style={[
        styles.messageBubble,
        message.role === 'user' ? styles.userBubble : styles.assistantBubble,
        message.role === 'user' ? {
          backgroundColor: '#4F46E5',
          borderColor: '#6366F1',
        } : undefined,
      ]}>
        {message.role === 'assistant' && message.generationStatus === 'pending' && attachmentProgress && (
        <View accessibilityLabel="تقدم تجهيز المرفق" style={[styles.attachmentProgress, {
          width: '100%',
          maxWidth: '100%',
          backgroundColor: isDark ? '#18233A' : '#EEF4FF',
          marginBottom: 7,
          paddingVertical: 8,
          paddingHorizontal: 11,
        }]}>
          <MaterialIcons name="auto-awesome" size={16} color="#4285F4" />
          <View style={styles.attachmentProgressContent}>
            <Text style={[styles.attachmentProgressText, { color: isDark ? '#D9E5FF' : '#244A82' }]} numberOfLines={1}>
              {attachmentProgress.stage === 'reading'
                ? `جاري تحليل وفك ${attachmentProgress.name}`
                : attachmentProgress.stage === 'skipped'
                  ? `تعذر تمرير ${attachmentProgress.name} إلى النموذج`
                  : attachmentProgress.stage === 'cancelled'
                    ? `أُلغي تجهيز ${attachmentProgress.name}`
                    : `اكتمل تجهيز ${attachmentProgress.name}؛ جاري تمريره للنموذج`}
            </Text>
            <View style={[styles.progressTrack, { backgroundColor: isDark ? '#2A3B5D' : '#D8E5FF' }]}>
              <View style={[styles.progressFill, { width: `${Math.max(8, (attachmentProgress.current / Math.max(attachmentProgress.total, 1)) * 100)}%` }]} />
            </View>
          </View>
          <Text style={{ color: isDark ? '#D9E5FF' : '#244A82', fontSize: 11, fontWeight: '700' }}>
            {Math.round((attachmentProgress.current / Math.max(attachmentProgress.total, 1)) * 100)}%
          </Text>
        </View>
        )}
        {message.role === 'assistant' && (
        <View accessibilityLabel="النموذج المستخدم في الرد" style={styles.assistantMeta}>
          <View style={styles.assistantAvatar}>
            <MaterialIcons name="auto-awesome" size={13} color="#FFFFFF" />
          </View>
          <Text selectable style={[styles.assistantName, { color: isDark ? '#B9C7E8' : '#52627A', fontFamily: fontFamilyValue }]}>{message.modelName || state.activeModel?.name || 'Gassar.AI'}</Text>
        </View>
        )}

        {message.role === 'user' && message.attachments && message.attachments.length > 0 && (
          <View style={styles.messageAttachments}>
            {message.attachments.map((attachment, attachmentIndex) => (
              <AttachmentPreview key={`${message.id}-attachment-${attachmentIndex}`} type={attachment.type} data={attachment.data} name={attachment.name || attachment.data?.name || attachment.data?.url || 'مرفق'} readonly />
            ))}
          </View>
        )}
        {message.role === 'assistant' && <ReasoningCodeBlock reasoning={message.reasoning} isDark={isDark} visible={thinkingEnabled && thinkingSupported} live={message.generationStatus === 'pending'} hasAnswer={Boolean(message.content)} />}
        {message.role === 'assistant' && message.generationStatus === 'pending' && !message.content && !message.reasoning && (
          <View style={styles.inlineGenerating}>
            <ActivityIndicator size="small" color="#7C4DFF" />
            <Text style={[styles.inlineGeneratingText, { color: isDark ? '#C9D4EF' : '#52627A' }]}>جاري توليد الرد…</Text>
          </View>
        )}
        {Boolean(message.content) && (message.role === 'assistant' ? (
          <MarkdownMessage
            content={message.versions?.[message.activeVersion ?? message.versions.length - 1] ?? message.content}
            isDark={isDark}
            color={isDark ? '#F1F5FF' : '#1F2937'}
            fontSize={styles.messageContent.fontSize * fontScaleFactor}
            lineHeight={styles.messageContent.lineHeight * fontScaleFactor}
            fontFamily={fontFamilyValue}
          />
        ) : (
          <Text selectable style={[styles.messageContent, { color: '#FFFFFF', fontSize: styles.messageContent.fontSize * fontScaleFactor, lineHeight: styles.messageContent.lineHeight * fontScaleFactor, fontFamily: fontFamilyValue, writingDirection: 'rtl', textAlign: 'right' }]}>{message.content}</Text>
        ))}
      </View>
      {message.role === 'user' ? (
        <View>
          <UserMessageActions messageId={message.id} content={message.content} isDark={isDark} onEdit={() => handleEditUserMessage(message)} />
          {(message.generationStatus === 'failed' || message.generationStatus === 'cancelled') && <TouchableOpacity disabled={state.isLoading} onPress={() => void runGenerationAction(() => retryMessage(message.id))} accessibilityLabel="إعادة محاولة السؤال دون تكراره"><Text style={{ color: '#4285F4', padding: 12 }}>إعادة المحاولة</Text></TouchableOpacity>}
        </View>
      ) : message.generationStatus === 'complete' || message.generationStatus === 'cancelled' || message.generationStatus === 'failed' ? (
        <AssistantMessageActions
          messageId={message.id}
          content={message.versions?.[message.activeVersion ?? message.versions.length - 1] ?? message.content}
          feedback={message.feedback}
          versions={message.versions ?? [message.content]}
          activeVersion={message.activeVersion ?? (message.versions ? message.versions.length - 1 : 0)}
          isDark={isDark}
          generationDisabled={state.isLoading}
          onFeedback={(feedback) => void updateMessage(message.id, { feedback }).catch(notifyFailure)}
          onRegenerate={() => void runGenerationAction(() => regenerateResponse(message.id))}
          onVersionChange={(activeVersion) => void updateMessage(message.id, { activeVersion, content: (message.versions ?? [message.content])[activeVersion] }).catch(notifyFailure)}
          isLatest={message.id === state.currentConversation?.messages.filter((item) => item.role === 'assistant').at(-1)?.id}
          generationStatus={message.generationStatus}
        />
      ) : null}
    </Animated.View>
  );

  return (
    <ScreenContainer className="flex-1">
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
      >
      <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#FFFFFF' }]}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: Math.max(8, insets.top + 4), borderBottomColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
          <TouchableOpacity
            style={styles.headerIconButton}
            onPress={handleBackToHome}
            accessibilityLabel="العودة إلى الشاشة السابقة"
          >
            <MaterialIcons name="arrow-back" size={22} color={isDark ? '#E8EAED' : '#202124'} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerIconButton} onPress={() => router.push('/model-settings' as any)} accessibilityLabel="إعدادات النموذج النشط">
            <MaterialIcons name="tune" size={20} color={state.activeModel ? '#34A853' : '#4285F4'} />
          </TouchableOpacity>
          <View style={styles.headerContent}>
            <Text style={[styles.title, { color: isDark ? '#E8EAED' : '#202124', fontSize: styles.title.fontSize * fontScaleFactor, fontFamily: fontFamilyValue }]} numberOfLines={1}>
              {missingConversation ? 'المحادثة غير موجودة' : state.currentConversation?.title || 'محادثة جديدة'}
            </Text>
            <Text style={[styles.subtitle, { color: isDark ? '#9AA0A6' : '#5F6368', fontSize: styles.subtitle.fontSize * fontScaleFactor, fontFamily: fontFamilyValue }]} numberOfLines={1}>
              {state.activeModel?.name || (state.connectionMode === 'offline' ? 'اختر نموذجاً محلياً' : 'Gassar.AI')}
            </Text>
          </View>
          <TouchableOpacity style={styles.headerIconButton} onPress={handleNewConversation} accessibilityLabel="محادثة جديدة">
            <MaterialIcons name="add-comment" size={20} color="#4285F4" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerIconButton} onPress={() => router.push('/voice' as any)} accessibilityRole="button" accessibilityLabel="فتح المحادثة الصوتية">
            <MaterialIcons name="graphic-eq" size={21} color="#E91E63" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerIconButton} onPress={() => setShowConversationMenu(true)} disabled={missingConversation} accessibilityLabel="خيارات المحادثة">
            <MaterialIcons name="more-vert" size={22} color={isDark ? '#E8EAED' : '#202124'} />
          </TouchableOpacity>
        </View>

        {/* Messages Area */}
          <FlatList
            ref={scrollViewRef}
            data={missingConversation ? [] : state.currentConversation?.messages ?? []}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            style={styles.messagesArea}
            contentContainerStyle={[styles.messagesContent, { paddingBottom: 20 + Math.max(0, insets.bottom) }]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            onScroll={(event) => {
              const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
              shouldStickToBottomRef.current = contentSize.height - (layoutMeasurement.height + contentOffset.y) < 96;
              setShowScrollToLatest(!shouldStickToBottomRef.current && contentSize.height > layoutMeasurement.height + 96);
            }}
            scrollEventThrottle={64}
            onContentSizeChange={() => {
              if (shouldStickToBottomRef.current) scrollViewRef.current?.scrollToEnd({ animated: true });
            }}
            ListHeaderComponent={isAutoSendingDraft ? (
              <View style={[styles.autoSendStatus, { backgroundColor: isDark ? '#18233A' : '#EEF4FF', borderColor: isDark ? '#2D4774' : '#C9DBFF' }]}>
                <ActivityIndicator size="small" color="#4285F4" />
                <Text style={[styles.autoSendStatusText, { color: isDark ? '#D7E5FF' : '#2457A6' }]}>جاري إرسال السؤال إلى النموذج…</Text>
              </View>
            ) : null}
            ListEmptyComponent={missingConversation ? (
              <View style={styles.emptyState}>
                <MaterialIcons name="error-outline" size={48} color="#EA4335" />
                <Text style={[styles.emptyText, { color: isDark ? '#E8EAED' : '#202124', fontSize: styles.emptyText.fontSize * fontScaleFactor }]}>هذه المحادثة غير موجودة</Text>
                <Text style={[styles.emptySubtext, { color: isDark ? '#9AA0A6' : '#5F6368', fontSize: styles.emptySubtext.fontSize * fontScaleFactor }]}>قد تكون حُذفت أو أن الرابط لم يعد صالحاً.</Text>
                <TouchableOpacity onPress={handleNewConversation} style={styles.selectModelPrompt} accessibilityRole="button" accessibilityLabel="بدء محادثة جديدة"><Text style={styles.selectModelText}>بدء محادثة جديدة</Text></TouchableOpacity>
                <TouchableOpacity onPress={handleBackToHome} style={styles.selectModelPrompt} accessibilityRole="button" accessibilityLabel="العودة إلى الرئيسية"><Text style={styles.selectModelText}>العودة إلى الرئيسية</Text></TouchableOpacity>
              </View>
            ) : (
              <View style={styles.emptyState}>
                <MaterialIcons name="chat-bubble-outline" size={48} color={isDark ? '#9AA0A6' : '#5F6368'} />
                <Text style={[styles.emptyText, { color: isDark ? '#9AA0A6' : '#5F6368', fontSize: styles.emptyText.fontSize * fontScaleFactor }]}>لا توجد رسائل بعد</Text>
                <Text style={[styles.emptySubtext, { color: isDark ? '#687076' : '#9AA0A6', fontSize: styles.emptySubtext.fontSize * fontScaleFactor }]}>{state.connectionMode === 'offline' ? 'ابدأ محادثة جديدة مع النموذج المحلي' : 'ابدأ محادثة جديدة مع Gassar.AI'}</Text>
              </View>
            )}
          />
          {showScrollToLatest && (
            <TouchableOpacity
              style={[styles.scrollToLatestButton, { bottom: inputAreaHeight + 10 + Math.max(0, insets.bottom), backgroundColor: isDark ? '#243557' : '#FFFFFF', borderColor: isDark ? '#46618F' : '#D8E2F2' }]}
              onPress={() => { shouldStickToBottomRef.current = true; setShowScrollToLatest(false); scrollViewRef.current?.scrollToEnd({ animated: true }); }}
              accessibilityLabel="الانتقال إلى آخر رد"
              accessibilityHint="يمرر المحادثة إلى نهاية آخر رد"
            >
              <MaterialIcons name="south" size={18} color="#4285F4" />
              <Text style={[styles.scrollToLatestText, { color: isDark ? '#D9E5FF' : '#244A82' }]}>آخر رد</Text>
            </TouchableOpacity>
          )}

        {/* Input Area */}
        {!missingConversation && <View
          onLayout={(event) => {
            const height = Math.ceil(event.nativeEvent.layout.height);
            if (height > 0 && height !== inputAreaHeight) setInputAreaHeight(height);
          }}
          style={[styles.inputArea, { borderTopColor: isDark ? '#2D2D44' : '#E8EAED', paddingBottom: Math.max(10, insets.bottom) }]}
        >
          {attachments.length > 0 && (
            <FlatList
              horizontal
              data={attachments}
              keyExtractor={(_, index) => `${index}`}
              renderItem={({ item, index }) => (
                <AttachmentPreview
                  type={item.type}
                  data={item.data}
                  name={item.name || item.data?.name || item.data?.url || 'مرفق'}
                  onRemove={() => setAttachments((current) => current.filter((_, i) => i !== index))}
                />
              )}
              showsHorizontalScrollIndicator={false}
            />
          )}
          {state.error && (
            <View style={styles.errorBanner}>
              <MaterialIcons name="error" size={16} color="#EA4335" />
              <Text style={styles.errorText}>{state.error}</Text>
            </View>
          )}
          {state.notice && (
            <View style={styles.noticeBanner} accessibilityRole="alert">
              <MaterialIcons name="info-outline" size={16} color="#8A5A00" />
              <Text style={styles.noticeText}>{state.notice}</Text>
            </View>
          )}
          {editingMessageId && <TouchableOpacity accessibilityRole="button" accessibilityLabel="إلغاء تعديل الرسالة والعودة إلى الفرع" onPress={() => { setEditingMessageId(null); setInputText(''); setAttachments([]); }}><Text style={{ color: '#7C4DFF', padding: 8 }}>تعديل في فرع جديد — إلغاء التعديل</Text></TouchableOpacity>}

          <View style={styles.toolsRow} accessibilityLabel="أدوات الرد في صف واحد">
            <View style={styles.toolsLabelWrap} accessibilityLabel="أيقونة أدوات الرد">
              <MaterialIcons name="auto-awesome" size={16} color={isDark ? '#A9B9FF' : '#6374C8'} />
            </View>
            <TouchableOpacity
              style={[styles.iconToolButton, { backgroundColor: isDark ? '#1A2945' : '#EEF4FF', borderColor: isDark ? '#35517F' : '#C9DBFF' }]}
              onPress={() => setShowModelSelector(true)}
              disabled={state.isLoading}
              accessibilityRole="button"
              accessibilityLabel="اختيار النموذج النشط"
              accessibilityState={{ disabled: state.isLoading }}
            >
              <MaterialIcons name="memory" size={17} color="#4285F4" />
              <Text style={[styles.toolLabel, { color: isDark ? '#D9E5FF' : '#244A82' }]}>النموذج</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.iconToolButton, { backgroundColor: isDark ? '#1A2945' : '#F3F0FF', borderColor: isDark ? '#4B3D80' : '#D9D0FF' }]}
              onPress={() => setShowConnectionDropdown(true)}
              disabled={state.isLoading}
              accessibilityRole="button"
              accessibilityLabel="اختيار وضع الاتصال"
              accessibilityState={{ disabled: state.isLoading }}
            >
              <MaterialIcons name={state.connectionMode === 'auto' ? 'auto-awesome' : state.connectionMode === 'offline' ? 'cloud-off' : 'cloud'} size={17} color={state.connectionMode === 'offline' ? '#F59E0B' : '#7C4DFF'} />
              <Text style={[styles.toolLabel, { color: isDark ? '#E4DFFF' : '#4F3B91' }]}>الاتصال</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.iconToolButton, thinkingEnabled && styles.featureButtonActive, !thinkingSupported && styles.featureButtonDisabled]}
              onPress={() => {
                if (!thinkingSupported) return;
                const next = !thinkingEnabled;
                setThinkingEnabled(next);
                void AsyncStorage.setItem('gassar_thinking_default', String(next)).catch(() => {
                  Alert.alert('تعذر حفظ الإعداد', 'تم تغيير وضع التفكير لهذه المحادثة فقط، لكن تعذر حفظ الاختيار الافتراضي.');
                });
              }}
              disabled={state.isLoading || !thinkingSupported}
              accessibilityLabel={!thinkingSupported ? 'التفكير غير مدعوم في النموذج النشط' : thinkingEnabled ? 'إيقاف وضع التفكير' : 'تفعيل وضع التفكير'}
              accessibilityRole="button"
              accessibilityState={{ disabled: state.isLoading || !thinkingSupported, selected: thinkingEnabled }}
            >
              <MaterialIcons name="psychology" size={18} color={thinkingEnabled ? '#FFFFFF' : !thinkingSupported ? '#98A2B3' : '#7C4DFF'} />
              <Text style={[styles.toolLabel, { color: thinkingEnabled ? '#FFFFFF' : !thinkingSupported ? '#98A2B3' : (isDark ? '#E4DFFF' : '#4F3B91') }]}>التفكير</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.iconToolButton, webEnabled && styles.webButtonActive]}
              onPress={() => setWebEnabled((value) => !value)}
              disabled={state.isLoading}
              accessibilityRole="button"
              accessibilityLabel={webEnabled ? 'إيقاف البحث في الويب' : 'تفعيل البحث في الويب'}
              accessibilityState={{ disabled: state.isLoading, selected: webEnabled }}
            >
              <MaterialIcons name="language" size={18} color={webEnabled ? '#FFFFFF' : '#0F9D8A'} />
              <Text style={[styles.toolLabel, { color: webEnabled ? '#FFFFFF' : (isDark ? '#B9F1E8' : '#087A6B') }]}>الويب</Text>
            </TouchableOpacity>
          </View>

          {Boolean(speechInterimText) && (
            <View style={[styles.speechInterimPreview, { backgroundColor: isDark ? '#17172A' : '#EEF3FF' }]}>
              <MaterialIcons name="graphic-eq" size={15} color="#4285F4" />
              <Text numberOfLines={2} style={[styles.speechInterimText, { color: isDark ? '#B9C7E8' : '#52627A' }]}>
                {speechInterimText}
              </Text>
            </View>
          )}
          <View style={styles.inputContainer}>
            {!routeLoading && (
              <TouchableOpacity
                style={styles.mediaButton}
                onPress={() => setIsMediaMenuOpen(true)}
                disabled={state.isLoading}
                accessibilityRole="button"
                accessibilityLabel="إرفاق صورة أو ملف أو وسائط"
                accessibilityState={{ disabled: state.isLoading }}
              >
                <MaterialIcons name="add" size={22} color="#4285F4" />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[styles.mediaButton, isListening && styles.listeningButton]}
              onPress={() => void handleVoiceInput()}
              disabled={state.isLoading}
              accessibilityRole="button"
              accessibilityLabel={isListening ? 'إيقاف الإدخال الصوتي' : 'الإدخال الصوتي'}
              accessibilityState={{ disabled: state.isLoading, selected: isListening }}
            >
              <MaterialIcons name={isListening ? 'mic-off' : 'mic'} size={20} color={isListening ? '#EA4335' : '#4285F4'} />
            </TouchableOpacity>
            <TextInput
              ref={inputRef}
              style={[
                styles.input,
                {
                  backgroundColor: isDark ? '#1A1A2E' : '#F1F3F4',
                  color: isDark ? '#E8EAED' : '#202124',
                  borderColor: isDark ? '#2D2D44' : '#E8EAED',
                  fontSize: styles.input.fontSize * fontScaleFactor,
                  fontFamily: fontFamilyValue,
                },
              ]}
              placeholder="اكتب رسالتك هنا..."
              placeholderTextColor={isDark ? '#9AA0A6' : '#9AA0A6'}
              value={inputText}
              onChangeText={setInputText}
              multiline
              editable={canSendMessage(state.connectionMode, !!state.activeModel)}
            />

            <TouchableOpacity
              style={[
                styles.sendButton,
                {
                  backgroundColor: routeLoading ? '#EA4335' : (canSendMessage(state.connectionMode, !!state.activeModel) ? '#4285F4' : '#CCCCCC'),
                  opacity: state.isLoading && !routeLoading ? 0.6 : 1,
                },
              ]}
              onPress={() => { if (routeLoading) void cancelGeneration().catch(() => Alert.alert('خطأ', 'تعذر إيقاف المحرك؛ ستُهمل النتيجة')); else void handleSendMessage(); }}
              disabled={!routeLoading && !canSendMessage(state.connectionMode, !!state.activeModel)}
              accessibilityRole="button"
              accessibilityLabel={routeLoading ? 'إيقاف التوليد' : 'إرسال الرسالة'}
              accessibilityState={{ disabled: !routeLoading && !canSendMessage(state.connectionMode, !!state.activeModel), busy: routeLoading }}
            >
              {routeLoading ? (
                <MaterialIcons name="stop" size={20} color="#FFFFFF" />
              ) : (
                <MaterialIcons name="send" size={20} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>

          {state.connectionMode === 'offline' && !state.activeModel && (
            <TouchableOpacity
              style={styles.selectModelPrompt}
              onPress={() => setShowModelSelector(true)}
              accessibilityRole="button"
              accessibilityLabel="اختيار نموذج للبدء"
            >
              <MaterialIcons name="add-circle" size={16} color="#4285F4" />
              <Text style={styles.selectModelText}>اختر نموذجاً للبدء</Text>
            </TouchableOpacity>
          )}
        </View>}
      </View>

      {/* القائمتان تستخدمان نفس مسار التفعيل والحفظ الموجود في الشاشة الرئيسية. */}
      <ModelLoadingModal
        state={modelLoadingState}
        visible={Boolean(cloudActivation) || undefined}
        progress={cloudActivation?.progress}
        message={cloudActivation?.message}
        modelName={cloudActivation?.model.name}
      />

      <ModelDropdown
        visible={showModelSelector}
        activeModel={state.activeModel}
        width={380}
        onClose={() => setShowModelSelector(false)}
        onSelect={handleSelectModel}
      />
      <ConnectionModeDropdown
        visible={showConnectionDropdown}
        value={state.connectionMode}
        width={360}
        onClose={() => setShowConnectionDropdown(false)}
        onSelect={handleSelectConnectionMode}
      />
      <MediaMenu
        isOpen={isMediaMenuOpen}
        onClose={() => setIsMediaMenuOpen(false)}
        onMediaSelected={handleMediaSelected}
      />
      <Modal visible={showConversationMenu} transparent animationType="fade" onRequestClose={() => setShowConversationMenu(false)}>
        <View style={styles.menuBackdrop}>
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={() => setShowConversationMenu(false)} accessibilityRole="button" accessibilityLabel="إغلاق قائمة المحادثة" />
          <View style={[styles.conversationMenu, { top: insets.top + 58, backgroundColor: isDark ? '#18233A' : '#FFFFFF' }]}>
            <TouchableOpacity style={styles.conversationMenuItem} onPress={() => void handleShareConversation()} accessibilityRole="button" accessibilityLabel="مشاركة المحادثة بالكامل">
              <MaterialIcons name="share" size={19} color="#4285F4" /><Text style={[styles.conversationMenuText, { color: isDark ? '#F1F5FF' : '#17233B' }]}>مشاركة المحادثة بالكامل</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.conversationMenuItem} onPress={() => { if (conversationId) void toggleConversationPinned(conversationId).catch(notifyFailure); setShowConversationMenu(false); }} accessibilityRole="button" accessibilityLabel={state.currentConversation?.pinned ? 'إلغاء تثبيت المحادثة' : 'تثبيت المحادثة'}>
              <MaterialIcons name={state.currentConversation?.pinned ? 'push-pin' : 'push-pin'} size={19} color="#7C4DFF" /><Text style={[styles.conversationMenuText, { color: isDark ? '#F1F5FF' : '#17233B' }]}>{state.currentConversation?.pinned ? 'إلغاء التثبيت' : 'تثبيت المحادثة'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.conversationMenuItem} onPress={() => { renameIdRef.current = conversationId; setRenameText(state.currentConversation?.title || ''); setShowConversationMenu(false); setShowRenameDialog(true); }} accessibilityRole="button" accessibilityLabel="إعادة تسمية المحادثة">
              <MaterialIcons name="edit" size={19} color="#00ACC1" /><Text style={[styles.conversationMenuText, { color: isDark ? '#F1F5FF' : '#17233B' }]}>إعادة تسمية</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.conversationMenuItem} onPress={() => { if (conversationId) void toggleConversationFavorite(conversationId).catch(notifyFailure); setShowConversationMenu(false); }} accessibilityRole="button" accessibilityLabel={state.currentConversation?.favorite ? 'إزالة المحادثة من المفضلة' : 'إضافة المحادثة إلى المفضلة'}>
              <MaterialIcons name={state.currentConversation?.favorite ? 'star' : 'star-border'} size={20} color="#FF9800" /><Text style={[styles.conversationMenuText, { color: isDark ? '#F1F5FF' : '#17233B' }]}>{state.currentConversation?.favorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.conversationMenuItem} onPress={() => { if (conversationId) void toggleConversationArchived(conversationId).catch(notifyFailure); setShowConversationMenu(false); }} accessibilityRole="button" accessibilityLabel={state.currentConversation?.archived ? 'إلغاء أرشفة المحادثة' : 'أرشفة المحادثة'}><Text style={styles.conversationMenuText}>{state.currentConversation?.archived ? 'إلغاء الأرشفة' : 'أرشفة المحادثة'}</Text></TouchableOpacity>
            <TouchableOpacity style={styles.conversationMenuItem} onPress={() => { setShowConversationMenu(false); setShowBranches(true); }} accessibilityRole="button" accessibilityLabel={`فتح الفروع المحفوظة، العدد ${state.currentConversation?.branches?.length ?? 0}`}><Text style={styles.conversationMenuText}>الفروع المحفوظة ({state.currentConversation?.branches?.length ?? 0})</Text></TouchableOpacity>
            <TouchableOpacity style={styles.conversationMenuItem} onPress={() => setShowExportMenu(true)} accessibilityRole="button" accessibilityLabel="تصدير المحادثة">
              <MaterialIcons name="file-download" size={19} color="#34A853" /><Text style={[styles.conversationMenuText, { color: isDark ? '#F1F5FF' : '#17233B' }]}>تصدير المحادثة</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.conversationMenuItem} onPress={handleDeleteConversation} accessibilityRole="button" accessibilityLabel="حذف المحادثة">
              <MaterialIcons name="delete-outline" size={20} color="#EA4335" /><Text style={[styles.conversationMenuText, { color: '#EA4335' }]}>حذف المحادثة</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal visible={showExportMenu} transparent animationType="fade" onRequestClose={() => setShowExportMenu(false)}>
        <View style={styles.menuBackdrop}>
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={() => setShowExportMenu(false)} accessibilityRole="button" accessibilityLabel="إغلاق قائمة التصدير" />
          <View style={[styles.renameCard, { backgroundColor: isDark ? '#18233A' : '#FFFFFF' }]}>
            <Text style={[styles.renameTitle, { color: isDark ? '#F1F5FF' : '#17233B' }]}>تصدير المحادثة</Text>
            <Text style={[styles.exportHint, { color: isDark ? '#A7B0C0' : '#687076' }]}>سيتم إنشاء الملف باللغة الأصلية للمحادثة، مع الحفاظ على النص العربي والتفكير والاستدلال إن وُجد.</Text>
            {([
              ['markdown', 'Markdown', 'description'],
              ['json', 'JSON', 'data-object'],
              ['pdf', 'PDF منسق', 'picture-as-pdf'],
              ['docx', 'Word (DOCX)', 'article'],
            ] as const).map(([format, label, icon]) => (
              <TouchableOpacity key={format} style={styles.exportOption} onPress={() => void handleExportConversation(format)} accessibilityRole="button" accessibilityLabel={`تصدير المحادثة بصيغة ${label}`}>
                <MaterialIcons name={icon as any} size={21} color="#4285F4" /><Text style={[styles.conversationMenuText, { color: isDark ? '#F1F5FF' : '#17233B' }]}>{label}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.cancelButton} onPress={() => setShowExportMenu(false)} accessibilityRole="button" accessibilityLabel="إلغاء التصدير"><Text style={styles.cancelButtonText}>إلغاء</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal visible={showRenameDialog} transparent animationType="fade" onRequestClose={() => setShowRenameDialog(false)}>
        <View style={styles.menuBackdrop}>
          <View style={[styles.renameCard, { backgroundColor: isDark ? '#18233A' : '#FFFFFF' }]}>
            <Text style={[styles.renameTitle, { color: isDark ? '#F1F5FF' : '#17233B' }]}>إعادة تسمية المحادثة</Text>
            <TextInput
              value={renameText}
              onChangeText={setRenameText}
              autoFocus
              selectTextOnFocus
              style={[styles.renameInput, { color: isDark ? '#F1F5FF' : '#17233B', borderColor: isDark ? '#3A4B6A' : '#DCE5F2' }]}
              placeholder="اسم المحادثة"
              placeholderTextColor={isDark ? '#A7B0C0' : '#687076'}
            />
            <View style={styles.renameActions}>
              <TouchableOpacity style={styles.cancelButton} onPress={() => setShowRenameDialog(false)} accessibilityRole="button" accessibilityLabel="إلغاء إعادة التسمية"><Text style={styles.cancelButtonText}>إلغاء</Text></TouchableOpacity>
              <TouchableOpacity style={styles.confirmButton} onPress={() => void handleRename()} accessibilityRole="button" accessibilityLabel="حفظ اسم المحادثة"><Text style={styles.confirmButtonText}>حفظ</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal visible={showBranches} transparent onRequestClose={() => setShowBranches(false)}>
        <View style={styles.menuBackdrop}><View style={[styles.renameCard, { backgroundColor: isDark ? '#18233A' : '#FFFFFF' }]}>
          <Text style={{ color: colors.foreground }}>الفروع المحفوظة — الاستعادة تحفظ الفرع الحالي أيضاً</Text>
          <ScrollView style={{ maxHeight: 300 }}>{state.currentConversation?.branches?.map(b => <TouchableOpacity key={b.id} style={styles.conversationMenuItem} onPress={() => void restoreBranch(b.id).then(() => setShowBranches(false)).catch(() => Alert.alert('خطأ', 'لا يمكن استعادة الفرع الآن'))} accessibilityRole="button" accessibilityLabel={`استعادة الفرع ${b.label}`}><Text style={{ color: colors.foreground }}>{b.label} · {b.messages.length} رسالة</Text></TouchableOpacity>)}</ScrollView>
          <TouchableOpacity style={styles.cancelButton} onPress={() => setShowBranches(false)} accessibilityRole="button" accessibilityLabel="إغلاق الفروع المحفوظة"><Text>إغلاق</Text></TouchableOpacity>
        </View></View>
      </Modal>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerContent: {
    flex: 1,
  },
  headerIconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(9, 18, 35, 0.28)',
  },
  conversationMenu: {
    position: 'absolute',
    right: 12,
    width: 250,
    borderRadius: 18,
    paddingVertical: 7,
    shadowColor: '#15233B',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 8,
  },
  conversationMenuItem: {
    minHeight: 48,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  conversationMenuText: { flex: 1, fontSize: 14, fontWeight: '600' },
  renameCard: {
    width: '88%',
    maxWidth: 420,
    alignSelf: 'center',
    marginTop: 'auto',
    marginBottom: 'auto',
    borderRadius: 22,
    padding: 20,
    shadowColor: '#15233B',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 18,
    elevation: 8,
  },
  renameTitle: { fontSize: 18, fontWeight: '800', textAlign: 'right', marginBottom: 14 },
  exportHint: { fontSize: 12, lineHeight: 18, textAlign: 'right', marginBottom: 8 },
  exportOption: { minHeight: 46, paddingHorizontal: 12, borderRadius: 12, backgroundColor: '#F5F8FF', flexDirection: 'row-reverse', alignItems: 'center', gap: 10 },
  renameInput: { minHeight: 48, borderWidth: 1, borderRadius: 13, paddingHorizontal: 13, fontSize: 15, textAlign: 'right' },
  renameActions: { flexDirection: 'row', justifyContent: 'flex-start', gap: 10, marginTop: 16 },
  cancelButton: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12, backgroundColor: '#EEF2F7' },
  cancelButtonText: { color: '#52627A', fontSize: 14, fontWeight: '700' },
  confirmButton: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12, backgroundColor: '#4285F4' },
  confirmButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  title: {
    fontSize: 16,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  modelButton: {
    padding: 8,
  },
  messagesArea: {
    flex: 1,
  },
  messagesContent: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  autoSendStatus: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 10,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 15,
    borderWidth: 1,
  },
  autoSendStatusText: {
    fontSize: 13,
    fontWeight: '600',
  },
  messageBubble: {
    marginVertical: 6,
    maxWidth: '88%',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 20,
    borderWidth: 1,
  },
  userMessageGroup: {
    alignItems: 'flex-end',
    marginBottom: 14,
  },
  assistantMessageGroup: {
    alignItems: 'flex-start',
    marginBottom: 18,
  },
  messageProcessingGroup: {
    width: '100%',
    marginTop: 4,
    gap: 8,
  },
  inlineGenerating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 24,
  },
  inlineGeneratingText: {
    fontSize: 12,
    fontWeight: '600',
  },
  assistantMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 1,
    marginLeft: 4,
  },
  assistantAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#7C3AED',
  },
  assistantName: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  userBubble: {
    alignSelf: 'flex-end',
    borderBottomRightRadius: 6,
  },
  assistantBubble: {
    alignSelf: 'flex-start',
    width: '100%',
    maxWidth: '100%',
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: 'transparent',
  },
  messageAttachments: {
    width: '100%',
    marginBottom: 4,
    gap: 2,
  },
  messageContent: {
    fontSize: 15,
    lineHeight: 23,
    letterSpacing: 0.1,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    marginTop: 12,
  },
  emptySubtext: {
    fontSize: 14,
    marginTop: 4,
  },
  loadingContainer: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  loadingText: {
    fontSize: 14,
    marginTop: 8,
  },
  inputArea: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  toolsRow: {
    minHeight: 42,
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  toolsLabelWrap: {
    width: 24,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFEBEE',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    marginBottom: 12,
  },
  errorText: {
    color: '#EA4335',
    fontSize: 12,
    flex: 1,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF4D6',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    marginBottom: 12,
  },
  noticeText: {
    color: '#6B4700',
    fontSize: 12,
    flex: 1,
  },
  attachmentProgress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    marginBottom: 10,
  },
  attachmentProgressContent: { flex: 1, gap: 6 },
  attachmentProgressText: { fontSize: 12, fontWeight: '600' },
  progressTrack: { height: 4, borderRadius: 2, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 2, backgroundColor: '#4285F4' },
  speechInterimPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 7,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
  },
  speechInterimText: { flex: 1, fontSize: 12, fontWeight: '600', textAlign: 'right', writingDirection: 'rtl' },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  mediaButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F3F4',
  },
  iconToolButton: {
    flex: 1,
    minWidth: 0,
    height: 32,
    flexShrink: 0,
    borderRadius: 11,
    paddingHorizontal: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFD',
    borderWidth: 1,
    borderColor: '#E4E9F2',
  },
  toolLabel: {
    flexShrink: 1,
    marginStart: 3,
    fontSize: 9,
    fontWeight: '700',
    includeFontPadding: false,
    textAlign: 'center',
  },
  featureButtonActive: { backgroundColor: '#6D4AFF', borderColor: '#6D4AFF', shadowColor: '#6D4AFF', shadowOpacity: 0.18, shadowRadius: 5, elevation: 2 },
  featureButtonDisabled: { opacity: 0.55 },
  webButtonActive: { backgroundColor: '#0B9F8A', borderColor: '#0B9F8A', shadowColor: '#0B9F8A', shadowOpacity: 0.18, shadowRadius: 5, elevation: 2 },
  toolsAttachmentButton: {
    width: 34,
    height: 36,
    flexShrink: 0,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  listeningButton: {
    backgroundColor: '#EA433522',
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    maxHeight: 100,
  },
  scrollToLatestButton: { position: 'absolute', right: 22, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, elevation: 7, shadowColor: '#15233B', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, zIndex: 20 },
  scrollToLatestText: { fontSize: 11, fontWeight: '800' },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectModelPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#F1F3F4',
  },
  selectModelText: {
    color: '#4285F4',
    fontSize: 13,
    fontWeight: '600',
  },
  modelProgressBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(5,12,25,0.58)', padding: 24 },
  modelProgressCard: { width: '100%', maxWidth: 390, borderRadius: 24, padding: 24, alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 20, elevation: 12 },
  modelProgressIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: '#E8F0FE', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  modelProgressTitle: { fontSize: 19, fontWeight: '800' },
  modelProgressMessage: { fontSize: 13, textAlign: 'center', marginTop: 8, marginBottom: 18 },
  modelProgressTrack: { width: '100%', height: 9, borderRadius: 5, overflow: 'hidden' },
  modelProgressFill: { height: '100%', borderRadius: 5, backgroundColor: '#4285F4' },
  modelProgressPercent: { fontSize: 13, fontWeight: '800', marginTop: 10 },

});
