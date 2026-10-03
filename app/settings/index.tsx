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

  const isDark = colors.background === '#0D0D1A';

  useEffect(() => {
    const loadLanguage = async () => {
      const [savedLanguage, savedName, savedTheme, savedTts] = await Promise.all([
        AsyncStorage.getItem('gassar_language'),
        AsyncStorage.getItem('gassar_profile_name'),
        AsyncStorage.getItem('gassar_theme'),
        AsyncStorage.getItem('gassar_tts_enabled'),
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
});
