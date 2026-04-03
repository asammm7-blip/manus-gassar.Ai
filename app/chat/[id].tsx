import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  Dimensions,
  Platform,
  KeyboardAvoidingView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { useApp, Message } from '@/lib/chat-context';
import { MediaMenu } from '@/components/media-menu';
import { AttachmentPreview } from '@/components/attachment-preview';

const { width } = Dimensions.get('window');

export default function ChatScreen() {
  const { id, initialMessage } = useLocalSearchParams<{ id: string; initialMessage?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { state, sendMessage, deleteConversation } = useApp();
  const [inputText, setInputText] = useState('');
  const [isMediaMenuOpen, setIsMediaMenuOpen] = useState(false);
  const [attachedMedia, setAttachedMedia] = useState<any[]>([]);
  const flatListRef = useRef<FlatList>(null);
  const inputRef = useRef<TextInput>(null);
  const hasInitialized = useRef(false);

  const conversation = state.conversations.find(c => c.id === id);
  const isDark = colors.background === '#0D0D1A';

  // Send initial message if provided
  useEffect(() => {
    if (initialMessage && id && !hasInitialized.current) {
      hasInitialized.current = true;
      const decoded = decodeURIComponent(initialMessage);
      setTimeout(() => {
        sendMessage(id, decoded);
      }, 300);
    }
  }, [id, initialMessage]);

  // Auto scroll to bottom
  useEffect(() => {
    if (conversation?.messages && conversation.messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [conversation?.messages]);

  const handleSend = useCallback(async () => {
    if (!inputText.trim() || !id) return;
    const text = inputText.trim();
    setInputText('');
    await sendMessage(id, text);
  }, [inputText, id, sendMessage]);

  const handleDeleteConversation = useCallback(() => {
    Alert.alert(
      'حذف المحادثة',
      'هل تريد حذف هذه المحادثة؟',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: () => {
            deleteConversation(id);
            router.back();
          },
        },
      ]
    );
  }, [id, deleteConversation, router]);

  const handleMediaSelected = useCallback((type: string, data: any) => {
    const media = {
      id: `media_${Date.now()}`,
      type,
      data,
      name: data.name || data.filename || `${type}_${Date.now()}`,
    };
    setAttachedMedia([...attachedMedia, media]);
  }, [attachedMedia]);

  const handleRemoveMedia = useCallback((mediaId: string) => {
    setAttachedMedia(attachedMedia.filter(m => m.id !== mediaId));
  }, [attachedMedia]);

  const renderMessage = ({ item, index }: { item: Message; index: number }) => {
    const isUser = item.role === 'user';
    const isLoading = item.isLoading;

    if (isUser) {
      return (
        <View style={styles.userMessageContainer}>
          <LinearGradient
            colors={['#4285F4', '#7C4DFF']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.userBubble}
          >
            <Text style={styles.userMessageText}>{item.content}</Text>
          </LinearGradient>
        </View>
      );
    }

    return (
      <View style={styles.aiMessageContainer}>
        <View style={[styles.aiAvatar, { backgroundColor: isDark ? '#1A1A2E' : '#EEF2FF' }]}>
          <LinearGradient
            colors={['#4285F4', '#7C4DFF']}
            style={styles.aiAvatarGradient}
          >
            <Text style={styles.aiAvatarText}>G</Text>
          </LinearGradient>
        </View>
        <View style={[styles.aiBubble, { backgroundColor: isDark ? '#1E2130' : '#F1F3F4' }]}>
          {isLoading ? (
            <View style={styles.typingIndicator}>
              <TypingDots isDark={isDark} />
            </View>
          ) : (
            <Text style={[styles.aiMessageText, { color: isDark ? '#E8EAED' : '#202124' }]}>
              {item.content}
            </Text>
          )}
          {!isLoading && (
            <View style={styles.messageActions}>
              <TouchableOpacity style={styles.messageAction} onPress={() => {}}>
                <MaterialIcons name="content-copy" size={16} color={isDark ? '#9AA0A6' : '#5F6368'} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.messageAction} onPress={() => {}}>
                <MaterialIcons name="thumb-up-off-alt" size={16} color={isDark ? '#9AA0A6' : '#5F6368'} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.messageAction} onPress={() => {}}>
                <MaterialIcons name="thumb-down-off-alt" size={16} color={isDark ? '#9AA0A6' : '#5F6368'} />
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA' }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA', borderBottomColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.7}>
          <MaterialIcons name="arrow-back" size={24} color={isDark ? '#E8EAED' : '#202124'} />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: isDark ? '#E8EAED' : '#202124' }]} numberOfLines={1}>
            {conversation?.title || 'محادثة جديدة'}
          </Text>
          <View style={styles.modelBadgeContainer}>
            <LinearGradient
              colors={['#4285F4', '#7C4DFF']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.modelBadgeGradient}
            >
              <MaterialIcons name="memory" size={14} color="#FFFFFF" />
              <Text style={styles.modelBadgeText}>
                {state.models.find(m => m.id === state.activeModelId)?.name || 'Gassar.AI'}
              </Text>
            </LinearGradient>
          </View>
        </View>

        <TouchableOpacity
          style={styles.moreButton}
          onPress={() => router.push('/model-settings' as any)}
          activeOpacity={0.7}
        >
          <MaterialIcons name="tune" size={22} color={isDark ? '#9AA0A6' : '#5F6368'} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={styles.flex1}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        {/* Messages List */}
        {conversation?.messages && conversation.messages.length > 0 ? (
          <FlatList
            ref={flatListRef}
            data={conversation.messages}
            renderItem={renderMessage}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.messagesList}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
          />
        ) : (
          <View style={styles.emptyState}>
            <LinearGradient
              colors={['#4285F4', '#7C4DFF']}
              style={styles.emptyIcon}
            >
              <Text style={styles.emptyIconText}>G</Text>
            </LinearGradient>
            <Text style={[styles.emptyTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>
              كيف يمكنني مساعدتك؟
            </Text>
            <Text style={[styles.emptySubtitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
              ابدأ محادثة مع Gassar.AI
            </Text>
          </View>
        )}

        {/* Input Bar */}
        <View style={[styles.inputContainer, {
          backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA',
          paddingBottom: insets.bottom + 8,
          borderTopColor: isDark ? '#2D2D44' : '#E8EAED',
        }]}>
           {attachedMedia.length > 0 && (
            <View style={styles.attachmentsContainer}>
              {attachedMedia.map((media) => (
                <AttachmentPreview
                  key={media.id}
                  type={media.type}
                  data={media.data}
                  name={media.name}
                  onRemove={() => handleRemoveMedia(media.id)}
                />
              ))}
            </View>
          )}

          <View style={[styles.inputRow, {
            backgroundColor: isDark ? '#1E1E30' : '#FFFFFF',
            borderColor: isDark ? '#2D2D44' : '#DADCE0',
          }]}>
            <TouchableOpacity
              style={styles.inputAction}
              onPress={() => setIsMediaMenuOpen(!isMediaMenuOpen)}
              activeOpacity={0.7}
            >
              <MaterialIcons name="add" size={24} color={isDark ? '#9AA0A6' : '#5F6368'} />
            </TouchableOpacity>

            <TextInput
              ref={inputRef}
              style={[styles.textInput, { color: isDark ? '#E8EAED' : '#202124' }]}
              placeholder="اسأل Gassar.AI..."
              placeholderTextColor={isDark ? '#9AA0A6' : '#5F6368'}
              value={inputText}
              onChangeText={setInputText}
              multiline
              maxLength={4000}
              textAlign="right"
              returnKeyType="send"
              onSubmitEditing={handleSend}
            />

            {state.isTyping ? (
              <View style={[styles.sendButton, { backgroundColor: '#4285F4' }]}>
                <ActivityIndicator size="small" color="#FFFFFF" />
              </View>
            ) : inputText.trim() ? (
              <TouchableOpacity
                style={[styles.sendButton, { backgroundColor: '#4285F4' }]}
                onPress={handleSend}
                activeOpacity={0.8}
              >
                <MaterialIcons name="send" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.inputAction}
                onPress={() => router.push('/voice' as any)}
                activeOpacity={0.7}
              >
                <MaterialIcons name="mic" size={24} color={isDark ? '#9AA0A6' : '#5F6368'} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Media Menu */}
      <MediaMenu
        isOpen={isMediaMenuOpen}
        onClose={() => setIsMediaMenuOpen(false)}
        onMediaSelected={handleMediaSelected}
      />
    </View>
  );
}

function TypingDots({ isDark }: { isDark: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center', padding: 4 }}>
      {[0, 1, 2].map((i) => (
        <View
          key={i}
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: isDark ? '#9AA0A6' : '#5F6368',
            opacity: 0.6,
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex1: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 8,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  modelBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  modelBadgeContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  modelBadgeGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  modelBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  moreButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messagesList: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    gap: 16,
  },
  userMessageContainer: {
    alignItems: 'flex-end',
    marginBottom: 8,
  },
  userBubble: {
    maxWidth: width * 0.75,
    borderRadius: 20,
    borderBottomRightRadius: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  userMessageText: {
    color: '#FFFFFF',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'right',
  },
  aiMessageContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 8,
  },
  aiAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    overflow: 'hidden',
  },
  aiAvatarGradient: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiAvatarText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  aiBubble: {
    flex: 1,
    borderRadius: 20,
    borderBottomLeftRadius: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxWidth: width * 0.8,
  },
  typingIndicator: {
    paddingVertical: 4,
  },
  aiMessageText: {
    fontSize: 15,
    lineHeight: 24,
    textAlign: 'right',
  },
  messageActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
    justifyContent: 'flex-end',
  },
  messageAction: {
    padding: 4,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 32,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIconText: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: 'bold',
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: '600',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 15,
    textAlign: 'center',
  },
  inputContainer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    borderTopWidth: 1,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
    minHeight: 52,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 4,
  },
  inputAction: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
  },
  textInput: {
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
    maxHeight: 120,
    paddingVertical: 8,
    paddingHorizontal: 8,
    textAlignVertical: 'center',
  },
  attachmentsContainer: {
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 8,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
