import React, { useMemo, useState } from 'react';
import {
  computeExpenseSharesCents,
  convertToDefaultCents,
  formatMoney,
  validateExpense,
} from '../lib/finance';
import { COMMON_CURRENCIES, fetchExchangeRate } from '../lib/fx';
import { CATEGORY_META, getSpotPrimaryDate, sortSpots } from '../lib/travel';
import type {
  ExactCurrency,
  Expense,
  Participant,
  PayerEntry,
  SplitMode,
  SplitShareInput,
  TravelSpot,
} from '../types';

interface ExpenseFormProps {
  participants: Participant[];
  defaultCurrency: string;
  initialExpense?: Expense | null;
  travelSpots?: TravelSpot[];
  initialLinkedSpotIds?: string[];
  onSave: (expense: Expense, linkedSpotIds?: string[]) => void;
  onCancel: () => void;
}

export const ExpenseForm: React.FC<ExpenseFormProps> = ({
  participants,
  defaultCurrency,
  initialExpense,
  travelSpots,
  initialLinkedSpotIds,
  onSave,
  onCancel,
}) => {
  const today = new Date().toISOString().slice(0, 10);

  const [description, setDescription] = useState(initialExpense?.description ?? '');
  const [date, setDate] = useState(initialExpense?.date ?? today);
  const [amountStr, setAmountStr] = useState(
    initialExpense ? String(initialExpense.amount) : ''
  );
  const [currency, setCurrency] = useState(initialExpense?.currency ?? defaultCurrency);
  const [exchangeRateStr, setExchangeRateStr] = useState(
    initialExpense ? String(initialExpense.exchangeRate) : '1'
  );
  const [fetchingRate, setFetchingRate] = useState(false);
  const [rateError, setRateError] = useState<string | null>(null);

  const [multiPayer, setMultiPayer] = useState(
    initialExpense ? initialExpense.payers.length > 1 : false
  );
  const [singlePayerId, setSinglePayerId] = useState(
    initialExpense?.payers[0]?.participantId ?? participants[0]?.id ?? ''
  );
  const [multiPayerAmounts, setMultiPayerAmounts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of participants) {
      const found = initialExpense?.payers.find((x) => x.participantId === p.id);
      map[p.id] = found ? String(found.amount) : '';
    }
    return map;
  });

  const [splitMode, setSplitMode] = useState<SplitMode>(
    initialExpense?.splitMode ?? 'equal'
  );
  const [exactCurrency, setExactCurrency] = useState<ExactCurrency>(
    initialExpense?.exactCurrency ?? 'trip'
  );

  const [splits, setSplits] = useState<SplitShareInput[]>(() =>
    participants.map((p) => {
      const existing = initialExpense?.splits.find((s) => s.participantId === p.id);
      return (
        existing ?? {
          participantId: p.id,
          included: true,
          weight: 1,
          percentage: Number((100 / participants.length).toFixed(2)),
          exactAmount: 0,
        }
      );
    })
  );

  const [linkedSpotIds, setLinkedSpotIds] = useState<string[]>(
    initialLinkedSpotIds ?? []
  );

  const [error, setError] = useState<string | null>(null);

  const sortedTravelSpots = useMemo(
    () => (travelSpots ? sortSpots(travelSpots, 'date') : []),
    [travelSpots]
  );

  function toggleSpotLink(spotId: string) {
    setLinkedSpotIds((prev) =>
      prev.includes(spotId) ? prev.filter((id) => id !== spotId) : [...prev, spotId]
    );
  }

  const amountNum = parseFloat(amountStr) || 0;
  const rateNum = parseFloat(exchangeRateStr) || 0;
  const convertedTripCents = convertToDefaultCents(amountNum, rateNum);

  async function handleCurrencyChange(newCurrency: string) {
    setCurrency(newCurrency);
    setRateError(null);
    if (newCurrency === defaultCurrency) {
      setExchangeRateStr('1');
      return;
    }
    setFetchingRate(true);
    try {
      const rate = await fetchExchangeRate(newCurrency, defaultCurrency);
      setExchangeRateStr(String(rate));
    } catch (err) {
      setRateError(
        err instanceof Error
          ? `${err.message} Enter rate manually.`
          : 'Could not fetch rate. Enter manually.'
      );
    } finally {
      setFetchingRate(false);
    }
  }

  async function handleManualFetchRate() {
    setRateError(null);
    if (currency === defaultCurrency) {
      setExchangeRateStr('1');
      return;
    }
    setFetchingRate(true);
    try {
      const rate = await fetchExchangeRate(currency, defaultCurrency);
      setExchangeRateStr(String(rate));
    } catch (err) {
      setRateError(
        err instanceof Error ? err.message : 'Could not fetch rate. Enter manually.'
      );
    } finally {
      setFetchingRate(false);
    }
  }

  function buildPayers(): PayerEntry[] {
    if (!multiPayer) {
      return singlePayerId ? [{ participantId: singlePayerId, amount: amountNum }] : [];
    }
    return participants
      .map((p) => ({
        participantId: p.id,
        amount: parseFloat(multiPayerAmounts[p.id] || '0') || 0,
      }))
      .filter((p) => p.amount > 0);
  }

  function updateSplit(pid: string, patch: Partial<SplitShareInput>) {
    setSplits((prev) =>
      prev.map((s) => (s.participantId === pid ? { ...s, ...patch } : s))
    );
  }

  const allIncluded =
    participants.length > 0 &&
    participants.every((p) => splits.find((s) => s.participantId === p.id)?.included);

  function handleToggleSelectAll() {
    const nextIncluded = !allIncluded;
    setSplits((prev) =>
      participants.map((p) => {
        const existing = prev.find((s) => s.participantId === p.id);
        return existing
          ? { ...existing, included: nextIncluded }
          : {
              participantId: p.id,
              included: nextIncluded,
              weight: 1,
              percentage: Number((100 / participants.length).toFixed(2)),
              exactAmount: 0,
            };
      })
    );
  }

  const draftExpense: Expense = useMemo(
    () => ({
      id: initialExpense?.id ?? `exp_${Date.now()}`,
      description: description.trim(),
      date,
      amount: amountNum,
      currency,
      exchangeRate: rateNum,
      payers: buildPayers(),
      splitMode,
      exactCurrency: splitMode === 'exact' ? exactCurrency : undefined,
      splits,
      createdAt: initialExpense?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      description,
      date,
      amountNum,
      currency,
      rateNum,
      multiPayer,
      singlePayerId,
      multiPayerAmounts,
      splitMode,
      exactCurrency,
      splits,
    ]
  );

  const previewShares = useMemo(
    () => computeExpenseSharesCents(draftExpense),
    [draftExpense]
  );

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationError = validateExpense(draftExpense);
    if (validationError) {
      setError(validationError);
      return;
    }
    onSave(draftExpense, travelSpots ? linkedSpotIds : undefined);
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="expense-modal-title">
      <div className="modal-panel">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h2 id="expense-modal-title" className="card-title">
            {initialExpense ? 'Edit Expense' : 'Add Expense'}
          </h2>
          <button
            id="btn-close-expense-modal"
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onCancel}
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack" style={{ gap: '14px' }} autoComplete="off">
          <div className="input-row input-row-2">
            <div className="field">
              <label className="field-label" htmlFor="input-exp-desc">
                Description
              </label>
              <input
                id="input-exp-desc"
                className="input"
                type="text"
                placeholder="e.g., Shinkansen Tickets"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                autoComplete="off"
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="input-exp-date">
                Date
              </label>
              <input
                id="input-exp-date"
                className="input"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="input-row input-row-3">
            <div className="field">
              <label className="field-label" htmlFor="input-exp-amount">
                Amount ({currency})
              </label>
              <input
                id="input-exp-amount"
                className="input mono"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="select-exp-currency">
                Expense Currency
              </label>
              <select
                id="select-exp-currency"
                className="select"
                value={currency}
                onChange={(e) => handleCurrencyChange(e.target.value)}
              >
                {COMMON_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="input-exp-rate">
                Rate (1 {currency} → {defaultCurrency})
              </label>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  id="input-exp-rate"
                  className="input mono"
                  type="number"
                  step="any"
                  min="0.000001"
                  value={exchangeRateStr}
                  onChange={(e) => setExchangeRateStr(e.target.value)}
                  required
                />
                {currency !== defaultCurrency && (
                  <button
                    id="btn-fetch-rate"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleManualFetchRate}
                    disabled={fetchingRate}
                    title="Fetch live exchange rate"
                  >
                    {fetchingRate ? '...' : 'FX'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Converted total:{' '}
            <strong className="mono">{formatMoney(convertedTripCents, defaultCurrency)}</strong>
          </div>

          {rateError && <div className="banner banner-warning">{rateError}</div>}

          {/* Who Paid */}
          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-label">Who Paid ({currency})</span>
              <button
                id="btn-toggle-multipayer"
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setMultiPayer((v) => !v)}
              >
                {multiPayer ? 'Switch to Single Payer' : 'Multiple Payers'}
              </button>
            </div>

            {!multiPayer ? (
              <select
                id="select-single-payer"
                className="select"
                value={singlePayerId}
                onChange={(e) => setSinglePayerId(e.target.value)}
              >
                {participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="split-rows">
                {participants.map((p) => (
                  <div key={p.id} className="split-row">
                    <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{p.name}</span>
                    <input
                      className="input input-sm mono"
                      style={{ width: '130px', textAlign: 'right' }}
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={multiPayerAmounts[p.id] ?? ''}
                      onChange={(e) =>
                        setMultiPayerAmounts((prev) => ({
                          ...prev,
                          [p.id]: e.target.value,
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Split Mode */}
          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-label">Split Mode</span>
              <button
                id="btn-toggle-select-all"
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleToggleSelectAll}
              >
                {allIncluded ? 'Unselect All' : 'Select All'}
              </button>
            </div>
            <div className="segmented segmented-full" role="tablist" aria-label="Split mode">
              {(
                [
                  { key: 'equal', label: 'Equal' },
                  { key: 'weight', label: 'Weights' },
                  { key: 'percentage', label: '%' },
                  { key: 'exact', label: 'Exact' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  id={`tab-split-${tab.key}`}
                  type="button"
                  role="tab"
                  aria-selected={splitMode === tab.key}
                  className={`segmented-btn ${splitMode === tab.key ? 'active' : ''}`}
                  onClick={() => setSplitMode(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {splitMode === 'exact' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                fontSize: '0.84rem',
              }}
            >
              <span className="field-label">Enter exact amounts in:</span>
              <div className="segmented">
                <button
                  id="btn-exact-trip-currency"
                  type="button"
                  className={`segmented-btn ${exactCurrency === 'trip' ? 'active' : ''}`}
                  onClick={() => setExactCurrency('trip')}
                >
                  {defaultCurrency} (Trip)
                </button>
                <button
                  id="btn-exact-expense-currency"
                  type="button"
                  className={`segmented-btn ${exactCurrency === 'expense' ? 'active' : ''}`}
                  onClick={() => setExactCurrency('expense')}
                >
                  {currency} (Expense)
                </button>
              </div>
            </div>
          )}

          {/* Split Rows */}
          <div className="split-rows">
            {participants.map((p) => {
              const split = splits.find((s) => s.participantId === p.id) ?? {
                participantId: p.id,
                included: false,
              };
              const shareCents = previewShares[p.id] ?? 0;

              return (
                <div key={p.id} className="split-row">
                  <label className="split-row-check">
                    <input
                      type="checkbox"
                      checked={split.included}
                      onChange={(e) => updateSplit(p.id, { included: e.target.checked })}
                    />
                    <span>{p.name}</span>
                  </label>

                  <div className="split-row-inputs">
                    {split.included && splitMode === 'weight' && (
                      <input
                        className="input input-sm mono"
                        style={{ width: '80px', textAlign: 'right' }}
                        type="number"
                        step="0.1"
                        min="0"
                        value={split.weight ?? 1}
                        onChange={(e) =>
                          updateSplit(p.id, { weight: parseFloat(e.target.value) || 0 })
                        }
                        aria-label={`${p.name} weight`}
                      />
                    )}
                    {split.included && splitMode === 'percentage' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <input
                          className="input input-sm mono"
                          style={{ width: '80px', textAlign: 'right' }}
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          value={split.percentage ?? 0}
                          onChange={(e) =>
                            updateSplit(p.id, {
                              percentage: parseFloat(e.target.value) || 0,
                            })
                          }
                          aria-label={`${p.name} percentage`}
                        />
                        <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>%</span>
                      </div>
                    )}
                    {split.included && splitMode === 'exact' && (
                      <input
                        className="input input-sm mono"
                        style={{ width: '105px', textAlign: 'right' }}
                        type="number"
                        step="0.01"
                        min="0"
                        value={split.exactAmount ?? 0}
                        onChange={(e) =>
                          updateSplit(p.id, {
                            exactAmount: parseFloat(e.target.value) || 0,
                          })
                        }
                        aria-label={`${p.name} exact amount`}
                      />
                    )}
                    <span
                      className="mono"
                      style={{
                        fontSize: '0.82rem',
                        color: 'var(--text-secondary)',
                        minWidth: '88px',
                        textAlign: 'right',
                      }}
                    >
                      {formatMoney(shareCents, defaultCurrency)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {sortedTravelSpots.length > 0 && (
            <div className="field">
              <span className="field-label">
                Link Locations (Optional) — {linkedSpotIds.length} selected
              </span>
              <div className="link-expense-list">
                {sortedTravelSpots.map((spot) => {
                  const checked = linkedSpotIds.includes(spot.id);
                  const meta = CATEGORY_META[spot.category];
                  return (
                    <label key={spot.id} className="link-expense-row">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSpotLink(spot.id)}
                      />
                      <span className="link-expense-desc">
                        <span aria-hidden="true">{meta.icon}</span> {spot.title}{' '}
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>
                          ({getSpotPrimaryDate(spot)})
                        </span>
                      </span>
                      <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        {meta.shortLabel}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {error && (
            <div className="banner banner-error" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              Cancel
            </button>
            <button id="btn-save-expense" type="submit" className="btn btn-primary">
              {initialExpense ? 'Save Changes' : 'Add Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
