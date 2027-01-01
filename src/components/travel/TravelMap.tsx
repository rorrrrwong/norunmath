import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  CATEGORY_META,
  isDisplayEntryPast,
  type TravelDisplayEntry,
} from '../../lib/travel';

export type MapScope = 'date' | 'all';

interface TravelMapProps {
  entries: TravelDisplayEntry[];
  orderedDateEntries: TravelDisplayEntry[];
  mapScope: MapScope;
  onChangeMapScope: (scope: MapScope) => void;
  selectedEntryKey: string | null;
  onSelectEntry: (entryKey: string) => void;
  nowMs: number;
}

interface StoredMarkerMeta {
  marker: L.Marker;
  label: string;
  color: string;
  isHotel: boolean;
  isPast: boolean;
}

function createPinIcon(
  label: string,
  color: string,
  isHotel: boolean,
  isPast: boolean,
  isSelected: boolean
): L.DivIcon {
  const size = isSelected ? 34 : isHotel ? 30 : 28;
  const opacity = isPast ? 0.5 : 1;
  const ring = isSelected
    ? 'box-shadow:0 0 0 3px rgba(37,99,235,0.45),0 2px 6px rgba(0,0,0,0.3);'
    : 'box-shadow:0 2px 6px rgba(0,0,0,0.28);';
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
  entries,
  orderedDateEntries,
  mapScope,
  onChangeMapScope,
  selectedEntryKey,
  onSelectEntry,
  nowMs,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByKeyRef = useRef<Map<string, StoredMarkerMeta>>(new Map());
  const prevSelectedKeyRef = useRef<string | null>(null);
  const selectedKeyRef = useRef<string | null>(selectedEntryKey);
  selectedKeyRef.current = selectedEntryKey;

  const pinnedEntries = entries.filter(
    (e) => typeof e.displayLat === 'number' && typeof e.displayLng === 'number'
  );

  // Stable key that changes ONLY when scope or pinned coordinates change (NOT on selection or clock tick)
  const boundsKey = useMemo(() => {
    const activeList = mapScope === 'date' ? orderedDateEntries : entries;
    const coords = activeList
      .filter((e) => typeof e.displayLat === 'number' && typeof e.displayLng === 'number')
      .map((e) => `${e.entryKey}:${e.displayLat},${e.displayLng}`)
      .join('|');
    return `${mapScope}::${coords}`;
  }, [mapScope, orderedDateEntries, entries]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [22.3193, 114.1694],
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

  // Re-render markers & polylines (does NOT reset zoom / fitBounds)
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markersByKeyRef.current.clear();

    const activeList = mapScope === 'date' ? orderedDateEntries : entries;
    let stopNum = 0;
    const pinnedSequence: TravelDisplayEntry[] = [];

    activeList.forEach((entry) => {
      if (typeof entry.displayLat !== 'number' || typeof entry.displayLng !== 'number') {
        return;
      }
      const isHotel = entry.sourceSpot.category === 'hotel';
      const label = isHotel ? 'H' : String(++stopNum);
      const meta = CATEGORY_META[entry.sourceSpot.category];
      const past = isDisplayEntryPast(entry, nowMs);
      const selected = selectedKeyRef.current === entry.entryKey;

      pinnedSequence.push(entry);

      const marker = L.marker([entry.displayLat, entry.displayLng], {
        icon: createPinIcon(label, meta.color, isHotel, past, selected),
      });

      const legLabel =
        entry.leg === 'start'
          ? ' [Depart]'
          : entry.leg === 'end'
          ? ' [Arrive]'
          : entry.leg === 'check-in'
          ? ' [Check-in]'
          : entry.leg === 'check-out'
          ? ' [Check-out]'
          : '';
      const timeMeta =
        mapScope === 'date'
          ? entry.displayTime
            ? ` · ${escapeHtml(entry.displayTime)}`
            : ''
          : `${entry.displayDate ? ` · ${escapeHtml(entry.displayDate)}` : ''}${
              entry.displayTime ? ` ${escapeHtml(entry.displayTime)}` : ''
            }`;

      marker.bindPopup(
        `<div style="min-width:140px"><strong>${escapeHtml(
          entry.sourceSpot.title
        )}${legLabel}</strong><div style="font-size:12px;color:#525b68;margin-top:2px">${escapeHtml(
          entry.displayLocation
        )}${timeMeta}</div></div>`
      );
      marker.on('click', () => onSelectEntry(entry.entryKey));
      marker.addTo(group);
      markersByKeyRef.current.set(entry.entryKey, {
        marker,
        label,
        color: meta.color,
        isHotel,
        isPast: past,
      });
    });

    if (mapScope === 'date' && pinnedSequence.length >= 2) {
      for (let i = 0; i < pinnedSequence.length - 1; i++) {
        const a = pinnedSequence[i];
        const b = pinnedSequence[i + 1];
        const isSameTravelLeg =
          a.sourceSpot.category === 'travel' &&
          a.sourceSpot.id === b.sourceSpot.id &&
          a.leg === 'start' &&
          b.leg === 'end';

        L.polyline(
          [
            [a.displayLat!, a.displayLng!],
            [b.displayLat!, b.displayLng!],
          ],
          isSameTravelLeg
            ? {
                color: '#1d4ed8',
                weight: 3.5,
                opacity: 0.9,
              }
            : {
                color: '#2563eb',
                weight: 2.2,
                opacity: 0.65,
                dashArray: '6, 8',
              }
        ).addTo(group);
      }
    }

    if (mapScope === 'all') {
      const startById = new Map<string, TravelDisplayEntry>();
      for (const e of pinnedSequence) {
        if (e.hasBothLegs && e.leg === 'start') {
          startById.set(e.sourceSpot.id, e);
        }
      }
      for (const e of pinnedSequence) {
        if (e.hasBothLegs && e.leg === 'end') {
          const st = startById.get(e.sourceSpot.id);
          if (st) {
            L.polyline(
              [
                [st.displayLat!, st.displayLng!],
                [e.displayLat!, e.displayLng!],
              ],
              { color: '#1d4ed8', weight: 3.5, opacity: 0.85 }
            ).addTo(group);
          }
        }
      }
    }
  }, [entries, orderedDateEntries, mapScope, nowMs, onSelectEntry]);

  // Fit bounds ONLY when scope or the set of pinned coordinates changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const latLngs = Array.from(markersByKeyRef.current.values()).map((m) =>
      m.marker.getLatLng()
    );
    if (latLngs.length === 1) {
      map.setView(latLngs[0], 14, { animate: true });
    } else if (latLngs.length > 1) {
      map.fitBounds(L.latLngBounds(latLngs), { padding: [36, 36], maxZoom: 15 });
    }
  }, [boundsKey]);

  // Highlight selected pin & pan to it while PRESERVING current zoom level
  useEffect(() => {
    const map = mapRef.current;
    const prevKey = prevSelectedKeyRef.current;
    if (prevKey && prevKey !== selectedEntryKey) {
      const prevMeta = markersByKeyRef.current.get(prevKey);
      if (prevMeta) {
        prevMeta.marker.setIcon(
          createPinIcon(prevMeta.label, prevMeta.color, prevMeta.isHotel, prevMeta.isPast, false)
        );
      }
    }

    if (selectedEntryKey) {
      const nextMeta = markersByKeyRef.current.get(selectedEntryKey);
      if (nextMeta && map) {
        nextMeta.marker.setIcon(
          createPinIcon(nextMeta.label, nextMeta.color, nextMeta.isHotel, nextMeta.isPast, true)
        );
        map.panTo(nextMeta.marker.getLatLng(), { animate: true });
        nextMeta.marker.openPopup();
      }
    }

    prevSelectedKeyRef.current = selectedEntryKey;
  }, [selectedEntryKey]);

  return (
    <div className="card travel-map-card">
      <div className="card-header" style={{ marginBottom: '10px' }}>
        <h3 className="card-title" style={{ fontSize: '0.95rem' }}>
          Map ({pinnedEntries.length} pinned)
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
        {pinnedEntries.length === 0 && (
          <div className="travel-map-empty">
            Add coordinates via place search or paste a Google Maps URL on a plan to see pins here.
          </div>
        )}
      </div>

      {mapScope === 'date' &&
        orderedDateEntries.filter((s) => typeof s.displayLat === 'number').length >= 2 && (
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '8px' }}>
            Solid line marks a Travel leg (Depart → Arrive); dashed line connects other stops.
          </div>
        )}
    </div>
  );
};
