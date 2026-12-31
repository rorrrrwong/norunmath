import React, { useState } from 'react';
import { COMMON_CURRENCIES } from '../lib/fx';
import { deriveTripId, decryptTripPayload } from '../lib/crypto';
import { fetchEncryptedTrip } from '../lib/db';
import type { TripData } from '../types';
import { DateRangePicker } from './DateRangePicker';

interface TripAccessProps {
  initialTripName: string;
  onTripLoaded: (params: {
    tripId: string;
    tripData: TripData;
    password: string;
    isNew: boolean;
    travelPlanEnabled?: boolean;
    createdAt?: string;
  }) => void;
}

export const TripAccess: React.FC<TripAccessProps> = ({
  initialTripName,
  onTripLoaded,
}) => {
  const [mode, setMode] = useState<'join' | 'create'>('join');
  const [tripName, setTripName] = useState(initialTripName);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [defaultCurrency, setDefaultCurrency] = useState('HKD');
  const [participantsText, setParticipantsText] = useState('');
  const [startDate, setStartDate] = useState<string | undefined>(undefined);
  const [endDate, setEndDate] = useState<string | undefined>(undefined);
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
        const encrypted = await fetchEncryptedTrip(tripId);
        if (!encrypted) {
          setError(
            'Trip not found in database. Check the Trip Name or switch to "Create New Trip".'
          );
          return;
        }
        const tripData = await decryptTripPayload(encrypted, password);
        onTripLoaded({
          tripId,
          tripData,
          password,
          isNew: false,
          travelPlanEnabled: encrypted.travelPlanEnabled === true,
          createdAt: encrypted.createdAt,
        });
      } else {
        if (password.length < 6) {
          setError('Please choose a Trip Password with at least 6 characters.');
          return;
        }

        const existing = await fetchEncryptedTrip(tripId);
        if (existing) {
          setError(
            'A trip with this name already exists. Switch to "Join Existing Trip" or choose a different Trip Name.'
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
          travelPlan:
            startDate || endDate
              ? { startDate, endDate, spots: [] }
              : undefined,
          updatedAt: now,
        };

        onTripLoaded({
          tripId,
          tripData,
          password,
          isNew: true,
          travelPlanEnabled: false,
          createdAt: now,
        });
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
            Travel expenses &amp; settlement. Mo dak zau sou!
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
              setShowPassword(false);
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

        <form onSubmit={handleSubmit} className="stack" style={{ gap: '14px' }} autoComplete="on">
          <div className="field">
            <label className="field-label" htmlFor="input-trip-name">
              Trip Name
            </label>
            <input
              id="input-trip-name"
              name="username"
              className="input"
              type="text"
              placeholder="e.g. redsuntrainingcamp"
              value={tripName}
              onChange={(e) => setTripName(e.target.value)}
              autoComplete="username"
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="input-trip-password">
              Trip Password
            </label>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                id="input-trip-password"
                name="password"
                className="input"
                type={mode === 'create' && showPassword ? 'text' : 'password'}
                placeholder="Shared password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                required
              />
              {mode === 'create' && (
                <button
                  id="btn-toggle-password"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ flexShrink: 0 }}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              )}
            </div>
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
                  placeholder="一心, 允行, 念慈"
                  autoComplete="off"
                  value={participantsText}
                  onChange={(e) => setParticipantsText(e.target.value)}
                />
              </div>

              <div className="field">
                <span className="field-label">Trip Dates (Optional)</span>
                <DateRangePicker
                  triggerId="btn-create-trip-dates"
                  triggerClassName="input mono drp-input-trigger"
                  startDate={startDate}
                  endDate={endDate}
                  placeholder="Select trip date range"
                  startLabel="start"
                  endLabel="end"
                  allowClear
                  onChange={(nextStart, nextEnd) => {
                    setStartDate(nextStart);
                    setEndDate(nextEnd);
                  }}
                />
              </div>
            </>
          )}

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
