import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  FlatList,
  Alert,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { ScreenContainer } from '@/components/screen-container';
import { useColors } from '@/hooks/use-colors';
import { useChatContext } from '@/lib/chat-context';
import { ModelSelectorModal } from '@/components/model-selector-modal';
import { MediaMenu } from '@/components/media-menu';
import { AttachmentPreview } from '@/components/attachment-preview';
import { LocalModel } from '@/lib/local-model-manager';
import { canSendMessage } from '@/src/chat/connection-mode';
import { AssistantMessageActions } from '@/components/assistant-message-actions';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useAppSettings } from '@/lib/app-settings-context';
import type { AttachmentProgressCallback } from '@/lib/attachment-service';

export default function ChatScreen() {
  const colors = useColors();
  const isDark = colors.background === '#0D0D1A';
  const { fontScaleFactor, fontFamilyValue } = useAppSettings();
  const { state, sendMessage, selectModel, selectConversation, updateMessage, regenerateResponse } = useChatContext();
  const [inputText, setInputText] = useState('');
  const [showModelSelector, setShowModelSelector] = useState(false);
  const [attachments, setAttachments] = useState<Array<{ type: 'camera' | 'image' | 'file' | 'link'; data: any; name?: string }>>([]);
  const [isMediaMenuOpen, setIsMediaMenuOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [attachmentProgress, setAttachmentProgress] = useState<{ current: number; total: number; name: string; stage: 'reading' | 'ready' | 'skipped' } | null>(null);
  const speechSessionRef = useRef(false);
  const scrollViewRef = useRef<ScrollView>(null);
  const initialSentRef = useRef(false);
  const params = useLocalSearchParams<{ id: string; initialMessage?: string; initialAttachments?: string }>();
  const conversationId = Array.isArray(params.id) ? params.id[0] : params.id;

  useSpeechRecognitionEvent('start', () => setIsListening(true));
  useSpeechRecognitionEvent('end', () => setIsListening(false));
  useSpeechRecognitionEvent('result', (event) => {
    const transcript = event.results[event.results.length - 1]?.transcript?.trim();
    if (transcript) setInputText(transcript);
  });
  useSpeechRecognitionEvent('error', (event) => {
    speechSessionRef.current = false;
    setIsListening(false);
    if (event.error !== 'no-speech' && event.error !== 'aborted' && event.error !== 'speech-timeout') {
      Alert.alert('تعذر الإدخال الصوتي', event.message || 'تحقق من محرك التعرف الصوتي وصلاحيات الميكروفون في Android.');
    }
  });

  useEffect(() => () => {
    if (speechSessionRef.current) ExpoSpeechRecognitionModule.abort();
  }, []);

  useEffect(() => {
    if (conversationId) selectConversation(conversationId);
  }, [conversationId, selectConversation]);

  useEffect(() => {
    if (!params.initialMessage || initialSentRef.current || !conversationId) return;
    if (state.currentConversation?.id !== conversationId) return;
    initialSentRef.current = true;
    let initialAttachments: typeof attachments = [];
    if (params.initialAttachments) {
      try {
        initialAttachments = JSON.parse(params.initialAttachments);
        setAttachments(initialAttachments);
      } catch {
        initialAttachments = [];
      }
    }
    void sendMessage(params.initialMessage, initialAttachments).then(() => setAttachments([]));
  }, [conversationId, params.initialAttachments, params.initialMessage, sendMessage, state.currentConversation?.id]);

  const handleSelectModel = async (model: LocalModel) => {
    try {
      await selectModel(model);
      setShowModelSelector(false);
    } catch (error) {
      Alert.alert('خطأ', `فشل في تحديد النموذج: ${String(error)}`);
    }
  };

  const handleSendMessage = async () => {
    if (!inputText.trim()) return;

    if (state.connectionMode === 'offline' && !state.activeModel) {
      Alert.alert('تنبيه', 'يرجى اختيار نموذج أولاً');
      setShowModelSelector(true);
      return;
    }

    try {
      const onAttachmentProgress: AttachmentProgressCallback = (progress) => setAttachmentProgress(progress);
      await sendMessage(inputText, attachments, onAttachmentProgress);
      setInputText('');
      setAttachments([]);
      // التمرير إلى أسفل بعد إرسال الرسالة
      setTimeout(() => {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }, 100);
    } catch (error) {
      Alert.alert('خطأ', `فشل في إرسال الرسالة: ${String(error)}`);
    } finally {
      setAttachmentProgress(null);
    }
  };

  const handleMediaSelected = (type: 'camera' | 'image' | 'file' | 'link', data: any) => {
    setAttachments((current) => [...current, { type, data, name: data?.name }]);
    setIsMediaMenuOpen(false);
  };

  const handleVoiceInput = async () => {
    if (isListening) {
      speechSessionRef.current = false;
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('صلاحية الإدخال الصوتي', 'اسمح للتطبيق باستخدام الميكروفون والتعرف على الكلام من إعدادات الجهاز.');
        return;
      }
      if (Platform.OS === 'android' && !ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
        Alert.alert('محرك التعرف غير متاح', 'فعّل Google Speech أو محرك التعرف الصوتي الافتراضي من إعدادات Android ثم حاول مرة أخرى.');
        return;
      }
      Keyboard.dismiss();
      speechSessionRef.current = true;
      const androidService = Platform.OS === 'android'
        ? ExpoSpeechRecognitionModule.getDefaultRecognitionService()?.packageName
        : undefined;
      if (Platform.OS === 'android' && ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
        try {
          await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale: 'ar-SA' });
        } catch {
          // يظل المحرك الافتراضي صالحاً؛ سيستخدم الشبكة عند عدم توفر الحزمة المحلية.
        }
      }
      ExpoSpeechRecognitionModule.start({
        lang: 'ar-SA',
        interimResults: true,
        continuous: false,
        addsPunctuation: true,
        ...(Platform.OS === 'android' ? {
          androidRecognitionServicePackage: androidService,
          androidIntentOptions: {
            EXTRA_PREFER_OFFLINE: true,
            EXTRA_LANGUAGE_MODEL: 'free_form',
          },
        } : {}),
      });
    } catch (error) {
      speechSessionRef.current = false;
      setIsListening(false);
      Alert.alert('تعذر تشغيل الإدخال الصوتي', `تحقق من تثبيت/تفعيل محرك Google Speech في Android.\n${String(error)}`);
    }
  };

  return (
    <ScreenContainer className="flex-1">
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
      <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#FFFFFF' }]}> 
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
          <View style={styles.headerContent}>
              <Text style={[styles.title, { color: isDark ? '#E8EAED' : '#202124', fontSize: styles.title.fontSize * fontScaleFactor, fontFamily: fontFamilyValue }]}> 
              {state.connectionMode === 'offline' ? 'محادثة مع النموذج المحلي' : 'محادثة أونلاين'}
            </Text>
            {state.activeModel && (
              <Text style={[styles.subtitle, { color: isDark ? '#9AA0A6' : '#5F6368', fontSize: styles.subtitle.fontSize * fontScaleFactor, fontFamily: fontFamilyValue }]}> 
                {state.activeModel.name}
              </Text>
            )}
          </View>
          <TouchableOpacity
            style={styles.modelButton}
            onPress={() => setShowModelSelector(true)}
          >
            <MaterialIcons
              name="settings"
              size={20}
              color={state.activeModel ? '#34A853' : '#4285F4'}
            />
          </TouchableOpacity>
        </View>

        {/* Messages Area */}
        <ScrollView
          ref={scrollViewRef}
          style={styles.messagesArea}
          contentContainerStyle={styles.messagesContent}
          onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
        >
          {/* المحادثات */}
          {state.currentConversation && state.currentConversation.messages.length > 0 ? (
            state.currentConversation.messages.map((message) => (
              <View key={message.id} style={message.role === 'user' ? styles.userMessageGroup : styles.assistantMessageGroup}>
                {message.role === 'assistant' && (
                  <View style={styles.assistantMeta}>
                    <View style={styles.assistantAvatar}>
                      <MaterialIcons name="auto-awesome" size={13} color="#FFFFFF" />
                    </View>
                    <Text style={[styles.assistantName, { color: isDark ? '#B9C7E8' : '#52627A', fontFamily: fontFamilyValue }]}>Gassar.AI</Text>
                  </View>
                )}
                <View style={[styles.messageBubble, message.role === 'user' ? styles.userBubble : styles.assistantBubble, {
                  backgroundColor: message.role === 'user' ? '#4F46E5' : (isDark ? '#1E293B' : '#FFFFFF'),
                  borderColor: message.role === 'user' ? '#6366F1' : (isDark ? '#334155' : '#DCE5F2'),
                }]}>
                    <Text style={[styles.messageContent, { color: message.role === 'user' ? '#FFFFFF' : (isDark ? '#F1F5FF' : '#1F2937'), fontSize: styles.messageContent.fontSize * fontScaleFactor, lineHeight: styles.messageContent.lineHeight * fontScaleFactor, fontFamily: fontFamilyValue }]}> 
                    {message.versions?.[message.activeVersion ?? message.versions.length - 1] ?? message.content}
                  </Text>
                </View>
                {message.role === 'assistant' && (
                  <AssistantMessageActions
                    content={message.versions?.[message.activeVersion ?? message.versions.length - 1] ?? message.content}
                    feedback={message.feedback}
                    versions={message.versions ?? [message.content]}
                    activeVersion={message.activeVersion ?? (message.versions ? message.versions.length - 1 : 0)}
                    isDark={isDark}
                    onFeedback={(feedback) => void updateMessage(message.id, { feedback })}
                    onRegenerate={() => void regenerateResponse(message.id)}
                    onVersionChange={(activeVersion) => void updateMessage(message.id, { activeVersion, content: (message.versions ?? [message.content])[activeVersion] })}
                    isLatest={message.id === state.currentConversation?.messages.filter((item) => item.role === 'assistant').at(-1)?.id}
                  />
                )}
              </View>
            ))
          ) : (
            <View style={styles.emptyState}>
              <MaterialIcons
                name="chat-bubble-outline"
                size={48}
                color={isDark ? '#9AA0A6' : '#5F6368'}
              />
              <Text style={[styles.emptyText, { color: isDark ? '#9AA0A6' : '#5F6368', fontSize: styles.emptyText.fontSize * fontScaleFactor }]}> 
                لا توجد رسائل بعد
              </Text>
              <Text style={[styles.emptySubtext, { color: isDark ? '#687076' : '#9AA0A6', fontSize: styles.emptySubtext.fontSize * fontScaleFactor }]}> 
                {state.connectionMode === 'offline'
                  ? 'ابدأ محادثة جديدة مع النموذج المحلي'
                  : 'ابدأ محادثة جديدة مع Gassar.AI'}
              </Text>
            </View>
          )}

          {state.isLoading && (
            <View style={styles.loadingContainer}>
              <ActivityIndicator color="#4285F4" size="large" />
              <Text style={[styles.loadingText, { color: isDark ? '#E8EAED' : '#202124', fontSize: styles.loadingText.fontSize * fontScaleFactor }]}> 
                جاري معالجة الرسالة...
              </Text>
            </View>
          )}
        </ScrollView>

        {/* Input Area */}
        <View style={[styles.inputArea, { borderTopColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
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
          {attachmentProgress && (
            <View style={[styles.attachmentProgress, { backgroundColor: isDark ? '#18233A' : '#EEF4FF' }]}>
              <MaterialIcons name="file-upload" size={16} color="#4285F4" />
              <View style={styles.attachmentProgressContent}>
                <Text style={[styles.attachmentProgressText, { color: isDark ? '#D9E5FF' : '#244A82' }]} numberOfLines={1}>
                  {attachmentProgress.stage === 'reading' ? `جاري فحص ${attachmentProgress.name}` : `تم تجهيز ${attachmentProgress.name}`}
                </Text>
                <View style={[styles.progressTrack, { backgroundColor: isDark ? '#2A3B5D' : '#D8E5FF' }]}>
                  <View style={[styles.progressFill, { width: `${Math.max(8, (attachmentProgress.current / Math.max(attachmentProgress.total, 1)) * 100)}%` }]} />
                </View>
              </View>
            </View>
          )}

          <View style={styles.inputContainer}>
            <TouchableOpacity style={styles.mediaButton} onPress={() => setIsMediaMenuOpen(true)} disabled={state.isLoading}>
              <MaterialIcons name="add" size={22} color="#4285F4" />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.mediaButton, isListening && styles.listeningButton]}
              onPress={() => void handleVoiceInput()}
              disabled={state.isLoading}
              accessibilityLabel={isListening ? 'إيقاف الإدخال الصوتي' : 'الإدخال الصوتي'}
            >
              <MaterialIcons name={isListening ? 'mic-off' : 'mic'} size={20} color={isListening ? '#EA4335' : '#4285F4'} />
            </TouchableOpacity>
            <TextInput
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
              editable={!state.isLoading && canSendMessage(state.connectionMode, !!state.activeModel)}
            />

            <TouchableOpacity
              style={[
                styles.sendButton,
                {
                  backgroundColor: canSendMessage(state.connectionMode, !!state.activeModel) ? '#4285F4' : '#CCCCCC',
                  opacity: state.isLoading ? 0.6 : 1,
                },
              ]}
              onPress={handleSendMessage}
              disabled={state.isLoading || !canSendMessage(state.connectionMode, !!state.activeModel)}
            >
              {state.isLoading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <MaterialIcons name="send" size={20} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>

          {state.connectionMode === 'offline' && !state.activeModel && (
            <TouchableOpacity
              style={styles.selectModelPrompt}
              onPress={() => setShowModelSelector(true)}
            >
              <MaterialIcons name="add-circle" size={16} color="#4285F4" />
              <Text style={styles.selectModelText}>اختر نموذجاً للبدء</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Model Selector Modal */}
      <ModelSelectorModal
        visible={showModelSelector}
        onClose={() => setShowModelSelector(false)}
        onModelSelected={handleSelectModel}
      />
      <MediaMenu
        isOpen={isMediaMenuOpen}
        onClose={() => setIsMediaMenuOpen(false)}
        onMediaSelected={handleMediaSelected}
      />
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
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
    borderBottomLeftRadius: 6,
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
});
