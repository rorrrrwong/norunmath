import React, { useMemo, useRef, useState } from 'react';
import { trackCloudflareExpand } from '../../lib/db';
import { convertToDefaultCents, formatMoney } from '../../lib/finance';
import {
  buildGoogleMapsSearchUrl,
  CATEGORY_META,
  createSpotId,
  expandShortGoogleMapsUrl,
  getLocalNowParts,
  isSafeHttpUrl,
  isShortGoogleMapsUrl,
  lookupTimeZone,
  MAPS_EXPANDER_URL,
  parseGoogleMapsUrl,
  reverseGeocodePlace,
  searchPlace,
  TRAVEL_CATEGORIES,
  type PlaceSearchResult,
} from '../../lib/travel';
import type { Expense, TravelCategory, TravelSpot } from '../../types';
import { DateRangePicker } from '../DateRangePicker';

interface TravelSpotModalProps {
  initialSpot: TravelSpot | null;
  defaultDate: string;
  defaultStartTime?: string;
  expenses: Expense[];
  defaultCurrency: string;
  onSave: (spot: TravelSpot) => void;
  onCancel: () => void;
}

interface LocationFieldsState {
  location: string;
  address: string;
  phone: string;
  latStr: string;
  lngStr: string;
  timeZone: string;
  googleMapsUrl: string;
}

