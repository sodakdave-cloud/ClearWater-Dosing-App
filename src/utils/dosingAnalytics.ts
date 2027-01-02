import type { ChartPoint } from '../components/ChartsSection';
import type { DoseCompletionRecord } from '../services/reorderApi';
import { classifyChemical, type ChemicalKind } from './dosingWait';
import { isSkippedText } from './skippedStatus';
import {
  formatPoolTimeOnly,
  formatPoolTimestamp,
  getNextDayPacificTimeMs,
  getPacificWallClockParts,
  parseTimestampMs,
} from './time';

export const POOL_GALLONS = 13440;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface ParsedDoseAmount {
  kind: ChemicalKind;
  isLiquid: boolean;
  flOz: number | null;
  lb: number | null;
  display: string;
}

/**
 * Parses dose amount strings like:
 * - "26 fl oz (3.2 cups / 760 mL)"
 * - "0.5 gal (64 fl oz)"
 * - "2.5 lb (40 oz / 1134 g)"
 * - "14 oz"
 */
export function parseDoseAmount(
  amountText: string | undefined,
  chemicalText: string | undefined
): ParsedDoseAmount {
  const kind = classifyChemical(chemicalText || '');
  const raw = (amountText || '').trim();
  const isLiquidKind = kind === 'chlorine' || kind === 'acid' || kind === 'cya';

  if (!raw) {
    return { kind, isLiquid: isLiquidKind, flOz: null, lb: null, display: '\u2014' };
  }

  // Try liquid units first if present
  const flOzMatch = raw.match(/(\d+(?:\.\d+)?)\s*fl\s*\.?\s*oz\b/i);
  const galMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:gal|gallons?)\b/i);
  const mlMatch = raw.match(/(\d+(?:\.\d+)?)\s*mL\b/i);
  const cupMatch = raw.match(/(\d+(?:\.\d+)?)\s*cups?\b/i);

  // Dry weight units
  const lbMatch = raw.match(/(\d+(?:\.\d+)?)\s*lbs?\b/i);
  const dryOzMatch = raw.match(/(?<!fl\s)(?<!fl\.\s)\b(\d+(?:\.\d+)?)\s*oz\b/i);
  const gramMatch = raw.match(/(\d+(?:\.\d+)?)\s*g\b/i);

  let flOz: number | null = null;
  let lb: number | null = null;

  if (flOzMatch) {
    flOz = parseFloat(flOzMatch[1]);
  } else if (galMatch) {
    flOz = parseFloat(galMatch[1]) * 128;
  } else if (mlMatch) {
    flOz = parseFloat(mlMatch[1]) / 29.5735;
  } else if (isLiquidKind && cupMatch) {
    flOz = parseFloat(cupMatch[1]) * 8;
  }

  if (lbMatch) {
    lb = parseFloat(lbMatch[1]);
  } else if (!isLiquidKind && dryOzMatch) {
    lb = parseFloat(dryOzMatch[1]) / 16;
  } else if (!isLiquidKind && gramMatch) {
    lb = parseFloat(gramMatch[1]) / 453.592;
  } else if (kind === 'borates' && cupMatch) {
    // Granular boric acid density ~ 0.56 lb per US cup
    lb = parseFloat(cupMatch[1]) * 0.56;
  }

  const isLiquid = flOz !== null ? true : lb !== null ? false : isLiquidKind;
  return {
    kind,
    isLiquid,
    flOz: flOz !== null && Number.isFinite(flOz) ? flOz : null,
    lb: lb !== null && Number.isFinite(lb) ? lb : null,
    display: raw,
  };
}

export function formatElapsedDuration(ms: number): string {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  if (totalMin < 60) {
    return `${totalMin} min`;
  }
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (mins === 0) {
    return hrs === 1 ? '1 hr' : `${hrs} hrs`;
  }
  return `${hrs} hr ${mins} min`;
}

export interface WaitCountdownState {
  readyAtMs: number;
  readyAtLabel: string;
  remainingMs: number;
  remainingLabel: string;
  isReady: boolean;
}

export function computeWaitCountdown(
  prevCompletedAtISO: string,
  waitMinutes: number,
  nowMs: number = Date.now()
): WaitCountdownState | null {
  const completedMs = parseTimestampMs(prevCompletedAtISO);
  if (completedMs === null || !Number.isFinite(waitMinutes) || waitMinutes <= 0) {
    return null;
  }
  const readyAtMs = completedMs + waitMinutes * 60 * 1000;
  const remainingMs = Math.max(0, readyAtMs - nowMs);
  const isReady = remainingMs === 0;
  const readyAtLabel = formatPoolTimeOnly(readyAtMs) || formatPoolTimestamp(readyAtMs);
  return {
    readyAtMs,
    readyAtLabel,
    remainingMs,
    remainingLabel: isReady ? 'Ready' : `${formatElapsedDuration(remainingMs)} left`,
    isReady,
  };
}

