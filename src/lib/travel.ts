import type { TravelCategory, TravelSpot } from '../types';

export interface CategoryMeta {
  label: string;
  shortLabel: string;
  color: string;
  bg: string;
  icon: string;
}

export const TRAVEL_CATEGORIES: TravelCategory[] = [
  'hotel',
  'food',
  'travel',
  'visit',
  'shopping',
  'other',
];

export const CATEGORY_META: Record<TravelCategory, CategoryMeta> = {
  hotel: {
    label: 'Hotel / Hostel',
    shortLabel: 'Hotel',
    color: '#1f2937',
    bg: '#e5e7eb',
    icon: '🏨',
  },
  food: {
    label: 'Food / Drink',
    shortLabel: 'Food',
    color: '#b45309',
    bg: '#fef3c7',
    icon: '🍜',
  },
  travel: {
    label: 'Travel / Transit',
    shortLabel: 'Travel',
    color: '#1d4ed8',
    bg: '#dbeafe',
    icon: '🚆',
  },
  visit: {
    label: 'Visit / Activity',
    shortLabel: 'Visit',
    color: '#047857',
    bg: '#d1fae5',
    icon: '📍',
  },
  shopping: {
    label: 'Shopping',
    shortLabel: 'Shop',
    color: '#7e22ce',
    bg: '#f3e8ff',
    icon: '🛍️',
  },
  other: {
    label: 'Other',
    shortLabel: 'Other',
    color: '#475569',
    bg: '#e2e8f0',
    icon: '✨',
  },
};

export const COMMON_TIME_ZONES: string[] = [
  'Asia/Hong_Kong',
  'Asia/Macau',
  'Asia/Taipei',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Singapore',
  'Asia/Bangkok',
  'Asia/Kuala_Lumpur',
  'Asia/Ho_Chi_Minh',
  'Asia/Shanghai',
  'Asia/Manila',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Pacific/Auckland',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Rome',
  'Europe/Madrid',
  'Europe/Zurich',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'America/Vancouver',
  'America/Toronto',
  'UTC',
];

export type TravelMode = 'transit' | 'driving' | 'walking' | 'bicycling';

export interface PlaceSearchResult {
  displayName: string;
  shortName: string;
  address: string;
  phone?: string;
  lat: number;
  lng: number;
}

export interface ParsedGoogleMapsUrl {
  lat?: number;
  lng?: number;
  name?: string;
  query?: string;
}

export interface LocalNowParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  tzShort: string;
  display: string;
}

export function getSpotPrimaryDate(spot: TravelSpot): string {
  if (spot.category === 'hotel') {
    return spot.checkInDate || spot.date;
  }
  return spot.date;
}

export function getSpotPrimaryTime(spot: TravelSpot): string {
  if (spot.category === 'hotel') {
    return spot.checkInTime || spot.time || '';
  }
  return spot.time || '';
}

function addDaysUtc(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Generates ordered YYYY-MM-DD date pills covering [startDate, endDate]
 * plus any dates referenced by spots outside that range so nothing is hidden.
 */
export function getDateRangeList(
  startDate?: string,
  endDate?: string,
  spots: TravelSpot[] = []
): string[] {
  const set = new Set<string>();

  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const effectiveEnd =
      endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate >= startDate
        ? endDate
        : startDate;
    let cursor = startDate;
    let guard = 0;
    while (cursor <= effectiveEnd && guard < 180) {
      set.add(cursor);
      cursor = addDaysUtc(cursor, 1);
      guard += 1;
    }
  } else if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    set.add(endDate);
  }

  for (const s of spots) {
    if (s.category === 'hotel') {
      const ci = s.checkInDate || s.date;
      const co = s.checkOutDate || ci;
      if (ci && /^\d{4}-\d{2}-\d{2}$/.test(ci)) {
        let cursor = ci;
        let guard = 0;
        const limit = co && co >= ci ? co : ci;
        while (cursor <= limit && guard < 90) {
          set.add(cursor);
          cursor = addDaysUtc(cursor, 1);
          guard += 1;
        }
      }
    } else if (s.date && /^\d{4}-\d{2}-\d{2}$/.test(s.date)) {
      set.add(s.date);
      if (s.category === 'travel' && s.endDate && /^\d{4}-\d{2}-\d{2}$/.test(s.endDate)) {
        set.add(s.endDate);
      }
    }
  }

  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function isDateOutsideTripRange(
  date: string,
  startDate?: string,
  endDate?: string
): boolean {
  if (!date || (!startDate && !endDate)) return false;
  if (startDate && date < startDate) return true;
  if (endDate && date > endDate) return true;
  return false;
}

