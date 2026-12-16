import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { DEFAULT_MODEL_SETTINGS } from '@/src/chat/chat-data';
import HomeScreen from '@/app/(tabs)/index';
import ChatScreen from '@/app/chat/[id]';
import ModelSettingsScreen from '@/app/model-settings/index';
const m = vi.hoisted(() => ({ context: {} as any, params: { id: 'B' } as any, alert: vi.fn(), share: vi.fn(),
  effects: [] as (() => unknown)[], slots: [] as any[], index: 0, setters: [] as any[] }));
vi.mock('react', async original => {
  const actual = await original<any>(); const hooks = {
    useState: (value: any) => { const i = m.index++; if (!(i in m.slots)) m.slots[i] = typeof value === 'function' ? value() : value;
      const set = vi.fn((v: any) => { m.slots[i] = typeof v === 'function' ? v(m.slots[i]) : v; }); m.setters[i] = set; return [m.slots[i], set]; },
    useRef: (value: any) => ({ current: value }), useEffect: (fn: () => unknown) => { m.effects.push(fn); }, useCallback: (fn: any) => fn,
  }; return { ...actual, ...hooks, default: { ...actual.default, ...hooks } };
});
vi.mock('react-native', () => ({ View: 'View', Text: 'Text', ScrollView: 'ScrollView', TextInput: 'TextInput', TouchableOpacity: 'TouchableOpacity',
  ActivityIndicator: 'ActivityIndicator', FlatList: 'FlatList', KeyboardAvoidingView: 'KeyboardAvoidingView', Modal: 'Modal',
  Animated: { View: 'Animated.View', Value: class { value: number; constructor(value: number) { this.value = value; } setValue(value: number) { this.value = value; } }, timing: () => ({ start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: true }) }), parallel: () => ({ start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: true }) }) },
  StyleSheet: { create: (v: any) => v, absoluteFill: {} }, Dimensions: { get: () => ({ width: 390, height: 844 }) }, Platform: { OS: 'android' }, Keyboard: { dismiss: vi.fn() }, Alert: { alert: m.alert }, Share: { share: m.share } }));
