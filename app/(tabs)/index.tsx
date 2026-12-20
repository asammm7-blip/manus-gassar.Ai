import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  Image,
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
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useChatContext, type Conversation } from '@/lib/chat-context';
import { SidebarDrawer } from '@/components/sidebar-drawer';
import { MediaMenu } from '@/components/media-menu';
import { ModelDropdown } from '@/components/model-dropdown';
import { ModelLoadingModal } from '@/components/model-loading-modal';
import { localModelManager, type LocalModel, type ModelLoadingState } from '@/lib/local-model-manager';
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
  const routeParams = useLocalSearchParams<{ openHistory?: string }>();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const colorScheme = useColorScheme();
  const {
    state,
    createNewConversation,
    setConnectionMode,
    selectModel,
    deleteConversation,
    renameConversation,
    toggleConversationPinned,
    updateConversation,
    listConversations,
  } = useChatContext();
  const [inputText, setInputText] = useState('');
  const [profileName, setProfileName] = useState('المستخدم');
  const [profileAvatarUri, setProfileAvatarUri] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isMediaMenuOpen, setIsMediaMenuOpen] = useState(false);
  const [isModelDropdownOpen, setIsModelDropdownOpen] = useState(false);
  const [isConnectionDropdownOpen, setIsConnectionDropdownOpen] = useState(false);
  const [attachments, setAttachments] = useState<{ type: ChatAttachmentType; data: any; name?: string }[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [showConversationMenu, setShowConversationMenu] = useState(false);
  const [showRenameDialog, setShowRenameDialog] = useState(false);
  const [showTagsDialog, setShowTagsDialog] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [renameText, setRenameText] = useState('');
  const [renameConversationId, setRenameConversationId] = useState<string | null>(null);
  const [isSendingTransition, setIsSendingTransition] = useState(false);
  const [modelLoadingState, setModelLoadingState] = useState<ModelLoadingState>(() => localModelManager.getState());
  const [cloudActivation, setCloudActivation] = useState<{ name: string; progress: number; message: string } | null>(null);
  const navigationLock = useRef(false);
  const inputRef = useRef<TextInput>(null);
  const transitionOpacity = useRef(new Animated.Value(1)).current;
  const transitionTranslateY = useRef(new Animated.Value(0)).current;
  useEffect(() => { setInputText(''); setAttachments([]); setShowRenameDialog(false); setShowTagsDialog(false); setTagInput(''); setShowConversationMenu(false); setSelectedConversationId(null); }, [state.namespace]);
  useEffect(() => {
    if (routeParams.openHistory === '1') {
      setIsSidebarOpen(true);
      router.setParams({ openHistory: undefined });
    }
  }, [routeParams.openHistory, router]);
  useEffect(() => localModelManager.subscribe(setModelLoadingState), []);
  useFocusEffect(useCallback(() => {
    let cancelled = false;
    void Promise.all([AsyncStorage.getItem('gassar_profile_name'), AsyncStorage.getItem('gassar_profile_avatar')]).then(([name, avatar]) => {
      if (cancelled) return;
      setProfileName(name?.trim() || 'المستخدم');
      setProfileAvatarUri(avatar || null);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []));

  const handleSendMessage = useCallback(async (text: string, selectedAttachments = attachments) => {
    if ((!text.trim() && !selectedAttachments.length) || navigationLock.current) return;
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

  const handleAddConversationTag = useCallback(async () => {
    if (!selectedConversationId || !selectedConversation) return;
    const tag = tagInput.trim().replace(/\\s+/g, ' ').slice(0, 32);
    if (!tag) return;
    const tags = selectedConversation.tags ?? [];
    if (tags.length >= 12) { Alert.alert('تنبيه', 'الحد الأقصى 12 وسماً للمحادثة.'); return; }
    if (tags.some(value => value.toLocaleLowerCase() === tag.toLocaleLowerCase())) {
      Alert.alert('تنبيه', 'هذا الوسم موجود بالفعل.');
      return;
    }
    try {
      await updateConversation(selectedConversationId, { tags: [...tags, tag] });
      setTagInput('');
    } catch {
      Alert.alert('خطأ', 'تعذر حفظ الوسم.');
    }
  }, [selectedConversation, selectedConversationId, tagInput, updateConversation]);

  const handleRemoveConversationTag = useCallback(async (tag: string) => {
    if (!selectedConversationId || !selectedConversation) return;
    try {
      await updateConversation(selectedConversationId, { tags: (selectedConversation.tags ?? []).filter(value => value !== tag) });
    } catch {
      Alert.alert('خطأ', 'تعذر حذف الوسم.');
    }
  }, [selectedConversation, selectedConversationId, updateConversation]);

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

  const handleDropdownModel = useCallback(async (model: LocalModel) => {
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

  const isDark = colorScheme === 'dark';
  const isOffline = state.connectionMode === 'offline';

  const renderSuggestion = ({ item }: { item: typeof SUGGESTIONS[0] }) => (
    <TouchableOpacity
      style={[styles.suggestionCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
      onPress={() => handleSuggestionPress(item.text)}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={item.text}
    >
      <View style={[styles.suggestionIcon, { backgroundColor: item.color + '20' }]}>
        <MaterialIcons name={item.icon as any} size={20} color={item.color} />
      </View>
      <Text style={[styles.suggestionText, { color: colors.foreground }]} numberOfLines={2}>
        {item.text}
      </Text>
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: colors.background }]}>
        <TouchableOpacity
          style={styles.menuButton}
          onPress={() => setIsSidebarOpen(true)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="فتح القائمة الجانبية"
        >
          <MaterialIcons name="menu" size={24} color={colors.foreground} />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <LinearGradient
            colors={['#4285F4', '#7C4DFF']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.logoGradient}
          >
            {profileAvatarUri ? <Image source={{ uri: profileAvatarUri }} style={styles.homeAvatarImage} /> : <Text style={styles.logoText}>{profileName.charAt(0).toUpperCase() || 'G'}</Text>}
          </LinearGradient>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Gassar.AI</Text>
        </View>

        <TouchableOpacity
          style={[styles.newChatButton, { backgroundColor: isDark ? '#2E1A2A' : '#FCE4EC', marginRight: 8 }]}
          onPress={() => router.push('/voice' as any)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="فتح المحادثة الصوتية من الشاشة الرئيسية"
        >
          <MaterialIcons name="graphic-eq" size={22} color="#E91E63" />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.newChatButton, { backgroundColor: isDark ? '#1C355B' : '#EEF4FF' }]}
          onPress={handleNewChat}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="بدء محادثة جديدة"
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
          style={[styles.flex1, { pointerEvents: isSendingTransition ? 'none' : 'auto', opacity: transitionOpacity, transform: [{ translateY: transitionTranslateY }] }]}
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
                    مرحباً، {profileName}
                  </Text>
                </LinearGradient>
                <Text style={[styles.welcomeSubtitle, { color: colors.muted }]}>
                  كيف يمكنني مساعدتك اليوم؟
                </Text>
                <TouchableOpacity
                  style={[styles.addModelButton, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}
                  onPress={() => router.push('/models' as any)}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="فتح النماذج لإضافة نموذج أو تنزيله"
                >
                  <MaterialIcons name="add-circle-outline" size={20} color={colors.tint} />
                  <Text style={[styles.addModelButtonText, { color: colors.tint }]}>إضافة نموذج</Text>
                </TouchableOpacity>
              </View>

              {!state.hydrated && (
                <View
                  style={[styles.historyStatus, { backgroundColor: colors.surface, borderColor: colors.border }]}
                  accessibilityRole="progressbar"
                  accessibilityLabel={state.error ? 'تعذر استعادة سجل المحادثات' : 'جاري استعادة سجل المحادثات'}
                >
                  {state.error ? (
                    <MaterialIcons name="error-outline" size={18} color="#EA4335" />
                  ) : (
                    <ActivityIndicator size="small" color={colors.tint} />
                  )}
                  <Text style={[styles.historyStatusText, { color: state.error ? '#B3261E' : colors.muted }]}>
                    {state.error || 'جاري استعادة المحادثات المحفوظة…'}
                  </Text>
                </View>
              )}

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
                  <Text style={[styles.sectionTitle, { color: colors.muted }]}>
                    المحادثات الأخيرة
                  </Text>
                  <View style={[styles.convList, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    {listConversations({ limit: 5 }).map((conv) => (
                      <TouchableOpacity
                        key={conv.id}
                        style={[styles.convItem, { borderBottomColor: colors.border }]}
                        onPress={() => router.push(`/chat/${conv.id}`)}
                        onLongPress={() => openConversationMenu(conv.id)}
                        delayLongPress={420}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={`فتح المحادثة ${conv.title || 'محادثة جديدة'}`}
                      >
                        <View style={[styles.convIcon, { backgroundColor: colors.surfaceVariant }]}>
                          <MaterialIcons name="chat-bubble-outline" size={18} color="#4285F4" />
                        </View>
                        <View style={styles.convContent}>
                          <Text style={[styles.convTitle, { color: colors.foreground }]} numberOfLines={1}>
                            {conv.title || 'محادثة جديدة'}
                          </Text>
                          <Text style={[styles.convTime, { color: colors.muted }]}>
                            {new Date(conv.updatedAt).toLocaleDateString('ar-SA')}
                          </Text>
                          {!!conv.tags?.length && (
                            <View style={styles.convTags}>
                              {conv.tags.slice(0, 3).map(tag => (
                                <View key={tag} style={[styles.convTag, { backgroundColor: colors.surfaceVariant }]}>
                                  <Text style={[styles.convTagText, { color: colors.muted }]} numberOfLines={1}>{tag}</Text>
                                </View>
                              ))}
                            </View>
                          )}
                        </View>
                        <View style={styles.convActions}>
                          {conv.pinned && <MaterialIcons name="push-pin" size={16} color="#7C4DFF" />}
                          <TouchableOpacity
                            style={styles.convMenuButton}
                            onPress={() => openConversationMenu(conv.id)}
                            accessibilityLabel={`خيارات المحادثة ${conv.title || 'محادثة جديدة'}`}
                            accessibilityRole="button"
                            hitSlop={6}
                          >
                            <MaterialIcons name="more-vert" size={20} color={colors.muted} />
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
          backgroundColor: colors.background,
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
              accessibilityRole="button"
              accessibilityLabel={`وضع الاتصال: ${state.connectionMode === 'auto' ? 'تلقائي' : isOffline ? 'أوفلاين' : 'أونلاين'}`}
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
              style={[styles.modelChip, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}
              onPress={() => setIsModelDropdownOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`اختيار النموذج. الحالي: ${state.activeModel?.name || 'لا يوجد نموذج محدد'}`}
            >
              <MaterialIcons name="memory" size={14} color={colors.secondary} />
              <Text style={[styles.modelText, { color: colors.secondary }]} numberOfLines={1} ellipsizeMode="middle">
                {state.activeModel?.name || 'اختر نموذج'}
              </Text>
              <MaterialIcons name="keyboard-arrow-down" size={14} color={colors.secondary} />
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
            backgroundColor: colors.inputBg,
            borderColor: colors.border,
              }]}>
            <TouchableOpacity style={styles.inputAction} onPress={() => setIsMediaMenuOpen(true)} accessibilityRole="button" accessibilityLabel="إرفاق صورة أو ملف أو وسائط">
              <MaterialIcons name="add" size={24} color={colors.muted} />
            </TouchableOpacity>

            <TextInput
              ref={inputRef}
              style={[styles.textInput, { color: colors.foreground }]}
              placeholder="اسأل Gassar.AI..."
              placeholderTextColor={colors.muted}
              value={inputText}
              onChangeText={setInputText}
              multiline
              maxLength={4000}
              textAlign="right"
              returnKeyType="send"
              onSubmitEditing={() => handleSendMessage(inputText)}
              accessibilityLabel="اكتب رسالتك إلى Gassar.AI"
            />

            {inputText.trim() || attachments.length ? (
              <TouchableOpacity
                style={[styles.sendButton, { backgroundColor: '#4285F4' }]}
                onPress={() => handleSendMessage(inputText)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="إرسال الرسالة"
              >
                <MaterialIcons name="send" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.voiceButton, { backgroundColor: colors.surfaceVariant }]}
                onPress={() => router.push('/voice' as any)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="فتح المحادثة الصوتية"
              >
                <LinearGradient
                  colors={['#4285F4', '#7C4DFF']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.voiceGradient}
                >
                  <MaterialIcons name="keyboard-voice" size={22} color="#FFFFFF" />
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
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={closeConversationMenu} accessibilityRole="button" accessibilityLabel="إغلاق خيارات المحادثة" />
          <View style={[styles.historyMenu, { backgroundColor: colors.surface }]}>
            <Text style={[styles.historyMenuTitle, { color: colors.foreground }]} numberOfLines={1}>
              {selectedConversation?.title || 'خيارات المحادثة'}
            </Text>
            <TouchableOpacity style={styles.historyMenuItem} onPress={() => {
              setRenameText(selectedConversation?.title || '');
              setRenameConversationId(selectedConversationId);
              closeConversationMenu();
              setShowRenameDialog(true);
            }} accessibilityRole="button" accessibilityLabel="إعادة تسمية المحادثة">
              <MaterialIcons name="edit" size={20} color="#00ACC1" />
              <Text style={[styles.historyMenuText, { color: colors.foreground }]}>إعادة تسمية</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.historyMenuItem} onPress={() => {
              setShowConversationMenu(false);
              setTagInput('');
              setShowTagsDialog(true);
            }} accessibilityRole="button" accessibilityLabel="إدارة وسوم المحادثة">
              <MaterialIcons name="sell" size={20} color="#8E6AC8" />
              <Text style={[styles.historyMenuText, { color: colors.foreground }]}>إدارة الوسوم ({selectedConversation?.tags?.length ?? 0})</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.historyMenuItem} onPress={handlePinConversation} accessibilityRole="button" accessibilityLabel={selectedConversation?.pinned ? 'إلغاء تثبيت المحادثة' : 'تثبيت المحادثة'}>
              <MaterialIcons name="push-pin" size={20} color="#7C4DFF" />
              <Text style={[styles.historyMenuText, { color: colors.foreground }]}>{selectedConversation?.pinned ? 'إلغاء التثبيت' : 'تثبيت'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.historyMenuItem} onPress={() => void handleCopyConversation()} accessibilityRole="button" accessibilityLabel="نسخ المحادثة">
              <MaterialIcons name="content-copy" size={20} color="#4285F4" />
              <Text style={[styles.historyMenuText, { color: colors.foreground }]}>نسخ</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.historyMenuItem} onPress={() => void handleShareConversation()} accessibilityRole="button" accessibilityLabel="مشاركة المحادثة">
              <MaterialIcons name="share" size={20} color="#34A853" />
              <Text style={[styles.historyMenuText, { color: colors.foreground }]}>مشاركة</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.historyMenuItem} onPress={handleDeleteConversation} accessibilityRole="button" accessibilityLabel="حذف المحادثة">
              <MaterialIcons name="delete-outline" size={20} color="#EA4335" />
              <Text style={[styles.historyMenuText, { color: '#EA4335' }]}>حذف</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal visible={showTagsDialog} transparent animationType="fade" onRequestClose={() => { setShowTagsDialog(false); setSelectedConversationId(null); }}>
        <View style={styles.menuBackdrop}>
          <View style={[styles.renameCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.historyMenuTitle, { color: colors.foreground }]}>وسوم المحادثة</Text>
            <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'right', marginTop: 6 }}>
              أضف حتى 12 وسماً، بحد أقصى 32 حرفاً لكل وسم. يمكنك البحث عن المحادثة باستخدام اسم الوسم.
            </Text>
            <TextInput
              style={[styles.renameInput, { color: colors.foreground, borderColor: colors.border }]}
              value={tagInput}
              onChangeText={setTagInput}
              maxLength={32}
              textAlign="right"
              accessibilityLabel="إضافة وسم للمحادثة"
              placeholder="مثال: دراسة، برمجة، مشروع"
              placeholderTextColor={colors.muted}
              returnKeyType="done"
              onSubmitEditing={() => void handleAddConversationTag()}
            />
            <TouchableOpacity
              onPress={() => void handleAddConversationTag()}
              style={[styles.renameButton, styles.renameConfirmButton, { alignSelf: 'flex-start', marginTop: 10 }]}
              accessibilityRole="button"
              accessibilityLabel="إضافة وسم للمحادثة"
            >
              <Text style={styles.renameConfirmText}>إضافة وسم</Text>
            </TouchableOpacity>
            <View style={styles.tagEditorList}>
              {(selectedConversation?.tags ?? []).map(tag => (
                <View key={tag} style={[styles.tagEditorItem, { backgroundColor: colors.surfaceVariant }]}>
                  <Text style={{ color: colors.foreground, fontSize: 13 }}>{tag}</Text>
                  <TouchableOpacity
                    onPress={() => void handleRemoveConversationTag(tag)}
                    accessibilityRole="button"
                    accessibilityLabel={`حذف الوسم ${tag}`}
                    hitSlop={8}
                  >
                    <MaterialIcons name="close" size={16} color={colors.muted} />
                  </TouchableOpacity>
                </View>
              ))}
              {!(selectedConversation?.tags?.length) && (
                <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'right', marginTop: 12 }}>لا توجد وسوم لهذه المحادثة بعد.</Text>
              )}
            </View>
            <View style={styles.renameActions}>
              <TouchableOpacity onPress={() => { setShowTagsDialog(false); setSelectedConversationId(null); }} style={styles.renameButton} accessibilityRole="button" accessibilityLabel="إغلاق نافذة وسوم المحادثة">
                <Text style={[styles.renameButtonText, { color: colors.muted }]}>إغلاق</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal visible={showRenameDialog} transparent animationType="fade" onRequestClose={() => setShowRenameDialog(false)}>
        <View style={styles.menuBackdrop}>
          <View style={[styles.renameCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.historyMenuTitle, { color: colors.foreground }]}>إعادة تسمية المحادثة</Text>
            <TextInput
              style={[styles.renameInput, { color: colors.foreground, borderColor: colors.border }]}
              value={renameText}
              onChangeText={setRenameText}
              autoFocus
              selectTextOnFocus
              maxLength={80}
              textAlign="right"
              accessibilityLabel="اسم المحادثة الجديد"
              placeholder="اسم المحادثة"
              placeholderTextColor={colors.muted}
            />
            <View style={styles.renameActions}>
              <TouchableOpacity onPress={() => setShowRenameDialog(false)} style={styles.renameButton} accessibilityRole="button" accessibilityLabel="إلغاء إعادة تسمية المحادثة">
                <Text style={[styles.renameButtonText, { color: colors.muted }]}>إلغاء</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => void handleRenameConversation()} style={[styles.renameButton, styles.renameConfirmButton]} accessibilityRole="button" accessibilityLabel="حفظ اسم المحادثة">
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
    width: 44,
    height: 44,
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
  homeAvatarImage: { width: 36, height: 36, borderRadius: 18 },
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
    width: 44,
    height: 44,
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
  historyStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginBottom: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  historyStatusText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'right',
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
  addModelButton: {
    minHeight: 44,
    marginTop: 16,
    paddingHorizontal: 18,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  addModelButtonText: {
    fontSize: 14,
    fontWeight: '700',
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
  convTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 5 },
  convTag: { borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2, maxWidth: 92 },
  convTagText: { fontSize: 10 },
  tagEditorList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  tagEditorItem: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  convActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  convMenuButton: {
    width: 44,
    height: 44,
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
    width: 44,
    height: 44,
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
    width: 44,
    height: 44,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceButton: {
    width: 44,
    height: 44,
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
});