export function formatShortDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatWeekdayShort(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(dt);
}

/**
 * Returns all hotel/hostel spots where the user stayed the PREVIOUS night
 * (checkInDate < date && date <= checkOutDate).
 * Check-in day hotels are NOT pinned here; they appear in the day's regular itinerary.
 */
export function getStartingHotelsForDate(spots: TravelSpot[], date: string): TravelSpot[] {
  return spots
    .filter((s) => {
      if (s.category !== 'hotel') return false;
      const ci = s.checkInDate || s.date;
      const co = s.checkOutDate || ci;
      if (!ci) return false;
      return ci < date && date <= co;
    })
    .sort((a, b) => {
      const ta = a.checkOutTime || '99:99';
      const tb = b.checkOutTime || '99:99';
      if (ta !== tb) return ta.localeCompare(tb);
      return a.title.localeCompare(b.title);
    });
}

/**
 * Returns all hotel/hostel spots where the user stays OVERNIGHT on the given date
 * (checkInDate <= date && date < checkOutDate).
 */
export function getEndingHotelsForDate(spots: TravelSpot[], date: string): TravelSpot[] {
  return spots
    .filter((s) => {
      if (s.category !== 'hotel') return false;
      const ci = s.checkInDate || s.date;
      const co = s.checkOutDate || ci;
      if (!ci) return false;
      return ci <= date && date < co;
    })
    .sort((a, b) => {
      const ta = a.checkInTime || '99:99';
      const tb = b.checkInTime || '99:99';
      if (ta !== tb) return ta.localeCompare(tb);
      return a.title.localeCompare(b.title);
    });
}

/**
 * Returns all hotel/hostel spots covering the given date (used for PDF / summary).
 */
export function getHotelsForDate(spots: TravelSpot[], date: string): TravelSpot[] {
  return spots
    .filter((s) => {
      if (s.category !== 'hotel') return false;
      const ci = s.checkInDate || s.date;
      const co = s.checkOutDate || ci;
      if (!ci) return false;
      return ci <= date && date <= co;
    })
    .sort((a, b) => {
      const aRank = (a.checkOutDate || a.date) === date && (a.checkInDate || a.date) < date ? 0 : 1;
      const bRank = (b.checkOutDate || b.date) === date && (b.checkInDate || b.date) < date ? 0 : 1;
      if (aRank !== bRank) return aRank - bRank;
      const ta = getSpotPrimaryTime(a) || '99:99';
      const tb = getSpotPrimaryTime(b) || '99:99';
      if (ta !== tb) return ta.localeCompare(tb);
      return a.title.localeCompare(b.title);
    });
}

/**
 * Contextual badges for a hotel on a specific day:
 * - Check-out HH:mm
 * - Check-in HH:mm
 * - Staying
 */
export function getHotelBadgeForDate(hotel: TravelSpot, date: string): string[] {
  const ci = hotel.checkInDate || hotel.date;
  const co = hotel.checkOutDate || ci;
  const badges: string[] = [];

  if (co === date && ci !== date) {
    badges.push(hotel.checkOutTime ? `Check-out at ${hotel.checkOutTime}` : 'Check-out');
  }
  if (ci === date) {
    badges.push(hotel.checkInTime ? `Check-in at ${hotel.checkInTime}` : 'Check-in');
  }
  if (ci === date && co === date && hotel.checkOutTime) {
    badges.push(`Check-out at ${hotel.checkOutTime}`);
  }
  if (badges.length === 0 && ci < date && date < co) {
    badges.push('Staying');
  }
  return badges;
}

