/**
 * ALETHEVIS — Terrain Profile instrument (the default workspace view).
 *
 * Simplified, map-first UX: the map stage owns ≥70% of the workspace and the
 * flow is three plain-language steps —
 *   1 Pick your points  (draw on the map by default; type coordinates instead)
 *   2 Check the line    (undo / clear, live point count and length)
 *   3 Read the profile  (plain-language sentence above the technical tables)
 *
 * Input paths, all client-side and all preserved:
 *   - draw on the map (click vertices or drag a freehand trace);
 *   - two points A → B (map clicks, or typed coordinates);
 *   - an uploaded CSV / TXT / TSV / XLSX table (distance+elevation or lat/lon+elevation).
 *
 * Elevations come from the configured elevation endpoint chain (Alethevis edge
 * worker first, then Open-Meteo; batched, cached, retried) with an explicit,
 * designed failure state that keeps uploaded data usable. Every rendered number
 * goes through `src/math/format`; heavy libraries are never imported here.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import type { LatLon, TerrainResult, TerrainSample } from '../../math/types';
import {
  TERRAIN_THRESHOLDS,
  buildProfileFromPath,
  computeTerrainProfile,
  fmtLength,
  fmtNumber,
  fmtSigned,
  geodesicInverse,
  geodesicPath,
  geodesicPolylinePath,
  ingestTerrainRows,
  parseDMS,
  parseDelimitedText,
  parseSpreadsheet,
} from '../../math';
import { buildVerification, exportCSV, exportFilename, exportJSON, exportPDF, timestamp } from '../../exports';
import type { PdfReportSpec } from '../../exports/types';
import {
  Badge,
  DataTable,
  EmptyState,
  Field,
  Notice,
  Panel,
  Readout,
  ReadoutGrid,
  Segmented,
  Toolbar,
} from '../components/ui';
import type { BadgeTone, DataTableColumn } from '../components/ui';
import { MapCanvas } from './MapCanvas';
import type { MapCanvasApi, MapMarker } from './MapCanvas';
import { MAP_DEFAULT_VIEW } from './basemap';
import { ProfileChart } from './ProfileChart';
/* The elevation engine (DEM sampler + JSON fallback chain) is loaded on first
   use — it is only needed once the reader actually asks for a profile, so it
   stays out of the first-load bundle. */
import {
  IconDownload,
  IconFile,
  IconRefresh,
  IconRoute,
  IconTerrain,
  IconTrash,
  IconUpload,
} from './icons';
import {
  cx,
  errorMessage,
  fillMissingElevations,
  formatFileSize,
  isAbortError,
  readFileAsArrayBuffer,
  readFileAsText,
} from './utils';

type InputMode = 'draw' | 'points' | 'upload';
type Smoothing = 'off' | 'light' | 'medium';
type Phase = 'idle' | 'fetching' | 'ready' | 'error';
type ExportKind = 'csv' | 'json' | 'pdf';

interface UploadedFile {
  name: string;
  size: number;
  rows: number;
}

interface StationRow {
  key: string;
  station: string;
  chainage: string;
  elevation: string;
  delta: string;
  slopePct: string;
  slopeDeg: string;
  bearing: string;
  latitude: string;
  longitude: string;
}

const DEFAULT_CENTER: LatLon = MAP_DEFAULT_VIEW.center;
const DEFAULT_ZOOM = MAP_DEFAULT_VIEW.zoom;
const SAMPLE_MIN = 20;
const SAMPLE_MAX = 200;
const DEFAULT_SAMPLES = 64;
const TABLE_ROW_LIMIT = 250;
/** Stable empty array so the chart's reset effect does not fire on idle renders. */
const EMPTY_SAMPLES: TerrainSample[] = [];

const inputModes: ReadonlyArray<{ value: InputMode; label: string }> = [
  { value: 'draw', label: 'Draw on map' },
  { value: 'points', label: 'Two points' },
  { value: 'upload', label: 'Upload a table' },
];

const inputHints: Readonly<Record<InputMode, string>> = {
  draw: 'Click the map to place points. Turn on freehand tracing in Advanced options to drag a line instead.',
  points: 'Click point A, then point B on the map. The profile follows the straight line between them.',
  upload: 'Have a spreadsheet already? Drop a CSV, TXT or XLSX table with distance and elevation columns.',
};

const smoothingOptions: ReadonlyArray<{ value: Smoothing; label: string }> = [
  { value: 'off', label: 'Off' },
  { value: 'light', label: 'Light' },
  { value: 'medium', label: 'Medium' },
];

function categoryTone(category: TerrainResult['category']): BadgeTone {
  switch (category) {
    case 'Flat':
    case 'Gentle':
      return 'client';
    case 'Rolling':
      return 'default';
    case 'Hilly':
    case 'Steep':
      return 'beta';
    default:
      return 'default';
  }
}

function normalizedBearing(azimuth: number): number {
  return ((azimuth % 360) + 360) % 360;
}

function parseCoordinate(value: string, limit: number): number | null {
  const parsed = parseDMS(value.trim());
  if (parsed === null || !Number.isFinite(parsed) || Math.abs(parsed) > limit) return null;
  return parsed;
}

function parseVertexLines(text: string): LatLon[] {
  const points: LatLon[] = [];
  const lines = text.split(/\r?\n/);
  const errors: number[] = [];
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const parts = trimmed.split(/[,\s;]+/).filter(Boolean);
    if (parts.length < 2) {
      errors.push(index + 1);
      return;
    }
    const lat = parseCoordinate(parts[0], 90);
    const lon = parseCoordinate(parts[1], 180);
    if (lat === null || lon === null) {
      errors.push(index + 1);
      return;
    }
    points.push({ lat, lon });
  });
  if (errors.length > 0) {
    throw new Error(`Could not read coordinates on line ${errors.slice(0, 4).join(', ')}.`);
  }
  if (points.length < 2) {
    throw new Error('Paste at least two vertices, one “lat, lon” pair per line.');
  }
  return points;
}

/** Plain-language headline shown above every technical table. */
function terrainSentence(profile: TerrainResult): string {
  const km = profile.distance / 1000;
  const kmText = `${fmtNumber(km, km >= 10 ? 1 : 2)} km`;
  const climb = profile.gain;
  const drop = profile.descent;
  if (climb < 1 && drop < 1) {
    return `Almost flat over ${kmText} — the whole line only moves ${fmtNumber(profile.range, 0)} m up or down.`;
  }
  const uphill = climb >= drop;
  const amount = uphill ? climb : drop;
  const perKm = km > 0 ? amount / km : 0;
  return `${uphill ? 'Uphill' : 'Downhill'} ${fmtNumber(amount, 0)} m over ${kmText} — average slope ${fmtNumber(perKm, 1)} m/km.`;
}

