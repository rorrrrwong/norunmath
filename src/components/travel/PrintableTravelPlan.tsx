import React from 'react';
import { convertToDefaultCents, formatMoney } from '../../lib/finance';
import {
  CATEGORY_META,
  expandEntriesForDate,
  getDateRangeList,
  getHotelBadgeForDate,
  getHotelsForDate,
  getTimeZoneShortLabel,
} from '../../lib/travel';
import type { Expense, TravelPlan } from '../../types';

interface PrintableTravelPlanProps {
  tripName: string;
  defaultCurrency: string;
  travelPlan: TravelPlan;
  expenses: Expense[];
  printRef: React.RefObject<HTMLDivElement>;
}

export const PrintableTravelPlan: React.FC<PrintableTravelPlanProps> = ({
  tripName,
  defaultCurrency,
  travelPlan,
  expenses,
  printRef,
}) => {
  const expenseById = new Map(expenses.map((e) => [e.id, e]));
  const dates = getDateRangeList(
    travelPlan.startDate,
    travelPlan.endDate,
    travelPlan.spots
  );

  return (
    <div ref={printRef} className="pdf-export-sheet" aria-hidden="true">
      <div className="print-header" data-pdf-block="">
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem' }}>{tripName} — Itinerary</h1>
          <div style={{ fontSize: '0.88rem', color: '#525b68', marginTop: '4px' }}>
            {travelPlan.startDate || travelPlan.endDate
              ? `${travelPlan.startDate || '—'} → ${travelPlan.endDate || '—'}`
              : 'All Saved Plans'}{' '}
            · {travelPlan.spots.length} plans
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '0.8rem', color: '#525b68' }}>
          <div>Generated {new Date().toLocaleDateString()}</div>
          <div>NoRunMath</div>
        </div>
      </div>

      {dates.length === 0 ? (
        <div style={{ fontSize: '0.9rem', color: '#525b68' }}>
          No itinerary plans saved yet.
        </div>
      ) : (
        dates.map((date, idx) => {
          const hotels = getHotelsForDate(travelPlan.spots, date);
          const dayEntries = expandEntriesForDate(travelPlan.spots, date).filter(
            (e) => e.sourceSpot.category !== 'hotel'
          );
          if (hotels.length === 0 && dayEntries.length === 0) return null;

          return (
            <section
              key={date}
              className="print-section"
              data-pdf-block=""
              style={{ breakInside: 'avoid' }}
            >
              <h2
                className="print-heading"
                style={{ borderBottom: '1px solid #d4d8df', paddingBottom: '4px' }}
              >
                Day {idx + 1} · {date}
              </h2>

              {hotels.map((hotel) => {
                const badges = getHotelBadgeForDate(hotel, date);
                const tz = getTimeZoneShortLabel(hotel.timeZone);
                return (
                  <div
                    key={`${date}-${hotel.id}`}
                    data-pdf-block=""
                    style={{
                      background: '#f3f4f6',
                      border: '1px solid #d1d5db',
                      borderRadius: '6px',
                      padding: '8px 10px',
                      marginBottom: '8px',
                      fontSize: '0.86rem',
                    }}
                  >
                    <div style={{ fontWeight: 700 }}>
                      🏨 {hotel.title}{' '}
                      <span style={{ fontWeight: 600, color: '#374151', fontSize: '0.78rem' }}>
                        [{badges.join(' · ')}]{tz ? ` · ${tz}` : ''}
                      </span>
                    </div>
                    <div style={{ color: '#374151', marginTop: '2px' }}>
                      {hotel.location}
                      {hotel.address ? ` — ${hotel.address}` : ''}
                    </div>
                    {hotel.phone && (
                      <div style={{ color: '#374151', fontSize: '0.8rem' }}>
                        Phone: {hotel.phone}
                      </div>
                    )}
                    {hotel.notes && (
                      <div
                        style={{
                          color: '#525b68',
                          fontSize: '0.8rem',
                          marginTop: '3px',
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        Notes: {hotel.notes}
                      </div>
                    )}
                  </div>
                );
              })}

              {dayEntries.map((entry) => {
                const spot = entry.sourceSpot;
                const meta = CATEGORY_META[spot.category];
                const tz = getTimeZoneShortLabel(entry.displayTimeZone);
                const timeText = entry.displayTime
                  ? `${entry.displayTime}${
                      !entry.hasBothLegs && entry.displayEndTime
                        ? `–${entry.displayEndTime}`
                        : ''
                    }${tz ? ` ${tz}` : ''}`
                  : tz || 'Anytime';
                const legBadge =
                  entry.leg === 'start' ? 'Depart' : entry.leg === 'end' ? 'Arrive' : null;
                const showLinkedExpenses = !entry.hasBothLegs || entry.leg === 'start';
                const linked = showLinkedExpenses
                  ? (spot.linkedExpenseIds ?? [])
                      .map((id) => expenseById.get(id))
                      .filter((e): e is Expense => Boolean(e))
                  : [];

                return (
                  <div
                    key={entry.entryKey}
                    data-pdf-block=""
                    style={{
                      borderBottom: '1px solid #e5e7eb',
                      padding: '8px 4px',
                      fontSize: '0.86rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                      <div style={{ fontWeight: 700 }}>
                        {meta.icon} {spot.title}
                        <span
                          style={{
                            marginLeft: '6px',
                            fontSize: '0.74rem',
                            color: meta.color,
                            fontWeight: 600,
                          }}
                        >
                          [{meta.shortLabel}
                          {legBadge ? ` · ${legBadge}` : ''}]
                        </span>
                      </div>
                      <div style={{ fontFamily: 'monospace', fontSize: '0.8rem', color: '#374151' }}>
                        {timeText}
                      </div>
                    </div>
                    <div style={{ color: '#374151', marginTop: '2px' }}>
                      {entry.displayLocation}
                      {entry.displayAddress ? ` — ${entry.displayAddress}` : ''}
                    </div>
                    {entry.displayPhone && (
                      <div style={{ color: '#374151', fontSize: '0.8rem' }}>
                        Phone: {entry.displayPhone}
                      </div>
                    )}
                    {spot.notes && (!entry.hasBothLegs || entry.leg === 'start') && (
                      <div
                        style={{
                          color: '#525b68',
                          fontSize: '0.8rem',
                          marginTop: '3px',
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        {spot.notes}
                      </div>
                    )}
                    {linked.length > 0 && (
                      <div style={{ color: '#1d4ed8', fontSize: '0.78rem', marginTop: '3px' }}>
                        Linked expenses:{' '}
                        {linked
                          .map(
                            (e) =>
                              `${e.description} (${formatMoney(
                                convertToDefaultCents(e.amount, e.exchangeRate),
                                defaultCurrency
                              )})`
                          )
                          .join(', ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          );
        })
      )}
    </div>
  );
};
