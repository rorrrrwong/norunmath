import { describe, expect, it } from 'vitest';
import type { TravelSpot } from '../types';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  getDateRangeList,
  getHotelBadgeForDate,
  getHotelsForDate,
  getSpotsForDate,
  isDateOutsideTripRange,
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

  it('supports multiple overlapping hotels on the same day with contextual badges', () => {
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
      checkInTime: '15:00',
      checkOutDate: '2027-01-02',
      checkOutTime: '10:00',
    });

    const hotelsDec31 = getHotelsForDate([hotelB, hotelA], '2026-12-31');
    expect(hotelsDec31.map((h) => h.id)).toEqual(['h1', 'h2']);
    expect(getHotelBadgeForDate(hotelA, '2026-12-31')).toEqual(['Check-out 11:00']);
    expect(getHotelBadgeForDate(hotelB, '2026-12-31')).toEqual(['Check-in 15:00']);
    expect(getHotelBadgeForDate(hotelA, '2026-12-30')).toEqual(['Staying']);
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
    // 2026-12-31 12:00 UTC => 21:00 JST (Tokyo), 04:00 PST (LA)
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

  it('builds Google Maps search & directions URLs and parses pasted links', () => {
    const a = makeSpot({ title: 'Hotel', location: 'Shinjuku', lat: 35.69, lng: 139.7 });
    const b = makeSpot({ title: 'Tower', location: 'Tokyo Tower', address: 'Minato' });

    expect(buildGoogleMapsSearchUrl(b)).toContain('google.com/maps/search/');
    expect(buildGoogleMapsDirectionsUrl(a, b, 'walking')).toContain('travelmode=walking');

    const parsed = parseGoogleMapsUrl(
      'https://www.google.com/maps/place/Tokyo+Tower/@35.6585805,139.7454329,17z/data=!3d35.6585805!4d139.7454329'
    );
    expect(parsed?.lat).toBeCloseTo(35.6585805, 5);
    expect(parsed?.lng).toBeCloseTo(139.7454329, 5);
    expect(parsed?.name).toBe('Tokyo Tower');
  });
});
