import { getPacificWallClockParts } from './time';

export type PumpSpeedMode = 'high' | 'low' | 'off' | 'unknown';

export interface PumpSpeedInfo {
  mode: PumpSpeedMode;
  label: string;
  shortLabel: string;
  rpmEstimate: string;
  flowDisplay: string | null;
  detail: string;
}

/**
 * Derives pool pump speed / operating mode from the WaterGuru Skimmer Flow reading
 * and Pacific wall-clock schedule for the Hayward SP3220Z1ECM3 2.70 THP VSP:
 * - 10:00–11:00 AM PT: Daily 1-hour High-Speed Clean Mode (10:30 AM WaterGuru test)
 * - 5:00–10:00 PM PT (30 min while dosing): Evening High-Speed Clean Mode
 * - All other hours: 24/7 Low-Speed laminar spa-to-pool spillover
 */
export function derivePumpSpeedInfo(
  flow: number | null | undefined,
  timestampMs?: number | null,
  lowFlow?: boolean | null
): PumpSpeedInfo {
  const hasFlow = typeof flow === 'number' && Number.isFinite(flow);
  const flowDisplay = hasFlow ? flow.toFixed(1) : null;

  let isScheduledDailyClean = false;
  if (typeof timestampMs === 'number' && Number.isFinite(timestampMs)) {
    const parts = getPacificWallClockParts(new Date(timestampMs));
    if (parts) {
      const minutesOfDay = parts.hour * 60 + parts.minute;
      // 10:00 AM – 11:05 AM PT daily high-speed Clean Mode window
      isScheduledDailyClean = minutesOfDay >= 10 * 60 && minutesOfDay <= 11 * 60 + 5;
    }
  }

  if (lowFlow === true || (hasFlow && flow <= 2)) {
    return {
      mode: 'off',
      label: 'Low / Off — Check Pump',
      shortLabel: 'Low / Off',
      rpmEstimate: 'Off / < 1,200 RPM',
      flowDisplay,
      detail:
        'Skimmer flow is critically low (≤ 2). Verify Hayward VSP power and schedule, check skimmer & pump strainer baskets for debris, and confirm water level is at mid-skimmer.',
    };
  }

  if (hasFlow && (flow >= 6 || (isScheduledDailyClean && flow > 2))) {
    return {
      mode: 'high',
      label: 'High Speed · Clean Mode',
      shortLabel: 'High Speed',
      rpmEstimate: '~2,800–3,200 RPM',
      flowDisplay,
      detail:
        'High-speed Clean Mode active — homogenizes connected pool & spa water (Flow OK baseline). Scheduled daily 10:00–11:00 AM PT for the 10:30 AM WaterGuru test, plus 30 min during 5:00–10:00 PM chemical dosing.',
    };
  }

  if (hasFlow && flow > 2) {
    return {
      mode: 'low',
      label: 'Low Speed · 24/7 Spillover',
      shortLabel: 'Low Speed',
      rpmEstimate: '~1,400–1,800 RPM',
      flowDisplay,
      detail:
        'Continuous 24/7 low-speed laminar spa-to-pool spillover circulation. Daily high-speed Clean Mode runs 10:00–11:00 AM PT and for 30 min after evening chemical additions.',
    };
  }

  return {
    mode: 'unknown',
    label: '24/7 Spillover + 10 AM Clean Mode',
    shortLabel: 'Scheduled VSP',
    rpmEstimate: 'VSP Scheduled',
    flowDisplay: null,
    detail:
      'No skimmer flow measurement was included in this report. Pump runs 24/7 low-speed laminar spillover with daily 10:00–11:00 AM PT high-speed Clean Mode and 30 min high-speed mixing during evening dosing.',
  };
}

export interface FlowHistorySample {
  ts?: number | null;
  label?: string | null;
  flow?: number | null;
  lowFlow?: boolean | null;
  suspicious?: boolean | null;
  hidden?: boolean | null;
}

export type FlowRangeStatus = 'ok' | 'warn' | 'low' | 'high' | 'unknown';

export interface WaterGuruFlowTargets {
  min: number;
  max: number;
  lowCutoff: number;
  watchHigh: number;
  scaleMax: number;
  baselineMin: number;
  baselineMax: number;
  sampleCount: number;
  isAutoAdjusted: boolean;
  observedMin: number | null;
  observedMax: number | null;
  medianFlow: number | null;
}

export const WATERGURU_LOW_FLOW_CUTOFF = 10.0;
export const WATERGURU_MIN_FLOW_FLOOR = 15.0;
export const WATERGURU_BASELINE_MIN_FLOW = 20.0;
export const WATERGURU_BASELINE_MAX_FLOW = 25.0;

const MIN_ACCURATE_SAMPLES_FOR_ADJUST = 3;
const FULL_CALIBRATION_SAMPLE_COUNT = 10;

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function getSampleRowKey(sample: Pick<FlowHistorySample, 'ts' | 'label'>): string {
  if (typeof sample.ts === 'number' && Number.isFinite(sample.ts) && sample.ts > 0) {
    return String(Math.round(sample.ts));
  }
  return String(sample.label || '').trim();
}

