import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { useColors } from '@/hooks/use-colors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const HAS_OPENED_KEY = 'gassar_has_opened_app';
const ONBOARDING_STEPS = [
  { icon: 'auto-awesome', color: '#4285F4', eyebrow: 'GASSAR.AI', title: 'ذكاء اصطناعي يفهمك', body: 'مساعد عربي عصري يجمع المحادثة، التفكير، الأدوات والصوت في تجربة واحدة هادئة وسريعة.' },
  { icon: 'memory', color: '#7C4DFF', eyebrow: 'LOCAL GGUF', title: 'نماذجك تبقى معك', body: 'استورد نماذج GGUF الكبيرة وشغّلها على جهازك بخصوصية كاملة عبر llama.cpp، دون رفع ملفاتك.' },
  { icon: 'hub', color: '#00A896', eyebrow: 'AUTO MODE', title: 'محلي، سحابي، أو تلقائي', body: 'اختر النموذج السحابي المفضل، أو اعمل أوفلاين، أو اترك Gassar.AI يختار المسار الأنسب تلقائياً.' },
  { icon: 'record-voice-over', color: '#E91E63', eyebrow: 'VOICE & FILES', title: 'تحدث وأرفق وانطلق', body: 'استخدم إدخال Android الصوتي، اقرأ الردود بصوت عالٍ، وأرسل الصور والمستندات والروابط داخل المحادثة.' },
  { icon: 'lan', color: '#FF9800', eyebrow: 'YOUR WORKSPACE', title: 'مساحة ذكية قابلة للتوسع', body: 'أدر محادثاتك ونماذجك، وثبّت نموذجك المحلي كخادم آمن لتتصل به أدواتك المفضلة داخل الشبكة.' },
] as const;

