import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminPortal } from './components/AdminPortal';
import { ExpenseForm } from './components/ExpenseForm';
import { ExpenseList } from './components/ExpenseList';
import { ParticipantsPanel } from './components/ParticipantsPanel';
import { PrintableSummary } from './components/PrintableSummary';
import { SettlementCustomizeModal } from './components/SettlementCustomizeModal';
import { SettlementPanel } from './components/SettlementPanel';
import { TripAccess } from './components/TripAccess';
import { TripHeader } from './components/TripHeader';
import { PrintableTravelPlan } from './components/travel/PrintableTravelPlan';
import { TravelPlanner } from './components/travel/TravelPlanner';
import { decryptTripPayload, encryptTripPayload } from './lib/crypto';
import {
  fetchEncryptedTrip,
  saveEncryptedTrip,
  subscribeToTrip,
} from './lib/db';
import { computeTripSummary } from './lib/finance';
import { fetchExchangeRate } from './lib/fx';
import { exportElementToPdf } from './lib/pdf';
import { getSpotPrimaryDate, isDateOutsideTripRange } from './lib/travel';
import type {
  Expense,
  PaymentRoute,
  SyncStatus,
  TravelPlan,
  TravelSpot,
  TripData,
} from './types';

function parseInitialUrl(): { tripName: string; isAdmin: boolean } {
  const searchParams = new URLSearchParams(window.location.search || '');
  const hash = window.location.hash || '';
  const isAdmin =
    searchParams.get('page') === 'admin' ||
    hash === '#/admin' ||
    hash === '#admin';
  const tripName = searchParams.get('trip') ?? '';
  return { tripName, isAdmin };
}

export const App: React.FC = () => {
  const initial = useMemo(() => parseInitialUrl(), []);

  if (initial.isAdmin) {
    return <AdminPortal />;
  }

  return <TripWorkspace initialTripName={initial.tripName} />;
};