/**
 * Returns regular spots for the given date PLUS hotels whose check-in date is that day,
 * sorted chronologically by time (checkInTime for hotels, timed spots first, then untimed).
 */
export function getSpotsForDate(spots: TravelSpot[], date: string): TravelSpot[] {
  return spots
    .filter((s) => {
      if (s.category === 'hotel') {
        return (s.checkInDate || s.date) === date;
      }
      return s.date === date;
    })
    .sort((a, b) => compareByTime(a, b));
}

function compareByTime(a: TravelSpot, b: TravelSpot): number {
  const ta = getSpotPrimaryTime(a);
  const tb = getSpotPrimaryTime(b);
  if (ta && !tb) return -1;
  if (!ta && tb) return 1;
  if (ta !== tb) return ta.localeCompare(tb);
  return a.title.localeCompare(b.title);
}

export function sortSpots(
  spots: TravelSpot[],
  sortBy: 'date' | 'category'
): TravelSpot[] {
  return [...spots].sort((a, b) => {
    if (sortBy === 'category') {
      const catDiff =
        TRAVEL_CATEGORIES.indexOf(a.category) - TRAVEL_CATEGORIES.indexOf(b.category);
      if (catDiff !== 0) return catDiff;
    }
    const da = getSpotPrimaryDate(a);
    const db = getSpotPrimaryDate(b);
    if (da !== db) return da.localeCompare(db);
    return compareByTime(a, b);
  });
}

export function getLocalNowParts(
  timeZone?: string,
  nowMs: number = Date.now()
): LocalNowParts {
  const dateObj = new Date(nowMs);
  let validTz: string | undefined;
  if (timeZone) {
    try {
      new Intl.DateTimeFormat('en-CA', { timeZone }).format(dateObj);
      validTz = timeZone;
    } catch {
      validTz = undefined;
    }
  }

  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: validTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = fmt.formatToParts(dateObj);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hourRaw = pick('hour');
  const hour = hourRaw === '24' ? '00' : hourRaw;
  const date = `${pick('year')}-${pick('month')}-${pick('day')}`;
  const time = `${hour}:${pick('minute')}`;

  let tzShort = '';
  if (validTz) {
    try {
      const tzParts = new Intl.DateTimeFormat('en-US', {
        timeZone: validTz,
        timeZoneName: 'short',
      }).formatToParts(dateObj);
      tzShort = tzParts.find((p) => p.type === 'timeZoneName')?.value ?? '';
    } catch {
      tzShort = '';
    }
  }

  return {
    date,
    time,
    tzShort,
    display: tzShort ? `${date} ${time} ${tzShort}` : `${date} ${time}`,
  };
}

export function getTimeZoneShortLabel(
  timeZone?: string,
  refMs: number = Date.now()
): string {
  if (!timeZone) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(new Date(refMs));
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? timeZone;
  } catch {
    return '';
  }
}

/**
 * Determines whether a spot is in the past according to its OWN local time zone.
 * - Hotels: past once checkOutDate (and checkOutTime if set) is earlier than local now.
 * - Other events: past once date < local now date, or same date and (endTime || time) < local now time.
 */
export function isSpotPast(spot: TravelSpot, nowMs: number = Date.now()): boolean {
  const localNow = getLocalNowParts(spot.timeZone, nowMs);

  if (spot.category === 'hotel') {
    const coDate = spot.checkOutDate || spot.checkInDate || spot.date;
    if (!coDate) return false;
    if (coDate < localNow.date) return true;
    if (coDate > localNow.date) return false;
    if (spot.checkOutTime) {
      return spot.checkOutTime < localNow.time;
    }
    return false;
  }

  if (!spot.date) return false;
  if (spot.date < localNow.date) return true;
  if (spot.date > localNow.date) return false;

  const endRef = spot.endTime || spot.time;
  if (!endRef) return false;
  return endRef < localNow.time;
}

