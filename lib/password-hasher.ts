import * as Crypto from 'expo-crypto';
import { pbkdf2Async } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils';

export const PASSWORD_RECORD_PREFIX = 'pbkdf2-sha256';
export const PASSWORD_ITERATIONS = 150_000;
export const PASSWORD_KEY_LENGTH = 32;
export const PASSWORD_SALT_LENGTH = 16;

type ParsedRecord = {
  iterations: number;
  salt: Uint8Array;
  hash: Uint8Array;
};

export type PasswordVerification = {
  valid: boolean;
  needsUpgrade: boolean;
};

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

function parseRecord(record: string): ParsedRecord | null {
  const [prefix, algorithm, iterationsText, saltText, hashText] = record.split('$');
  const iterations = Number(iterationsText);
  if (prefix !== PASSWORD_RECORD_PREFIX || algorithm !== 'sha256' || !Number.isSafeInteger(iterations) || iterations < 50_000 || iterations > 1_000_000) return null;
  try {
    const salt = hexToBytes(saltText || '');
    const hash = hexToBytes(hashText || '');
    if (salt.length < 16 || hash.length !== PASSWORD_KEY_LENGTH) return null;
    return { iterations, salt, hash };
  } catch {
    return null;
  }
}

export async function createPasswordRecord(password: string): Promise<string> {
  if (!password) throw new Error('كلمة المرور لا يمكن أن تكون فارغة');
  const salt = randomBytes(PASSWORD_SALT_LENGTH);
  const derived = await pbkdf2Async(sha256, password, salt, {
    c: PASSWORD_ITERATIONS,
    dkLen: PASSWORD_KEY_LENGTH,
    asyncTick: 10,
  });
  return `${PASSWORD_RECORD_PREFIX}$sha256$${PASSWORD_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

export async function verifyPassword(password: string, record: string): Promise<PasswordVerification> {
  const parsed = parseRecord(record);
  if (parsed) {
    const derived = await pbkdf2Async(sha256, password, parsed.salt, {
      c: parsed.iterations,
      dkLen: parsed.hash.length,
      asyncTick: 10,
    });
    return { valid: constantTimeEqual(derived, parsed.hash), needsUpgrade: parsed.iterations < PASSWORD_ITERATIONS };
  }

  // Legacy records were unsalted SHA-256. They remain readable only to permit
  // a one-time upgrade after a successful login; new writes never use them.
  const legacyHash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, password);
  return { valid: constantTimeEqual(new TextEncoder().encode(legacyHash), new TextEncoder().encode(record)), needsUpgrade: true };
}
