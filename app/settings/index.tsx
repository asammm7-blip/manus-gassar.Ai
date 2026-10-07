import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Switch,
  Alert,
  TextInput,
  Appearance,
  Linking,
  Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { useChatContext } from '@/lib/chat-context';
import { useThemeContext } from '@/lib/theme-provider';
import { authService } from '@/lib/auth-service';
import AsyncStorage from '@react-native-async-storage/async-storage';

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { state, setConnectionMode, clearConversations } = useChatContext();
  const { setColorScheme } = useThemeContext();
  const [isEditingName, setIsEditingName] = useState(false);
  const [profileName, setProfileName] = useState('المستخدم');
  const [tempName, setTempName] = useState('المستخدم');
  const [appLanguage, setAppLanguage] = useState<'ar' | 'en'>('ar');
  const [showLanguageMenu, setShowLanguageMenu] = useState(false);
  const [themeSelection, setThemeSelection] = useState<'light' | 'dark' | 'system'>('system');
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [ttsRate, setTtsRate] = useState(0.95);
  const [ttsVoice, setTtsVoice] = useState('default');
  const [fontScale, setFontScale] = useState<'small' | 'medium' | 'large'>('medium');
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [showFontSettings, setShowFontSettings] = useState(false);

  const isDark = colors.background === '#0D0D1A';

  useEffect(() => {
    const loadLanguage = async () => {
      const [savedLanguage, savedName, savedTheme, savedTts, savedTtsRate, savedTtsVoice, savedFontScale] = await Promise.all([
        AsyncStorage.getItem('gassar_language'),
        AsyncStorage.getItem('gassar_profile_name'),
        AsyncStorage.getItem('gassar_theme'),
        AsyncStorage.getItem('gassar_tts_enabled'),
        AsyncStorage.getItem('gassar_tts_rate'),
        AsyncStorage.getItem('gassar_tts_voice'),
        AsyncStorage.getItem('gassar_font_scale'),
      ]);
      if (savedLanguage === 'ar' || savedLanguage === 'en') setAppLanguage(savedLanguage);
      if (savedName) {
        setProfileName(savedName);
        setTempName(savedName);
      } else {
        await authService.initialize();
        const user = authService.getCurrentUser();
        if (user?.name) {
          setProfileName(user.name);
          setTempName(user.name);
        }
      }
      if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') setThemeSelection(savedTheme);
      setTtsEnabled(savedTts === 'true');
      const parsedRate = Number(savedTtsRate);
      if (Number.isFinite(parsedRate) && parsedRate >= 0.5 && parsedRate <= 1.5) setTtsRate(parsedRate);
      if (savedTtsVoice === 'default' || savedTtsVoice === 'ar-SA' || savedTtsVoice === 'en-US') setTtsVoice(savedTtsVoice);
      if (savedFontScale === 'small' || savedFontScale === 'medium' || savedFontScale === 'large') setFontScale(savedFontScale);
    };
    loadLanguage();
  }, []);

  const handleChangeLanguage = async (lang: 'ar' | 'en') => {
    setAppLanguage(lang);
    await AsyncStorage.setItem('gassar_language', lang);
    setShowLanguageMenu(false);
  };

  const handleSaveName = async () => {
    if (tempName.trim()) {
      const name = tempName.trim();
      setProfileName(name);
      await AsyncStorage.setItem('gassar_profile_name', name);
      if (authService.getCurrentUser()) await authService.updateProfile({ name });
    }
    setIsEditingName(false);
  };

  const handleClearHistory = () => {
    Alert.alert(
      'مسح السجل',
      'هل تريد مسح جميع المحادثات؟ لا يمكن التراجع عن هذا الإجراء.',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'مسح',
          style: 'destructive',
          onPress: async () => {
            await clearConversations();
            Alert.alert('تم', 'تم مسح جميع المحادثات بنجاح');
          },
        },
      ]
    );
  };

  const handleThemeChange = async (theme: 'light' | 'dark' | 'system') => {
    const resolved = theme === 'system' ? (Appearance.getColorScheme() === 'dark' ? 'dark' : 'light') : theme;
    setThemeSelection(theme);
    setColorScheme(resolved);
    await AsyncStorage.setItem('gassar_theme', theme);
  };

  const handleTtsChange = async (enabled: boolean) => {
    setTtsEnabled(enabled);
    await AsyncStorage.setItem('gassar_tts_enabled', String(enabled));
  };

  const saveVoiceSettings = async (rate: number, voice: string) => {
    setTtsRate(rate);
    setTtsVoice(voice);
    await AsyncStorage.multiSet([
      ['gassar_tts_rate', String(rate)],
      ['gassar_tts_voice', voice],
    ]);
  };

  const saveFontScale = async (scale: 'small' | 'medium' | 'large') => {
    setFontScale(scale);
    await AsyncStorage.setItem('gassar_font_scale', scale);
  };

  const handleRateApp = async () => {
    try {
      await Linking.openURL('https://play.google.com/store/apps/details?id=com.gassar.ai');
    } catch {
      Alert.alert('تقييم التطبيق', 'شكراً لدعمك وتقييمك لتطبيق Gassar.AI');
    }
  };

  const SettingRow = ({
    icon,
    title,
    subtitle,
    onPress,
    rightElement,
    iconColor = '#4285F4',
    iconBg,
    danger = false,
  }: {
    icon: string;
    title: string;
    subtitle?: string;
    onPress?: () => void;
    rightElement?: React.ReactNode;
    iconColor?: string;
    iconBg?: string;
    danger?: boolean;
  }) => (
    <TouchableOpacity
      style={[styles.settingRow, { borderBottomColor: isDark ? '#2D2D44' : '#F1F3F4' }]}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
      disabled={!onPress && !rightElement}
    >
      <View style={[styles.settingIcon, { backgroundColor: iconBg || (isDark ? '#1A1A2E' : '#EEF2FF') }]}>
        <MaterialIcons name={icon as any} size={22} color={danger ? '#EA4335' : iconColor} />
      </View>
      <View style={styles.settingContent}>
        <Text style={[styles.settingTitle, { color: danger ? '#EA4335' : (isDark ? '#E8EAED' : '#202124') }]}>
          {title}
        </Text>
        {subtitle && (
          <Text style={[styles.settingSubtitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            {subtitle}
          </Text>
        )}
      </View>
      {rightElement || (onPress && (
        <MaterialIcons name="chevron-right" size={20} color={isDark ? '#9AA0A6' : '#5F6368'} />
      ))}
    </TouchableOpacity>
  );

  const SectionHeader = ({ title }: { title: string }) => (
    <Text style={[styles.sectionHeader, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
      {title}
    </Text>
  );

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA' }]}>
      {/* Header */}
      <LinearGradient
        colors={['#4285F4', '#7C4DFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.header, { paddingTop: insets.top + 8 }]}
      >
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.7}>
          <MaterialIcons name="arrow-back" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>الإعدادات</Text>
        <View style={{ width: 40 }} />
      </LinearGradient>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Profile Section */}
        <View style={[styles.profileCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <LinearGradient
            colors={['#4285F4', '#7C4DFF']}
            style={styles.profileAvatar}
          >
            <Text style={styles.profileAvatarText}>
              {profileName.charAt(0).toUpperCase()}
            </Text>
          </LinearGradient>
          {isEditingName ? (
            <View style={styles.nameEditRow}>
              <TextInput
                style={[styles.nameInput, { color: isDark ? '#E8EAED' : '#202124', borderColor: '#4285F4' }]}
                value={tempName}
                onChangeText={setTempName}
                autoFocus
                textAlign="right"
              />
              <TouchableOpacity style={[styles.saveNameBtn, { backgroundColor: '#4285F4' }]} onPress={handleSaveName}>
                <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>حفظ</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity onPress={() => { setTempName(profileName); setIsEditingName(true); }}>
              <Text style={[styles.profileName, { color: isDark ? '#E8EAED' : '#202124' }]}>
                {profileName}
              </Text>
            </TouchableOpacity>
          )}
          <Text style={[styles.profileSubtitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            اضغط على الاسم لتعديله
          </Text>
        </View>

        {/* AI Model Section */}
        <SectionHeader title="النموذج والاتصال" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="memory"
            title="إدارة النماذج"
            subtitle={state.activeModel?.name || 'لا يوجد نموذج نشط'}
            onPress={() => router.push('/models' as any)}
            iconColor="#7C4DFF"
            iconBg={isDark ? '#16213E' : '#EDE7F6'}
          />
          <SettingRow
            icon="tune"
            title="ضبط النموذج"
            subtitle="معاملات متقدمة للنموذج المختار"
            onPress={() => router.push('/model-settings' as any)}
            iconColor="#34A853"
            iconBg={isDark ? '#1A2E1A' : '#E8F5E9'}
          />
          <SettingRow
            icon="wifi"
            title="وضع الاتصال"
            subtitle={state.connectionMode === 'offline' ? 'أوفلاين - نموذج محلي' : state.connectionMode === 'auto' ? 'تلقائي - يختار المسار المناسب' : 'أونلاين - يتصل بالإنترنت'}
            iconColor="#4285F4"
            iconBg="#4285F420"
            rightElement={
              <View style={styles.modeSelector}>
                {(['offline', 'auto', 'online'] as const).map((mode) => (
                  <TouchableOpacity
                    key={mode}
                    style={[styles.modeOption, {
                      backgroundColor: state.connectionMode === mode ? '#4285F4' : (isDark ? '#2D2D44' : '#F1F3F4'),
                    }]}
                    onPress={() => void setConnectionMode(mode)}
                  >
                    <Text style={[styles.modeOptionText, { color: state.connectionMode === mode ? '#FFFFFF' : (isDark ? '#E8EAED' : '#202124') }]}> 
                      {mode === 'offline' ? 'أوف' : mode === 'online' ? 'أون' : 'تلقائي'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            }
          />
        </View>

        {/* Appearance Section */}
        <SectionHeader title="المظهر" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="brightness-6"
            title="المظهر"
            subtitle={themeSelection === 'dark' ? 'المظهر الداكن' : themeSelection === 'light' ? 'المظهر الفاتح' : 'حسب إعداد الجهاز'}
            iconColor="#FBBC04"
            iconBg={isDark ? '#2D2D1A' : '#FFF8E1'}
            rightElement={
              <View style={styles.themeSelector}>
                {(['light', 'dark', 'system'] as const).map((theme) => (
                  <TouchableOpacity
                    key={theme}
                    style={[styles.themeOption, {
                      backgroundColor: theme === themeSelection ? '#4285F4' : (isDark ? '#2D2D44' : '#F1F3F4'),
                    }]}
                    onPress={() => void handleThemeChange(theme)}
                  >
                    <MaterialIcons
                      name={theme === 'light' ? 'light-mode' : theme === 'dark' ? 'dark-mode' : 'brightness-auto'}
                      size={16}
                      color={theme === themeSelection ? '#FFFFFF' : (isDark ? '#E8EAED' : '#202124')}
                    />
                  </TouchableOpacity>
                ))}
              </View>
            }
          />
          <SettingRow
            icon="language"
            title="اللغة"
            subtitle={appLanguage === 'ar' ? 'العربية' : 'English'}
            iconColor="#34A853"
            iconBg={isDark ? '#1A2E1A' : '#E8F5E9'}
            onPress={() => setShowLanguageMenu(!showLanguageMenu)}
            rightElement={
              showLanguageMenu ? (
                <View style={[styles.languageMenu, { backgroundColor: isDark ? '#2D2D44' : '#F1F3F4', borderColor: isDark ? '#3D3D54' : '#E8EAED' }]}>
                  <TouchableOpacity
                    style={[styles.languageOption, { backgroundColor: appLanguage === 'ar' ? '#4285F4' : 'transparent' }]}
                    onPress={() => handleChangeLanguage('ar')}
                  >
                    <Text style={[styles.languageOptionText, { color: appLanguage === 'ar' ? '#FFFFFF' : (isDark ? '#E8EAED' : '#202124') }]}>العربية</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.languageOption, { backgroundColor: appLanguage === 'en' ? '#4285F4' : 'transparent' }]}
                    onPress={() => handleChangeLanguage('en')}
                  >
                    <Text style={[styles.languageOptionText, { color: appLanguage === 'en' ? '#FFFFFF' : (isDark ? '#E8EAED' : '#202124') }]}>English</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <MaterialIcons name="chevron-right" size={24} color={isDark ? '#9AA0A6' : '#5F6368'} />
              )
            }
          />
        </View>

        {/* Privacy Section */}
        <SectionHeader title="الخصوصية والبيانات" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="history"
            title="سجل المحادثات"
            subtitle={`${state.conversations.length} محادثة محفوظة`}
            iconColor="#5C6BC0"
            iconBg={isDark ? '#1A1A2E' : '#EDE7F6'}
          />
          <SettingRow
            icon="delete-sweep"
            title="مسح سجل المحادثات"
            subtitle="حذف جميع المحادثات المحفوظة"
            onPress={handleClearHistory}
            danger
            iconBg={isDark ? '#2E1A1A' : '#FFEBEE'}
          />
        </View>

        {/* Voice Section */}
        <SectionHeader title="الصوت والمحادثة" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="mic"
            title="المحادثة الصوتية"
            subtitle="تحدث مع Gassar.AI"
            onPress={() => router.push('/voice' as any)}
            iconColor="#E91E63"
            iconBg={isDark ? '#2E1A1E' : '#FCE4EC'}
          />
          <SettingRow
            icon="record-voice-over"
            title="تحويل النص إلى صوت"
            subtitle="تفعيل الردود الصوتية"
            iconColor="#00BCD4"
            iconBg={isDark ? '#1A2A2E' : '#E0F7FA'}
            rightElement={
              <Switch
                value={ttsEnabled}
                onValueChange={handleTtsChange}
                trackColor={{ false: isDark ? '#2D2D44' : '#E8EAED', true: '#4285F4' }}
                thumbColor="#FFFFFF"
              />
            }
          />
          <SettingRow
            icon="speed"
            title="سرعة ونوع الصوت"
            subtitle={`${ttsVoice === 'default' ? 'الصوت الافتراضي' : ttsVoice === 'ar-SA' ? 'عربي' : 'English'} · ${ttsRate.toFixed(2)}x`}
            onPress={() => setShowVoiceSettings(true)}
            iconColor="#7C4DFF"
            iconBg={isDark ? '#211A2E' : '#F3E8FF'}
          />
        </View>

        <SectionHeader title="إمكانية الوصول" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}> 
          <SettingRow
            icon="format-size"
            title="حجم الخط"
            subtitle={fontScale === 'small' ? 'صغير' : fontScale === 'large' ? 'كبير' : 'متوسط'}
            onPress={() => setShowFontSettings(true)}
            iconColor="#00ACC1"
            iconBg={isDark ? '#1A2A2E' : '#E0F7FA'}
          />
        </View>

        {/* About Section */}
        <SectionHeader title="حول التطبيق" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="info-outline"
            title="Gassar.AI"
            subtitle="الإصدار 1.0.0"
            iconColor="#4285F4"
            iconBg={isDark ? '#16213E' : '#EEF2FF'}
          />
          <SettingRow
            icon="code"
            title="مطور بواسطة"
            subtitle="فريق Gassar.AI"
            iconColor="#7C4DFF"
            iconBg={isDark ? '#16213E' : '#EDE7F6'}
          />
          <SettingRow
            icon="star-outline"
            title="تقييم التطبيق"
            subtitle="ساعدنا بتقييمك"
            onPress={handleRateApp}
            iconColor="#FBBC04"
            iconBg={isDark ? '#2D2D1A' : '#FFF8E1'}
          />
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>

      <Modal visible={showVoiceSettings} transparent animationType="fade" onRequestClose={() => setShowVoiceSettings(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
            <Text style={[styles.modalTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>إعدادات الصوت</Text>
            <Text style={[styles.modalLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>نوع الصوت</Text>
            <View style={styles.choiceRow}>
              {(['default', 'ar-SA', 'en-US'] as const).map((voice) => (
                <TouchableOpacity key={voice} style={[styles.choice, { backgroundColor: ttsVoice === voice ? '#4285F4' : (isDark ? '#2D2D44' : '#F1F3F4') }]} onPress={() => void saveVoiceSettings(ttsRate, voice)}>
                  <Text style={{ color: ttsVoice === voice ? '#FFFFFF' : (isDark ? '#E8EAED' : '#202124'), fontSize: 12 }}>{voice === 'default' ? 'افتراضي' : voice === 'ar-SA' ? 'عربي' : 'English'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={[styles.modalLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>السرعة: {ttsRate.toFixed(2)}x</Text>
            <View style={styles.rateRow}>
              <TouchableOpacity style={styles.rateButton} onPress={() => void saveVoiceSettings(Math.max(0.5, Number((ttsRate - 0.1).toFixed(2))), ttsVoice)}><Text style={styles.rateButtonText}>−</Text></TouchableOpacity>
              <View style={styles.rateTrack}><View style={[styles.rateFill, { width: `${((ttsRate - 0.5) / 1) * 100}%` }]} /></View>
              <TouchableOpacity style={styles.rateButton} onPress={() => void saveVoiceSettings(Math.min(1.5, Number((ttsRate + 0.1).toFixed(2))), ttsVoice)}><Text style={styles.rateButtonText}>+</Text></TouchableOpacity>
            </View>
            <TouchableOpacity style={styles.modalClose} onPress={() => setShowVoiceSettings(false)}><Text style={styles.modalCloseText}>تم</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={showFontSettings} transparent animationType="fade" onRequestClose={() => setShowFontSettings(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
            <Text style={[styles.modalTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>حجم الخط</Text>
            <View style={styles.fontChoices}>
              {(['small', 'medium', 'large'] as const).map((scale) => (
                <TouchableOpacity key={scale} style={[styles.fontChoice, { borderColor: fontScale === scale ? '#4285F4' : (isDark ? '#3D3D54' : '#E8EAED'), backgroundColor: fontScale === scale ? '#4285F422' : 'transparent' }]} onPress={() => void saveFontScale(scale)}>
                  <Text style={{ color: isDark ? '#E8EAED' : '#202124', fontSize: scale === 'small' ? 13 : scale === 'large' ? 19 : 16 }}>أ أ</Text>
                  <Text style={{ color: isDark ? '#9AA0A6' : '#5F6368', fontSize: 12 }}>{scale === 'small' ? 'صغير' : scale === 'large' ? 'كبير' : 'متوسط'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={styles.modalClose} onPress={() => setShowFontSettings(false)}><Text style={styles.modalCloseText}>تم</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  profileCard: {
    margin: 16,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  profileAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarText: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  profileName: {
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  profileSubtitle: {
    fontSize: 13,
  },
  nameEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nameInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 16,
    minWidth: 160,
  },
  saveNameBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 6,
  },
  section: {
    marginHorizontal: 16,
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  settingIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingContent: {
    flex: 1,
  },
  settingTitle: {
    fontSize: 15,
    fontWeight: '500',
  },
  settingSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  modeSelector: {
    flexDirection: 'row',
    gap: 4,
  },
  modeOption: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
  },
  modeOptionText: {
    fontSize: 11,
    fontWeight: '500',
  },
  themeSelector: {
    flexDirection: 'row',
    gap: 4,
  },
  themeOption: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  languageMenu: {
    position: 'absolute',
    top: 50,
    right: 0,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 1000,
  },
  languageOption: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  languageOptionText: {
    fontSize: 14,
    fontWeight: '500',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    borderRadius: 20,
    padding: 20,
    gap: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'right',
  },
  modalLabel: {
    fontSize: 13,
    textAlign: 'right',
    marginTop: 4,
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
  },
  choice: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rateButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#4285F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rateButtonText: {
    color: '#FFFFFF',
    fontSize: 22,
    lineHeight: 24,
  },
  rateTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#DADCE0',
    overflow: 'hidden',
  },
  rateFill: {
    height: '100%',
    backgroundColor: '#4285F4',
  },
  modalClose: {
    alignSelf: 'flex-start',
    backgroundColor: '#4285F4',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 4,
  },
  modalCloseText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  fontChoices: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'center',
  },
  fontChoice: {
    width: 82,
    minHeight: 72,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
});
