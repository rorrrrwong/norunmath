import React, { useState } from 'react';
import { COMMON_CURRENCIES } from '../lib/fx';
import { deriveTripId, decryptTripPayload } from '../lib/crypto';
import { fetchEncryptedTrip } from '../lib/github';
import type { TripData } from '../types';

interface TripAccessProps {
  initialTripName: string;
  token: string;
  tokenFromMagicLink: boolean;
  onTokenChange: (token: string) => void;
  onTripLoaded: (params: {
    tripId: string;
    tripData: TripData;
    password: string;
    isNew: boolean;
  }) => void;
}

export const TripAccess: React.FC<TripAccessProps> = ({
  initialTripName,
  token,
  tokenFromMagicLink,
  onTokenChange,
  onTripLoaded,
}) => {
  const [mode, setMode] = useState<'join' | 'create'>('join');
  const [tripName, setTripName] = useState(initialTripName);
  const [password, setPassword] = useState('');
  const [defaultCurrency, setDefaultCurrency] = useState('HKD');
  const [participantsText, setParticipantsText] = useState('Alice, Bob');
  const [showTokenInput, setShowTokenInput] = useState(!token);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedName = tripName.trim();
    if (!trimmedName) {
      setError('Please enter a Trip Name.');
      return;
    }
    if (!password) {
      setError('Please enter a Trip Password.');
      return;
    }

    setLoading(true);
    try {
      const tripId = await deriveTripId(trimmedName);

      if (mode === 'join') {
        const encrypted = await fetchEncryptedTrip(tripId, token);
        if (!encrypted) {
          setError(
            'Trip not found on GitHub. Check the Trip Name or switch to "Create New Trip".'
          );
          return;
        }
        const tripData = await decryptTripPayload(encrypted, password);
        onTripLoaded({ tripId, tripData, password, isNew: false });
      } else {
        if (!token.trim()) {
          setError('A GitHub Fine-Grained PAT is required to create and save a new trip.');
          setShowTokenInput(true);
          return;
        }

        const existing = await fetchEncryptedTrip(tripId, token);
        if (existing) {
          setError(
            'A trip with this name already exists on GitHub. Switch to "Join Existing Trip" or choose a different Trip Name.'
          );
          return;
        }

        const names = participantsText
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean);

        const uniqueNames = Array.from(new Set(names));
        if (uniqueNames.length === 0) {
          setError('Add at least one participant to start the trip.');
          return;
        }

        const now = new Date().toISOString();
        const tripData: TripData = {
          version: 1,
          tripName: trimmedName,
          defaultCurrency,
          participants: uniqueNames.map((name, idx) => ({
            id: `p_${Date.now()}_${idx}`,
            name,
          })),
          expenses: [],
          updatedAt: now,
        };

        onTripLoaded({ tripId, tripData, password, isNew: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to access trip.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="access-wrapper">
      <main className="card access-card">
        <div className="brand-header">
          <h1 className="brand-title">NoRunMath</h1>
          <p className="brand-subtitle">
            Zero-knowledge encrypted travel expenses &amp; settlement. All keys stay in memory.
          </p>
        </div>

        <div className="segmented segmented-full" role="tablist" aria-label="Trip access mode">
          <button
            id="tab-join-trip"
            type="button"
            role="tab"
            aria-selected={mode === 'join'}
            className={`segmented-btn ${mode === 'join' ? 'active' : ''}`}
            onClick={() => {
              setMode('join');
              setError(null);
            }}
          >
            Join Existing Trip
          </button>
          <button
            id="tab-create-trip"
            type="button"
            role="tab"
            aria-selected={mode === 'create'}
            className={`segmented-btn ${mode === 'create' ? 'active' : ''}`}
            onClick={() => {
              setMode('create');
              setError(null);
            }}
          >
            Create New Trip
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack" style={{ gap: '14px' }}>
          <div className="field">
            <label className="field-label" htmlFor="input-trip-name">
              Trip Name
            </label>
            <input
              id="input-trip-name"
              className="input"
              type="text"
              placeholder="e.g., Tokyo Autumn 2026"
              value={tripName}
              onChange={(e) => setTripName(e.target.value)}
              autoComplete="off"
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="input-trip-password">
              Trip Password (Encryption Key)
            </label>
            <input
              id="input-trip-password"
              className="input"
              type="password"
              placeholder="Shared secret passphrase"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
              required
            />
          </div>

          {mode === 'create' && (
            <>
              <div className="field">
                <label className="field-label" htmlFor="select-initial-currency">
                  Default Trip Currency
                </label>
                <select
                  id="select-initial-currency"
                  className="select"
                  value={defaultCurrency}
                  onChange={(e) => setDefaultCurrency(e.target.value)}
                >
                  {COMMON_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="input-initial-participants">
                  Participants (comma-separated)
                </label>
                <input
                  id="input-initial-participants"
                  className="input"
                  type="text"
                  placeholder="Alice, Bob, Carol"
                  value={participantsText}
                  onChange={(e) => setParticipantsText(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="token-box">
            <div className="token-status">
              <span>
                {token
                  ? tokenFromMagicLink
                    ? 'Magic Link token loaded in memory'
                    : 'GitHub PAT set for this session'
                  : 'GitHub Token (required for saving)'}
              </span>
              {token && (
                <button
                  id="btn-toggle-token"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowTokenInput((v) => !v)}
                >
                  {showTokenInput ? 'Hide' : 'Edit'}
                </button>
              )}
            </div>

            {(showTokenInput || !token) && (
              <input
                id="input-github-token"
                className="input input-sm mono"
                type="password"
                placeholder="github_pat_..."
                value={token}
                onChange={(e) => onTokenChange(e.target.value)}
                autoComplete="off"
              />
            )}
          </div>

          {error && (
            <div className="banner banner-error" role="alert">
              <span>{error}</span>
            </div>
          )}

          <button
            id="btn-access-submit"
            type="submit"
            className="btn btn-primary btn-full"
            disabled={loading}
          >
            {loading
              ? mode === 'join'
                ? 'Decrypting Trip...'
                : 'Checking & Creating...'
              : mode === 'join'
              ? 'Open Trip'
              : 'Create Encrypted Trip'}
          </button>
        </form>
      </main>
    </div>
  );
};
