import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMapsLibrary,
  useMap,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import { MapPin, RefreshCw } from 'lucide-react';
import { StatusStamp } from './StatusStamp';

export interface CampusVenueMarker {
  id: string;
  courseCode: string;
  title?: string;
  room: string;
  status: string;
  lat: number;
  lng: number;
}

interface CampusLocationMapProps {
  venues?: CampusVenueMarker[];
  focusedVenueId?: string | null;
  studentLocation?: { lat: number; lng: number; accuracyMeters: number | null } | null;
  heightClass?: string;
  title?: string;
}

interface ResolvedPlaceState {
  displayName: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  viewport: google.maps.LatLngBounds | null;
}

const LASU_QUERY = 'Lagos State University, Ojo, Lagos';
const FALLBACK_CENTER = { lat: 6.4671, lng: 3.2007 };

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('QuotaExceeded') ||
    msg.includes('429')
  );
}

const VenuePinMarker: React.FC<{
  venue: CampusVenueMarker;
  isSelected: boolean;
  onSelect: (venue: CampusVenueMarker, anchor: google.maps.marker.AdvancedMarkerElement | null) => void;
}> = ({ venue, isSelected, onSelect }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const isLive = venue.status === 'live';

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: venue.lat, lng: venue.lng }}
      title={`${venue.courseCode} — ${venue.room}`}
      onClick={() => onSelect(venue, marker)}
    >
      <Pin
        background={isLive ? '#2F7A52' : isSelected ? '#B8862E' : '#15181D'}
        borderColor={isLive ? '#1E5236' : '#EEF1F0'}
        glyphColor="#EEF1F0"
        scale={isLive || isSelected ? 1.05 : 0.9}
      />
    </AdvancedMarker>
  );
};

