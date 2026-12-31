import React, { useEffect, useMemo, useState } from 'react';
import { convertToDefaultCents, formatMoney } from '../../lib/finance';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  CATEGORY_META,
  formatShortDate,
  formatWeekdayShort,
  getDateRangeList,
  getEndingHotelsForDate,
  getHotelBadgeForDate,
  getSpotPrimaryDate,
  getSpotsForDate,
  getStartingHotelsForDate,
  getTimeZoneShortLabel,
  isSpotPast,
  sortSpots,
  TRAVEL_CATEGORIES,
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
  // Empty array = show all categories
  const [selectedCategories, setSelectedCategories] = useState<TravelCategory[]>([]);
  const [hidePast, setHidePast] = useState(false);
  const [mapScope, setMapScope] = useState<MapScope>('date');
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);

  const [showSpotModal, setShowSpotModal] = useState(false);
  const [editingSpot, setEditingSpot] = useState<TravelSpot | null>(null);
  const [spotModalDefaults, setSpotModalDefaults] = useState<{
    date?: string;
    startTime?: string;
  } | null>(null);

  // Inline card-based directions picking state (default travelmode=transit)
  const [dirFromId, setDirFromId] = useState<string | null>(null);
  const [dirToId, setDirToId] = useState<string | null>(null);
  const isPickingRoute = dirFromId !== null;
  const hasCompleteRoute = dirFromId !== null && dirToId !== null;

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

  // Clear picking state if either picked spot was deleted
  useEffect(() => {
    if (dirFromId && !travelPlan.spots.some((s) => s.id === dirFromId)) {
      setDirFromId(null);
      setDirToId(null);
    }
    if (dirToId && !travelPlan.spots.some((s) => s.id === dirToId)) {
      setDirToId(null);
    }
  }, [travelPlan.spots, dirFromId, dirToId]);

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
    setSelectedCategories([]);
    setHidePast(false);
    setDirFromId(null);
    setDirToId(null);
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

  function matchesCategory(spot: TravelSpot): boolean {
    if (selectedCategories.length === 0) return true;
    return selectedCategories.includes(spot.category);
  }

  function toggleCategory(cat: TravelCategory) {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  }

  const startingHotelsForDate = useMemo(() => {
    if (selectedDate === 'all') return [];
    return getStartingHotelsForDate(travelPlan.spots, selectedDate).filter((s) => {
      if (!matchesCategory(s)) return false;
      if (hidePast && isSpotPast(s, nowMs)) return false;
      return true;
    });
  }, [travelPlan.spots, selectedDate, selectedCategories, hidePast, nowMs]);

  const endingHotelsForDate = useMemo(() => {
    if (selectedDate === 'all') return [];
    return getEndingHotelsForDate(travelPlan.spots, selectedDate).filter((s) => {
      if (!matchesCategory(s)) return false;
      if (hidePast && isSpotPast(s, nowMs)) return false;
      return true;
    });
  }, [travelPlan.spots, selectedDate, selectedCategories, hidePast, nowMs]);

  const spotsForSelectedDate = useMemo(() => {
    if (selectedDate === 'all') return [];
    return getSpotsForDate(travelPlan.spots, selectedDate).filter((s) => {
      if (!matchesCategory(s)) return false;
      if (hidePast && isSpotPast(s, nowMs)) return false;
      return true;
    });
  }, [travelPlan.spots, selectedDate, selectedCategories, hidePast, nowMs]);

  const allFilteredSpots = useMemo(() => {
    const filtered = travelPlan.spots.filter((s) => {
      if (!matchesCategory(s)) return false;
      if (hidePast && isSpotPast(s, nowMs)) return false;
      return true;
    });
    return sortSpots(filtered, sortBy);
  }, [travelPlan.spots, selectedCategories, hidePast, sortBy, nowMs]);

  // Ordered stops for Selected Date map route: Starting hotels -> Day spots -> Ending hotels (deduped)
  const orderedDateSpots = useMemo(() => {
    if (selectedDate === 'all') return allFilteredSpots;
    const seen = new Set<string>();
    const combined: TravelSpot[] = [];
    for (const s of [...startingHotelsForDate, ...spotsForSelectedDate, ...endingHotelsForDate]) {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        combined.push(s);
      }
    }
    return combined;
  }, [selectedDate, startingHotelsForDate, spotsForSelectedDate, endingHotelsForDate, allFilteredSpots]);

  const dirFromSpot = dirFromId ? travelPlan.spots.find((s) => s.id === dirFromId) : undefined;
  const dirToSpot = dirToId ? travelPlan.spots.find((s) => s.id === dirToId) : undefined;
  const routeUrl =
    dirFromSpot && dirToSpot && dirFromSpot.id !== dirToSpot.id
      ? buildGoogleMapsDirectionsUrl(dirFromSpot, dirToSpot, 'transit')
      : null;

  function handleRouteButtonClick(spotId: string) {
    if (!dirFromId) {
      setDirFromId(spotId);
      setDirToId(null);
      return;
    }
    if (spotId === dirFromId) {
      // Clicking "Go from ..." again clears origin so user can pick another start
      setDirFromId(null);
      setDirToId(null);
      return;
    }
    if (spotId === dirToId) {
      // Clicking "... to here" again clears destination so user can pick another end
      setDirToId(null);
      return;
    }
    setDirToId(spotId);
  }

  function addMinutesToTime(hhmm: string, mins: number): string | undefined {
    const match = /^(\d{2}):(\d{2})$/.exec(hhmm);
    if (!match) return undefined;
    const totalMinutes = (Number(match[1]) * 60 + Number(match[2]) + mins) % (24 * 60);
    const h = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
    const m = String(totalMinutes % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  function handleAddPlanAfter(
    spot: TravelSpot,
    sectionRole?: 'start' | 'end' | 'day',
    dayDate?: string
  ) {
    const refDate = dayDate || getSpotPrimaryDate(spot) || defaultModalDate;
    let refEndTime: string | undefined;
    if (spot.category === 'hotel') {
      refEndTime = sectionRole === 'start' ? spot.checkOutTime || spot.checkInTime : spot.checkInTime;
    } else {
      refEndTime = spot.endTime || spot.time;
    }
    const nextStartTime = refEndTime ? addMinutesToTime(refEndTime, 30) : '09:00';
    setEditingSpot(null);
    setSpotModalDefaults({
      date: refDate,
      startTime: nextStartTime || '09:00',
    });
    setShowSpotModal(true);
  }

  function renderSpotCard(
    spot: TravelSpot,
    options?: { sectionRole?: 'start' | 'end' | 'day'; dayDate?: string }
  ) {
    const meta = CATEGORY_META[spot.category];
    const past = isSpotPast(spot, nowMs);
    const isOrigin = dirFromId === spot.id;
    const isDest = dirToId === spot.id;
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

    const routeBtnLabel = !isPickingRoute
      ? 'Go from ...'
      : isOrigin
      ? 'Go from ...'
      : '... to here';

    const routeBtnClass = isOrigin
      ? 'btn btn-primary btn-sm'
      : isDest
      ? 'btn btn-secondary btn-sm is-route-dest'
      : 'btn btn-secondary btn-sm';

    return (
      <article
        key={`${options?.sectionRole ?? 'all'}-${options?.dayDate ?? 'all'}-${spot.id}`}
        id={`spot-${spot.id}`}
        className={`spot-card ${
          options?.sectionRole === 'start' || options?.sectionRole === 'end'
            ? 'hotel-start-card'
            : ''
        } ${past ? 'is-past' : ''} ${isSelected ? 'is-selected' : ''} ${
          isOrigin ? 'is-route-origin' : ''
        } ${isDest ? 'is-route-dest-card' : ''}`}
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
            {spot.address && <div className="spot-subtext">{spot.address}</div>}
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
          <div className="spot-card-actions-left">
            <button
              type="button"
              className={routeBtnClass}
              onClick={() => handleRouteButtonClick(spot.id)}
              title={
                isOrigin
                  ? 'Click to change starting location'
                  : isDest
                  ? 'Click to change destination'
                  : isPickingRoute
                  ? 'Set as destination'
                  : 'Set as starting location for Google Maps directions'
              }
            >
              {routeBtnLabel}
            </button>
          </div>

          {!isPickingRoute && (
            <div className="spot-card-actions-right">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() =>
                  handleAddPlanAfter(spot, options?.sectionRole, options?.dayDate)
                }
                title="Add a new plan starting 30 minutes after this spot ends"
              >
                Add plan after ...
              </button>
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
                  setSpotModalDefaults(null);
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
          )}
        </div>
      </article>
    );
  }

  const defaultModalDate =
    selectedDate !== 'all' ? selectedDate : travelPlan.startDate || todayIso;

  return (
    <div className="travel-workspace">
      {/* Date Strip & Controls */}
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

        {/* Controls Row: + Add Plan left-most */}
        <div className="travel-controls">
          <div className="travel-controls-left">
            <button
              id="btn-add-spot"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setSpotModalDefaults(null);
                setEditingSpot(null);
                setShowSpotModal(true);
              }}
            >
              + Add Plan
            </button>

            {selectedDate === 'all' && (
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
            )}

            <label className="hide-past-toggle">
              <input
                type="checkbox"
                checked={hidePast}
                onChange={(e) => setHidePast(e.target.checked)}
              />
              <span>Hide past</span>
            </label>
          </div>
        </div>

        {/* Multi-select Category Filter Chips */}
        <div className="cat-filter-row" role="group" aria-label="Filter categories">
          <button
            type="button"
            className={`cat-filter-chip ${selectedCategories.length === 0 ? 'active' : ''}`}
            onClick={() => setSelectedCategories([])}
          >
            All
          </button>
          {TRAVEL_CATEGORIES.map((cat) => {
            const meta = CATEGORY_META[cat];
            const active = selectedCategories.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                className={`cat-filter-chip ${active ? 'active' : ''}`}
                style={
                  active
                    ? { background: meta.bg, borderColor: meta.color, color: meta.color }
                    : undefined
                }
                onClick={() => toggleCategory(cat)}
              >
                <span aria-hidden="true">{meta.icon}</span>
                <span>{meta.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Side-by-side List + Sticky Map */}
      <div className="travel-layout">
        <div className="stack">
          {hasCompleteRoute && dirFromSpot && dirToSpot ? (
            <section className="card" style={{ padding: '14px' }}>
              <div className="route-selected-header">
                <h3 className="travel-section-label" style={{ margin: 0 }}>
                  Selected Route (Public Transport)
                </h3>
                {routeUrl && (
                  <a
                    id="btn-open-route-gmaps"
                    href={routeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-primary btn-sm"
                  >
                    Open Route in Google Map ↗
                  </a>
                )}
              </div>
              <div className="stack" style={{ gap: '10px', marginTop: '10px' }}>
                {renderSpotCard(dirFromSpot)}
                {renderSpotCard(dirToSpot)}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '10px' }}>
                Click <strong>Go from ...</strong> or <strong>... to here</strong> again to pick a different location.
              </div>
            </section>
          ) : selectedDate !== 'all' ? (
            <>
              {startingHotelsForDate.length > 0 && (
                <section className="card" style={{ padding: '14px' }}>
                  <h3 className="travel-section-label">
                    Starting Location · Hotel / Hostel ({startingHotelsForDate.length})
                  </h3>
                  <div className="stack" style={{ gap: '8px' }}>
                    {startingHotelsForDate.map((h) =>
                      renderSpotCard(h, { sectionRole: 'start', dayDate: selectedDate })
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
                    No events scheduled for {selectedDate}. Tap <strong>+ Add Plan</strong> to plan this day.
                  </div>
                ) : (
                  <div className="stack" style={{ gap: '10px' }}>
                    {spotsForSelectedDate.map((s) =>
                      renderSpotCard(s, { sectionRole: 'day', dayDate: selectedDate })
                    )}
                  </div>
                )}
              </section>

              {endingHotelsForDate.length > 0 && (
                <section className="card" style={{ padding: '14px' }}>
                  <h3 className="travel-section-label">
                    Ending Location · Hotel / Hostel ({endingHotelsForDate.length})
                  </h3>
                  <div className="stack" style={{ gap: '8px' }}>
                    {endingHotelsForDate.map((h) =>
                      renderSpotCard(h, { sectionRole: 'end', dayDate: selectedDate })
                    )}
                  </div>
                </section>
              )}
            </>
          ) : (
            <section className="card" style={{ padding: '14px' }}>
              <h3 className="travel-section-label">
                All Saved Spots ({allFilteredSpots.length})
              </h3>
              {allFilteredSpots.length === 0 ? (
                <div className="empty-state">
                  No spots match your filter. Tap <strong>+ Add Plan</strong> to get started.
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
            spots={
              hasCompleteRoute && dirFromSpot && dirToSpot
                ? [dirFromSpot, dirToSpot]
                : allFilteredSpots
            }
            orderedDateSpots={
              hasCompleteRoute && dirFromSpot && dirToSpot
                ? [dirFromSpot, dirToSpot]
                : orderedDateSpots
            }
            mapScope={hasCompleteRoute ? 'date' : mapScope}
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
          defaultDate={spotModalDefaults?.date ?? defaultModalDate}
          defaultStartTime={spotModalDefaults?.startTime}
          expenses={expenses}
          defaultCurrency={defaultCurrency}
          onSave={(spot) => {
            onSaveSpot(spot);
            setShowSpotModal(false);
            setEditingSpot(null);
            setSpotModalDefaults(null);
          }}
          onCancel={() => {
            setShowSpotModal(false);
            setEditingSpot(null);
            setSpotModalDefaults(null);
          }}
        />
      )}
    </div>
  );
};