export type TravelLeg = 'start' | 'end' | 'check-in' | 'check-out';

export interface TravelDisplayEntry {
  entryKey: string; // spot.id, or `${spot.id}:start` / `${spot.id}:end` / `${spot.id}:checkin` / `${spot.id}:checkout`
  sourceSpot: TravelSpot; // Original single record (used for Edit / Delete / Expense linking)
  leg?: TravelLeg;
  hasBothLegs: boolean;
  displayDate: string;
  displayTime?: string;
  displayEndTime?: string; // Used only for single-card entries
  displayLocation: string;
  displayAddress?: string;
  displayPhone?: string;
  displayLat?: number;
  displayLng?: number;
  displayTimeZone?: string;
  displayGoogleMapsUrl?: string;
}

export function expandSpotForDisplay(spot: TravelSpot): TravelDisplayEntry[] {
  if (spot.category === 'hotel') {
    const ciDate = spot.checkInDate || spot.date;
    const coDate = spot.checkOutDate || ciDate;
    const hasSeparateCheckOut = Boolean(coDate && (coDate !== ciDate || spot.checkOutTime));

    if (hasSeparateCheckOut) {
      return [
        {
          entryKey: `${spot.id}:checkin`,
          sourceSpot: spot,
          leg: 'check-in',
          hasBothLegs: true,
          displayDate: ciDate,
          displayTime: spot.checkInTime,
          displayLocation: spot.location,
          displayAddress: spot.address,
          displayPhone: spot.phone,
          displayLat: spot.lat,
          displayLng: spot.lng,
          displayTimeZone: spot.timeZone,
          displayGoogleMapsUrl: spot.googleMapsUrl,
        },
        {
          entryKey: `${spot.id}:checkout`,
          sourceSpot: spot,
          leg: 'check-out',
          hasBothLegs: true,
          displayDate: coDate,
          displayTime: spot.checkOutTime,
          displayLocation: spot.location,
          displayAddress: spot.address,
          displayPhone: spot.phone,
          displayLat: spot.lat,
          displayLng: spot.lng,
          displayTimeZone: spot.timeZone,
          displayGoogleMapsUrl: spot.googleMapsUrl,
        },
      ];
    }

    return [
      {
        entryKey: spot.id,
        sourceSpot: spot,
        leg: 'check-in',
        hasBothLegs: false,
        displayDate: ciDate,
        displayTime: spot.checkInTime,
        displayLocation: spot.location,
        displayAddress: spot.address,
        displayPhone: spot.phone,
        displayLat: spot.lat,
        displayLng: spot.lng,
        displayTimeZone: spot.timeZone,
        displayGoogleMapsUrl: spot.googleMapsUrl,
      },
    ];
  }

  const hasStart = spot.location.trim().length > 0;
  const hasEnd = Boolean(spot.endLocation && spot.endLocation.trim().length > 0);

  if (spot.category === 'travel' && (hasStart || hasEnd)) {
    if (hasStart && hasEnd) {
      return [
        {
          entryKey: `${spot.id}:start`,
          sourceSpot: spot,
          leg: 'start',
          hasBothLegs: true,
          displayDate: spot.date,
          displayTime: spot.time,
          displayLocation: spot.location,
          displayAddress: spot.address,
          displayPhone: spot.phone,
          displayLat: spot.lat,
          displayLng: spot.lng,
          displayTimeZone: spot.timeZone,
          displayGoogleMapsUrl: spot.googleMapsUrl,
        },
        {
          entryKey: `${spot.id}:end`,
          sourceSpot: spot,
          leg: 'end',
          hasBothLegs: true,
          displayDate: spot.endDate || spot.date,
          displayTime: spot.endTime || spot.time,
          displayLocation: spot.endLocation!,
          displayAddress: spot.endAddress,
          displayPhone: spot.endPhone,
          displayLat: spot.endLat,
          displayLng: spot.endLng,
          displayTimeZone: spot.endTimeZone || spot.timeZone,
          displayGoogleMapsUrl: spot.endGoogleMapsUrl,
        },
      ];
    }

    if (hasEnd) {
      return [
        {
          entryKey: spot.id,
          sourceSpot: spot,
          leg: 'end',
          hasBothLegs: false,
          displayDate: spot.endDate || spot.date,
          displayTime: spot.endTime || spot.time,
          displayLocation: spot.endLocation!,
          displayAddress: spot.endAddress,
          displayPhone: spot.endPhone,
          displayLat: spot.endLat,
          displayLng: spot.endLng,
          displayTimeZone: spot.endTimeZone || spot.timeZone,
          displayGoogleMapsUrl: spot.endGoogleMapsUrl,
        },
      ];
    }

    return [
      {
        entryKey: spot.id,
        sourceSpot: spot,
        leg: 'start',
        hasBothLegs: false,
        displayDate: spot.date,
        displayTime: spot.time,
        displayEndTime: spot.endTime,
        displayLocation: spot.location,
        displayAddress: spot.address,
        displayPhone: spot.phone,
        displayLat: spot.lat,
        displayLng: spot.lng,
        displayTimeZone: spot.timeZone,
        displayGoogleMapsUrl: spot.googleMapsUrl,
      },
    ];
  }

  return [
    {
      entryKey: spot.id,
      sourceSpot: spot,
      hasBothLegs: false,
      displayDate: getSpotPrimaryDate(spot),
      displayTime: getSpotPrimaryTime(spot) || undefined,
      displayEndTime: spot.endTime,
      displayLocation: spot.location,
      displayAddress: spot.address,
      displayPhone: spot.phone,
      displayLat: spot.lat,
      displayLng: spot.lng,
      displayTimeZone: spot.timeZone,
      displayGoogleMapsUrl: spot.googleMapsUrl,
    },
  ];
}

