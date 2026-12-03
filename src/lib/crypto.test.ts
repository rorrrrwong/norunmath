import { describe, expect, it } from 'vitest';
import { decryptTripPayload, deriveTripId, encryptTripPayload } from './crypto';
import type { TripData } from '../types';

describe('zero-knowledge crypto', () => {
  it('derives deterministic lowercase SHA-256 trip_id', async () => {
    const id1 = await deriveTripId('  Tokyo Trip 2026 ');
    const id2 = await deriveTripId('tokyo trip 2026');
    expect(id1).toBe(id2);
    expect(id1).toMatch(/^[a-f0-9]{64}$/);
  });

  it('encrypts and decrypts trip payload with PBKDF2 + AES-256-GCM', async () => {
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
    expect(encrypted.ciphertext).not.toContain('Kyoto');

    const decrypted = await decryptTripPayload(encrypted, 'super-secret-pass');
    expect(decrypted).toEqual(sampleTrip);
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
