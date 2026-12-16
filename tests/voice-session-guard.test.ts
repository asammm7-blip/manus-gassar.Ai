import { beforeEach, describe, expect, it, vi } from 'vitest';
import VoiceScreen from '@/app/voice';

const voiceTest = vi.hoisted(() => ({
  slots: [] as any[],
  index: 0,
  refs: [] as any[],
  refIndex: 0,
  events: {} as Record<string, (event?: any) => void>,
  alert: vi.fn(),
  startRecognition: vi.fn(),
  stopRecognition: vi.fn(),
  abortRecognition: vi.fn(),
  routerBack: vi.fn(),
  context: {} as any,
}));

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<any>();
  const hooks = {
    useState: (initial: any) => {
      const index = voiceTest.index++;
      if (!(index in voiceTest.slots)) voiceTest.slots[index] = typeof initial === 'function' ? initial() : initial;
      const setState = (value: any) => {
        voiceTest.slots[index] = typeof value === 'function' ? value(voiceTest.slots[index]) : value;
      };
      return [voiceTest.slots[index], setState];
    },
    useRef: (initial: any) => { const index = voiceTest.refIndex++; if (!(index in voiceTest.refs)) voiceTest.refs[index] = { current: initial }; return voiceTest.refs[index]; },
    useEffect: () => undefined,
    useCallback: (callback: any) => callback,
  };
  return { ...actual, ...hooks, default: { ...actual.default, ...hooks } };
});

