import { useMemo, useState } from 'react';
import type { DoseCompletionRecord, WeatherHistoryRecord } from '../services/reorderApi';
import { getChartChemicalKinds, getShortChemicalBadge } from '../utils/dosingAnalytics';
import { classifyChemical } from '../utils/dosingWait';
import { isSkippedText } from '../utils/skippedStatus';
import { formatPoolShortDate, formatPoolTimestamp, parseTimestampMs } from '../utils/time';
import {
  analyzeWeatherAnomalies,
  EXTREME_UV_THRESHOLD,
  getWeatherForTimestamp,
  HIGH_WIND_GUST_THRESHOLD_MPH,
  isExtremeUvDay,
  isHighWindDay,
  type WeatherByDateMap,
} from '../utils/weather';

export interface ChartPoint {
  ts: number;
  label: string;
  shortDate: string;
  season?: string;
  fc?: number | null;
  ph?: number | null;
  ta?: number | null;
  carbAlk?: number | null;
  ch?: number | null;
  cya?: number | null;
  tempF?: number | null;
  lsi?: number | null;
  flow?: number | null;
  lowFlow?: boolean;
  suspicious?: boolean;
  hidden?: boolean;
  isSandbox?: boolean;
}

export interface ChartTargets {
  fcWinterMin?: number;
  fcWinterMax?: number;
  fcSummerMin?: number;
  fcSummerMax?: number;
  phMin?: number;
  phIdeal?: number;
  phMax?: number;
  taMin?: number;
  taIdeal?: number;
  taMax?: number;
  chMin?: number;
  chIdeal?: number;
  chMax?: number;
  cyaMin?: number;
  cyaIdeal?: number;
  cyaMax?: number;
}

export interface ChartRowsPayload {
  hasSheet?: boolean;
  windowDays?: number;
  points?: ChartPoint[];
  targets?: ChartTargets;
}

type NumericPointKey = 'fc' | 'ph' | 'ta' | 'carbAlk' | 'ch' | 'cya' | 'tempF' | 'lsi' | 'flow';

interface ChartSeriesConfig {
  key: NumericPointKey;
  label: string;
  color: string;
  dashed?: boolean;
  markerShape?: 'circle' | 'square';
}

interface ChartRefLine {
  value: number;
  label: string;
  color: string;
  dashArray?: string;
}

interface ChartConfig {
  id: string;
  title: string;
  targetLabel: string;
  band?: { min: number; max: number; label?: string };
  idealBand?: { min: number; max: number; label?: string };
  refLines?: ChartRefLine[];
  decimals: number;
  unit: string;
  floorZero: boolean;
  series: ChartSeriesConfig[];
}

interface ChartsSectionProps {
  chartRows: ChartRowsPayload | null;
  poolName: string;
  completions?: DoseCompletionRecord[];
  weatherByDate?: WeatherByDateMap;
}

interface PlottedDoseMarker {
  record: DoseCompletionRecord;
  ts: number;
  x: number;
  shortBadge: string;
}

const CHART_THEME = {
  grid: '#94a3b8',
  axisText: '#0f172a',
  targetFill: '#005AB5',
  targetFillOpacity: 0.16,
  targetStroke: '#003D99',
  idealStroke: '#00695C',
  windStroke: '#003D99',
  windBadgeBg: '#003D99',
  uvStroke: '#C2410C',
  uvBadgeBg: '#C2410C',
  alertFill: '#D93800',
  doseFill: '#0f172a',
  hoverGuide: '#0f172a',
} as const;

const WINDOW_OPTIONS = [
  { days: 7, label: '7D' },
  { days: 30, label: '30D' },
  { days: 90, label: '90D' },
  { days: 180, label: '180D' },
  { days: 365, label: '365D' },
  { days: 0, label: 'All' },
];

type FcMode = 'auto' | 'winter' | 'summer';

function formatValue(
  val: number | null | undefined,
  decimals: number,
  unit: string,
  showPlus?: boolean
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return '\u2014';
  }
  const numStr =
    decimals === 2
      ? (showPlus && val > 0 ? '+' : '') + val.toFixed(2)
      : decimals === 1
        ? val.toFixed(1)
        : String(Math.round(val));
  return unit ? `${numStr} ${unit}` : numStr;
}