/**
 * Returns the mixing / reaction evaluation window (ms) during which a WaterGuru
 * reading can show a post-dose spike, plume, or transition shift.
 */
export function getPostDoseWindowMs(kind: ChemicalKind): number {
  switch (kind) {
    case 'chlorine':
    case 'acid':
    case 'soda_ash':
      return 6 * HOUR_MS;
    case 'baking_soda':
    case 'calcium':
    case 'cya':
    case 'borates':
      return 24 * HOUR_MS;
    default:
      return 6 * HOUR_MS;
  }
}

/**
 * Returns true if a dose completion timestamp falls within the standard
 * evening chemical dosing window: 5:00 PM – 10:00 PM Las Vegas PT.
 */
export function isEveningDosingWindow(completedMs: number): boolean {
  if (!Number.isFinite(completedMs) || completedMs <= 0) return false;
  const p = getPacificWallClockParts(new Date(completedMs));
  return p.hour >= 17 && (p.hour < 22 || (p.hour === 22 && p.minute === 0));
}

/**
 * If a dose was logged during the standard evening dosing window (5:00 PM – 10:00 PM PT),
 * returns the epoch ms of the next day's 10:30 AM PT post-Clean cycle WaterGuru test.
 * Any WaterGuru reading logged before that timestamp is Pre-Mix / Unblended.
 */
export function getEveningDosePreMixEndMs(completedMs: number): number | null {
  if (!isEveningDosingWindow(completedMs)) return null;
  return getNextDayPacificTimeMs(completedMs, 10, 30);
}

export interface PostDoseMatch {
  record: DoseCompletionRecord;
  kind: ChemicalKind;
  completedMs: number;
  elapsedMs: number;
  elapsedLabel: string;
  parameterLabel: string;
  expectedDirection: 'up' | 'down' | 'neutral';
  actualDelta: number | null;
  deltaFormatted: string | null;
  alignment: 'expected' | 'mixing' | 'opposite';
  isEveningPreMix: boolean;
  preMixEndMs: number | null;
}

export interface PostDoseEvaluation {
  status:
    | 'pre_mix_unblended'
    | 'expected_post_dose'
    | 'mixing_window'
    | 'opposite_direction'
    | 'none';
  headline: string;
  summary: string;
  primaryMatch: PostDoseMatch | null;
  matches: PostDoseMatch[];
  preMixUntilLabel?: string;
}