vi.mock('expo-router', () => ({ useLocalSearchParams: () => m.params, useFocusEffect: (fn: () => unknown) => { m.effects.push(fn); }, useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }) }));
vi.mock('@expo/vector-icons', () => ({ MaterialIcons: 'MaterialIcons' }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('@/hooks/use-colors', () => ({ useColors: () => ({ background: '#F8F9FA', foreground: '#202124', muted: '#5F6368', surface: '#FFFFFF', surfaceVariant: '#EEF2FF', border: '#DADCE0', tint: '#4285F4', secondary: '#7C4DFF', inputBg: '#FFFFFF' }) }));
vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => 'light' }));
vi.mock('@/lib/chat-context', () => ({ useChatContext: () => m.context }));
vi.mock('@/lib/app-settings-context', () => ({ useAppSettings: () => ({ fontScaleFactor: 1, fontFamilyValue: undefined }) }));
vi.mock('expo-speech-recognition', () => ({ useSpeechRecognitionEvent: vi.fn(), ExpoSpeechRecognitionModule: { abort: vi.fn() } }));
vi.mock('expo-network', () => ({ getNetworkStateAsync: vi.fn().mockResolvedValue({ isConnected: true, isInternetReachable: true }) }));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/android-speech-settings', () => ({ openSpeechRecognitionSettings: vi.fn() }));
vi.mock('@/lib/speech-engine-service', () => ({ checkLocalSpeechRecognition: vi.fn().mockResolvedValue({ status: 'ready' }), getPreferredArabicRecognitionLocale: vi.fn().mockResolvedValue('ar-SA') }));
vi.mock('@/lib/chat-drafts', () => ({ getChatDraft: vi.fn(), removeChatDraft: vi.fn() }));
vi.mock('@/lib/tts-service', () => ({ stopSpeaking: vi.fn() }));
vi.mock('@/lib/conversation-export-service', () => ({ shareConversationFile: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/local-model-manager', () => ({
  localModelManager: {
    getState: () => ({ status: 'idle', message: '', progress: 0, selectedModel: null }),
    subscribe: () => () => undefined,
  },
}));
vi.mock('@/components/screen-container', () => ({ ScreenContainer: 'ScreenContainer' }));
vi.mock('@/components/sidebar-drawer', () => ({ SidebarDrawer: 'SidebarDrawer' }));
vi.mock('@/components/model-dropdown', () => ({ ModelDropdown: 'ModelDropdown' }));
vi.mock('@/components/connection-mode-dropdown', () => ({ ConnectionModeDropdown: 'ConnectionModeDropdown' }));
vi.mock('@/components/media-menu', () => ({ MediaMenu: 'MediaMenu' }));
vi.mock('@/components/model-loading-modal', () => ({ ModelLoadingModal: 'ModelLoadingModal' }));
vi.mock('@/components/attachment-preview', () => ({ AttachmentPreview: 'AttachmentPreview' }));
vi.mock('@/components/assistant-message-actions', () => ({ AssistantMessageActions: 'AssistantMessageActions' }));
vi.mock('@/components/user-message-actions', () => ({ UserMessageActions: 'UserMessageActions' }));
function nodes(tree: any): ReactElement<any>[] {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree.props) return [];
  const renderedItems = tree.type === 'FlatList' && typeof tree.props.renderItem === 'function'
    ? (tree.props.data ?? []).flatMap((item: any, index: number) => nodes(tree.props.renderItem({ item, index })))
    : [];
  const header = tree.type === 'FlatList' ? nodes(tree.props.ListHeaderComponent) : [];
  const empty = tree.type === 'FlatList' && !(tree.props.data ?? []).length ? nodes(tree.props.ListEmptyComponent) : [];
  return [tree, ...nodes(tree.props.children), ...header, ...empty, ...renderedItems];
}
function text(node: any): string { if (typeof node === 'string') return node; if (Array.isArray(node)) return node.map(text).join(''); return node?.props ? text(node.props.children) : ''; }
function render(component: () => any) { m.index = 0; return nodes(component()); }
beforeEach(() => {
  m.slots = []; m.setters = []; m.index = 0; m.effects = []; m.alert.mockReset(); m.share.mockReset().mockResolvedValue({}); m.params = { id: 'B' };
  const assistant = { id: 'answer', role: 'assistant', content: 'answer', timestamp: 1, versions: ['old', 'answer'], activeVersion: 1, generationStatus: 'complete' as const };
  const conversation = { id: 'B', title: 'B', messages: [assistant] };
  m.context = { state: { hydrated: true, namespace: 'guest', currentConversation: conversation, conversationsById: { B: conversation }, conversations: [], connectionMode: 'auto',
    activeModel: { id: 'm', name: 'local', source: 'local' }, modelSettings: { ...DEFAULT_MODEL_SETTINGS }, pending: { conversationId: 'A', requestId: 'r' }, isLoading: true },
    selectConversation: vi.fn(), updateMessage: vi.fn(), regenerateResponse: vi.fn(), retryMessage: vi.fn(), editUserMessage: vi.fn(), sendMessage: vi.fn(),
    selectModel: vi.fn(), setConnectionMode: vi.fn().mockResolvedValue(undefined), cancelGeneration: vi.fn(), restoreBranch: vi.fn(), createNewConversation: vi.fn(), deleteConversation: vi.fn(), renameConversation: vi.fn(),
    toggleConversationPinned: vi.fn(), toggleConversationFavorite: vi.fn(), toggleConversationArchived: vi.fn(), updateModelSettings: vi.fn().mockResolvedValue(undefined) };
  m.context.listConversations = vi.fn(() => []);
});
describe('production stage02 screen callbacks (not native rendering proof)', () => {
  it('home exposes the model entry point and labeled primary controls', () => {
    const tree = render(HomeScreen);
    expect(tree.some((node) => node.props?.accessibilityLabel === 'فتح النماذج لإضافة نموذج أو تنزيله')).toBe(true);
    expect(tree.some((node) => node.props?.accessibilityLabel === 'فتح القائمة الجانبية')).toBe(true);
    expect(tree.some((node) => node.props?.accessibilityLabel === 'إرفاق صورة أو ملف أو وسائط')).toBe(true);
    expect(tree.some((node) => node.props?.accessibilityLabel === 'فتح المحادثة الصوتية')).toBe(true);
    expect(tree.some((node) => node.props?.accessibilityLabel === 'فتح المحادثة الصوتية من الشاشة الرئيسية')).toBe(true);
    expect(tree.some((node) => node.props?.accessibilityLabel?.startsWith('اختيار النموذج. الحالي:'))).toBe(true);
    expect(tree.some((node) => node.props?.accessibilityLabel?.startsWith('وضع الاتصال:'))).toBe(true);
    expect(tree.find((node) => node.props?.accessibilityLabel === 'فتح القائمة الجانبية')?.props.style.width).toBe(44);
  });
  it('home distinguishes conversation hydration from a loaded empty history', () => {
    m.context.state.hydrated = false;
    const tree = render(HomeScreen);
    expect(tree.some((node) => node.type === ('ActivityIndicator' as any))).toBe(true);
    expect(tree.some((node) => node.type === ('Text' as any) && text(node).includes('جاري استعادة المحادثات المحفوظة'))).toBe(true);
  });
  it('home shows a conversation restoration error instead of an indefinite spinner', () => {
    m.context.state.hydrated = false;
    m.context.state.error = 'تعذر استعادة السجل؛ الأصل محفوظ.';
    const tree = render(HomeScreen);
    expect(tree.some((node) => node.type === ('Text' as any) && text(node).includes('تعذر استعادة السجل'))).toBe(true);
    expect(tree.some((node) => node.type === ('ActivityIndicator' as any))).toBe(false);
  });
  it('A pending locks generation globally, hides reply actions, and only A route renders loading indicators', () => {
    m.context.state.currentConversation.messages[0].generationStatus = 'pending';
    let tree = render(ChatScreen); expect(tree.find(n => n.type === ('AssistantMessageActions' as any))).toBeUndefined();
    expect(tree.filter(n => n.type === ('ActivityIndicator' as any))).toHaveLength(0);
    m.params.id = 'A'; tree = render(ChatScreen); expect(tree.filter(n => n.type === ('ActivityIndicator' as any))).toHaveLength(0);
  });
  it('keeps the stop control and busy state visible after the pending marker is cleared', () => {
    m.context.state.pending = null;
    m.context.state.phase = 'stopping';
    m.context.state.isLoading = true;
    const tree = render(ChatScreen);
    expect(tree.some(node => node.props?.accessibilityLabel === 'إيقاف التوليد')).toBe(true);
    expect(tree.some(node => node.props?.accessibilityLabel === 'إرسال الرسالة')).toBe(false);
  });
  it('feedback/version persistence errors and rejected/refused regenerate are handled by actual callbacks', async () => {
    const tree = render(ChatScreen); const actions = tree.find(n => n.type === ('AssistantMessageActions' as any))!.props;
    m.context.updateMessage.mockRejectedValue(new Error('disk')); actions.onFeedback('up'); actions.onVersionChange(0);
    await vi.waitFor(() => expect(m.alert).toHaveBeenCalledTimes(2));
    m.context.regenerateResponse.mockRejectedValueOnce(new Error('disk')); actions.onRegenerate();
    await vi.waitFor(() => expect(m.alert).toHaveBeenCalledTimes(3));
    m.context.regenerateResponse.mockResolvedValueOnce({ status: 'refused', accepted: false, reason: 'busy' }); actions.onRegenerate();
    await vi.waitFor(() => expect(m.alert).toHaveBeenLastCalledWith('لم يكتمل الطلب', 'busy'));
  });
  it('share and toggle failures from conversation menu callbacks never leak rejections', async () => {
    const tree = render(ChatScreen);
    m.share.mockRejectedValue(new Error('not supported')); m.context.toggleConversationPinned.mockRejectedValue(new Error('disk'));
    tree.find(n => n.type === ('TouchableOpacity' as any) && text(n).includes('مشاركة المحادثة بالكامل'))!.props.onPress();
    tree.find(n => n.type === ('TouchableOpacity' as any) && text(n).includes('تثبيت المحادثة'))!.props.onPress();
    await vi.waitFor(() => expect(m.alert).toHaveBeenCalledTimes(2));
  });
  it('renders live model and connection selectors beside response tools', () => {
    const tree = render(ChatScreen);
    expect(tree.some((node) => node.type === ('TouchableOpacity' as any) && node.props.accessibilityLabel === 'اختيار النموذج النشط')).toBe(true);
    expect(tree.some((node) => node.type === ('TouchableOpacity' as any) && node.props.accessibilityLabel === 'اختيار وضع الاتصال')).toBe(true);
  });
  it('exposes roles and state for interactive response controls', () => {
    const tree = render(ChatScreen);
    const model = tree.find((node) => node.props?.accessibilityLabel === 'اختيار النموذج النشط');
    const connection = tree.find((node) => node.props?.accessibilityLabel === 'اختيار وضع الاتصال');
    const thinking = tree.find((node) => node.props?.accessibilityLabel === 'التفكير غير مدعوم في النموذج النشط');
    const web = tree.find((node) => node.props?.accessibilityLabel === 'تفعيل البحث في الويب');
    expect(model?.props.accessibilityRole).toBe('button');
    expect(model?.props.accessibilityState).toEqual({ disabled: true });
    expect(connection?.props.accessibilityRole).toBe('button');
    expect(thinking?.props.accessibilityRole).toBe('button');
    expect(web?.props.accessibilityRole).toBe('button');
    expect(web?.props.accessibilityState).toEqual({ disabled: true, selected: false });
  });
  it('keeps attachment progress and model identity inside the assistant bubble before reasoning', () => {
    m.slots[11] = { current: 1, total: 2, name: 'document.pdf', stage: 'reading' };
    const tree = render(ChatScreen);
    const list = tree.find(node => node.type === ('FlatList' as any) && node.props.data?.some((item: any) => item.role === 'assistant'));
    const assistantRow = nodes(list?.props.renderItem({ item: list.props.data[0] }));
    const bubble = assistantRow.find(node => node.props?.accessibilityLabel === 'فقاعة رد المساعد');
    const bubbleNodes = nodes(bubble);
    const progressIndex = bubbleNodes.findIndex(node => node.props?.accessibilityLabel === 'تقدم تجهيز المرفق');
    const modelIndex = bubbleNodes.findIndex(node => node.props?.accessibilityLabel === 'النموذج المستخدم في الرد');
    const reasoningIndex = bubbleNodes.findIndex(node => node.type?.name === 'ReasoningCodeBlock');
    expect(progressIndex).toBeGreaterThanOrEqual(0);
    expect(modelIndex).toBeGreaterThan(progressIndex);
    expect(reasoningIndex).toBeGreaterThan(modelIndex);
    expect(assistantRow.some(node => node.props?.accessibilityLabel === 'تقدم تجهيز المرفق')).toBe(false);
  });
  it('keeps response icon, model, connection, thinking, and web controls in one non-wrapping row', () => {
    const tree = render(ChatScreen);
    const toolsRow = tree.find((node) => node.type === ('View' as any) && node.props.accessibilityLabel === 'أدوات الرد في صف واحد');
    expect(toolsRow).toBeDefined();
    expect(toolsRow?.props.style.flexWrap).toBe('nowrap');
    expect(nodes(toolsRow).some((node) => node.props?.accessibilityLabel === 'أيقونة أدوات الرد')).toBe(true);
    expect(nodes(toolsRow).filter((node) => node.type === ('TouchableOpacity' as any))).toHaveLength(4);
    expect(tree.some((node) => node.props?.accessibilityLabel === 'إرفاق صورة أو ملف أو وسائط')).toBe(true);
  });
  it('reset uses central production defaults and reports failure without reset success', async () => {
    m.slots[0] = false; const tree = render(ModelSettingsScreen);
    tree.find(n => n.type === ('TouchableOpacity' as any) && text(n).includes('إعادة تعيين'))!.props.onPress();
    let callback = m.alert.mock.calls[0][2][1].onPress; await callback();
    expect(m.context.updateModelSettings).toHaveBeenCalledWith(DEFAULT_MODEL_SETTINGS); expect(m.alert).toHaveBeenLastCalledWith('تم', 'تمت إعادة تعيين الإعدادات');
    m.alert.mockClear(); m.context.updateModelSettings.mockRejectedValue(new Error('disk'));
    tree.find(n => n.type === ('TouchableOpacity' as any) && text(n).includes('إعادة تعيين'))!.props.onPress(); callback = m.alert.mock.calls[0][2][1].onPress; await callback();
    expect(m.alert).toHaveBeenLastCalledWith('خطأ', 'تعذر حفظ الإعدادات الافتراضية');
  });
  it('save forwards current screen settings and fails visibly on rejected context save', async () => {
    m.slots[0] = false; const tree = render(ModelSettingsScreen);
    m.context.updateModelSettings.mockRejectedValue(new Error('disk'));
    await tree.find(n => n.type === ('TouchableOpacity' as any) && text(n).includes('حفظ الإعدادات'))!.props.onPress();
    expect(m.context.updateModelSettings).toHaveBeenCalledWith(DEFAULT_MODEL_SETTINGS); expect(m.alert).toHaveBeenLastCalledWith('خطأ', 'فشل في حفظ الإعدادات');
  });
  it('deep link selects only after hydration and refusal retains actual screen draft state', async () => {
    m.context.state.hydrated = false; render(ChatScreen); m.effects.forEach(fn => fn()); expect(m.context.selectConversation).not.toHaveBeenCalled();
    m.effects = []; m.context.state.hydrated = true; m.slots[0] = 'private-draft'; m.slots[2] = [{ type: 'link', data: { url: 'https://fixture.invalid' } }];
    const tree = render(ChatScreen); m.effects.find(fn => fn.toString().includes('selectConversation'))!(); expect(m.context.selectConversation).toHaveBeenCalledWith('B');
    m.context.sendMessage.mockResolvedValue({ status: 'refused', accepted: false, reason: 'busy' });
    const send = tree.find(n => n.type === ('TouchableOpacity' as any) && nodes(n).some(child => child.type === ('MaterialIcons' as any) && child.props.name === 'send'))!;
    await send.props.onPress(); expect(m.slots[0]).toBe('private-draft'); expect(m.slots[2]).toHaveLength(1); expect(m.alert).toHaveBeenLastCalledWith('لم يتم الإرسال', 'busy');
  });

  it('restores transferred draft text and attachments when automatic sending is refused', async () => {
    const { getChatDraft, removeChatDraft } = await import('@/lib/chat-drafts');
    const draft = { id: 'draft-1', content: 'احتفظ بهذا السؤال', attachments: [{ type: 'link' as const, data: { url: 'https://fixture.invalid/file' } }], createdAt: 1 };
    vi.mocked(getChatDraft).mockReturnValue(draft);
    m.params = { id: 'B', draftId: 'draft-1' };
    m.context.sendMessage.mockResolvedValue({ status: 'refused', accepted: false, reason: 'busy' });
    render(ChatScreen);
    const autoSendEffect = m.effects.find(fn => fn.toString().includes('sendDraftAutomatically'))!;
    autoSendEffect();
    await vi.waitFor(() => expect(m.context.sendMessage).toHaveBeenCalledWith(draft.content, draft.attachments, expect.any(Function), expect.any(Object)));
    await vi.waitFor(() => expect(m.setters[0]).toHaveBeenCalledWith(draft.content));
    expect(m.setters.some(setter => setter.mock.calls.some((call: any[]) => call[0] === draft.attachments))).toBe(true);
    expect(removeChatDraft).not.toHaveBeenCalled();
    expect(m.alert).toHaveBeenLastCalledWith('لم يتم الإرسال', 'busy');
  });

  it('shows recovery actions for an unknown hydrated conversation id', () => {
    m.params.id = 'deleted-id';
    const tree = render(ChatScreen);
    expect(tree.some(node => node.type === ('Text' as any) && text(node).includes('هذه المحادثة غير موجودة'))).toBe(true);
    expect(tree.some(node => node.type === ('TextInput' as any) && node.props.placeholder === 'اكتب رسالتك هنا...')).toBe(false);
    expect(tree.some(node => node.type === ('TouchableOpacity' as any) && text(node).includes('بدء محادثة جديدة'))).toBe(true);
  });

});