function getLatestNumeric(points: ChartPoint[], key: NumericPointKey): number | null {
  for (let i = points.length - 1; i >= 0; i--) {
    const val = points[i][key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
  }
  return null;
}

function SingleChartCard({
  cfg,
  points,
  completions = [],
  showDoses = true,
  weatherByDate,
  showWeatherOverlay = false,
  onToggleWeatherOverlay,
}: {
  cfg: ChartConfig;
  points: ChartPoint[];
  completions?: DoseCompletionRecord[];
  showDoses?: boolean;
  weatherByDate?: WeatherByDateMap;
  showWeatherOverlay?: boolean;
  onToggleWeatherOverlay?: () => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredDoseIdx, setHoveredDoseIdx] = useState<number | null>(null);
  const supportsWeatherOverlay = cfg.id === 'fc' || cfg.id === 'ph';
  const weatherOverlayActive = supportsWeatherOverlay && showWeatherOverlay;

  // Compact viewBox keeps SVG text large and legible even in 2-column grids
  const W = 640;
  const H = 248;
  const pad = { top: weatherOverlayActive ? 30 : 22, right: 18, bottom: 32, left: 48 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { yMin, yMax, ticks, xPositions } = useMemo(() => {
    const validValues: number[] = [];
    for (const pt of points) {
      for (const s of cfg.series) {
        const v = pt[s.key];
        if (typeof v === 'number' && Number.isFinite(v)) {
          validValues.push(v);
        }
      }
    }
    if (cfg.band) {
      validValues.push(cfg.band.min, cfg.band.max);
    }
    if (cfg.idealBand) {
      validValues.push(cfg.idealBand.min, cfg.idealBand.max);
    }
    if (cfg.refLines) {
      for (const r of cfg.refLines) {
        validValues.push(r.value);
      }
    }

    let rawMin = validValues.length > 0 ? Math.min(...validValues) : 0;
    let rawMax = validValues.length > 0 ? Math.max(...validValues) : 10;
    if (rawMax === rawMin) {
      rawMin -= 1;
      rawMax += 1;
    }
    const margin = (rawMax - rawMin) * 0.14;
    const computedMin = cfg.floorZero && rawMin >= 0 ? Math.max(0, rawMin - margin) : rawMin - margin;
    const computedMax = rawMax + margin;

    const tickCount = 4;
    const computedTicks: number[] = [];
    for (let i = 0; i <= tickCount; i++) {
      computedTicks.push(computedMin + ((computedMax - computedMin) * i) / tickCount);
    }

    const xs = points.map((_, i) =>
      points.length <= 1 ? pad.left + plotW / 2 : pad.left + (i / (points.length - 1)) * plotW
    );

    return {
      yMin: computedMin,
      yMax: computedMax,
      ticks: computedTicks,
      xPositions: xs,
    };
  }, [cfg, points, pad.left, plotW]);

  const toY = (val: number) => {
    const ratio = (val - yMin) / (yMax - yMin || 1);
    return pad.top + plotH - ratio * plotH;
  };

  const xLabelIndices = useMemo(() => {
    if (points.length === 0) return [];
    if (points.length <= 5) return points.map((_, i) => i);
    const desired = 5;
    const indices = new Set<number>();
    for (let i = 0; i < desired; i++) {
      indices.add(Math.round((i * (points.length - 1)) / (desired - 1)));
    }
    return Array.from(indices);
  }, [points]);

  const doseMarkers = useMemo<PlottedDoseMarker[]>(() => {
    if (!showDoses || points.length === 0 || completions.length === 0) return [];
    const allowedKinds = getChartChemicalKinds(cfg.id);
    if (allowedKinds.length === 0) return [];

    const firstTs = points[0].ts;
    const lastTs = points[points.length - 1].ts;
    const padWindowMs = 12 * 60 * 60 * 1000;

    const mapTsToX = (ts: number): number => {
      if (points.length === 1) return xPositions[0];
      if (ts <= firstTs) return pad.left;
      if (ts >= lastTs) return W - pad.right;
      for (let i = 0; i < points.length - 1; i += 1) {
        const a = points[i].ts;
        const b = points[i + 1].ts;
        if (ts >= a && ts <= b) {
          const span = Math.max(1, b - a);
          const ratio = (ts - a) / span;
          return xPositions[i] + ratio * (xPositions[i + 1] - xPositions[i]);
        }
      }
      return W - pad.right;
    };

    const markers: PlottedDoseMarker[] = [];
    for (const rec of completions) {
      if (isSkippedText(rec.comment)) continue;
      const ts = parseTimestampMs(rec.completedAtISO);
      if (ts === null) continue;
      if (ts < firstTs - padWindowMs || ts > lastTs + padWindowMs) continue;
      const kind = classifyChemical(rec.chemical || '');
      if (!allowedKinds.includes(kind)) continue;
      markers.push({
        record: rec,
        ts,
        x: Math.max(pad.left, Math.min(W - pad.right, mapTsToX(ts))),
        shortBadge: getShortChemicalBadge(kind),
      });
    }
    markers.sort((a, b) => a.ts - b.ts);
    return markers;
  }, [cfg.id, completions, pad.left, pad.right, points, showDoses, xPositions]);

  const pointWeatherRecords = useMemo<Array<WeatherHistoryRecord | null>>(() => {
    if (!weatherOverlayActive) return [];
    return points.map((pt) => getWeatherForTimestamp(weatherByDate, pt.ts, pt.label));
  }, [points, weatherByDate, weatherOverlayActive]);

  const weatherHighlightSummary = useMemo(() => {
    if (!weatherOverlayActive) {
      return { highWindCount: 0, extremeUvCount: 0, matchedDays: 0 };
    }
    let highWindCount = 0;
    let extremeUvCount = 0;
    let matchedDays = 0;
    for (const rec of pointWeatherRecords) {
      if (!rec) continue;
      matchedDays += 1;
      if (isHighWindDay(rec)) highWindCount += 1;
      if (isExtremeUvDay(rec)) extremeUvCount += 1;
    }
    return { highWindCount, extremeUvCount, matchedDays };
  }, [pointWeatherRecords, weatherOverlayActive]);

  const suspiciousCount = useMemo(
    () => points.filter((pt) => Boolean(pt.suspicious)).length,
    [points]
  );

  const lowFlowCount = useMemo(
    () => (cfg.id === 'flow' ? points.filter((pt) => Boolean(pt.lowFlow)).length : 0),
    [cfg.id, points]
  );

  const primarySeries = cfg.series[0];
  const latestVal = getLatestNumeric(points, primarySeries.key);
  const showPlus = cfg.id === 'lsi';

  const hoveredPoint = hoveredIdx !== null ? points[hoveredIdx] : null;
  const hoveredDose = hoveredDoseIdx !== null ? doseMarkers[hoveredDoseIdx] ?? null : null;
  const hoveredPointWeather =
    weatherOverlayActive && hoveredIdx !== null ? pointWeatherRecords[hoveredIdx] ?? null : null;
  const hoveredPointAnomalies = useMemo(
    () => (hoveredPointWeather ? analyzeWeatherAnomalies(hoveredPointWeather) : []),
    [hoveredPointWeather]
  );
  const hoveredDoseWeather =
    weatherOverlayActive && hoveredDose
      ? getWeatherForTimestamp(weatherByDate, hoveredDose.ts, hoveredDose.record.completedAtISO)
      : null;

  const patPrefix = `cw-pat-${cfg.id}`;

  return (
    <div className="cw-chart-card">
      <div className="cw-chart-card-head">
        <div>
          <div className="cw-chart-title">{cfg.title}</div>
          <div className="cw-chart-target">{cfg.targetLabel}</div>
        </div>
        <div className="cw-chart-head-right">
          {supportsWeatherOverlay && onToggleWeatherOverlay && (
            <button
              type="button"
              className={`cw-chart-weather-btn${weatherOverlayActive ? ' active' : ''}`}
              aria-pressed={weatherOverlayActive}
              onClick={onToggleWeatherOverlay}
              title="Toggle Peak UV & Max Wind Gusts diagnostic weather overlay"
            >
              Weather Overlay
            </button>
          )}
          <div className="cw-chart-latest">
            <span className="cw-chart-latest-label">Latest</span>
            <span className="cw-chart-latest-val">
              {formatValue(latestVal, cfg.decimals, cfg.unit, showPlus)}
            </span>
          </div>
        </div>
      </div>

      <div className="cw-chart-legend">
        {cfg.series.map((s) => {
          const isSquare = s.markerShape === 'square';
          return (
            <span key={s.key} className="cw-chart-legend-item">
              <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
                <line
                  x1="1"
                  y1="6"
                  x2="23"
                  y2="6"
                  stroke={s.color}
                  strokeWidth={s.dashed ? 2.4 : 3.2}
                  strokeDasharray={s.dashed ? '5 3' : undefined}
                />
                {isSquare ? (
                  <rect
                    x="8.5"
                    y="2.5"
                    width="7"
                    height="7"
                    fill="#ffffff"
                    stroke={s.color}
                    strokeWidth="2"
                  />
                ) : (
                  <circle
                    cx="12"
                    cy="6"
                    r="3.6"
                    fill={s.color}
                    stroke="#ffffff"
                    strokeWidth="1.4"
                  />
                )}
              </svg>
              <span>{s.label}</span>
            </span>
          );
        })}

        {cfg.band && (
          <span className="cw-chart-legend-item">
            <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
              <rect
                x="1"
                y="1"
                width="12"
                height="10"
                rx="2"
                fill={CHART_THEME.targetFill}
                fillOpacity={CHART_THEME.targetFillOpacity + 0.08}
                stroke={CHART_THEME.targetStroke}
                strokeWidth="1.4"
                strokeDasharray="2 2"
              />
            </svg>
            <span>{cfg.band.label ?? 'Target Range'}</span>
          </span>
        )}

        {cfg.idealBand && (
          <span className="cw-chart-legend-item">
            <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
              <defs>
                <pattern
                  id={`${patPrefix}-legend-ideal`}
                  width="4"
                  height="4"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line x1="0" y1="0" x2="0" y2="4" stroke={CHART_THEME.idealStroke} strokeWidth="1.6" />
                </pattern>
              </defs>
              <rect
                x="1"
                y="1"
                width="12"
                height="10"
                rx="2"
                fill={`url(#${patPrefix}-legend-ideal)`}
                stroke={CHART_THEME.idealStroke}
                strokeWidth="1.5"
              />
            </svg>
            <span>{cfg.idealBand.label ?? 'Ideal Range'}</span>
          </span>
        )}

        {suspiciousCount > 0 && (
          <span className="cw-chart-legend-item cw-chart-legend-alert">
            <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
              <polygon
                points="7,1 13,11 1,11"
                fill={CHART_THEME.alertFill}
                stroke="#ffffff"
                strokeWidth="1"
              />
            </svg>
            <span>Suspicious ({suspiciousCount})</span>
          </span>
        )}

        {lowFlowCount > 0 && (
          <span className="cw-chart-legend-item cw-chart-legend-alert">
            <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
              <polygon
                points="7,11 13,1 1,1"
                fill={CHART_THEME.alertFill}
                stroke="#ffffff"
                strokeWidth="1"
              />
            </svg>
            <span>Low Flow ({lowFlowCount})</span>
          </span>
        )}

        {doseMarkers.length > 0 && (
          <span className="cw-chart-legend-item cw-chart-legend-dose">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <polygon
                points="6,1 11,6 6,11 1,6"
                fill={CHART_THEME.doseFill}
                stroke="#ffffff"
                strokeWidth="1"
              />
            </svg>
            <span>Logged Dose ({doseMarkers.length})</span>
          </span>
        )}

        {weatherOverlayActive && (
          <>
            <span
              className="cw-chart-legend-item cw-chart-legend-wind"
              title={`Days with peak wind gusts ≥ ${HIGH_WIND_GUST_THRESHOLD_MPH} mph (diagonal stripes + W badge)`}
            >
              <span className="cw-legend-tag cw-legend-tag-wind">W</span>
              <span>
                Wind &ge; {HIGH_WIND_GUST_THRESHOLD_MPH} mph ({weatherHighlightSummary.highWindCount})
              </span>
            </span>
            <span
              className="cw-chart-legend-item cw-chart-legend-uv"
              title={`Days with Peak UV Index ≥ ${EXTREME_UV_THRESHOLD} (dotted shading + UV badge)`}
            >
              <span className="cw-legend-tag cw-legend-tag-uv">UV</span>
              <span>
                UV &ge; {EXTREME_UV_THRESHOLD} ({weatherHighlightSummary.extremeUvCount})
              </span>
            </span>
          </>
        )}
      </div>

      <div className="cw-chart-svg-wrap">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="cw-chart-svg"
          role="img"
          aria-label={cfg.title}
          onMouseLeave={() => {
            setHoveredIdx(null);
            setHoveredDoseIdx(null);
          }}
        >
          <defs>
            {/* Diagonal hatch for Ideal range (distinct from Target range without relying on color) */}
            <pattern
              id={`${patPrefix}-ideal`}
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="7"
                stroke={CHART_THEME.idealStroke}
                strokeWidth="2.1"
                strokeOpacity="0.48"
              />
            </pattern>
            {/* Diagonal stripe pattern for High Wind days */}
            <pattern
              id={`${patPrefix}-wind`}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-45)"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="6"
                stroke={CHART_THEME.windStroke}
                strokeWidth="2"
                strokeOpacity="0.42"
              />
            </pattern>
            {/* Dot grid pattern for Extreme UV days */}
            <pattern
              id={`${patPrefix}-uv`}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
            >
              <circle
                cx="3"
                cy="3"
                r="1.65"
                fill={CHART_THEME.uvStroke}
                fillOpacity="0.52"
              />
            </pattern>
          </defs>

          {/* Horizontal gridlines + Y labels */}
          {ticks.map((tickVal, idx) => {
            const y = toY(tickVal);
            return (
              <g key={idx}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={W - pad.right}
                  y2={y}
                  stroke={CHART_THEME.grid}
                  strokeWidth="1"
                  strokeOpacity="0.85"
                />
                <text
                  x={pad.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="12"
                  fontWeight="600"
                  fill={CHART_THEME.axisText}
                >
                  {formatValue(tickVal, cfg.decimals, '', showPlus)}
                </text>
              </g>
            );
          })}

          {/* Diagnostic Weather Overlay markers (High Wind >= 25 mph / Extreme UV >= 9) */}
          {weatherOverlayActive &&
            points.map((pt, idx) => {
              const rec = pointWeatherRecords[idx];
              if (!rec) return null;
              const highWind = isHighWindDay(rec);
              const extremeUv = isExtremeUvDay(rec);
              if (!highWind && !extremeUv) return null;

              const rawSpan = points.length <= 1 ? 26 : plotW / (points.length - 1);
              const markerW = Math.max(10, Math.min(28, rawSpan * 0.78));
              const x0 = Math.max(pad.left, xPositions[idx] - markerW / 2);
              const clampedW = Math.max(8, Math.min(W - pad.right - x0, markerW));
              const badgeCenterX = x0 + clampedW / 2;
              const badgeText = highWind && extremeUv ? 'W+UV' : highWind ? 'W' : 'UV';
              const badgeW = highWind && extremeUv ? 30 : highWind ? 16 : 20;
              const badgeX = Math.max(
                pad.left,
                Math.min(W - pad.right - badgeW, badgeCenterX - badgeW / 2)
              );

              return (
                <g key={`wx-${pt.ts}-${idx}`} className="cw-chart-weather-band">
                  {highWind && extremeUv ? (
                    <>
                      <rect
                        x={x0}
                        y={pad.top}
                        width={clampedW / 2}
                        height={plotH}
                        fill={`url(#${patPrefix}-wind)`}
                      />
                      <rect
                        x={x0 + clampedW / 2}
                        y={pad.top}
                        width={clampedW / 2}
                        height={plotH}
                        fill={`url(#${patPrefix}-uv)`}
                      />
                      <rect
                        x={x0}
                        y={pad.top}
                        width={clampedW}
                        height={plotH}
                        fill="none"
                        stroke={CHART_THEME.windStroke}
                        strokeWidth="1"
                        strokeDasharray="2 2"
                        strokeOpacity="0.75"
                      />
                    </>
                  ) : highWind ? (
                    <rect
                      x={x0}
                      y={pad.top}
                      width={clampedW}
                      height={plotH}
                      fill={`url(#${patPrefix}-wind)`}
                      stroke={CHART_THEME.windStroke}
                      strokeWidth="1"
                      strokeDasharray="2 2"
                      strokeOpacity="0.7"
                    />
                  ) : (
                    <rect
                      x={x0}
                      y={pad.top}
                      width={clampedW}
                      height={plotH}
                      fill={`url(#${patPrefix}-uv)`}
                      stroke={CHART_THEME.uvStroke}
                      strokeWidth="1"
                      strokeDasharray="2 2"
                      strokeOpacity="0.75"
                    />
                  )}
                  {/* Dedicated top badge lane (W / UV / W+UV) — readable without color */}
                  <rect
                    x={badgeX}
                    y={6}
                    width={badgeW}
                    height={16}
                    rx={3}
                    fill={highWind && !extremeUv ? CHART_THEME.windBadgeBg : CHART_THEME.uvBadgeBg}
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                  <text
                    x={badgeX + badgeW / 2}
                    y={17.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#ffffff"
                  >
                    {badgeText}
                  </text>
                </g>
              );
            })}

          {/* Target band with explicit dashed top & bottom boundaries */}
          {cfg.band && (() => {
            const yTop = toY(cfg.band.max);
            const yBot = toY(cfg.band.min);
            const bandH = Math.max(1, yBot - yTop);
            return (
              <g>
                <rect
                  x={pad.left}
                  y={yTop}
                  width={plotW}
                  height={bandH}
                  fill={CHART_THEME.targetFill}
                  fillOpacity={CHART_THEME.targetFillOpacity}
                />
                <line
                  x1={pad.left}
                  y1={yTop}
                  x2={W - pad.right}
                  y2={yTop}
                  stroke={CHART_THEME.targetStroke}
                  strokeWidth="1.75"
                  strokeDasharray="4 3"
                  strokeOpacity="0.92"
                />
                <line
                  x1={pad.left}
                  y1={yBot}
                  x2={W - pad.right}
                  y2={yBot}
                  stroke={CHART_THEME.targetStroke}
                  strokeWidth="1.75"
                  strokeDasharray="4 3"
                  strokeOpacity="0.92"
                />
                {bandH >= 16 && (
                  <text
                    x={pad.left + 6}
                    y={yBot - 4}
                    textAnchor="start"
                    fontSize="10.5"
                    fontWeight="700"
                    fill={CHART_THEME.targetStroke}
                    paintOrder="stroke"
                    stroke="#ffffff"
                    strokeWidth="3.5"
                    strokeLinejoin="round"
                  >
                    {cfg.band.label ?? 'Target'}
                  </text>
                )}
              </g>
            );
          })()}

          {/* Ideal band with diagonal hatch pattern + crisp boundaries */}
          {cfg.idealBand && (() => {
            const yTop = toY(cfg.idealBand.max);
            const yBot = toY(cfg.idealBand.min);
            const bandH = Math.max(1, yBot - yTop);
            return (
              <g>
                <rect
                  x={pad.left}
                  y={yTop}
                  width={plotW}
                  height={bandH}
                  fill={`url(#${patPrefix}-ideal)`}
                />
                <line
                  x1={pad.left}
                  y1={yTop}
                  x2={W - pad.right}
                  y2={yTop}
                  stroke={CHART_THEME.idealStroke}
                  strokeWidth="1.9"
                  strokeOpacity="0.95"
                />
                <line
                  x1={pad.left}
                  y1={yBot}
                  x2={W - pad.right}
                  y2={yBot}
                  stroke={CHART_THEME.idealStroke}
                  strokeWidth="1.9"
                  strokeOpacity="0.95"
                />
                <text
                  x={W - pad.right - 6}
                  y={yTop + Math.min(13, Math.max(10, bandH - 3))}
                  textAnchor="end"
                  fontSize="10.5"
                  fontWeight="700"
                  fill={CHART_THEME.idealStroke}
                  paintOrder="stroke"
                  stroke="#ffffff"
                  strokeWidth="3.5"
                  strokeLinejoin="round"
                >
                  {cfg.idealBand.label ?? 'Ideal'}
                </text>
              </g>
            );
          })()}

          {/* Reference lines with distinct dash styles & white-halo text */}
          {cfg.refLines?.map((ref, idx) => {
            const y = toY(ref.value);
            return (
              <g key={idx}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={W - pad.right}
                  y2={y}
                  stroke={ref.color}
                  strokeWidth="2.1"
                  strokeDasharray={ref.dashArray ?? (idx % 2 === 0 ? '6 4' : '10 3 2 3')}
                  opacity="1"
                />
                <text
                  x={W - pad.right - 5}
                  y={y - 5}
                  textAnchor="end"
                  fontSize="11"
                  fontWeight="700"
                  fill={ref.color}
                  paintOrder="stroke"
                  stroke="#ffffff"
                  strokeWidth="4"
                  strokeLinejoin="round"
                >
                  {ref.label}
                </text>
              </g>
            );
          })}

          {/* Hover vertical guide */}
          {hoveredIdx !== null && xPositions[hoveredIdx] !== undefined && (
            <line
              x1={xPositions[hoveredIdx]}
              y1={pad.top}
              x2={xPositions[hoveredIdx]}
              y2={H - pad.bottom}
              stroke={CHART_THEME.hoverGuide}
              strokeWidth="1.6"
              strokeDasharray="3 3"
            />
          )}

          {/* Series paths & non-color-coded shape markers */}
          {cfg.series.map((s) => {
            const isSquare = s.markerShape === 'square';
            const segments: string[] = [];
            let currentCmd = 'M';
            points.forEach((pt, idx) => {
              const v = pt[s.key];
              if (typeof v === 'number' && Number.isFinite(v)) {
                segments.push(`${currentCmd}${xPositions[idx].toFixed(1)},${toY(v).toFixed(1)}`);
                currentCmd = 'L';
              } else {
                currentCmd = 'M';
              }
            });

            return (
              <g key={s.key}>
                {segments.length > 0 && (
                  <path
                    d={segments.join(' ')}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={s.dashed ? 2.6 : 3.5}
                    strokeDasharray={s.dashed ? '6 4' : undefined}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                {points.map((pt, idx) => {
                  const v = pt[s.key];
                  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
                  const isHovered = hoveredIdx === idx;
                  const cx = xPositions[idx];
                  const cy = toY(v);

                  // Suspicious points: prominent upward warning triangle (never color-only)
                  if (pt.suspicious && !s.dashed) {
                    const size = isHovered ? 8.5 : 6.8;
                    const pts = `${cx},${cy - size} ${cx + size},${cy + size * 0.85} ${cx - size},${cy + size * 0.85}`;
                    return (
                      <polygon
                        key={idx}
                        points={pts}
                        fill={CHART_THEME.alertFill}
                        stroke="#ffffff"
                        strokeWidth="2.2"
                      />
                    );
                  }

                  // Low flow points on Flow chart: prominent downward triangle
                  if (cfg.id === 'flow' && pt.lowFlow && !s.dashed) {
                    const size = isHovered ? 8.5 : 6.8;
                    const pts = `${cx},${cy + size} ${cx + size},${cy - size * 0.85} ${cx - size},${cy - size * 0.85}`;
                    return (
                      <polygon
                        key={idx}
                        points={pts}
                        fill={CHART_THEME.alertFill}
                        stroke="#ffffff"
                        strokeWidth="2.2"
                      />
                    );
                  }

                  // Secondary series uses hollow squares for instant shape separation
                  if (isSquare) {
                    const half = isHovered ? 5.5 : 3.8;
                    return (
                      <rect
                        key={idx}
                        x={cx - half}
                        y={cy - half}
                        width={half * 2}
                        height={half * 2}
                        fill="#ffffff"
                        stroke={s.color}
                        strokeWidth="2.4"
                      />
                    );
                  }

                  return (
                    <circle
                      key={idx}
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 7 : 4.6}
                      fill={s.color}
                      stroke="#ffffff"
                      strokeWidth="2.2"
                    />
                  );
                })}
              </g>
            );
          })}

          {/* Invisible hover columns for easy pointer interaction */}
          {points.map((_, idx) => {
            const colWidth = points.length <= 1 ? plotW : plotW / (points.length - 1);
            const x = Math.max(pad.left, xPositions[idx] - colWidth / 2);
            const width = Math.min(W - pad.right - x, colWidth);
            return (
              <rect
                key={idx}
                x={x}
                y={pad.top}
                width={Math.max(4, width)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => {
                  setHoveredDoseIdx(null);
                  setHoveredIdx(idx);
                }}
                onClick={() => {
                  setHoveredDoseIdx(null);
                  setHoveredIdx(idx);
                }}
              />
            );
          })}

          {/* Logged chemical dose event markers */}
          {doseMarkers.map((marker, idx) => {
            const isSelected = hoveredDoseIdx === idx;
            const cy = pad.top + 9;
            const r = isSelected ? 7 : 5.5;
            return (
              <g
                key={`${marker.ts}-${idx}`}
                className="cw-chart-dose-marker"
                onMouseEnter={() => {
                  setHoveredIdx(null);
                  setHoveredDoseIdx(idx);
                }}
                onClick={() => {
                  setHoveredIdx(null);
                  setHoveredDoseIdx(idx);
                }}
              >
                <line
                  x1={marker.x}
                  y1={pad.top}
                  x2={marker.x}
                  y2={H - pad.bottom}
                  stroke={isSelected ? '#003D99' : CHART_THEME.doseFill}
                  strokeWidth={isSelected ? 2.2 : 1.5}
                  strokeDasharray="3 3"
                  opacity={isSelected ? 1 : 0.75}
                />
                <polygon
                  points={`${marker.x},${cy - r} ${marker.x + r},${cy} ${marker.x},${cy + r} ${marker.x - r},${cy}`}
                  fill={isSelected ? '#003D99' : CHART_THEME.doseFill}
                  stroke="#ffffff"
                  strokeWidth="1.8"
                />
                <rect
                  x={marker.x - 10}
                  y={pad.top - 4}
                  width="20"
                  height="26"
                  fill="transparent"
                />
              </g>
            );
          })}

          {/* X-axis labels */}
          {xLabelIndices.map((idx) => (
            <text
              key={idx}
              x={xPositions[idx]}
              y={H - 10}
              textAnchor={idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle'}
              fontSize="12"
              fontWeight="600"
              fill={CHART_THEME.axisText}
            >
              {formatPoolShortDate(points[idx].ts, points[idx].shortDate)}
            </text>
          ))}
        </svg>
      </div>

      <div className="cw-chart-readout">
        {hoveredDose ? (
          <div className="cw-chart-readout-stack">
            <span className="cw-chart-dose-readout">
              <strong>Dose Logged &middot; {formatPoolTimestamp(hoveredDose.ts)}</strong>
              {' \u2014 '}
              {hoveredDose.record.chemical}
              {hoveredDose.record.amount ? ` (${hoveredDose.record.amount})` : ''}
              {hoveredDose.record.completedBy ? ` \u00b7 by ${hoveredDose.record.completedBy}` : ''}
              {hoveredDose.record.comment ? ` \u00b7 "${hoveredDose.record.comment}"` : ''}
            </span>
            {weatherOverlayActive && hoveredDoseWeather && (
              <span className="cw-chart-weather-readout">
                <strong>Weather ({hoveredDoseWeather.date}):</strong>{' '}
                Peak UV:{' '}
                {hoveredDoseWeather.peakUvIndex !== null
                  ? hoveredDoseWeather.peakUvIndex.toFixed(1)
                  : '\u2014'}{' '}
                &middot; Max Gusts:{' '}
                {hoveredDoseWeather.maxWindGustMph !== null
                  ? `${Math.round(hoveredDoseWeather.maxWindGustMph)} mph`
                  : '\u2014'}
                {hoveredDoseWeather.highTempF !== null && hoveredDoseWeather.lowTempF !== null
                  ? ` \u00b7 ${Math.round(hoveredDoseWeather.highTempF)}\u00b0/${Math.round(hoveredDoseWeather.lowTempF)}\u00b0F`
                  : ''}
              </span>
            )}
          </div>
        ) : hoveredPoint ? (
          <div className="cw-chart-readout-stack">
            <div className="cw-chart-readout-primary">
              <strong>
                {formatPoolTimestamp(hoveredPoint.ts, hoveredPoint.label)}
                {hoveredPoint.suspicious ? ' [Suspicious]' : ''}
                {cfg.id === 'flow' && hoveredPoint.lowFlow ? ' [Low Flow]' : ''}
              </strong>
              <span>
                {cfg.series
                  .map(
                    (s) =>
                      `${s.label}: ${formatValue(hoveredPoint[s.key], cfg.decimals, cfg.unit, showPlus)}`
                  )
                  .join(' \u00b7 ')}
              </span>
            </div>
            {weatherOverlayActive && (
              <div className="cw-chart-weather-readout">
                {hoveredPointWeather ? (
                  <>
                    <span>
                      <strong>Weather ({hoveredPointWeather.date}):</strong> Peak UV:{' '}
                      <strong>
                        {hoveredPointWeather.peakUvIndex !== null
                          ? hoveredPointWeather.peakUvIndex.toFixed(1)
                          : '\u2014'}
                      </strong>{' '}
                      &middot; Max Wind Gusts:{' '}
                      <strong>
                        {hoveredPointWeather.maxWindGustMph !== null
                          ? `${Math.round(hoveredPointWeather.maxWindGustMph)} mph`
                          : '\u2014'}
                      </strong>
                      {hoveredPointWeather.highTempF !== null && hoveredPointWeather.lowTempF !== null
                        ? ` \u00b7 ${Math.round(hoveredPointWeather.highTempF)}\u00b0/${Math.round(hoveredPointWeather.lowTempF)}\u00b0F`
                        : ''}
                      {hoveredPointWeather.precipIn !== null && hoveredPointWeather.precipIn > 0
                        ? ` \u00b7 Precip: ${hoveredPointWeather.precipIn.toFixed(2)} in`
                        : ''}
                    </span>
                    {hoveredPointAnomalies.length > 0 && (
                      <span className="cw-chart-weather-anomaly">
                        {hoveredPointAnomalies.map((f) => f.message).join(' \u00b7 ')}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="cw-chart-readout-hint">
                    Weather data unavailable for this date.
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <span className="cw-chart-readout-hint">
            Hover or tap any point{doseMarkers.length > 0 ? ' or dose diamond (\u25c6)' : ''} to
            inspect details
            {weatherOverlayActive ? ' (Peak UV & Wind Gusts overlay active).' : '.'}
          </span>
        )}
      </div>
    </div>
  );
}

export function ChartsSection({
  chartRows,
  poolName,
  completions = [],
  weatherByDate,
}: ChartsSectionProps) {
  const [selectedDays, setSelectedDays] = useState<number>(365);
  const [selectedFcMode, setSelectedFcMode] = useState<FcMode>('auto');
  const [showDoses, setShowDoses] = useState<boolean>(true);
  const [showWeatherOverlay, setShowWeatherOverlay] = useState<boolean>(false);

  const allPoints = useMemo(
    () => (Array.isArray(chartRows?.points) ? chartRows.points : []),
    [chartRows]
  );

  const targets = useMemo(() => chartRows?.targets ?? {}, [chartRows]);

  const filteredPoints = useMemo(() => {
    if (!selectedDays || selectedDays <= 0) return allPoints;
    if (allPoints.length === 0) return allPoints;
    const nowMs = Date.now();
    const newestTs = allPoints[allPoints.length - 1].ts;
    const anchorMs = Math.max(nowMs, Number.isFinite(newestTs) ? newestTs : nowMs);
    const cutoff = anchorMs - selectedDays * 86400000;
    const out = allPoints.filter((p) => p.ts >= cutoff);
    if (out.length > 0) return out;
    if (Number.isFinite(newestTs)) {
      const latestCutoff = newestTs - selectedDays * 86400000;
      const latestWindow = allPoints.filter((p) => p.ts >= latestCutoff);
      if (latestWindow.length > 0) return latestWindow;
    }
    return allPoints;
  }, [allPoints, selectedDays]);

  const chartConfigs = useMemo<ChartConfig[]>(() => {
    const winterMin = targets.fcWinterMin ?? 1.0;
    const winterMax = targets.fcWinterMax ?? 3.0;
    const summerMin = targets.fcSummerMin ?? 2.5;
    const summerMax = targets.fcSummerMax ?? 4.5;

    let fcMode: 'winter' | 'summer' = 'winter';
    if (selectedFcMode === 'summer') {
      fcMode = 'summer';
    } else if (selectedFcMode === 'auto' && filteredPoints.length > 0) {
      const last = filteredPoints[filteredPoints.length - 1];
      fcMode = String(last.season || '').toLowerCase() === 'summer' ? 'summer' : 'winter';
    }

    const fcBand =
      fcMode === 'summer'
        ? { min: summerMin, max: summerMax, label: `Summer Target: ${summerMin}\u2013${summerMax} ppm` }
        : { min: winterMin, max: winterMax, label: `Winter Target: ${winterMin}\u2013${winterMax} ppm` };

    const phMin = targets.phMin ?? 7.2;
    const phMax = targets.phMax ?? 7.7;
    const taMin = targets.taMin ?? 70;
    const taMax = targets.taMax ?? 100;
    const chMin = targets.chMin ?? 240;
    const chMax = targets.chMax ?? 300;
    const cyaMin = targets.cyaMin ?? 30;
    const cyaMax = targets.cyaMax ?? 50;

    return [
      {
        id: 'fc',
        title: 'Free Chlorine (ppm)',
        targetLabel: fcBand.label,
        band: { min: fcBand.min, max: fcBand.max, label: 'Target' },
        decimals: 1,
        unit: 'ppm',
        floorZero: true,
        series: [{ key: 'fc', label: 'Free Chlorine', color: '#003D99' }],
      },
      {
        id: 'ph',
        title: 'pH Balance',
        targetLabel: `Acceptable: ${phMin}\u2013${phMax} (Ideal 7.5\u2013${phMax})`,
        band: { min: phMin, max: phMax, label: 'Acceptable' },
        idealBand: { min: 7.5, max: phMax, label: 'Ideal' },
        decimals: 2,
        unit: '',
        floorZero: false,
        series: [{ key: 'ph', label: 'pH', color: '#8A0F53' }],
      },
      {
        id: 'lsi',
        title: 'Langelier Saturation Index (LSI)',
        targetLabel: 'Target: -0.30 to +0.30',
        band: { min: -0.3, max: 0.3, label: 'Balanced' },
        refLines: [
          {
            value: 0,
            label: '0.00 Balanced',
            color: '#003D99',
            dashArray: '6 4',
          },
        ],
        decimals: 2,
        unit: '',
        floorZero: false,
        series: [{ key: 'lsi', label: 'LSI', color: '#003D99' }],
      },
      {
        id: 'alk',
        title: 'Alkalinity (ppm)',
        targetLabel: `Carb Alk Target: ${taMin}\u2013${taMax} ppm`,
        band: { min: taMin, max: taMax, label: 'Target' },
        decimals: 0,
        unit: 'ppm',
        floorZero: true,
        series: [
          {
            key: 'carbAlk',
            label: 'Carbonate Alk',
            color: '#003D99',
            markerShape: 'circle',
          },
          {
            key: 'ta',
            label: 'Raw WaterGuru TA',
            color: '#0f172a',
            dashed: true,
            markerShape: 'square',
          },
        ],
      },
      {
        id: 'ch',
        title: 'Calcium Hardness (ppm)',
        targetLabel: `Target: ${chMin}\u2013${chMax} ppm`,
        band: { min: chMin, max: chMax, label: 'Target' },
        decimals: 0,
        unit: 'ppm',
        floorZero: false,
        series: [{ key: 'ch', label: 'Calcium Hardness', color: '#C2410C' }],
      },
      {
        id: 'cya',
        title: 'Cyanuric Acid / CYA (ppm)',
        targetLabel: `Target: ${cyaMin}\u2013${cyaMax} ppm`,
        band: { min: cyaMin, max: cyaMax, label: 'Target' },
        decimals: 0,
        unit: 'ppm',
        floorZero: true,
        series: [{ key: 'cya', label: 'CYA', color: '#005F73' }],
      },
      {
        id: 'temp',
        title: 'Water Temperature (\u00b0F)',
        targetLabel: 'Cold Guard < 65\u00b0F \u00b7 Summer \u2265 80\u00b0F',
        band: { min: 65, max: 85, label: 'Swim Band' },
        refLines: [
          {
            value: 65,
            label: '65\u00b0F Cold Guard',
            color: '#003D99',
            dashArray: '6 4',
          },
          {
            value: 80,
            label: '80\u00b0F Summer',
            color: '#C2410C',
            dashArray: '10 3 2 3',
          },
        ],
        decimals: 1,
        unit: '\u00b0F',
        floorZero: false,
        series: [{ key: 'tempF', label: 'Water Temp', color: '#C2410C' }],
      },
      {
        id: 'flow',
        title: 'Skimmer Flow',
        targetLabel: 'Ideal 20\u201325 GPM (Low Flow \u2264 10)',
        band: { min: 20, max: 25, label: 'Ideal' },
        refLines: [
          {
            value: 10,
            label: 'Low Flow Action Needed (10 GPM)',
            color: '#C2410C',
            dashArray: '10 3 2 3',
          },
          {
            value: 20,
            label: 'Ideal Min (20 GPM)',
            color: '#003D99',
            dashArray: '6 4',
          },
        ],
        decimals: 1,
        unit: ' GPM',
        floorZero: true,
        series: [{ key: 'flow', label: 'Skimmer Flow', color: '#003D99' }],
      },
    ];
  }, [filteredPoints, selectedFcMode, targets]);

  const latestShortDate =
    filteredPoints.length > 0
      ? formatPoolShortDate(
          filteredPoints[filteredPoints.length - 1].ts,
          filteredPoints[filteredPoints.length - 1].shortDate
        )
      : '';

  return (
    <div className="cw-sheet-wrap">
      <div className="header">
        <div>
          <h1>Pool Health Charts</h1>
          <p>
            {poolName} &middot; Interactive time-series charts rendered from your WaterGuru log
            (Las Vegas time, PST/PDT)
          </p>
        </div>
        <div className="cw-header-actions">
          <span className="readonly-pill">High-Contrast Patterns + Shapes</span>
        </div>
      </div>

      <div className="panel cw-charts-panel">
        <div className="cw-print-only cw-charts-print-summary">
          Window: {WINDOW_OPTIONS.find((o) => o.days === selectedDays)?.label ?? 'All'} &middot; FC
          Band: {selectedFcMode.charAt(0).toUpperCase() + selectedFcMode.slice(1)} &middot;{' '}
          {filteredPoints.length} reading{filteredPoints.length === 1 ? '' : 's'}
          {latestShortDate ? ` \u00b7 Latest: ${latestShortDate}` : ''}
        </div>
        <div className="cw-charts-toolbar">
          <div className="cw-toolbar-group" role="group" aria-label="Time range">
            <span className="cw-toolbar-label">Window</span>
            {WINDOW_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                className={`cw-seg-btn${selectedDays === opt.days ? ' active' : ''}`}
                onClick={() => setSelectedDays(opt.days)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="cw-toolbar-group" role="group" aria-label="Free Chlorine target season">
            <span className="cw-toolbar-label">FC Band</span>
            {(['auto', 'winter', 'summer'] as FcMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`cw-seg-btn${selectedFcMode === mode ? ' active' : ''}`}
                onClick={() => setSelectedFcMode(mode)}
              >
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>

          <div className="cw-toolbar-group" role="group" aria-label="Chart overlays">
            <button
              type="button"
              className={`cw-seg-btn${showDoses ? ' active' : ''}`}
              aria-pressed={showDoses}
              onClick={() => setShowDoses((prev) => !prev)}
            >
              &#9670; Show Doses{completions.length > 0 ? ` (${completions.length})` : ''}
            </button>
            <button
              type="button"
              className={`cw-seg-btn${showWeatherOverlay ? ' active' : ''}`}
              aria-pressed={showWeatherOverlay}
              onClick={() => setShowWeatherOverlay((prev) => !prev)}
              title="Overlay Peak UV Index and Max Wind Gusts (mph) on FC & pH charts"
            >
              Weather Overlay
            </button>
          </div>

          <div className="cw-points-summary">
            {filteredPoints.length} reading{filteredPoints.length === 1 ? '' : 's'}
            {latestShortDate ? ` \u00b7 Latest: ${latestShortDate}` : ''}
          </div>
        </div>

        {filteredPoints.length === 0 ? (
          <div className="empty-state">
            <h2>No chart data available yet</h2>
            <p>Once WaterGuru readings are logged to your sheet, trend charts will appear here.</p>
          </div>
        ) : (
          <div className="cw-charts-grid">
            {chartConfigs.map((cfg) => (
              <SingleChartCard
                key={cfg.id}
                cfg={cfg}
                points={filteredPoints}
                completions={completions}
                showDoses={showDoses}
                weatherByDate={weatherByDate}
                showWeatherOverlay={showWeatherOverlay}
                onToggleWeatherOverlay={() => setShowWeatherOverlay((prev) => !prev)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
