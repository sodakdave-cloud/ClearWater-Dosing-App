import { useMemo, useState } from 'react';
import type { DoseCompletionRecord } from '../services/reorderApi';
import { getChartChemicalKinds, getShortChemicalBadge } from '../utils/dosingAnalytics';
import { classifyChemical } from '../utils/dosingWait';
import { isSkippedText } from '../utils/skippedStatus';
import { formatPoolShortDate, formatPoolTimestamp, parseTimestampMs } from '../utils/time';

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
}

interface ChartRefLine {
  value: number;
  label: string;
  color: string;
}

interface ChartConfig {
  id: string;
  title: string;
  targetLabel: string;
  band?: { min: number; max: number };
  idealBand?: { min: number; max: number };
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
}

interface PlottedDoseMarker {
  record: DoseCompletionRecord;
  ts: number;
  x: number;
  shortBadge: string;
}

const WINDOW_OPTIONS = [
  { days: 30, label: '30D' },
  { days: 90, label: '90D' },
  { days: 180, label: '180D' },
  { days: 365, label: '365D' },
  { days: 0, label: 'All' },
];

type FcMode = 'auto' | 'winter' | 'summer';

function formatValue(val: number | null | undefined, decimals: number, unit: string, showPlus?: boolean): string {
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
}: {
  cfg: ChartConfig;
  points: ChartPoint[];
  completions?: DoseCompletionRecord[];
  showDoses?: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredDoseIdx, setHoveredDoseIdx] = useState<number | null>(null);

  const W = 760;
  const H = 240;
  const pad = { top: 20, right: 20, bottom: 32, left: 52 };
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

  const primarySeries = cfg.series[0];
  const latestVal = getLatestNumeric(points, primarySeries.key);
  const showPlus = cfg.id === 'lsi';

  const hoveredPoint = hoveredIdx !== null ? points[hoveredIdx] : null;
  const hoveredDose = hoveredDoseIdx !== null ? doseMarkers[hoveredDoseIdx] ?? null : null;

  return (
    <div className="cw-chart-card">
      <div className="cw-chart-card-head">
        <div>
          <div className="cw-chart-title">{cfg.title}</div>
          <div className="cw-chart-target">{cfg.targetLabel}</div>
        </div>
        <div className="cw-chart-latest">
          <span className="cw-chart-latest-label">Latest</span>
          <span className="cw-chart-latest-val">
            {formatValue(latestVal, cfg.decimals, cfg.unit, showPlus)}
          </span>
        </div>
      </div>

      {(cfg.series.length > 1 || doseMarkers.length > 0) && (
        <div className="cw-chart-legend">
          {cfg.series.map((s) => (
            <span key={s.key} className="cw-chart-legend-item">
              <svg width="18" height="8" aria-hidden="true">
                <line
                  x1="0"
                  y1="4"
                  x2="18"
                  y2="4"
                  stroke={s.color}
                  strokeWidth="2.5"
                  strokeDasharray={s.dashed ? '4 3' : undefined}
                />
              </svg>
              <span>{s.label}</span>
            </span>
          ))}
          {doseMarkers.length > 0 && (
            <span className="cw-chart-legend-item cw-chart-legend-dose">
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <polygon points="6,1 11,6 6,11 1,6" fill="#0f172a" stroke="#ffffff" strokeWidth="1" />
              </svg>
              <span>Logged Dose ({doseMarkers.length})</span>
            </span>
          )}
        </div>
      )}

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
                  stroke="#e2e8f0"
                  strokeWidth="1"
                />
                <text
                  x={pad.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#64748b"
                >
                  {formatValue(tickVal, cfg.decimals, '', showPlus)}
                </text>
              </g>
            );
          })}

          {/* Target band */}
          {cfg.band && (
            <rect
              x={pad.left}
              y={toY(cfg.band.max)}
              width={plotW}
              height={Math.max(1, toY(cfg.band.min) - toY(cfg.band.max))}
              fill="#0ea5e9"
              fillOpacity="0.11"
            />
          )}

          {/* Ideal band */}
          {cfg.idealBand && (
            <rect
              x={pad.left}
              y={toY(cfg.idealBand.max)}
              width={plotW}
              height={Math.max(1, toY(cfg.idealBand.min) - toY(cfg.idealBand.max))}
              fill="#10b981"
              fillOpacity="0.14"
            />
          )}

          {/* Reference lines */}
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
                  strokeWidth="1.25"
                  strokeDasharray="4 4"
                  opacity="0.75"
                />
                <text
                  x={W - pad.right - 4}
                  y={y - 4}
                  textAnchor="end"
                  fontSize="10"
                  fontWeight="600"
                  fill={ref.color}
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
              stroke="#94a3b8"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {/* Series paths & points */}
          {cfg.series.map((s) => {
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
                    strokeWidth={s.dashed ? 1.8 : 2.4}
                    strokeDasharray={s.dashed ? '5 4' : undefined}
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
                  return (
                    <circle
                      key={idx}
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 5.5 : 3.2}
                      fill={pt.suspicious ? '#dc2626' : s.color}
                      stroke="#ffffff"
                      strokeWidth="1.5"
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
            const cy = pad.top + 8;
            const r = isSelected ? 6.5 : 5;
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
                  stroke={isSelected ? '#0369a1' : '#0f172a'}
                  strokeWidth={isSelected ? 2 : 1.35}
                  strokeDasharray="3 3"
                  opacity={isSelected ? 0.95 : 0.6}
                />
                <polygon
                  points={`${marker.x},${cy - r} ${marker.x + r},${cy} ${marker.x},${cy + r} ${marker.x - r},${cy}`}
                  fill={isSelected ? '#0369a1' : '#0f172a'}
                  stroke="#ffffff"
                  strokeWidth="1.5"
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
              fontSize="11"
              fill="#64748b"
            >
              {formatPoolShortDate(points[idx].ts, points[idx].shortDate)}
            </text>
          ))}
        </svg>
      </div>

      <div className="cw-chart-readout">
        {hoveredDose ? (
          <span className="cw-chart-dose-readout">
            <strong>Dose Logged &middot; {formatPoolTimestamp(hoveredDose.ts)}</strong>
            {' \u2014 '}
            {hoveredDose.record.chemical}
            {hoveredDose.record.amount ? ` (${hoveredDose.record.amount})` : ''}
            {hoveredDose.record.completedBy ? ` \u00b7 by ${hoveredDose.record.completedBy}` : ''}
            {hoveredDose.record.comment ? ` \u00b7 "${hoveredDose.record.comment}"` : ''}
          </span>
        ) : hoveredPoint ? (
          <>
            <strong>{formatPoolTimestamp(hoveredPoint.ts, hoveredPoint.label)}</strong>
            <span>
              {cfg.series
                .map(
                  (s) =>
                    `${s.label}: ${formatValue(hoveredPoint[s.key], cfg.decimals, cfg.unit, showPlus)}`
                )
                .join(' \u00b7 ')}
            </span>
          </>
        ) : (
          <span className="cw-chart-readout-hint">
            Hover or tap any point{doseMarkers.length > 0 ? ' or dose diamond (\u25c6)' : ''} to
            inspect details.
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
}: ChartsSectionProps) {
  const [selectedDays, setSelectedDays] = useState<number>(365);
  const [selectedFcMode, setSelectedFcMode] = useState<FcMode>('auto');
  const [showDoses, setShowDoses] = useState<boolean>(true);

  const allPoints = useMemo(
    () => (Array.isArray(chartRows?.points) ? chartRows.points : []),
    [chartRows]
  );

  const targets = useMemo(() => chartRows?.targets ?? {}, [chartRows]);

  const filteredPoints = useMemo(() => {
    if (!selectedDays || selectedDays <= 0) return allPoints;
    const cutoff = Date.now() - selectedDays * 86400000;
    const out = allPoints.filter((p) => p.ts >= cutoff);
    return out.length > 0 ? out : allPoints;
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
        band: { min: fcBand.min, max: fcBand.max },
        decimals: 1,
        unit: 'ppm',
        floorZero: true,
        series: [{ key: 'fc', label: 'Free Chlorine', color: '#0284c7' }],
      },
      {
        id: 'ph',
        title: 'pH Balance',
        targetLabel: `Acceptable: ${phMin}\u2013${phMax} (Ideal 7.5\u2013${phMax})`,
        band: { min: phMin, max: phMax },
        idealBand: { min: 7.5, max: phMax },
        decimals: 2,
        unit: '',
        floorZero: false,
        series: [{ key: 'ph', label: 'pH', color: '#7c3aed' }],
      },
      {
        id: 'lsi',
        title: 'Langelier Saturation Index (LSI)',
        targetLabel: 'Target: -0.30 to +0.30',
        band: { min: -0.3, max: 0.3 },
        refLines: [{ value: 0, label: '0.00 Balanced', color: '#0369a1' }],
        decimals: 2,
        unit: '',
        floorZero: false,
        series: [{ key: 'lsi', label: 'LSI', color: '#0284c7' }],
      },
      {
        id: 'alk',
        title: 'Alkalinity (ppm)',
        targetLabel: `Carb Alk Target: ${taMin}\u2013${taMax} ppm`,
        band: { min: taMin, max: taMax },
        decimals: 0,
        unit: 'ppm',
        floorZero: true,
        series: [
          { key: 'carbAlk', label: 'Carbonate Alk', color: '#0284c7' },
          { key: 'ta', label: 'Raw WaterGuru TA', color: '#94a3b8', dashed: true },
        ],
      },
      {
        id: 'ch',
        title: 'Calcium Hardness (ppm)',
        targetLabel: `Target: ${chMin}\u2013${chMax} ppm`,
        band: { min: chMin, max: chMax },
        decimals: 0,
        unit: 'ppm',
        floorZero: false,
        series: [{ key: 'ch', label: 'Calcium Hardness', color: '#d97706' }],
      },
      {
        id: 'cya',
        title: 'Cyanuric Acid / CYA (ppm)',
        targetLabel: `Target: ${cyaMin}\u2013${cyaMax} ppm`,
        band: { min: cyaMin, max: cyaMax },
        decimals: 0,
        unit: 'ppm',
        floorZero: true,
        series: [{ key: 'cya', label: 'CYA', color: '#0284c7' }],
      },
      {
        id: 'temp',
        title: 'Water Temperature (\u00b0F)',
        targetLabel: 'Cold Guard < 65\u00b0F \u00b7 Summer \u2265 80\u00b0F',
        band: { min: 65, max: 85 },
        refLines: [
          { value: 65, label: '65\u00b0F Cold Guard', color: '#0284c7' },
          { value: 80, label: '80\u00b0F Summer', color: '#ea580c' },
        ],
        decimals: 1,
        unit: '\u00b0F',
        floorZero: false,
        series: [{ key: 'tempF', label: 'Water Temp', color: '#ea580c' }],
      },
      {
        id: 'flow',
        title: 'Skimmer Flow',
        targetLabel: 'Ideal 20–25 GPM (Low Flow ≤ 10)',
        band: { min: 20, max: 25 },
        refLines: [
          { value: 10, label: 'Low Flow Action Needed (10 GPM)', color: '#dc2626' },
          { value: 20, label: 'Ideal Min (20 GPM)', color: '#0284c7' },
        ],
        decimals: 1,
        unit: ' GPM',
        floorZero: true,
        series: [{ key: 'flow', label: 'Skimmer Flow', color: '#0891b2' }],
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
          <span className="readonly-pill">Interactive SVG + Target Bands</span>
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

          <div className="cw-toolbar-group" role="group" aria-label="Dose markers overlay">
            <button
              type="button"
              className={`cw-seg-btn${showDoses ? ' active' : ''}`}
              aria-pressed={showDoses}
              onClick={() => setShowDoses((prev) => !prev)}
            >
              &#9670; Show Doses{completions.length > 0 ? ` (${completions.length})` : ''}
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
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