vi.mock('react-native', () => ({
  View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity', ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: any) => styles },
  Animated: {
    Value: class { setValue() {} stopAnimation() {} },
    timing: () => ({ start: () => undefined }),
    sequence: () => ({ start: () => undefined }),
    loop: () => ({ start: () => undefined }),
  },
  Platform: { OS: 'android' },
  Alert: { alert: voiceTest.alert },
}));
vi.mock('expo-router', () => ({ useRouter: () => ({ back: voiceTest.routerBack, push: vi.fn() }) }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
vi.mock('@expo/vector-icons', () => ({ MaterialIcons: 'MaterialIcons' }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('@/hooks/use-colors', () => ({ useColors: () => ({ background: '#F8F9FA' }) }));
vi.mock('@/lib/chat-context', () => ({ useChatContext: () => voiceTest.context }));
vi.mock('expo-speech-recognition', () => ({
  useSpeechRecognitionEvent: (name: string, callback: (event?: any) => void) => { voiceTest.events[name] = callback; },
  ExpoSpeechRecognitionModule: {
    requestPermissionsAsync: vi.fn().mockResolvedValue({ granted: true }),
    isRecognitionAvailable: () => true,
    start: voiceTest.startRecognition,
    stop: voiceTest.stopRecognition,
    abort: voiceTest.abortRecognition,
  },
}));
vi.mock('expo-network', () => ({ getNetworkStateAsync: vi.fn().mockResolvedValue({ isConnected: true }) }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn().mockResolvedValue('false') } }));
vi.mock('gassar-device-telemetry', () => ({
  startVoiceService: vi.fn().mockResolvedValue(undefined),
  stopVoiceService: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/android-speech-settings', () => ({ openSpeechRecognitionSettings: vi.fn() }));
vi.mock('@/lib/chat-drafts', () => ({ createChatDraft: vi.fn(), chatDraftRoute: vi.fn() }));
vi.mock('@/lib/tts-service', () => ({ getTtsSettings: vi.fn(), speakResponse: vi.fn(), stopSpeaking: vi.fn() }));
vi.mock('@/src/audio/mode-capability-resolver', () => ({ resolveSpeechRoute: () => ({ allowed: true, source: 'local' }) }));
vi.mock('@/lib/speech-engine-service', () => ({
  checkLocalSpeechRecognition: vi.fn().mockResolvedValue({ status: 'ready', defaultService: 'fixture.speech' }),
  getPreferredArabicRecognitionLocale: vi.fn().mockResolvedValue('ar-SA'),
}));
vi.mock('@/lib/voice/live-voice-conversation-engine', () => ({
  LiveVoiceConversationEngine: class { start() {} end() {} beginTurn() { return { turnId: 1 }; } },
}));

function nodes(tree: any): any[] {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...nodes(tree.props?.children)];
}

beforeEach(() => {
  voiceTest.slots = [];
  voiceTest.index = 0;
  voiceTest.refs = [];
  voiceTest.refIndex = 0;
  voiceTest.events = {};
  voiceTest.alert.mockReset();
  voiceTest.startRecognition.mockReset();
  voiceTest.stopRecognition.mockReset();
  voiceTest.abortRecognition.mockReset();
  voiceTest.routerBack.mockReset();
  voiceTest.context = {
    state: { connectionMode: 'local' },
    createNewConversation: vi.fn(() => 'conversation-1'),
    sendMessage: vi.fn(),
    selectConversation: vi.fn(),
  };
});

describe('VoiceScreen recognition event ownership', () => {
  it('labels the voice navigation and recording controls with their current state', () => {
    const tree = nodes(VoiceScreen());
    const close = tree.find(node => node.props?.accessibilityLabel === 'إغلاق المحادثة الصوتية');
    const record = tree.find(node => node.props?.accessibilityLabel === 'بدء التسجيل');
    const chat = tree.find(node => node.props?.accessibilityLabel === 'إرسال الرد إلى المحادثة النصية');
    expect(close?.props.accessibilityRole).toBe('button');
    expect(record?.props.accessibilityRole).toBe('button');
    expect(record?.props.accessibilityState).toEqual({ busy: false, disabled: false });
    expect(chat?.props.accessibilityRole).toBe('button');
    expect(chat?.props.accessibilityState).toEqual({ disabled: true });
  });

  it('keeps the recognition session alive until the final result arrives after stop is requested', async () => {
    const initialTree = nodes(VoiceScreen());
    const initialMainButton = initialTree.find(node => node.type === 'TouchableOpacity'
      && nodes(node.props.children).some(child => child.type === 'MaterialIcons' && child.props.name === 'mic'));
    expect(initialMainButton).toBeDefined();

    await initialMainButton.props.onPress();
    expect(voiceTest.startRecognition).toHaveBeenCalledTimes(1);

    voiceTest.index = 0;
    voiceTest.refIndex = 0;
    const listeningTree = nodes(VoiceScreen());
    const stopButton = listeningTree.find(node => node.type === 'TouchableOpacity'
      && nodes(node.props.children).some(child => child.type === 'MaterialIcons' && child.props.name === 'stop'));
    expect(stopButton).toBeDefined();
    stopButton.props.onPress();

    expect(voiceTest.stopRecognition).toHaveBeenCalledTimes(1);
    voiceTest.events.result?.({ isFinal: true, results: [{ transcript: 'النص النهائي بعد الإيقاف' }] });
    expect(voiceTest.slots[1]).toBe('النص النهائي بعد الإيقاف');

    voiceTest.events.end?.();
    expect(voiceTest.slots[0]).toBe('idle');
  });

  it('ignores late STT start and transcript callbacks after the voice session ends', async () => {
    const tree = nodes(VoiceScreen());
    const mainButton = tree.find(node => node.type === 'TouchableOpacity'
      && nodes(node.props.children).some(child => child.type === 'MaterialIcons' && child.props.name === 'mic'));
    const closeButton = tree.find(node => node.type === 'TouchableOpacity'
      && nodes(node.props.children).some(child => child.type === 'MaterialIcons' && child.props.name === 'keyboard-arrow-down'));
    expect(mainButton).toBeDefined();
    expect(closeButton).toBeDefined();

    await mainButton.props.onPress();
    expect(voiceTest.startRecognition).toHaveBeenCalledTimes(1);
    expect(voiceTest.slots[0]).toBe('listening');

    closeButton.props.onPress();
    expect(voiceTest.slots[0]).toBe('idle');
    voiceTest.events.start?.();
    voiceTest.events.result?.({ isFinal: true, results: [{ transcript: 'نتيجة متأخرة' }] });

    expect(voiceTest.slots[0]).toBe('idle');
    expect(voiceTest.slots[1]).toBe('');
    expect(voiceTest.routerBack).toHaveBeenCalledTimes(1);
  });
});
