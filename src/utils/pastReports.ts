import type { ChartPoint } from '../components/ChartsSection';
import {
  simulateWaterGuruReport,
  type SimulatedReportResult,
  type SimulatorSeasonMode,
  type WaterGuruSimInputs,
} from '../components/ReportSimulatorCard';
import type { DoseCompletionRecord } from '../services/reorderApi';
import { evaluatePostDoseReading, type PostDoseEvaluation } from './dosingAnalytics';
import { formatPoolTimestamp, parseTimestampMs } from './time';

export interface PastReportOverride {
  fc?: string;
  ph?: string;
  ta?: string;
  ch?: string;
  cya?: string;
  tempF?: string;
  flow?: string;
  seasonMode?: SimulatorSeasonMode;
  suspicious?: boolean;
  adminNote?: string;
  updatedBy?: string;
  updatedAtISO?: string;
}

export interface ReconstructedPastReport {
  point: ChartPoint;
  report: SimulatedReportResult;
  effectiveInputs: WaterGuruSimInputs;
  matchedCompletions: Record<number, DoseCompletionRecord>;
  postDoseEvaluation: PostDoseEvaluation | null;
  override: PastReportOverride | null;
  hasAdminOverride: boolean;
}

export function getPastReportOverrideKey(ts: number): string {
  return `past-report:${Math.round(ts)}`;
}

export function parsePastReportOverride(raw: string | undefined): PastReportOverride | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const str = (k: string): string | undefined =>
      typeof obj[k] === 'string' && obj[k].trim() ? obj[k].trim() : undefined;
    const rawSeason = str('seasonMode');
    const seasonMode: SimulatorSeasonMode | undefined =
      rawSeason === 'summer' || rawSeason === 'winter' || rawSeason === 'auto'
        ? rawSeason
        : undefined;
    const out: PastReportOverride = {
      ...(str('fc') ? { fc: str('fc') } : {}),
      ...(str('ph') ? { ph: str('ph') } : {}),
      ...(str('ta') ? { ta: str('ta') } : {}),
      ...(str('ch') ? { ch: str('ch') } : {}),
      ...(str('cya') ? { cya: str('cya') } : {}),
      ...(str('tempF') ? { tempF: str('tempF') } : {}),
      ...(str('flow') ? { flow: str('flow') } : {}),
      ...(seasonMode ? { seasonMode } : {}),
      ...(typeof obj.suspicious === 'boolean' ? { suspicious: obj.suspicious } : {}),
      ...(str('adminNote') ? { adminNote: str('adminNote') } : {}),
      ...(str('updatedBy') ? { updatedBy: str('updatedBy') } : {}),
      ...(str('updatedAtISO') ? { updatedAtISO: str('updatedAtISO') } : {}),
    };
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

export function buildInputsFromChartPoint(
  point: ChartPoint,
  override?: PastReportOverride | null
): WaterGuruSimInputs {
  const seasonLower = (point.season || '').toLowerCase();
  const baseSeasonMode: WaterGuruSimInputs['seasonMode'] = seasonLower.includes('summer')
    ? 'summer'
    : seasonLower.includes('winter')
      ? 'winter'
      : 'auto';

  const base: WaterGuruSimInputs = {
    fc: typeof point.fc === 'number' && Number.isFinite(point.fc) ? point.fc.toFixed(2) : '2.5',
    ph: typeof point.ph === 'number' && Number.isFinite(point.ph) ? point.ph.toFixed(2) : '7.6',
    ta:
      typeof point.ta === 'number' && Number.isFinite(point.ta)
        ? String(Math.round(point.ta))
        : '96',
    ch:
      typeof point.ch === 'number' && Number.isFinite(point.ch)
        ? String(Math.round(point.ch))
        : '270',
    cya:
      typeof point.cya === 'number' && Number.isFinite(point.cya)
        ? String(Math.round(point.cya))
        : '35',
    tempF:
      typeof point.tempF === 'number' && Number.isFinite(point.tempF)
        ? point.tempF.toFixed(1)
        : '72',
    flow:
      typeof point.flow === 'number' && Number.isFinite(point.flow)
        ? point.flow.toFixed(1)
        : point.lowFlow
          ? '1.5'
          : '12',
    borates: '50',
    tds: '1000',
    seasonMode: baseSeasonMode,
    suspiciousMode: point.suspicious ? 'on' : 'auto',
    coldWaterSafeguardMode: 'auto',
  };

  if (!override) return base;

  return {
    ...base,
    ...(override.fc ? { fc: override.fc } : {}),
    ...(override.ph ? { ph: override.ph } : {}),
    ...(override.ta ? { ta: override.ta } : {}),
    ...(override.ch ? { ch: override.ch } : {}),
    ...(override.cya ? { cya: override.cya } : {}),
    ...(override.tempF ? { tempF: override.tempF } : {}),
    ...(override.flow ? { flow: override.flow } : {}),
    ...(override.seasonMode ? { seasonMode: override.seasonMode } : {}),
    ...(typeof override.suspicious === 'boolean'
      ? { suspiciousMode: override.suspicious ? 'on' : 'off' }
      : {}),
  };
}

/**
 * Matches logged dose completions belonging to a specific historical WaterGuru reading.
 */
export function matchCompletionsForChartPoint(
  point: ChartPoint,
  allCompletions: DoseCompletionRecord[]
): Record<number, DoseCompletionRecord> {
  const byStep: Record<number, DoseCompletionRecord> = {};
  if (allCompletions.length === 0) return byStep;

  const formattedLabel = formatPoolTimestamp(point.ts, point.label).trim().toLowerCase();
  const rawLabel = (point.label || '').trim().toLowerCase();

  for (const record of allCompletions) {
    const recTsNorm = (record.reportTimestamp || '').trim().toLowerCase();
    const recMs = parseTimestampMs(record.reportTimestamp);

    const exactLabelMatch =
      (recTsNorm && recTsNorm === formattedLabel) ||
      (rawLabel && recTsNorm === rawLabel);
    const closeTimeMatch =
      recMs !== null && Math.abs(recMs - point.ts) <= 10 * 60 * 1000;

    if (exactLabelMatch || closeTimeMatch) {
      byStep[record.stepNumber] = record;
    }
  }

  return byStep;
}

/**
 * Reconstructs a full ClearWater Dosing Report for any historical WaterGuru reading,
 * applying any saved Admin override values.
 */
export function buildPastDosingReport(
  point: ChartPoint,
  prevChronoPoint: ChartPoint | null,
  allCompletions: DoseCompletionRecord[],
  override?: PastReportOverride | null
): ReconstructedPastReport {
  const effectiveInputs = buildInputsFromChartPoint(point, override);
  const report = simulateWaterGuruReport(effectiveInputs, point.ts);
  const matchedCompletions = matchCompletionsForChartPoint(point, allCompletions);
  const postDoseEvaluation =
    allCompletions.length > 0
      ? evaluatePostDoseReading(point, prevChronoPoint, allCompletions)
      : null;

  return {
    point,
    report,
    effectiveInputs,
    matchedCompletions,
    postDoseEvaluation,
    override: override ?? null,
    hasAdminOverride: Boolean(override),
  };
}
