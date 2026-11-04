import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { ScreenContainer } from '@/components/screen-container';
import { useColors } from '@/hooks/use-colors';
import { useChatContext } from '@/lib/chat-context';
import { DEFAULT_LOCAL_SERVER_PORT, localModelServer, type LocalServerState } from '@/lib/local-model-server';

export default function LocalServerScreen() {
  const colors = useColors();
  const router = useRouter();
  const { state } = useChatContext();
  const [serverState, setServerState] = useState<LocalServerState>(localModelServer.getState());
  const [port, setPort] = useState(String(DEFAULT_LOCAL_SERVER_PORT));
  const isDark = colors.background === '#0D0D1A';

  useEffect(() => localModelServer.subscribe(setServerState), []);

  const handleStart = async () => {
    try {
      await localModelServer.start(Number(port));
    } catch (error) {
      Alert.alert('تعذر تشغيل الخادم', String(error));
    }
  };

  const handleStop = () => localModelServer.stop();
  const handlePauseResume = () => serverState.status === 'paused' ? localModelServer.resume() : localModelServer.pause();
  const copy = async (value: string, label: string) => {
    await Clipboard.setStringAsync(value);
    Alert.alert('تم النسخ', `تم نسخ ${label} إلى الحافظة.`);
  };

  return (
    <ScreenContainer containerClassName="bg-background" safeAreaClassName="bg-background">
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 24 }]} keyboardShouldPersistTaps="handled">
          <View style={styles.topBar}>
            <TouchableOpacity style={styles.iconButton} onPress={() => router.back()} accessibilityLabel="رجوع"><MaterialIcons name="arrow-forward" size={22} color={colors.foreground} /></TouchableOpacity>
            <View style={styles.topTitle}><Text style={[styles.title, { color: colors.foreground }]}>خادم النموذج المحلي</Text><Text style={[styles.subtitle, { color: colors.muted }]}>OpenAI-compatible API داخل الشبكة المحلية</Text></View>
            <View style={[styles.statusDot, { backgroundColor: serverState.status === 'running' ? '#34A853' : serverState.status === 'error' ? '#EA4335' : '#A7B0C0' }]} />
          </View>

          <View style={[styles.hero, { backgroundColor: isDark ? '#18233A' : '#EEF4FF', borderColor: isDark ? '#2A3B5D' : '#D8E5FF' }]}>
            <View style={styles.heroIcon}><MaterialIcons name="router" size={28} color="#4285F4" /></View>
            <View style={styles.heroCopy}><Text style={[styles.heroTitle, { color: colors.foreground }]}>{serverState.status === 'running' ? 'الخادم يعمل' : serverState.status === 'paused' ? 'الخادم متوقف مؤقتاً' : 'الخادم متوقف'}</Text><Text style={[styles.heroText, { color: colors.muted }]}>يسمح لتطبيقات مثل Acode وواجهات الدردشة بالاتصال بنموذج GGUF النشط على هذا الهاتف.</Text></View>
          </View>

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>النموذج النشط</Text>
            <View style={styles.modelLine}><MaterialIcons name="memory" size={20} color="#7C4DFF" /><Text style={[styles.modelName, { color: colors.foreground }]} numberOfLines={1}>{state.activeModel?.name || 'لا يوجد نموذج نشط'}</Text></View>
            {!state.activeModel || state.activeModel.source === 'cloud' ? <><Text style={[styles.hint, { color: '#EA4335' }]}>فعّل نموذج GGUF محلياً من شاشة النماذج قبل تشغيل الخادم.</Text><TouchableOpacity style={styles.modelButton} onPress={() => router.push('/models')}><MaterialIcons name="memory" size={17} color="#4285F4" /><Text style={styles.modelButtonText}>فتح نماذج GGUF</Text></TouchableOpacity></> : <Text style={[styles.hint, { color: colors.muted }]}>سيتم تمرير طلبات /v1/chat/completions إلى llama.cpp.</Text>}
          </View>

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>إعدادات الاستماع</Text>
            <Text style={[styles.label, { color: colors.muted }]}>المنفذ المحلي (1024–65535)</Text>
            <TextInput value={port} onChangeText={setPort} editable={serverState.status !== 'running'} keyboardType="number-pad" style={[styles.portInput, { color: colors.foreground, borderColor: colors.border }]} />
            <TouchableOpacity style={[styles.primaryButton, { backgroundColor: serverState.status === 'running' || serverState.status === 'paused' ? '#EA4335' : '#4285F4' }]} onPress={serverState.status === 'running' || serverState.status === 'paused' ? handleStop : () => void handleStart()} disabled={serverState.status === 'starting'}>
              {serverState.status === 'starting' ? <ActivityIndicator color="#FFFFFF" /> : <MaterialIcons name={serverState.status === 'running' || serverState.status === 'paused' ? 'stop' : 'play-arrow'} size={21} color="#FFFFFF" />}
              <Text style={styles.primaryText}>{serverState.status === 'running' || serverState.status === 'paused' ? 'إيقاف الخادم' : 'تشغيل الخادم'}</Text>
            </TouchableOpacity>
            {(serverState.status === 'running' || serverState.status === 'paused') && <TouchableOpacity style={styles.secondaryButton} onPress={handlePauseResume}><MaterialIcons name={serverState.status === 'paused' ? 'play-arrow' : 'pause'} size={20} color="#4285F4" /><Text style={styles.secondaryText}>{serverState.status === 'paused' ? 'استئناف استقبال الطلبات' : 'إيقاف استقبال الطلبات مؤقتاً'}</Text></TouchableOpacity>}
            {serverState.error && <Text style={[styles.error, { color: '#EA4335' }]}>{serverState.error}</Text>}
          </View>

          {(serverState.status === 'running' || serverState.status === 'paused') && <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}> 
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>بيانات الاتصال</Text>
            <InfoRow label="العنوان" value={serverState.url} onCopy={() => void copy(serverState.url, 'العنوان')} colors={colors} />
            <InfoRow label="المسار" value="/v1/chat/completions" onCopy={() => void copy(`${serverState.url}/v1/chat/completions`, 'مسار المحادثة')} colors={colors} />
            <InfoRow label="الرمز" value={serverState.token} onCopy={() => void copy(serverState.token, 'رمز الوصول')} colors={colors} secret />
            <Text style={[styles.securityNote, { color: colors.muted }]}>لا تشارك رمز الوصول. الخادم يستمع على شبكة Wi‑Fi المحلية فقط ويتوقف عند ضغط زر الإيقاف.</Text>
          </View>}

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>إعداد سريع لـ Acode أو عميل OpenAI</Text>
            <Text selectable style={[styles.code, { color: isDark ? '#D9E5FF' : '#244A82', backgroundColor: isDark ? '#111C31' : '#F4F7FB' }]}>{`Base URL: ${serverState.url || 'http://عنوان-الهاتف:8765'}/v1\nModel: ${state.activeModel?.name || 'اسم نموذج GGUF'}\nAPI Key: ${serverState.token || 'الرمز الظاهر بعد التشغيل'}`}</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