function evaluateSingleDoseAgainstReading(
  record: DoseCompletionRecord,
  completedMs: number,
  reading: ChartPoint,
  prevReading: ChartPoint | null,
  preMixEndMs: number | null,
  isEveningPreMix: boolean
): PostDoseMatch {
  const kind = classifyChemical(record.chemical || '');
  const elapsedMs = Math.max(0, reading.ts - completedMs);
  const elapsedLabel = formatElapsedDuration(elapsedMs);

  let parameterLabel = 'Chemistry';
  let expectedDirection: 'up' | 'down' | 'neutral' = 'neutral';
  let actualDelta: number | null = null;
  let deltaFormatted: string | null = null;
  let alignment: 'expected' | 'mixing' | 'opposite' = 'mixing';

  if (kind === 'chlorine') {
    parameterLabel = 'Free Chlorine';
    expectedDirection = 'up';
    if (
      typeof reading.fc === 'number' &&
      typeof prevReading?.fc === 'number' &&
      Number.isFinite(reading.fc) &&
      Number.isFinite(prevReading.fc)
    ) {
      actualDelta = reading.fc - prevReading.fc;
      deltaFormatted = `${actualDelta >= 0 ? '+' : ''}${actualDelta.toFixed(1)} ppm FC`;
      if (actualDelta >= 0.3) {
        alignment = 'expected';
      } else if (actualDelta <= -0.6) {
        alignment = 'opposite';
      }
    } else if (typeof reading.fc === 'number' && reading.fc >= 4.5 && reading.suspicious) {
      alignment = 'expected';
      deltaFormatted = `${reading.fc.toFixed(1)} ppm FC`;
    }
  } else if (kind === 'acid') {
    parameterLabel = 'pH';
    expectedDirection = 'down';
    if (
      typeof reading.ph === 'number' &&
      typeof prevReading?.ph === 'number' &&
      Number.isFinite(reading.ph) &&
      Number.isFinite(prevReading.ph)
    ) {
      actualDelta = reading.ph - prevReading.ph;
      deltaFormatted = `${actualDelta >= 0 ? '+' : ''}${actualDelta.toFixed(2)} pH`;
      if (actualDelta <= -0.08) {
        alignment = 'expected';
      } else if (actualDelta >= 0.25) {
        alignment = 'opposite';
      }
    } else if (typeof reading.ph === 'number' && reading.ph <= 7.2 && reading.suspicious) {
      alignment = 'expected';
      deltaFormatted = `${reading.ph.toFixed(2)} pH`;
    }
  } else if (kind === 'soda_ash') {
    parameterLabel = 'pH';
    expectedDirection = 'up';
    if (
      typeof reading.ph === 'number' &&
      typeof prevReading?.ph === 'number' &&
      Number.isFinite(reading.ph) &&
      Number.isFinite(prevReading.ph)
    ) {
      actualDelta = reading.ph - prevReading.ph;
      deltaFormatted = `${actualDelta >= 0 ? '+' : ''}${actualDelta.toFixed(2)} pH`;
      if (actualDelta >= 0.08) {
        alignment = 'expected';
      } else if (actualDelta <= -0.25) {
        alignment = 'opposite';
      }
    }
  } else if (kind === 'baking_soda') {
    parameterLabel = 'Alkalinity';
    expectedDirection = 'up';
    if (
      typeof reading.ta === 'number' &&
      typeof prevReading?.ta === 'number' &&
      Number.isFinite(reading.ta) &&
      Number.isFinite(prevReading.ta)
    ) {
      actualDelta = reading.ta - prevReading.ta;
      deltaFormatted = `${actualDelta >= 0 ? '+' : ''}${Math.round(actualDelta)} ppm TA`;
      if (actualDelta >= 4) {
        alignment = 'expected';
      } else if (actualDelta <= -10) {
        alignment = 'opposite';
      }
    }
  } else if (kind === 'calcium') {
    parameterLabel = 'Calcium Hardness';
    expectedDirection = 'up';
    if (
      typeof reading.ch === 'number' &&
      typeof prevReading?.ch === 'number' &&
      Number.isFinite(reading.ch) &&
      Number.isFinite(prevReading.ch)
    ) {
      actualDelta = reading.ch - prevReading.ch;
      deltaFormatted = `${actualDelta >= 0 ? '+' : ''}${Math.round(actualDelta)} ppm CH`;
      if (actualDelta >= 5) {
        alignment = 'expected';
      } else if (actualDelta <= -15) {
        alignment = 'opposite';
      }
    }
  } else if (kind === 'cya') {
    parameterLabel = 'CYA';
    expectedDirection = 'up';
    if (
      typeof reading.cya === 'number' &&
      typeof prevReading?.cya === 'number' &&
      Number.isFinite(reading.cya) &&
      Number.isFinite(prevReading.cya)
    ) {
      actualDelta = reading.cya - prevReading.cya;
      deltaFormatted = `${actualDelta >= 0 ? '+' : ''}${Math.round(actualDelta)} ppm CYA`;
      if (actualDelta >= 3) {
        alignment = 'expected';
      } else if (actualDelta <= -10) {
        alignment = 'opposite';
      }
    }
  }

  return {
    record,
    kind,
    completedMs,
    elapsedMs,
    elapsedLabel,
    parameterLabel,
    expectedDirection,
    actualDelta,
    deltaFormatted,
    alignment,
    isEveningPreMix,
    preMixEndMs,
  };
}

/**
 * Evaluates a WaterGuru reading against logged dosing completions to:
 * 1. Enforce the Mixing-Window Guard Rule: any reading after an evening dose
 *    (5:00 PM – 10:00 PM PT) and before the next day's 10:30 AM PT post-Clean test
 *    is flagged as Pre-Mix / Unblended rather than triggering a duplicate corrective dose.
 * 2. Explain expected post-dose shifts vs. unexplained sensor/cassette anomalies.
 */
