import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { dataKey, namespaceFor, type DataIdentity } from '@/src/chat/chat-repository';
import { deleteModelSettingsNamespace } from './model-settings-storage';

export interface User {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  createdAt: number;
  lastLogin: number;
}

export interface AuthSession {
  user: User;
  token: string;
  expiresAt: number;
}

class AuthService {
  private identityEpoch = 0;
  private sessionQueue: Promise<unknown> = Promise.resolve();
  private writeSession(operation: () => Promise<void>): Promise<void> {
    const task = this.sessionQueue.catch(() => undefined).then(operation); this.sessionQueue = task; return task;
  }
  private currentUser: User | null = null;
  private currentSession: AuthSession | null = null;
  private deletionListeners = new Set<(identity: DataIdentity) => Promise<void>>();
  subscribeDataDeletion(listener: (identity: DataIdentity) => Promise<void>) {
    this.deletionListeners.add(listener); return () => { this.deletionListeners.delete(listener); };
  }
  private identityListeners = new Set<(identity: DataIdentity) => void>();
  getDataIdentity(): DataIdentity {
    return this.currentUser?.id ? { kind: 'local', id: this.currentUser.id } : { kind: 'guest' };
  }
  subscribeIdentity(listener: (identity: DataIdentity) => void) {
    this.identityListeners.add(listener);
    return () => { this.identityListeners.delete(listener); };
  }
  private emitIdentity() { this.identityListeners.forEach(listener => listener(this.getDataIdentity())); }

  async initialize() {
    const epoch = this.identityEpoch;
    try {
      const savedSession = await AsyncStorage.getItem('gassar_auth_session');
      if (epoch !== this.identityEpoch) return;
      if (savedSession) {
        const session = JSON.parse(savedSession);
        // التحقق من انتهاء الجلسة
        if (session.expiresAt > Date.now()) {
          this.currentSession = session;
          this.currentUser = session.user;
        } else {
          // حذف الجلسة المنتهية
          await AsyncStorage.removeItem('gassar_auth_session');
        }
      }
    } catch (error) {
      console.error('Error initializing auth:', error);
    }
  }

  async register(name: string, email: string, password: string): Promise<User> {
    try {
      // التحقق من عدم وجود مستخدم بنفس البريد
      const existingUser = await AsyncStorage.getItem(`gassar_user_${email}`);
      if (existingUser) {
        throw new Error('هذا البريد الإلكتروني مسجل بالفعل');
      }

      // إنشاء معرّف فريد
      const userId = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        `${email}${Date.now()}`
      );

      // تشفير كلمة المرور
      const hashedPassword = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        password
      );

      const user: User = {
        id: userId,
        name,
        email,
        createdAt: Date.now(),
        lastLogin: Date.now(),
      };

      // حفظ بيانات المستخدم
      await AsyncStorage.setItem(`gassar_user_${email}`, JSON.stringify({
        user,
        password: hashedPassword,
      }));

      // إنشاء جلسة
      await this.createSession(user);