const LasuMapViewport: React.FC<{
  venues: CampusVenueMarker[];
  focusedVenueId?: string | null;
  studentLocation?: { lat: number; lng: number; accuracyMeters: number | null } | null;
  onPlaceResolved: (info: { displayName: string; formattedAddress: string }) => void;
}> = ({ venues, focusedVenueId, studentLocation, onPlaceResolved }) => {
  const placesLib = useMapsLibrary('places');
  const map = useMap('lasu-campus-map');
  const [campusMarkerRef, campusMarker] = useAdvancedMarkerRef();
  const [studentMarkerRef, studentMarker] = useAdvancedMarkerRef();
  const [campusPlace, setCampusPlace] = useState<ResolvedPlaceState | null>(null);
  const [activeInfo, setActiveInfo] = useState<{
    title: string;
    subtitle: string;
    anchor: google.maps.marker.AdvancedMarkerElement | null;
  } | null>(null);
  const inFlightRef = useRef(false);
  const lastFetchedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!placesLib || inFlightRef.current || lastFetchedKeyRef.current === LASU_QUERY) {
      return;
    }

    let cancelled = false;
    inFlightRef.current = true;

    placesLib.Place.searchByText({
      textQuery: LASU_QUERY,
      fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
      region: 'NG',
      language: 'en',
      maxResultCount: 1,
    })
      .then((res) => {
        lastFetchedKeyRef.current = LASU_QUERY;
        inFlightRef.current = false;
        if (cancelled) return;
        const first = res.places?.[0];
        if (!first?.location) return;
        const resolved: ResolvedPlaceState = {
          displayName: first.displayName || 'Lagos State University',
          formattedAddress: first.formattedAddress || 'Ojo, Lagos',
          lat: first.location.lat(),
          lng: first.location.lng(),
          viewport: first.viewport ?? null,
        };
        setCampusPlace(resolved);
        onPlaceResolved({
          displayName: resolved.displayName,
          formattedAddress: resolved.formattedAddress,
        });
      })
      .catch((err: unknown) => {
        lastFetchedKeyRef.current = LASU_QUERY;
        inFlightRef.current = false;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [placesLib, onPlaceResolved]);

  // Center map cleanly onto resolved Place viewport or selected lecture hall
  useEffect(() => {
    if (!map) return;
    if (focusedVenueId) {
      const target = venues.find((v) => v.id === focusedVenueId);
      if (target) {
        map.panTo({ lat: target.lat, lng: target.lng });
        map.setZoom(16);
        return;
      }
    }
    if (campusPlace?.viewport) {
      map.fitBounds(campusPlace.viewport);
    } else if (campusPlace) {
      map.panTo({ lat: campusPlace.lat, lng: campusPlace.lng });
      map.setZoom(15);
    }
  }, [map, campusPlace, focusedVenueId, venues]);

  return (
    <>
      {campusPlace && (
        <AdvancedMarker
          ref={campusMarkerRef}
          position={{ lat: campusPlace.lat, lng: campusPlace.lng }}
          title={campusPlace.displayName}
          onClick={() =>
            setActiveInfo({
              title: campusPlace.displayName,
              subtitle: campusPlace.formattedAddress,
              anchor: campusMarker,
            })
          }
        >
          <Pin background="#15181D" borderColor="#B8862E" glyphColor="#EEF1F0" />
        </AdvancedMarker>
      )}

      {venues.map((v) => (
        <VenuePinMarker
          key={v.id}
          venue={v}
          isSelected={focusedVenueId === v.id}
          onSelect={(selected, anchor) =>
            setActiveInfo({
              title: `${selected.courseCode}${selected.title ? ` — ${selected.title}` : ''}`,
              subtitle: selected.room,
              anchor,
            })
          }
        />
      ))}

      {studentLocation && (
        <AdvancedMarker
          ref={studentMarkerRef}
          position={{ lat: studentLocation.lat, lng: studentLocation.lng }}
          title="Current device location"
          onClick={() =>
            setActiveInfo({
              title: 'Device GPS position',
              subtitle:
                studentLocation.accuracyMeters !== null
                  ? `Accuracy within ${studentLocation.accuracyMeters} m`
                  : 'Active browser geolocation fix',
              anchor: studentMarker,
            })
          }
        >
          <Pin background="#B8862E" borderColor="#15181D" glyphColor="#15181D" scale={0.85} />
        </AdvancedMarker>
      )}

      {activeInfo && activeInfo.anchor && (
        <InfoWindow
          anchor={activeInfo.anchor}
          onCloseClick={() => setActiveInfo(null)}
        >
          <div className="p-1 text-xs max-w-[220px]" style={{ color: '#15181D' }}>
            <p className="font-semibold">{activeInfo.title}</p>
            <p className="mt-0.5 text-[11px] text-[#3A414A]">{activeInfo.subtitle}</p>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const CampusLocationMap: React.FC<CampusLocationMapProps> = ({
  venues = [],
  focusedVenueId = null,
  studentLocation = null,
  heightClass = 'h-[240px] sm:h-[280px]',
  title = 'Campus geofence',
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const [placeHeader, setPlaceHeader] = useState<{
    displayName: string;
    formattedAddress: string;
  } | null>(null);
  const [quotaBlocked, setQuotaBlocked] = useState(false);

  useEffect(() => {
    const onQuota = () => setQuotaBlocked(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const deduplicatedVenues = useMemo(() => {
    const seen = new Set<string>();
    return venues.filter((v) => {
      if (!Number.isFinite(v.lat) || !Number.isFinite(v.lng)) return false;
      const key = `${v.room}:${v.lat.toFixed(4)}:${v.lng.toFixed(4)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [venues]);

  const initialCenter = useMemo(() => {
    const live = deduplicatedVenues.find((v) => v.status === 'live') ?? deduplicatedVenues[0];
    if (live) return { lat: live.lat, lng: live.lng };
    return FALLBACK_CENTER;
  }, [deduplicatedVenues]);

  return (
    <div className="vr-surface">
      <div
        className="px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="w-4 h-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
          <div className="min-w-0">
            <p className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
              {placeHeader?.displayName || title}
            </p>
            {placeHeader?.formattedAddress && (
              <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                {placeHeader.formattedAddress}
              </p>
            )}
          </div>
        </div>
        <StatusStamp
          tone={studentLocation ? 'verified' : 'neutral'}
          label={studentLocation ? 'Location matched' : 'Campus boundary'}
        />
      </div>

      <div className={`relative w-full ${heightClass}`}>
        {!apiKey || quotaBlocked ? (
          <div
            className="w-full h-full flex flex-col items-start justify-center p-4 gap-1.5"
            style={{ backgroundColor: 'var(--bg-surface-alt)' }}
          >
            <StatusStamp tone="amber" label="Map unavailable" />
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {quotaBlocked
                ? 'Google Maps quota was exceeded. Geofence verification continues using coordinate distance checks.'
                : 'Google Maps key is not configured for map rendering.'}
            </p>
          </div>
        ) : (
          <APIProvider apiKey={apiKey} region="NG" language="en">
            <GoogleMap
              id="lasu-campus-map"
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              defaultCenter={initialCenter}
              defaultZoom={15}
              gestureHandling="cooperative"
              disableDefaultUI={false}
              streetViewControl={false}
              mapTypeControl={false}
              style={{ width: '100%', height: '100%' }}
            >
              <LasuMapViewport
                venues={deduplicatedVenues}
                focusedVenueId={focusedVenueId}
                studentLocation={studentLocation}
                onPlaceResolved={setPlaceHeader}
              />
            </GoogleMap>
          </APIProvider>
        )}

        {!placeHeader && apiKey && !quotaBlocked && (
          <div
            className="pointer-events-none absolute top-2 left-2 px-2 py-1 border text-[11px] inline-flex items-center gap-1.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <RefreshCw className="w-3 h-3 animate-spin" />
            Resolving Lagos State University
          </div>
        )}
      </div>

      {deduplicatedVenues.length > 0 && (
        <div
          className="px-3.5 py-2 border-t flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          {deduplicatedVenues.map((v) => (
            <span key={v.id} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                style={{
                  color: v.status === 'live' ? 'var(--status-ok)' : 'var(--text-muted)',
                }}
              >
                {v.status === 'live' ? '●' : '○'}
              </span>
              <span className="font-mono-tabular font-medium">{v.courseCode}</span>
              <span>{v.room}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
