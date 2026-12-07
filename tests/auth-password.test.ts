import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocked = vi.hoisted(() => {
  const values = new Map<string, string>();
  const storage = {
    getItem: vi.fn(async (key: string) => values.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { values.delete(key); }),
  };
  return { values, storage };
});
const { values, storage } = mocked;

vi.mock('@react-native-async-storage/async-storage', () => ({ default: mocked.storage }));
vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'sha256' },
  digestStringAsync: vi.fn(async (_algorithm: string, value: string) => `fixture-hash:${value}`),
  randomUUID: vi.fn(() => 'fixture-uuid'),
}));

import { authService } from '../lib/auth-service';
import { createPasswordRecord, PASSWORD_RECORD_PREFIX, verifyPassword } from '../lib/password-hasher';

describe('PBKDF2 password storage', () => {
  beforeEach(async () => {
    if (authService.getCurrentUser()) await authService.logout();
    values.clear();
    vi.clearAllMocks();
  });

  it('creates a salted, versioned record and verifies it', async () => {
    const record = await createPasswordRecord('كلمة-مرور-قوية');
    expect(record.startsWith(`${PASSWORD_RECORD_PREFIX}$sha256$`)).toBe(true);
    expect(record).not.toContain('كلمة-مرور-قوية');
    await expect(verifyPassword('كلمة-مرور-قوية', record)).resolves.toMatchObject({ valid: true, needsUpgrade: false });
    await expect(verifyPassword('كلمة-مرور-خاطئة', record)).resolves.toMatchObject({ valid: false });
  });

  it('registers users without storing plaintext passwords', async () => {
    const user = await authService.register('مستخدم', 'new@example.test', 'secret-password');
    const stored = JSON.parse(values.get(`gassar_user_${user.email}`)!);
    expect(stored.password.startsWith(`${PASSWORD_RECORD_PREFIX}$sha256$`)).toBe(true);
    expect(stored.password).not.toContain('secret-password');
  });

  it('upgrades a legacy SHA-256 record after a successful login', async () => {
    const user = { id: 'legacy-id', name: 'قديم', email: 'legacy@example.test', createdAt: 1, lastLogin: 1 };
    values.set(`gassar_user_${user.email}`, JSON.stringify({ user, password: 'fixture-hash:legacy-pass' }));
    await authService.login(user.email, 'legacy-pass');
    const upgraded = JSON.parse(values.get(`gassar_user_${user.email}`)!);
    expect(upgraded.password.startsWith(`${PASSWORD_RECORD_PREFIX}$sha256$`)).toBe(true);
    await expect(verifyPassword('legacy-pass', upgraded.password)).resolves.toMatchObject({ valid: true });
  });

  it('writes a new PBKDF2 record when changing password', async () => {
    const user = await authService.register('مستخدم', 'change@example.test', 'old-password');
    await authService.changePassword('old-password', 'new-password');
    const stored = JSON.parse(values.get(`gassar_user_${user.email}`)!);
    expect(stored.password.startsWith(`${PASSWORD_RECORD_PREFIX}$sha256$`)).toBe(true);
    await expect(verifyPassword('new-password', stored.password)).resolves.toMatchObject({ valid: true });
    await expect(verifyPassword('old-password', stored.password)).resolves.toMatchObject({ valid: false });
  });
});
