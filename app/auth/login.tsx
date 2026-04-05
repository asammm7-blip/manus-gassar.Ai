import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StyleSheet,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { authService } from '@/lib/auth-service';

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [name, setName] = useState('');

  const isDark = colors.background === '#0D0D1A';

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('تنبيه', 'يرجى ملء جميع الحقول');
      return;
    }

    setIsLoading(true);
    try {
      await authService.login(email, password);
      router.replace('/(tabs)' as any);
    } catch (error: any) {
      Alert.alert('خطأ', error.message || 'فشل تسجيل الدخول');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignUp = async () => {
    if (!name || !email || !password) {
      Alert.alert('تنبيه', 'يرجى ملء جميع الحقول');
      return;
    }

    setIsLoading(true);
    try {
      await authService.register(name, email, password);
      router.replace('/(tabs)' as any);
    } catch (error: any) {
      Alert.alert('خطأ', error.message || 'فشل التسجيل');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGuestLogin = async () => {
    try {
      // إنشاء مستخدم ضيف مؤقت
      const guestUser = await authService.register(
        'ضيف',
        `guest_${Date.now()}@gassar.ai`,
        'guest_password'
      );
      router.replace('/(tabs)' as any);
    } catch (error) {
      Alert.alert('خطأ', 'فشل الدخول كضيف');
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA' }]}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
        <View style={[styles.content, { paddingTop: insets.top + 20 }]}>
          {/* Logo */}
          <LinearGradient
            colors={['#4285F4', '#7C4DFF']}
            style={styles.logoContainer}
          >
            <Text style={styles.logoText}>G</Text>
          </LinearGradient>

          <Text style={[styles.title, { color: isDark ? '#E8EAED' : '#202124' }]}>
            Gassar.AI
          </Text>
          <Text style={[styles.subtitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            {isSignUp ? 'إنشاء حساب جديد' : 'تسجيل الدخول'}
          </Text>

          {/* Form */}
          <View style={styles.form}>
            {isSignUp && (
              <View style={[styles.inputContainer, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
                <MaterialIcons name="person" size={20} color={isDark ? '#9AA0A6' : '#5F6368'} />
                <TextInput
                  style={[styles.input, { color: isDark ? '#E8EAED' : '#202124' }]}
                  placeholder="الاسم"
                  placeholderTextColor={isDark ? '#5F6368' : '#BDBDBD'}
                  value={name}
                  onChangeText={setName}
                  editable={!isLoading}
                />
              </View>
            )}

            <View style={[styles.inputContainer, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
              <MaterialIcons name="email" size={20} color={isDark ? '#9AA0A6' : '#5F6368'} />
              <TextInput
                style={[styles.input, { color: isDark ? '#E8EAED' : '#202124' }]}
                placeholder="البريد الإلكتروني"
                placeholderTextColor={isDark ? '#5F6368' : '#BDBDBD'}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                editable={!isLoading}
              />
            </View>

            <View style={[styles.inputContainer, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
              <MaterialIcons name="lock" size={20} color={isDark ? '#9AA0A6' : '#5F6368'} />
              <TextInput
                style={[styles.input, { color: isDark ? '#E8EAED' : '#202124' }]}
                placeholder="كلمة المرور"
                placeholderTextColor={isDark ? '#5F6368' : '#BDBDBD'}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                editable={!isLoading}
              />
              <TouchableOpacity onPress={() => setShowPassword(!showPassword)}>
                <MaterialIcons
                  name={showPassword ? 'visibility' : 'visibility-off'}
                  size={20}
                  color={isDark ? '#9AA0A6' : '#5F6368'}
                />
              </TouchableOpacity>
            </View>
          </View>

          {/* Main Button */}
          <LinearGradient
            colors={['#4285F4', '#7C4DFF']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.buttonGradient}
          >
            <TouchableOpacity
              style={styles.button}
              onPress={isSignUp ? handleSignUp : handleLogin}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.buttonText}>
                  {isSignUp ? 'إنشاء حساب' : 'تسجيل الدخول'}
                </Text>
              )}
            </TouchableOpacity>
          </LinearGradient>

          {/* Toggle Sign Up / Login */}
          <View style={styles.toggleContainer}>
            <Text style={[styles.toggleText, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
              {isSignUp ? 'لديك حساب بالفعل؟' : 'ليس لديك حساب؟'}
            </Text>
            <TouchableOpacity onPress={() => setIsSignUp(!isSignUp)} disabled={isLoading}>
              <Text style={styles.toggleLink}>
                {isSignUp ? 'تسجيل الدخول' : 'إنشاء حساب'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Divider */}
          <View style={[styles.divider, { borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
            <View style={[styles.dividerLine, { backgroundColor: isDark ? '#2D2D44' : '#E8EAED' }]} />
            <Text style={[styles.dividerText, { color: isDark ? '#5F6368' : '#BDBDBD' }]}>أو</Text>
            <View style={[styles.dividerLine, { backgroundColor: isDark ? '#2D2D44' : '#E8EAED' }]} />
          </View>

          {/* Social Login */}
          <View style={styles.socialContainer}>
            <TouchableOpacity
              style={[styles.socialButton, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}
              disabled={isLoading}
            >
              <MaterialIcons name="language" size={24} color="#4285F4" />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.socialButton, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}
              disabled={isLoading}
            >
              <MaterialIcons name="apple" size={24} color={isDark ? '#E8EAED' : '#202124'} />
            </TouchableOpacity>
          </View>

          {/* Guest Login */}
          <TouchableOpacity
            style={[styles.guestButton, { borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}
            onPress={handleGuestLogin}
            disabled={isLoading}
          >
            <Text style={[styles.guestButtonText, { color: isDark ? '#4285F4' : '#4285F4' }]}>
              الدخول كضيف
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 24,
    paddingBottom: 40,
    justifyContent: 'center',
  },
  logoContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 20,
  },
  logoText: {
    fontSize: 40,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 32,
  },
  form: {
    gap: 16,
    marginBottom: 24,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 12,
  },
  input: {
    flex: 1,
    fontSize: 16,
  },
  buttonGradient: {
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 16,
  },
  button: {
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  toggleContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
    marginBottom: 24,
  },
  toggleText: {
    fontSize: 14,
  },
  toggleLink: {
    fontSize: 14,
    fontWeight: '600',
    color: '#4285F4',
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
    gap: 12,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontSize: 12,
  },
  socialContainer: {
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'center',
    marginBottom: 24,
  },
  socialButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  guestButton: {
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
  },
  guestButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
