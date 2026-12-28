import React, { useState } from 'react';
import {
  formatMoney,
  formatSignedMoney,
  groupSettlementsByPayer,
} from '../lib/finance';
import { SettlementList } from './SettlementList';
import type { TripSummary } from '../types';

interface SettlementPanelProps {
  summary: TripSummary;
  defaultCurrency: string;
  expenseCount: number;
  activeRulesCount: number;
  onCustomize: () => void;
}

export const SettlementPanel: React.FC<SettlementPanelProps> = ({
  summary,
  defaultCurrency,
  expenseCount,
  activeRulesCount,
  onCustomize,
}) => {
  const [copied, setCopied] = useState(false);

  async function handleCopySummary() {
    const groups = groupSettlementsByPayer(summary.settlements);
    const planLines =
      groups.length === 0
        ? ['All settled up!']
        : groups.flatMap((group) => {
            if (group.transfers.length === 1) {
              const s = group.transfers[0];
              return [
                `- ${s.fromName} pays ${s.toName} ${formatMoney(s.amountCents, defaultCurrency)}${
                  s.isCustom ? ' (custom)' : ''
                }`,
              ];
            }
            return [
              `- ${group.fromName} pays (Total ${formatMoney(group.totalCents, defaultCurrency)}):`,
              ...group.transfers.map(
                (s) =>
                  `  • ${s.toName} ${formatMoney(s.amountCents, defaultCurrency)}${
                    s.isCustom ? ' (custom)' : ''
                  }`
              ),
            ];
          });

    const lines = [
      `Total Trip Spend: ${formatMoney(summary.totalTripSpendCents, defaultCurrency)}`,
      '',
      'Settlement Plan:',
      ...planLines,
    ];
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy Settlement Summary:', text);
    }
  }

  return (
    <section className="card" aria-labelledby="settlement-heading">
      <div className="card-header">
        <h2 id="settlement-heading" className="card-title">
          Balances &amp; Settlement
        </h2>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            id="btn-customize-settlement"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onCustomize}
          >
            {activeRulesCount > 0 ? `Custom Pay-to (${activeRulesCount})` : 'Custom Pay-to'}
          </button>
          <button
            id="btn-copy-settlement"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleCopySummary}
          >
            {copied ? 'Copied!' : 'Copy Plan'}
          </button>
        </div>
      </div>

      <div className="stat-strip">
        <div className="stat-box">
          <div className="stat-label">Total Trip Spend</div>
          <div className="stat-value mono">
            {formatMoney(summary.totalTripSpendCents, defaultCurrency)}
          </div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Transfers Needed</div>
          <div className="stat-value mono">
            {summary.settlements.length}{' '}
            <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>
              ({expenseCount} items)
            </span>
          </div>
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table className="balance-table">
          <thead>
            <tr>
              <th>Person</th>
              <th className="num">Paid</th>
              <th className="num">Fair Share</th>
              <th className="num">Net</th>
            </tr>
          </thead>
          <tbody>
            {summary.participantSummaries.map((p) => (
              <tr key={p.participantId}>
                <td style={{ fontWeight: 600 }}>{p.name}</td>
                <td className="num mono">
                  {formatMoney(p.totalPaidCents, defaultCurrency)}
                </td>
                <td className="num mono">
                  {formatMoney(p.totalFairShareCents, defaultCurrency)}
                </td>
                <td
                  className={`num mono ${
                    p.netBalanceCents > 0
                      ? 'val-pos'
                      : p.netBalanceCents < 0
                      ? 'val-neg'
                      : ''
                  }`}
                >
                  {formatSignedMoney(p.netBalanceCents, defaultCurrency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ marginTop: '18px' }}>
        <h3
          style={{
            margin: '0 0 8px',
            fontSize: '0.88rem',
            fontWeight: 700,
            color: 'var(--text-secondary)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          Who Owes Whom
        </h3>

        {summary.settlements.length === 0 ? (
          <div className="empty-state" style={{ padding: '16px 10px' }}>
            Everyone is settled up — no transfers needed.
          </div>
        ) : (
          <SettlementList
            settlements={summary.settlements}
            defaultCurrency={defaultCurrency}
          />
        )}
      </div>
    </section>
  );
};
