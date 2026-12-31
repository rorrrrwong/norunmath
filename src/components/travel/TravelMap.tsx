import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CATEGORY_META, getSpotPrimaryDate, getSpotPrimaryTime, isSpotPast } from '../../lib/travel';
import type { TravelSpot } from '../../types';

export type MapScope = 'date' | 'all';

interface TravelMapProps {
  spots: TravelSpot[];
  orderedDateSpots: TravelSpot[]; // Hotels first, then chronological stops for the selected date
  mapScope: MapScope;
  onChangeMapScope: (scope: MapScope) => void;
  selectedSpotId: string | null;
  onSelectSpot: (spotId: string) => void;
  nowMs: number;
}

function createPinIcon(label: string, color: string, isHotel: boolean, isPast: boolean, isSelected: boolean): L.DivIcon {
  const size = isSelected ? 34 : isHotel ? 30 : 28;
  const opacity = isPast ? 0.5 : 1;
  const ring = isSelected ? 'box-shadow:0 0 0 3px rgba(37,99,235,0.45),0 2px 6px rgba(0,0,0,0.3);' : 'box-shadow:0 2px 6px rgba(0,0,0,0.28);';
  const radius = isHotel ? '6px' : '50%';
  const html = `<div style="width:${size}px;height:${size}px;border-radius:${radius};background:${color};color:#fff;font-weight:700;font-size:${isHotel ? '13px' : '12px'};display:flex;align-items:center;justify-content:center;border:2px solid #fff;opacity:${opacity};${ring}">${label}</div>`;
  return L.divIcon({
    className: 'custom-travel-pin',
    html,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const TravelMap: React.FC<TravelMapProps> = ({
  spots,
  orderedDateSpots,
  mapScope,
  onChangeMapScope,
  selectedSpotId,
  onSelectSpot,
  nowMs,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, L.Marker>>(new Map());

  const pinnedSpots = spots.filter(
    (s) => typeof s.lat === 'number' && typeof s.lng === 'number'
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [22.3193, 114.1694], // HK default fallback before fitBounds
      zoom: 12,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Re-render markers & selected-date dashed route polyline
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markersByIdRef.current.clear();

    const routeCoords: [number, number][] = [];
    let stopNum = 0;

    if (mapScope === 'date') {
      orderedDateSpots.forEach((spot) => {
        if (typeof spot.lat !== 'number' || typeof spot.lng !== 'number') return;
        const isHotel = spot.category === 'hotel';
        const label = isHotel ? 'H' : String(++stopNum);
        const meta = CATEGORY_META[spot.category];
        const past = isSpotPast(spot, nowMs);
        const selected = selectedSpotId === spot.id;

        routeCoords.push([spot.lat, spot.lng]);

        const marker = L.marker([spot.lat, spot.lng], {
          icon: createPinIcon(label, meta.color, isHotel, past, selected),
        });
        const t = getSpotPrimaryTime(spot);
        marker.bindPopup(
          `<div style="min-width:140px"><strong>${escapeHtml(spot.title)}</strong><div style="font-size:12px;color:#525b68;margin-top:2px">${escapeHtml(spot.location)}${t ? ` · ${escapeHtml(t)}` : ''}</div></div>`
        );
        marker.on('click', () => onSelectSpot(spot.id));
        marker.addTo(group);
        markersByIdRef.current.set(spot.id, marker);
      });

      if (routeCoords.length >= 2) {
        L.polyline(routeCoords, {
          color: '#2563eb',
          weight: 2.5,
          opacity: 0.72,
          dashArray: '6, 8',
        }).addTo(group);
      }
    } else {
      spots.forEach((spot) => {
        if (typeof spot.lat !== 'number' || typeof spot.lng !== 'number') return;
        const isHotel = spot.category === 'hotel';
        const label = isHotel ? 'H' : String(++stopNum);
        const meta = CATEGORY_META[spot.category];
        const past = isSpotPast(spot, nowMs);
        const selected = selectedSpotId === spot.id;

        const marker = L.marker([spot.lat, spot.lng], {
          icon: createPinIcon(label, meta.color, isHotel, past, selected),
        });
        const d = getSpotPrimaryDate(spot);
        const t = getSpotPrimaryTime(spot);
        marker.bindPopup(
          `<div style="min-width:140px"><strong>${escapeHtml(spot.title)}</strong><div style="font-size:12px;color:#525b68;margin-top:2px">${escapeHtml(spot.location)}${d ? ` · ${escapeHtml(d)}` : ''}${t ? ` ${escapeHtml(t)}` : ''}</div></div>`
        );
        marker.on('click', () => onSelectSpot(spot.id));
        marker.addTo(group);
        markersByIdRef.current.set(spot.id, marker);
      });
    }

    const latLngs = Array.from(markersByIdRef.current.values()).map((m) => m.getLatLng());
    if (latLngs.length === 1) {
      map.setView(latLngs[0], 14, { animate: true });
    } else if (latLngs.length > 1) {
      map.fitBounds(L.latLngBounds(latLngs), { padding: [36, 36], maxZoom: 15 });
    }
  }, [spots, orderedDateSpots, mapScope, selectedSpotId, nowMs, onSelectSpot]);

  // Open popup when selectedSpotId changes
  useEffect(() => {
    if (!selectedSpotId) return;
    const marker = markersByIdRef.current.get(selectedSpotId);
    const map = mapRef.current;
    if (marker && map) {
      map.panTo(marker.getLatLng(), { animate: true });
      marker.openPopup();
    }
  }, [selectedSpotId]);

  return (
    <div className="card travel-map-card">
      <div className="card-header" style={{ marginBottom: '10px' }}>
        <h3 className="card-title" style={{ fontSize: '0.95rem' }}>
          Map ({pinnedSpots.length} pinned)
        </h3>
        <div className="segmented">
          <button
            type="button"
            className={`segmented-btn ${mapScope === 'date' ? 'active' : ''}`}
            onClick={() => onChangeMapScope('date')}
          >
            Selected Date
          </button>
          <button
            type="button"
            className={`segmented-btn ${mapScope === 'all' ? 'active' : ''}`}
            onClick={() => onChangeMapScope('all')}
          >
            All Locations
          </button>
        </div>
      </div>

      <div className="travel-map-wrapper">
        <div ref={containerRef} className="travel-map-container" />
        {pinnedSpots.length === 0 && (
          <div className="travel-map-empty">
            Add coordinates via place search or paste a Google Maps URL on a spot to see pins here.
          </div>
        )}
      </div>

      {mapScope === 'date' && orderedDateSpots.filter((s) => typeof s.lat === 'number').length >= 2 && (
        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '8px' }}>
          Dashed line connects the day&apos;s route starting from your hotel/hostel.
        </div>
      )}
    </div>
  );
};