export default function TerrainTool() {
  /* ---------------------------------------------------------------- input */
  const [inputMode, setInputMode] = useState<InputMode>('draw');
  const [start, setStart] = useState<LatLon | null>(null);
  const [end, setEnd] = useState<LatLon | null>(null);
  const [drawPath, setDrawPath] = useState<LatLon[]>([]);
  const [freehand, setFreehand] = useState(false);
  const [typedText, setTypedText] = useState('');
  const [typedError, setTypedError] = useState<string | null>(null);

  /* ------------------------------------------------------------- sampling */
  const [sampleCount, setSampleCount] = useState(DEFAULT_SAMPLES);
  const [sampleInput, setSampleInput] = useState(String(DEFAULT_SAMPLES));
  const [smoothing, setSmoothing] = useState<Smoothing>('off');

  /* --------------------------------------------------------------- upload */
  const [uploaded, setUploaded] = useState<UploadedFile | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  /* -------------------------------------------------------------- results */
  const [rawSamples, setRawSamples] = useState<TerrainSample[] | null>(null);
  const [positions, setPositions] = useState<LatLon[]>([]);
  const [sourceLabel, setSourceLabel] = useState('No profile yet');
  const [phase, setPhase] = useState<Phase>('idle');
  const [fetchProgress, setFetchProgress] = useState<{ completed: number; total: number } | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState('');
  const [mapError, setMapError] = useState<string | null>(null);
  const [elevationSource, setElevationSource] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  /** Focus mode: the map pane is lifted over the page so it owns the screen. */
  const [mapExpanded, setMapExpanded] = useState(false);

  useEffect(() => {
    if (!mapExpanded) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setMapExpanded(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [mapExpanded]);

  const fitRef = useRef<((points: ReadonlyArray<LatLon>) => void) | null>(null);
  const [mapApiReady, setMapApiReady] = useState(false);
  const lastFitKeyRef = useRef('');
  const fileInputId = useId();
  const samplesInputId = useId();
  const typedId = useId();

  const smoothingWindow = smoothing === 'off' ? 0 : smoothing === 'light' ? 3 : 5;

  const profile = useMemo<TerrainResult | null>(
    () => (rawSamples ? computeTerrainProfile(rawSamples, { smoothingWindow }) : null),
    [rawSamples, smoothingWindow],
  );

  /* -------------------------------------------------------- path building */
  const mapPath = useMemo<{ points: LatLon[]; label: string } | null>(() => {
    if (inputMode === 'points') {
      if (!start || !end) return null;
      return { points: geodesicPath(start, end, sampleCount), label: 'Two points A → B' };
    }
    if (inputMode === 'draw') {
      if (drawPath.length < 2) return null;
      const sampled = geodesicPolylinePath(drawPath, sampleCount);
      return { points: sampled.points, label: `Drawn line · ${fmtNumber(drawPath.length, 0)} points` };
    }
    return null;
  }, [inputMode, start, end, drawPath, sampleCount]);

  const resetResults = useCallback(() => {
    setRawSamples(null);
    setPositions([]);
    setPhase('idle');
    setFetchProgress(null);
    setFetchError(null);
    setWarnings([]);
    setSourceLabel('No profile yet');
  }, []);

  /**
   * Prefill a known long line so a first-time visitor sees a real profile with
   * one click instead of having to invent coordinates. Nairobi → Naivasha runs
   * down the Rift Valley shoulder: it climbs, drops and climbs again, which shows
   * off every metric the panel reports.
   */
  const loadExample = () => {
    const points = [
      { lat: -1.2921, lon: 36.8219 },
      { lat: -0.7167, lon: 36.431 },
    ];
    setInputMode('points');
    setStart(points[0]);
    setEnd(points[1]);
    setTypedText('-1.2921, 36.8219\n-0.7167, 36.4310');
    setTypedError(null);
    setStatusMessage('Example loaded: Nairobi → Naivasha, about 90 km. Edit it or draw your own line.');
  };

  /* ----------------------------------------------------- elevation fetch */
  useEffect(() => {
    if (inputMode === 'upload') return;
    if (!mapPath) {
      resetResults();
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const pathPoints = mapPath.points;

    setPhase('fetching');
    setFetchError(null);
    setWarnings([]);
    setRawSamples(null);
    setFetchProgress({ completed: 0, total: pathPoints.length });
    setPositions(pathPoints);
    setSourceLabel(mapPath.label);

    // Debounce: adding vertices one click at a time must not fire one elevation
    // request per click. Rapid edits collapse into a single lookup.
    let fetchTimer = 0;

    const run = () => {
      void (async () => {
        try {
          const { fetchTerrainElevations } = await import('./elevation');
          const result = await fetchTerrainElevations(pathPoints, {
            signal: controller.signal,
            onProgress: (progress) => {
              if (!cancelled) setFetchProgress({ completed: progress.completed, total: progress.total });
            },
          });
          if (cancelled) return;

          const { values, filled } = fillMissingElevations(result.elevations);
          const samples = buildProfileFromPath(pathPoints, values);
          const finalSample = samples[samples.length - 1];
          const nextWarnings: string[] = [...result.warnings];
          if (filled > 0) {
            nextWarnings.push(
              `${fmtNumber(filled, 0)} of ${fmtNumber(pathPoints.length, 0)} sample elevations were unavailable and have been interpolated between neighbouring stations.`,
            );
          }
          if (cancelled) return;

          setRawSamples(samples);
          setWarnings(nextWarnings);
          setPhase('ready');
          const elevationLabel = result.label;
          setElevationSource(elevationLabel);
          setStatusMessage(
            `Profile ready: ${fmtNumber(samples.length, 0)} stations over ${fmtLength(finalSample?.distance ?? 0, 'km')} · elevations via ${elevationLabel}.`,
          );
        } catch (error) {
          if (cancelled || isAbortError(error)) return;
          setRawSamples(null);
          setPhase('error');
          setElevationSource(null);
          setFetchError(errorMessage(error));
          setStatusMessage('Elevation lookup failed. Uploaded data and typed coordinates are still available.');
        }
      })();
    };

    fetchTimer = window.setTimeout(run, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(fetchTimer);
      controller.abort();
    };
    // `smoothingWindow` intentionally excluded: it recomputes from raw samples.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapPath, inputMode, retryToken, resetResults]);

  /* --------------------------------------------------------- map markers */
  const markers = useMemo<MapMarker[]>(() => {
    if (inputMode === 'points') {
      const list: MapMarker[] = [];
      if (start) list.push({ lat: start.lat, lon: start.lon, kind: 'start', label: 'A' });
      if (end) list.push({ lat: end.lat, lon: end.lon, kind: 'end', label: 'B' });
      return list;
    }
    if (inputMode === 'draw') {
      return drawPath.map((point, index) => ({
        lat: point.lat,
        lon: point.lon,
        kind: 'vertex',
        label:
          drawPath.length > 1 && index === 0
            ? 'A'
            : drawPath.length > 1 && index === drawPath.length - 1
              ? 'B'
              : undefined,
      }));
    }
    if (positions.length > 1) {
      return [
        { ...positions[0], kind: 'start', label: 'A' },
        { ...positions[positions.length - 1], kind: 'end', label: 'B' },
      ];
    }
    return [];
  }, [inputMode, start, end, drawPath, positions]);

  const mapLine = useMemo<ReadonlyArray<LatLon> | undefined>(() => {
    if (inputMode === 'upload') return positions.length > 1 ? positions : undefined;
    return mapPath && mapPath.points.length > 1 ? mapPath.points : undefined;
  }, [inputMode, positions, mapPath]);

  /** Ground length of the line as drawn / picked (before elevation sampling). */
  const lineLength = useMemo<number | null>(() => {
    if (inputMode === 'points') {
      return start && end ? geodesicInverse(start, end).distance : null;
    }
    if (inputMode === 'draw' && drawPath.length >= 2) {
      let total = 0;
      for (let index = 1; index < drawPath.length; index += 1) {
        total += geodesicInverse(drawPath[index - 1], drawPath[index]).distance;
      }
      return total;
    }
    return null;
  }, [inputMode, start, end, drawPath]);

  const pointCount =
    inputMode === 'points'
      ? (start ? 1 : 0) + (end ? 1 : 0)
      : inputMode === 'draw'
        ? drawPath.length
        : (uploaded?.rows ?? rawSamples?.length ?? 0);

  /** Length shown in step 2: the drawn/picked line, or the uploaded profile. */
  const shownLength =
    inputMode === 'upload' ? (profile?.distance ?? null) : lineLength;

  /* --------------------------------------------------- fit view on changes */
  useEffect(() => {
    if (inputMode !== 'points' || !start || !end) return;
    const key = `${start.lat.toFixed(6)},${start.lon.toFixed(6)}|${end.lat.toFixed(6)},${end.lon.toFixed(6)}`;
    if (key === lastFitKeyRef.current) return;
    lastFitKeyRef.current = key;
    fitRef.current?.([start, end]);
  }, [mapApiReady, inputMode, start, end]);

  /* ------------------------------------------------------- map callbacks */
  const handleMapClick = useCallback(
    (point: LatLon) => {
      if (inputMode === 'points') {
        if (!start || (start && end)) {
          setStart(point);
          setEnd(null);
          setStatusMessage('Point A set. Click the map again to set point B.');
          return;
        }
        // A second click on the same spot produces a zero-length line; ignore it.
        if (geodesicInverse(start, point).distance < 2) {
          setStatusMessage('Point B is on top of point A — click further along the line.');
          return;
        }
        setEnd(point);
        setStatusMessage('Point B set — reading the elevations along the line.');
        return;
      }
      if (inputMode === 'draw') {
        const previous = drawPath[drawPath.length - 1];
        if (previous && geodesicInverse(previous, point).distance < 2) {
          setStatusMessage('Point ignored — too close to the previous point.');
          return;
        }
        setDrawPath((current) => [...current, point]);
        setStatusMessage(`Point ${fmtNumber(drawPath.length + 1, 0)} added.`);
      }
    },
    [inputMode, start, end, drawPath],
  );

  const handleStrokeDrawn = useCallback((points: LatLon[]) => {
    setDrawPath(points);
    setStatusMessage(`Traced line captured with ${fmtNumber(points.length, 0)} points.`);
    fitRef.current?.(points);
  }, []);

  const handleMapError = useCallback((message: string) => {
    setMapError(message);
  }, []);

  const handleMapReady = useCallback((api: MapCanvasApi) => {
    fitRef.current = api.fit;
    setMapApiReady(true);
  }, []);

  /* -------------------------------------------------------- mode changes */
  const switchInputMode = (mode: InputMode) => {
    if (mode === inputMode) return;
    setInputMode(mode);
    resetResults();
    setStatusMessage('');
    lastFitKeyRef.current = '';
    if (mode !== 'upload') setUploadError(null);
  };

  const clearAll = () => {
    setStart(null);
    setEnd(null);
    setDrawPath([]);
    setUploaded(null);
    setTypedText('');
    setTypedError(null);
    setUploadError(null);
    setMapError(null);
    resetResults();
    lastFitKeyRef.current = '';
    setStatusMessage('Cleared.');
  };

  const undoLast = () => {
    if (inputMode === 'points') {
      if (end) setEnd(null);
      else setStart(null);
      setStatusMessage('Removed the last point.');
    } else if (inputMode === 'draw') {
      setDrawPath((previous) => previous.slice(0, -1));
      setStatusMessage('Removed the last point.');
    } else {
      setUploaded(null);
      resetResults();
      setStatusMessage('Uploaded file removed.');
    }
    lastFitKeyRef.current = '';
  };

  /** Swap the ends of the line (or reverse a drawn route). */
  const reverseLine = () => {
    if (inputMode === 'points') {
      if (!start || !end) return;
      setStart(end);
      setEnd(start);
      setStatusMessage('Swapped A and B; the profile now runs B → A.');
    } else if (inputMode === 'draw') {
      if (drawPath.length < 2) return;
      setDrawPath((previous) => [...previous].reverse());
      setStatusMessage('Line reversed.');
    }
    lastFitKeyRef.current = '';
  };

  /** Frame the active line on the map (useful after panning away from it). */
  const fitToLine = () => {
    const points =
      inputMode === 'points'
        ? [start, end].filter((point): point is LatLon => Boolean(point))
        : inputMode === 'draw'
          ? drawPath
          : positions;
    if (points.length === 0) return;
    fitRef.current?.(points);
    setStatusMessage('Map framed to the line.');
  };

  /* ------------------------------------------------------ typed coordinates */
  const applyTypedCoordinates = () => {
    try {
      const points = parseVertexLines(typedText);
      setTypedError(null);
      if (points.length === 2) {
        setInputMode('points');
        setStart(points[0]);
        setEnd(points[1]);
        setStatusMessage('Two typed points loaded as A → B.');
      } else {
        setInputMode('draw');
        setDrawPath(points);
        setStatusMessage(`Typed line loaded with ${fmtNumber(points.length, 0)} points.`);
      }
      resetResults();
      fitRef.current?.(points);
    } catch (error) {
      setTypedError(errorMessage(error));
    }
  };

  /* ---------------------------------------------------------- sample count */
  // The count is committed on blur/Enter rather than on every keystroke: each
  // change refetches elevations, and typing "64" would otherwise look up 20
  // stations and then 64.
  const commitSampleCount = () => {
    const parsed = Number.parseInt(sampleInput, 10);
    const next = Number.isFinite(parsed)
      ? Math.min(SAMPLE_MAX, Math.max(SAMPLE_MIN, parsed))
      : sampleCount;
    setSampleInput(String(next));
    if (next !== sampleCount) setSampleCount(next);
  };

  /* ---------------------------------------------------------------- upload */
  const ingestFile = async (file: File) => {
    setUploadBusy(true);
    setUploadError(null);
    setFetchError(null);
    try {
      const lower = file.name.toLowerCase();
      const data =
        lower.endsWith('.xlsx') || lower.endsWith('.xls')
          ? await parseSpreadsheet(await readFileAsArrayBuffer(file))
          : parseDelimitedText(await readFileAsText(file));
      const ingest = ingestTerrainRows(data);
      if (ingest.samples.length < 2) {
        throw new Error('The file needs at least two rows containing elevation values.');
      }
      setInputMode('upload');
      setRawSamples(ingest.samples);
      setPositions(ingest.trace);
      setUploaded({ name: file.name, size: file.size, rows: ingest.samples.length });
      setSourceLabel(`${file.name} · ${ingest.source === 'lat/lon+elevation' ? 'lat/lon + elevation' : 'distance + elevation'}`);
      setWarnings(ingest.warnings);
      setPhase('ready');
      setFetchProgress(null);
      setStatusMessage(`Loaded ${fmtNumber(ingest.samples.length, 0)} stations from ${file.name}.`);
      if (ingest.trace.length > 1) fitRef.current?.(ingest.trace);
    } catch (error) {
      setUploaded(null);
      setUploadError(errorMessage(error));
      setPhase('idle');
      setStatusMessage('Could not read the uploaded file.');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void ingestFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void ingestFile(file);
  };

  /* --------------------------------------------------------------- export */
  const stationRows = useMemo<StationRow[]>(() => {
    if (!profile) return [];
    const { samples, segments } = profile;
    const useSegments = segments.length === samples.length - 1;
    return samples.map((sample, index) => {
      const previous = index > 0 ? samples[index - 1] : null;
      const segment = useSegments && index > 0 ? segments[index - 1] : null;
      const run = previous ? sample.distance - previous.distance : 0;
      const rise = previous ? sample.elevation - previous.elevation : 0;
      const localPct = run !== 0 ? (rise / run) * 100 : 0;
      const slopePct = segment ? segment.slopePct : localPct;
      const slopeDeg = segment ? segment.slopeDeg : Math.atan(localPct / 100) * (180 / Math.PI);
      const bearing =
        previous && positions.length === samples.length
          ? normalizedBearing(geodesicInverse(positions[index - 1], positions[index]).azi1)
          : null;
      return {
        key: `station-${index}`,
        station: String(index + 1).padStart(3, '0'),
        chainage: fmtNumber(sample.distance / 1000, 2),
        elevation: fmtNumber(sample.elevation, 1),
        delta: previous ? fmtSigned(sample.distance - previous.distance, 1) : '—',
        slopePct: index === 0 ? '—' : fmtSigned(slopePct, 1),
        slopeDeg: index === 0 ? '—' : fmtNumber(slopeDeg, 1),
        bearing: bearing === null ? '—' : fmtNumber(bearing, 1),
        latitude: sample.lat !== undefined ? fmtNumber(sample.lat, 6) : '—',
        longitude: sample.lon !== undefined ? fmtNumber(sample.lon, 6) : '—',
      };
    });
  }, [profile, positions]);

  const tableRows = useMemo(() => stationRows.slice(0, TABLE_ROW_LIMIT), [stationRows]);

  const stationColumns = useMemo<ReadonlyArray<DataTableColumn<StationRow>>>(
    () => [
      { key: 'station', label: 'Station', align: 'left' },
      { key: 'chainage', label: 'Chainage', unit: 'km' },
      { key: 'elevation', label: 'Elevation', unit: 'm' },
      { key: 'delta', label: 'Δs', unit: 'm' },
      { key: 'slopePct', label: 'Slope', unit: '%' },
      { key: 'slopeDeg', label: 'Slope', unit: '°' },
      { key: 'bearing', label: 'Bearing', unit: '°' },
      { key: 'latitude', label: 'Latitude', unit: '°' },
      { key: 'longitude', label: 'Longitude', unit: '°' },
    ],
    [],
  );

  const exportParameters = (): Array<{ label: string; value: string | number }> => {
    if (!profile) return [];
    return [
      { label: 'Source', value: sourceLabel },
      { label: 'Stations', value: profile.samples.length },
      { label: 'Sampling', value: inputMode === 'upload' ? 'Uploaded table' : `${fmtNumber(sampleCount, 0)} stations` },
      { label: 'Smoothing', value: smoothing === 'off' ? 'None' : `${smoothingWindow}-sample moving average` },
      { label: 'Datum', value: 'WGS 84' },
    ];
  };

  const profileMetrics = (): Array<{ label: string; value: string }> => {
    if (!profile) return [];
    return [
      { label: 'Distance', value: fmtLength(profile.distance, 'km') },
      { label: 'Elevation gain', value: `${fmtNumber(profile.gain, 1)} m` },
      { label: 'Descent', value: `${fmtNumber(profile.descent, 1)} m` },
      { label: 'Net change', value: `${fmtSigned(profile.net, 1)} m` },
      { label: 'Minimum', value: `${fmtNumber(profile.min, 1)} m` },
      { label: 'Maximum', value: `${fmtNumber(profile.max, 1)} m` },
      { label: 'Range', value: `${fmtNumber(profile.range, 1)} m` },
      { label: 'Mean elevation', value: `${fmtNumber(profile.meanElevation, 1)} m` },
      { label: 'Average grade', value: `${fmtNumber(profile.avgSlopePct, 1)} %` },
      { label: 'Maximum grade', value: `${fmtNumber(profile.maxSlopePct, 1)} % / ${fmtNumber(profile.maxSlopeDeg, 1)}°` },
      { label: 'Terrain category', value: profile.category },
    ];
  };

  /**
   * Raw numeric results for the JSON verification artefact. Formats are only
   * added under `formatted` so the verification document stays machine-checkable
   * under `alethevis.report/v1`.
   */
  const rawProfileResults = () => {
    if (!profile) return null;
    const { samples, segments } = profile;
    const useSegments = segments.length === samples.length - 1;
    return {
      distanceM: profile.distance,
      gainM: profile.gain,
      descentM: profile.descent,
      netM: profile.net,
      minElevationM: profile.min,
      maxElevationM: profile.max,
      rangeM: profile.range,
      meanElevationM: profile.meanElevation,
      startElevationM: profile.startElevation,
      endElevationM: profile.endElevation,
      avgGradePct: profile.avgSlopePct,
      maxGradePct: profile.maxSlopePct,
      maxGradeDeg: profile.maxSlopeDeg,
      maxGradeAtM: profile.maxSlopeAt,
      category: profile.category,
      stationCount: samples.length,
      stations: samples.map((sample, index) => {
        const previous = index > 0 ? samples[index - 1] : null;
        const segment = useSegments && index > 0 ? segments[index - 1] : null;
        const bearing =
          previous && positions.length === samples.length
            ? normalizedBearing(geodesicInverse(positions[index - 1], positions[index]).azi1)
            : null;
        return {
          station: index + 1,
          chainageM: sample.distance,
          elevationM: sample.elevation,
          deltaDistanceM: previous ? sample.distance - previous.distance : null,
          slopePct: segment ? segment.slopePct : null,
          slopeDeg: segment ? segment.slopeDeg : null,
          bearingDeg: bearing,
          lat: sample.lat ?? null,
          lon: sample.lon ?? null,
        };
      }),
      trace: positions.map((point) => ({ lat: point.lat, lon: point.lon })),
    };
  };

  const runExport = async (kind: ExportKind) => {
    if (!profile) return;
    setExporting(kind);
    setExportError(null);
    // The report states where the heights came from, so an uploaded table is
    // never described as a live elevation-service lookup.
    const methodStatement =
      inputMode === 'upload'
        ? 'Chainage and elevation read from the uploaded table; WGS 84 geodesic distances where coordinates were supplied'
        : 'WGS 84 geodesic line sampling; elevations from the Alethevis edge / Open-Meteo chain';
    try {
      const slug = 'terrain-profile';
      if (kind === 'csv') {
        const columns = [
          { key: 'station', label: 'Station' },
          { key: 'chainage', label: 'Chainage', unit: 'km' },
          { key: 'elevation', label: 'Elevation', unit: 'm' },
          { key: 'delta', label: 'Delta s', unit: 'm' },
          { key: 'slopePct', label: 'Slope', unit: '%' },
          { key: 'slopeDeg', label: 'Slope', unit: 'deg' },
          { key: 'bearing', label: 'Bearing', unit: 'deg' },
          { key: 'latitude', label: 'Latitude', unit: 'deg' },
          { key: 'longitude', label: 'Longitude', unit: 'deg' },
        ];
        exportCSV(
          exportFilename(slug, 'csv'),
          columns,
          stationRows.map((row) => ({
            station: row.station,
            chainage: row.chainage,
            elevation: row.elevation,
            delta: row.delta,
            slopePct: row.slopePct,
            slopeDeg: row.slopeDeg,
            bearing: row.bearing,
            latitude: row.latitude,
            longitude: row.longitude,
          })),
          [
            'Alethevis — Terrain Profile',
            `Source: ${sourceLabel}`,
            `Generated: ${timestamp()}`,
            `Method: ${methodStatement}`,
          ],
        );
      } else if (kind === 'json') {
        exportJSON(
          exportFilename(slug, 'json'),
          buildVerification(
            {
              tool: 'Terrain Profile',
              title: 'Terrain elevation profile',
              method: methodStatement,
              parameters: Object.fromEntries(exportParameters().map((entry) => [entry.label, entry.value])),
              notes: warnings,
            },
            {
              ...(rawProfileResults() ?? {}),
              formattedMetrics: profileMetrics(),
            },
          ),
        );
      } else {
        const spec: PdfReportSpec = {
          meta: {
            tool: 'Terrain Profile',
            title: 'Terrain elevation profile',
            subtitle: sourceLabel,
            parameters: exportParameters(),
            notes: [
              'Elevations are sourced from the configured elevation services and are indicative, not survey-grade.',
              ...warnings,
            ],
          },
          sections: [
            { kind: 'kv', heading: 'Profile metrics', rows: profileMetrics() },
            {
              kind: 'table',
              heading: 'Station table',
              columns: [
                { label: 'Station', align: 'left' },
                { label: 'Chainage', unit: 'km', align: 'right' },
                { label: 'Elevation', unit: 'm', align: 'right' },
                { label: 'Delta s', unit: 'm', align: 'right' },
                { label: 'Slope', unit: '%', align: 'right' },
                { label: 'Slope', unit: 'deg', align: 'right' },
                { label: 'Bearing', unit: 'deg', align: 'right' },
              ],
              rows: stationRows.map((row) => [
                row.station,
                row.chainage,
                row.elevation,
                row.delta,
                row.slopePct,
                row.slopeDeg,
                row.bearing,
              ]),
              footnote: `${fmtNumber(stationRows.length, 0)} stations · WGS 84`,
            },
            {
              kind: 'notes',
              heading: 'Method',
              lines: [
                'Distance is measured along the WGS 84 geodesic using the Karney inverse solution.',
                'Elevation gain and descent are accumulated over the sampled profile.',
                'Slope is expressed as percent grade and degrees; negative values indicate descent.',
              ],
            },
          ],
        };
        await exportPDF(spec);
      }
      setStatusMessage(`Exported ${kind.toUpperCase()} file.`);
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting(null);
    }
  };

  /* --------------------------------------------------------------- render */
  const hasInput =
    inputMode === 'points' ? Boolean(start || end) : inputMode === 'draw' ? drawPath.length > 0 : Boolean(uploaded);

  /** Whether a line exists that the map can be framed around. */
  const canFit =
    inputMode === 'points'
      ? Boolean(start && end)
      : inputMode === 'draw'
        ? drawPath.length > 1
        : positions.length > 1;

  const mapTitle =
    inputMode === 'points'
      ? 'Pick two points'
      : inputMode === 'upload'
        ? positions.length > 1
          ? 'Uploaded trace'
          : 'Uploaded table'
        : 'Draw your line';

  const mapMeta =
    inputMode === 'points'
      ? start && end
        ? `A → B · ${fmtLength(geodesicInverse(start, end).distance, 'km')}`
        : start
          ? 'Point A set · click B'
          : 'Click A, then B'
      : inputMode === 'upload'
        ? uploaded
          ? `${fmtNumber(uploaded.rows, 0)} rows`
          : 'No trace yet'
        : lineLength !== null
          ? `${fmtNumber(drawPath.length, 0)} points · ${fmtLength(lineLength, 'km')}`
          : 'Click or drag on the map';

  const mapHint =
    inputMode === 'points' ? (
      <>
        <strong>{start && end ? 'Line set.' : start ? 'Now click point B.' : 'Click point A, then point B.'}</strong>{' '}
        Zoom in to see plots and boundaries; the profile samples elevations along the line.
      </>
    ) : inputMode === 'upload' ? (
      positions.length > 1 ? (
        <>
          <strong>Trace from a file.</strong> The map previews the uploaded trace; the profile comes from the
          elevation column in your table.
        </>
      ) : (
        <>
          <strong>Profile loaded from a table.</strong> This table has no coordinates, so the line cannot be
          drawn on the map — read the profile in the chart and station table below.
        </>
      )
    ) : (
      <>
        <strong>{freehand ? 'Drag to trace a line.' : 'Click to place points.'}</strong> Zoom in to see
        plots and boundaries. {freehand ? 'Release to finish the line.' : 'Turn on freehand tracing in Advanced options to drag a line instead.'}
      </>
    );

  const stepStatus = phase === 'fetching' ? 'Reading elevations…' : profile ? 'Profile ready' : 'Waiting for a line';

  return (
    <div className={cx('tool-page', mapExpanded && 'tool-page--mapfocus')}>
      <p className="sr-only" aria-live="polite">
        {statusMessage}
      </p>

      <div className={cx('tool-stage', mapExpanded && 'tool-stage--mapfocus')}>
        {/* -------------------------------------------------------- controls */}
        <div className="tool-stage__side">
          <section className="step-card" aria-labelledby="terrain-step-1">
            <div className="step-card__head">
              <span className="step-card__num" aria-hidden="true">
                1
              </span>
              <h3 className="step-card__title" id="terrain-step-1">
                Pick your points
              </h3>
            </div>
            <div className="step-card__body">
              <Segmented
                options={inputModes}
                value={inputMode}
                onChange={switchInputMode}
                label="How do you want to set the line?"
                className="segmented--full"
              />
              <p className="tool-hint">{inputHints[inputMode]}</p>
              {inputMode !== 'upload' ? (
                <div className="btn-row">
                  <button type="button" className="btn btn--sm btn--quiet" onClick={loadExample}>
                    <IconRoute size={14} /> Try an example
                  </button>
                </div>
              ) : null}

              {inputMode === 'upload' ? (
                <div className="stack stack--sm">
                  <div className="dropzone-wrap">
                    <label
                      className={cx('dropzone', 'dropzone--compact')}
                      htmlFor={fileInputId}
                      data-dragging={dragging || undefined}
                      onDragOver={(event) => {
                        event.preventDefault();
                        setDragging(true);
                      }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={handleDrop}
                    >
                      <IconUpload size={18} />
                      <span className="dropzone__title">
                        {uploadBusy ? 'Reading file…' : 'Drop a CSV, TXT or XLSX'}
                      </span>
                      <span className="dropzone__hint">or click to browse</span>
                    </label>
                    <input
                      id={fileInputId}
                      type="file"
                      accept=".csv,.txt,.tsv,.xlsx,.xls"
                      className="sr-only"
                      onChange={handleFileInput}
                    />
                  </div>
                  {uploaded ? (
                    <div className="file-chip">
                      <IconFile size={14} />
                      <span className="file-chip__name" title={uploaded.name}>
                        {uploaded.name}
                      </span>
                      <span className="file-chip__meta">
                        {formatFileSize(uploaded.size)} · {fmtNumber(uploaded.rows, 0)} rows
                      </span>
                    </div>
                  ) : null}
                  {uploadError ? <Notice tone="err">{uploadError}</Notice> : null}
                  <p className="tool-hint">
                    Columns can be distance + elevation, or latitude + longitude + elevation. Header names
                    are detected automatically.
                  </p>
                </div>
              ) : null}

              <details className="advanced">
                <summary>Type coordinates instead</summary>
                <div className="advanced__body">
                  <Field
                    label="Coordinates"
                    htmlFor={typedId}
                    hint="One “lat, lon” pair per line. Two lines make A → B; more make a line."
                  >
                    <textarea
                      id={typedId}
                      className="textarea"
                      rows={4}
                      value={typedText}
                      placeholder={'-1.2864, 36.8172\n-1.2890, 36.8201\n-1.2921, 36.8219'}
                      onChange={(event) => setTypedText(event.target.value)}
                    />
                  </Field>
                  {typedError ? <Notice tone="err">{typedError}</Notice> : null}
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={applyTypedCoordinates}
                    disabled={!typedText.trim()}
                  >
                    <IconRoute size={14} /> Plot these points
                  </button>
                </div>
              </details>
            </div>
          </section>

          <section className="step-card" aria-labelledby="terrain-step-2">
            <div className="step-card__head">
              <span className="step-card__num" aria-hidden="true">
                2
              </span>
              <h3 className="step-card__title" id="terrain-step-2">
                Check the line
              </h3>
              <span className="step-card__status">{stepStatus}</span>
            </div>
            <div className="step-card__body">
              <div className="unit-chips">
                <span className="unit-chip">
                  <strong>{fmtNumber(pointCount, 0)}</strong> {pointCount === 1 ? 'point' : 'points'}
                </span>
                {shownLength !== null ? (
                  <span className="unit-chip">
                    <strong>{fmtLength(shownLength, 'km')}</strong>{' '}
                    {inputMode === 'upload' ? 'of profile' : 'long'}
                  </span>
                ) : null}
                {phase === 'fetching' ? (
                  <span className="unit-chip unit-chip--accent">
                    <strong>
                      {fmtNumber(fetchProgress?.completed ?? 0, 0)}/{fmtNumber(fetchProgress?.total ?? 0, 0)}
                    </strong>{' '}
                    elevations
                  </span>
                ) : null}
              </div>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn--sm btn--quiet"
                  onClick={undoLast}
                  disabled={!hasInput}
                >
                  {inputMode === 'upload' ? 'Remove file' : 'Undo last point'}
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--quiet"
                  onClick={reverseLine}
                  disabled={
                    inputMode === 'points'
                      ? !(start && end)
                      : inputMode === 'draw'
                        ? drawPath.length < 2
                        : true
                  }
                >
                  {inputMode === 'points' ? 'Swap A & B' : 'Reverse line'}
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--quiet"
                  onClick={clearAll}
                  disabled={!hasInput}
                >
                  <IconTrash size={14} /> Clear
                </button>
              </div>
            </div>
          </section>

          <details className="advanced">
            <summary>Advanced options</summary>
            <div className="advanced__body">
              <Field
                label="Sample count"
                htmlFor={samplesInputId}
                unit="stations"
                hint={`How many points to sample along the line (${SAMPLE_MIN}–${SAMPLE_MAX}).`}
              >
                <input
                  id={samplesInputId}
                  className="input"
                  type="number"
                  inputMode="numeric"
                  min={SAMPLE_MIN}
                  max={SAMPLE_MAX}
                  step={1}
                  value={sampleInput}
                  onChange={(event) => setSampleInput(event.target.value)}
                  onBlur={commitSampleCount}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      commitSampleCount();
                      event.currentTarget.blur();
                    }
                  }}
                />
              </Field>
              <div className="field">
                <span className="field__label">
                  <span>Smoothing</span>
                  <span className="field__unit">moving average</span>
                </span>
                <Segmented
                  options={smoothingOptions}
                  value={smoothing}
                  onChange={setSmoothing}
                  label="Elevation smoothing"
                  className="segmented--full"
                />
              </div>
              {inputMode === 'draw' ? (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={freehand}
                    onChange={(event) => setFreehand(event.target.checked)}
                  />
                  <span>
                    Freehand tracing
                    <span className="check__note">
                      Drag on the map to trace a line instead of clicking points (touch and pen work too)
                    </span>
                  </span>
                </label>
              ) : null}
              <p className="tool-hint">
                Elevations are fetched in batches of {fmtNumber(100, 0)} from the Alethevis edge service
                first, then Open-Meteo, and cached for this session. A failed lookup never discards your
                input.{elevationSource ? ` Last lookup: ${elevationSource}.` : ''}
              </p>
              <p className="tool-hint">
                Terrain bands: flat &lt; {fmtNumber(TERRAIN_THRESHOLDS.flat, 0)}% · gentle &lt;{' '}
                {fmtNumber(TERRAIN_THRESHOLDS.gentle, 0)}% · rolling &lt;{' '}
                {fmtNumber(TERRAIN_THRESHOLDS.rolling, 0)}% · hilly &lt;{' '}
                {fmtNumber(TERRAIN_THRESHOLDS.hilly, 0)}% average grade.
              </p>
            </div>
          </details>

          <div className="tool-stage__footnote">
            <p className="tool-hint">
              <strong>Elevation source:</strong>{' '}
              {elevationSource ?? (inputMode === 'upload' ? 'uploaded table' : 'lookup pending')}
            </p>
            <p className="tool-hint">
              Every headline figure traces to a row in the station table. Hover or tap the chart to read a
              station; <kbd>Esc</kbd> leaves the expanded map.
            </p>
          </div>
        </div>

        {/* ------------------------------------------------------------ map */}
        <div className="tool-stage__hero">
          <Panel
            className="stage-panel stage-panel--map"
            title={mapTitle}
            meta={mapMeta}
            actions={
              <Toolbar label="Map actions">
                <button
                  type="button"
                  className="btn btn--sm btn--quiet"
                  onClick={fitToLine}
                  disabled={!canFit}
                  title="Frame the whole line in the map"
                >
                  Fit line
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--quiet"
                  onClick={() => setMapExpanded((value) => !value)}
                  aria-pressed={mapExpanded}
                  title="Expand the map to fill the screen (Esc to exit)"
                >
                  {mapExpanded ? 'Exit map view' : 'Expand map'}
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--quiet"
                  onClick={clearAll}
                  disabled={!hasInput}
                >
                  <IconTrash size={14} /> Clear
                </button>
              </Toolbar>
            }
          >
            <div className="stage-hero">
              <MapCanvas
                mode={inputMode === 'points' ? 'pick-two' : inputMode === 'draw' ? 'draw' : 'view'}
                center={DEFAULT_CENTER}
                zoom={DEFAULT_ZOOM}
                markers={markers}
                line={mapLine}
                freehand={inputMode === 'draw' && freehand}
                onMapClick={handleMapClick}
                onStrokeDrawn={handleStrokeDrawn}
                onMapError={handleMapError}
                onReady={handleMapReady}
                ariaLabel="Terrain profile map: click or draw the line whose profile you want"
              >
                <div className="map-overlay map-overlay--tl">
                  <p className="map-hint">{mapHint}</p>
                </div>
              </MapCanvas>
            </div>
            {mapError ? (
              <Notice tone="warn" title="Basemap unavailable">
                {mapError} Typed coordinates, pasted lines and uploaded data still work; the profile
                maths is unaffected.
              </Notice>
            ) : null}
          </Panel>
        </div>
      </div>

      {/* ------------------------------------------------------------ results */}
      <div className="tool-results">
        <Panel
          title="3 · Read the profile"
          meta={profile ? sourceLabel : phase === 'fetching' ? 'Reading elevations…' : 'Awaiting a line'}
          actions={
            <Toolbar label="Export profile">
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => void runExport('csv')}
                disabled={!profile || exporting !== null}
              >
                <IconDownload size={14} /> {exporting === 'csv' ? 'CSV…' : 'CSV'}
              </button>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => void runExport('json')}
                disabled={!profile || exporting !== null}
              >
                <IconDownload size={14} /> {exporting === 'json' ? 'JSON…' : 'JSON'}
              </button>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => void runExport('pdf')}
                disabled={!profile || exporting !== null}
              >
                <IconDownload size={14} /> {exporting === 'pdf' ? 'PDF…' : 'PDF'}
              </button>
            </Toolbar>
          }
          footer={
            <span className="panel__meta">
              WGS 84 · {elevationSource ?? (inputMode === 'upload' ? 'uploaded table' : 'elevation source pending')}
            </span>
          }
        >
          {profile ? (
            <>
              <div className="result-line">
                <p className="result-line__text">{terrainSentence(profile)}</p>
                <div className="unit-chips">
                  <span className="unit-chip">
                    <strong>{fmtLength(profile.distance, 'km')}</strong> along the ground
                  </span>
                  <span className="unit-chip">
                    <strong>{fmtNumber(profile.gain, 0)} m</strong> climbed
                  </span>
                  <span className="unit-chip">
                    <strong>{fmtNumber(profile.avgSlopePct, 1)}%</strong> average grade
                  </span>
                  <span className="unit-chip">
                    <strong>{fmtNumber(profile.range, 0)} m</strong> elevation range
                  </span>
                  <span className="unit-chip unit-chip--accent">
                    <Badge tone={categoryTone(profile.category)}>{profile.category}</Badge> terrain
                  </span>
                </div>
              </div>
              {warnings.length > 0 ? (
                <div className="stack stack--sm">
                  {warnings.map((warning, index) => (
                    <Notice key={`warning-${index}`} tone="info">
                      {warning}
                    </Notice>
                  ))}
                </div>
              ) : null}
            </>
          ) : phase === 'fetching' ? (
            <EmptyState
              icon={<IconTerrain size={22} />}
              title="Reading the elevations…"
              action={null}
            >
              {fmtNumber(fetchProgress?.completed ?? 0, 0)} of{' '}
              {fmtNumber(fetchProgress?.total ?? 0, 0)} samples fetched from the elevation service.
            </EmptyState>
          ) : (
            <EmptyState
              icon={<IconTerrain size={22} />}
              title="No profile yet"
              action={
                inputMode === 'upload' ? null : (
                  <div className="btn-row">
                    <button type="button" className="btn btn--sm btn--primary" onClick={loadExample}>
                      <IconRoute size={14} /> Try an example
                    </button>
                    <button type="button" className="btn btn--sm" onClick={() => switchInputMode('upload')}>
                      <IconUpload size={14} /> Upload a table
                    </button>
                  </div>
                )
              }
            >
              Draw a line on the map (or set two points, type coordinates or upload a table) — the
              profile appears here automatically.
            </EmptyState>
          )}
          {fetchError ? (
            <Notice
              tone="err"
              title="Elevation lookup failed"
              action={
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setRetryToken((value) => value + 1)}
                  >
                    <IconRefresh size={14} /> Retry
                  </button>
                  <button type="button" className="btn btn--sm" onClick={() => switchInputMode('upload')}>
                    <IconUpload size={14} /> Upload data
                  </button>
                </div>
              }
            >
              {fetchError} The line is kept, but no profile was computed. Upload a CSV/TXT/XLSX with
              distance and elevation columns to work offline.
            </Notice>
          ) : null}
        </Panel>

        {phase === 'fetching' ? (
          <div className="chart-shell chart-loading">
            <div className="chart-shell__head">
              <span className="chart-shell__title">Elevation profile</span>
              <span className="chart__status">
                {fmtNumber(fetchProgress?.completed ?? 0, 0)} /{' '}
                {fmtNumber(fetchProgress?.total ?? 0, 0)} samples
              </span>
            </div>
            <div className="chart-loading__body">
              <p className="chart-loading__text">Sampling elevations from the configured services…</p>
              <div
                className="progress"
                role="progressbar"
                aria-label="Elevation sampling progress"
                aria-valuemin={0}
                aria-valuemax={fetchProgress?.total ?? 0}
                aria-valuenow={fetchProgress?.completed ?? 0}
              >
                <div
                  className="progress__bar"
                  style={{
                    width: `${fetchProgress && fetchProgress.total > 0 ? (fetchProgress.completed / fetchProgress.total) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
          </div>
        ) : (
          <ProfileChart
            samples={profile?.samples ?? EMPTY_SAMPLES}
            segments={profile?.segments}
            title="Elevation profile"
            ariaLabel={
              profile
                ? `Elevation profile for ${sourceLabel}: ${fmtLength(profile.distance, 'km')}, ${fmtNumber(
                    profile.min,
                    0,
                  )} to ${fmtNumber(profile.max, 0)} metres, terrain category ${profile.category}.`
                : undefined
            }
          />
        )}

        <Panel
          title="Profile metrics"
          meta={
            profile
              ? `${fmtNumber(profile.samples.length, 0)} samples${elevationSource ? ` · ${elevationSource}` : ''}`
              : 'No data'
          }
        >
          {profile ? (
            <>
              <ReadoutGrid label="Terrain profile metrics">
                <Readout
                  label="Distance"
                  value={fmtNumber(profile.distance / 1000, 2)}
                  unit="km"
                  tone="accent"
                />
                <Readout
                  label="Elevation gain"
                  value={fmtNumber(profile.gain, 1)}
                  unit="m"
                  delta={`+${fmtNumber(profile.gain, 1)} m climbed`}
                />
                <Readout label="Descent" value={fmtNumber(profile.descent, 1)} unit="m" />
                <Readout label="Net change" value={fmtSigned(profile.net, 1)} unit="m" />
                <Readout label="Minimum" value={fmtNumber(profile.min, 1)} unit="m" />
                <Readout label="Maximum" value={fmtNumber(profile.max, 1)} unit="m" />
                <Readout label="Range" value={fmtNumber(profile.range, 1)} unit="m" />
                <Readout label="Mean elevation" value={fmtNumber(profile.meanElevation, 1)} unit="m" />
                <Readout label="Average grade" value={fmtNumber(profile.avgSlopePct, 1)} unit="%" />
                <Readout
                  label="Maximum grade"
                  value={fmtNumber(profile.maxSlopePct, 1)}
                  unit="%"
                  delta={`${fmtNumber(profile.maxSlopeDeg, 1)}° at ${fmtNumber(profile.maxSlopeAt / 1000, 2)} km`}
                />
                <Readout
                  label="Terrain category"
                  value={<Badge tone={categoryTone(profile.category)}>{profile.category}</Badge>}
                />
                <Readout label="Stations" value={fmtNumber(profile.samples.length, 0)} unit="samples" />
              </ReadoutGrid>
              <details className="advanced">
                <summary>
                  Station table · {fmtNumber(stationRows.length, 0)} stations
                  {stationRows.length > TABLE_ROW_LIMIT
                    ? ` (first ${fmtNumber(TABLE_ROW_LIMIT, 0)} shown)`
                    : ''}
                </summary>
                <div className="advanced__body">
                  <DataTable
                    columns={stationColumns}
                    rows={tableRows}
                    rowKey={(row) => row.key}
                    caption="Terrain profile stations: chainage, elevation, delta distance, slope and bearing."
                    empty={<EmptyState title="No stations">Run a profile to populate the station table.</EmptyState>}
                  />
                  {stationRows.length > TABLE_ROW_LIMIT ? (
                    <p className="tool-hint">
                      Preview limited to {fmtNumber(TABLE_ROW_LIMIT, 0)} rows — export CSV or PDF for the
                      full station list.
                    </p>
                  ) : null}
                </div>
              </details>
            </>
          ) : (
            <EmptyState icon={<IconFile size={20} />} title="No metrics yet">
              Metrics appear as soon as the profile has been sampled.
            </EmptyState>
          )}
          {exportError ? <Notice tone="err">{exportError}</Notice> : null}
        </Panel>
      </div>
    </div>
  );
}
