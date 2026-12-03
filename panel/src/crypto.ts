import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'crypto';
import { logger } from './logger';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;
const SALT_LENGTH = 32;

let derivedKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  if (derivedKey) return derivedKey;
  const raw = process.env.PANEL_ENCRYPTION_KEY;
  if (!raw || raw.length < 16) {
    throw new Error('Missing or too short PANEL_ENCRYPTION_KEY (min 16 chars)');
  }
  // Derive a fixed 256-bit key from the env secret using SHA-256 so the key
  // material is independent of the exact env value length.
  derivedKey = createHash('sha256').update(raw).digest();
  return derivedKey;
}

export function encryptSecret(plaintext: string | null | undefined): string | null {
  if (plaintext === null || plaintext === undefined || plaintext === '') return plaintext as null;
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);
  const salt = randomBytes(SALT_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const combined = Buffer.concat([salt, iv, tag, encrypted]);
  return `enc:${combined.toString('base64')}`;
}

export function encryptSecretSafe(value: string | null | undefined): string {
  if (!value) return '';
  if (isEncrypted(value)) return value;
  try {
    return encryptSecret(value) ?? value;
  } catch {
    // Sin PANEL_ENCRYPTION_KEY (entorno de test/legado) se deja el valor plano.
    return value;
  }
}

export function decryptSecret(ciphertext: string | null | undefined): string | null {
  if (ciphertext === null || ciphertext === undefined || ciphertext === '') return ciphertext as null;
  if (typeof ciphertext !== 'string' || !ciphertext.startsWith('enc:')) return ciphertext as string | null;
  try {
    const key = getEncryptionKey();
    const data = Buffer.from(ciphertext.slice(4), 'base64');
    if (data.length < SALT_LENGTH + IV_LENGTH + TAG_LENGTH) {
      logger.warn('[crypto] Formato de secreto encriptado inválido');
      return null;
    }
    const iv = data.subarray(SALT_LENGTH, SALT_LENGTH + IV_LENGTH);
    const tag = data.subarray(SALT_LENGTH + IV_LENGTH, SALT_LENGTH + IV_LENGTH + TAG_LENGTH);
    const encrypted = data.subarray(SALT_LENGTH + IV_LENGTH + TAG_LENGTH);
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch (err: any) {
    logger.warn('[crypto] No se pudo desencriptar un secreto (¿cambiaste PANEL_ENCRYPTION_KEY?):', err.message);
    return null;
  }
}

export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith('enc:');
}

export function hashSecretForCompare(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('hex');
}
