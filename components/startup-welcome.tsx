import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { useColors } from '@/hooks/use-colors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const HAS_OPENED_KEY = 'gassar_has_opened_app';

export function StartupWelcome() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(true);
  const [firstLaunch, setFirstLaunch] = useState(false);
  const [loading, setLoading] = useState(true);
  const isDark = colors.background === '#0D0D1A';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    void AsyncStorage.getItem(HAS_OPENED_KEY).then((value) => {
      setFirstLaunch(value !== 'true');
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const close = async () => {
    setVisible(false);
    await AsyncStorage.setItem(HAS_OPENED_KEY, 'true');
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => void close()}>
      <View style={[styles.backdrop, { paddingTop: insets.top + 18, paddingBottom: insets.bottom + 18 }]}>
        <LinearGradient colors={isDark ? ['#10162C', '#20265A', '#351B56'] : ['#F7FAFF', '#EEF2FF', '#F8EDFF']} style={styles.card}>
          <View style={styles.orbit}><View style={styles.orbitCore}><Text style={styles.logo}>G</Text></View></View>
          <Text style={[styles.brand, { color: colors.foreground }]}>Gassar.AI</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>{firstLaunch ? 'مرحباً بك في مساعدك الذكي' : 'مرحباً بعودتك'}</Text>
          <Text style={[styles.subtitle, { color: colors.muted }]}>{firstLaunch ? 'محادثة ذكية، نماذج محلية وسحابية، وصوت عربي في مكان واحد.' : 'استكمل محادثاتك وشغّل نموذجك المفضل بكل سهولة.'}</Text>
          <View style={styles.features}>
            <Feature icon="bolt" text="استجابة مرنة أونلاين وأوفلاين" color="#4285F4" />
            <Feature icon="memory" text="دعم نماذج GGUF كبيرة" color="#7C4DFF" />
            <Feature icon="record-voice-over" text="إدخال وقراءة صوتية" color="#00A896" />
          </View>
          <TouchableOpacity style={styles.startButton} onPress={() => void close()} activeOpacity={0.82} disabled={loading}>
            {loading ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={styles.startText}>{firstLaunch ? 'ابدأ الآن' : 'متابعة'}</Text><MaterialIcons name="arrow-back" size={20} color="#FFFFFF" /></>}
          </TouchableOpacity>
        </LinearGradient>
      </View>
    </Modal>
  );
}

function Feature({ icon, text, color }: { icon: 'bolt' | 'memory' | 'record-voice-over'; text: string; color: string }) {
  return <View style={styles.feature}><View style={[styles.featureIcon, { backgroundColor: `${color}20` }]}><MaterialIcons name={icon} size={18} color={color} /></View><Text style={styles.featureText}>{text}</Text></View>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, backgroundColor: 'rgba(5,10,25,0.58)' },
  card: { width: '100%', maxWidth: 430, borderRadius: 32, padding: 26, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', shadowColor: '#111827', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.3, shadowRadius: 24, elevation: 18 },
  orbit: { width: 92, height: 92, borderRadius: 46, borderWidth: 1, borderColor: 'rgba(124,77,255,0.45)', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  orbitCore: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: '#4285F4' },
  logo: { color: '#FFFFFF', fontSize: 38, fontWeight: '900' },
  brand: { fontSize: 15, fontWeight: '800', letterSpacing: 0.4 },
  title: { fontSize: 24, fontWeight: '900', textAlign: 'center', marginTop: 18 },
  subtitle: { fontSize: 13, lineHeight: 21, textAlign: 'center', marginTop: 10, maxWidth: 310 },
  features: { width: '100%', gap: 9, marginTop: 22 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.42)', borderRadius: 14, padding: 10 },
  featureIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  featureText: { flex: 1, color: '#344054', fontSize: 12, fontWeight: '700', textAlign: 'right' },
  startButton: { width: '100%', minHeight: 52, marginTop: 24, borderRadius: 17, backgroundColor: '#4285F4', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  startText: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' },
});