function compareDisplayEntriesByTime(a: TravelDisplayEntry, b: TravelDisplayEntry): number {
  const ta = a.displayTime || '';
  const tb = b.displayTime || '';
  if (ta && !tb) return -1;
  if (!ta && tb) return 1;
  if (ta !== tb) return ta.localeCompare(tb);
  if (a.sourceSpot.id === b.sourceSpot.id && a.leg !== b.leg) {
    if (a.leg === 'start' || a.leg === 'check-in') return -1;
    return 1;
  }
  return a.sourceSpot.title.localeCompare(b.sourceSpot.title);
}

export function sortDisplayEntries(
  entries: TravelDisplayEntry[],
  sortBy: 'date' | 'category'
): TravelDisplayEntry[] {
  return [...entries].sort((a, b) => {
    if (sortBy === 'category') {
      const catDiff =
        TRAVEL_CATEGORIES.indexOf(a.sourceSpot.category) -
        TRAVEL_CATEGORIES.indexOf(b.sourceSpot.category);
      if (catDiff !== 0) return catDiff;
    }
    if (a.displayDate !== b.displayDate) {
      return a.displayDate.localeCompare(b.displayDate);
    }
    return compareDisplayEntriesByTime(a, b);
  });
}

export function expandEntriesForDate(
  spots: TravelSpot[],
  date: string
): TravelDisplayEntry[] {
  const out: TravelDisplayEntry[] = [];
  for (const spot of spots) {
    for (const entry of expandSpotForDisplay(spot)) {
      if (entry.displayDate === date) {
        out.push(entry);
      }
    }
  }
  return out.sort(compareDisplayEntriesByTime);
}

