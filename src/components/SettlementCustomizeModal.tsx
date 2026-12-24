import React, { useMemo, useState } from 'react';
import { computeTripSummary, formatMoney } from '../lib/finance';
import type { PaymentRoute, TripData } from '../types';

interface SettlementCustomizeModalProps {
  tripData: TripData;
  onSave: (
    coveredBy: Record<string, string> | undefined,
    paymentRoutes: PaymentRoute[] | undefined
  ) => void;
  onCancel: () => void;
}

export const SettlementCustomizeModal: React.FC<SettlementCustomizeModalProps> = ({
  tripData,
  onSave,
  onCancel,
}) => {
  const { participants, defaultCurrency } = tripData;
  const nameById = useMemo(
    () => new Map(participants.map((p) => [p.id, p.name])),
    [participants]
  );

  const [coveredBy, setCoveredBy] = useState<Record<string, string>>(() => ({
    ...(tripData.coveredBy ?? {}),
  }));
  const [routes, setRoutes] = useState<PaymentRoute[]>(() =>
    (tripData.paymentRoutes ?? []).map((r) => ({ ...r }))
  );

  const [newCoveredId, setNewCoveredId] = useState('');
  const [newPayerId, setNewPayerId] = useState('');
  const [newFromId, setNewFromId] = useState('');
  const [newToId, setNewToId] = useState('');
  const [newAmountStr, setNewAmountStr] = useState('');

  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const coveredSet = useMemo(() => new Set(Object.keys(coveredBy)), [coveredBy]);
  const activePayerSet = useMemo(() => new Set(Object.values(coveredBy)), [coveredBy]);

  // People eligible to be covered: not already covered AND not currently covering someone else (prevents chains/cycles)
  const eligibleToBeCovered = useMemo(
    () => participants.filter((p) => !coveredSet.has(p.id) && !activePayerSet.has(p.id)),
    [participants, coveredSet, activePayerSet]
  );

  // People eligible to cover someone: not covered by anyone else AND not the selected covered person
  const eligibleCoveringPayers = useMemo(
    () =>
      participants.filter((p) => !coveredSet.has(p.id) && p.id !== newCoveredId),
    [participants, coveredSet, newCoveredId]
  );

  // People eligible for custom routes: non-covered participants only
  const eligibleRoutePeople = useMemo(
    () => participants.filter((p) => !coveredSet.has(p.id)),
    [participants, coveredSet]
  );

  const previewSummary = useMemo(
    () =>
      computeTripSummary({
        ...tripData,
        coveredBy: Object.keys(coveredBy).length > 0 ? coveredBy : undefined,
        paymentRoutes: routes.length > 0 ? routes : undefined,
      }),
    [tripData, coveredBy, routes]
  );

  function handleAddCoverage() {
    setError(null);
    setWarning(null);
    const coveredId = newCoveredId || eligibleToBeCovered[0]?.id || '';
    const payerOptions = participants.filter(
      (p) => !coveredSet.has(p.id) && p.id !== coveredId
    );
    const payerId =
      newPayerId && payerOptions.some((p) => p.id === newPayerId)
        ? newPayerId
        : payerOptions[0]?.id || '';

    if (!coveredId || !payerId || coveredId === payerId) {
      setError('Select two different people to assign coverage.');
      return;
    }

    setCoveredBy((prev) => ({ ...prev, [coveredId]: payerId }));

    // Drop any custom route referencing the newly covered participant
    const conflicting = routes.filter(
      (r) => r.fromId === coveredId || r.toId === coveredId
    );
    if (conflicting.length > 0) {
      setRoutes((prev) =>
        prev.filter((r) => r.fromId !== coveredId && r.toId !== coveredId)
      );
      const coveredName = nameById.get(coveredId) ?? 'That person';
      const payerName = nameById.get(payerId) ?? 'their payer';
      setWarning(
        `Removed ${conflicting.length} custom route${conflicting.length === 1 ? '' : 's'} involving ${coveredName} because they now settle via ${payerName}.`
      );
    }

    setNewCoveredId('');
    setNewPayerId('');
  }

  function handleRemoveCoverage(coveredId: string) {
    setCoveredBy((prev) => {
      const next = { ...prev };
      delete next[coveredId];
      return next;
    });
    setError(null);
  }

  function handleAddRoute() {
    setError(null);
    setWarning(null);
    const fromId = newFromId || eligibleRoutePeople[0]?.id || '';
    const toOptions = eligibleRoutePeople.filter((p) => p.id !== fromId);
    const toId =
      newToId && toOptions.some((p) => p.id === newToId)
        ? newToId
        : toOptions[0]?.id || '';

    if (!fromId || !toId || fromId === toId) {
      setError('Select two different non-covered participants for a payment route.');
      return;
    }

    const trimmedAmt = newAmountStr.trim();
    let amount: number | undefined;
    if (trimmedAmt !== '') {
      const parsed = Number(trimmedAmt);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setError('Fixed amount must be greater than 0, or leave blank for full debt.');
        return;
      }
      amount = Number(parsed.toFixed(2));
    }

    setRoutes((prev) => [
      ...prev,
      {
        id: `rt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fromId,
        toId,
        ...(amount !== undefined ? { amount } : {}),
      },
    ]);
    setNewAmountStr('');
    setNewFromId('');
    setNewToId('');
  }

  function handleRemoveRoute(id: string) {
    setRoutes((prev) => prev.filter((r) => r.id !== id));
    setError(null);
  }

  function handleMoveRoute(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= routes.length) return;
    setRoutes((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  }

  function handleClearAll() {
    setCoveredBy({});
    setRoutes([]);
    setWarning(null);
    setError(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSave(
      Object.keys(coveredBy).length > 0 ? coveredBy : undefined,
      routes.length > 0 ? routes : undefined
    );
  }

  const selectedCoveredId = newCoveredId || eligibleToBeCovered[0]?.id || '';
  const currentPayerOptions = eligibleCoveringPayers.filter(
    (p) => p.id !== selectedCoveredId
  );
  const selectedPayerId =
    newPayerId && currentPayerOptions.some((p) => p.id === newPayerId)
      ? newPayerId
      : currentPayerOptions[0]?.id || '';

  const selectedFromId = newFromId || eligibleRoutePeople[0]?.id || '';
  const currentToOptions = eligibleRoutePeople.filter((p) => p.id !== selectedFromId);
  const selectedToId =
    newToId && currentToOptions.some((p) => p.id === newToId)
      ? newToId
      : currentToOptions[0]?.id || '';

  const hasAnyRule = Object.keys(coveredBy).length > 0 || routes.length > 0;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="customize-settlement-title"
    >
      <div className="modal-panel">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h2 id="customize-settlement-title" className="card-title">
            Customize Settlement Rules
          </h2>
          <button
            id="btn-close-customize-modal"
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onCancel}
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack" style={{ gap: '18px' }}>
          {/* Section 1: Pay on Behalf Of */}
          <div className="field" style={{ gap: '8px' }}>
            <span className="field-label" style={{ fontSize: '0.92rem', color: 'var(--text-primary)' }}>
              1. Pay on Behalf Of (Merge Balances)
            </span>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Merge a person&apos;s balance into whoever covers them inside <strong>Who Owes Whom</strong>.
              The Balances table stays individual.
            </p>

            {Object.keys(coveredBy).length > 0 && (
              <div className="split-rows">
                {Object.entries(coveredBy).map(([coveredId, payerId]) => (
                  <div key={coveredId} className="split-row">
                    <div style={{ fontSize: '0.9rem' }}>
                      <strong>{nameById.get(payerId) ?? 'Unknown'}</strong>
                      <span className="settlement-arrow">covers</span>
                      <strong>{nameById.get(coveredId) ?? 'Unknown'}</strong>
                    </div>
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-sm"
                      onClick={() => handleRemoveCoverage(coveredId)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}

            {eligibleToBeCovered.length > 0 && currentPayerOptions.length > 0 ? (
              <div className="rule-add-grid">
                <select
                  id="select-covered-payer"
                  className="select input-sm"
                  aria-label="Covering payer"
                  value={selectedPayerId}
                  onChange={(e) => setNewPayerId(e.target.value)}
                >
                  {currentPayerOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                  covers
                </span>
                <select
                  id="select-covered-person"
                  className="select input-sm"
                  aria-label="Covered person"
                  value={selectedCoveredId}
                  onChange={(e) => setNewCoveredId(e.target.value)}
                >
                  {eligibleToBeCovered.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button
                  id="btn-add-coverage"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleAddCoverage}
                >
                  Add
                </button>
              </div>
            ) : (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {participants.length < 2
                  ? 'Add at least 2 participants to assign coverage.'
                  : 'No more eligible participants to assign coverage.'}
              </div>
            )}
          </div>

          {/* Section 2: Custom Payment Routes */}
          <div className="field" style={{ gap: '8px' }}>
            <span className="field-label" style={{ fontSize: '0.92rem', color: 'var(--text-primary)' }}>
              2. Pay to a Specific Person (Custom Routes)
            </span>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Route a payment between any two non-covered people (even if the recipient isn&apos;t owed money).
              Leave amount blank to send the sender&apos;s entire remaining debt.
            </p>

            {routes.length > 0 && (
              <div className="split-rows">
                {routes.map((r, idx) => {
                  const appliedCents = previewSummary.routeAppliedCents?.[r.id] ?? 0;
                  const fromName = nameById.get(r.fromId) ?? 'Unknown';
                  const toName = nameById.get(r.toId) ?? 'Unknown';
                  return (
                    <div key={r.id} className="split-row" style={{ gap: '8px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                        <div style={{ fontSize: '0.9rem' }}>
                          <strong>{fromName}</strong>
                          <span className="settlement-arrow">pays</span>
                          <strong>{toName}</strong>{' '}
                          <span className="mono" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                            {r.amount !== undefined
                              ? `(${formatMoney(Math.round(r.amount * 100), defaultCurrency)})`
                              : '(Full debt)'}
                          </span>
                        </div>
                        <div
                          style={{
                            fontSize: '0.76rem',
                            color: appliedCents > 0 ? 'var(--positive)' : 'var(--warning)',
                          }}
                        >
                          {appliedCents > 0
                            ? `Will transfer ${formatMoney(appliedCents, defaultCurrency)}`
                            : 'Inactive — sender has no remaining debt'}
                        </div>
                      </div>
                      <div className="split-row-inputs" style={{ gap: '2px', flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '4px 6px' }}
                          disabled={idx === 0}
                          onClick={() => handleMoveRoute(idx, -1)}
                          aria-label="Move route up"
                          title="Move up"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '4px 6px' }}
                          disabled={idx === routes.length - 1}
                          onClick={() => handleMoveRoute(idx, 1)}
                          aria-label="Move route down"
                          title="Move down"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-ghost btn-sm"
                          onClick={() => handleRemoveRoute(r.id)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {eligibleRoutePeople.length >= 2 ? (
              <div className="route-add-grid">
                <select
                  id="select-route-from"
                  className="select input-sm"
                  aria-label="From person"
                  value={selectedFromId}
                  onChange={(e) => setNewFromId(e.target.value)}
                >
                  {eligibleRoutePeople.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                  pays
                </span>
                <select
                  id="select-route-to"
                  className="select input-sm"
                  aria-label="To person"
                  value={selectedToId}
                  onChange={(e) => setNewToId(e.target.value)}
                >
                  {currentToOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  id="input-route-amount"
                  className="input input-sm mono"
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder={`Full (${defaultCurrency})`}
                  value={newAmountStr}
                  onChange={(e) => setNewAmountStr(e.target.value)}
                  autoComplete="off"
                />
                <button
                  id="btn-add-route"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleAddRoute}
                >
                  Add
                </button>
              </div>
            ) : (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Need at least 2 non-covered participants to add a custom payment route.
              </div>
            )}
          </div>

          {/* Live Preview */}
          <div className="field" style={{ gap: '6px' }}>
            <span className="field-label">Preview Result (Who Owes Whom)</span>
            {previewSummary.settlements.length === 0 ? (
              <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Everyone is settled up — no transfers needed.
              </div>
            ) : (
              <div className="settlement-list" style={{ marginTop: 0 }}>
                {previewSummary.settlements.map((s) => (
                  <div
                    key={`preview-${s.fromId}-${s.toId}`}
                    className="settlement-row"
                    style={{ padding: '8px 11px', fontSize: '0.84rem' }}
                  >
                    <div>
                      <strong>{s.fromName}</strong>
                      <span className="settlement-arrow">pays</span>
                      <strong>{s.toName}</strong>
                      {s.isCustom && (
                        <span className="badge" style={{ marginLeft: '6px' }}>
                          Custom
                        </span>
                      )}
                    </div>
                    <div className="mono" style={{ fontWeight: 700 }}>
                      {formatMoney(s.amountCents, defaultCurrency)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {warning && (
            <div className="banner banner-warning" role="status">
              <span>{warning}</span>
            </div>
          )}

          {error && (
            <div className="banner banner-error" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              gap: '8px',
              justifyContent: hasAnyRule ? 'space-between' : 'flex-end',
              flexWrap: 'wrap',
            }}
          >
            {hasAnyRule && (
              <button
                id="btn-clear-settlement-rules"
                type="button"
                className="btn btn-danger-ghost btn-sm"
                onClick={handleClearAll}
              >
                Clear All Rules
              </button>
            )}
            <div style={{ display: 'flex', gap: '10px', marginLeft: 'auto' }}>
              <button type="button" className="btn btn-secondary" onClick={onCancel}>
                Cancel
              </button>
              <button id="btn-save-settlement-rules" type="submit" className="btn btn-primary">
                Save Rules
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
