import { describe, expect, it } from 'vitest';
import type { TravelSpot } from '../types';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  expandEntriesForDate,
  expandSpotForDisplay,
  getDateRangeList,
  getEndingHotelsForDate,
  getHotelBadgeForDate,
  getHotelsForDate,
  getSpotsForDate,
  getStartingHotelsForDate,
  isDateOutsideTripRange,
  isDisplayEntryPast,
  isGoogleMapsUrl,
  isShortGoogleMapsUrl,
  isSpotPast,
  parseGoogleMapsUrl,
  sortSpots,
} from './travel';

function makeSpot(overrides: Partial<TravelSpot>): TravelSpot {
  return {
    id: overrides.id ?? 'sp_1',
    title: overrides.title ?? 'Test Spot',
    category: overrides.category ?? 'visit',
    date: overrides.date ?? '2026-12-31',
    location: overrides.location ?? 'Tokyo Station',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('travel helpers', () => {
  it('generates inclusive date range plus out-of-range spot dates', () => {
    const spots = [makeSpot({ id: 'a', date: '2027-01-05' })];
    const list = getDateRangeList('2026-12-30', '2027-01-01', spots);
    expect(list).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-05']);
  });

  it('detects dates outside TripHeader date range', () => {
    expect(isDateOutsideTripRange('2026-12-29', '2026-12-30', '2027-01-02')).toBe(true);
    expect(isDateOutsideTripRange('2027-01-03', '2026-12-30', '2027-01-02')).toBe(true);
    expect(isDateOutsideTripRange('2026-12-31', '2026-12-30', '2027-01-02')).toBe(false);
    expect(isDateOutsideTripRange('2026-12-31', undefined, undefined)).toBe(false);
  });

  it('places hotels in Starting (previous night), regular itinerary (check-in day), and Ending (overnight)', () => {
    const hotelA = makeSpot({
      id: 'h1',
      title: 'Hotel A',
      category: 'hotel',
      date: '2026-12-29',
      checkInDate: '2026-12-29',
      checkInTime: '15:00',
      checkOutDate: '2026-12-31',
      checkOutTime: '11:00',
    });
    const hotelB = makeSpot({
      id: 'h2',
      title: 'Hotel B',
      category: 'hotel',
      date: '2026-12-31',
      checkInDate: '2026-12-31',
      checkInTime: '14:00',
      checkOutDate: '2027-01-02',
      checkOutTime: '10:00',
    });
    const lunch = makeSpot({
      id: 'l1',
      title: 'Lunch',
      category: 'food',
      date: '2026-12-31',
      time: '12:00',
    });
    const dinner = makeSpot({
      id: 'd1',
      title: 'Dinner',
      category: 'food',
      date: '2026-12-31',
      time: '18:00',
    });

    // Check-out / switch day (Dec 31):
    // Starting = Hotel A (stayed Dec 30 night)
    expect(getStartingHotelsForDate([hotelB, hotelA], '2026-12-31').map((h) => h.id)).toEqual(['h1']);
    // Regular itinerary = Lunch (12:00) -> Hotel B check-in (14:00) -> Dinner (18:00)
    expect(getSpotsForDate([hotelA, hotelB, lunch, dinner], '2026-12-31').map((s) => s.id)).toEqual([
      'l1',
      'h2',
      'd1',
    ]);
    // Ending = Hotel B (staying Dec 31 night)
    expect(getEndingHotelsForDate([hotelB, hotelA], '2026-12-31').map((h) => h.id)).toEqual(['h2']);

    // Middle night (Dec 30): Hotel A is both Starting and Ending
    expect(getStartingHotelsForDate([hotelA], '2026-12-30').map((h) => h.id)).toEqual(['h1']);
    expect(getEndingHotelsForDate([hotelA], '2026-12-30').map((h) => h.id)).toEqual(['h1']);

    // Combined coverage helper still works for PDF
    expect(getHotelsForDate([hotelB, hotelA], '2026-12-31').map((h) => h.id)).toEqual(['h1', 'h2']);
    expect(getHotelBadgeForDate(hotelA, '2026-12-31')).toEqual(['Check-out at 11:00']);
    expect(getHotelBadgeForDate(hotelB, '2026-12-31')).toEqual(['Check-in at 14:00']);
    expect(getHotelBadgeForDate(hotelA, '2026-12-30')).toEqual(['Staying']);
  });

  it('expands dual-location travel spots into Depart/Arrive legs including overnight endDate', () => {
    const flight = makeSpot({
      id: 't1',
      title: 'JL029',
      category: 'travel',
      date: '2026-12-31',
      time: '10:00',
      endDate: '2027-01-01',
      endTime: '14:00',
      location: 'HKG Airport',
      timeZone: 'Asia/Hong_Kong',
      endLocation: 'HND Airport',
      endTimeZone: 'Asia/Tokyo',
    });

    const legs = expandSpotForDisplay(flight);
    expect(legs).toHaveLength(2);
    expect(legs[0].entryKey).toBe('t1:start');
    expect(legs[0].leg).toBe('start');
    expect(legs[0].hasBothLegs).toBe(true);
    expect(legs[1].entryKey).toBe('t1:end');
    expect(legs[1].leg).toBe('end');
    expect(legs[1].displayDate).toBe('2027-01-01');

    // Date range includes overnight endDate
    expect(getDateRangeList('2026-12-31', '2026-12-31', [flight])).toEqual([
      '2026-12-31',
      '2027-01-01',
    ]);

    // Each day gets only its matching leg
    expect(expandEntriesForDate([flight], '2026-12-31').map((e) => e.entryKey)).toEqual(['t1:start']);
    expect(expandEntriesForDate([flight], '2027-01-01').map((e) => e.entryKey)).toEqual(['t1:end']);

    // Independent past-event detection: 2026-12-31 04:00 UTC => 12:00 HKT, 13:00 JST
    const nowUtc = Date.parse('2026-12-31T04:00:00Z');
    expect(isDisplayEntryPast(legs[0], nowUtc)).toBe(true);
    expect(isDisplayEntryPast(legs[1], nowUtc)).toBe(false);

    // End-only travel spot emits 1 entry
    const endOnly = makeSpot({
      id: 't2',
      title: 'Airport Express',
      category: 'travel',
      location: '',
      endLocation: 'Tokyo Station',
    });
    const endOnlyLegs = expandSpotForDisplay(endOnly);
    expect(endOnlyLegs).toHaveLength(1);
    expect(endOnlyLegs[0].leg).toBe('end');
    expect(endOnlyLegs[0].hasBothLegs).toBe(false);
  });

  it('expands multi-day hotels into separate check-in and check-out itinerary entries', () => {
    const hotel = makeSpot({
      id: 'h10',
      title: 'Hotel Gracery',
      category: 'hotel',
      date: '2026-12-30',
      checkInDate: '2026-12-30',
      checkInTime: '15:00',
      checkOutDate: '2027-01-01',
      checkOutTime: '11:00',
    });

    const legs = expandSpotForDisplay(hotel);
    expect(legs.map((l) => l.entryKey)).toEqual(['h10:checkin', 'h10:checkout']);
    expect(legs[0].leg).toBe('check-in');
    expect(legs[1].leg).toBe('check-out');

    expect(expandEntriesForDate([hotel], '2026-12-30').map((e) => e.entryKey)).toEqual([
      'h10:checkin',
    ]);
    expect(expandEntriesForDate([hotel], '2026-12-31')).toEqual([]);
    expect(expandEntriesForDate([hotel], '2027-01-01').map((e) => e.entryKey)).toEqual([
      'h10:checkout',
    ]);
  });

  it('sorts spots by time inside a date and by category globally', () => {
    const s1 = makeSpot({ id: '1', title: 'Dinner', category: 'food', date: '2026-12-31', time: '19:00' });
    const s2 = makeSpot({ id: '2', title: 'Museum', category: 'visit', date: '2026-12-31', time: '09:30' });
    const s3 = makeSpot({ id: '3', title: 'Flexible Walk', category: 'visit', date: '2026-12-31' });

    expect(getSpotsForDate([s1, s3, s2], '2026-12-31').map((s) => s.id)).toEqual([
      '2',
      '1',
      '3',
    ]);
    expect(sortSpots([s2, s1], 'category').map((s) => s.id)).toEqual(['1', '2']);
  });

  it('evaluates past events according to each location timezone', () => {
    const nowUtc = Date.parse('2026-12-31T12:00:00Z');
    const tokyoSpot = makeSpot({
      date: '2026-12-31',
      time: '18:00',
      timeZone: 'Asia/Tokyo',
    });
    const laSpot = makeSpot({
      date: '2026-12-31',
      time: '18:00',
      timeZone: 'America/Los_Angeles',
    });

    expect(isSpotPast(tokyoSpot, nowUtc)).toBe(true);
    expect(isSpotPast(laSpot, nowUtc)).toBe(false);
  });

  it('builds Google Maps search & transit directions URLs, detects short URLs, and parses pasted links', () => {
    const a = makeSpot({ title: 'Hotel', location: 'Shinjuku', lat: 35.69, lng: 139.7 });
    const b = makeSpot({ title: 'Tower', location: 'Tokyo Tower', address: 'Minato' });

    expect(buildGoogleMapsSearchUrl(b)).toContain('google.com/maps/search/');
    expect(buildGoogleMapsDirectionsUrl(a, b)).toContain('travelmode=transit');

    expect(isShortGoogleMapsUrl('https://maps.app.goo.gl/QG5Lmtw9x9xVP1RGA')).toBe(true);
    expect(isShortGoogleMapsUrl('https://goo.gl/maps/abc123')).toBe(true);
    expect(isShortGoogleMapsUrl('https://www.google.com/maps/place/Tokyo')).toBe(false);

    const parsed = parseGoogleMapsUrl(
      'https://www.google.com/maps/place/Tokyo+Tower/@35.6585805,139.7454329,17z/data=!3d35.6585805!4d139.7454329'
    );
    expect(parsed?.lat).toBeCloseTo(35.6585805, 5);
    expect(parsed?.lng).toBeCloseTo(139.7454329, 5);
    expect(parsed?.name).toBe('Tokyo Tower');
  });

  it('prefers valid saved googleMapsUrl and forwards per-leg URLs', () => {
    const shortUrl = 'https://maps.app.goo.gl/QG5Lmtw9x9xVP1RGA';
    const endShortUrl = 'https://maps.app.goo.gl/EndPin12345';
    const withSaved = makeSpot({
      title: 'Ramen',
      location: 'Ichiran',
      googleMapsUrl: shortUrl,
    });
    expect(buildGoogleMapsSearchUrl(withSaved)).toBe(shortUrl);

    const unsafe = makeSpot({
      title: 'Bad',
      location: 'Somewhere',
      googleMapsUrl: 'javascript:alert(1)',
    });
    expect(buildGoogleMapsSearchUrl(unsafe)).toContain('https://www.google.com/maps/search/');

    const travelSpot = makeSpot({
      id: 'tr_url',
      category: 'travel',
      location: 'Station A',
      googleMapsUrl: shortUrl,
      endLocation: 'Station B',
      endGoogleMapsUrl: endShortUrl,
    });
    const legs = expandSpotForDisplay(travelSpot);
    expect(legs).toHaveLength(2);
    expect(legs[0].displayGoogleMapsUrl).toBe(shortUrl);
    expect(legs[1].displayGoogleMapsUrl).toBe(endShortUrl);

    const hotel = makeSpot({
      id: 'ht_url',
      category: 'hotel',
      location: 'Hotel X',
      checkInDate: '2026-10-01',
      checkInTime: '15:00',
      checkOutDate: '2026-10-03',
      checkOutTime: '11:00',
      googleMapsUrl: shortUrl,
    });
    const hotelLegs = expandSpotForDisplay(hotel);
    expect(hotelLegs).toHaveLength(2);
    expect(hotelLegs[0].displayGoogleMapsUrl).toBe(shortUrl);
    expect(hotelLegs[1].displayGoogleMapsUrl).toBe(shortUrl);
  });

  it('detects Google Maps URLs vs plain search keywords', () => {
    expect(isGoogleMapsUrl('https://maps.app.goo.gl/QG5Lmtw9x9xVP1RGA')).toBe(true);
    expect(isGoogleMapsUrl('https://goo.gl/maps/abc123')).toBe(true);
    expect(isGoogleMapsUrl('https://www.google.com/maps/place/Tokyo+Tower')).toBe(true);
    expect(isGoogleMapsUrl('https://maps.google.com/?q=35.6585,139.7454')).toBe(true);
    expect(isGoogleMapsUrl('https://www.google.co.jp/maps/search/ramen')).toBe(true);
    expect(isGoogleMapsUrl('Tokyo Tower')).toBe(false);
    expect(isGoogleMapsUrl('Shinjuku Station, Tokyo')).toBe(false);
    expect(isGoogleMapsUrl('https://example.com/maps/place/test')).toBe(false);
    expect(isGoogleMapsUrl('')).toBe(false);
  });
});
