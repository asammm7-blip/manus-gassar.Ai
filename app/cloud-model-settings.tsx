import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { cloudModelService, type CloudAccessResult, type CloudProvider } from '@/lib/cloud-model-service';

const PROVIDERS: { id: CloudProvider; label: string; hint: string; icon: keyof typeof MaterialIcons.glyphMap; color: string }[] = [
  { id: 'gemini', label: 'Google Gemini', hint: 'AIza...', icon: 'auto-awesome', color: '#4285F4' },
  { id: 'openai', label: 'OpenAI', hint: 'sk-...', icon: 'smart-toy', color: '#10A37F' },
  { id: 'anthropic', label: 'Anthropic Claude', hint: 'sk-ant-...', icon: 'psychology', color: '#D97757' },
  { id: 'openrouter', label: 'OpenRouter', hint: 'sk-or-...', icon: 'hub', color: '#7C3AED' },
];

export default function CloudModelSettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const isDark = colors.background === '#0D0D1A';
  const [activeProvider, setActiveProvider] = useState<CloudProvider>('gemini');
  const [keyInput, setKeyInput] = useState('');
  const [configured, setConfigured] = useState<Record<CloudProvider, boolean>>({ gemini: false, openai: false, anthropic: false, openrouter: false });
  const [connectionStatus, setConnectionStatus] = useState<Partial<Record<CloudProvider, CloudAccessResult>>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  useEffect(() => {
    let mounted = true;
    void Promise.all(PROVIDERS.map(async (provider) => [provider.id, await cloudModelService.hasApiKey(provider.id)] as const)).then((entries) => {
      if (!mounted) return;
      setConfigured(Object.fromEntries(entries) as Record<CloudProvider, boolean>);
      setIsLoading(false);
    }).catch(() => setIsLoading(false));
    return () => { mounted = false; };
  }, []);

  const testProvider = async (providerId: CloudProvider) => {
    setIsTesting(true);
    try {
      const result = await cloudModelService.testConnection(providerId);
      setConnectionStatus((current) => ({ ...current, [providerId]: result }));
      return result;
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async () => {
    if (!keyInput.trim()) {
      Alert.alert('مفتاح API', 'أدخل المفتاح أولاً. لا يتم إرسال المفتاح إلى خادم Gassar.AI.');
      return;
    }
    setIsSaving(true);
    try {
      await cloudModelService.saveApiKey(activeProvider, keyInput);
      setConfigured((current) => ({ ...current, [activeProvider]: true }));
      setKeyInput('');
      const result = await testProvider(activeProvider);
      Alert.alert(
        result.ok ? 'تم الحفظ والاتصال' : 'تم حفظ المفتاح لكن الاتصال غير متاح',
        result.ok
          ? `تم التحقق من الوصول إلى ${cloudModelService.getProviderLabel(activeProvider)} ويمكن اختيار النموذج الآن.`
          : `${result.message}\n\nلن يتم تفعيل نموذج سحابي حتى ينجح الاختبار.`,
      );
    } catch (error) {
      Alert.alert('تعذر الحفظ', String(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    if (!configured[activeProvider]) {
      Alert.alert('مفتاح API مطلوب', 'احفظ المفتاح أولاً ثم أعد اختبار الاتصال.');
      return;
    }
    const result = await testProvider(activeProvider);
    if (!result.ok) Alert.alert('فشل اختبار الاتصال', result.message);
    else Alert.alert('الاتصال متاح', `يمكن الآن تفعيل نماذج ${cloudModelService.getProviderLabel(activeProvider)}.`);
  };

  const handleRemove = () => {
    Alert.alert(
      'حذف المفتاح',
      `هل تريد حذف مفتاح ${cloudModelService.getProviderLabel(activeProvider)} من هذا الجهاز؟`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: async () => {
            await cloudModelService.removeApiKey(activeProvider);
            setConfigured((current) => ({ ...current, [activeProvider]: false }));
          },
        },
      ],
    );
  };

  const provider = PROVIDERS.find((item) => item.id === activeProvider) || PROVIDERS[0];
  const accessCode = (result?: CloudAccessResult) => result && !result.ok ? result.code : undefined;

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA', paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: isDark ? '#2D2D44' : '#E5E7EB' }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} accessibilityLabel="رجوع">
          <MaterialIcons name="arrow-forward" size={24} color={isDark ? '#E8EAED' : '#202124'} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: isDark ? '#E8EAED' : '#202124' }]}>مفاتيح النماذج السحابية</Text>
          <Text style={[styles.subtitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>تخزين محلي آمن على هذا الجهاز</Text>
        </View>
        <MaterialIcons name="security" size={24} color="#34A853" />
      </View>

      {isLoading ? (
        <View style={styles.loading}><ActivityIndicator size="large" color="#4285F4" /></View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={[styles.notice, { backgroundColor: isDark ? '#182A21' : '#E8F5E9', borderColor: isDark ? '#245C3A' : '#B7DFC0' }]}>
            <MaterialIcons name="lock" size={20} color="#34A853" />
            <Text style={[styles.noticeText, { color: isDark ? '#B7E4C7' : '#236B36' }]}>المفاتيح تحفظ عبر SecureStore ولا تظهر في سجل المحادثات أو واجهة التطبيق.</Text>
          </View>

          <Text style={[styles.sectionLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>مزودو الخدمة</Text>
          <View style={styles.providerGrid}>
            {PROVIDERS.map((item) => (
              <TouchableOpacity
                key={item.id}
                style={[styles.providerCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: activeProvider === item.id ? item.color : (isDark ? '#2D2D44' : '#E5E7EB') }]}
                onPress={() => { setActiveProvider(item.id); setKeyInput(''); }}
              >
                <View style={[styles.providerIcon, { backgroundColor: `${item.color}22` }]}><MaterialIcons name={item.icon} size={22} color={item.color} /></View>
                <Text style={[styles.providerLabel, { color: isDark ? '#E8EAED' : '#202124' }]}>{item.label}</Text>
                <View style={styles.statusRow}>
                  <View style={[styles.statusDot, { backgroundColor: connectionStatus[item.id]?.ok ? '#34A853' : accessCode(connectionStatus[item.id]) === 'billing_required' ? '#D97706' : configured[item.id] ? '#4285F4' : '#9AA0A6' }]} />
                  <Text style={[styles.statusText, { color: connectionStatus[item.id]?.ok ? '#34A853' : accessCode(connectionStatus[item.id]) === 'billing_required' ? '#D97706' : configured[item.id] ? '#4285F4' : (isDark ? '#9AA0A6' : '#687076') }]}>
                    {connectionStatus[item.id]?.ok ? 'متاح' : accessCode(connectionStatus[item.id]) === 'billing_required' ? 'يحتاج Billing' : configured[item.id] ? 'مفتاح محفوظ · يحتاج اختبار' : 'غير مضبوط'}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>

          <View style={[styles.editor, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#E5E7EB' }]}>
            <Text style={[styles.editorTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>مفتاح {provider.label}</Text>
            <Text style={[styles.editorHint, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>يستخدم للاتصال المباشر بـ {provider.label}. لا تشارك المفتاح مع الآخرين.</Text>
            <TextInput
              style={[styles.keyInput, { color: isDark ? '#E8EAED' : '#202124', backgroundColor: isDark ? '#111827' : '#F8F9FA', borderColor: isDark ? '#334155' : '#DADCE0' }]}
              value={keyInput}
              onChangeText={setKeyInput}
              placeholder={provider.hint}
              placeholderTextColor={isDark ? '#64748B' : '#9AA0A6'}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="password"
            />
            <View style={styles.actions}>
              <TouchableOpacity style={styles.saveButton} onPress={() => void handleSave()} disabled={isSaving}>
                {isSaving ? <ActivityIndicator color="#FFFFFF" size="small" /> : <><MaterialIcons name="save" size={18} color="#FFFFFF" /><Text style={styles.saveText}>حفظ المفتاح</Text></>}
              </TouchableOpacity>
              {configured[activeProvider] && <TouchableOpacity style={[styles.testButton, { borderColor: '#34A853' }]} onPress={() => void handleTest()} disabled={isTesting}>
                {isTesting ? <ActivityIndicator color="#34A853" size="small" /> : <MaterialIcons name="wifi-tethering" size={18} color="#34A853" />}
                <Text style={styles.testText}>اختبار الاتصال</Text>
              </TouchableOpacity>}
              {configured[activeProvider] && <TouchableOpacity style={[styles.removeButton, { borderColor: '#EA4335' }]} onPress={handleRemove}><MaterialIcons name="delete-outline" size={18} color="#EA4335" /><Text style={styles.removeText}>حذف</Text></TouchableOpacity>}
            </View>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { minHeight: 76, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1 },
  title: { fontSize: 18, fontWeight: '700', textAlign: 'right' },
  subtitle: { fontSize: 12, marginTop: 3, textAlign: 'right' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 40, gap: 16 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderWidth: 1, padding: 14 },
  noticeText: { flex: 1, fontSize: 13, lineHeight: 20, textAlign: 'right' },
  sectionLabel: { fontSize: 13, fontWeight: '700', textAlign: 'right' },
  providerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  providerCard: { width: '48%', minHeight: 118, borderRadius: 16, borderWidth: 1.5, padding: 12, alignItems: 'flex-end' },
  providerIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 9 },
  providerLabel: { fontSize: 13, fontWeight: '700', textAlign: 'right' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 7 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 11 },
  editor: { borderRadius: 16, borderWidth: 1, padding: 16 },
  editorTitle: { fontSize: 16, fontWeight: '700', textAlign: 'right' },
  editorHint: { fontSize: 12, lineHeight: 19, marginTop: 6, textAlign: 'right' },
  keyInput: { borderWidth: 1, borderRadius: 12, minHeight: 48, paddingHorizontal: 14, marginTop: 14, textAlign: 'left', fontSize: 14 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 14 },
  saveButton: { minHeight: 42, borderRadius: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#4285F4' },
  saveText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  testButton: { minHeight: 42, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 5 },
  testText: { color: '#34A853', fontSize: 13, fontWeight: '700' },
  removeButton: { minHeight: 42, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 5 },
  removeText: { color: '#EA4335', fontSize: 13, fontWeight: '700' },
});