      return user;
    } catch (error) {
      console.error('Error registering user:', error);
      throw error;
    }
  }

  async login(email: string, password: string): Promise<User> {
    try {
      const userData = await AsyncStorage.getItem(`gassar_user_${email}`);
      if (!userData) {
        throw new Error('البريد الإلكتروني أو كلمة المرور غير صحيحة');
      }

      const { user, password: hashedPassword } = JSON.parse(userData);

      // التحقق من كلمة المرور
      const inputHash = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        password
      );

      if (inputHash !== hashedPassword) {
        throw new Error('البريد الإلكتروني أو كلمة المرور غير صحيحة');
      }

      // تحديث آخر تسجيل دخول
      user.lastLogin = Date.now();
      await AsyncStorage.setItem(`gassar_user_${email}`, JSON.stringify({
        user,
        password: hashedPassword,
      }));

      // إنشاء جلسة
      await this.createSession(user);

      return user;
    } catch (error) {
      console.error('Error logging in:', error);
      throw error;
    }
  }

  private async createSession(user: User): Promise<AuthSession> {
    const epoch = ++this.identityEpoch;
    try {
      // إنشاء توكن
      const token = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        `${user.id}${Date.now()}${Math.random()}`
      );

      const session: AuthSession = {
        user,
        token,
        expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000, // 30 يوم
      };

      // Publish identity only after an owned session write succeeds.
      await this.writeSession(async () => {
        if (epoch !== this.identityEpoch) throw new Error('انتهت عملية الهوية؛ أعد المحاولة.');
        await AsyncStorage.setItem('gassar_auth_session', JSON.stringify(session));
      });
      if (epoch !== this.identityEpoch) return session;
      this.currentSession = session;
      this.currentUser = user;
      this.emitIdentity();

      return session;
    } catch (error) {
      console.error('Error creating session:', error);
      throw error;
    }
  }

  async logout(): Promise<void> {
    ++this.identityEpoch;
    try {
      this.currentUser = null;
      this.currentSession = null;
      this.emitIdentity(); // privacy boundary is immediate even if storage removal fails
      await this.writeSession(() => AsyncStorage.removeItem('gassar_auth_session'));
    } catch (error) {
      console.error('Error logging out:', error);
      throw error;
    }
  }

  getCurrentUser(): User | null {
    return this.currentUser;
  }

  getCurrentSession(): AuthSession | null {
    return this.currentSession;
  }

  isAuthenticated(): boolean {
    return this.currentSession !== null && this.currentSession.expiresAt > Date.now();
  }

  async updateProfile(updates: Partial<User>): Promise<User> {
    try {
      if (!this.currentUser) {
        throw new Error('لا يوجد مستخدم مسجل دخول');
      }

      const updated = { ...this.currentUser, ...updates };

      // حفظ التحديثات
      const userData = await AsyncStorage.getItem(`gassar_user_${this.currentUser.email}`);
      if (userData) {
        const { password } = JSON.parse(userData);
        await AsyncStorage.setItem(`gassar_user_${this.currentUser.email}`, JSON.stringify({
          user: updated,
          password,
        }));
      }

      this.currentUser = updated;
      if (this.currentSession) {
        this.currentSession.user = updated;
        await AsyncStorage.setItem('gassar_auth_session', JSON.stringify(this.currentSession));
      }

      return updated;
    } catch (error) {
      console.error('Error updating profile:', error);
      throw error;
    }
  }

  async changePassword(oldPassword: string, newPassword: string): Promise<void> {
    try {
      if (!this.currentUser) {
        throw new Error('لا يوجد مستخدم مسجل دخول');
      }

      const userData = await AsyncStorage.getItem(`gassar_user_${this.currentUser.email}`);
      if (!userData) {
        throw new Error('بيانات المستخدم غير موجودة');
      }

      const { user, password: hashedPassword } = JSON.parse(userData);

      // التحقق من كلمة المرور القديمة
      const oldHash = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        oldPassword
      );

      if (oldHash !== hashedPassword) {
        throw new Error('كلمة المرور القديمة غير صحيحة');
      }

      // تشفير كلمة المرور الجديدة
      const newHash = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        newPassword
      );

      // حفظ كلمة المرور الجديدة
      await AsyncStorage.setItem(`gassar_user_${this.currentUser.email}`, JSON.stringify({
        user,
        password: newHash,
      }));
    } catch (error) {
      console.error('Error changing password:', error);
      throw error;
    }
  }

  async deleteAccount(): Promise<void> {
    const user = this.currentUser;
    if (!user) throw new Error('لا يوجد مستخدم مسجل دخول');
    ++this.identityEpoch;
    const identity: DataIdentity = { kind: 'local', id: user.id };
    const namespace = namespaceFor(identity);
    // Capture A once; deletion must never follow this.currentUser into a later account B.
    // Install all queue fences before yielding, then hide A immediately.
    const cleanup = [...this.deletionListeners].map(listener => listener(identity));
    cleanup.push(deleteModelSettingsNamespace(namespace));
    this.currentUser = null; this.currentSession = null; this.emitIdentity();
    cleanup.push(this.writeSession(() => AsyncStorage.removeItem('gassar_auth_session')));
    await Promise.all(cleanup);
    await AsyncStorage.removeItem(`gassar_user_${user.email}`);
    const keys = await AsyncStorage.getAllKeys();
    const owned = keys.filter(key => key === dataKey(namespace)
      || key.startsWith(`gassar_model_settings_v2:${namespace}:`)
      || key === `gassar_conversation_${user.id}` || key.startsWith(`gassar_conversation_${user.id}_`));
    for (const key of owned) await AsyncStorage.removeItem(key);
    // Do not call logout here: B may have signed in while A's cleanup awaited storage.
  }

  // دعم تسجيل الدخول الاجتماعي (محاكاة)
  async loginWithGoogle(googleId: string, name: string, email: string): Promise<User> {
    try {
      // التحقق من وجود المستخدم
      let userData = await AsyncStorage.getItem(`gassar_user_${email}`);

      if (!userData) {
        // إنشاء مستخدم جديد
        const userId = await Crypto.digestStringAsync(
          Crypto.CryptoDigestAlgorithm.SHA256,
          `google_${googleId}`
        );

        const user: User = {
          id: userId,
          name,
          email,
          createdAt: Date.now(),
          lastLogin: Date.now(),
        };

        await AsyncStorage.setItem(`gassar_user_${email}`, JSON.stringify({
          user,
          password: `google_${googleId}`,
          provider: 'google',
        }));

        await this.createSession(user);
        return user;
      } else {
        // تسجيل دخول المستخدم الموجود
        const { user } = JSON.parse(userData);
        user.lastLogin = Date.now();
        await this.createSession(user);
        return user;
      }
    } catch (error) {
      console.error('Error logging in with Google:', error);
      throw error;
    }
  }

  async loginWithApple(appleId: string, name: string, email: string): Promise<User> {
    try {
      // التحقق من وجود المستخدم
      let userData = await AsyncStorage.getItem(`gassar_user_${email}`);

      if (!userData) {
        // إنشاء مستخدم جديد
        const userId = await Crypto.digestStringAsync(
          Crypto.CryptoDigestAlgorithm.SHA256,
          `apple_${appleId}`
        );

        const user: User = {
          id: userId,
          name,
          email,
          createdAt: Date.now(),
          lastLogin: Date.now(),
        };

        await AsyncStorage.setItem(`gassar_user_${email}`, JSON.stringify({
          user,
          password: `apple_${appleId}`,
          provider: 'apple',
        }));

        await this.createSession(user);
        return user;
      } else {
        // تسجيل دخول المستخدم الموجود
        const { user } = JSON.parse(userData);
        user.lastLogin = Date.now();
        await this.createSession(user);
        return user;
      }
    } catch (error) {
      console.error('Error logging in with Apple:', error);
      throw error;
    }
  }
}

export const authService = new AuthService();
