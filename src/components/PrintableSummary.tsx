import React from 'react';
import {
  convertToDefaultCents,
  formatMoney,
  formatSignedMoney,
  toCents,
} from '../lib/finance';
import type { TripData, TripSummary } from '../types';

interface PrintableSummaryProps {
  tripData: TripData;
  summary: TripSummary;
  summaryRef?: React.RefObject<HTMLDivElement>;
}

export const PrintableSummary: React.FC<PrintableSummaryProps> = ({
  tripData,
  summary,
  summaryRef,
}) => {
  const nameById = new Map(tripData.participants.map((p) => [p.id, p.name]));
  const sortedExpenses = [...tripData.expenses].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  return (
    <div ref={summaryRef} className="pdf-export-sheet" aria-hidden="true">
      <div className="print-header">
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem' }}>{tripData.tripName}</h1>
          <div style={{ fontSize: '0.85rem', color: '#525b68', marginTop: '4px' }}>
            NoRunMath Trip Summary · Base Currency: {tripData.defaultCurrency} · Generated{' '}
            {new Date().toLocaleDateString()}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '0.78rem', color: '#525b68', textTransform: 'uppercase' }}>
            Total Trip Spend
          </div>
          <div className="mono" style={{ fontSize: '1.25rem', fontWeight: 700 }}>
            {formatMoney(summary.totalTripSpendCents, tripData.defaultCurrency)}
          </div>
        </div>
      </div>

      <section className="print-section">
        <h2 className="print-heading">Participant Balances</h2>
        <table className="balance-table">
          <thead>
            <tr>
              <th>Person</th>
              <th className="num">Paid</th>
              <th className="num">Fair Share</th>
              <th className="num">Net Balance</th>
            </tr>
          </thead>
          <tbody>
            {summary.participantSummaries.map((p) => (
              <tr key={p.participantId}>
                <td style={{ fontWeight: 600 }}>{p.name}</td>
                <td className="num mono">
                  {formatMoney(p.totalPaidCents, tripData.defaultCurrency)}
                </td>
                <td className="num mono">
                  {formatMoney(p.totalFairShareCents, tripData.defaultCurrency)}
                </td>
                <td className="num mono" style={{ fontWeight: 700 }}>
                  {formatSignedMoney(p.netBalanceCents, tripData.defaultCurrency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="print-section">
        <h2 className="print-heading">Who Owes Whom (Settlement Plan)</h2>
        {summary.settlements.length === 0 ? (
          <p style={{ fontSize: '0.9rem', color: '#525b68' }}>
            Everyone is settled up — no transfers needed.
          </p>
        ) : (
          <div className="settlement-list">
            {summary.settlements.map((s) => (
              <div key={`${s.fromId}-${s.toId}`} className="settlement-row">
                <div>
                  <strong>{s.fromName}</strong> pays <strong>{s.toName}</strong>
                  {s.isCustom && (
                    <span className="badge" style={{ marginLeft: '6px' }}>
                      Custom
                    </span>
                  )}
                </div>
                <div className="mono" style={{ fontWeight: 700 }}>
                  {formatMoney(s.amountCents, tripData.defaultCurrency)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="print-section">
        <h2 className="print-heading">
          Expense Ledger ({sortedExpenses.length} items)
        </h2>
        {sortedExpenses.length === 0 ? (
          <p style={{ fontSize: '0.9rem', color: '#525b68' }}>No expenses recorded.</p>
        ) : (
          <table className="balance-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th>Paid By</th>
                <th>Split</th>
                <th className="num">Original</th>
                <th className="num">Converted ({tripData.defaultCurrency})</th>
              </tr>
            </thead>
            <tbody>
              {sortedExpenses.map((exp) => {
                const convertedCents = convertToDefaultCents(
                  exp.amount,
                  exp.exchangeRate
                );
                const originalCents = toCents(exp.amount);
                const payerText = exp.payers
                  .map((p) => nameById.get(p.participantId) ?? 'Unknown')
                  .join(', ');
                return (
                  <tr key={exp.id}>
                    <td className="mono">{exp.date}</td>
                    <td style={{ fontWeight: 600 }}>{exp.description}</td>
                    <td>{payerText}</td>
                    <td style={{ textTransform: 'capitalize' }}>{exp.splitMode}</td>
                    <td className="num mono">
                      {formatMoney(originalCents, exp.currency)}
                    </td>
                    <td className="num mono" style={{ fontWeight: 600 }}>
                      {formatMoney(convertedCents, tripData.defaultCurrency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
};