const TripWorkspace: React.FC<{ initialTripName: string }> = ({ initialTripName }) => {
  const [tripId, setTripId] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [tripData, setTripData] = useState<TripData | null>(null);
  const [tripCreatedAt, setTripCreatedAt] = useState<string | undefined>(undefined);
  const [travelPlanEnabled, setTravelPlanEnabled] = useState(false);

  const [activeTab, setActiveTab] = useState<'expenses' | 'travel'>('expenses');
  const [highlightedExpenseId, setHighlightedExpenseId] = useState<string | null>(null);
  const [highlightedSpotId, setHighlightedSpotId] = useState<string | null>(null);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showCustomizeModal, setShowCustomizeModal] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const travelPrintRef = useRef<HTMLDivElement>(null);

  // Client-side serialized latest-state sync queue
  const isSyncingRef = useRef(false);
  const pendingSaveRef = useRef<{ data: TripData; isNew: boolean } | null>(null);
  const lastSavedCiphertextRef = useRef<string | null>(null);

  // Force back to Expenses if Admin turns off Travel Plan for this trip live
  useEffect(() => {
    if (!travelPlanEnabled && activeTab === 'travel') {
      setActiveTab('expenses');
    }
  }, [travelPlanEnabled, activeTab]);

  const processSyncQueue = useCallback(
    async (targetTripId: string, targetPassword: string) => {
      if (isSyncingRef.current) return;
      isSyncingRef.current = true;

      try {
        while (pendingSaveRef.current) {
          const { data: snapshot, isNew } = pendingSaveRef.current;
          pendingSaveRef.current = null;

          setSyncStatus('syncing');
          setSyncMessage('Encrypting & saving to database...');

          try {
            const encrypted = await encryptTripPayload(snapshot, targetPassword);
            lastSavedCiphertextRef.current = encrypted.ciphertext;
            await saveEncryptedTrip(targetTripId, encrypted, targetPassword, isNew);

            if (pendingSaveRef.current) {
              continue;
            }

            setSyncStatus('saved');
            setSyncMessage('Encrypted & saved to database.');
          } catch (err) {
            setSyncStatus('error');
            setSyncMessage(
              err instanceof Error ? err.message : 'Failed to save to database.'
            );
            pendingSaveRef.current = null;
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
    (
      nextTrip: TripData,
      options?: { id?: string; pw?: string; isNew?: boolean }
    ) => {
      const id = options?.id ?? tripId;
      const pw = options?.pw ?? password;
      const isNew = options?.isNew ?? false;

      setTripData(nextTrip);
      if (!id || !pw) return;

      pendingSaveRef.current = { data: nextTrip, isNew };
      void processSyncQueue(id, pw);
    },
    [tripId, password, processSyncQueue]
  );

  // Real-time Firestore listener for updates from collaborators & admin toggle
  useEffect(() => {
    if (!tripId || !password) return;

    const unsubscribe = subscribeToTrip(
      tripId,
      async (remotePayload) => {
        // Always sync the unencrypted admin feature toggle live
        setTravelPlanEnabled(remotePayload.travelPlanEnabled === true);
        if (remotePayload.createdAt) {
          setTripCreatedAt(remotePayload.createdAt);
        }

        if (remotePayload.ciphertext === lastSavedCiphertextRef.current) {
          return;
        }
        if (isSyncingRef.current || pendingSaveRef.current) {
          return;
        }
        try {
          const decrypted = await decryptTripPayload(remotePayload, password);
          lastSavedCiphertextRef.current = remotePayload.ciphertext;
          setTripData(decrypted);
          setSyncStatus('saved');
          setSyncMessage(`Synced live update at ${new Date().toLocaleTimeString()}.`);
        } catch {
          // Ignore if password mismatch or transient state
        }
      },
      (err) => {
        setSyncStatus('error');
        setSyncMessage(`Live sync error: ${err.message}`);
      }
    );

    return () => unsubscribe();
  }, [tripId, password]);

  function handleTripLoaded(params: {
    tripId: string;
    tripData: TripData;
    password: string;
    isNew: boolean;
    travelPlanEnabled?: boolean;
    createdAt?: string;
  }) {
    lastSavedCiphertextRef.current = null;
    setTripId(params.tripId);
    setPassword(params.password);
    setTripData(params.tripData);
    setTripCreatedAt(params.createdAt);
    setTravelPlanEnabled(params.travelPlanEnabled === true);
    setActiveTab('expenses'); // Always default to Expenses
    setNoticeBanner(null);

    if (params.isNew) {
      enqueueSave(params.tripData, {
        id: params.tripId,
        pw: params.password,
        isNew: true,
      });
    } else {
      setSyncStatus('saved');
      setSyncMessage('Loaded & decrypted from database.');
    }
  }

  function handleLockTrip() {
    pendingSaveRef.current = null;
    isSyncingRef.current = false;
    lastSavedCiphertextRef.current = null;
    setTripId(null);
    setPassword(null);
    setTripData(null);
    setTripCreatedAt(undefined);
    setTravelPlanEnabled(false);
    setActiveTab('expenses');
    setHighlightedExpenseId(null);
    setHighlightedSpotId(null);
    setSyncStatus('idle');
    setSyncMessage(null);
    setNoticeBanner(null);
  }

  async function handleRefresh() {
    if (!tripId || !password || isRefreshing || syncStatus === 'syncing') return;
    setIsRefreshing(true);
    setNoticeBanner(null);
    try {
      const encrypted = await fetchEncryptedTrip(tripId);
      if (!encrypted) {
        setSyncMessage('Trip not found in database yet.');
        return;
      }
      setTravelPlanEnabled(encrypted.travelPlanEnabled === true);
      if (encrypted.createdAt) {
        setTripCreatedAt(encrypted.createdAt);
      }
      const decrypted = await decryptTripPayload(encrypted, password);
      lastSavedCiphertextRef.current = encrypted.ciphertext;
      setTripData(decrypted);
      setSyncStatus('saved');
      setSyncMessage(`Refreshed at ${new Date().toLocaleTimeString()}.`);
    } catch (err) {
      setSyncStatus('error');
      setSyncMessage(
        err instanceof Error ? err.message : 'Failed to refresh trip from database.'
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

    const hasFixedRouteAmounts = (tripData.paymentRoutes ?? []).some(
      (r) => typeof r.amount === 'number' && r.amount > 0
    );
    if (tripData.expenses.length > 0 || hasFixedRouteAmounts) {
      const parts: string[] = [`Default currency changed to ${newCurrency}.`];
      if (tripData.expenses.length > 0) {
        parts.push(
          'Exchange rates for existing expenses were automatically updated — please review them.'
        );
      }
      if (hasFixedRouteAmounts) {
        parts.push(
          'Custom payment route fixed amounts remain in the new base currency — please review them.'
        );
      }
      setNoticeBanner(parts.join(' '));
    }

    enqueueSave({
      ...tripData,
      defaultCurrency: newCurrency,
      expenses: updatedExpenses,
      updatedAt: new Date().toISOString(),
    });
  }

  function handleChangeTripDates(
    startDate: string | undefined,
    endDate: string | undefined
  ) {
    if (!tripData) return;
    const currentPlan: TravelPlan = tripData.travelPlan ?? { spots: [] };
    enqueueSave({
      ...tripData,
      travelPlan: {
        ...currentPlan,
        startDate,
        endDate,
      },
      updatedAt: new Date().toISOString(),
    });
  }

  function handleSaveSpot(spot: TravelSpot) {
    if (!tripData) return;
    const currentPlan: TravelPlan = tripData.travelPlan ?? { spots: [] };
    const exists = currentPlan.spots.some((s) => s.id === spot.id);
    const nextSpots = exists
      ? currentPlan.spots.map((s) => (s.id === spot.id ? spot : s))
      : [...currentPlan.spots, spot];

    let nextStart = currentPlan.startDate;
    let nextEnd = currentPlan.endDate;

    const primaryDate = getSpotPrimaryDate(spot);
    const checkOutDate =
      spot.category === 'hotel'
        ? spot.checkOutDate || primaryDate
        : spot.category === 'travel'
        ? spot.endDate || primaryDate
        : primaryDate;
    const outsideStart = isDateOutsideTripRange(primaryDate, nextStart, nextEnd);
    const outsideEnd = isDateOutsideTripRange(checkOutDate, nextStart, nextEnd);

    if (outsideStart || outsideEnd) {
      const proposedStart =
        nextStart && primaryDate < nextStart ? primaryDate : nextStart || primaryDate;
      const proposedEnd =
        nextEnd && checkOutDate > nextEnd ? checkOutDate : nextEnd || checkOutDate;
      const expand = window.confirm(
        `This spot's date is outside your trip date range (${nextStart || '—'} → ${
          nextEnd || '—'
        }). Expand the trip date range to ${proposedStart} → ${proposedEnd}?`
      );
      if (expand) {
        nextStart = proposedStart;
        nextEnd = proposedEnd;
      }
    }

    enqueueSave({
      ...tripData,
      travelPlan: {
        startDate: nextStart,
        endDate: nextEnd,
        spots: nextSpots,
      },
      updatedAt: new Date().toISOString(),
    });
  }

  function handleDeleteSpot(spotId: string) {
    if (!tripData) return;
    const currentPlan: TravelPlan = tripData.travelPlan ?? { spots: [] };
    enqueueSave({
      ...tripData,
      travelPlan: {
        ...currentPlan,
        spots: currentPlan.spots.filter((s) => s.id !== spotId),
      },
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

    let nextRoutes: PaymentRoute[] | undefined;
    if (tripData.paymentRoutes) {
      const filtered = tripData.paymentRoutes.filter(
        (r) => r.fromId !== id && r.toId !== id
      );
      nextRoutes = filtered.length > 0 ? filtered : undefined;
    }

    enqueueSave({
      ...tripData,
      participants: tripData.participants.filter((p) => p.id !== id),
      paymentRoutes: nextRoutes,
      updatedAt: new Date().toISOString(),
    });
  }

  function handleSaveSettlementRules(paymentRoutes: PaymentRoute[] | undefined) {
    if (!tripData) return;
    setShowCustomizeModal(false);
    const nextTrip: TripData = {
      ...tripData,
      updatedAt: new Date().toISOString(),
    };
    if (paymentRoutes && paymentRoutes.length > 0) {
      nextTrip.paymentRoutes = paymentRoutes;
    } else {
      delete nextTrip.paymentRoutes;
    }
    enqueueSave(nextTrip);
  }

  function handleSaveExpense(expense: Expense, linkedSpotIds?: string[]) {
    if (!tripData) return;
    const exists = tripData.expenses.some((e) => e.id === expense.id);
    const nextExpenses = exists
      ? tripData.expenses.map((e) => (e.id === expense.id ? expense : e))
      : [...tripData.expenses, expense];

    let nextTravelPlan = tripData.travelPlan;
    if (linkedSpotIds && tripData.travelPlan) {
      const selectedSet = new Set(linkedSpotIds);
      const nextSpots = tripData.travelPlan.spots.map((spot) => {
        const currentIds = spot.linkedExpenseIds ?? [];
        const hasExp = currentIds.includes(expense.id);
        const shouldHave = selectedSet.has(spot.id);
        if (hasExp === shouldHave) return spot;
        const updatedIds = shouldHave
          ? [...currentIds, expense.id]
          : currentIds.filter((id) => id !== expense.id);
        return {
          ...spot,
          linkedExpenseIds: updatedIds.length > 0 ? updatedIds : undefined,
        };
      });
      nextTravelPlan = { ...tripData.travelPlan, spots: nextSpots };
    }

    setShowExpenseModal(false);
    setEditingExpense(null);

    enqueueSave({
      ...tripData,
      expenses: nextExpenses,
      travelPlan: nextTravelPlan,
      updatedAt: new Date().toISOString(),
    });
  }

  function handleDeleteExpense(expenseId: string) {
    if (!tripData) return;
    const nextTravelPlan = tripData.travelPlan
      ? {
          ...tripData.travelPlan,
          spots: tripData.travelPlan.spots.map((spot) => {
            if (!spot.linkedExpenseIds?.includes(expenseId)) return spot;
            const filtered = spot.linkedExpenseIds.filter((id) => id !== expenseId);
            return {
              ...spot,
              linkedExpenseIds: filtered.length > 0 ? filtered : undefined,
            };
          }),
        }
      : undefined;

    enqueueSave({
      ...tripData,
      expenses: tripData.expenses.filter((e) => e.id !== expenseId),
      travelPlan: nextTravelPlan,
      updatedAt: new Date().toISOString(),
    });
  }

  function handleJumpToExpense(expenseId: string) {
    setActiveTab('expenses');
    setHighlightedExpenseId(expenseId);
    window.setTimeout(() => {
      const el = document.getElementById(`expense-${expenseId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
    window.setTimeout(() => setHighlightedExpenseId(null), 2800);
  }

  function handleJumpToSpot(spot: TravelSpot) {
    if (!travelPlanEnabled) return;
    setActiveTab('travel');
    setHighlightedSpotId(spot.id);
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

  const travelPlan: TravelPlan = useMemo(
    () => tripData?.travelPlan ?? { spots: [] },
    [tripData?.travelPlan]
  );

  const linkedSpotsByExpenseId = useMemo(() => {
    const map = new Map<string, TravelSpot[]>();
    if (!travelPlanEnabled) return map;
    for (const spot of travelPlan.spots) {
      for (const expId of spot.linkedExpenseIds ?? []) {
        const list = map.get(expId) ?? [];
        list.push(spot);
        map.set(expId, list);
      }
    }
    return map;
  }, [travelPlan.spots, travelPlanEnabled]);

  if (!tripData || !summary) {
    return (
      <TripAccess
        initialTripName={initialTripName}
        onTripLoaded={handleTripLoaded}
      />
    );
  }

  const effectiveTab = travelPlanEnabled ? activeTab : 'expenses';

  async function handleSavePdf() {
    if (!tripData || isExportingPdf) return;
    const isTravelPdf = effectiveTab === 'travel';
    const targetEl = isTravelPdf ? travelPrintRef.current : summaryRef.current;
    if (!targetEl) return;

    setIsExportingPdf(true);
    try {
      await exportElementToPdf(
        targetEl,
        tripData.tripName,
        isTravelPdf ? 'travel-plan' : 'summary'
      );
    } catch (err) {
      setNoticeBanner(
        err instanceof Error ? `PDF export failed: ${err.message}` : 'PDF export failed.'
      );
    } finally {
      setIsExportingPdf(false);
    }
  }

  return (
    <>
      <div className="app-container no-print">
        <TripHeader
          tripName={tripData.tripName}
          defaultCurrency={tripData.defaultCurrency}
          syncStatus={syncStatus}
          syncMessage={syncMessage}
          isRefreshing={isRefreshing}
          isExportingPdf={isExportingPdf}
          createdAt={tripCreatedAt}
          startDate={travelPlan.startDate}
          endDate={travelPlan.endDate}
          pdfTitle={
            effectiveTab === 'travel'
              ? 'Download itinerary as PDF (no map)'
              : 'Download trip summary as PDF'
          }
          onChangeDateRange={handleChangeTripDates}
          onChangeDefaultCurrency={handleChangeDefaultCurrency}
          onRefresh={handleRefresh}
          onSavePdf={() => void handleSavePdf()}
          onLockTrip={handleLockTrip}
        />

        {travelPlanEnabled && (
          <div className="main-tabs-wrap">
            <nav className="main-tabs" role="tablist" aria-label="Workspace view">
              <button
                id="tab-expenses"
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'expenses'}
                className={`main-tab-btn ${effectiveTab === 'expenses' ? 'active' : ''}`}
                onClick={() => setActiveTab('expenses')}
              >
                Expenses ({tripData.expenses.length})
              </button>
              <button
                id="tab-travel"
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'travel'}
                className={`main-tab-btn ${effectiveTab === 'travel' ? 'active' : ''}`}
                onClick={() => setActiveTab('travel')}
              >
                Itinerary ({travelPlan.spots.length})
              </button>
            </nav>
          </div>
        )}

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

        {effectiveTab === 'expenses' ? (
          <div className="workspace-grid">
            <div className="stack">
              <ExpenseList
                expenses={tripData.expenses}
                participants={tripData.participants}
                defaultCurrency={tripData.defaultCurrency}
                linkedSpotsByExpenseId={travelPlanEnabled ? linkedSpotsByExpenseId : undefined}
                highlightedExpenseId={highlightedExpenseId}
                onJumpToSpot={travelPlanEnabled ? handleJumpToSpot : undefined}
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
                activeRulesCount={tripData.paymentRoutes?.length ?? 0}
                onCustomize={() => setShowCustomizeModal(true)}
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
        ) : (
          <TravelPlanner
            travelPlan={travelPlan}
            expenses={tripData.expenses}
            defaultCurrency={tripData.defaultCurrency}
            highlightedSpotId={highlightedSpotId}
            onClearHighlightedSpot={() => setHighlightedSpotId(null)}
            onJumpToExpense={handleJumpToExpense}
            onSaveSpot={handleSaveSpot}
            onDeleteSpot={handleDeleteSpot}
          />
        )}

        {showExpenseModal && (
          <ExpenseForm
            participants={tripData.participants}
            defaultCurrency={tripData.defaultCurrency}
            initialExpense={editingExpense}
            travelSpots={travelPlanEnabled ? travelPlan.spots : undefined}
            initialLinkedSpotIds={
              editingExpense
                ? (linkedSpotsByExpenseId.get(editingExpense.id) ?? []).map((s) => s.id)
                : []
            }
            onSave={handleSaveExpense}
            onCancel={() => {
              setShowExpenseModal(false);
              setEditingExpense(null);
            }}
          />
        )}

        {showCustomizeModal && (
          <SettlementCustomizeModal
            tripData={tripData}
            onSave={handleSaveSettlementRules}
            onCancel={() => setShowCustomizeModal(false)}
          />
        )}
      </div>

      <PrintableSummary
        tripData={tripData}
        summary={summary}
        summaryRef={summaryRef}
      />

      {travelPlanEnabled && (
        <PrintableTravelPlan
          tripName={tripData.tripName}
          defaultCurrency={tripData.defaultCurrency}
          travelPlan={travelPlan}
          expenses={tripData.expenses}
          printRef={travelPrintRef}
        />
      )}
    </>
  );
};

export default App;