function addMinutes(hhmm: string, mins: number): string {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!match) return '';
  const totalMinutes = (Number(match[1]) * 60 + Number(match[2]) + mins) % (24 * 60);
  const h = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const m = String(totalMinutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

interface LocationEditorSectionProps {
  prefix: string;
  heading?: string;
  placeholder: string;
  required?: boolean;
  fallbackTitle: string;
  onSuggestTitle?: (name: string) => void;
  value: LocationFieldsState;
  onChange: (next: LocationFieldsState) => void;
  freshCoordsRef: React.MutableRefObject<boolean>;
}

const LocationEditorSection: React.FC<LocationEditorSectionProps> = ({
  prefix,
  heading,
  placeholder,
  required = false,
  fallbackTitle,
  onSuggestTitle,
  value,
  onChange,
  freshCoordsRef,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isExpandingUrl, setIsExpandingUrl] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [gmapsUrl, setGmapsUrl] = useState('');
  const [tzLoading, setTzLoading] = useState(false);

  const localNowPreview = useMemo(() => {
    if (!value.timeZone) return null;
    return getLocalNowParts(value.timeZone).display;
  }, [value.timeZone]);

  async function detectTimeZone(lat: number, lng: number): Promise<string | null> {
    setTzLoading(true);
    try {
      const detected = await lookupTimeZone(lat, lng);
      if (detected) {
        onChange({ ...value, latStr: lat.toFixed(6), lngStr: lng.toFixed(6), timeZone: detected });
      }
      return detected;
    } catch {
      return null;
    } finally {
      setTzLoading(false);
    }
  }

  async function handleSearchPlace() {
    const q = searchQuery.trim() || value.location.trim() || fallbackTitle.trim();
    if (!q) return;
    setIsSearching(true);
    setSearchError(null);
    try {
      const results = await searchPlace(q);
      setSearchResults(results);
      if (results.length === 0) {
        setSearchError('No matching places found. Try a broader query or paste a Google Maps URL.');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Place search failed.');
    } finally {
      setIsSearching(false);
    }
  }

  function handleSelectPlace(place: PlaceSearchResult) {
    const nextState: LocationFieldsState = {
      ...value,
      location: place.shortName,
      address: place.address,
      phone: place.phone ?? value.phone,
      latStr: place.lat.toFixed(6),
      lngStr: place.lng.toFixed(6),
      googleMapsUrl: '',
    };
    onChange(nextState);
    if (onSuggestTitle && !fallbackTitle.trim()) {
      onSuggestTitle(place.shortName);
    }
    freshCoordsRef.current = true;
    setSearchResults([]);
    setSearchError(null);

    setTzLoading(true);
    void lookupTimeZone(place.lat, place.lng)
      .then((detected) => {
        if (detected) {
          onChange({ ...nextState, timeZone: detected });
        }
      })
      .catch(() => {})
      .finally(() => setTzLoading(false));
  }

  async function handleParseGoogleMapsUrl() {
    const raw = gmapsUrl.trim();
    if (!raw) return;
    setSearchError(null);

    let urlToParse = raw;
    if (isShortGoogleMapsUrl(raw)) {
      if (!MAPS_EXPANDER_URL) {
        setSearchError(
          'Short Google Maps links cannot be expanded directly in the browser yet (Cloudflare Worker not configured). Copy the place name or address and search above.'
        );
        return;
      }
      setIsExpandingUrl(true);
      try {
        urlToParse = await expandShortGoogleMapsUrl(raw);
        trackCloudflareExpand();
      } catch (err) {
        setSearchError(
          err instanceof Error
            ? `${err.message} Copy the place name or address and search above.`
            : 'Failed to expand short link. Copy the place name or address and search above.'
        );
        return;
      } finally {
        setIsExpandingUrl(false);
      }
    }

    const parsed = parseGoogleMapsUrl(urlToParse);
    if (!parsed) {
      setSearchError('Could not extract coordinates or place name from that URL.');
      return;
    }

    const savedMapsUrl = isSafeHttpUrl(raw) ? raw : value.googleMapsUrl;

    let nextLocation = value.location;
    if (parsed.name && !nextLocation.trim()) {
      nextLocation = parsed.name;
    }
    if (parsed.name && onSuggestTitle && !fallbackTitle.trim()) {
      onSuggestTitle(parsed.name);
    }

    if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
      const lat = parsed.lat;
      const lng = parsed.lng;
      const baseNext: LocationFieldsState = {
        ...value,
        location: nextLocation,
        latStr: lat.toFixed(6),
        lngStr: lng.toFixed(6),
        googleMapsUrl: savedMapsUrl,
      };
      onChange(baseNext);
      freshCoordsRef.current = true;

      setTzLoading(true);
      const [detectedTz, rev] = await Promise.all([
        lookupTimeZone(lat, lng).catch(() => null),
        reverseGeocodePlace(lat, lng),
      ]);
      setTzLoading(false);

      const finalLocation =
        !baseNext.location.trim() && rev?.shortName ? rev.shortName : baseNext.location;
      if (onSuggestTitle && !fallbackTitle.trim() && !parsed.name && rev?.shortName) {
        onSuggestTitle(rev.shortName);
      }
      onChange({
        ...baseNext,
        location: finalLocation,
        address: !baseNext.address.trim() && rev?.address ? rev.address : baseNext.address,
        phone: !baseNext.phone.trim() && rev?.phone ? rev.phone : baseNext.phone,
        timeZone: detectedTz ?? baseNext.timeZone,
      });
    } else if (nextLocation !== value.location || savedMapsUrl !== value.googleMapsUrl) {
      onChange({ ...value, location: nextLocation, googleMapsUrl: savedMapsUrl });
    }
    setGmapsUrl('');
  }

  const parsedLat =
    value.latStr.trim() !== '' && !Number.isNaN(Number(value.latStr))
      ? Number(value.latStr)
      : undefined;
  const parsedLng =
    value.lngStr.trim() !== '' && !Number.isNaN(Number(value.lngStr))
      ? Number(value.lngStr)
      : undefined;
  const mapsPreviewUrl = buildGoogleMapsSearchUrl({
    title: fallbackTitle || value.location,
    location: value.location,
    address: value.address,
    lat: parsedLat,
    lng: parsedLng,
    googleMapsUrl: value.googleMapsUrl || undefined,
  });

  const hasAddress = value.address.trim().length > 0;

  return (
    <div className="spot-search-box stack" style={{ gap: '10px' }}>
      {heading && (
        <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
          {heading}
        </div>
      )}

      <div className="field">
        <label className="field-label" htmlFor={`${prefix}-place-search`}>
          Search Place (OpenStreetMap)
        </label>
        <div className="inline-add">
          <input
            id={`${prefix}-place-search`}
            className="input input-sm"
            type="text"
            autoComplete="off"
            placeholder="Search place name or address..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSearchPlace();
              }
            }}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleSearchPlace()}
            disabled={isSearching}
          >
            {isSearching ? 'Searching...' : 'Search'}
          </button>
        </div>
      </div>

      {searchResults.length > 0 && (
        <div className="place-results">
          {searchResults.map((place, idx) => (
            <button
              key={`${place.lat}-${place.lng}-${idx}`}
              type="button"
              className="place-result-item"
              onClick={() => handleSelectPlace(place)}
            >
              <strong>{place.shortName}</strong>
              <span className="place-result-addr">{place.displayName}</span>
            </button>
          ))}
        </div>
      )}

      <div className="field">
        <label className="field-label" htmlFor={`${prefix}-gmaps-url`}>
          Or Paste Google Maps URL
        </label>
        <div className="inline-add">
          <input
            id={`${prefix}-gmaps-url`}
            className="input input-sm"
            type="url"
            autoComplete="off"
            placeholder="https://www.google.com/maps/place/..."
            value={gmapsUrl}
            onChange={(e) => setGmapsUrl(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isExpandingUrl}
            onClick={() => void handleParseGoogleMapsUrl()}
          >
            {isExpandingUrl ? 'Expanding...' : 'Extract'}
          </button>
        </div>
      </div>

      {searchError && (
        <div style={{ fontSize: '0.78rem', color: 'var(--negative)' }}>{searchError}</div>
      )}

      <div className="field">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <label className="field-label" htmlFor={`${prefix}-location`}>
            Location Name
          </label>
          {(value.location || value.address || parsedLat !== undefined) && (
            <a
              href={mapsPreviewUrl}
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: '0.78rem', color: 'var(--accent)', fontWeight: 600 }}
            >
              Open in Google Maps ↗
            </a>
          )}
        </div>
        <input
          id={`${prefix}-location`}
          className="input input-sm"
          type="text"
          autoComplete="off"
          placeholder={placeholder}
          value={value.location}
          onChange={(e) => onChange({ ...value, location: e.target.value })}
          required={required}
        />
      </div>

      <div className="form-grid-2">
        <div className="field">
          <label className="field-label" htmlFor={`${prefix}-address`}>
            Address (Optional)
          </label>
          <input
            id={`${prefix}-address`}
            className="input input-sm"
            type="text"
            autoComplete="off"
            placeholder="Full street address"
            value={value.address}
            onChange={(e) => {
              freshCoordsRef.current = false;
              onChange({ ...value, address: e.target.value });
            }}
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${prefix}-phone`}>
            Phone Number (Optional)
          </label>
          <input
            id={`${prefix}-phone`}
            className="input input-sm mono"
            type="tel"
            autoComplete="off"
            placeholder="+81 3-..."
            value={value.phone}
            onChange={(e) => onChange({ ...value, phone: e.target.value })}
          />
        </div>
      </div>

      {!hasAddress && (
        <div className="form-grid-2">
          <div className="field">
            <label className="field-label" htmlFor={`${prefix}-lat`}>
              Latitude
            </label>
            <input
              id={`${prefix}-lat`}
              className="input input-sm mono"
              type="number"
              step="any"
              placeholder="35.6938"
              value={value.latStr}
              onChange={(e) => onChange({ ...value, latStr: e.target.value })}
              onBlur={() => {
                const lat = Number(value.latStr);
                const lng = Number(value.lngStr);
                if (
                  value.latStr.trim() &&
                  value.lngStr.trim() &&
                  !Number.isNaN(lat) &&
                  !Number.isNaN(lng)
                ) {
                  void detectTimeZone(lat, lng);
                }
              }}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${prefix}-lng`}>
              Longitude
            </label>
            <input
              id={`${prefix}-lng`}
              className="input input-sm mono"
              type="number"
              step="any"
              placeholder="139.7034"
              value={value.lngStr}
              onChange={(e) => onChange({ ...value, lngStr: e.target.value })}
              onBlur={() => {
                const lat = Number(value.latStr);
                const lng = Number(value.lngStr);
                if (
                  value.latStr.trim() &&
                  value.lngStr.trim() &&
                  !Number.isNaN(lat) &&
                  !Number.isNaN(lng)
                ) {
                  void detectTimeZone(lat, lng);
                }
              }}
            />
          </div>
        </div>
      )}

      {(tzLoading || localNowPreview) && (
        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
          {tzLoading ? (
            'Detecting local time zone...'
          ) : (
            <>
              Detected local time: <span className="mono">{localNowPreview}</span> ({value.timeZone})
            </>
          )}
        </div>
      )}
    </div>
  );
};

