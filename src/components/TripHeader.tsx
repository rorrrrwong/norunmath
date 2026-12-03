import React, { useState } from 'react';
import { COMMON_CURRENCIES } from '../lib/fx';
import { buildMagicInviteLink } from '../lib/github';
import type { SyncStatus } from '../types';

interface TripHeaderProps {
  tripName: string;
  defaultCurrency: string;
  syncStatus: SyncStatus;
  syncMessage: string | null;
  token: string;
  isRefreshing: boolean;
  onChangeDefaultCurrency: (newCurrency: string) => void;
  onRefresh: () => void;
  onLockTrip: () => void;
}

export const TripHeader: React.FC<TripHeaderProps> = ({
  tripName,
  defaultCurrency,
  syncStatus,
  syncMessage,
  token,
  isRefreshing,
  onChangeDefaultCurrency,
  onRefresh,
  onLockTrip,
}) => {
  const [copied, setCopied] = useState(false);

  async function handleCopyInvite() {
    const link = buildMagicInviteLink(token, tripName);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt('Copy this Magic Invite Link:', link);
    }
  }

  const badgeClass =
    syncStatus === 'syncing'
      ? 'sync-badge sync-syncing'
      : syncStatus === 'saved'
      ? 'sync-badge sync-saved'
      : syncStatus === 'error'
      ? 'sync-badge sync-error'
      : 'sync-badge sync-idle';

  const badgeLabel =
    syncStatus === 'syncing'
      ? 'Syncing to GitHub...'
      : syncStatus === 'saved'
      ? 'Saved'
      : syncStatus === 'error'
      ? 'Sync Error'
      : 'Ready';

  return (
    <header className="card trip-header">
      <div className="trip-title-block">
        <div className="trip-title-row">
          <h1 className="trip-title">{tripName}</h1>
          <span className={badgeClass} role="status" aria-live="polite">
            <span className={`dot ${syncStatus === 'syncing' ? 'dot-pulse' : ''}`} />
            {badgeLabel}
          </span>
        </div>
        {syncMessage && (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            {syncMessage}
          </div>
        )}
      </div>

      <div className="trip-actions">
        <label className="sr-only" htmlFor="select-default-currency">
          Default Trip Currency
        </label>
        <select
          id="select-default-currency"
          className="select input-sm"
          style={{ width: 'auto', minWidth: '105px' }}
          value={defaultCurrency}
          onChange={(e) => onChangeDefaultCurrency(e.target.value)}
          title="Default Trip Currency"
        >
          {COMMON_CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>
              Base: {c.code}
            </option>
          ))}
        </select>

        <button
          id="btn-refresh-trip"
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onRefresh}
          disabled={isRefreshing || syncStatus === 'syncing'}
          title="Fetch latest trip updates from GitHub"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={isRefreshing ? 'spin' : ''}
            aria-hidden="true"
          >
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <polyline points="21 3 21 9 15 9" />
          </svg>
          {isRefreshing ? 'Refreshing...' : 'Refresh'}
        </button>

        {token && (
          <button
            id="btn-copy-invite"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleCopyInvite}
          >
            {copied ? 'Copied Invite!' : 'Copy Magic Invite Link'}
          </button>
        )}

        <button
          id="btn-lock-trip"
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onLockTrip}
        >
          Lock / Switch
        </button>
      </div>
    </header>
  );
};