export function evaluatePostDoseReading(
  reading: ChartPoint | null | undefined,
  prevReading: ChartPoint | null | undefined,
  completions: DoseCompletionRecord[]
): PostDoseEvaluation {
  if (!reading || !Number.isFinite(reading.ts) || completions.length === 0) {
    return {
      status: 'none',
      headline: '',
      summary: '',
      primaryMatch: null,
      matches: [],
    };
  }

  const matches: PostDoseMatch[] = [];
  for (const rec of completions) {
    if (isSkippedText(rec.comment)) continue;
    const completedMs = parseTimestampMs(rec.completedAtISO);
    if (completedMs === null) continue;
    const elapsedMs = reading.ts - completedMs;
    if (elapsedMs < 0) continue;

    const kind = classifyChemical(rec.chemical || '');
    if (kind === 'non_chemical') continue;

    const preMixEndMs = getEveningDosePreMixEndMs(completedMs);
    const isEveningPreMix = preMixEndMs !== null && reading.ts < preMixEndMs;
    const windowMs = getPostDoseWindowMs(kind);
    if (!isEveningPreMix && elapsedMs > windowMs) continue;

    matches.push(
      evaluateSingleDoseAgainstReading(
        rec,
        completedMs,
        reading,
        prevReading ?? null,
        preMixEndMs,
        isEveningPreMix
      )
    );
  }

  if (matches.length === 0) {
    return {
      status: 'none',
      headline: '',
      summary: '',
      primaryMatch: null,
      matches: [],
    };
  }

  const eveningPreMixMatches = matches
    .filter((m) => m.isEveningPreMix)
    .sort((a, b) => a.elapsedMs - b.elapsedMs);

  if (eveningPreMixMatches.length > 0) {
    const primary = eveningPreMixMatches[0];
    const chemDesc = primary.record.amount
      ? `${primary.record.chemical} (${primary.record.amount})`
      : primary.record.chemical;
    const byPart = primary.record.completedBy ? ` by ${primary.record.completedBy}` : '';
    const timePart = formatPoolTimestamp(primary.completedMs, primary.record.completedAtISO);
    const untilLabel = primary.preMixEndMs
      ? formatPoolTimestamp(primary.preMixEndMs)
      : 'next 10:30 AM PT test';
    const deltaPart = primary.deltaFormatted ? ` (${primary.deltaFormatted})` : '';

    return {
      status: 'pre_mix_unblended',
      headline: 'Pre-Mix / Unblended Reading — Hold Corrective Dosing',
      summary: `${chemDesc} was logged during the 5:00–10:00 PM dosing window at ${timePart}${byPart} (${primary.elapsedLabel} before this reading${deltaPart}). Because this WaterGuru reading occurred before the next 10:30 AM PT post-Clean cycle test (${untilLabel}), treat it as Pre-Mix / Unblended and do not add a duplicate corrective dose until after the 10:00 AM high-speed Clean cycle finishes blending.`,
      primaryMatch: primary,
      matches,
      preMixUntilLabel: untilLabel,
    };
  }

  // Prefer matches that actively explain the observed shift, then most recent
  matches.sort((a, b) => {
    const rank = (m: PostDoseMatch) =>
      m.alignment === 'expected' ? 0 : m.alignment === 'mixing' ? 1 : 2;
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return a.elapsedMs - b.elapsedMs;
  });

  const primary = matches[0];
  const chemDesc = primary.record.amount
    ? `${primary.record.chemical} (${primary.record.amount})`
    : primary.record.chemical;
  const byPart = primary.record.completedBy ? ` by ${primary.record.completedBy}` : '';
  const timePart = formatPoolTimestamp(primary.completedMs, primary.record.completedAtISO);
  const deltaPart = primary.deltaFormatted ? ` (${primary.deltaFormatted})` : '';

  if (primary.alignment === 'expected') {
    const headline = reading.suspicious
      ? 'Expected Post-Dose Shift (Explains Suspicious Flag)'
      : 'Expected Post-Dose Shift';
    const summary = `${chemDesc} was logged at ${timePart}${byPart} (${primary.elapsedLabel} before this test). The ${primary.parameterLabel} shift${deltaPart} matches the expected post-dose direction rather than a WaterGuru cassette error — wait for full circulation before re-dosing.`;
    return {
      status: 'expected_post_dose',
      headline,
      summary,
      primaryMatch: primary,
      matches,
    };
  }

  if (primary.alignment === 'opposite' && reading.suspicious) {
    const headline = 'Post-Dose Reading Moved Opposite Expected Direction';
    const summary = `${chemDesc} was logged at ${timePart}${byPart} (${primary.elapsedLabel} earlier), but ${primary.parameterLabel} shifted the opposite way${deltaPart}. Check skimmer flow, WaterGuru cassette seating, or verify manually before dosing.`;
    return {
      status: 'opposite_direction',
      headline,
      summary,
      primaryMatch: primary,
      matches,
    };
  }

  // Within mixing window (especially <= 4h for fast chemicals)
  const headline = reading.suspicious
    ? 'Post-Dose Mixing Window (May Explain Suspicious Flag)'
    : 'Post-Dose Mixing Window';
  const summary = `${chemDesc} was logged at ${timePart}${byPart} (${primary.elapsedLabel} before this test). Chemicals may still be equilibrating — allow full high-speed circulation before acting on transient FC/pH shifts.`;

  return {
    status: 'mixing_window',
    headline,
    summary,
    primaryMatch: primary,
    matches,
  };
}

