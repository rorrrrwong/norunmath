import React from 'react';
import { formatMoney, groupSettlementsByPayer } from '../lib/finance';
import type { SettlementTransfer } from '../types';

interface SettlementListProps {
  settlements: SettlementTransfer[];
  defaultCurrency: string;
  compact?: boolean;
}

export const SettlementList: React.FC<SettlementListProps> = ({
  settlements,
  defaultCurrency,
  compact = false,
}) => {
  const groups = groupSettlementsByPayer(settlements);
  const compactStyle = compact ? { padding: '8px 11px', fontSize: '0.84rem' } : undefined;

  return (
    <div className="settlement-list" style={compact ? { marginTop: 0 } : undefined}>
      {groups.map((group) => {
        if (group.transfers.length === 1) {
          const s = group.transfers[0];
          return (
            <div
              key={`${s.fromId}-${s.toId}`}
              className="settlement-row"
              style={compactStyle}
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
          );
        }

        return (
          <div
            key={`group-${group.fromId}`}
            className="settlement-group"
            style={compactStyle}
          >
            <div className="settlement-group-header">
              <div>
                <strong>{group.fromName}</strong>
                <span className="settlement-arrow">pays</span>
              </div>
              <div className="settlement-group-total mono">
                Total {formatMoney(group.totalCents, defaultCurrency)}
              </div>
            </div>
            <div className="settlement-group-items">
              {group.transfers.map((s) => (
                <div key={`${s.fromId}-${s.toId}`} className="settlement-group-item">
                  <div>
                    <span className="settlement-branch" aria-hidden="true">
                      ↳
                    </span>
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
          </div>
        );
      })}
    </div>
  );
};