export const TravelSpotModal: React.FC<TravelSpotModalProps> = ({
  initialSpot,
  defaultDate,
  defaultStartTime,
  expenses,
  defaultCurrency,
  onSave,
  onCancel,
}) => {
  const isEditing = Boolean(initialSpot);
  const initialNewStart = defaultStartTime || '09:00';

  const [title, setTitle] = useState(initialSpot?.title ?? '');
  const [category, setCategory] = useState<TravelCategory>(initialSpot?.category ?? 'visit');
  const [date, setDate] = useState(initialSpot?.date ?? defaultDate);
  const [time, setTime] = useState(initialSpot ? (initialSpot.time ?? '') : initialNewStart);
  const [endTime, setEndTime] = useState(
    initialSpot ? (initialSpot.endTime ?? '') : addMinutes(initialNewStart, 60)
  );
  // Optional separate arrival date for overnight Travel plans
  const [endDate, setEndDate] = useState(initialSpot?.endDate ?? '');

  // Hotel / Hostel fields
  const [checkInDate, setCheckInDate] = useState(initialSpot?.checkInDate ?? defaultDate);
  const [checkInTime, setCheckInTime] = useState(initialSpot?.checkInTime ?? '15:00');
  const [checkOutDate, setCheckOutDate] = useState(initialSpot?.checkOutDate ?? defaultDate);
  const [checkOutTime, setCheckOutTime] = useState(initialSpot?.checkOutTime ?? '11:00');

  // Start / primary location state
  const [startLoc, setStartLoc] = useState<LocationFieldsState>({
    location: initialSpot?.location ?? '',
    address: initialSpot?.address ?? '',
    phone: initialSpot?.phone ?? '',
    latStr: typeof initialSpot?.lat === 'number' ? String(initialSpot.lat) : '',
    lngStr: typeof initialSpot?.lng === 'number' ? String(initialSpot.lng) : '',
    timeZone: initialSpot?.timeZone ?? '',
    googleMapsUrl: initialSpot?.googleMapsUrl ?? '',
  });

  // End / arrival location state (category === 'travel')
  const [endLoc, setEndLoc] = useState<LocationFieldsState>({
    location: initialSpot?.endLocation ?? '',
    address: initialSpot?.endAddress ?? '',
    phone: initialSpot?.endPhone ?? '',
    latStr: typeof initialSpot?.endLat === 'number' ? String(initialSpot.endLat) : '',
    lngStr: typeof initialSpot?.endLng === 'number' ? String(initialSpot.endLng) : '',
    timeZone: initialSpot?.endTimeZone ?? '',
    googleMapsUrl: initialSpot?.endGoogleMapsUrl ?? '',
  });

  const [notes, setNotes] = useState(initialSpot?.notes ?? '');
  const [linkedExpenseIds, setLinkedExpenseIds] = useState<string[]>(
    initialSpot?.linkedExpenseIds ?? []
  );
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const startFreshCoordsRef = useRef(false);
  const endFreshCoordsRef = useRef(false);

  function handleStartTimeChange(nextTime: string) {
    setTime(nextTime);
    setEndTime(nextTime ? addMinutes(nextTime, 60) : '');
  }

  function toggleExpenseLink(expenseId: string) {
    setLinkedExpenseIds((prev) =>
      prev.includes(expenseId) ? prev.filter((id) => id !== expenseId) : [...prev, expenseId]
    );
  }

  async function resolveLocationCoordsAndTz(
    loc: LocationFieldsState,
    initialAddress: string | undefined,
    freshCoords: boolean
  ): Promise<{ lat?: number; lng?: number; timeZone?: string }> {
    const trimmedLoc = loc.location.trim();
    const trimmedAddr = loc.address.trim();
    if (!trimmedLoc && !trimmedAddr) {
      return {};
    }

    let latVal = loc.latStr.trim() !== '' ? Number(loc.latStr) : undefined;
    let lngVal = loc.lngStr.trim() !== '' ? Number(loc.lngStr) : undefined;
    if (latVal !== undefined && Number.isNaN(latVal)) latVal = undefined;
    if (lngVal !== undefined && Number.isNaN(lngVal)) lngVal = undefined;

    let resolvedTz = loc.timeZone || undefined;
    const addressChanged = trimmedAddr !== (initialAddress ?? '').trim() && !freshCoords;
    const needsGeocode =
      (addressChanged && trimmedAddr.length > 0) ||
      ((latVal === undefined || lngVal === undefined) && Boolean(trimmedAddr || trimmedLoc));
    const needsTz = !resolvedTz || addressChanged;

    try {
      if (needsGeocode) {
        const matches = await searchPlace(trimmedAddr || trimmedLoc);
        if (matches.length > 0) {
          latVal = matches[0].lat;
          lngVal = matches[0].lng;
        }
      }
      if (latVal !== undefined && lngVal !== undefined && needsTz) {
        const detected = await lookupTimeZone(latVal, lngVal);
        if (detected) {
          resolvedTz = detected;
        }
      }
    } catch {
      // Non-fatal fallback
    }

    return { lat: latVal, lng: lngVal, timeZone: resolvedTz };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSaving) return;
    setFormError(null);

    const trimmedTitle = title.trim();
    const trimmedStartLoc = startLoc.location.trim();
    const trimmedEndLoc = endLoc.location.trim();

    if (!trimmedTitle) {
      setFormError('Please enter an event or plan title.');
      return;
    }

    if (category === 'travel') {
      if (!trimmedStartLoc && !trimmedEndLoc) {
        setFormError('Please enter at least a Start Location or an End Location.');
        return;
      }
      if (endDate && endDate < date) {
        setFormError('Arrival date cannot be before departure date.');
        return;
      }
    } else if (!trimmedStartLoc) {
      setFormError('Please enter a location name.');
      return;
    }

    if (category === 'hotel') {
      if (!checkInDate) {
        setFormError('Please select a check-in / check-out date range.');
        return;
      }
      if (checkOutDate && checkOutDate < checkInDate) {
        setFormError('Check-out date cannot be before check-in date.');
        return;
      }
    } else if (!date) {
      setFormError('Please select a date.');
      return;
    }

    setIsSaving(true);
    const [startResolved, endResolved] = await Promise.all([
      resolveLocationCoordsAndTz(startLoc, initialSpot?.address, startFreshCoordsRef.current),
      category === 'travel'
        ? resolveLocationCoordsAndTz(endLoc, initialSpot?.endAddress, endFreshCoordsRef.current)
        : Promise.resolve({} as { lat?: number; lng?: number; timeZone?: string }),
    ]);
    setIsSaving(false);

    const nowIso = new Date().toISOString();
    const spot: TravelSpot = {
      id: initialSpot?.id ?? createSpotId(),
      title: trimmedTitle,
      category,
      date: category === 'hotel' ? checkInDate : date,
      time: category === 'hotel' ? undefined : time || undefined,
      endTime: category === 'hotel' ? undefined : endTime || undefined,
      checkInDate: category === 'hotel' ? checkInDate : undefined,
      checkInTime: category === 'hotel' ? checkInTime || undefined : undefined,
      checkOutDate: category === 'hotel' ? checkOutDate || checkInDate : undefined,
      checkOutTime: category === 'hotel' ? checkOutTime || undefined : undefined,
      location: trimmedStartLoc,
      address: startLoc.address.trim() || undefined,
      phone: startLoc.phone.trim() || undefined,
      lat: startResolved.lat,
      lng: startResolved.lng,
      timeZone: startResolved.timeZone,
      googleMapsUrl: startLoc.googleMapsUrl.trim() || undefined,
      endDate: category === 'travel' && endDate && endDate !== date ? endDate : undefined,
      endLocation: category === 'travel' ? trimmedEndLoc || undefined : undefined,
      endAddress: category === 'travel' ? endLoc.address.trim() || undefined : undefined,
      endPhone: category === 'travel' ? endLoc.phone.trim() || undefined : undefined,
      endLat: category === 'travel' ? endResolved.lat : undefined,
      endLng: category === 'travel' ? endResolved.lng : undefined,
      endTimeZone: category === 'travel' ? endResolved.timeZone : undefined,
      endGoogleMapsUrl:
        category === 'travel' ? endLoc.googleMapsUrl.trim() || undefined : undefined,
      notes: notes.trim() || undefined,
      linkedExpenseIds: linkedExpenseIds.length > 0 ? linkedExpenseIds : undefined,
      createdAt: initialSpot?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    onSave(spot);
  }

  const sortedExpenses = useMemo(
    () => [...expenses].sort((a, b) => b.date.localeCompare(a.date)),
    [expenses]
  );

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="spot-modal-title">
      <div className="modal-panel">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h2 id="spot-modal-title" className="card-title">
            {isEditing ? 'Edit Plan' : 'Add Plan'}
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
            Cancel
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="stack" style={{ gap: '14px' }}>
          <div className="field">
            <label className="field-label" htmlFor="spot-title">
              Event / Place Title
            </label>
            <input
              id="spot-title"
              className="input"
              type="text"
              autoComplete="off"
              placeholder={
                category === 'travel'
                  ? 'e.g., Shinkansen to Kyoto, Flight JL029'
                  : 'e.g., Check-in Shinjuku Hotel, Tsukiji Market'
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <span className="field-label">Category</span>
            <div className="category-grid">
              {TRAVEL_CATEGORIES.map((cat) => {
                const meta = CATEGORY_META[cat];
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    className={`category-btn ${active ? 'active' : ''}`}
                    style={
                      active
                        ? { borderColor: meta.color, background: meta.bg, color: meta.color }
                        : undefined
                    }
                    onClick={() => setCategory(cat)}
                  >
                    <span aria-hidden="true">{meta.icon}</span>
                    <span>{meta.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {category === 'hotel' ? (
            <div className="stack" style={{ gap: '10px' }}>
              <div className="field">
                <span className="field-label">Check-in → Check-out Dates</span>
                <DateRangePicker
                  triggerId="spot-hotel-dates"
                  triggerClassName="input mono drp-input-trigger"
                  startDate={checkInDate}
                  endDate={checkOutDate}
                  placeholder="Select check-in & check-out dates"
                  startLabel="check-in"
                  endLabel="check-out"
                  onChange={(s, en) => {
                    if (s) setCheckInDate(s);
                    if (en) setCheckOutDate(en);
                    else if (s) setCheckOutDate(s);
                  }}
                />
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="spot-checkin-time">
                    Check-in Time
                  </label>
                  <input
                    id="spot-checkin-time"
                    type="time"
                    className="input mono"
                    value={checkInTime}
                    onChange={(e) => setCheckInTime(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="spot-checkout-time">
                    Check-out Time
                  </label>
                  <input
                    id="spot-checkout-time"
                    type="time"
                    className="input mono"
                    value={checkOutTime}
                    onChange={(e) => setCheckOutTime(e.target.value)}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="form-grid-3">
              <div className="field">
                <label className="field-label" htmlFor="spot-date">
                  {category === 'travel' ? 'Departure Date' : 'Date'}
                </label>
                <input
                  id="spot-date"
                  type="date"
                  className="input mono"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="spot-time">
                  Start Time
                </label>
                <input
                  id="spot-time"
                  type="time"
                  className="input mono"
                  value={time}
                  onChange={(e) => handleStartTimeChange(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="spot-end-time">
                  End Time
                </label>
                <input
                  id="spot-end-time"
                  type="time"
                  className="input mono"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>
          )}

          {category === 'travel' ? (
            <div className="stack" style={{ gap: '12px' }}>
              <LocationEditorSection
                prefix="spot-start"
                heading="Start Location (Departure)"
                placeholder="e.g., Tokyo Station, HKG Airport"
                fallbackTitle={title}
                onSuggestTitle={(n) => setTitle(n)}
                value={startLoc}
                onChange={setStartLoc}
                freshCoordsRef={startFreshCoordsRef}
              />

              <div className="stack" style={{ gap: '8px' }}>
                <div className="field">
                  <label className="field-label" htmlFor="spot-end-date">
                    Arrival Date (Optional — leave blank if same day)
                  </label>
                  <input
                    id="spot-end-date"
                    type="date"
                    className="input input-sm mono"
                    min={date || undefined}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </div>
                <LocationEditorSection
                  prefix="spot-end"
                  heading="End Location (Arrival)"
                  placeholder="e.g., Kyoto Station, HND Airport"
                  fallbackTitle={title}
                  onSuggestTitle={(n) => setTitle(n)}
                  value={endLoc}
                  onChange={setEndLoc}
                  freshCoordsRef={endFreshCoordsRef}
                />
              </div>
            </div>
          ) : (
            <LocationEditorSection
              prefix="spot"
              placeholder="e.g., Hotel Gracery Shinjuku"
              required
              fallbackTitle={title}
              onSuggestTitle={(n) => setTitle(n)}
              value={startLoc}
              onChange={setStartLoc}
              freshCoordsRef={startFreshCoordsRef}
            />
          )}

          <div className="field">
            <label className="field-label" htmlFor="spot-notes">
              Notes (Optional)
            </label>
            <textarea
              id="spot-notes"
              className="input"
              rows={3}
              placeholder="Booking ref, platform/gate, opening hours, tips..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              style={{ resize: 'vertical' }}
            />
          </div>

          {sortedExpenses.length > 0 && (
            <div className="field">
              <span className="field-label">
                Link Expenses (Optional) — {linkedExpenseIds.length} selected
              </span>
              <div className="link-expense-list">
                {sortedExpenses.map((exp) => {
                  const checked = linkedExpenseIds.includes(exp.id);
                  const cents = convertToDefaultCents(exp.amount, exp.exchangeRate);
                  return (
                    <label key={exp.id} className="link-expense-row">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleExpenseLink(exp.id)}
                      />
                      <span className="link-expense-desc">
                        {exp.description}{' '}
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>
                          ({exp.date})
                        </span>
                      </span>
                      <span className="mono" style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                        {formatMoney(cents, defaultCurrency)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {formError && (
            <div className="banner banner-error" role="alert">
              <span>{formError}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button type="button" className="btn btn-ghost" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={isSaving}>
              {isSaving ? 'Detecting time zone...' : isEditing ? 'Save Changes' : 'Add Plan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