function quantile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const clampedP = Math.max(0, Math.min(1, p));
  const idx = clampedP * (sortedAsc.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAsc[lo];
  const frac = idx - lo;
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * frac;
}

/**
 * Computes WaterGuru accurate-reading Min & Max Skimmer Flow targets (GPM).
 * WaterGuru recommends ~20–25 GPM during the daily measurement window:
 * - Action Needed (Low Flow): ≤ 10.0 GPM
 * - Watch / Buffer (Low): > 10.0 GPM to < Ideal min
 * - Ideal baseline: 20.0–25.0 GPM (auto-adjusts from accurate non-hidden tests, floored at 15.0 GPM)
 * Strictly ignores any tests hidden in the WaterGuru log as well as low-flow or suspicious tests.
 */
export function deriveWaterGuruFlowTargets(
  samples?: ReadonlyArray<FlowHistorySample> | null,
  hiddenRowKeys?: ReadonlyArray<string> | null
): WaterGuruFlowTargets {
  const hiddenSet = new Set(hiddenRowKeys ?? []);
  const accurateFlows: number[] = [];

  if (samples && samples.length > 0) {
    for (const sample of samples) {
      if (!sample) continue;
      if (sample.hidden === true) continue;
      const key = getSampleRowKey(sample);
      if (key && hiddenSet.has(key)) continue;
      if (sample.lowFlow === true || sample.suspicious === true) continue;
      if (
        typeof sample.flow !== 'number' ||
        !Number.isFinite(sample.flow) ||
        sample.flow <= WATERGURU_LOW_FLOW_CUTOFF
      ) {
        continue;
      }
      accurateFlows.push(sample.flow);
    }
  }

  accurateFlows.sort((a, b) => a - b);
  const sampleCount = accurateFlows.length;
  const observedMin = sampleCount > 0 ? roundOneDecimal(accurateFlows[0]) : null;
  const observedMax = sampleCount > 0 ? roundOneDecimal(accurateFlows[sampleCount - 1]) : null;
  const medianFlow = sampleCount > 0 ? roundOneDecimal(quantile(accurateFlows, 0.5)) : null;

  let min = WATERGURU_BASELINE_MIN_FLOW;
  let max = WATERGURU_BASELINE_MAX_FLOW;
  let isAutoAdjusted = false;

  if (sampleCount >= MIN_ACCURATE_SAMPLES_FOR_ADJUST) {
    const p05 = quantile(accurateFlows, 0.05);
    const p95 = quantile(accurateFlows, 0.95);
    const spread = Math.max(0, p95 - p05);
    const pad = Math.max(0.5, Math.min(2.0, spread * 0.15));

    const calibratedMin = Math.max(WATERGURU_MIN_FLOW_FLOOR, p05 - pad);
    const calibratedMax = Math.max(calibratedMin + 3.0, p95 + pad);

    const blendWeight = Math.min(
      1,
      (sampleCount - (MIN_ACCURATE_SAMPLES_FOR_ADJUST - 1)) /
        (FULL_CALIBRATION_SAMPLE_COUNT - (MIN_ACCURATE_SAMPLES_FOR_ADJUST - 1))
    );

    min = roundOneDecimal(
      WATERGURU_BASELINE_MIN_FLOW * (1 - blendWeight) + calibratedMin * blendWeight
    );
    max = roundOneDecimal(
      WATERGURU_BASELINE_MAX_FLOW * (1 - blendWeight) + calibratedMax * blendWeight
    );

    min = Math.max(WATERGURU_MIN_FLOW_FLOOR, min);
    if (max < min + 3.0) {
      max = roundOneDecimal(min + 3.0);
    }
    isAutoAdjusted = true;
  }

  const span = Math.max(4.0, max - min);
  const watchHigh = roundOneDecimal(max + Math.max(3.0, span * 0.35));
  const scaleMax = roundOneDecimal(watchHigh + Math.max(4.0, span * 0.45));

  return {
    min,
    max,
    lowCutoff: WATERGURU_LOW_FLOW_CUTOFF,
    watchHigh,
    scaleMax,
    baselineMin: WATERGURU_BASELINE_MIN_FLOW,
    baselineMax: WATERGURU_BASELINE_MAX_FLOW,
    sampleCount,
    isAutoAdjusted,
    observedMin,
    observedMax,
    medianFlow,
  };
}

export function evaluateFlowRangeStatus(
  flow: number | null | undefined,
  lowFlow: boolean | null | undefined,
  targets: WaterGuruFlowTargets
): FlowRangeStatus {
  const hasFlow = typeof flow === 'number' && Number.isFinite(flow);
  if (lowFlow === true || (hasFlow && flow <= targets.lowCutoff)) {
    return 'low';
  }
  if (!hasFlow) {
    return 'unknown';
  }
  if (flow < targets.min) {
    return 'warn';
  }
  if (flow <= targets.max) {
    return 'ok';
  }
  if (flow <= targets.watchHigh) {
    return 'warn';
  }
  return 'high';
}