export function StartupWelcome() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isDark = colors.background === '#0D0D1A';
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<'onboarding' | 'auto'>('auto');
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(24)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const animateIn = useCallback(() => {
    opacity.setValue(0);
    translateY.setValue(24);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [opacity, translateY]);

  const dismiss = useCallback((persist = false) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 0, duration: 220, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 18, duration: 220, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished) setVisible(false);
    });
    if (persist) void AsyncStorage.setItem(HAS_OPENED_KEY, 'true');
  }, [opacity, translateY]);

  useEffect(() => {
    let mounted = true;
    void AsyncStorage.getItem(HAS_OPENED_KEY).then((value) => {
      if (!mounted) return;
      const isFirst = value !== 'true';
      setMode(isFirst ? 'onboarding' : 'auto');
      setReady(true);
      setVisible(true);
      requestAnimationFrame(animateIn);
      if (!isFirst) timerRef.current = setTimeout(() => dismiss(), 4000);
    }).catch(() => {
      if (mounted) { setReady(true); setVisible(true); setMode('auto'); requestAnimationFrame(animateIn); timerRef.current = setTimeout(() => dismiss(), 4000); }
    });
    return () => { mounted = false; if (timerRef.current) clearTimeout(timerRef.current); };
  }, [animateIn, dismiss]);

  const finishOnboarding = () => dismiss(true);
  const next = () => {
    if (step >= ONBOARDING_STEPS.length - 1) { finishOnboarding(); return; }
    Animated.timing(opacity, { toValue: 0, duration: 140, useNativeDriver: true }).start(() => {
      setStep((current) => current + 1);
      translateY.setValue(12);
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 280, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start();
    });
  };

  if (!ready || !visible) return null;
  const current = ONBOARDING_STEPS[step];
  const autoCard = mode === 'auto';

  return (
    <Modal visible transparent animationType="none" onRequestClose={() => dismiss(mode === 'onboarding')}>
      <View style={[styles.backdrop, autoCard ? styles.autoBackdrop : styles.onboardingBackdrop, { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 14 }]}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => dismiss(mode === 'onboarding')} accessibilityLabel="إغلاق الترحيب" />
        <Animated.View style={{ opacity, transform: [{ translateY }] }}>
          {autoCard ? (
            <View style={[styles.autoCard, { backgroundColor: isDark ? '#151D35' : '#FFFFFF', borderColor: isDark ? '#33456E' : '#DCE6FF' }]}>
              <LinearGradient colors={['#4285F4', '#7C4DFF']} style={styles.autoLogo}><Text style={styles.autoLogoText}>G</Text></LinearGradient>
              <View style={styles.autoCopy}><Text style={[styles.autoTitle, { color: colors.foreground }]}>أهلاً بك في Gassar.AI</Text><Text style={[styles.autoBody, { color: colors.muted }]}>مساحتك الذكية جاهزة. ابدأ فكرة جديدة أو استكمل محادثتك.</Text></View>
              <View style={styles.autoSpark}><MaterialIcons name="auto-awesome" size={17} color="#7C4DFF" /></View>
            </View>
          ) : (
            <LinearGradient colors={isDark ? ['#10162C', '#1C2B55', '#351B56'] : ['#F8FBFF', '#EEF3FF', '#FBF0FF']} style={styles.onboardingCard}>
              <View style={styles.onboardingTop}><Text style={[styles.counter, { color: isDark ? '#A7B5CC' : '#687076' }]}>{step + 1} / {ONBOARDING_STEPS.length}</Text><TouchableOpacity onPress={finishOnboarding} accessibilityLabel="تخطي التعريف"><Text style={styles.skip}>تخطي</Text></TouchableOpacity></View>
              <View style={[styles.featureOrb, { borderColor: `${current.color}55` }]}><View style={[styles.featureOrbCore, { backgroundColor: current.color }]}><MaterialIcons name={current.icon} size={34} color="#FFFFFF" /></View></View>
              <Text style={[styles.eyebrow, { color: current.color }]}>{current.eyebrow}</Text>
              <Text style={[styles.onboardingTitle, { color: colors.foreground }]}>{current.title}</Text>
              <Text style={[styles.onboardingBody, { color: colors.muted }]}>{current.body}</Text>
              <View style={styles.progressRow}>{ONBOARDING_STEPS.map((item, index) => <View key={item.eyebrow} style={[styles.progressDot, { backgroundColor: index === step ? current.color : (isDark ? '#344568' : '#D6DFEF'), width: index === step ? 28 : 7 }]} />)}</View>
              <TouchableOpacity style={[styles.nextButton, { backgroundColor: current.color }]} onPress={next} activeOpacity={0.82}><Text style={styles.nextText}>{step === ONBOARDING_STEPS.length - 1 ? 'ابدأ التجربة' : 'التالي'}</Text><MaterialIcons name="arrow-back" size={20} color="#FFFFFF" /></TouchableOpacity>
            </LinearGradient>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, paddingHorizontal: 18, backgroundColor: 'rgba(7,13,30,0.62)' },
  onboardingBackdrop: { alignItems: 'center', justifyContent: 'center' },
  autoBackdrop: { alignItems: 'center', justifyContent: 'flex-start', paddingTop: 74 },
  onboardingCard: { width: '100%', maxWidth: 430, minHeight: 545, borderRadius: 32, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', shadowColor: '#111827', shadowOffset: { width: 0, height: 14 }, shadowOpacity: 0.3, shadowRadius: 26, elevation: 18 },
  onboardingTop: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  counter: { fontSize: 12, fontWeight: '800' },
  skip: { color: '#4285F4', fontSize: 13, fontWeight: '800' },
  featureOrb: { width: 132, height: 132, borderRadius: 66, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 28, marginBottom: 24 },
  featureOrbCore: { width: 86, height: 86, borderRadius: 30, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-8deg' }], shadowColor: '#172554', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.24, shadowRadius: 15, elevation: 8 },
  eyebrow: { fontSize: 11, fontWeight: '900', letterSpacing: 1.8 },
  onboardingTitle: { fontSize: 27, lineHeight: 35, fontWeight: '900', textAlign: 'center', marginTop: 12 },
  onboardingBody: { fontSize: 14, lineHeight: 23, textAlign: 'center', marginTop: 12, maxWidth: 320, minHeight: 72 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 22, marginBottom: 26 },
  progressDot: { height: 7, borderRadius: 4 },
  nextButton: { width: '100%', minHeight: 54, borderRadius: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  nextText: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' },
  autoCard: { width: '100%', maxWidth: 390, minHeight: 82, borderRadius: 24, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 11, borderWidth: 1, shadowColor: '#0F172A', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 18, elevation: 12 },
  autoLogo: { width: 50, height: 50, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  autoLogoText: { color: '#FFFFFF', fontSize: 27, fontWeight: '900' },
  autoCopy: { flex: 1, alignItems: 'flex-end' },
  autoTitle: { fontSize: 15, fontWeight: '900', textAlign: 'right' },
  autoBody: { fontSize: 11, lineHeight: 17, textAlign: 'right', marginTop: 3 },
  autoSpark: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#F0E9FF', alignItems: 'center', justifyContent: 'center' },
});
