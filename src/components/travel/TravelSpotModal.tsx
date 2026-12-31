import React, { useMemo, useRef, useState } from 'react';
import { trackCloudflareExpand } from '../../lib/db';
import { convertToDefaultCents, formatMoney } from '../../lib/finance';
import {
  buildGoogleMapsSearchUrl,
  CATEGORY_META,
  createSpotId,
  expandShortGoogleMapsUrl,
  getLocalNowParts,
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

function addMinutes(hhmm: string, mins: number): string {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!match) return '';
  const totalMinutes = (Number(match[1]) * 60 + Number(match[2]) + mins) % (24 * 60);
  const h = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const m = String(totalMinutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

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

  function handleStartTimeChange(nextTime: string) {
    setTime(nextTime);
    setEndTime(nextTime ? addMinutes(nextTime, 60) : '');
  }

  // Hotel / Hostel fields
  const [checkInDate, setCheckInDate] = useState(initialSpot?.checkInDate ?? defaultDate);
  const [checkInTime, setCheckInTime] = useState(initialSpot?.checkInTime ?? '15:00');
  const [checkOutDate, setCheckOutDate] = useState(initialSpot?.checkOutDate ?? defaultDate);
  const [checkOutTime, setCheckOutTime] = useState(initialSpot?.checkOutTime ?? '11:00');

  // Location & contact fields
  const [location, setLocation] = useState(initialSpot?.location ?? '');
  const [address, setAddress] = useState(initialSpot?.address ?? '');
  const [phone, setPhone] = useState(initialSpot?.phone ?? '');
  const [latStr, setLatStr] = useState(
    typeof initialSpot?.lat === 'number' ? String(initialSpot.lat) : ''
  );
  const [lngStr, setLngStr] = useState(
    typeof initialSpot?.lng === 'number' ? String(initialSpot.lng) : ''
  );
  const [timeZone, setTimeZone] = useState(initialSpot?.timeZone ?? '');
  const [notes, setNotes] = useState(initialSpot?.notes ?? '');
  const [linkedExpenseIds, setLinkedExpenseIds] = useState<string[]>(
    initialSpot?.linkedExpenseIds ?? []
  );

  // Place search & Google Maps URL paste
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isExpandingUrl, setIsExpandingUrl] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [gmapsUrl, setGmapsUrl] = useState('');
  const [tzLoading, setTzLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Track if user edited address manually since last search/URL fill
  const freshCoordsRef = useRef(false);

  const localNowPreview = useMemo(() => {
    if (!timeZone) return null;
    return getLocalNowParts(timeZone).display;
  }, [timeZone]);

  async function detectTimeZone(lat: number, lng: number): Promise<string | null> {
    setTzLoading(true);
    try {
      const detected = await lookupTimeZone(lat, lng);
      if (detected) {
        setTimeZone(detected);
      }
      return detected;
    } catch {
      return null;
    } finally {
      setTzLoading(false);
    }
  }

  async function handleSearchPlace() {
    const q = searchQuery.trim() || location.trim() || title.trim();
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
    setLocation(place.shortName);
    if (!title.trim()) {
      setTitle(place.shortName);
    }
    setAddress(place.address);
    if (place.phone) {
      setPhone(place.phone);
    }
    setLatStr(place.lat.toFixed(6));
    setLngStr(place.lng.toFixed(6));
    freshCoordsRef.current = true;
    setSearchResults([]);
    setSearchError(null);
    void detectTimeZone(place.lat, place.lng);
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

    if (parsed.name && !location.trim()) {
      setLocation(parsed.name);
    }
    if (parsed.name && !title.trim()) {
      setTitle(parsed.name);
    }

    if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
      const lat = parsed.lat;
      const lng = parsed.lng;
      setLatStr(lat.toFixed(6));
      setLngStr(lng.toFixed(6));
      freshCoordsRef.current = true;

      // Run timezone detection + free Nominatim reverse geocoding in parallel
      setTzLoading(true);
      const [, rev] = await Promise.all([
        detectTimeZone(lat, lng),
        reverseGeocodePlace(lat, lng),
      ]);
      if (rev) {
        if (!address.trim() && rev.address) {
          setAddress(rev.address);
        }
        if (!phone.trim() && rev.phone) {
          setPhone(rev.phone);
        }
        if (!location.trim() && !parsed.name && rev.shortName) {
          setLocation(rev.shortName);
        }
        if (!title.trim() && !parsed.name && rev.shortName) {
          setTitle(rev.shortName);
        }
      }
    }
    setGmapsUrl('');
  }

  function toggleExpenseLink(expenseId: string) {
    setLinkedExpenseIds((prev) =>
      prev.includes(expenseId) ? prev.filter((id) => id !== expenseId) : [...prev, expenseId]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSaving) return;
    setFormError(null);

    const trimmedTitle = title.trim();
    const trimmedLocation = location.trim();
    const trimmedAddress = address.trim();
    if (!trimmedTitle) {
      setFormError('Please enter an event or spot title.');
      return;
    }
    if (!trimmedLocation) {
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

    let latVal = latStr.trim() !== '' ? Number(latStr) : undefined;
    let lngVal = lngStr.trim() !== '' ? Number(lngStr) : undefined;
    if (!trimmedAddress) {
      if (latVal !== undefined && (Number.isNaN(latVal) || latVal < -90 || latVal > 90)) {
        setFormError('Latitude must be between -90 and 90.');
        return;
      }
      if (lngVal !== undefined && (Number.isNaN(lngVal) || lngVal < -180 || lngVal > 180)) {
        setFormError('Longitude must be between -180 and 180.');
        return;
      }
    }

    let resolvedTz = timeZone || undefined;
    const addressChanged =
      trimmedAddress !== (initialSpot?.address ?? '').trim() && !freshCoordsRef.current;

    // Auto-geocode & detect timezone on save if address changed manually or coords/tz missing
    const needsGeocode =
      (addressChanged && trimmedAddress.length > 0) ||
      ((latVal === undefined || lngVal === undefined) && Boolean(trimmedAddress || trimmedLocation));
    const needsTz =
      !resolvedTz || addressChanged;

    if (needsGeocode || (needsTz && latVal !== undefined && lngVal !== undefined)) {
      setIsSaving(true);
      try {
        if (needsGeocode) {
          const matches = await searchPlace(trimmedAddress || trimmedLocation);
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
        // Non-fatal fallback: save cleanly without blocking user
      } finally {
        setIsSaving(false);
      }
    }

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
      location: trimmedLocation,
      address: trimmedAddress || undefined,
      phone: phone.trim() || undefined,
      lat: latVal,
      lng: lngVal,
      timeZone: resolvedTz,
      notes: notes.trim() || undefined,
      linkedExpenseIds: linkedExpenseIds.length > 0 ? linkedExpenseIds : undefined,
      createdAt: initialSpot?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    onSave(spot);
  }

  const parsedLat = latStr.trim() !== '' && !Number.isNaN(Number(latStr)) ? Number(latStr) : undefined;
  const parsedLng = lngStr.trim() !== '' && !Number.isNaN(Number(lngStr)) ? Number(lngStr) : undefined;
  const mapsPreviewUrl = buildGoogleMapsSearchUrl({
    title: title || location,
    location,
    address,
    lat: parsedLat,
    lng: parsedLng,
  });

  const sortedExpenses = useMemo(
    () => [...expenses].sort((a, b) => b.date.localeCompare(a.date)),
    [expenses]
  );

  const hasAddress = address.trim().length > 0;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="spot-modal-title">
      <div className="modal-panel">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h2 id="spot-modal-title" className="card-title">
            {isEditing ? 'Edit Travel Spot' : 'Add Travel Spot'}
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
              placeholder="e.g., Check-in Shinjuku Hotel, Tsukiji Market"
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
                  Date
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

          <div className="spot-search-box">
            <div className="field">
              <label className="field-label" htmlFor="spot-place-search">
                Search Place (OpenStreetMap)
              </label>
              <div className="inline-add">
                <input
                  id="spot-place-search"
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

            <div className="field" style={{ marginTop: '8px' }}>
              <label className="field-label" htmlFor="spot-gmaps-url">
                Or Paste Google Maps URL
              </label>
              <div className="inline-add">
                <input
                  id="spot-gmaps-url"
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
              <div style={{ fontSize: '0.78rem', color: 'var(--negative)', marginTop: '6px' }}>
                {searchError}
              </div>
            )}
          </div>

          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="field-label" htmlFor="spot-location">
                Location Name
              </label>
              {(location || address || parsedLat !== undefined) && (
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
              id="spot-location"
              className="input"
              type="text"
              autoComplete="off"
              placeholder="e.g., Hotel Gracery Shinjuku"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              required
            />
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="spot-address">
                Address (Optional)
              </label>
              <input
                id="spot-address"
                className="input input-sm"
                type="text"
                autoComplete="off"
                placeholder="Full street address"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  freshCoordsRef.current = false;
                }}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="spot-phone">
                Phone Number (Optional)
              </label>
              <input
                id="spot-phone"
                className="input input-sm mono"
                type="tel"
                autoComplete="off"
                placeholder="+81 3-..."
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          {/* Only show Latitude & Longitude when address is NOT available */}
          {!hasAddress && (
            <div className="form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="spot-lat">
                  Latitude
                </label>
                <input
                  id="spot-lat"
                  className="input input-sm mono"
                  type="number"
                  step="any"
                  placeholder="35.6938"
                  value={latStr}
                  onChange={(e) => setLatStr(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="spot-lng">
                  Longitude
                </label>
                <input
                  id="spot-lng"
                  className="input input-sm mono"
                  type="number"
                  step="any"
                  placeholder="139.7034"
                  value={lngStr}
                  onChange={(e) => setLngStr(e.target.value)}
                />
              </div>
            </div>
          )}

          {(tzLoading || localNowPreview) && (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '-6px' }}>
              {tzLoading ? (
                'Detecting local time zone...'
              ) : (
                <>
                  Detected local time: <span className="mono">{localNowPreview}</span> ({timeZone})
                </>
              )}
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="spot-notes">
              Notes (Optional)
            </label>
            <textarea
              id="spot-notes"
              className="input"
              rows={3}
              placeholder="Booking ref, opening hours, reservation tips..."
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
