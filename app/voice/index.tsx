import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Platform,
  ScrollView,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { useChatContext } from '@/lib/chat-context';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { openSpeechRecognitionSettings } from '@/lib/android-speech-settings';
import { createChatDraft, chatDraftRoute } from '@/lib/chat-drafts';
import { getTtsSettings, shouldReadResponseAutomatically, speakResponse, stopSpeaking } from '@/lib/tts-service';
import * as Network from 'expo-network';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resolveSpeechRoute } from '@/src/audio/mode-capability-resolver';
import { checkLocalSpeechRecognition, getPreferredArabicRecognitionLocale } from '@/lib/speech-engine-service';
import { normalizeArabicTranscript, selectBestTranscript } from '@/lib/voice/speech-result';
import { LiveVoiceConversationEngine } from '@/lib/voice/live-voice-conversation-engine';
import { AsyncSessionGuard, type IsCurrentSession } from '@/lib/async-session-guard';

type VoiceState = 'idle' | 'listening' | 'processing' | 'speaking';

export default function VoiceScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { state, createNewConversation, sendMessage, selectConversation } = useChatContext();
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [aiResponse, setAiResponse] = useState('');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [handsFreeEnabled] = useState(true);
  const speechSessionRef = useRef(false);
  const asyncSessionGuardRef = useRef(new AsyncSessionGuard());
  const recognitionSessionGuardRef = useRef<IsCurrentSession | null>(null);
  const liveVoiceEngineRef = useRef(new LiveVoiceConversationEngine());
  const liveSessionIdRef = useRef<string | null>(null);
  const liveTurnIdRef = useRef(0);
  const finalTranscriptPendingRef = useRef(false);
  const autoResumeRef = useRef(false);
  const nativeVoiceServiceStartedRef = useRef(false);

  // Animations
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const wave1 = useRef(new Animated.Value(0.3)).current;
  const wave2 = useRef(new Animated.Value(0.5)).current;
  const wave3 = useRef(new Animated.Value(0.7)).current;
  const wave4 = useRef(new Animated.Value(0.4)).current;
  const wave5 = useRef(new Animated.Value(0.6)).current;

  const isDark = colors.background === '#0D0D1A';

  const startNativeVoiceSession = useCallback(async (sessionId: string, isCurrent: IsCurrentSession) => {
    if (Platform.OS !== 'android' || nativeVoiceServiceStartedRef.current) return;
    const native = await import('gassar-device-telemetry');
    if (!isCurrent()) return;
    try {
      await native.startVoiceService(sessionId);
    } catch (error) {
      // The bridge can time out after Android accepted the start request.
      // Stop unconditionally because the JS started flag is not set yet.
      try { await native.stopVoiceService(); } catch { /* best-effort startup rollback */ }
      throw error;
    }
    if (!isCurrent()) {
      // The user may cancel while Android is starting the foreground service.
      // Stop it here because the normal cancellation path may have run before
      // nativeVoiceServiceStartedRef was set.
      await native.stopVoiceService();
      return;
    }
    nativeVoiceServiceStartedRef.current = true;
  }, []);

  const stopNativeVoiceSession = useCallback(async () => {
    if (Platform.OS !== 'android' || !nativeVoiceServiceStartedRef.current) return;
    nativeVoiceServiceStartedRef.current = false;
    const native = await import('gassar-device-telemetry');
    await native.stopVoiceService();
  }, []);

  useSpeechRecognitionEvent('start', () => {
    if (recognitionSessionGuardRef.current?.()) setVoiceState('listening');
  });
  useSpeechRecognitionEvent('result', (event) => {
    if (!recognitionSessionGuardRef.current?.()) return;
    const result = normalizeArabicTranscript(selectBestTranscript(event));
    if (!result) return;
    if (event.isFinal) {
      setTranscript(result);
      setInterimTranscript('');
      finalTranscriptPendingRef.current = true;
    } else {
      setInterimTranscript(result);
    }
  });
  useSpeechRecognitionEvent('end', () => {
    if (!recognitionSessionGuardRef.current?.()) return;
    recognitionSessionGuardRef.current = null;
    speechSessionRef.current = false;
    setVoiceState('idle');
  });
  useSpeechRecognitionEvent('error', (event) => {
    if (!recognitionSessionGuardRef.current?.()) return;
    recognitionSessionGuardRef.current = null;
    speechSessionRef.current = false;
    autoResumeRef.current = false;
    finalTranscriptPendingRef.current = false;
    setInterimTranscript('');
    if (Platform.OS !== 'web') {
      ExpoSpeechRecognitionModule.abort();
      void stopSpeaking();
    }
    const failedSessionId = liveSessionIdRef.current;
    if (failedSessionId) {
      try { liveVoiceEngineRef.current.end(failedSessionId); } catch { /* recognition failure cleanup is idempotent */ }
    }
    liveSessionIdRef.current = null;
    liveTurnIdRef.current = 0;
    void stopNativeVoiceSession();
    setVoiceState('idle');
    if (event.error !== 'aborted' && event.error !== 'no-speech') {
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

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let disposed = false;
    let unsubscribe: () => void = () => undefined;
    void import('gassar-device-telemetry').then((native) => {
      if (disposed) return;
      unsubscribe = native.subscribeVoiceActions(({ action }) => {
        if (action !== 'audioFocusUnavailable' && action !== 'audioFocusLost' && action !== 'destroyed' && action !== 'stopped') return;
        if (action === 'audioFocusUnavailable') {
          Alert.alert(
            'تعذر بدء المحادثة الصوتية',
            'رفض Android طلب التركيز الصوتي أو تعذر منحه. أنهِ أي مكالمة أو جلسة صوتية أخرى ثم حاول مجدداً.',
          );
        }
        asyncSessionGuardRef.current.invalidate();
        recognitionSessionGuardRef.current = null;
        speechSessionRef.current = false;
        autoResumeRef.current = false;
        if (Platform.OS !== 'web') {
          ExpoSpeechRecognitionModule.abort();
          void stopSpeaking();
        }
        const sessionId = liveSessionIdRef.current;
        if (sessionId) {
          try { liveVoiceEngineRef.current.end(sessionId); } catch { /* interruption cleanup is idempotent */ }
        }
        liveSessionIdRef.current = null;
        liveTurnIdRef.current = 0;
        finalTranscriptPendingRef.current = false;
        void stopNativeVoiceSession();
        setInterimTranscript('');
        setVoiceState('idle');
      });
    });
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [stopNativeVoiceSession]);

  useEffect(() => {
    const asyncSessionGuard = asyncSessionGuardRef.current;
    return () => {
      asyncSessionGuard.dispose();
      recognitionSessionGuardRef.current = null;
      if (Platform.OS !== 'web' && speechSessionRef.current) ExpoSpeechRecognitionModule.abort();
      if (Platform.OS !== 'web') void stopSpeaking();
      void stopNativeVoiceSession();
    };
  }, [stopNativeVoiceSession]);

  // Pulse animation for the main button
  useEffect(() => {
    if (voiceState === 'listening') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.2, duration: 600, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
        ])
      ).start();

      // Wave animations
      const animateWave = (anim: Animated.Value, delay: number) => {
        Animated.loop(
          Animated.sequence([
            Animated.timing(anim, { toValue: 1, duration: 400 + delay, useNativeDriver: true }),
            Animated.timing(anim, { toValue: 0.2, duration: 400 + delay, useNativeDriver: true }),
          ])
        ).start();
      };

      animateWave(wave1, 0);
      animateWave(wave2, 80);
      animateWave(wave3, 160);
      animateWave(wave4, 240);
      animateWave(wave5, 320);
    } else {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(1);
      wave1.stopAnimation(); wave1.setValue(0.3);
      wave2.stopAnimation(); wave2.setValue(0.5);
      wave3.stopAnimation(); wave3.setValue(0.7);
      wave4.stopAnimation(); wave4.setValue(0.4);
      wave5.stopAnimation(); wave5.setValue(0.6);
    }
  }, [voiceState, pulseAnim, wave1, wave2, wave3, wave4, wave5]);

  const toggleRecording = useCallback(async () => {
    if (isMuted) {
      Alert.alert('الميكروفون مكتوم', 'ألغِ كتم الميكروفون أولاً ثم ابدأ التحدث.');
      return;
    }
    if (voiceState === 'speaking') {
      asyncSessionGuardRef.current.invalidate();
      autoResumeRef.current = false;
      if (Platform.OS !== 'web') void stopSpeaking();
      const speakingSessionId = liveSessionIdRef.current;
      if (speakingSessionId) {
        try {
          liveVoiceEngineRef.current.finishSpeaking(speakingSessionId, liveTurnIdRef.current);
        } catch {
          // The session may have ended while speech output was being stopped.
        }
      }
      setVoiceState('idle');
      return;
    }
    if (voiceState === 'processing') return;
    if (voiceState === 'listening') {
      // stop() can emit the final recognition result before the end event.
      // Keep the session guard alive until "end" so the last transcript is not lost.
      ExpoSpeechRecognitionModule.stop();
      return;
    }

    const isCurrent = asyncSessionGuardRef.current.begin();
    try {
      setTranscript('');
      setInterimTranscript('');
      setAiResponse('');
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!isCurrent()) return;
      if (!permission.granted) {
        Alert.alert('صلاحية الإدخال الصوتي', 'اسمح للتطبيق باستخدام الميكروفون والتعرف على الكلام من إعدادات Android.');
        return;
      }
      if (Platform.OS === 'android' && !ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
        Alert.alert('محرك التعرف غير متاح', 'فعّل Google Speech أو محرك التعرف الصوتي الافتراضي من إعدادات Android.');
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
        Alert.alert('تعذر تشغيل المحادثة الصوتية', route.userMessageAr || 'لا يوجد مسار صوتي جاهز.', [
          { text: 'إلغاء', style: 'cancel' },
          { text: 'إعدادات محرك الكلام', onPress: () => void openSpeechRecognitionSettings() },
        ]);
        return;
      }
      const recognitionLocale = Platform.OS === 'android'
        ? await getPreferredArabicRecognitionLocale({ requireInstalled: route.source === 'local', androidRecognitionServicePackage: androidService })
        : 'ar-SA';
      if (!isCurrent()) return;
      const sessionId = liveSessionIdRef.current ?? `voice-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      liveSessionIdRef.current = sessionId;
      await startNativeVoiceSession(sessionId, isCurrent);
      if (!isCurrent()) return;
      liveVoiceEngineRef.current.start(sessionId);
      recognitionSessionGuardRef.current = isCurrent;
      speechSessionRef.current = true;
      setVoiceState('listening');
      ExpoSpeechRecognitionModule.start({
        lang: recognitionLocale,
        interimResults: true,
        maxAlternatives: 1,
        continuous: false,
        ...(Platform.OS === 'android' ? {
          ...(androidService ? { androidRecognitionServicePackage: androidService } : {}),
          requiresOnDeviceRecognition: route.source === 'local',
          androidIntentOptions: {
            EXTRA_PREFER_OFFLINE: route.source === 'local',
            EXTRA_LANGUAGE_MODEL: 'free_form',
          },
        } : {}),
      });
    } catch (error) {
      recognitionSessionGuardRef.current = null;
      speechSessionRef.current = false;
      autoResumeRef.current = false;
      const failedSessionId = liveSessionIdRef.current;
      if (failedSessionId) {
        try { liveVoiceEngineRef.current.end(failedSessionId); } catch { /* startup cleanup is idempotent */ }
      }
      liveSessionIdRef.current = null;
      liveTurnIdRef.current = 0;
      finalTranscriptPendingRef.current = false;
      await stopNativeVoiceSession();
      if (!isCurrent()) return;
      setVoiceState('idle');
      Alert.alert('تعذر تشغيل الإدخال الصوتي', `تحقق من تثبيت محرك Google Speech وحزمة العربية المحلية.\n${String(error)}`);
    }
  }, [isMuted, startNativeVoiceSession, state.connectionMode, stopNativeVoiceSession, voiceState]);

  useEffect(() => {
    if (voiceState === 'idle' && autoResumeRef.current && handsFreeEnabled && !isMuted) {
      autoResumeRef.current = false;
      void toggleRecording();
    }
  }, [handsFreeEnabled, isMuted, toggleRecording, voiceState]);

  const handleSendToChat = useCallback(() => {
    if (transcript) {
      let convId = conversationId;
      if (!convId) {
        convId = createNewConversation();
        setConversationId(convId);
      }
      if (!convId) return;
      try { const draftId = createChatDraft(transcript); router.push(chatDraftRoute(convId, draftId) as any); }
      catch { Alert.alert('خطأ', 'تعذر نقل المسودة؛ نصك ما زال موجوداً.'); }
    }
  }, [conversationId, createNewConversation, router, transcript]);

  const handleSendVoiceMessage = useCallback(async () => {
    if (transcript) {
      const isCurrent = asyncSessionGuardRef.current.begin();
      let convId = conversationId;
      if (!convId) {
        convId = createNewConversation();
        setConversationId(convId);
      }
      if (!convId) return;
      selectConversation(convId);
      const sessionId = liveSessionIdRef.current;
      if (sessionId && finalTranscriptPendingRef.current) {
        try {
          liveTurnIdRef.current = liveVoiceEngineRef.current.beginTurn(sessionId).turnId;
        } catch {
          finalTranscriptPendingRef.current = false;
        }
      }
      finalTranscriptPendingRef.current = false;
      setVoiceState('processing');
      let startedSpeaking = false;
      try {
        const result = await sendMessage(transcript);
        if (!isCurrent()) return;
        if (result.status === 'complete') {
          setTranscript('');
          setAiResponse(result.message.content);
          if (Platform.OS !== 'web' && !isMuted) {
            const ttsSettings = await getTtsSettings();
            if (!isCurrent()) return;
            if (!shouldReadResponseAutomatically(ttsSettings)) {
              if (liveSessionIdRef.current) {
                try { liveVoiceEngineRef.current.finishTurn(liveSessionIdRef.current, liveTurnIdRef.current); } catch { /* stale session cleanup is best effort */ }
              }
              if (handsFreeEnabled && liveSessionIdRef.current) autoResumeRef.current = true;
              setVoiceState('idle');
              return;
            }
            startedSpeaking = true;
            if (liveSessionIdRef.current) {
              try { liveVoiceEngineRef.current.beginSpeaking(liveSessionIdRef.current, liveTurnIdRef.current); } catch { /* stale session is handled by the UI state */ }
            }
            setVoiceState('speaking');
            await speakResponse(result.message.content, ttsSettings);
            if (!isCurrent()) return;
            if (liveSessionIdRef.current) {
              try { liveVoiceEngineRef.current.finishSpeaking(liveSessionIdRef.current, liveTurnIdRef.current); } catch { /* cleanup remains best effort */ }
            }
            if (handsFreeEnabled) autoResumeRef.current = true;
            setVoiceState('idle');
          } else {
            if (liveSessionIdRef.current) {
              try { liveVoiceEngineRef.current.finishTurn(liveSessionIdRef.current, liveTurnIdRef.current); } catch { /* stale session cleanup is best effort */ }
            }
            setVoiceState('idle');
          }
        }
        else {
          if (liveSessionIdRef.current) {
            try { liveVoiceEngineRef.current.finishTurn(liveSessionIdRef.current, liveTurnIdRef.current); } catch { /* stale session cleanup is best effort */ }
          }
          Alert.alert('لم يكتمل الطلب', result.reason);
        }
      } catch (error) {
        if (!isCurrent()) return;
        const detail = error instanceof Error ? error.message : String(error);
        Alert.alert('تعذر تشغيل المحادثة الصوتية', detail || 'تعذر إرسال النص أو تشغيل محرك الكلام؛ أعد المحاولة.');
        if (!startedSpeaking && liveSessionIdRef.current) {
          try {
            liveVoiceEngineRef.current.finishTurn(liveSessionIdRef.current, liveTurnIdRef.current);
          } catch {
            // The session may have ended while the request was settling.
          }
        }
        if (startedSpeaking) {
          // A rejected TTS promise must not leave either the screen or engine in speaking.
          // Do not auto-resume recognition after an audio-output failure.
          autoResumeRef.current = false;
          const failedSpeechSessionId = liveSessionIdRef.current;
          if (failedSpeechSessionId) {
            try {
              liveVoiceEngineRef.current.finishSpeaking(failedSpeechSessionId, liveTurnIdRef.current);
            } catch {
              // The session may have ended while TTS was settling.
            }
          }
          setVoiceState('idle');
        }
      }
      finally { if (isCurrent() && !startedSpeaking) setVoiceState('idle'); }
    } else {
      Alert.alert('تنبيه', 'يرجى التحدث أولاً');
    }
  }, [conversationId, createNewConversation, handsFreeEnabled, isMuted, selectConversation, sendMessage, transcript]);

  useEffect(() => {
    if (handsFreeEnabled && finalTranscriptPendingRef.current && transcript && (voiceState === 'listening' || voiceState === 'idle')) {
      void handleSendVoiceMessage();
    }
  }, [handsFreeEnabled, handleSendVoiceMessage, transcript, voiceState]);

  const toggleMute = useCallback(() => {
    if (isMuted) { setIsMuted(false); return; }
    asyncSessionGuardRef.current.invalidate();
    recognitionSessionGuardRef.current = null;
    speechSessionRef.current = false;
    autoResumeRef.current = false;
    finalTranscriptPendingRef.current = false;
    setInterimTranscript('');
    if (Platform.OS !== 'web') {
      ExpoSpeechRecognitionModule.abort();
      void stopSpeaking();
    }
    const sessionId = liveSessionIdRef.current;
    if (sessionId) {
      try { liveVoiceEngineRef.current.end(sessionId); } catch { /* mute cleanup is best effort */ }
    }
    liveSessionIdRef.current = null;
    liveTurnIdRef.current = 0;
    void stopNativeVoiceSession();
    setIsMuted(true);
    setVoiceState('idle');
  }, [isMuted, stopNativeVoiceSession]);

  const endSession = useCallback(() => {
    asyncSessionGuardRef.current.invalidate();
    recognitionSessionGuardRef.current = null;
    speechSessionRef.current = false;
    autoResumeRef.current = false;
    if (liveSessionIdRef.current) {
      try { liveVoiceEngineRef.current.end(liveSessionIdRef.current); } catch { /* session cleanup is idempotent */ }
    }
    liveSessionIdRef.current = null;
    if (Platform.OS !== 'web') { ExpoSpeechRecognitionModule.abort(); void stopSpeaking(); }
    void stopNativeVoiceSession();
    setVoiceState('idle');
    router.back();
  }, [router, stopNativeVoiceSession]);

  const replayResponse = useCallback(async () => {
    if (Platform.OS === 'web' || !aiResponse || isMuted || voiceState !== 'idle' || speechSessionRef.current || finalTranscriptPendingRef.current) return;
    const isCurrent = asyncSessionGuardRef.current.begin();
    let startedPlayback = false;
    try {
      const settings = await getTtsSettings();
      if (!isCurrent()) return;
      const sessionId = liveSessionIdRef.current;
      if (sessionId) liveVoiceEngineRef.current.beginReplay(sessionId);
      startedPlayback = true;
      setVoiceState('speaking');
      await speakResponse(aiResponse, settings);
      if (!isCurrent()) return;
      if (sessionId) {
        try { liveVoiceEngineRef.current.finishSpeaking(sessionId, liveTurnIdRef.current); } catch { /* session may have ended during playback */ }
      }
      if (handsFreeEnabled && sessionId) autoResumeRef.current = true;
      setVoiceState('idle');
    } catch (error) {
      if (!isCurrent()) return;
      autoResumeRef.current = false;
      if (startedPlayback && liveSessionIdRef.current) {
        try { liveVoiceEngineRef.current.finishSpeaking(liveSessionIdRef.current, liveTurnIdRef.current); } catch { /* playback cleanup is best effort */ }
      }
      setVoiceState('idle');
      Alert.alert('تعذر تشغيل الرد الصوتي', error instanceof Error ? error.message : 'تحقق من إعدادات محرك تحويل النص إلى كلام.');
    }
  }, [aiResponse, handsFreeEnabled, isMuted, voiceState]);

  const getStateLabel = () => {
    switch (voiceState) {
      case 'idle': return 'اضغط للتحدث';
      case 'listening': return 'جاري الاستماع...';
      case 'processing': return 'جاري المعالجة...';
      case 'speaking': return 'Gassar.AI يتحدث...';
    }
  };

  const getStateColor = () => {
    switch (voiceState) {
      case 'idle': return ['#4285F4', '#7C4DFF'];
      case 'listening': return ['#EA4335', '#FF6B6B'];
      case 'processing': return ['#FBBC04', '#FF9800'];
      case 'speaking': return ['#34A853', '#00BCD4'];
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA' }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity style={styles.closeButton} onPress={endSession} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="إغلاق المحادثة الصوتية">
          <MaterialIcons name="keyboard-arrow-down" size={28} color={isDark ? '#E8EAED' : '#202124'} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>
          المحادثة الصوتية
        </Text>
        <TouchableOpacity
          style={styles.chatButton}
          onPress={handleSendToChat}
          disabled={!transcript}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="إرسال الرد إلى المحادثة النصية"
          accessibilityState={{ disabled: !transcript }}
        >
          <MaterialIcons name="chat" size={22} color={transcript ? '#4285F4' : (isDark ? '#2D2D44' : '#DADCE0')} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* AI Avatar */}
        <View style={styles.avatarSection}>
          <Animated.View style={[styles.pulseRing, {
            transform: [{ scale: pulseAnim }],
            opacity: voiceState === 'listening' ? 0.3 : 0,
            borderColor: '#EA4335',
          }]} />
          <Animated.View style={[styles.pulseRing2, {
            transform: [{ scale: pulseAnim }],
            opacity: voiceState === 'listening' ? 0.2 : 0,
            borderColor: '#EA4335',
          }]} />

          <LinearGradient
            colors={getStateColor() as [string, string]}
            style={styles.mainButton}
          >
            <TouchableOpacity
              style={styles.mainButtonInner}
              onPress={toggleRecording}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={voiceState === 'listening' ? 'إيقاف التسجيل' : voiceState === 'processing' ? 'معالجة التسجيل' : voiceState === 'speaking' ? 'إيقاف الرد الصوتي' : 'بدء التسجيل'}
              accessibilityState={{ busy: voiceState === 'processing', disabled: voiceState === 'processing' }}
            >
              <MaterialIcons
                name={voiceState === 'listening' ? 'stop' : voiceState === 'processing' ? 'hourglass-empty' : voiceState === 'speaking' ? 'volume-up' : 'mic'}
                size={48}
                color="#FFFFFF"
              />
            </TouchableOpacity>
          </LinearGradient>
        </View>

        {/* State Label */}
        <Text style={[styles.stateLabel, { color: isDark ? '#E8EAED' : '#202124' }]}>
          {getStateLabel()}
        </Text>

        {/* Wave Visualizer */}
        {voiceState === 'listening' && (
          <View style={styles.waveContainer}>
            {[wave1, wave2, wave3, wave4, wave5, wave4, wave3, wave2, wave1].map((wave, i) => (
              <Animated.View
                key={i}
                style={[styles.waveBar, {
                  transform: [{ scaleY: wave }],
                  backgroundColor: '#EA4335',
                }]}
              />
            ))}
          </View>
        )}

        <View style={styles.voiceControls}>
          <TouchableOpacity style={[styles.voiceControl, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]} onPress={toggleMute} accessibilityRole="button" accessibilityLabel={isMuted ? 'إلغاء كتم الميكروفون' : 'كتم الميكروفون'} accessibilityState={{ selected: isMuted }}>
            <MaterialIcons name={isMuted ? 'mic-off' : 'mic'} size={22} color={isMuted ? '#EA4335' : '#4285F4'} />
            <Text style={[styles.voiceControlText, { color: isDark ? '#E8EAED' : '#202124' }]}>{isMuted ? 'مكتوم' : 'كتم'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.endControl} onPress={endSession} accessibilityRole="button" accessibilityLabel="إنهاء المحادثة الصوتية">
            <MaterialIcons name="call-end" size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.voiceControl, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]} onPress={() => void replayResponse()} accessibilityRole="button" accessibilityLabel="إعادة تشغيل الرد الصوتي">
            <MaterialIcons name="volume-up" size={22} color="#7C4DFF" />
            <Text style={[styles.voiceControlText, { color: isDark ? '#E8EAED' : '#202124' }]}>إعادة الرد</Text>
          </TouchableOpacity>
        </View>

        {/* Transcript */}
        {transcript || interimTranscript ? (
          <View style={[styles.transcriptCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
            <View style={styles.transcriptHeader}>
              <MaterialIcons name="person" size={18} color="#4285F4" />
              <Text style={[styles.transcriptLabel, { color: '#4285F4' }]}>أنت</Text>
            </View>
            <Text style={[styles.transcriptText, { color: isDark ? '#E8EAED' : '#202124' }]}>
              {transcript}
            </Text>
            {interimTranscript ? (
              <Text style={[styles.transcriptInterim, { color: isDark ? '#A7B0C0' : '#687076' }]}>جاري التعرف: {interimTranscript}</Text>
            ) : (
              <TouchableOpacity disabled={state.isLoading} onPress={() => void handleSendVoiceMessage()} style={{ padding: 12 }} accessibilityRole="button" accessibilityLabel="إرسال النص المراجع" accessibilityState={{ disabled: state.isLoading }}><Text style={{ color: '#4285F4' }}>إرسال السؤال المراجع</Text></TouchableOpacity>
            )}
          </View>
        ) : null}

        {/* AI Response */}
        {aiResponse ? (
          <View style={[styles.responseCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
            <View style={styles.responseHeader}>
              <LinearGradient colors={['#4285F4', '#7C4DFF']} style={styles.responseAvatar}>
                <Text style={styles.responseAvatarText}>G</Text>
              </LinearGradient>
              <Text style={[styles.responseLabel, { color: '#7C4DFF' }]}>Gassar.AI</Text>
              {voiceState === 'speaking' && (
                <View style={[styles.speakingBadge, { backgroundColor: '#34A85320' }]}>
                  <MaterialIcons name="volume-up" size={14} color="#34A853" />
                  <Text style={[styles.speakingText, { color: '#34A853' }]}>يتحدث</Text>
                </View>
              )}
            </View>
            <Text style={[styles.responseText, { color: isDark ? '#E8EAED' : '#202124' }]}>
              {aiResponse}
            </Text>
            <View style={styles.responseActions}>
              <TouchableOpacity style={styles.responseAction} onPress={() => void replayResponse()} accessibilityRole="button" accessibilityLabel="إعادة تشغيل الرد الصوتي">
                <MaterialIcons name="volume-up" size={18} color={isDark ? '#9AA0A6' : '#5F6368'} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.responseAction} onPress={handleSendToChat} accessibilityRole="button" accessibilityLabel="فتح الرد في المحادثة النصية">
                <MaterialIcons name="open-in-new" size={18} color={isDark ? '#9AA0A6' : '#5F6368'} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.responseAction} onPress={handleSendVoiceMessage} accessibilityRole="button" accessibilityLabel="إرسال الرد الصوتي إلى المحادثة">
                <MaterialIcons name="send" size={18} color={isDark ? '#9AA0A6' : '#5F6368'} />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {/* Tips */}
        {voiceState === 'idle' && !transcript && (
          <View style={styles.tipsSection}>
            <Text style={[styles.tipsTitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
              نصائح للمحادثة الصوتية
            </Text>
            {[
              'تحدث بوضوح وببطء مناسب',
              'اطرح سؤالاً واحداً في كل مرة',
              'يمكنك إرسال المحادثة إلى الدردشة النصية',
              'يعمل في الوضع الأوفلاين والأونلاين',
            ].map((tip, i) => (
              <View key={i} style={styles.tipRow}>
                <View style={[styles.tipDot, { backgroundColor: '#4285F4' }]} />
                <Text style={[styles.tipText, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>{tip}</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  chatButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  avatarSection: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 40,
    marginBottom: 24,
    width: 200,
    height: 200,
  },
  pulseRing: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 2,
  },
  pulseRing2: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 2,
  },
  mainButton: {
    width: 140,
    height: 140,
    borderRadius: 70,
    shadowColor: '#4285F4',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 12,
  },
  mainButtonInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 70,
  },
  stateLabel: {
    fontSize: 18,
    fontWeight: '500',
    marginBottom: 24,
    textAlign: 'center',
  },
  waveContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 60,
    marginBottom: 24,
  },
  waveBar: {
    width: 4,
    height: 40,
    borderRadius: 2,
  },
  voiceControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    marginBottom: 20,
  },
  voiceControl: {
    minWidth: 76,
    height: 50,
    borderRadius: 18,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    shadowColor: '#000000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  voiceControlText: { fontSize: 10, fontWeight: '600' },
  endControl: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EA4335',
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 5,
  },
  transcriptCard: {
    width: '100%',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    gap: 8,
  },
  transcriptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  transcriptLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  transcriptText: {
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'right',
  },
  transcriptInterim: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'right',
    fontStyle: 'italic',
  },
  responseCard: {
    width: '100%',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    gap: 8,
  },
  responseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  responseAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  responseAvatarText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  responseLabel: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  speakingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  speakingText: {
    fontSize: 11,
    fontWeight: '500',
  },
  responseText: {
    fontSize: 15,
    lineHeight: 24,
    textAlign: 'right',
  },
  responseActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 4,
  },
  responseAction: {
    padding: 4,
  },
  tipsSection: {
    width: '100%',
    marginTop: 16,
    gap: 10,
  },
  tipsTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 4,
    textAlign: 'center',
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tipText: {
    fontSize: 14,
    lineHeight: 20,
    flex: 1,
    textAlign: 'right',
  },
});
