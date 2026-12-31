import React, { useEffect, useMemo, useState } from 'react';
import { convertToDefaultCents, formatMoney } from '../../lib/finance';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  CATEGORY_META,
  formatShortDate,
  formatWeekdayShort,
  getDateRangeList,
  getHotelBadgeForDate,
  getHotelsForDate,
  getSpotPrimaryDate,
  getSpotsForDate,
  getTimeZoneShortLabel,
  isSpotPast,
  sortSpots,
  TRAVEL_CATEGORIES,
  type TravelMode,
} from '../../lib/travel';
import type { Expense, TravelCategory, TravelPlan, TravelSpot } from '../../types';
import { TravelMap, type MapScope } from './TravelMap';
import { TravelSpotModal } from './TravelSpotModal';

interface TravelPlannerProps {
  travelPlan: TravelPlan;
  expenses: Expense[];
  defaultCurrency: string;
  highlightedSpotId: string | null;
  onClearHighlightedSpot: () => void;
  onJumpToExpense: (expenseId: string) => void;
  onSaveSpot: (spot: TravelSpot) => void;
  onDeleteSpot: (spotId: string) => void;
}

export const TravelPlanner: React.FC<TravelPlannerProps> = ({
  travelPlan,
  expenses,
  defaultCurrency,
  highlightedSpotId,
  onClearHighlightedSpot,
  onJumpToExpense,
  onSaveSpot,
  onDeleteSpot,
}) => {
  const [sortBy, setSortBy] = useState<'date' | 'category'>('date');
  const [categoryFilter, setCategoryFilter] = useState<TravelCategory | 'all'>('all');
  const [hidePast, setHidePast] = useState(false);
  const [mapScope, setMapScope] = useState<MapScope>('date');
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);

  const [showSpotModal, setShowSpotModal] = useState(false);
  const [editingSpot, setEditingSpot] = useState<TravelSpot | null>(null);

  const [showDirections, setShowDirections] = useState(false);
  const [dirFromId, setDirFromId] = useState<string>('');
  const [dirToId, setDirToId] = useState<string>('');
  const [dirMode, setDirMode] = useState<TravelMode>('transit');

  // Tick every 60s so past events grey out automatically as time moves
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const dates = useMemo(
    () => getDateRangeList(travelPlan.startDate, travelPlan.endDate, travelPlan.spots),
    [travelPlan.startDate, travelPlan.endDate, travelPlan.spots]
  );

  const todayIso = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);

  const [selectedDate, setSelectedDate] = useState<string>(() => {
    if (dates.includes(todayIso)) return todayIso;
    if (dates.length > 0) return dates[0];
    return 'all';
  });

  // Keep selectedDate valid when dates change
  useEffect(() => {
    if (selectedDate !== 'all' && !dates.includes(selectedDate)) {
      setSelectedDate(dates.includes(todayIso) ? todayIso : dates[0] ?? 'all');
    }
  }, [dates, selectedDate, todayIso]);

  // Jump to highlighted spot when navigating from an Expense card
  useEffect(() => {
    if (!highlightedSpotId) return;
    const spot = travelPlan.spots.find((s) => s.id === highlightedSpotId);
    if (!spot) return;

    const spotDate = getSpotPrimaryDate(spot);
    if (spotDate && dates.includes(spotDate)) {
      setSelectedDate(spotDate);
    } else {
      setSelectedDate('all');
    }
    setCategoryFilter('all');
    setHidePast(false);
    setSelectedSpotId(spot.id);

    const timer = window.setTimeout(() => {
      const el = document.getElementById(`spot-${spot.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);

    const clearTimer = window.setTimeout(() => onClearHighlightedSpot(), 2800);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightedSpotId, travelPlan.spots, dates, onClearHighlightedSpot]);

  const expenseById = useMemo(
    () => new Map(expenses.map((e) => [e.id, e])),
    [expenses]
  );

  const hotelsForSelectedDate = useMemo(() => {
    if (selectedDate === 'all') return [];
    const list = getHotelsForDate(travelPlan.spots, selectedDate);
    return list.filter((s) => {
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (hidePast && isSpotPast(s, nowMs)) return false;
      return true;
    });
  }, [travelPlan.spots, selectedDate, categoryFilter, hidePast, nowMs]);

  const spotsForSelectedDate = useMemo(() => {
    if (selectedDate === 'all') return [];
    const list = getSpotsForDate(travelPlan.spots, selectedDate);
    return list.filter((s) => {
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (hidePast && isSpotPast(s, nowMs)) return false;
      return true;
    });
  }, [travelPlan.spots, selectedDate, categoryFilter, hidePast, nowMs]);

  const allFilteredSpots = useMemo(() => {
    const filtered = travelPlan.spots.filter((s) => {
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (hidePast && isSpotPast(s, nowMs)) return false;
      return true;
    });
    return sortSpots(filtered, sortBy);
  }, [travelPlan.spots, categoryFilter, hidePast, sortBy, nowMs]);

  // Ordered stops for Selected Date map route: Hotels -> chronological stops
  const orderedDateSpots = useMemo(() => {
    if (selectedDate === 'all') return allFilteredSpots;
    return [...hotelsForSelectedDate, ...spotsForSelectedDate];
  }, [selectedDate, hotelsForSelectedDate, spotsForSelectedDate, allFilteredSpots]);

  // Default direction picker values to hotel -> first spot
  useEffect(() => {
    if (!showDirections) return;
    const pool = orderedDateSpots.length > 0 ? orderedDateSpots : travelPlan.spots;
    if (!dirFromId && pool.length > 0) {
      setDirFromId(pool[0].id);
    }
    if (!dirToId && pool.length > 1) {
      setDirToId(pool[1].id);
    }
  }, [showDirections, orderedDateSpots, travelPlan.spots, dirFromId, dirToId]);

  const dirFromSpot = travelPlan.spots.find((s) => s.id === dirFromId);
  const dirToSpot = travelPlan.spots.find((s) => s.id === dirToId);
  const directionsUrl =
    dirFromSpot && dirToSpot && dirFromSpot.id !== dirToSpot.id
      ? buildGoogleMapsDirectionsUrl(dirFromSpot, dirToSpot, dirMode)
      : null;

  function renderSpotCard(spot: TravelSpot, options?: { isHotelBanner?: boolean; dayDate?: string }) {
    const meta = CATEGORY_META[spot.category];
    const past = isSpotPast(spot, nowMs);
    const isSelected = selectedSpotId === spot.id || highlightedSpotId === spot.id;
    const tzShort = getTimeZoneShortLabel(spot.timeZone, nowMs);
    const hotelBadges =
      spot.category === 'hotel' && options?.dayDate
        ? getHotelBadgeForDate(spot, options.dayDate)
        : [];
    const linked = (spot.linkedExpenseIds ?? [])
      .map((id) => expenseById.get(id))
      .filter((e): e is Expense => Boolean(e));

    const timeDisplay =
      spot.category === 'hotel'
        ? `${spot.checkInDate || spot.date}${spot.checkInTime ? ` ${spot.checkInTime}` : ''} → ${
            spot.checkOutDate || spot.checkInDate || spot.date
          }${spot.checkOutTime ? ` ${spot.checkOutTime}` : ''}`
        : `${spot.time ? `${spot.time}${spot.endTime ? `–${spot.endTime}` : ''}` : 'Anytime'}`;

    return (
      <article
        key={`${options?.dayDate ?? 'all'}-${spot.id}`}
        id={`spot-${spot.id}`}
        className={`spot-card ${options?.isHotelBanner ? 'hotel-start-card' : ''} ${
          past ? 'is-past' : ''
        } ${isSelected ? 'is-selected' : ''}`}
        onClick={() => setSelectedSpotId(spot.id)}
      >
        <div className="spot-card-top">
          <div style={{ minWidth: 0 }}>
            <div className="spot-card-title-row">
              <span
                className="spot-cat-pill"
                style={{ background: meta.bg, color: meta.color }}
              >
                <span aria-hidden="true">{meta.icon}</span>
                {meta.shortLabel}
              </span>
              {hotelBadges.map((b) => (
                <span key={b} className="badge" style={{ background: '#1f2937', color: '#fff' }}>
                  {b}
                </span>
              ))}
              {past && <span className="badge">Past</span>}
            </div>
            <div className="spot-title">{spot.title}</div>
            <div className="spot-location">
              <span aria-hidden="true">📍</span> {spot.location}
            </div>
            {spot.address && (
              <div className="spot-subtext">{spot.address}</div>
            )}
            {spot.phone && (
              <div className="spot-subtext mono">
                <a
                  href={`tel:${spot.phone.replace(/\s+/g, '')}`}
                  onClick={(e) => e.stopPropagation()}
                  style={{ color: 'inherit' }}
                >
                  ☎ {spot.phone}
                </a>
              </div>
            )}
          </div>

          <div className="spot-time-col mono">
            {selectedDate === 'all' && spot.category !== 'hotel' && (
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {getSpotPrimaryDate(spot)}
              </div>
            )}
            <div style={{ fontWeight: 700, fontSize: '0.82rem' }}>{timeDisplay}</div>
            {tzShort && (
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                {tzShort}
              </div>
            )}
          </div>
        </div>

        {spot.notes && <div className="spot-notes">{spot.notes}</div>}

        {linked.length > 0 && (
          <div className="linked-chips-row">
            {linked.map((exp) => {
              const cents = convertToDefaultCents(exp.amount, exp.exchangeRate);
              return (
                <button
                  key={exp.id}
                  type="button"
                  className="linked-chip"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToExpense(exp.id);
                  }}
                  title="Jump to expense in Expenses tab"
                >
                  <span aria-hidden="true">💸</span>
                  <span>{exp.description}</span>
                  <span className="mono" style={{ opacity: 0.85 }}>
                    {formatMoney(cents, defaultCurrency)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="spot-card-actions" onClick={(e) => e.stopPropagation()}>
          <a
            href={buildGoogleMapsSearchUrl(spot)}
            target="_blank"
            rel="noreferrer"
            className="btn btn-ghost btn-sm"
          >
            Google Maps ↗
          </a>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setEditingSpot(spot);
              setShowSpotModal(true);
            }}
          >
            Edit
          </button>
          <button
            type="button"
            className="btn btn-danger-ghost btn-sm"
            onClick={() => {
              if (window.confirm(`Delete "${spot.title}"?`)) {
                onDeleteSpot(spot.id);
              }
            }}
          >
            Delete
          </button>
        </div>
      </article>
    );
  }

  const defaultModalDate =
    selectedDate !== 'all'
      ? selectedDate
      : travelPlan.startDate || todayIso;

  return (
    <div className="travel-workspace">
      {/* Date Strip */}
      <div className="card" style={{ padding: '12px 14px' }}>
        <div className="date-strip" role="tablist" aria-label="Trip days">
          <button
            type="button"
            role="tab"
            aria-selected={selectedDate === 'all'}
            className={`date-pill ${selectedDate === 'all' ? 'active' : ''}`}
            onClick={() => {
              setSelectedDate('all');
              setMapScope('all');
            }}
          >
            <span className="date-pill-top">All</span>
            <span className="date-pill-sub mono">{travelPlan.spots.length}</span>
          </button>

          {dates.map((d, idx) => {
            const isToday = d === todayIso;
            const isOutOfRange =
              (travelPlan.startDate && d < travelPlan.startDate) ||
              (travelPlan.endDate && d > travelPlan.endDate);
            return (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={selectedDate === d}
                className={`date-pill ${selectedDate === d ? 'active' : ''} ${
                  isToday ? 'is-today' : ''
                }`}
                onClick={() => {
                  setSelectedDate(d);
                  setMapScope('date');
                }}
                title={isOutOfRange ? 'Outside trip date range' : d}
              >
                <span className="date-pill-top">
                  Day {idx + 1} · {formatWeekdayShort(d)}
                </span>
                <span className="date-pill-sub mono">
                  {formatShortDate(d)}
                  {isOutOfRange ? ' *' : ''}
                </span>
              </button>
            );
          })}
        </div>

        {/* Controls Row */}
        <div className="travel-controls">
          <div className="travel-controls-left">
            <div className="segmented">
              <button
                type="button"
                className={`segmented-btn ${sortBy === 'date' ? 'active' : ''}`}
                onClick={() => setSortBy('date')}
              >
                Sort: Date
              </button>
              <button
                type="button"
                className={`segmented-btn ${sortBy === 'category' ? 'active' : ''}`}
                onClick={() => setSortBy('category')}
              >
                Sort: Category
              </button>
            </div>

            <select
              aria-label="Filter by category"
              className="select input-sm"
              style={{ width: 'auto' }}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as TravelCategory | 'all')}
            >
              <option value="all">All Categories</option>
              {TRAVEL_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_META[cat].icon} {CATEGORY_META[cat].label}
                </option>
              ))}
            </select>

            <label className="hide-past-toggle">
              <input
                type="checkbox"
                checked={hidePast}
                onChange={(e) => setHidePast(e.target.checked)}
              />
              <span>Hide past</span>
            </label>
          </div>

          <div className="travel-controls-right">
            <button
              type="button"
              className={`btn btn-secondary btn-sm ${showDirections ? 'is-active-btn' : ''}`}
              onClick={() => setShowDirections((v) => !v)}
              disabled={travelPlan.spots.length < 2}
            >
              🧭 Directions
            </button>
            <button
              id="btn-add-spot"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setEditingSpot(null);
                setShowSpotModal(true);
              }}
            >
              + Add Spot
            </button>
          </div>
        </div>

        {showDirections && travelPlan.spots.length >= 2 && (
          <div className="directions-bar">
            <select
              className="select input-sm"
              aria-label="Directions origin"
              value={dirFromId}
              onChange={(e) => setDirFromId(e.target.value)}
            >
              {travelPlan.spots.map((s) => (
                <option key={s.id} value={s.id}>
                  From: {s.title}
                </option>
              ))}
            </select>
            <select
              className="select input-sm"
              aria-label="Directions destination"
              value={dirToId}
              onChange={(e) => setDirToId(e.target.value)}
            >
              {travelPlan.spots.map((s) => (
                <option key={s.id} value={s.id}>
                  To: {s.title}
                </option>
              ))}
            </select>
            <select
              className="select input-sm"
              aria-label="Travel mode"
              value={dirMode}
              onChange={(e) => setDirMode(e.target.value as TravelMode)}
            >
              <option value="transit">Transit</option>
              <option value="walking">Walking</option>
              <option value="driving">Driving</option>
              <option value="bicycling">Cycling</option>
            </select>
            {directionsUrl ? (
              <a
                href={directionsUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary btn-sm"
              >
                Open Google Maps ↗
              </a>
            ) : (
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Pick two different spots
              </span>
            )}
          </div>
        )}
      </div>

      {/* Side-by-side List + Sticky Map */}
      <div className="travel-layout">
        <div className="stack">
          {selectedDate !== 'all' && sortBy === 'date' ? (
            <>
              {hotelsForSelectedDate.length > 0 && (
                <section className="card" style={{ padding: '14px' }}>
                  <h3 className="travel-section-label">
                    Starting Location · Hotel / Hostel ({hotelsForSelectedDate.length})
                  </h3>
                  <div className="stack" style={{ gap: '8px' }}>
                    {hotelsForSelectedDate.map((h) =>
                      renderSpotCard(h, { isHotelBanner: true, dayDate: selectedDate })
                    )}
                  </div>
                </section>
              )}

              <section className="card" style={{ padding: '14px' }}>
                <h3 className="travel-section-label">
                  Itinerary for {selectedDate} ({spotsForSelectedDate.length})
                </h3>
                {spotsForSelectedDate.length === 0 ? (
                  <div className="empty-state">
                    No events scheduled for {selectedDate}. Tap <strong>+ Add Spot</strong> to plan this day.
                  </div>
                ) : (
                  <div className="stack" style={{ gap: '10px' }}>
                    {spotsForSelectedDate.map((s) => renderSpotCard(s))}
                  </div>
                )}
              </section>
            </>
          ) : (
            <section className="card" style={{ padding: '14px' }}>
              <h3 className="travel-section-label">
                {selectedDate === 'all' ? 'All Saved Spots' : `Spots on ${selectedDate}`} (
                {allFilteredSpots.length})
              </h3>
              {allFilteredSpots.length === 0 ? (
                <div className="empty-state">
                  No travel spots match your filter. Tap <strong>+ Add Spot</strong> to get started.
                </div>
              ) : sortBy === 'category' ? (
                <div className="stack" style={{ gap: '16px' }}>
                  {TRAVEL_CATEGORIES.map((cat) => {
                    const group = allFilteredSpots.filter((s) => s.category === cat);
                    if (group.length === 0) return null;
                    const meta = CATEGORY_META[cat];
                    return (
                      <div key={cat}>
                        <div className="travel-cat-group-title" style={{ color: meta.color }}>
                          {meta.icon} {meta.label} ({group.length})
                        </div>
                        <div className="stack" style={{ gap: '8px' }}>
                          {group.map((s) => renderSpotCard(s))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="stack" style={{ gap: '10px' }}>
                  {allFilteredSpots.map((s) => renderSpotCard(s))}
                </div>
              )}
            </section>
          )}
        </div>

        <div className="travel-map-sticky">
          <TravelMap
            spots={allFilteredSpots}
            orderedDateSpots={orderedDateSpots}
            mapScope={mapScope}
            onChangeMapScope={setMapScope}
            selectedSpotId={selectedSpotId}
            onSelectSpot={(id) => {
              setSelectedSpotId(id);
              const el = document.getElementById(`spot-${id}`);
              el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }}
            nowMs={nowMs}
          />
        </div>
      </div>

      {showSpotModal && (
        <TravelSpotModal
          initialSpot={editingSpot}
          defaultDate={defaultModalDate}
          expenses={expenses}
          defaultCurrency={defaultCurrency}
          onSave={(spot) => {
            onSaveSpot(spot);
            setShowSpotModal(false);
            setEditingSpot(null);
          }}
          onCancel={() => {
            setShowSpotModal(false);
            setEditingSpot(null);
          }}
        />
      )}
    </div>
  );
};