export function isDisplayEntryPast(
  entry: TravelDisplayEntry,
  nowMs: number = Date.now()
): boolean {
  if (entry.sourceSpot.category === 'hotel' && !entry.leg) {
    return isSpotPast(entry.sourceSpot, nowMs);
  }
  const localNow = getLocalNowParts(entry.displayTimeZone, nowMs);
  if (!entry.displayDate) return false;
  if (entry.displayDate < localNow.date) return true;
  if (entry.displayDate > localNow.date) return false;

  const endRef = entry.hasBothLegs
    ? entry.displayTime
    : entry.displayEndTime || entry.displayTime;
  if (!endRef) return false;
  return endRef < localNow.time;
}

export type MapLocationTarget = Pick<
  TravelSpot,
  'title' | 'location' | 'address' | 'lat' | 'lng' | 'googleMapsUrl'
>;

export function isSafeHttpUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getSpotLocationQuery(spot: MapLocationTarget): string {
  if (typeof spot.lat === 'number' && typeof spot.lng === 'number') {
    return `${spot.lat},${spot.lng}`;
  }
  const parts = [spot.location || spot.title, spot.address].filter(Boolean);
  return parts.join(', ');
}

export function buildGoogleMapsSearchUrl(spot: MapLocationTarget): string {
  if (spot.googleMapsUrl && isSafeHttpUrl(spot.googleMapsUrl)) {
    return spot.googleMapsUrl.trim();
  }
  let query = '';
  if (spot.location || spot.address || spot.title) {
    query = [spot.location || spot.title, spot.address].filter(Boolean).join(', ');
  } else if (typeof spot.lat === 'number' && typeof spot.lng === 'number') {
    query = `${spot.lat},${spot.lng}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function buildGoogleMapsDirectionsUrl(
  origin: MapLocationTarget,
  destination: MapLocationTarget,
  mode: TravelMode = 'transit'
): string {
  const o = getSpotLocationQuery(origin);
  const d = getSpotLocationQuery(destination);
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(o)}&destination=${encodeURIComponent(d)}&travelmode=${encodeURIComponent(mode)}`;
}

/**
 * Parses coordinates and optional place name from common Google Maps URLs:
 * - https://www.google.com/maps/place/Tokyo+Tower/@35.6585805,139.7454329,17z/...
 * - ...!3d35.6585805!4d139.7454329...
 * - https://www.google.com/maps?q=35.6585,139.7454
 * - https://www.google.com/maps/search/?api=1&query=35.6585,139.7454
 */
export function parseGoogleMapsUrl(rawUrl: string): ParsedGoogleMapsUrl | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const result: ParsedGoogleMapsUrl = {};

  // Prefer exact pin coords (!3dLAT!4dLNG) when present
  const pinMatch = trimmed.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pinMatch) {
    result.lat = Number(pinMatch[1]);
    result.lng = Number(pinMatch[2]);
  } else {
    // Fallback to @LAT,LNG viewport coords
    const atMatch = trimmed.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (atMatch) {
      result.lat = Number(atMatch[1]);
      result.lng = Number(atMatch[2]);
    }
  }

  // Extract place name from /maps/place/<name>/
  const placeMatch = trimmed.match(/\/maps\/place\/([^/]+)/);
  if (placeMatch) {
    try {
      result.name = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
    } catch {
      result.name = placeMatch[1].replace(/\+/g, ' ');
    }
  }

  // Extract ?q= or ?query= if URL parses
  try {
    const parsed = new URL(trimmed);
    const q = parsed.searchParams.get('query') || parsed.searchParams.get('q');
    if (q) {
      const coordMatch = q.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      if (coordMatch && result.lat === undefined && result.lng === undefined) {
        result.lat = Number(coordMatch[1]);
        result.lng = Number(coordMatch[2]);
      } else {
        result.query = q.trim();
        if (!result.name) {
          result.name = q.trim();
        }
      }
    }
  } catch {
    // Not a full URL; rely on regex matches above
  }

  if (
    result.lat === undefined &&
    result.lng === undefined &&
    !result.name &&
    !result.query
  ) {
    return null;
  }

  if (result.lat !== undefined && (result.lat < -90 || result.lat > 90)) {
    delete result.lat;
    delete result.lng;
  }
  if (result.lng !== undefined && (result.lng < -180 || result.lng > 180)) {
    delete result.lat;
    delete result.lng;
  }

  return result;
}

