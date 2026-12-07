import { describe, expect, it } from 'vitest';
import {
  decryptTripPayload,
  deriveTripId,
  deriveWriteAuthStep,
  encryptTripPayload,
} from './crypto';
import type { TripData } from '../types';

describe('zero-knowledge crypto', () => {
  it('derives deterministic lowercase SHA-256 trip_id', async () => {
    const id1 = await deriveTripId('  Tokyo Trip 2026 ');
    const id2 = await deriveTripId('tokyo trip 2026');
    expect(id1).toBe(id2);
    expect(id1).toMatch(/^[a-f0-9]{64}$/);
  });

  it('encrypts and decrypts trip payload with PBKDF2 (600k) + AES-256-GCM', async () => {
    const sampleTrip: TripData = {
      version: 1,
      tripName: 'Kyoto Autumn',
      defaultCurrency: 'HKD',
      participants: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      expenses: [],
      updatedAt: '2026-12-03T00:00:00Z',
    };

    const encrypted = await encryptTripPayload(sampleTrip, 'super-secret-pass');
    expect(encrypted.salt).toBeTruthy();
    expect(encrypted.iv).toBeTruthy();
    expect(encrypted.ciphertext).toBeTruthy();
    expect(encrypted.iterations).toBe(600_000);
    expect(encrypted.ciphertext).not.toContain('Kyoto');

    const decrypted = await decryptTripPayload(encrypted, 'super-secret-pass');
    expect(decrypted).toEqual(sampleTrip);
  });

  it('chains one-time write proofs cleanly across sequence numbers', async () => {
    const tripId = await deriveTripId('Chain Test');
    const step0 = await deriveWriteAuthStep(tripId, 'my-secret-pw', 0);
    const step1 = await deriveWriteAuthStep(tripId, 'my-secret-pw', 1);

    expect(step0.writeVerifier).toMatch(/^[a-f0-9]{64}$/);
    expect(step1.writeProof).toMatch(/^[a-f0-9]{64}$/);

    // Verify SHA-256(step1.writeProof) === step0.writeVerifier
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(step1.writeProof)
    );
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(hex).toBe(step0.writeVerifier);
  });

  it('rejects wrong password on decryption', async () => {
    const sampleTrip: TripData = {
      version: 1,
      tripName: 'Secret Trip',
      defaultCurrency: 'USD',
      participants: [{ id: 'p1', name: 'Alice' }],
      expenses: [],
      updatedAt: '2026-12-03T00:00:00Z',
    };

    const encrypted = await encryptTripPayload(sampleTrip, 'correct-password');
    await expect(
      decryptTripPayload(encrypted, 'wrong-password')
    ).rejects.toThrow(/Incorrect trip password/);
  });
});
