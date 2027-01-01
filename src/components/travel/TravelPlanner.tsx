import React, { useEffect, useMemo, useState } from 'react';
import { convertToDefaultCents, formatMoney } from '../../lib/finance';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  CATEGORY_META,
  expandEntriesForDate,
  expandSpotForDisplay,
  formatShortDate,
  formatWeekdayShort,
  getDateRangeList,
  getEndingHotelsForDate,
  getSpotPrimaryDate,
  getStartingHotelsForDate,
  getTimeZoneShortLabel,
  isDisplayEntryPast,
  sortDisplayEntries,
  TRAVEL_CATEGORIES,
  type MapLocationTarget,
  type TravelDisplayEntry,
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

function toMapTarget(entry: TravelDisplayEntry): MapLocationTarget {
  return {
    title: entry.sourceSpot.title,
    location: entry.displayLocation,
    address: entry.displayAddress,
    lat: entry.displayLat,
    lng: entry.displayLng,
    googleMapsUrl: entry.displayGoogleMapsUrl,
  };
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
  const [selectedEntryKey, setSelectedEntryKey] = useState<string | null>(null);

  const [showSpotModal, setShowSpotModal] = useState(false);
  const [editingSpot, setEditingSpot] = useState<TravelSpot | null>(null);
  const [spotModalDefaults, setSpotModalDefaults] = useState<{
    date?: string;
    startTime?: string;
  } | null>(null);

  // Inline card-based directions picking state keyed by entryKey (default travelmode=transit)
  const [dirFromKey, setDirFromKey] = useState<string | null>(null);
  const [dirToKey, setDirToKey] = useState<string | null>(null);
  const isPickingRoute = dirFromKey !== null;
  const hasCompleteRoute = dirFromKey !== null && dirToKey !== null;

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

  // All expanded display entries across the trip (used for route lookup)
  const allExpandedEntries = useMemo(() => {
    const out: TravelDisplayEntry[] = [];
    for (const s of travelPlan.spots) {
      out.push(...expandSpotForDisplay(s));
    }
    return out;
  }, [travelPlan.spots]);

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
    setDirFromKey(null);
    setDirToKey(null);
    const legs = expandSpotForDisplay(spot);
    const targetKey = legs[0]?.entryKey ?? spot.id;
    setSelectedEntryKey(targetKey);

    const timer = window.setTimeout(() => {
      const el = document.getElementById(`spot-${targetKey}`);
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

  function matchesCategory(cat: TravelCategory): boolean {
    if (selectedCategories.length === 0) return true;
    return selectedCategories.includes(cat);
  }

  function toggleCategory(cat: TravelCategory) {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  }

  function toHotelBannerEntry(
    spot: TravelSpot,
    role: 'stayed' | 'staying',
    dayDate: string
  ): TravelDisplayEntry {
    return {
      entryKey: `${spot.id}:${role}`,
      sourceSpot: spot,
      hasBothLegs: false,
      displayDate: dayDate,
      displayLocation: spot.location,
      displayAddress: spot.address,
      displayPhone: spot.phone,
      displayLat: spot.lat,
      displayLng: spot.lng,
      displayTimeZone: spot.timeZone,
      displayGoogleMapsUrl: spot.googleMapsUrl,
    };
  }

  const startingHotelEntries = useMemo(() => {
    if (selectedDate === 'all') return [];
    return getStartingHotelsForDate(travelPlan.spots, selectedDate)
      .map((h) => toHotelBannerEntry(h, 'stayed', selectedDate))
      .filter((e) => {
        if (!matchesCategory(e.sourceSpot.category)) return false;
        if (hidePast && isDisplayEntryPast(e, nowMs)) return false;
        return true;
      });
  }, [travelPlan.spots, selectedDate, selectedCategories, hidePast, nowMs]);

  const endingHotelEntries = useMemo(() => {
    if (selectedDate === 'all') return [];
    return getEndingHotelsForDate(travelPlan.spots, selectedDate)
      .map((h) => toHotelBannerEntry(h, 'staying', selectedDate))
      .filter((e) => {
        if (!matchesCategory(e.sourceSpot.category)) return false;
        if (hidePast && isDisplayEntryPast(e, nowMs)) return false;
        return true;
      });
  }, [travelPlan.spots, selectedDate, selectedCategories, hidePast, nowMs]);

  const dayEntries = useMemo(() => {
    if (selectedDate === 'all') return [];
    return expandEntriesForDate(travelPlan.spots, selectedDate).filter((e) => {
      if (!matchesCategory(e.sourceSpot.category)) return false;
      if (hidePast && isDisplayEntryPast(e, nowMs)) return false;
      return true;
    });
  }, [travelPlan.spots, selectedDate, selectedCategories, hidePast, nowMs]);

  const allFilteredEntries = useMemo(() => {
    const filtered = allExpandedEntries.filter((e) => {
      if (!matchesCategory(e.sourceSpot.category)) return false;
      if (hidePast && isDisplayEntryPast(e, nowMs)) return false;
      return true;
    });
    return sortDisplayEntries(filtered, sortBy);
  }, [allExpandedEntries, selectedCategories, hidePast, sortBy, nowMs]);

  // Ordered stops for Selected Date map route: Stayed at -> Day entries -> Staying at (deduped)
  const orderedDateEntries = useMemo(() => {
    if (selectedDate === 'all') return allFilteredEntries;
    const daySpotIds = new Set(dayEntries.map((e) => e.sourceSpot.id));
    const seen = new Set<string>();
    const combined: TravelDisplayEntry[] = [];
    for (const e of startingHotelEntries) {
      if (!daySpotIds.has(e.sourceSpot.id) && !seen.has(e.entryKey)) {
        seen.add(e.entryKey);
        combined.push(e);
      }
    }
    for (const e of dayEntries) {
      if (!seen.has(e.entryKey)) {
        seen.add(e.entryKey);
        combined.push(e);
      }
    }
    for (const e of endingHotelEntries) {
      if (!daySpotIds.has(e.sourceSpot.id) && !seen.has(e.entryKey)) {
        seen.add(e.entryKey);
        combined.push(e);
      }
    }
    return combined;
  }, [selectedDate, startingHotelEntries, dayEntries, endingHotelEntries, allFilteredEntries]);

  const routeEntryByKey = useMemo(() => {
    const map = new Map<string, TravelDisplayEntry>();
    for (const e of allExpandedEntries) map.set(e.entryKey, e);
    for (const e of startingHotelEntries) map.set(e.entryKey, e);
    for (const e of endingHotelEntries) map.set(e.entryKey, e);
    return map;
  }, [allExpandedEntries, startingHotelEntries, endingHotelEntries]);

  // Clear picking state if either picked leg disappeared
  useEffect(() => {
    if (dirFromKey && !routeEntryByKey.has(dirFromKey)) {
      setDirFromKey(null);
      setDirToKey(null);
    }
    if (dirToKey && !routeEntryByKey.has(dirToKey)) {
      setDirToKey(null);
    }
  }, [routeEntryByKey, dirFromKey, dirToKey]);

  const dirFromEntry = dirFromKey ? routeEntryByKey.get(dirFromKey) : undefined;
  const dirToEntry = dirToKey ? routeEntryByKey.get(dirToKey) : undefined;
  const routeUrl =
    dirFromEntry && dirToEntry && dirFromEntry.entryKey !== dirToEntry.entryKey
      ? buildGoogleMapsDirectionsUrl(toMapTarget(dirFromEntry), toMapTarget(dirToEntry), 'transit')
      : null;

  function handleRouteButtonClick(entryKey: string) {
    if (!dirFromKey) {
      setDirFromKey(entryKey);
      setDirToKey(null);
      return;
    }
    if (entryKey === dirFromKey) {
      setDirFromKey(null);
      setDirToKey(null);
      return;
    }
    if (entryKey === dirToKey) {
      setDirToKey(null);
      return;
    }
    setDirToKey(entryKey);
  }

  function addMinutesToTime(hhmm: string, mins: number): string | undefined {
    const match = /^(\d{2}):(\d{2})$/.exec(hhmm);
    if (!match) return undefined;
    const totalMinutes = (Number(match[1]) * 60 + Number(match[2]) + mins) % (24 * 60);
    const h = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
    const m = String(totalMinutes % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  const defaultModalDate =
    selectedDate !== 'all' ? selectedDate : travelPlan.startDate || todayIso;

  function handleAddPlanAfter(
    entry: TravelDisplayEntry,
    sectionRole?: 'start' | 'end' | 'day',
    dayDate?: string
  ) {
    const spot = entry.sourceSpot;
    const refDate = dayDate || entry.displayDate || defaultModalDate;
    let refEndTime: string | undefined;
    if (spot.category === 'hotel') {
      if (entry.leg === 'check-in' || entry.leg === 'check-out') {
        refEndTime = entry.displayTime;
      } else {
        refEndTime =
          sectionRole === 'start' ? spot.checkOutTime || spot.checkInTime : spot.checkInTime;
      }
    } else if (entry.hasBothLegs) {
      refEndTime = entry.displayTime;
    } else {
      refEndTime = entry.displayEndTime || entry.displayTime;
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
    entry: TravelDisplayEntry,
    options?: { sectionRole?: 'start' | 'end' | 'day'; dayDate?: string }
  ) {
    const spot = entry.sourceSpot;
    const meta = CATEGORY_META[spot.category];
    const isHotelBanner = options?.sectionRole === 'start' || options?.sectionRole === 'end';
    const isHotelLeg = entry.leg === 'check-in' || entry.leg === 'check-out';
    const past = isDisplayEntryPast(entry, nowMs);
    const isOrigin = dirFromKey === entry.entryKey;
    const isDest = dirToKey === entry.entryKey;
    const isSelected =
      selectedEntryKey === entry.entryKey ||
      highlightedSpotId === spot.id;
    const tzShort = getTimeZoneShortLabel(entry.displayTimeZone, nowMs);
    const legBadge = isHotelBanner
      ? null
      : entry.leg === 'start'
      ? 'Depart'
      : entry.leg === 'end'
      ? 'Arrive'
      : entry.leg === 'check-in'
      ? 'Check-in'
      : entry.leg === 'check-out'
      ? 'Check-out'
      : null;

    // Linked expense chips: show on Depart / Check-in only when split into two cards
    const showLinkedExpenses =
      !entry.hasBothLegs || entry.leg === 'start' || entry.leg === 'check-in';
    const linked = showLinkedExpenses
      ? (spot.linkedExpenseIds ?? [])
          .map((id) => expenseById.get(id))
          .filter((e): e is Expense => Boolean(e))
      : [];

    // "Add plan after ...": hide on Staying at hotel banner; show on Arrive for dual-location Travel and on Check-in & Check-out
    const showAddAfter =
      options?.sectionRole !== 'end' &&
      (!entry.hasBothLegs ||
        entry.leg === 'end' ||
        entry.leg === 'check-in' ||
        entry.leg === 'check-out');

    const timeDisplay =
      spot.category === 'hotel' && !isHotelLeg
        ? `${spot.checkInDate || spot.date}${spot.checkInTime ? ` ${spot.checkInTime}` : ''} → ${
            spot.checkOutDate || spot.checkInDate || spot.date
          }${spot.checkOutTime ? ` ${spot.checkOutTime}` : ''}`
        : entry.displayTime
        ? `${entry.displayTime}${
            !entry.hasBothLegs && entry.displayEndTime ? `–${entry.displayEndTime}` : ''
          }`
        : 'Anytime';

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
        key={`${options?.sectionRole ?? 'all'}-${options?.dayDate ?? 'all'}-${entry.entryKey}`}
        id={`spot-${entry.entryKey}`}
        className={`spot-card ${isHotelBanner ? 'hotel-start-card' : ''} ${
          past ? 'is-past' : ''
        } ${isSelected ? 'is-selected' : ''} ${isOrigin ? 'is-route-origin' : ''} ${
          isDest ? 'is-route-dest-card' : ''
        }`}
        onClick={() => setSelectedEntryKey(entry.entryKey)}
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
              {legBadge && (
                <span
                  className="badge"
                  style={{
                    background:
                      entry.leg === 'start'
                        ? '#dbeafe'
                        : entry.leg === 'end'
                        ? '#d1fae5'
                        : '#1f2937',
                    color:
                      entry.leg === 'start'
                        ? '#1d4ed8'
                        : entry.leg === 'end'
                        ? '#047857'
                        : '#fff',
                  }}
                >
                  {legBadge}
                </span>
              )}
              {past && <span className="badge">Past</span>}
            </div>
            <div className="spot-title">{spot.title}</div>
            <div className="spot-location">
              <span aria-hidden="true">📍</span> {entry.displayLocation}
            </div>
            {entry.displayAddress && <div className="spot-subtext">{entry.displayAddress}</div>}
            {entry.displayPhone && (
              <div className="spot-subtext mono">
                <a
                  href={`tel:${entry.displayPhone.replace(/\s+/g, '')}`}
                  onClick={(e) => e.stopPropagation()}
                  style={{ color: 'inherit' }}
                >
                  ☎ {entry.displayPhone}
                </a>
              </div>
            )}
          </div>

          <div className="spot-time-col mono">
            {selectedDate === 'all' && (spot.category !== 'hotel' || isHotelLeg) && (
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {entry.displayDate}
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

        {spot.notes && (!entry.hasBothLegs || entry.leg === 'start' || entry.leg === 'check-in') && (
          <div className="spot-notes">{spot.notes}</div>
        )}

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
              onClick={() => handleRouteButtonClick(entry.entryKey)}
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
              {showAddAfter && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    handleAddPlanAfter(entry, options?.sectionRole, options?.dayDate)
                  }
                  title="Add a new plan starting 30 minutes after this spot ends"
                >
                  Add plan after ...
                </button>
              )}
              <a
                href={buildGoogleMapsSearchUrl(toMapTarget(entry))}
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
          {hasCompleteRoute && dirFromEntry && dirToEntry ? (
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
                {renderSpotCard(dirFromEntry)}
                {renderSpotCard(dirToEntry)}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '10px' }}>
                Click <strong>Go from ...</strong> or <strong>... to here</strong> again to pick a different location.
              </div>
            </section>
          ) : selectedDate !== 'all' ? (
            <>
              {startingHotelEntries.length > 0 && (
                <section className="card" style={{ padding: '14px' }}>
                  <h3 className="travel-section-label">
                    Stayed at · Hotel / Hostel ({startingHotelEntries.length})
                  </h3>
                  <div className="stack" style={{ gap: '8px' }}>
                    {startingHotelEntries.map((h) =>
                      renderSpotCard(h, { sectionRole: 'start', dayDate: selectedDate })
                    )}
                  </div>
                </section>
              )}

              <section className="card" style={{ padding: '14px' }}>
                <h3 className="travel-section-label">
                  Itinerary for {selectedDate} ({dayEntries.length})
                </h3>
                {dayEntries.length === 0 ? (
                  <div className="empty-state">
                    No events scheduled for {selectedDate}. Tap <strong>+ Add Plan</strong> to plan this day.
                  </div>
                ) : (
                  <div className="stack" style={{ gap: '10px' }}>
                    {dayEntries.map((e) =>
                      renderSpotCard(e, { sectionRole: 'day', dayDate: selectedDate })
                    )}
                  </div>
                )}
              </section>

              {endingHotelEntries.length > 0 && (
                <section className="card" style={{ padding: '14px' }}>
                  <h3 className="travel-section-label">
                    Staying at · Hotel / Hostel ({endingHotelEntries.length})
                  </h3>
                  <div className="stack" style={{ gap: '8px' }}>
                    {endingHotelEntries.map((h) =>
                      renderSpotCard(h, { sectionRole: 'end', dayDate: selectedDate })
                    )}
                  </div>
                </section>
              )}
            </>
          ) : (
            <section className="card" style={{ padding: '14px' }}>
              <h3 className="travel-section-label">
                All Saved Plans ({allFilteredEntries.length})
              </h3>
              {allFilteredEntries.length === 0 ? (
                <div className="empty-state">
                  No plans match your filter. Tap <strong>+ Add Plan</strong> to get started.
                </div>
              ) : sortBy === 'category' ? (
                <div className="stack" style={{ gap: '16px' }}>
                  {TRAVEL_CATEGORIES.map((cat) => {
                    const group = allFilteredEntries.filter((e) => e.sourceSpot.category === cat);
                    if (group.length === 0) return null;
                    const meta = CATEGORY_META[cat];
                    return (
                      <div key={cat}>
                        <div className="travel-cat-group-title" style={{ color: meta.color }}>
                          {meta.icon} {meta.label} ({group.length})
                        </div>
                        <div className="stack" style={{ gap: '8px' }}>
                          {group.map((e) => renderSpotCard(e))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="stack" style={{ gap: '10px' }}>
                  {allFilteredEntries.map((e) => renderSpotCard(e))}
                </div>
              )}
            </section>
          )}
        </div>

        <div className="travel-map-sticky">
          <TravelMap
            entries={
              hasCompleteRoute && dirFromEntry && dirToEntry
                ? [dirFromEntry, dirToEntry]
                : allFilteredEntries
            }
            orderedDateEntries={
              hasCompleteRoute && dirFromEntry && dirToEntry
                ? [dirFromEntry, dirToEntry]
                : orderedDateEntries
            }
            mapScope={hasCompleteRoute ? 'date' : mapScope}
            onChangeMapScope={setMapScope}
            selectedEntryKey={selectedEntryKey}
            onSelectEntry={(key) => {
              setSelectedEntryKey(key);
              const el = document.getElementById(`spot-${key}`);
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