export interface DoseEffectivenessEntry {
  record: DoseCompletionRecord;
  completedMs: number;
  kind: ChemicalKind;
  parsedAmount: ParsedDoseAmount;
  parameterLabel: string;
  unit: string;
  expectedDelta: number | null;
  actualDelta: number | null;
  efficiencyPct: number | null;
  preValue: number | null;
  postValue: number | null;
  hoursToPostReading: number | null;
}

export interface ChlorineDemandMetrics {
  windowDays: number;
  doseCount: number;
  totalFlOz: number;
  avgFlOzPerDay: number;
  avgPpmPerDay: number;
  isHighDemandAlert: boolean;
  alertNote: string | null;
}

export interface DoseAnalyticsSummary {
  entries: DoseEffectivenessEntry[];
  chlorineAvgEfficiencyPct: number | null;
  chlorineEvaluatedCount: number;
  bleachPotencyWarning: string | null;
  demand14d: ChlorineDemandMetrics;
  demand30d: ChlorineDemandMetrics;
}

/**
 * Computes expected vs actual settled shift for logged doses and rolling
 * 14-day / 30-day Daily Chlorine Demand for the 13,440-gallon Las Vegas pool.
 */
export function analyzeDoseEffectiveness(
  completions: DoseCompletionRecord[],
  points: ChartPoint[],
  nowMs: number = Date.now()
): DoseAnalyticsSummary {
  const sortedPoints = [...points]
    .filter((pt) => Number.isFinite(pt.ts) && !pt.hidden)
    .sort((a, b) => a.ts - b.ts);

  const sortedDoses = completions
    .map((record) => ({
      record,
      completedMs: parseTimestampMs(record.completedAtISO),
    }))
    .filter((item): item is { record: DoseCompletionRecord; completedMs: number } =>
      item.completedMs !== null
    )
    .sort((a, b) => b.completedMs - a.completedMs);

  const entries: DoseEffectivenessEntry[] = [];

  for (const { record, completedMs } of sortedDoses) {
    const parsedAmount = parseDoseAmount(record.amount, record.chemical);
    const kind = parsedAmount.kind;
    if (isSkippedText(record.comment)) {
      entries.push({
        record,
        completedMs,
        kind,
        parsedAmount,
        parameterLabel: '',
        unit: '',
        expectedDelta: null,
        actualDelta: null,
        efficiencyPct: null,
        preValue: null,
        postValue: null,
        hoursToPostReading: null,
      });
      continue;
    }

    let parameterLabel = '';
    let unit = '';
    let expectedDelta: number | null = null;
    let extractVal: ((pt: ChartPoint) => number | null | undefined) | null = null;
    let minPostMs = 4 * HOUR_MS;
    let maxPostMs = 48 * HOUR_MS;

    if (kind === 'chlorine') {
      parameterLabel = 'FC';
      unit = 'ppm';
      // 13,440 gal: 13.44 fl oz of 12.5% liquid chlorine adds +1.0 ppm FC
      expectedDelta = parsedAmount.flOz !== null ? parsedAmount.flOz / 13.44 : null;
      extractVal = (pt) => pt.fc;
    } else if (kind === 'acid') {
      parameterLabel = 'pH';
      unit = '';
      // ~24.8 fl oz of 31.45% Muriatic Acid lowers pH by ~0.40 in 13,440 gal at ~80 ppm TA
      expectedDelta = parsedAmount.flOz !== null ? -(parsedAmount.flOz / 24.8) * 0.4 : null;
      extractVal = (pt) => pt.ph;
    } else if (kind === 'soda_ash') {
      parameterLabel = 'pH';
      unit = '';
      expectedDelta = parsedAmount.lb !== null ? (parsedAmount.lb / 0.5) * 0.2 : null;
      extractVal = (pt) => pt.ph;
    } else if (kind === 'baking_soda') {
      parameterLabel = 'TA';
      unit = 'ppm';
      // 1.88 lb baking soda raises TA by +10 ppm in 13,440 gal
      expectedDelta = parsedAmount.lb !== null ? (parsedAmount.lb / 1.88) * 10 : null;
      extractVal = (pt) => pt.ta;
      minPostMs = 6 * HOUR_MS;
    } else if (kind === 'calcium') {
      parameterLabel = 'CH';
      unit = 'ppm';
      // 1.48 lb 77% calcium chloride raises CH by +10 ppm in 13,440 gal
      expectedDelta = parsedAmount.lb !== null ? (parsedAmount.lb / 1.48) * 10 : null;
      extractVal = (pt) => pt.ch;
      minPostMs = 12 * HOUR_MS;
      maxPostMs = 72 * HOUR_MS;
    } else if (kind === 'cya') {
      parameterLabel = 'CYA';
      unit = 'ppm';
      // ~43 fl oz liquid stabilizer raises CYA by +10 ppm in 13,440 gal
      expectedDelta = parsedAmount.flOz !== null ? (parsedAmount.flOz / 43) * 10 : null;
      extractVal = (pt) => pt.cya;
      minPostMs = 12 * HOUR_MS;
      maxPostMs = 72 * HOUR_MS;
    }

    let preValue: number | null = null;
    let postValue: number | null = null;
    let hoursToPostReading: number | null = null;

    if (extractVal && sortedPoints.length > 0) {
      // Closest reading up to 36h before dose
      for (let i = sortedPoints.length - 1; i >= 0; i -= 1) {
        const pt = sortedPoints[i];
        if (pt.ts > completedMs) continue;
        if (completedMs - pt.ts > 36 * HOUR_MS) break;
        const v = extractVal(pt);
        if (typeof v === 'number' && Number.isFinite(v)) {
          preValue = v;
          break;
        }
      }

      // First settled reading within [minPostMs, maxPostMs] after dose
      // (for 5:00-10:00 PM evening doses, wait until the next day's 10:30 AM PT post-Clean test)
      const eveningPreMixEndMs = getEveningDosePreMixEndMs(completedMs);
      const earliestSettledMs = Math.max(completedMs + minPostMs, eveningPreMixEndMs ?? 0);
      for (let i = 0; i < sortedPoints.length; i += 1) {
        const pt = sortedPoints[i];
        const deltaMs = pt.ts - completedMs;
        if (pt.ts < earliestSettledMs) continue;
        if (deltaMs > maxPostMs) break;
        const v = extractVal(pt);
        if (typeof v === 'number' && Number.isFinite(v)) {
          postValue = v;
          hoursToPostReading = deltaMs / HOUR_MS;
          break;
        }
      }
    }

    const actualDelta =
      preValue !== null && postValue !== null ? postValue - preValue : null;

    let efficiencyPct: number | null = null;
    if (
      actualDelta !== null &&
      expectedDelta !== null &&
      Math.abs(expectedDelta) >= 0.05
    ) {
      // For negative expectedDelta (acid), negative actualDelta yields positive efficiency
      efficiencyPct = Math.round((actualDelta / expectedDelta) * 100);
    }

    entries.push({
      record,
      completedMs,
      kind,
      parsedAmount,
      parameterLabel,
      unit,
      expectedDelta,
      actualDelta,
      efficiencyPct,
      preValue,
      postValue,
      hoursToPostReading,
    });
  }

  // Average chlorine potency over recent evaluated chlorine doses (capped to last 8)
  const evaluatedChlorine = entries
    .filter(
      (e) =>
        !isSkippedText(e.record.comment) &&
        e.kind === 'chlorine' &&
        e.efficiencyPct !== null &&
        e.hoursToPostReading !== null &&
        e.hoursToPostReading <= 26
    )
    .slice(0, 8);

  const chlorineAvgEfficiencyPct =
    evaluatedChlorine.length > 0
      ? Math.round(
          evaluatedChlorine.reduce((acc, item) => acc + (item.efficiencyPct ?? 0), 0) /
            evaluatedChlorine.length
        )
      : null;

  let bleachPotencyWarning: string | null = null;
  if (
    evaluatedChlorine.length >= 2 &&
    chlorineAvgEfficiencyPct !== null &&
    chlorineAvgEfficiencyPct < 65
  ) {
    bleachPotencyWarning = `Recent liquid chlorine doses averaged ${chlorineAvgEfficiencyPct}% of expected FC rise — check jug storage age/heat degradation or elevated organic demand.`;
  }

  const latestSeason =
    sortedPoints.length > 0
      ? String(sortedPoints[sortedPoints.length - 1].season || '').toLowerCase()
      : '';
  const isSummer = latestSeason === 'summer';

  const buildDemand = (windowDays: number): ChlorineDemandMetrics => {
    const cutoff = nowMs - windowDays * DAY_MS;
    const windowDoses = entries.filter(
      (e) =>
        e.kind === 'chlorine' &&
        !isSkippedText(e.record.comment) &&
        e.completedMs >= cutoff &&
        (e.parsedAmount.flOz ?? 0) > 0
    );
    const totalFlOz = windowDoses.reduce((sum, e) => sum + (e.parsedAmount.flOz ?? 0), 0);
    const avgFlOzPerDay = totalFlOz / windowDays;
    const avgPpmPerDay = avgFlOzPerDay / 13.44;
    const highThresholdPpm = isSummer ? 2.5 : 1.2;
    const isHighDemandAlert = windowDoses.length >= 3 && avgPpmPerDay > highThresholdPpm;
    const alertNote = isHighDemandAlert
      ? `Elevated ${windowDays}-day chlorine demand (${avgPpmPerDay.toFixed(2)} ppm/day) — inspect UV/Ozone AOP lamps, brush walls/steps, or check for heat-weakened bleach.`
      : null;

    return {
      windowDays,
      doseCount: windowDoses.length,
      totalFlOz,
      avgFlOzPerDay,
      avgPpmPerDay,
      isHighDemandAlert,
      alertNote,
    };
  };

  return {
    entries,
    chlorineAvgEfficiencyPct,
    chlorineEvaluatedCount: evaluatedChlorine.length,
    bleachPotencyWarning,
    demand14d: buildDemand(14),
    demand30d: buildDemand(30),
  };
}