function InfoRow({ label, value, onCopy, colors, secret }: { label: string; value: string; onCopy: () => void; colors: ReturnType<typeof useColors>; secret?: boolean }) {
  return <View style={styles.infoRow}><View style={styles.infoCopy}><Text style={[styles.infoLabel, { color: colors.muted }]}>{label}</Text><Text selectable style={[styles.infoValue, { color: colors.foreground }]} numberOfLines={1}>{secret ? `${value.slice(0, 9)}••••••` : value}</Text></View><TouchableOpacity style={styles.copyButton} onPress={onCopy} accessibilityLabel={`نسخ ${label}`}><MaterialIcons name="content-copy" size={18} color="#4285F4" /></TouchableOpacity></View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 14 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54 },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(100,130,180,0.12)' },
  topTitle: { flex: 1, alignItems: 'flex-end' },
  title: { fontSize: 20, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 3, textAlign: 'right' },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 20, padding: 16 },
  heroIcon: { width: 52, height: 52, borderRadius: 17, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  heroCopy: { flex: 1, alignItems: 'flex-end' },
  heroTitle: { fontSize: 16, fontWeight: '800', textAlign: 'right' },
  heroText: { fontSize: 12, lineHeight: 19, textAlign: 'right', marginTop: 4 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 11 },
  sectionTitle: { fontSize: 16, fontWeight: '800', textAlign: 'right' },
  modelLine: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  modelName: { flex: 1, fontSize: 14, fontWeight: '700', textAlign: 'right' },
  hint: { fontSize: 12, textAlign: 'right', lineHeight: 18 },
  modelButton: { minHeight: 40, borderRadius: 12, backgroundColor: '#EEF4FF', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 },
  modelButtonText: { color: '#4285F4', fontSize: 12, fontWeight: '800' },
  label: { fontSize: 12, textAlign: 'right' },
  portInput: { height: 46, borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, fontSize: 16, textAlign: 'right' },
  primaryButton: { minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  primaryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  secondaryButton: { minHeight: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, backgroundColor: '#EEF4FF' },
  secondaryText: { color: '#4285F4', fontSize: 12, fontWeight: '800' },
  error: { fontSize: 12, textAlign: 'right', lineHeight: 18 },
  infoRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
  infoCopy: { flex: 1, alignItems: 'flex-end' },
  infoLabel: { fontSize: 11 },
  infoValue: { maxWidth: '100%', fontSize: 13, fontWeight: '700', marginTop: 3 },
  copyButton: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#EEF4FF', alignItems: 'center', justifyContent: 'center' },
  securityNote: { fontSize: 11, lineHeight: 17, textAlign: 'right' },
  code: { padding: 12, borderRadius: 12, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 12, lineHeight: 20, textAlign: 'left' },
});
