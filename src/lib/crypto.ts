import type { EncryptedPayload, TripData } from '../types';

const LEGACY_PBKDF2_ITERATIONS = 150_000;
const CURRENT_PBKDF2_ITERATIONS = 600_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

function getCrypto(): Crypto {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('Web Crypto API is not available in this environment.');
  }
  return globalThis.crypto;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function sha256Hex(input: string): Promise<string> {
  const cryptoApi = getCrypto();
  const encoded = new TextEncoder().encode(input);
  const digest = await cryptoApi.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Derive a deterministic, URL-safe 64-char hex trip_id from the trip name.
 */
export async function deriveTripId(tripName: string): Promise<string> {
  return sha256Hex(tripName.trim().toLowerCase());
}

// In-memory cache of PBKDF2-derived write master key per session (never persisted)
const writeMasterKeyCache = new Map<string, string>();

async function deriveWriteMasterKey(tripId: string, password: string): Promise<string> {
  const cacheKey = `${tripId}:${password}`;
  const cached = writeMasterKeyCache.get(cacheKey);
  if (cached) return cached;

  const cryptoApi = getCrypto();
  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const salt = new TextEncoder().encode(`norunmath-write-salt-v1:${tripId}`);
  const bits = await cryptoApi.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: CURRENT_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const hex = bytesToHex(new Uint8Array(bits));
  writeMasterKeyCache.set(cacheKey, hex);
  return hex;
}

/**
 * Derive one-time write proof and next-step verifier for Firestore Security Rules.
 * Prevents unauthenticated overwriting of existing trips without knowing the Trip Password.
 */
export async function deriveWriteAuthStep(
  tripId: string,
  password: string,
  nextSeq: number
): Promise<{ writeProof: string; writeVerifier: string }> {
  const masterKey = await deriveWriteMasterKey(tripId, password);
  const writeProof = await sha256Hex(`${masterKey}:${nextSeq}`);
  const nextToken = await sha256Hex(`${masterKey}:${nextSeq + 1}`);
  const writeVerifier = await sha256Hex(nextToken);
  return { writeProof, writeVerifier };
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const cryptoApi = getCrypto();
  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return cryptoApi.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptTripPayload(
  data: TripData,
  password: string
): Promise<EncryptedPayload> {
  const cryptoApi = getCrypto();
  const salt = cryptoApi.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = cryptoApi.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveAesKey(password, salt, CURRENT_PBKDF2_ITERATIONS);

  const plaintext = new TextEncoder().encode(JSON.stringify(data));
  const encryptedBuffer = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    plaintext
  );

  return {
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    iterations: CURRENT_PBKDF2_ITERATIONS,
  };
}

export async function decryptTripPayload(
  payload: EncryptedPayload,
  password: string
): Promise<TripData> {
  const cryptoApi = getCrypto();
  if (!payload?.salt || !payload?.iv || !payload?.ciphertext) {
    throw new Error('Invalid encrypted trip payload.');
  }

  const salt = base64ToBytes(payload.salt);
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.ciphertext);
  const iterations =
    typeof payload.iterations === 'number' && payload.iterations >= LEGACY_PBKDF2_ITERATIONS
      ? payload.iterations
      : LEGACY_PBKDF2_ITERATIONS;
  const key = await deriveAesKey(password, salt, iterations);

  try {
    const decryptedBuffer = await cryptoApi.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext)
    );
    const json = new TextDecoder().decode(decryptedBuffer);
    const parsed = JSON.parse(json) as TripData;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.participants)) {
      throw new Error('Decrypted payload has unexpected format.');
    }
    return parsed;
  } catch (err) {
    if (err instanceof Error && err.message.includes('unexpected format')) {
      throw err;
    }
    throw new Error('Incorrect trip password or corrupted encrypted data.');
  }
}
