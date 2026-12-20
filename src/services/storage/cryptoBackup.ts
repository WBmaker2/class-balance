import type { GradeBalanceSnapshot } from '../../types/classBalance';

interface EncryptedBackupEnvelope {
  format: 'CLASSBALANCE_ENCRYPTED_BACKUP';
  version: 1;
  saltBase64: string;
  ivBase64: string;
  cipherBase64: string;
  createdAt: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function deriveKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * 스냅샷을 비밀번호 기반 AES-GCM으로 암호화해 안전한 JSON 문자열로 변환
 * (학년부장 ↔ 교무부장 간 파일 공유용)
 */
export async function encryptSnapshotBackup(
  snapshot: GradeBalanceSnapshot,
  password: string
): Promise<string> {
  if (password.trim().length < 4) {
    throw new Error('백업 비밀번호는 최소 4자 이상 입력해 주세요.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);

  const plaintext = new TextEncoder().encode(JSON.stringify(snapshot));
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

  const envelope: EncryptedBackupEnvelope = {
    format: 'CLASSBALANCE_ENCRYPTED_BACKUP',
    version: 1,
    saltBase64: bytesToBase64(salt),
    ivBase64: bytesToBase64(iv),
    cipherBase64: bytesToBase64(new Uint8Array(cipherBuffer)),
    createdAt: new Date().toISOString(),
  };

  return JSON.stringify(envelope, null, 2);
}

/**
 * 암호화 백업 JSON 문자열을 비밀번호로 복호화
 */
export async function decryptSnapshotBackup(
  rawJson: string,
  password: string
): Promise<GradeBalanceSnapshot> {
  let envelope: EncryptedBackupEnvelope;
  try {
    envelope = JSON.parse(rawJson) as EncryptedBackupEnvelope;
  } catch {
    throw new Error('유효한 JSON 백업 파일이 아닙니다.');
  }

  if (envelope.format !== 'CLASSBALANCE_ENCRYPTED_BACKUP') {
    throw new Error('ClassBalance 암호화 백업 형식이 아닙니다.');
  }

  const salt = base64ToBytes(envelope.saltBase64);
  const iv = base64ToBytes(envelope.ivBase64);
  const cipher = base64ToBytes(envelope.cipherBase64);
  const key = await deriveKey(password, salt);

  try {
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipher as BufferSource
    );
    const decoded = new TextDecoder().decode(plainBuffer);
    return JSON.parse(decoded) as GradeBalanceSnapshot;
  } catch {
    throw new Error('비밀번호가 일치하지 않거나 백업 파일이 손상되었습니다.');
  }
}