export async function searchPlace(query: string): Promise<PlaceSearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&extratags=1&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Place search failed (HTTP ${res.status}).`);
  }
  const rows = (await res.json()) as Array<{
    display_name: string;
    name?: string;
    lat: string;
    lon: string;
    extratags?: Record<string, string>;
  }>;

  return rows.map((r) => {
    const shortName = r.name || r.display_name.split(',')[0]?.trim() || q;
    const phone =
      r.extratags?.['contact:phone'] || r.extratags?.phone || undefined;
    return {
      displayName: r.display_name,
      shortName,
      address: r.display_name,
      phone,
      lat: Number(r.lat),
      lng: Number(r.lon),
    };
  });
}

/**
 * Optional Cloudflare Worker endpoint for expanding shortened Google Maps links
 * (maps.app.goo.gl / goo.gl/maps). Leave empty until deployed; paste your
 * https://<name>.<subdomain>.workers.dev URL here to enable 1-click expansion.
 */
export const MAPS_EXPANDER_URL: string =
  'https://norunmath-maps-expander.roywongchihang.workers.dev';

export function isShortGoogleMapsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return (
      parsed.hostname === 'maps.app.goo.gl' ||
      (parsed.hostname === 'goo.gl' && parsed.pathname.startsWith('/maps'))
    );
  } catch {
    return false;
  }
}

export function isGoogleMapsUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (isShortGoogleMapsUrl(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    const isGoogleDomain = /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host);
    if (!isGoogleDomain) return false;
    return host.startsWith('maps.') || parsed.pathname.startsWith('/maps');
  } catch {
    return false;
  }
}

export async function expandShortGoogleMapsUrl(rawUrl: string): Promise<string> {
  if (!MAPS_EXPANDER_URL) {
    throw new Error('Short URL expander is not configured yet.');
  }
  const sep = MAPS_EXPANDER_URL.includes('?') ? '&' : '?';
  const res = await fetch(
    `${MAPS_EXPANDER_URL}${sep}url=${encodeURIComponent(rawUrl.trim())}`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    throw new Error(`Failed to expand short link (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as { resolvedUrl?: string; error?: string };
  if (!json.resolvedUrl) {
    throw new Error(json.error || 'Short link did not resolve to a Google Maps URL.');
  }
  return json.resolvedUrl;
}

export async function reverseGeocodePlace(
  lat: number,
  lng: number
): Promise<PlaceSearchResult | null> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&extratags=1&lat=${encodeURIComponent(
    String(lat)
  )}&lon=${encodeURIComponent(String(lng))}`;
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const r = (await res.json()) as {
      display_name?: string;
      name?: string;
      lat?: string;
      lon?: string;
      extratags?: Record<string, string>;
    };
    if (!r.display_name) return null;
    const shortName = r.name || r.display_name.split(',')[0]?.trim() || '';
    const phone =
      r.extratags?.['contact:phone'] || r.extratags?.phone || undefined;
    return {
      displayName: r.display_name,
      shortName,
      address: r.display_name,
      phone,
      lat: r.lat ? Number(r.lat) : lat,
      lng: r.lon ? Number(r.lon) : lng,
    };
  } catch {
    return null;
  }
}

export async function lookupTimeZone(
  lat: number,
  lng: number
): Promise<string | null> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(lat))}&longitude=${encodeURIComponent(String(lng))}&timezone=auto&forecast_days=1`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  const json = (await res.json()) as { timezone?: string };
  return typeof json.timezone === 'string' && json.timezone.length > 0
    ? json.timezone
    : null;
}

export function createSpotId(): string {
  return `sp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
