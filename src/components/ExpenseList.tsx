import React from 'react';
import { convertToDefaultCents, formatMoney, toCents } from '../lib/finance';
import type { Expense, Participant, TravelSpot } from '../types';

interface ExpenseListProps {
  expenses: Expense[];
  participants: Participant[];
  defaultCurrency: string;
  linkedSpotsByExpenseId?: Map<string, TravelSpot[]>;
  highlightedExpenseId?: string | null;
  onJumpToSpot?: (spot: TravelSpot) => void;
  onAddNew: () => void;
  onEdit: (expense: Expense) => void;
  onDelete: (expenseId: string) => void;
}

const SPLIT_MODE_LABELS: Record<Expense['splitMode'], string> = {
  equal: 'Equal',
  weight: 'Weighted',
  percentage: 'Percentage',
  exact: 'Exact',
};

export const ExpenseList: React.FC<ExpenseListProps> = ({
  expenses,
  participants,
  defaultCurrency,
  linkedSpotsByExpenseId,
  highlightedExpenseId,
  onJumpToSpot,
  onAddNew,
  onEdit,
  onDelete,
}) => {
  const nameById = new Map(participants.map((p) => [p.id, p.name]));

  const sortedExpenses = [...expenses].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <section className="card" aria-labelledby="expenses-heading">
      <div className="card-header">
        <h2 id="expenses-heading" className="card-title">
          Expenses ({expenses.length})
        </h2>
        <button
          id="btn-new-expense"
          type="button"
          className="btn btn-primary btn-sm"
          onClick={onAddNew}
        >
          + Add Expense
        </button>
      </div>

      {sortedExpenses.length === 0 ? (
        <div className="empty-state">
          No expenses recorded yet. Tap <strong>+ Add Expense</strong> to log the first one.
        </div>
      ) : (
        <div className="expense-list">
          {sortedExpenses.map((exp) => {
            const convertedCents = convertToDefaultCents(exp.amount, exp.exchangeRate);
            const originalCents = toCents(exp.amount);
            const payerText = exp.payers
              .map((p) => {
                const name = nameById.get(p.participantId) ?? 'Unknown';
                return exp.payers.length > 1
                  ? `${name} (${exp.currency} ${p.amount.toFixed(2)})`
                  : name;
              })
              .join(', ');

            const splitCount = exp.splits.filter((s) => s.included).length;
            const linkedSpots = linkedSpotsByExpenseId?.get(exp.id) ?? [];
            const isHighlighted = highlightedExpenseId === exp.id;

            return (
              <article
                key={exp.id}
                id={`expense-${exp.id}`}
                className={`expense-item ${isHighlighted ? 'is-highlighted' : ''}`}
              >
                <div className="expense-top">
                  <div>
                    <div className="expense-title">{exp.description}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      {exp.date} · Paid by {payerText}
                    </div>
                  </div>
                  <div className="expense-amounts">
                    <div className="expense-primary-amt mono">
                      {formatMoney(convertedCents, defaultCurrency)}
                    </div>
                    {exp.currency !== defaultCurrency && (
                      <div className="expense-sub-amt mono">
                        {formatMoney(originalCents, exp.currency)} @ {exp.exchangeRate}
                      </div>
                    )}
                  </div>
                </div>

                {linkedSpots.length > 0 && onJumpToSpot && (
                  <div className="linked-chips-row">
                    {linkedSpots.map((spot) => (
                      <button
                        key={spot.id}
                        type="button"
                        className="linked-chip"
                        onClick={() => onJumpToSpot(spot)}
                        title="View in Travel Spots"
                      >
                        <span aria-hidden="true">📍</span>
                        <span>{spot.title}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="expense-meta">
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <span className="badge">{SPLIT_MODE_LABELS[exp.splitMode]}</span>
                    <span>
                      Split among {splitCount}{' '}
                      {splitCount === 1 ? 'person' : 'people'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onEdit(exp)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-sm"
                      onClick={() => onDelete(exp.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
