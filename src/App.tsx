import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExpenseForm } from './components/ExpenseForm';
import { ExpenseList } from './components/ExpenseList';
import { ParticipantsPanel } from './components/ParticipantsPanel';
import { SettlementPanel } from './components/SettlementPanel';
import { TripAccess } from './components/TripAccess';
import { TripHeader } from './components/TripHeader';
import { decryptTripPayload, encryptTripPayload } from './lib/crypto';
import { computeTripSummary } from './lib/finance';
import { fetchExchangeRate } from './lib/fx';
import {
  dispatchTripUpdate,
  fetchEncryptedTrip,
  pollUntilCommitted,
} from './lib/github';
import type { Expense, SyncStatus, TripData } from './types';

function parseInitialUrl(): { token: string; tripName: string; fromMagicLink: boolean } {
  const hash = window.location.hash || '';
  const search = window.location.search || '';

  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const searchParams = new URLSearchParams(search);

  const token = hashParams.get('token') ?? '';
  const tripName = searchParams.get('trip') ?? '';
  const fromMagicLink = Boolean(token);

  if (token) {
    // Strip #token= from address bar immediately after reading into memory
    const cleanUrl = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, '', cleanUrl);
  }

  return { token, tripName, fromMagicLink };
}

export const App: React.FC = () => {
  const initial = useMemo(() => parseInitialUrl(), []);

  const [token, setToken] = useState(initial.token);
  const [tripId, setTripId] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [tripData, setTripData] = useState<TripData | null>(null);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [showExpenseModal, setShowExpenseModal] = useState(false);

  // Client-side serialized latest-state sync queue
  const isSyncingRef = useRef(false);
  const pendingTripRef = useRef<TripData | null>(null);
  const generationRef = useRef(0);

  const processSyncQueue = useCallback(
    async (
      targetTripId: string,
      targetPassword: string,
      targetToken: string
    ) => {
      if (isSyncingRef.current) return;
      isSyncingRef.current = true;

      try {
        while (pendingTripRef.current) {
          const snapshot = pendingTripRef.current;
          pendingTripRef.current = null;
          const currentGen = generationRef.current;

          setSyncStatus('syncing');
          setSyncMessage('Encrypting & dispatching update to GitHub...');

          try {
            const encrypted = await encryptTripPayload(snapshot, targetPassword);
            await dispatchTripUpdate(targetTripId, encrypted, targetToken);

            setSyncMessage('Queued in GitHub Actions, waiting for commit...');
            const confirmed = await pollUntilCommitted(
              targetTripId,
              encrypted.ciphertext,
              targetToken,
              {
                shouldAbort: () =>
                  generationRef.current !== currentGen || pendingTripRef.current !== null,
              }
            );

            if (generationRef.current !== currentGen) {
              break;
            }

            if (pendingTripRef.current) {
              // Newer local edit arrived; continue loop to dispatch latest snapshot
              continue;
            }

            if (confirmed) {
              setSyncStatus('saved');
              setSyncMessage('All changes encrypted & committed to GitHub.');
            } else {
              setSyncStatus('saved');
              setSyncMessage(
                'Dispatched to GitHub Actions (commit may still be finishing).'
              );
            }
          } catch (err) {
            setSyncStatus('error');
            setSyncMessage(
              err instanceof Error ? err.message : 'Failed to sync with GitHub.'
            );
            // Stop queue on error so user sees the error clearly
            pendingTripRef.current = null;
            break;
          }
        }
      } finally {
        isSyncingRef.current = false;
      }
    },
    []
  );

  const enqueueSave = useCallback(
    (nextTrip: TripData, overrideCreds?: { id: string; pw: string; tok: string }) => {
      const id = overrideCreds?.id ?? tripId;
      const pw = overrideCreds?.pw ?? password;
      const tok = overrideCreds?.tok ?? token;

      setTripData(nextTrip);
      if (!id || !pw) return;

      if (!tok.trim()) {
        setSyncStatus('error');
        setSyncMessage('No GitHub token in session. Changes are local only until token is provided.');
        return;
      }

      generationRef.current += 1;
      pendingTripRef.current = nextTrip;
      void processSyncQueue(id, pw, tok);
    },
    [tripId, password, token, processSyncQueue]
  );

  function handleTripLoaded(params: {
    tripId: string;
    tripData: TripData;
    password: string;
    isNew: boolean;
  }) {
    setTripId(params.tripId);
    setPassword(params.password);
    setTripData(params.tripData);
    setNoticeBanner(null);

    if (params.isNew) {
      enqueueSave(params.tripData, {
        id: params.tripId,
        pw: params.password,
        tok: token,
      });
    } else {
      setSyncStatus('saved');
      setSyncMessage('Loaded & decrypted from GitHub.');
    }
  }

  function handleLockTrip() {
    generationRef.current += 1;
    pendingTripRef.current = null;
    isSyncingRef.current = false;
    setTripId(null);
    setPassword(null);
    setTripData(null);
    setSyncStatus('idle');
    setSyncMessage(null);
    setNoticeBanner(null);
  }

  async function handleRefresh() {
    if (!tripId || !password || isRefreshing || syncStatus === 'syncing') return;
    setIsRefreshing(true);
    setNoticeBanner(null);
    try {
      const encrypted = await fetchEncryptedTrip(tripId, token);
      if (!encrypted) {
        setSyncMessage('Trip file not found on GitHub yet.');
        return;
      }
      const decrypted = await decryptTripPayload(encrypted, password);
      setTripData(decrypted);
      setSyncStatus('saved');
      setSyncMessage(`Refreshed from GitHub at ${new Date().toLocaleTimeString()}.`);
    } catch (err) {
      setSyncStatus('error');
      setSyncMessage(
        err instanceof Error ? err.message : 'Failed to refresh trip from GitHub.'
      );
    } finally {
      setIsRefreshing(false);
    }
  }

  async function handleChangeDefaultCurrency(newCurrency: string) {
    if (!tripData || newCurrency === tripData.defaultCurrency) return;

    const updatedExpenses = await Promise.all(
      tripData.expenses.map(async (exp) => {
        if (exp.currency === newCurrency) {
          return { ...exp, exchangeRate: 1, updatedAt: new Date().toISOString() };
        }
        try {
          const rate = await fetchExchangeRate(exp.currency, newCurrency);
          return { ...exp, exchangeRate: rate, updatedAt: new Date().toISOString() };
        } catch {
          return exp;
        }
      })
    );

    if (tripData.expenses.length > 0) {
      setNoticeBanner(
        `Default currency changed to ${newCurrency}. Exchange rates for existing expenses were automatically updated — please review them.`
      );
    }

    enqueueSave({
      ...tripData,
      defaultCurrency: newCurrency,
      expenses: updatedExpenses,
      updatedAt: new Date().toISOString(),
    });
  }

  function handleAddParticipant(name: string) {
    if (!tripData) return;
    enqueueSave({
      ...tripData,
      participants: [
        ...tripData.participants,
        { id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name },
      ],
      updatedAt: new Date().toISOString(),
    });
  }

  function handleRenameParticipant(id: string, newName: string) {
    if (!tripData) return;
    enqueueSave({
      ...tripData,
      participants: tripData.participants.map((p) =>
        p.id === id ? { ...p, name: newName } : p
      ),
      updatedAt: new Date().toISOString(),
    });
  }

  function handleRemoveParticipant(id: string) {
    if (!tripData) return;
    enqueueSave({
      ...tripData,
      participants: tripData.participants.filter((p) => p.id !== id),
      updatedAt: new Date().toISOString(),
    });
  }

  function handleSaveExpense(expense: Expense) {
    if (!tripData) return;
    const exists = tripData.expenses.some((e) => e.id === expense.id);
    const nextExpenses = exists
      ? tripData.expenses.map((e) => (e.id === expense.id ? expense : e))
      : [...tripData.expenses, expense];

    setShowExpenseModal(false);
    setEditingExpense(null);

    enqueueSave({
      ...tripData,
      expenses: nextExpenses,
      updatedAt: new Date().toISOString(),
    });
  }

  function handleDeleteExpense(expenseId: string) {
    if (!tripData) return;
    enqueueSave({
      ...tripData,
      expenses: tripData.expenses.filter((e) => e.id !== expenseId),
      updatedAt: new Date().toISOString(),
    });
  }

  useEffect(() => {
    if (tripData?.tripName) {
      document.title = `${tripData.tripName} — NoRunMath`;
    } else {
      document.title = 'NoRunMath — Zero-Knowledge Travel Expense & Settlement';
    }
  }, [tripData?.tripName]);

  const summary = useMemo(
    () => (tripData ? computeTripSummary(tripData) : null),
    [tripData]
  );

  if (!tripData || !summary) {
    return (
      <TripAccess
        initialTripName={initial.tripName}
        token={token}
        tokenFromMagicLink={initial.fromMagicLink}
        onTokenChange={setToken}
        onTripLoaded={handleTripLoaded}
      />
    );
  }

  return (
    <div className="app-container">
      <TripHeader
        tripName={tripData.tripName}
        defaultCurrency={tripData.defaultCurrency}
        syncStatus={syncStatus}
        syncMessage={syncMessage}
        token={token}
        isRefreshing={isRefreshing}
        onChangeDefaultCurrency={handleChangeDefaultCurrency}
        onRefresh={handleRefresh}
        onLockTrip={handleLockTrip}
      />

      {noticeBanner && (
        <div className="banner banner-info" style={{ marginBottom: '18px' }}>
          <span>{noticeBanner}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setNoticeBanner(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="workspace-grid">
        <div className="stack">
          <ExpenseList
            expenses={tripData.expenses}
            participants={tripData.participants}
            defaultCurrency={tripData.defaultCurrency}
            onAddNew={() => {
              setEditingExpense(null);
              setShowExpenseModal(true);
            }}
            onEdit={(exp) => {
              setEditingExpense(exp);
              setShowExpenseModal(true);
            }}
            onDelete={handleDeleteExpense}
          />
        </div>

        <div className="stack">
          <SettlementPanel
            summary={summary}
            defaultCurrency={tripData.defaultCurrency}
            expenseCount={tripData.expenses.length}
          />

          <ParticipantsPanel
            participants={tripData.participants}
            expenses={tripData.expenses}
            onAddParticipant={handleAddParticipant}
            onRenameParticipant={handleRenameParticipant}
            onRemoveParticipant={handleRemoveParticipant}
          />
        </div>
      </div>

      {showExpenseModal && (
        <ExpenseForm
          participants={tripData.participants}
          defaultCurrency={tripData.defaultCurrency}
          initialExpense={editingExpense}
          onSave={handleSaveExpense}
          onCancel={() => {
            setShowExpenseModal(false);
            setEditingExpense(null);
          }}
        />
      )}
    </div>
  );
};

export default App;