export type UsageWindow = '7d' | '30d' | 'ytd' | 'all';

export interface ChemicalUsageItem {
  kind: ChemicalKind;
  label: string;
  doseCount: number;
  isLiquid: boolean;
  totalFlOz: number;
  totalLb: number;
  formattedQuantity: string;
  estimatedCost: number;
  unitPriceLabel: string;
}

export interface ChemicalUsageSummary {
  window: UsageWindow;
  totalDoses: number;
  totalEstimatedCost: number;
  items: ChemicalUsageItem[];
  spanDays: number;
  annualizedCostEstimate: number | null;
}

interface ChemCatalogMeta {
  label: string;
  isLiquid: boolean;
  costPerGal?: number;
  costPerLb?: number;
  unitPriceLabel: string;
}

const CHEM_COST_CATALOG: Record<ChemicalKind, ChemCatalogMeta> = {
  chlorine: {
    label: '12.5% Liquid Chlorine',
    isLiquid: true,
    costPerGal: 6.25,
    unitPriceLabel: '~$6.25/gal',
  },
  acid: {
    label: '31.45% Muriatic Acid',
    isLiquid: true,
    costPerGal: 10.5,
    unitPriceLabel: '~$10.50/gal',
  },
  baking_soda: {
    label: 'Baking Soda',
    isLiquid: false,
    costPerLb: 1.15,
    unitPriceLabel: '~$1.15/lb',
  },
  soda_ash: {
    label: 'Soda Ash',
    isLiquid: false,
    costPerLb: 2.5,
    unitPriceLabel: '~$2.50/lb',
  },
  calcium: {
    label: 'Calcium Chloride',
    isLiquid: false,
    costPerLb: 2.25,
    unitPriceLabel: '~$2.25/lb',
  },
  cya: {
    label: 'Liquid Stabilizer (CYA)',
    isLiquid: true,
    costPerGal: 28.0,
    unitPriceLabel: '~$28/gal',
  },
  borates: {
    label: 'Granular Boric Acid',
    isLiquid: false,
    costPerLb: 3.2,
    unitPriceLabel: '~$3.20/lb',
  },
  non_chemical: {
    label: 'Maintenance / Non-Chemical',
    isLiquid: false,
    unitPriceLabel: '',
  },
  other_chemical: {
    label: 'Other Chemical',
    isLiquid: false,
    costPerLb: 2.5,
    unitPriceLabel: '~$2.50/lb',
  },
};

