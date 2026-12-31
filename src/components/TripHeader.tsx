import React, { useState } from 'react';
import { COMMON_CURRENCIES } from '../lib/fx';
import { buildMagicInviteLink } from '../lib/db';
import type { SyncStatus } from '../types';

interface TripHeaderProps {
  tripName: string;
  defaultCurrency: string;
  syncStatus: SyncStatus;
  syncMessage: string | null;
  isRefreshing: boolean;
  isExportingPdf: boolean;
  startDate?: string;
  endDate?: string;
  pdfTitle?: string;
  onChangeDateRange?: (startDate: string | undefined, endDate: string | undefined) => void;
  onChangeDefaultCurrency: (newCurrency: string) => void;
  onRefresh: () => void;
  onSavePdf: () => void;
  onLockTrip: () => void;
}

export const TripHeader: React.FC<TripHeaderProps> = ({
  tripName,
  defaultCurrency,
  syncStatus,
  syncMessage,
  isRefreshing,
  isExportingPdf,
  startDate,
  endDate,
  pdfTitle = 'Download trip summary as PDF',
  onChangeDateRange,
  onChangeDefaultCurrency,
  onRefresh,
  onSavePdf,
  onLockTrip,
}) => {
  const [copied, setCopied] = useState(false);
  const [editingDates, setEditingDates] = useState(false);
  const [draftStart, setDraftStart] = useState(startDate ?? '');
  const [draftEnd, setDraftEnd] = useState(endDate ?? '');

  async function handleCopyInvite() {
    const link = buildMagicInviteLink(tripName);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt('Copy this Invite Link:', link);
    }
  }

  function handleOpenDateEdit() {
    setDraftStart(startDate ?? '');
    setDraftEnd(endDate ?? '');
    setEditingDates(true);
  }

  function handleSaveDates(e: React.FormEvent) {
    e.preventDefault();
    if (!onChangeDateRange) return;
    const s = draftStart.trim() || undefined;
    let en = draftEnd.trim() || undefined;
    if (s && en && en < s) {
      en = s;
    }
    onChangeDateRange(s, en);
    setEditingDates(false);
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
      ? 'Saving...'
      : syncStatus === 'saved'
      ? 'Saved'
      : syncStatus === 'error'
      ? 'Sync Error'
      : 'Ready';

  const hasDateRange = Boolean(startDate || endDate);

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

        {onChangeDateRange && (
          <div className="trip-dates-row">
            {!editingDates ? (
              <button
                id="btn-edit-trip-dates"
                type="button"
                className="trip-dates-pill"
                onClick={handleOpenDateEdit}
                title="Edit trip date range"
              >
                <span aria-hidden="true">📅</span>
                {hasDateRange ? (
                  <span className="mono">
                    {startDate || '—'} → {endDate || '—'}
                  </span>
                ) : (
                  <span>Set trip dates</span>
                )}
              </button>
            ) : (
              <form className="trip-dates-form" onSubmit={handleSaveDates}>
                <label className="sr-only" htmlFor="trip-start-date">
                  Start Date
                </label>
                <input
                  id="trip-start-date"
                  type="date"
                  className="input input-sm mono"
                  value={draftStart}
                  onChange={(e) => setDraftStart(e.target.value)}
                />
                <span style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>→</span>
                <label className="sr-only" htmlFor="trip-end-date">
                  End Date
                </label>
                <input
                  id="trip-end-date"
                  type="date"
                  className="input input-sm mono"
                  value={draftEnd}
                  min={draftStart || undefined}
                  onChange={(e) => setDraftEnd(e.target.value)}
                />
                <button type="submit" className="btn btn-primary btn-sm">
                  Save
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setEditingDates(false)}
                >
                  Cancel
                </button>
              </form>
            )}
          </div>
        )}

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
          title="Fetch latest trip updates from database"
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

        <button
          id="btn-save-pdf"
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onSavePdf}
          disabled={isExportingPdf}
          title={pdfTitle}
        >
          {isExportingPdf ? 'Exporting...' : 'Save PDF'}
        </button>

        <button
          id="btn-copy-invite"
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={handleCopyInvite}
        >
          {copied ? 'Copied Invite!' : 'Copy Invite Link'}
        </button>

        <button
          id="btn-lock-trip"
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onLockTrip}
        >
          Logout &amp; Switch Trip
        </button>
      </div>
    </header>
  );
};
