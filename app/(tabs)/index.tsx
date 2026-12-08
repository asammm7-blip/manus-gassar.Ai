import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  Animated,
  StyleSheet,
  Dimensions,
  Platform,
  KeyboardAvoidingView,
  Modal,
  Alert,
  Share,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { useChatContext, type Conversation } from '@/lib/chat-context';
import { SidebarDrawer } from '@/components/sidebar-drawer';
import { MediaMenu } from '@/components/media-menu';
import { ModelDropdown } from '@/components/model-dropdown';
import { ModelLoadingModal } from '@/components/model-loading-modal';
import { localModelManager, type ModelLoadingState } from '@/lib/local-model-manager';
import { ConnectionModeDropdown } from '@/components/connection-mode-dropdown';
import { AttachmentPreview } from '@/components/attachment-preview';
import { createChatDraft, chatDraftRoute } from '@/lib/chat-drafts';
import type { ChatAttachmentType } from '@/lib/attachment-service';

const { width } = Dimensions.get('window');

const SUGGESTIONS = [
  { id: '1', icon: 'lightbulb-outline', text: 'اشرح لي مفهوم الذكاء الاصطناعي', color: '#4285F4' },
  { id: '2', icon: 'code', text: 'اكتب كود Python بسيط', color: '#7C4DFF' },
  { id: '3', icon: 'translate', text: 'ترجم هذا النص للإنجليزية', color: '#00BCD4' },
  { id: '4', icon: 'edit', text: 'ساعدني في كتابة رسالة', color: '#E91E63' },
  { id: '5', icon: 'calculate', text: 'احسب لي هذه المعادلة', color: '#FF9800' },
  { id: '6', icon: 'search', text: 'ابحث عن معلومات حول', color: '#4CAF50' },
];

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const {
    state,
    createNewConversation,
    setConnectionMode,
    selectModel,
    deleteConversation,
    renameConversation,
    toggleConversationPinned,
    listConversations,
  } = useChatContext();
  const [inputText, setInputText] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isMediaMenuOpen, setIsMediaMenuOpen] = useState(false);
  const [isModelDropdownOpen, setIsModelDropdownOpen] = useState(false);
  const [isConnectionDropdownOpen, setIsConnectionDropdownOpen] = useState(false);
  const [attachments, setAttachments] = useState<{ type: ChatAttachmentType; data: any; name?: string }[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [showConversationMenu, setShowConversationMenu] = useState(false);
  const [showRenameDialog, setShowRenameDialog] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [renameConversationId, setRenameConversationId] = useState<string | null>(null);
  const [isSendingTransition, setIsSendingTransition] = useState(false);
  const [modelLoadingState, setModelLoadingState] = useState<ModelLoadingState>(() => localModelManager.getState());
  const [cloudActivation, setCloudActivation] = useState<{ name: string; progress: number; message: string } | null>(null);
  const navigationLock = useRef(false);
  const inputRef = useRef<TextInput>(null);
  const transitionOpacity = useRef(new Animated.Value(1)).current;
  const transitionTranslateY = useRef(new Animated.Value(0)).current;
  useEffect(() => { setInputText(''); setAttachments([]); setShowRenameDialog(false); setShowConversationMenu(false); }, [state.namespace]);
  useEffect(() => localModelManager.subscribe(setModelLoadingState), []);

  const handleSendMessage = useCallback(async (text: string, selectedAttachments = attachments) => {
    if (!text.trim() || navigationLock.current) return;
    navigationLock.current = true;
    const convId = createNewConversation();
    if (!convId) { navigationLock.current = false; return; }
    const rollback = () => { void deleteConversation(convId).catch(() => undefined); };
    try {
      const draftId = createChatDraft(text, selectedAttachments);
      setIsSendingTransition(true);
      inputRef.current?.blur();
      Animated.parallel([
        Animated.timing(transitionOpacity, { toValue: 0, duration: 180, useNativeDriver: true }),
        Animated.timing(transitionTranslateY, { toValue: 18, duration: 180, useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (!finished) { rollback(); return; }
        try { router.push(chatDraftRoute(convId, draftId)); }
        catch { rollback(); Alert.alert('خطأ', 'تعذر فتح نافذة المحادثة؛ تم التراجع عن السجل الفارغ.'); }
      });
    } catch {
      rollback();
      Alert.alert('خطأ', 'تعذر نقل المسودة؛ تم التراجع عن السجل الفارغ والنص ما زال في مربع الإدخال.');
    }
    finally {
      // The destination owns the draft and performs the single automatic send.
      setTimeout(() => { navigationLock.current = false; }, 260);
    }
  }, [attachments, createNewConversation, deleteConversation, router, transitionOpacity, transitionTranslateY]);

  const handleMediaSelected = useCallback((type: ChatAttachmentType, data: any) => {
    setAttachments((current) => [...current, { type, data, name: data?.name }]);
    setIsMediaMenuOpen(false);
  }, []);

  const handleSuggestionPress = useCallback((suggestion: string) => {
    setInputText(suggestion);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const selectedConversation = state.conversations.find((conversation) => conversation.id === selectedConversationId) || null;

  const getConversationTranscript = useCallback((conversation: Conversation) => (
    conversation.messages
      .map((message) => `${message.role === 'user' ? 'المستخدم' : (message.modelName || 'Gassar.AI')}: ${message.content}`)
      .join('\n\n')
  ), []);

  const openConversationMenu = useCallback((conversationId: string) => {
    setSelectedConversationId(conversationId);
    setShowConversationMenu(true);
  }, []);

  const closeConversationMenu = useCallback(() => {
    setShowConversationMenu(false);
    setSelectedConversationId(null);
  }, []);

  const handleRenameConversation = useCallback(async () => {
    if (!renameConversationId || !renameText.trim()) return;
    try { await renameConversation(renameConversationId, renameText); }
    catch { Alert.alert('خطأ', 'تعذر حفظ اسم المحادثة'); return; }
    setShowRenameDialog(false);
    setRenameText('');
    setRenameConversationId(null);
  }, [renameConversation, renameText, renameConversationId]);

  const handleDeleteConversation = useCallback(() => {
    if (!selectedConversationId || !selectedConversation) return;
    const conversationId = selectedConversationId;
    closeConversationMenu();
    Alert.alert('حذف المحادثة', `هل تريد حذف «${selectedConversation.title || 'محادثة جديدة'}»؟`, [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => void deleteConversation(conversationId).catch(() => Alert.alert('خطأ', 'تعذر حذف السجل')) },
    ]);
  }, [closeConversationMenu, deleteConversation, selectedConversation, selectedConversationId]);

  const handleCopyConversation = useCallback(async () => {
    if (!selectedConversation) return;
    try { await Clipboard.setStringAsync(getConversationTranscript(selectedConversation)); }
    catch { Alert.alert('خطأ', 'تعذر النسخ'); return; }
    closeConversationMenu();
    Alert.alert('تم النسخ', 'تم نسخ محتوى المحادثة إلى الحافظة.');
  }, [closeConversationMenu, getConversationTranscript, selectedConversation]);

  const handleShareConversation = useCallback(async () => {
    if (!selectedConversation) return;
    try { await Share.share({ message: `${selectedConversation.title || 'محادثة Gassar.AI'}\n\n${getConversationTranscript(selectedConversation)}` }); }
    catch { Alert.alert('خطأ', 'المشاركة غير متاحة أو لم تكتمل'); return; }
    closeConversationMenu();
  }, [closeConversationMenu, getConversationTranscript, selectedConversation]);

  const handlePinConversation = useCallback(async () => {
    if (!selectedConversationId) return;
    try { await toggleConversationPinned(selectedConversationId); }
    catch { Alert.alert('خطأ', 'تعذر حفظ التثبيت'); return; }
    closeConversationMenu();
  }, [closeConversationMenu, selectedConversationId, toggleConversationPinned]);

  const handleNewChat = useCallback(() => {
    const convId = createNewConversation();
    if (convId) router.push(`/chat/${convId}`);
  }, [createNewConversation, router]);

  const handleDropdownModel = useCallback(async (model: NonNullable<typeof state.activeModel>) => {
    if (model.source === 'cloud') setCloudActivation({ name: model.name, progress: 18, message: 'جاري اختبار اتصال مزود النموذج…' });
    try {
      if (model.source === 'cloud') setCloudActivation({ name: model.name, progress: 62, message: 'جاري تفعيل النموذج السحابي…' });
      await selectModel(model);
      if (model.source === 'cloud') {
        setCloudActivation({ name: model.name, progress: 100, message: 'تم تفعيل النموذج بنجاح' });
        setTimeout(() => setCloudActivation(null), 650);
      }
    } catch (error) {
      setCloudActivation(null);
      Alert.alert('خطأ', `فشل في تفعيل النموذج: ${String(error)}`);
    }
  }, [selectModel]);

  const isDark = colors.background === '#0D0D1A';
  const isOffline = state.connectionMode === 'offline';

  const renderSuggestion = ({ item }: { item: typeof SUGGESTIONS[0] }) => (
    <TouchableOpacity
      style={[styles.suggestionCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}
      onPress={() => handleSuggestionPress(item.text)}
      activeOpacity={0.7}
    >
      <View style={[styles.suggestionIcon, { backgroundColor: item.color + '20' }]}>
        <MaterialIcons name={item.icon as any} size={20} color={item.color} />
      </View>
      <Text style={[styles.suggestionText, { color: isDark ? '#E8EAED' : '#202124' }]} numberOfLines={2}>
        {item.text}
      </Text>
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA' }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA' }]}>
        <TouchableOpacity
          style={styles.menuButton}
          onPress={() => setIsSidebarOpen(true)}
          activeOpacity={0.7}
        >
          <MaterialIcons name="menu" size={24} color={isDark ? '#E8EAED' : '#202124'} />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <LinearGradient
            colors={['#4285F4', '#7C4DFF']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.logoGradient}
          >
            <Text style={styles.logoText}>G</Text>
          </LinearGradient>
          <Text style={[styles.headerTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>Gassar.AI</Text>
        </View>

        <TouchableOpacity
          style={[styles.newChatButton, { backgroundColor: isDark ? '#1C355B' : '#EEF4FF' }]}
          onPress={handleNewChat}
          activeOpacity={0.7}
        >
          <MaterialIcons name="add-comment" size={22} color="#4285F4" />
        </TouchableOpacity>
      </View>

      {/* Main Content */}
      <KeyboardAvoidingView
        style={styles.flex1}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        <Animated.View
          pointerEvents={isSendingTransition ? 'none' : 'auto'}
          style={[styles.flex1, { opacity: transitionOpacity, transform: [{ translateY: transitionTranslateY }] }]}
        >
        <FlatList
          data={[]}
          renderItem={null}
          ListHeaderComponent={
            <View style={styles.mainContent}>
              {/* Welcome Section */}
              <View style={styles.welcomeSection}>
                <LinearGradient
                  colors={['#4285F4', '#7C4DFF', '#E91E63']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.welcomeGradientText}
                >
                  <Text style={styles.welcomeTitle}>
                    مرحباً، {"المستخدم"}
                  </Text>
                </LinearGradient>
                <Text style={[styles.welcomeSubtitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
                  كيف يمكنني مساعدتك اليوم؟
                </Text>
              </View>

              {/* Suggestions Grid */}
              <View style={styles.suggestionsSection}>
                <FlatList
                  data={SUGGESTIONS}
                  renderItem={renderSuggestion}
                  keyExtractor={(item) => item.id}
                  numColumns={2}
                  scrollEnabled={false}
                  columnWrapperStyle={styles.suggestionRow}
                  contentContainerStyle={styles.suggestionsGrid}
                />
              </View>

              {/* Recent Conversations */}
              {state.conversations.length > 0 && (
                <View style={styles.recentSection}>
                  <Text style={[styles.sectionTitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
                    المحادثات الأخيرة
                  </Text>
                  <View style={[styles.convList, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
                    {listConversations({ limit: 5 }).map((conv) => (
                      <TouchableOpacity
                        key={conv.id}
                        style={[styles.convItem, { borderBottomColor: isDark ? '#2D2D44' : '#F1F3F4' }]}
                        onPress={() => router.push(`/chat/${conv.id}`)}
                        onLongPress={() => openConversationMenu(conv.id)}
                        delayLongPress={420}
                        activeOpacity={0.7}
                      >
                        <View style={[styles.convIcon, { backgroundColor: isDark ? '#16213E' : '#EEF2FF' }]}>
                          <MaterialIcons name="chat-bubble-outline" size={18} color="#4285F4" />
                        </View>
                        <View style={styles.convContent}>
                          <Text style={[styles.convTitle, { color: isDark ? '#E8EAED' : '#202124' }]} numberOfLines={1}>
                            {conv.title || 'محادثة جديدة'}
                          </Text>
                          <Text style={[styles.convTime, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
                            {new Date(conv.updatedAt).toLocaleDateString('ar-SA')}
                          </Text>
                        </View>
                        <View style={styles.convActions}>
                          {conv.pinned && <MaterialIcons name="push-pin" size={16} color="#7C4DFF" />}
                          <TouchableOpacity
                            style={styles.convMenuButton}
                            onPress={() => openConversationMenu(conv.id)}
                            accessibilityLabel={`خيارات المحادثة ${conv.title || 'محادثة جديدة'}`}
                            hitSlop={8}
                          >
                            <MaterialIcons name="more-vert" size={20} color={isDark ? '#9AA0A6' : '#5F6368'} />
                          </TouchableOpacity>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              <View style={{ height: 120 }} />
            </View>
          }
          showsVerticalScrollIndicator={false}
        />
        </Animated.View>

        {/* Input Bar - Bottom */}
        <Animated.View style={[styles.inputContainer, {
          backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA',
          paddingBottom: insets.bottom + 8,
        }, { opacity: transitionOpacity, transform: [{ translateY: transitionTranslateY }] }]}>
          {/* Connection Mode Indicator */}
          <View style={styles.modeRow}>
            <TouchableOpacity
              style={[styles.modeChip, {
                backgroundColor: state.connectionMode === 'auto' ? '#7C4DFF20' : isOffline ? '#FF980020' : '#4285F420',
                borderColor: state.connectionMode === 'auto' ? '#7C4DFF' : isOffline ? '#FF9800' : '#4285F4',
              }]}
              onPress={() => setIsConnectionDropdownOpen(true)}
            >
              <MaterialIcons
                name={state.connectionMode === 'auto' ? 'auto-awesome' : isOffline ? 'cloud-off' : 'wifi'}
                size={14}
                color={state.connectionMode === 'auto' ? '#7C4DFF' : isOffline ? '#FF9800' : '#4285F4'}
              />
              <Text style={[styles.modeText, {
                color: state.connectionMode === 'auto' ? '#7C4DFF' : isOffline ? '#FF9800' : '#4285F4'
              }]}> 
                {state.connectionMode === 'auto' ? 'تلقائي' : isOffline ? 'أوفلاين' : 'أونلاين'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.modelChip, { backgroundColor: isDark ? '#1A1A2E' : '#EEF2FF', borderColor: isDark ? '#2D2D44' : '#C5CAE9' }]}
              onPress={() => setIsModelDropdownOpen(true)}
            >
              <MaterialIcons name="memory" size={14} color="#7C4DFF" />
              <Text style={[styles.modelText, { color: '#7C4DFF' }]} numberOfLines={1} ellipsizeMode="middle">
                {state.activeModel?.name || 'اختر نموذج'}
              </Text>
              <MaterialIcons name="keyboard-arrow-down" size={14} color="#7C4DFF" />
            </TouchableOpacity>
          </View>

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

          {/* Input Row */}
          <View style={[styles.inputRow, {
            backgroundColor: isDark ? '#1E1E30' : '#FFFFFF',
            borderColor: isDark ? '#2D2D44' : '#DADCE0',
          }]}>
            <TouchableOpacity style={styles.inputAction} onPress={() => setIsMediaMenuOpen(true)}>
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
              onSubmitEditing={() => handleSendMessage(inputText)}
            />

            {inputText.trim() ? (
              <TouchableOpacity
                style={[styles.sendButton, { backgroundColor: '#4285F4' }]}
                onPress={() => handleSendMessage(inputText)}
                activeOpacity={0.8}
              >
                <MaterialIcons name="send" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.voiceButton, { backgroundColor: isDark ? '#2D2D44' : '#F1F3F4' }]}
                onPress={() => router.push('/voice' as any)}
                activeOpacity={0.7}
              >
                <LinearGradient
                  colors={['#4285F4', '#7C4DFF']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.voiceGradient}
                >
                  <Text style={styles.voiceIcon}>✨</Text>
                </LinearGradient>
              </TouchableOpacity>
            )}
          </View>
        </Animated.View>
      </KeyboardAvoidingView>

      {/* Sidebar Drawer */}
      <SidebarDrawer
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        onNewChat={handleNewChat}
      />
      <MediaMenu
        isOpen={isMediaMenuOpen}
        onClose={() => setIsMediaMenuOpen(false)}
        onMediaSelected={handleMediaSelected}
      />
      <ModelLoadingModal
        state={modelLoadingState}
        visible={Boolean(cloudActivation) || undefined}
        progress={cloudActivation?.progress}
        message={cloudActivation?.message}
        modelName={cloudActivation?.name}
      />
      <ModelDropdown
        visible={isModelDropdownOpen}
        activeModel={state.activeModel}
        width={Math.min(width - 24, 380)}
        onClose={() => setIsModelDropdownOpen(false)}
        onSelect={handleDropdownModel}
      />
      <ConnectionModeDropdown
        visible={isConnectionDropdownOpen}
        value={state.connectionMode}
        width={Math.min(width - 24, 380)}
        onClose={() => setIsConnectionDropdownOpen(false)}
        onSelect={async (mode) => {
          await setConnectionMode(mode);
          setIsConnectionDropdownOpen(false);
        }}
      />
      <Modal visible={showConversationMenu} transparent animationType="fade" onRequestClose={closeConversationMenu}>
        <View style={styles.menuBackdrop}>
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={closeConversationMenu} />
          <View style={[styles.historyMenu, { backgroundColor: isDark ? '#18233A' : '#FFFFFF' }]}>
            <Text style={[styles.historyMenuTitle, { color: isDark ? '#F1F5FF' : '#17233B' }]} numberOfLines={1}>
              {selectedConversation?.title || 'خيارات المحادثة'}
            </Text>
            <TouchableOpacity style={styles.historyMenuItem} onPress={() => {
              setRenameText(selectedConversation?.title || '');
              setRenameConversationId(selectedConversationId);
              closeConversationMenu();
              setShowRenameDialog(true);
            }}>
              <MaterialIcons name="edit" size={20} color="#00ACC1" />
              <Text style={[styles.historyMenuText, { color: isDark ? '#F1F5FF' : '#17233B' }]}>إعادة تسمية</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.historyMenuItem} onPress={handlePinConversation}>
              <MaterialIcons name="push-pin" size={20} color="#7C4DFF" />
              <Text style={[styles.historyMenuText, { color: isDark ? '#F1F5FF' : '#17233B' }]}>{selectedConversation?.pinned ? 'إلغاء التثبيت' : 'تثبيت'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.historyMenuItem} onPress={() => void handleCopyConversation()}>
              <MaterialIcons name="content-copy" size={20} color="#4285F4" />
              <Text style={[styles.historyMenuText, { color: isDark ? '#F1F5FF' : '#17233B' }]}>نسخ</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.historyMenuItem} onPress={() => void handleShareConversation()}>
              <MaterialIcons name="share" size={20} color="#34A853" />
              <Text style={[styles.historyMenuText, { color: isDark ? '#F1F5FF' : '#17233B' }]}>مشاركة</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.historyMenuItem} onPress={handleDeleteConversation}>
              <MaterialIcons name="delete-outline" size={20} color="#EA4335" />
              <Text style={[styles.historyMenuText, { color: '#EA4335' }]}>حذف</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal visible={showRenameDialog} transparent animationType="fade" onRequestClose={() => setShowRenameDialog(false)}>
        <View style={styles.menuBackdrop}>
          <View style={[styles.renameCard, { backgroundColor: isDark ? '#18233A' : '#FFFFFF' }]}>
            <Text style={[styles.historyMenuTitle, { color: isDark ? '#F1F5FF' : '#17233B' }]}>إعادة تسمية المحادثة</Text>
            <TextInput
              style={[styles.renameInput, { color: isDark ? '#F1F5FF' : '#17233B', borderColor: isDark ? '#334155' : '#DADCE0' }]}
              value={renameText}
              onChangeText={setRenameText}
              autoFocus
              selectTextOnFocus
              maxLength={80}
              textAlign="right"
              placeholder="اسم المحادثة"
              placeholderTextColor={isDark ? '#9AA0A6' : '#687076'}
            />
            <View style={styles.renameActions}>
              <TouchableOpacity onPress={() => setShowRenameDialog(false)} style={styles.renameButton}>
                <Text style={[styles.renameButtonText, { color: isDark ? '#B9C7E8' : '#5F6368' }]}>إلغاء</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => void handleRenameConversation()} style={[styles.renameButton, styles.renameConfirmButton]}>
                <Text style={styles.renameConfirmText}>حفظ</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex1: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 8,
    zIndex: 10,
  },
  menuButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoGradient: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '600',
  },
  newChatButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainContent: {
    flex: 1,
    paddingHorizontal: 16,
  },
  welcomeSection: {
    alignItems: 'center',
    paddingTop: 40,
    paddingBottom: 32,
  },
  welcomeGradientText: {
    borderRadius: 4,
    paddingHorizontal: 2,
  },
  welcomeTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  welcomeSubtitle: {
    fontSize: 16,
    marginTop: 8,
    textAlign: 'center',
  },
  suggestionsSection: {
    marginBottom: 24,
  },
  suggestionsGrid: {
    gap: 12,
  },
  suggestionRow: {
    gap: 12,
    justifyContent: 'space-between',
  },
  suggestionCard: {
    flex: 1,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    gap: 10,
    minHeight: 90,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  suggestionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  recentSection: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  convList: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  convItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  convIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  convContent: {
    flex: 1,
  },
  convTitle: {
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
  },
  convTime: {
    fontSize: 12,
    marginTop: 2,
  },
  convActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  convMenuButton: {
    width: 28,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.42)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  historyMenu: {
    width: Math.min(width - 40, 330),
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 8,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  historyMenuTitle: {
    fontSize: 15,
    fontWeight: '700',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  historyMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 13,
    borderRadius: 12,
  },
  historyMenuText: {
    fontSize: 15,
    fontWeight: '600',
  },
  renameCard: {
    width: Math.min(width - 40, 360),
    borderRadius: 18,
    padding: 18,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  renameInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginTop: 8,
  },
  renameActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 14,
  },
  renameButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  renameConfirmButton: {
    backgroundColor: '#4285F4',
  },
  renameButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  renameConfirmText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  inputContainer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    borderTopWidth: 0,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
    justifyContent: 'flex-end',
  },
  modeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
  },
  modeText: {
    fontSize: 12,
    fontWeight: '500',
  },
  modelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    minWidth: 120,
    maxWidth: Math.min(width * 0.68, 280),
  },
  modelText: {
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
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
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  voiceGradient: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceIcon: {
    fontSize: 20,
  },
});