function formatLiquidQuantity(flOz: number): string {
  if (flOz <= 0) return '0 fl oz';
  if (flOz >= 128) {
    const gal = flOz / 128;
    return `${gal.toFixed(2).replace(/\.?0+$/, '')} gal (${Math.round(flOz)} fl oz)`;
  }
  return `${Math.round(flOz)} fl oz`;
}

function formatDryQuantity(lb: number): string {
  if (lb <= 0) return '0 lb';
  if (lb < 1) {
    return `${(lb * 16).toFixed(1).replace(/\.0$/, '')} oz`;
  }
  return `${lb.toFixed(2).replace(/\.?0+$/, '')} lb`;
}

export function summarizeChemicalUsage(
  completions: DoseCompletionRecord[],
  window: UsageWindow,
  nowMs: number = Date.now()
): ChemicalUsageSummary {
  const nowDate = new Date(nowMs);
  const ytdStartMs = Date.UTC(nowDate.getUTCFullYear(), 0, 1);
  const cutoffMs =
    window === '7d'
      ? nowMs - 7 * DAY_MS
      : window === '30d'
        ? nowMs - 30 * DAY_MS
        : window === 'ytd'
          ? ytdStartMs
          : 0;

  const filtered = completions
    .map((rec) => ({
      rec,
      completedMs: parseTimestampMs(rec.completedAtISO),
    }))
    .filter(
      (entry): entry is { rec: DoseCompletionRecord; completedMs: number } =>
        entry.completedMs !== null && entry.completedMs >= cutoffMs
    );

  const buckets = new Map<
    ChemicalKind,
    { doseCount: number; totalFlOz: number; totalLb: number }
  >();

  let minMs = Infinity;
  let maxMs = -Infinity;

  for (const { rec, completedMs } of filtered) {
    if (isSkippedText(rec.comment)) continue;
    const parsed = parseDoseAmount(rec.amount, rec.chemical);
    if (parsed.kind === 'non_chemical') continue;

    if (completedMs < minMs) minMs = completedMs;
    if (completedMs > maxMs) maxMs = completedMs;

    const existing = buckets.get(parsed.kind) ?? {
      doseCount: 0,
      totalFlOz: 0,
      totalLb: 0,
    };
    existing.doseCount += 1;
    if (parsed.flOz !== null) existing.totalFlOz += parsed.flOz;
    if (parsed.lb !== null) existing.totalLb += parsed.lb;
    buckets.set(parsed.kind, existing);
  }

  const order: ChemicalKind[] = [
    'chlorine',
    'acid',
    'baking_soda',
    'soda_ash',
    'calcium',
    'cya',
    'borates',
    'other_chemical',
  ];

  const items: ChemicalUsageItem[] = [];
  let totalEstimatedCost = 0;

  for (const kind of order) {
    const bucket = buckets.get(kind);
    if (!bucket) continue;
    const meta = CHEM_COST_CATALOG[kind];
    let estimatedCost = 0;
    if (meta.isLiquid && meta.costPerGal) {
      estimatedCost = (bucket.totalFlOz / 128) * meta.costPerGal;
    } else if (!meta.isLiquid && meta.costPerLb) {
      estimatedCost = bucket.totalLb * meta.costPerLb;
    }
    totalEstimatedCost += estimatedCost;

    items.push({
      kind,
      label: meta.label,
      doseCount: bucket.doseCount,
      isLiquid: meta.isLiquid,
      totalFlOz: bucket.totalFlOz,
      totalLb: bucket.totalLb,
      formattedQuantity: meta.isLiquid
        ? formatLiquidQuantity(bucket.totalFlOz)
        : formatDryQuantity(bucket.totalLb),
      estimatedCost,
      unitPriceLabel: meta.unitPriceLabel,
    });
  }

  const spanDays =
    Number.isFinite(minMs) && Number.isFinite(maxMs)
      ? Math.max(1, Math.round((Math.max(nowMs, maxMs) - minMs) / DAY_MS))
      : 0;

  const annualizedCostEstimate =
    spanDays >= 14 && totalEstimatedCost > 0
      ? Math.round((totalEstimatedCost / spanDays) * 365)
      : null;

  return {
    window,
    totalDoses: filtered.length,
    totalEstimatedCost,
    items,
    spanDays,
    annualizedCostEstimate,
  };
}

/**
 * Returns which ChemicalKinds affect a given ChartsSection chart ID.
 */
export function getChartChemicalKinds(chartId: string): ChemicalKind[] {
  switch (chartId) {
    case 'fc':
      return ['chlorine'];
    case 'ph':
      return ['acid', 'soda_ash'];
    case 'alk':
      return ['baking_soda', 'acid', 'soda_ash'];
    case 'ch':
      return ['calcium'];
    case 'cya':
      return ['cya'];
    default:
      return [];
  }
}

export function getShortChemicalBadge(kind: ChemicalKind): string {
  switch (kind) {
    case 'chlorine':
      return 'Cl';
    case 'acid':
      return 'Acid';
    case 'soda_ash':
      return 'Soda';
    case 'baking_soda':
      return 'Bicarb';
    case 'calcium':
      return 'Ca';
    case 'cya':
      return 'CYA';
    case 'borates':
      return 'Bor';
    default:
      return 'Dose';
  }
}
