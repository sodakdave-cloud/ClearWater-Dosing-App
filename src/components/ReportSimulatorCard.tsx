import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, FlaskConical, Mail, RotateCcw, Sparkles } from 'lucide-react';
import { formatPoolTimestamp, toPacificDateTimeLocalValue } from '../utils/time';
import {
  readEditTargetFromPencil,
  sanitizeReportHtml,
  stripChemistryRangesSection,
  tagInactiveCardBars,
} from '../utils/sanitize';
import type { ContentEditTarget } from '../utils/contentOverrides';
import { buildSimulatedProductionReportHtml } from '../utils/simulatedReportHtml';
import type { DoseCompletionRecord } from '../services/reorderApi';
import type { PostDoseEvaluation } from '../utils/dosingAnalytics';
import type { DosingWaitSeverity } from '../utils/dosingWait';
import type { FlowHistorySample } from '../utils/pumpSpeed';
import { formatSkippedText, isSkippedText } from '../utils/skippedStatus';
import {
  MarkAllCompleteButton,
  MarkAllCompleteForm,
  MixingWindowBanner,
  StepCompletionControl,
  WaitCountdownBadge,
  type ParsedDosingStep,
} from './DoseCompletionControls';
import { DosingSessionPanel } from './DosingSessionPanel';
import {
  loadDosingAlertPrefs,
  saveDosingAlertPrefs,
  unlockWebAudio,
  type ActiveDosingSession,
  type DosingAlertPrefs,
} from '../utils/dosingAlerts';

export type SimulatorSeasonMode = 'auto' | 'winter' | 'summer';
export type SimulatorTriStateMode = 'auto' | 'on' | 'off';
export type SimulatorValuePreset = 'normal' | 'high' | 'low';

export interface WaterGuruSimInputs {
  fc: string;
  ph: string;
  ta: string;
  ch: string;
  cya: string;
  tempF: string;
  flow: string;
  borates: string;
  tds: string;
  seasonMode: SimulatorSeasonMode;
  suspiciousMode: SimulatorTriStateMode;
  coldWaterSafeguardMode: SimulatorTriStateMode;
}

const POOL_GALLONS = 13440;
const VOL_FACTOR = POOL_GALLONS / 10000;

/** Target defaults that produce a clean Balanced Report (LSI ≈ +0.03, 0 doses needed) */
export const BALANCED_WATERGURU_DEFAULTS: WaterGuruSimInputs = {
  fc: '2.8',
  ph: '7.6',
  ta: '96',
  ch: '270',
  cya: '35',
  tempF: '76',
  flow: '22',
  borates: '50',
  tds: '1000',
  seasonMode: 'auto',
  suspiciousMode: 'auto',
  coldWaterSafeguardMode: 'auto',
};

/** High out-of-range values across all WaterGuru metrics */
export const HIGH_WATERGURU_PRESET: WaterGuruSimInputs = {
  fc: '6.5',
  ph: '8.2',
  ta: '155',
  ch: '420',
  cya: '75',
  tempF: '88',
  flow: '32',
  borates: '75',
  tds: '2600',
  seasonMode: 'auto',
  suspiciousMode: 'auto',
  coldWaterSafeguardMode: 'auto',
};

/** Low out-of-range values across all WaterGuru metrics */
export const LOW_WATERGURU_PRESET: WaterGuruSimInputs = {
  fc: '0.4',
  ph: '6.8',
  ta: '55',
  ch: '170',
  cya: '15',
  tempF: '58',
  flow: '1.5',
  borates: '20',
  tds: '400',
  seasonMode: 'auto',
  suspiciousMode: 'auto',
  coldWaterSafeguardMode: 'auto',
};

type MetricStatus = 'ok' | 'low' | 'high' | 'warn';

interface SimulatedMetricRow {
  key: string;
  label: string;
  valueDisplay: string;
  targetDisplay: string;
  status: MetricStatus;
  statusLabel: string;
  note: string;
}

interface SimulatedDosingStep {
  stepNumber: number;
  category: string;
  chemical: string;
  amount: string;
  reason: string;
  instructions: string;
  pausedBySafeguard?: boolean;
}

export interface SimulatedReportResult {
  generatedAtLabel: string;
  overallStatus: 'balanced' | 'action_required' | 'suspicious';
  overallHeadline: string;
  overallSummary: string;
  activeSeason: 'Winter / Cool' | 'Summer';
  coldGuardActive: boolean;
  lowFlowDetected: boolean;
  suspiciousTriggered: boolean;
  carbAlk: number;
  lsi: number;
  metrics: SimulatedMetricRow[];
  steps: SimulatedDosingStep[];
  safeguards: string[];
  parsedValues: {
    fc: number;
    ph: number;
    ta: number;
    carbAlk: number;
    ch: number;
    cya: number;
    tempF: number;
    flow: number;
    borates: number;
    tds: number;
    lsi: number;
  };
}

function parseFinite(raw: string, fallback: number): number {
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

function calcTempFactor(tempF: number): number {
  const table: [number, number][] = [
    [32, 0.0],
    [37, 0.1],
    [46, 0.2],
    [53, 0.3],
    [60, 0.4],
    [66, 0.5],
    [76, 0.6],
    [84, 0.7],
    [94, 0.8],
    [105, 0.9],
  ];
  if (tempF <= table[0][0]) return table[0][1];
  if (tempF >= table[table.length - 1][0]) return table[table.length - 1][1];
  for (let i = 0; i < table.length - 1; i += 1) {
    const [t0, f0] = table[i];
    const [t1, f1] = table[i + 1];
    if (tempF >= t0 && tempF <= t1) {
      const ratio = (tempF - t0) / (t1 - t0);
      return f0 + ratio * (f1 - f0);
    }
  }
  return 0.6;
}

function calcCyaAlkFactor(ph: number): number {
  if (ph <= 7.0) return 0.22;
  if (ph >= 8.0) return 0.38;
  return 0.22 + ((ph - 7.0) / 1.0) * 0.16;
}

function calcBorateAlkFactor(ph: number): number {
  if (ph <= 7.0) return 0.03;
  if (ph >= 8.0) return 0.14;
  return 0.03 + ((ph - 7.0) / 1.0) * 0.11;
}

function formatFluidOunces(flOz: number): string {
  const roundedOz = Math.max(1, Math.round(flOz));
  const ml = Math.round(roundedOz * 29.5735);
  const cups = (roundedOz / 8).toFixed(1);
  const cupUnit = Number(cups) === 1 ? 'cup' : 'cups';
  return `${roundedOz} fl oz (${cups} ${cupUnit} / ${ml} mL)`;
}

function formatPounds(lbs: number): string {
  const roundedLb = Math.max(0.25, Math.round(lbs * 4) / 4);
  const lbText = roundedLb.toFixed(2).replace(/\.?0+$/, '');
  const oz = (roundedLb * 16).toFixed(1);
  const g = Math.round(roundedLb * 453.592);
  return `${lbText} lb (${oz} oz / ${g} g)`;
}

function formatDryOunces(oz: number): string {
  const roundedOz = Math.max(2, Math.round(oz));
  const lb = (roundedOz / 16).toFixed(2).replace(/\.?0+$/, '');
  const g = Math.round(roundedOz * 28.3495);
  return `${lb} lb (${roundedOz.toFixed(1)} oz / ${g} g)`;
}

export function simulateWaterGuruReport(
  inputs: WaterGuruSimInputs,
  overrideTimestampMs?: number
): SimulatedReportResult {
  const fc = Math.max(0, parseFinite(inputs.fc, 2.8));
  const ph = Math.min(10, Math.max(5.5, parseFinite(inputs.ph, 7.6)));
  const ta = Math.max(0, parseFinite(inputs.ta, 96));
  const ch = Math.max(0, parseFinite(inputs.ch, 270));
  const cya = Math.max(0, parseFinite(inputs.cya, 35));
  const tempF = Math.min(110, Math.max(32, parseFinite(inputs.tempF, 76)));
  const flow = Math.max(0, parseFinite(inputs.flow, 12));
  const borates = Math.max(0, parseFinite(inputs.borates, 50));
  const tds = Math.max(100, parseFinite(inputs.tds, 1000));

  const isSummer =
    inputs.seasonMode === 'summer' || (inputs.seasonMode === 'auto' && tempF >= 80);
  const activeSeason: 'Winter / Cool' | 'Summer' = isSummer ? 'Summer' : 'Winter / Cool';
  const coldGuardActive =
    inputs.coldWaterSafeguardMode === 'on' ||
    (inputs.coldWaterSafeguardMode === 'auto' && tempF < 65);
  const lowFlowDetected = flow <= 2;
  const autoSuspicious = lowFlowDetected || ph < 6.6 || ph > 8.4 || fc > 12;
  const suspiciousTriggered =
    inputs.suspiciousMode === 'on' ||
    (inputs.suspiciousMode === 'auto' && autoSuspicious);

  const carbAlk = Math.max(
    5,
    Math.round(ta - cya * calcCyaAlkFactor(ph) - borates * calcBorateAlkFactor(ph))
  );

  const tf = calcTempFactor(tempF);
  const cf = ch > 0 ? Math.log10(Math.max(10, ch)) - 0.4 : 0.6;
  const af = Math.log10(Math.max(5, carbAlk));
  const tdsFactor = tds >= 2000 ? 12.2 : 12.1;
  const lsi = Math.round((ph + tf + cf + af - tdsFactor) * 100) / 100;

  const fcMin = isSummer ? 2.5 : 1.2;
  const fcMax = isSummer ? 4.5 : 3.0;
  const fcTargetTopOff = isSummer ? 4.5 : 2.8;
  const cyaIdealMin = isSummer ? 40 : 30;
  const cyaTarget = isSummer ? 45 : 35;

  const metrics: SimulatedMetricRow[] = [];
  const steps: SimulatedDosingStep[] = [];
  const safeguards: string[] = [];

  if (lowFlowDetected) {
    safeguards.push(
      `Low Skimmer Flow (${flow.toFixed(1)} ≤ 2): Verify Clean Mode schedule and WaterGuru cassette seating before acting on chemistry readings.`
    );
  }
  if (suspiciousTriggered) {
    safeguards.push(
      inputs.suspiciousMode === 'on'
        ? 'Suspicious Data forced ON in Sandbox: Dosing recommendations are paused for verification.'
        : 'Suspicious Data triggered automatically: Dosing recommendations are paused for verification.'
    );
  }
  if (coldGuardActive) {
    safeguards.push(
      tempF < 65
        ? `Cold-Water Safeguard active (${tempF.toFixed(0)}°F < 65°F): Routine CYA and CH additions are paused until water warms, unless LSI drops below −0.30.`
        : `Cold-Water Safeguard forced ON in Sandbox (${tempF.toFixed(0)}°F): Routine CYA and CH additions are paused until water holds > 65°F for 3 consecutive days, unless LSI drops below −0.30.`
    );
  }

  // 1. Free Chlorine
  let fcStatus: MetricStatus = 'ok';
  let fcStatusLabel = 'In Target';
  let fcNote = isSummer
    ? `Ideal ${fcMin.toFixed(1)}–${fcMax.toFixed(1)} ppm (${activeSeason})`
    : `Winter target 1.0–3.0 ppm (top off at 1.0–1.2 ppm)`;
  if (fc < fcMin) {
    fcStatus = 'low';
    fcStatusLabel = 'Low';
    fcNote = isSummer
      ? `Below ${fcMin.toFixed(1)} ppm ${activeSeason} floor`
      : `Dipped to/below 1.2 ppm winter top-off threshold (target 1.0–3.0 ppm)`;
  } else if (fc > fcMax) {
    fcStatus = 'high';
    fcStatusLabel = 'High';
    fcNote = `Above ${fcMax.toFixed(1)} ppm target — let UV/AOP drift down`;
  }
  metrics.push({
    key: 'fc',
    label: 'Free Chlorine (FC)',
    valueDisplay: `${fc.toFixed(1)} ppm`,
    targetDisplay: isSummer ? `${fcMin.toFixed(1)}–${fcMax.toFixed(1)} ppm` : '1.0–3.0 ppm (top off ≤1.2)',
    status: fcStatus,
    statusLabel: fcStatusLabel,
    note: fcNote,
  });

  // 2. pH
  let phStatus: MetricStatus = 'ok';
  let phStatusLabel = 'In Target';
  let phNote = 'Ideal 7.5–7.7 (target band 7.2–7.7)';
  if (ph < 7.2) {
    phStatus = 'low';
    phStatusLabel = 'Low';
    phNote = 'Below 7.2 — acidic / corrosive risk';
  } else if (ph > 7.7) {
    phStatus = 'high';
    phStatusLabel = 'High';
    phNote = 'Above 7.7 — reduces chlorine efficacy & raises LSI';
  }
  metrics.push({
    key: 'ph',
    label: 'pH',
    valueDisplay: ph.toFixed(2),
    targetDisplay: '7.2–7.7 (Ideal 7.5–7.7)',
    status: phStatus,
    statusLabel: phStatusLabel,
    note: phNote,
  });

  // 3. Carbonate Alkalinity (computed from Raw TA, CYA, Borates)
  let alkStatus: MetricStatus = 'ok';
  let alkStatusLabel = 'In Target';
  let alkNote = `Derived from Raw TA ${ta.toFixed(0)} ppm (adjusted for CYA & Borates)`;
  if (carbAlk < 70) {
    alkStatus = 'low';
    alkStatusLabel = 'Low';
    alkNote = `Raw TA ${ta.toFixed(0)} ppm → Carb Alk below 70 ppm floor`;
  } else if (carbAlk > 100) {
    alkStatus = 'high';
    alkStatusLabel = 'High';
    alkNote = `Raw TA ${ta.toFixed(0)} ppm → pushes pH upward & raises LSI`;
  }
  metrics.push({
    key: 'carbAlk',
    label: 'Carbonate Alkalinity',
    valueDisplay: `${carbAlk} ppm`,
    targetDisplay: '70–100 ppm (Ideal 80)',
    status: alkStatus,
    statusLabel: alkStatusLabel,
    note: alkNote,
  });

  // 4. Calcium Hardness
  let chStatus: MetricStatus = 'ok';
  let chStatusLabel = 'In Target';
  let chNote = 'Protects plaster surface without scaling';
  if (ch < 240) {
    chStatus = coldGuardActive && lsi >= -0.3 ? 'warn' : 'low';
    chStatusLabel = coldGuardActive && lsi >= -0.3 ? 'Paused (<65°F)' : 'Low';
    chNote =
      coldGuardActive && lsi >= -0.3
        ? 'Below 240 ppm — paused by Cold-Water Guard while LSI is safe'
        : 'Below 240 ppm — corrosive to plaster';
  } else if (ch > 300) {
    chStatus = 'high';
    chStatusLabel = 'High';
    chNote = 'Above 300 ppm — scale potential in warm water';
  }
  metrics.push({
    key: 'ch',
    label: 'Calcium Hardness (CH)',
    valueDisplay: `${ch.toFixed(0)} ppm`,
    targetDisplay: '240–300 ppm (Ideal 270)',
    status: chStatus,
    statusLabel: chStatusLabel,
    note: chNote,
  });

  // 5. Cyanuric Acid
  let cyaStatus: MetricStatus = 'ok';
  let cyaStatusLabel = 'In Target';
  let cyaNote = isSummer ? 'Protects FC from desert UV' : 'Low winter UV protection';
  if (cya < 30) {
    cyaStatus = coldGuardActive ? 'warn' : 'low';
    cyaStatusLabel = coldGuardActive ? 'Paused (<65°F)' : 'Low';
    cyaNote = coldGuardActive
      ? 'Below 30 ppm — paused until water warms past 65°F'
      : `Below ${cyaIdealMin} ppm — rapid UV chlorine burn-off`;
  } else if (cya > 50) {
    cyaStatus = 'high';
    cyaStatusLabel = 'High';
    cyaNote = 'Above 50 ppm — consider partial dilution';
  }
  metrics.push({
    key: 'cya',
    label: 'Cyanuric Acid (CYA)',
    valueDisplay: `${cya.toFixed(0)} ppm`,
    targetDisplay: isSummer ? '30–50 ppm (Ideal 40–45)' : '30–50 ppm (Ideal ~30)',
    status: cyaStatus,
    statusLabel: cyaStatusLabel,
    note: cyaNote,
  });

  // 6. LSI
  let lsiStatus: MetricStatus = 'ok';
  let lsiStatusLabel = 'Balanced';
  let lsiNote = 'Plaster & heater heat-exchanger protected';
  if (lsi < -0.3) {
    lsiStatus = 'low';
    lsiStatusLabel = 'Corrosive';
    lsiNote = 'Below −0.30 — aggressive water can etch plaster';
  } else if (lsi > 0.3) {
    lsiStatus = 'high';
    lsiStatusLabel = 'Scale Risk';
    lsiNote = 'Above +0.30 — calcium scale risk on plaster & heater';
  }
  metrics.push({
    key: 'lsi',
    label: 'LSI (Calculated)',
    valueDisplay: `${lsi >= 0 ? '+' : ''}${lsi.toFixed(2)}`,
    targetDisplay: '−0.30 to +0.30 (Ideal 0.00)',
    status: lsiStatus,
    statusLabel: lsiStatusLabel,
    note: lsiNote,
  });

  // 7. Borates
  let borateStatus: MetricStatus = 'ok';
  let borateStatusLabel = 'In Target';
  let borateNote = 'Active pH ceiling buffer & algae suppression';
  if (borates < 40) {
    borateStatus = 'low';
    borateStatusLabel = 'Low';
    borateNote = 'Diluted below 40 ppm — top off with boric acid';
  } else if (borates > 60) {
    borateStatus = 'high';
    borateStatusLabel = 'High';
    borateNote = 'Above 60 ppm target buffer';
  }
  metrics.push({
    key: 'borates',
    label: 'Borate Buffer',
    valueDisplay: `${borates.toFixed(0)} ppm`,
    targetDisplay: '40–60 ppm (Target 50)',
    status: borateStatus,
    statusLabel: borateStatusLabel,
    note: borateNote,
  });

  // 8. Water Temp & Skimmer Flow
  metrics.push({
    key: 'tempFlow',
    label: 'Water Temp & Skimmer Flow',
    valueDisplay: `${tempF.toFixed(0)}°F · Flow ${flow.toFixed(1)} GPM`,
    targetDisplay: 'Ideal 20–25 GPM (Low Flow ≤ 10)',
    status: lowFlowDetected ? 'low' : 'ok',
    statusLabel: lowFlowDetected ? 'Low Flow' : activeSeason,
    note: lowFlowDetected
      ? 'Flow ≤ 2 — verify 10:00 AM Clean Mode / 10:30 AM test alignment and skimmer basket'
      : `TDS ${tds.toFixed(0)} ppm (no salt added) · Normal 10:30 AM mid-Clean flow`,
  });

  // --- Build Ordered Dosing Steps (13,440 gal) ---
  let stepCounter = 1;
  const pushStep = (step: Omit<SimulatedDosingStep, 'stepNumber'>) => {
    steps.push({
      stepNumber: stepCounter++,
      ...step,
      pausedBySafeguard: suspiciousTriggered || step.pausedBySafeguard,
    });
  };

  let addedAcid = false;
  let addedChlorine = false;

  // Step A: pH adjustment first (Muriatic Acid or Soda Ash)
  if (ph > 7.7) {
    addedAcid = true;
    const deltaPh = ph - 7.5;
    const borateMult = 1 + (borates / 50) * 0.15;
    const alkMult = 1 + Math.max(0, carbAlk - 80) / 220;
    const acidOz = deltaPh * 72 * VOL_FACTOR * borateMult * alkMult;
    pushStep({
      category: 'pH Balance',
      chemical: '31.45% Muriatic Acid (20° Baumé)',
      amount: formatFluidOunces(acidOz),
      reason: `${ph.toFixed(2)} -> 7.5${carbAlk > 100 ? ` · helps walk down Carb Alk ${carbAlk} ppm` : ''}`,
      instructions:
        'Pre-dilute muriatic acid separately in a 5-gallon bucket of pool water first (always add acid to water, never water to acid), then pour slowly while walking around the perimeter in front of active wall return jets with the pump running on high. Thoroughly rinse the bucket afterward.',
    });
  } else if (ph < 7.2) {
    const sodaAshOz = (7.5 - ph) * 30 * VOL_FACTOR;
    pushStep({
      category: 'pH Balance',
      chemical: 'Soda Ash (Sodium Carbonate)',
      amount: formatDryOunces(sodaAshOz),
      reason: `${ph.toFixed(2)} -> 7.5`,
      instructions:
        'Pre-dissolve completely in a 5-gallon bucket of pool water first (always add chemical to water), then pour slowly around the perimeter in front of active wall return jets with the pump running on high. Thoroughly rinse the bucket afterward.',
    });
  }

  // Step B: Free Chlorine (12.5% Hasachlor)
  if (fc < fcMin) {
    addedChlorine = true;
    const deltaFc = Math.max(0.5, fcTargetTopOff - fc);
    const bleachOz = deltaFc * 10.24 * VOL_FACTOR;
    pushStep({
      category: 'Free Chlorine',
      chemical: '12.5% Liquid Chlorine (Hasachlor)',
      amount: formatFluidOunces(bleachOz),
      reason: `${fc.toFixed(1)} -> ${fcTargetTopOff.toFixed(1)} ppm · ${activeSeason} target`,
      instructions: addedAcid
        ? 'Wait at least 30 minutes after Muriatic Acid addition with high-speed Clean Mode running, then pre-dilute liquid chlorine separately in a 5-gallon bucket of pool water first and pour slowly in front of active wall return jets during the 5:00–10:00 PM dosing window (keep Clean Mode running 30 min after final addition). Thoroughly rinse the bucket afterward.'
        : 'Pre-dilute liquid chlorine separately in a 5-gallon bucket of pool water first, then pour slowly in front of active wall return jets during the 5:00–10:00 PM dosing window with high-speed Clean Mode running (keep Clean Mode on for 30 min after adding). Thoroughly rinse the bucket afterward.',
    });
  }

  // Step C: Low Carbonate Alkalinity
  if (carbAlk < 70) {
    const bicarbLbs = ((80 - carbAlk) / 10) * 1.5 * VOL_FACTOR;
    pushStep({
      category: 'Carbonate Alkalinity',
      chemical: 'Baking Soda (Sodium Bicarbonate)',
      amount: formatPounds(bicarbLbs),
      reason: `Carb Alk ${carbAlk} -> 80 ppm`,
      instructions:
        'Pre-dissolve completely in a 5-gallon bucket of pool water first, then pour slowly around the perimeter in front of active wall return jets with high-speed circulation. Thoroughly rinse the bucket afterward.',
    });
  }

  // Step D: Calcium Hardness
  if (ch < 240 && (!coldGuardActive || lsi < -0.3)) {
    const calLbs = ((270 - ch) / 10) * 1.25 * VOL_FACTOR;
    pushStep({
      category: 'Calcium Hardness',
      chemical: 'Calcium Chloride (77%)',
      amount: formatPounds(calLbs),
      reason: `${ch.toFixed(0)} -> 270 ppm`,
      instructions:
        'Pre-dissolve completely in a 5-gallon bucket of pool water first (always add calcium chloride to water; solution warms as it dissolves), then pour slowly in front of active wall return jets with the pump running on high, separated from alkalinity/pH chemicals. Thoroughly rinse the bucket afterward.',
    });
  }

  // Step E: Cyanuric Acid
  if (cya < 30 && !coldGuardActive) {
    const cyaLiquidOz = ((cyaTarget - cya) / 8) * 32 * VOL_FACTOR;
    pushStep({
      category: 'Cyanuric Acid (CYA)',
      chemical: 'Liquid Stabilizer (CYA)',
      amount: formatFluidOunces(cyaLiquidOz),
      reason: `${cya.toFixed(0)} -> ${cyaTarget} ppm · ${activeSeason} target`,
      instructions:
        'Shake jug thoroughly, pre-dilute separately in a 5-gallon bucket of pool water first, and pour slowly into the skimmer or in front of active wall return jets during Clean Mode. Thoroughly rinse the bucket afterward.',
    });
  }

  // Step F: Borate Buffer
  if (borates < 40) {
    const boricLbs = (50 - borates) * 0.61;
    pushStep({
      category: 'Borate Buffer',
      chemical: 'Granular Boric Acid',
      amount: formatPounds(boricLbs),
      reason: `${borates.toFixed(0)} -> 50 ppm`,
      instructions:
        'Pre-dissolve completely in a 5-gallon bucket of pool water first (stirring in batches as needed until fully dissolved), then pour slowly around the perimeter in front of active wall return jets with the pump running at high speed. Thoroughly rinse the bucket afterward.',
    });
  }

  if (addedAcid && addedChlorine) {
    safeguards.push(
      'Mandatory Chemical Separation: Acid and Liquid Chlorine are both recommended — wait at least 30 minutes of high-speed circulation between additions and never mix.'
    );
  }

  const outOfRangeCount = metrics.filter((m) => m.status === 'low' || m.status === 'high').length;

  let overallStatus: 'balanced' | 'action_required' | 'suspicious' = 'balanced';
  let overallHeadline = 'Balanced Pool — No Chemicals Needed';
  let overallSummary = `All WaterGuru parameters are within target ranges for your 13,440-gallon pool (${activeSeason}, LSI ${lsi >= 0 ? '+' : ''}${lsi.toFixed(2)}).`;

  if (suspiciousTriggered) {
    overallStatus = 'suspicious';
    overallHeadline = '[SUSPICIOUS DATA] Verification Required Before Dosing';
    overallSummary = `Suspicious reading flagged (${outOfRangeCount} metric${outOfRangeCount === 1 ? '' : 's'} outside target). Hold dosing until flow and cassette seating are verified.`;
  } else if (steps.length > 0 || outOfRangeCount > 0) {
    overallStatus = 'action_required';
    overallHeadline = `Out-of-Balance Report — ${steps.length} Dosing Step${steps.length === 1 ? '' : 's'} Recommended`;
    overallSummary = `${outOfRangeCount} parameter${outOfRangeCount === 1 ? '' : 's'} out of target range (LSI ${lsi >= 0 ? '+' : ''}${lsi.toFixed(2)}). Follow the ordered 13,440-gallon dosing steps below.`;
  }

  return {
    generatedAtLabel: formatPoolTimestamp(
      typeof overrideTimestampMs === 'number' && Number.isFinite(overrideTimestampMs)
        ? overrideTimestampMs
        : new Date()
    ),
    overallStatus,
    overallHeadline,
    overallSummary,
    activeSeason,
    coldGuardActive,
    lowFlowDetected,
    suspiciousTriggered,
    carbAlk,
    lsi,
    metrics,
    steps,
    safeguards,
    parsedValues: {
      fc,
      ph,
      ta,
      carbAlk,
      ch,
      cya,
      tempF,
      flow,
      borates,
      tds,
      lsi,
    },
  };
}

export type SimulatorFastWaitMode = 'all' | 'thirty_min_only' | 'auto';

export const SIMULATED_FAST_WAIT_MINUTES = 5 / 60;

export function resolveSimulatedWaitMinutes(
  nominalMinutes: number,
  mode: SimulatorFastWaitMode = 'auto'
): number {
  if (mode === 'all') return SIMULATED_FAST_WAIT_MINUTES;
  if (mode === 'thirty_min_only') {
    return nominalMinutes === 30 ? SIMULATED_FAST_WAIT_MINUTES : nominalMinutes;
  }
  return nominalMinutes;
}

const SIMULATED_FORCED_PREMIX_EVAL: PostDoseEvaluation = {
  status: 'pre_mix_unblended',
  headline: 'Pre-Mix / Unblended Reading — Hold Corrective Dosing',
  summary:
    'Simulated evening chemical dose (7:30 PM PT) has not finished overnight blending and the 10:00 AM high-speed Clean cycle yet. Treat this reading as Pre-Mix / Unblended and hold duplicate corrective dosing until the 10:30 AM PT post-Clean WaterGuru test.',
  primaryMatch: null,
  matches: [],
  preMixUntilLabel: '10:30 AM PT',
};

interface ReportSimulatorCardProps {
  poolName?: string;
  showAllCardDetails?: boolean;
  onToggleShowAllCardDetails?: (checked: boolean) => void;
  testMode?: boolean;
  isTestModeBusy?: boolean;
  onToggleTestMode?: (nextEnabled: boolean) => void;
  onSimulatedResult?: (summary: {
    modeLabel: string;
    result: SimulatedReportResult;
  }) => void;
  onSendToLatestReport?: (summary: {
    modeLabel: string;
    result: SimulatedReportResult;
  }) => void;
  onOpenSendEmail?: (summary: {
    modeLabel: string;
    result: SimulatedReportResult;
  }) => void;
  flowHistoryPoints?: ReadonlyArray<FlowHistorySample> | null;
  hiddenLogRowKeys?: ReadonlyArray<string> | null;
  preMixMode?: SimulatorTriStateMode;
  onChangePreMixMode?: (mode: SimulatorTriStateMode) => void;
  fastWaitMode?: SimulatorFastWaitMode;
  onChangeFastWaitMode?: (mode: SimulatorFastWaitMode) => void;
}

interface SandboxMountedStepSlot extends ParsedDosingStep {
  slotEl: HTMLElement;
  cardEl: HTMLElement;
}

interface SandboxMountedWaitTimerSlot {
  slotEl: HTMLElement;
  prevStep: number;
  nextStep: number;
  waitMinutes: number;
  severity: DosingWaitSeverity;
}

export function SimulatedReportPreview({
  report,
  poolName = 'Backyard Pool',
  modeBadge = 'sandbox',
  readingTimestampMs,
  enableSandboxCompletion = false,
  showReadOnlyCompletions = false,
  isUnlocked = true,
  editorName = 'Sandbox User',
  showAllCardDetails,
  onToggleShowAllCardDetails,
  controlledCompletions,
  postDoseEvaluation,
  preMixMode = 'auto',
  fastWaitMode = 'auto',
  isAdmin = false,
  contentOverrides,
  flowHistoryPoints,
  hiddenLogRowKeys,
  onEditContent,
  onSaveSingle,
  onUndoSingle,
  onSaveAll,
}: {
  report: SimulatedReportResult;
  poolName?: string;
  modeBadge?: 'sandbox' | 'historical' | 'none';
  readingTimestampMs?: number | null;
  enableSandboxCompletion?: boolean;
  showReadOnlyCompletions?: boolean;
  isUnlocked?: boolean;
  editorName?: string;
  showAllCardDetails?: boolean;
  onToggleShowAllCardDetails?: (checked: boolean) => void;
  controlledCompletions?: Record<number, DoseCompletionRecord>;
  postDoseEvaluation?: PostDoseEvaluation | null;
  preMixMode?: SimulatorTriStateMode;
  fastWaitMode?: SimulatorFastWaitMode;
  isAdmin?: boolean;
  contentOverrides?: Record<string, string>;
  flowHistoryPoints?: ReadonlyArray<FlowHistorySample> | null;
  hiddenLogRowKeys?: ReadonlyArray<string> | null;
  onEditContent?: (target: ContentEditTarget) => void;
  onSaveSingle?: (
    step: ParsedDosingStep,
    completedAtISO: string,
    comment: string
  ) => Promise<boolean>;
  onUndoSingle?: (step: ParsedDosingStep) => Promise<boolean>;
  onSaveAll?: (
    steps: ParsedDosingStep[],
    completedAtISO: string,
    comment: string
  ) => Promise<boolean>;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [localShowPaused, setLocalShowPaused] = useState(false);
  const [sandboxShowSteps, setSandboxShowSteps] = useState(false);
  const [sandboxExpandChemRanges, setSandboxExpandChemRanges] = useState(false);
  const effectiveShowPaused =
    typeof showAllCardDetails === 'boolean' ? showAllCardDetails : localShowPaused;
  const handleTogglePaused = useCallback(
    (next: boolean) => {
      if (onToggleShowAllCardDetails) {
        onToggleShowAllCardDetails(next);
      } else {
        setLocalShowPaused(next);
      }
    },
    [onToggleShowAllCardDetails]
  );

  const [localSandboxCompletions, setLocalSandboxCompletions] = useState<
    Record<number, DoseCompletionRecord>
  >({});
  const sandboxCompletions = controlledCompletions ?? localSandboxCompletions;
  const [sandboxMarkAllOpen, setSandboxMarkAllOpen] = useState(false);

  const [legendToggleSlot, setLegendToggleSlot] = useState<HTMLElement | null>(null);
  const [mixingWindowSlot, setMixingWindowSlot] = useState<HTMLElement | null>(null);
  const [markAllSlot, setMarkAllSlot] = useState<HTMLElement | null>(null);
  const [markAllFormSlot, setMarkAllFormSlot] = useState<HTMLElement | null>(null);
  const [sessionSlot, setSessionSlot] = useState<HTMLElement | null>(null);
  const [stepSlots, setStepSlots] = useState<SandboxMountedStepSlot[]>([]);
  const [waitTimerSlots, setWaitTimerSlots] = useState<SandboxMountedWaitTimerSlot[]>([]);
  const [alertPrefs, setAlertPrefs] = useState<DosingAlertPrefs>(() => loadDosingAlertPrefs());
  const [sandboxSession, setSandboxSession] = useState<ActiveDosingSession | null>(null);

  const processedHtml = useMemo(() => {
    const rawHtml = buildSimulatedProductionReportHtml(report, poolName, {
      modeBadge,
      timestampMs: readingTimestampMs ?? null,
    });
    const tagged = tagInactiveCardBars(
      stripChemistryRangesSection(sanitizeReportHtml(rawHtml)),
      {
        latestTempF: report.parsedValues.tempF,
        consecutiveSummerDays: report.activeSeason === 'Summer' ? 4 : 0,
        latestFlow: report.parsedValues.flow,
        readingTimestampMs: readingTimestampMs ?? null,
        lowFlow: report.lowFlowDetected,
        flowHistoryPoints,
        hiddenLogRowKeys,
        contentOverrides,
      }
    );
    // Prefix slot IDs so sandbox/historical portals never collide with hidden live-report DOM IDs
    return tagged.replace(/\bid="cw-/g, 'id="cw-sb-');
  }, [
    report,
    poolName,
    modeBadge,
    readingTimestampMs,
    flowHistoryPoints,
    hiddenLogRowKeys,
    contentOverrides,
  ]);

  const markup = useMemo(() => ({ __html: processedHtml }), [processedHtml]);

  useLayoutEffect(() => {
    const root = containerRef.current;
    setLegendToggleSlot(root?.querySelector<HTMLElement>('.cw-legend-toggle-slot') ?? null);
    setMixingWindowSlot(root?.querySelector<HTMLElement>('#cw-sb-mixing-window-slot') ?? null);
    setMarkAllSlot(root?.querySelector<HTMLElement>('.cw-dosing-all-slot') ?? null);
    setMarkAllFormSlot(root?.querySelector<HTMLElement>('.cw-dosing-all-form-slot') ?? null);
    setSessionSlot(root?.querySelector<HTMLElement>('.cw-dosing-session-slot') ?? null);

    if (!root) {
      setStepSlots([]);
      setWaitTimerSlots([]);
      return;
    }

    const cards = Array.from(root.querySelectorAll<HTMLElement>('.cw-dosing-card'));
    const discovered: SandboxMountedStepSlot[] = [];
    for (const cardEl of cards) {
      const slotEl = cardEl.querySelector<HTMLElement>('.cw-dosing-complete-slot');
      const stepNumber = parseInt(cardEl.getAttribute('data-step-number') || '', 10);
      if (!slotEl || !Number.isFinite(stepNumber) || stepNumber <= 0) continue;
      const instrEl = cardEl.querySelector<HTMLElement>(':scope > .cw-dosing-instructions');
      const instructions = (
        instrEl?.querySelector<HTMLElement>('.cw-editable-text')?.textContent ||
        instrEl?.textContent ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();
      const displayStepNumber =
        parseInt(cardEl.getAttribute('data-display-step-number') || '', 10) || stepNumber;
      const isPrepStep = cardEl.getAttribute('data-is-prep-step') === 'true';
      discovered.push({
        slotEl,
        cardEl,
        stepNumber,
        displayStepNumber,
        isPrepStep,
        chemical: cardEl.getAttribute('data-chemical') || `Step ${displayStepNumber}`,
        amount: cardEl.getAttribute('data-amount') || '',
        instructions: instructions || undefined,
      });
    }
    setStepSlots(discovered);

    const timerEls = Array.from(root.querySelectorAll<HTMLElement>('.cw-dosing-wait-timer-slot'));
    const discoveredTimers: SandboxMountedWaitTimerSlot[] = [];
    for (const slotEl of timerEls) {
      const prevStep = parseInt(slotEl.getAttribute('data-prev-step') || '', 10);
      const nextStep = parseInt(slotEl.getAttribute('data-next-step') || '', 10);
      const waitMinutes = parseInt(slotEl.getAttribute('data-wait-minutes') || '', 10);
      const rawSeverity = slotEl.getAttribute('data-wait-severity');
      const severity: DosingWaitSeverity =
        rawSeverity === 'critical' || rawSeverity === 'caution' ? rawSeverity : 'standard';
      if (!Number.isFinite(prevStep) || !Number.isFinite(waitMinutes) || waitMinutes <= 0) {
        continue;
      }
      discoveredTimers.push({
        slotEl,
        prevStep,
        nextStep: Number.isFinite(nextStep) ? nextStep : prevStep + 1,
        waitMinutes,
        severity,
      });
    }
    setWaitTimerSlots(discoveredTimers);
  }, [processedHtml]);

  useEffect(() => {
    for (const slot of stepSlots) {
      const comp = sandboxCompletions[slot.stepNumber];
      const isSkipped = Boolean(comp && isSkippedText(comp.comment));
      const isDone = Boolean(comp) && !isSkipped;
      slot.cardEl.classList.toggle('cw-dosing-card-completed', isDone);
      slot.cardEl.classList.toggle('cw-dosing-card-skipped', isSkipped);
    }
  }, [stepSlots, sandboxCompletions]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const isRunning = Boolean(sandboxSession);
    const launcher = root.querySelector<HTMLElement>('.cw-dosing-launcher');
    const startBtn = root.querySelector<HTMLButtonElement>('.cw-prep-start-btn');
    if (launcher && startBtn) {
      launcher.classList.toggle('cw-session-running', isRunning);
      startBtn.classList.toggle('is-running', isRunning);
      startBtn.setAttribute('aria-expanded', String(isRunning));
      startBtn.textContent = isRunning ? 'Dosing Timer Running' : 'Start Adding Chemicals';
    }
    const chemExpandBtn = root.querySelector<HTMLButtonElement>('.cw-chem-expand-btn');
    if (chemExpandBtn) {
      const chemLabel = sandboxExpandChemRanges
        ? 'Shrink Chemistry Ranges'
        : 'Expand Chemistry Ranges';
      chemExpandBtn.setAttribute('aria-expanded', String(sandboxExpandChemRanges));
      chemExpandBtn.setAttribute('aria-label', chemLabel);
      chemExpandBtn.setAttribute('title', chemLabel);
    }
    const stepsExpandBtn = root.querySelector<HTMLButtonElement>('.cw-steps-expand-btn');
    if (stepsExpandBtn) {
      const stepsLabel = sandboxShowSteps ? 'Shrink Dosing Steps' : 'Expand Dosing Steps';
      stepsExpandBtn.setAttribute('aria-expanded', String(sandboxShowSteps));
      stepsExpandBtn.setAttribute('aria-label', stepsLabel);
      stepsExpandBtn.setAttribute('title', stepsLabel);
    }
  }, [sandboxSession, sessionSlot, sandboxExpandChemRanges, sandboxShowSteps]);

  const handleUpdateSandboxAlertPrefs = useCallback((next: DosingAlertPrefs) => {
    setAlertPrefs(next);
    saveDosingAlertPrefs(next);
  }, []);

  const handleReportClick = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;

      const chemExpandBtn = target?.closest<HTMLButtonElement>('.cw-chem-expand-btn');
      if (chemExpandBtn) {
        setSandboxExpandChemRanges((prev) => !prev);
        return;
      }

      const stepsExpandBtn = target?.closest<HTMLButtonElement>('.cw-steps-expand-btn');
      if (stepsExpandBtn) {
        setSandboxShowSteps((prev) => !prev);
        return;
      }

      const pencilBtn = target?.closest<HTMLButtonElement>('.cw-admin-edit-pencil');
      if (pencilBtn) {
        if (!isAdmin || !onEditContent) return;
        const editTarget = readEditTargetFromPencil(pencilBtn);
        if (editTarget) {
          onEditContent(editTarget);
        }
        return;
      }

      const prepStartBtn = target?.closest<HTMLButtonElement>('.cw-prep-start-btn');
      if (prepStartBtn) {
        unlockWebAudio();
        if (enableSandboxCompletion && !sandboxSession) {
          setSandboxShowSteps(false);
          setSandboxExpandChemRanges(false);
          setSandboxSession({
            reportKey: `sandbox:${report.generatedAtLabel}`,
            startedAtMs: Date.now(),
            firedTimerIds: [],
            scheduledPushoverIds: [],
          });
        }
        return;
      }

      const instrBtn = target?.closest<HTMLButtonElement>('.cw-instructions-btn');
      if (instrBtn) {
        const card = instrBtn.closest('.cw-dosing-card');
        if (!card) return;
        const isOpen = card.classList.toggle('cw-instructions-open');
        instrBtn.setAttribute('aria-expanded', String(isOpen));
        return;
      }

      const btn = target?.closest<HTMLButtonElement>('.cw-card-info-btn');
      if (!btn) return;
      const card = btn.closest(
        '.cw-chem-card, .cw-safeguard-card, .cw-dosing-mark-tip, .cw-dosing-launcher, .cw-dosing-card, .cw-dosing-wait-connector, .cw-dosing-prep-card, .cw-dosing-finish-card'
      );
      if (!card) return;
      const isOpen = card.classList.toggle('cw-info-open');
      btn.setAttribute('aria-expanded', String(isOpen));
      btn.setAttribute('title', isOpen ? 'Hide info' : 'More info');
    },
    [enableSandboxCompletion, isAdmin, onEditContent, report.generatedAtLabel, sandboxSession]
  );

  const handleSandboxSaveSingle = useCallback(
    async (
      step: ParsedDosingStep,
      completedAtISO: string,
      comment: string
    ): Promise<boolean> => {
      if (onSaveSingle) {
        return onSaveSingle(step, completedAtISO, comment);
      }
      setLocalSandboxCompletions((prev) => ({
        ...prev,
        [step.stepNumber]: {
          reportTimestamp: report.generatedAtLabel,
          stepNumber: step.stepNumber,
          chemical: step.chemical,
          amount: step.amount,
          completedAtISO,
          completedBy: editorName,
          ...(comment.trim() ? { comment: comment.trim() } : {}),
        },
      }));
      return true;
    },
    [editorName, onSaveSingle, report.generatedAtLabel]
  );

  const handleSandboxUndoSingle = useCallback(
    async (step: ParsedDosingStep): Promise<boolean> => {
      if (onUndoSingle) {
        return onUndoSingle(step);
      }
      setLocalSandboxCompletions((prev) => {
        const next = { ...prev };
        delete next[step.stepNumber];
        return next;
      });
      return true;
    },
    [onUndoSingle]
  );

  const handleSandboxSaveAll = useCallback(
    async (completedAtISO: string, comment: string): Promise<boolean> => {
      if (onSaveAll) {
        const ok = await onSaveAll(stepSlots, completedAtISO, comment);
        if (ok) {
          setSandboxMarkAllOpen(false);
        }
        return ok;
      }
      const cleanedComment = comment.trim();
      const next: Record<number, DoseCompletionRecord> = {};
      for (const slot of stepSlots) {
        next[slot.stepNumber] = {
          reportTimestamp: report.generatedAtLabel,
          stepNumber: slot.stepNumber,
          chemical: slot.chemical,
          amount: slot.amount,
          completedAtISO,
          completedBy: editorName,
          ...(cleanedComment ? { comment: cleanedComment } : {}),
        };
      }
      setLocalSandboxCompletions(next);
      setSandboxMarkAllOpen(false);
      return true;
    },
    [editorName, onSaveAll, report.generatedAtLabel, stepSlots]
  );

  const allCompleted =
    stepSlots.length > 0 && stepSlots.every((slot) => Boolean(sandboxCompletions[slot.stepNumber]));

  const effectivePostDoseEvaluation: PostDoseEvaluation | null | undefined =
    preMixMode === 'off'
      ? postDoseEvaluation?.status === 'pre_mix_unblended'
        ? null
        : postDoseEvaluation
      : preMixMode === 'on'
        ? postDoseEvaluation?.status === 'pre_mix_unblended'
          ? postDoseEvaluation
          : SIMULATED_FORCED_PREMIX_EVAL
        : postDoseEvaluation;

  const isSessionActive = Boolean(enableSandboxCompletion && sandboxSession);
  const compactStepCards = Boolean(isSessionActive && !sandboxShowSteps);
  const shrinkChemRanges = Boolean(isSessionActive && !sandboxExpandChemRanges);

  const effectiveWaitTimers = useMemo(
    () =>
      waitTimerSlots.map((slot) => ({
        ...slot,
        nominalWaitMinutes: slot.waitMinutes,
        waitMinutes: resolveSimulatedWaitMinutes(slot.waitMinutes, fastWaitMode),
      })),
    [waitTimerSlots, fastWaitMode]
  );

  const effectiveFinalCleanMinutes = useMemo(
    () => resolveSimulatedWaitMinutes(30, fastWaitMode),
    [fastWaitMode]
  );

  return (
    <>
      <div
        ref={containerRef}
        className={`cw-report-wrap${effectiveShowPaused ? '' : ' cw-hide-inactive-bars'}${isAdmin ? ' cw-is-admin' : ''}${compactStepCards ? ' cw-compact-step-cards' : ''}${isSessionActive ? ' cw-dosing-session-active' : ''}${shrinkChemRanges ? ' cw-dosing-session-compact-chem' : ''}`}
        onClick={handleReportClick}
        dangerouslySetInnerHTML={markup}
      />
      {mixingWindowSlot && effectivePostDoseEvaluation && effectivePostDoseEvaluation.status !== 'none'
        ? createPortal(
            <MixingWindowBanner evaluation={effectivePostDoseEvaluation} />,
            mixingWindowSlot
          )
        : null}
      {enableSandboxCompletion && markAllSlot && stepSlots.length >= 1
        ? createPortal(
            <MarkAllCompleteButton
              allCompleted={allCompleted}
              isOpen={sandboxMarkAllOpen}
              isBusy={false}
              isGuestDisabled={!isUnlocked}
              onToggleOpen={() => {
                if (!isUnlocked) return;
                setSandboxMarkAllOpen((prev) => !prev);
              }}
            />,
            markAllSlot
          )
        : null}
      {enableSandboxCompletion && isUnlocked && markAllFormSlot && sandboxMarkAllOpen && stepSlots.length >= 1
        ? createPortal(
            <MarkAllCompleteForm
              stepCount={stepSlots.length}
              initialValue={toPacificDateTimeLocalValue(new Date())}
              isBusy={false}
              onSaveAll={handleSandboxSaveAll}
              onCancel={() => setSandboxMarkAllOpen(false)}
            />,
            markAllFormSlot
          )
        : null}
      {enableSandboxCompletion && sessionSlot && sandboxSession && stepSlots.length > 0
        ? createPortal(
            <DosingSessionPanel
              reportKey={`sandbox:${report.generatedAtLabel}`}
              steps={stepSlots}
              waitTimers={effectiveWaitTimers}
              finalCleanWaitMinutes={effectiveFinalCleanMinutes}
              completionsByStep={
                new Map(
                  Object.entries(sandboxCompletions).map(([k, v]) => [Number(k), v])
                )
              }
              session={sandboxSession}
              alertPrefs={alertPrefs}
              auth={null}
              editorName={editorName}
              isBusy={false}
              isSandbox={true}
              isStepsHidden={!sandboxShowSteps}
              onToggleShowSteps={() => setSandboxShowSteps((prev) => !prev)}
              onEndSession={() => {
                setSandboxSession(null);
                setSandboxShowSteps(false);
                setSandboxExpandChemRanges(false);
              }}
              onUpdateSession={(updater) => setSandboxSession((prev) => updater(prev))}
              onUpdateAlertPrefs={handleUpdateSandboxAlertPrefs}
              onQuickCompleteStep={
                isUnlocked
                  ? (step) => handleSandboxSaveSingle(step, new Date().toISOString(), '')
                  : undefined
              }
              onQuickSkipStep={
                isUnlocked
                  ? (step) =>
                      handleSandboxSaveSingle(step, new Date().toISOString(), formatSkippedText(''))
                  : undefined
              }
            />,
            sessionSlot
          )
        : null}
      {enableSandboxCompletion &&
        effectiveWaitTimers.map((timerSlot) => {
          const prevCompletion = sandboxCompletions[timerSlot.prevStep];
          if (!prevCompletion || isSkippedText(prevCompletion.comment)) return null;
          const nextSlot = stepSlots.find((s) => s.stepNumber === timerSlot.nextStep);
          const nextDisplay = nextSlot ? (nextSlot.displayStepNumber ?? nextSlot.stepNumber) : timerSlot.nextStep;
          const nextStepLabel = nextSlot
            ? `Step ${nextDisplay}: ${[nextSlot.chemical, nextSlot.amount].filter(Boolean).join(' — ')}`
            : `Step ${nextDisplay}`;
          return createPortal(
            <WaitCountdownBadge
              key={`sandbox-wait-${report.generatedAtLabel}-${timerSlot.prevStep}-${timerSlot.nextStep}`}
              prevCompletedAtISO={prevCompletion.completedAtISO}
              waitMinutes={timerSlot.waitMinutes}
              nominalWaitMinutes={timerSlot.nominalWaitMinutes}
              severity={timerSlot.severity}
              nextAlreadyCompleted={Boolean(sandboxCompletions[timerSlot.nextStep])}
              nextStepLabel={nextStepLabel}
              alertPrefs={alertPrefs}
            />,
            timerSlot.slotEl
          );
        })}
      {enableSandboxCompletion &&
        stepSlots.map((slot) =>
          createPortal(
            <StepCompletionControl
              key={`sandbox-${report.generatedAtLabel}-step-${slot.stepNumber}`}
              step={slot}
              completion={sandboxCompletions[slot.stepNumber]}
              isUnlocked={isUnlocked}
              isBusy={false}
              onRequestUnlock={async () => true}
              onSave={handleSandboxSaveSingle}
              onUndo={handleSandboxUndoSingle}
            />,
            slot.slotEl
          )
        )}
      {!enableSandboxCompletion &&
        showReadOnlyCompletions &&
        stepSlots.map((slot) => {
          const comp = sandboxCompletions[slot.stepNumber];
          if (!comp) return null;
          const isSkipped = isSkippedText(comp.comment);
          return createPortal(
            <span
              key={`hist-${report.generatedAtLabel}-step-${slot.stepNumber}`}
              className={`cw-dose-completed-badge${isSkipped ? ' is-skipped' : ''}`}
            >
              <span>
                {isSkipped ? 'Skipped' : 'Completed'} &middot;{' '}
                {formatPoolTimestamp(comp.completedAtISO, comp.completedAtISO)}
                {comp.completedBy ? ` · by ${comp.completedBy}` : ''}
              </span>
            </span>,
            slot.slotEl
          );
        })}
      {legendToggleSlot
        ? createPortal(
            <button
              type="button"
              className={`cw-paused-toggle-btn${effectiveShowPaused ? ' active' : ''}`}
              aria-pressed={effectiveShowPaused}
              onClick={() => handleTogglePaused(!effectiveShowPaused)}
            >
              Show Paused
            </button>,
            legendToggleSlot
          )
        : null}
    </>
  );
}

interface SimFieldMeta {
  key: keyof Pick<
    WaterGuruSimInputs,
    'fc' | 'ph' | 'ta' | 'ch' | 'cya' | 'tempF' | 'flow' | 'borates' | 'tds'
  >;
  label: string;
  unit: string;
  targetHint: string;
  step: string;
  min: string;
  max: string;
}

const WATERGURU_FIELD_LIST: SimFieldMeta[] = [
  {
    key: 'fc',
    label: 'Free Chlorine (FC)',
    unit: 'ppm',
    targetHint: 'Target: 1.2–3.0 Winter · 2.5–4.5 Summer',
    step: '0.1',
    min: '0',
    max: '20',
  },
  {
    key: 'ph',
    label: 'pH',
    unit: 'pH',
    targetHint: 'Target: 7.2–7.7 (Ideal 7.5–7.7)',
    step: '0.05',
    min: '5.5',
    max: '9.5',
  },
  {
    key: 'ta',
    label: 'Total Alkalinity (Raw WaterGuru TA)',
    unit: 'ppm',
    targetHint: 'Yields Carb Alk 70–100 (Ideal ~96 raw)',
    step: '1',
    min: '0',
    max: '300',
  },
  {
    key: 'ch',
    label: 'Calcium Hardness (CH)',
    unit: 'ppm',
    targetHint: 'Target: 240–300 (Ideal 270)',
    step: '5',
    min: '0',
    max: '1000',
  },
  {
    key: 'cya',
    label: 'Cyanuric Acid (CYA)',
    unit: 'ppm',
    targetHint: 'Target: 30–50 (Ideal 30–45)',
    step: '1',
    min: '0',
    max: '200',
  },
  {
    key: 'tempF',
    label: 'Water Temperature',
    unit: '°F',
    targetHint: 'Cold Guard < 65°F · Summer ≥ 80°F',
    step: '1',
    min: '32',
    max: '108',
  },
  {
    key: 'flow',
    label: 'Skimmer Flow',
    unit: 'GPM',
    targetHint: 'Ideal 20–25 GPM (Low Flow ≤ 10)',
    step: '0.5',
    min: '0',
    max: '50',
  },
  {
    key: 'borates',
    label: 'Borates (Buffer)',
    unit: 'ppm',
    targetHint: 'Target: 50 ppm (40–60)',
    step: '5',
    min: '0',
    max: '100',
  },
  {
    key: 'tds',
    label: 'Total Dissolved Solids (TDS)',
    unit: 'ppm',
    targetHint: 'Normal < 2,000 ppm (LSI factor)',
    step: '50',
    min: '100',
    max: '6000',
  },
];

export function ReportSimulatorCard({
  poolName = 'Backyard Pool',
  showAllCardDetails,
  onToggleShowAllCardDetails,
  testMode = false,
  isTestModeBusy = false,
  onToggleTestMode,
  onSimulatedResult,
  onSendToLatestReport,
  onOpenSendEmail,
  flowHistoryPoints,
  hiddenLogRowKeys,
  preMixMode,
  onChangePreMixMode,
  fastWaitMode,
  onChangeFastWaitMode,
}: ReportSimulatorCardProps) {
  const [inputs, setInputs] = useState<WaterGuruSimInputs>(() => ({
    ...LOW_WATERGURU_PRESET,
  }));
  const [valuePreset, setValuePreset] = useState<SimulatorValuePreset>('low');
  const [localPreMixMode, setLocalPreMixMode] = useState<SimulatorTriStateMode>('auto');
  const [localFastWaitMode, setLocalFastWaitMode] = useState<SimulatorFastWaitMode>('all');
  const effectivePreMixMode = preMixMode ?? localPreMixMode;
  const effectiveFastWaitMode = fastWaitMode ?? localFastWaitMode;
  const handleChangePreMixMode = (nextMode: SimulatorTriStateMode) => {
    if (onChangePreMixMode) {
      onChangePreMixMode(nextMode);
    } else {
      setLocalPreMixMode(nextMode);
    }
  };
  const handleChangeFastWaitMode = (nextMode: SimulatorFastWaitMode) => {
    if (onChangeFastWaitMode) {
      onChangeFastWaitMode(nextMode);
    } else {
      setLocalFastWaitMode(nextMode);
    }
  };
  const prevAlertModesRef = useRef<{
    suspiciousMode: SimulatorTriStateMode;
    coldWaterSafeguardMode: SimulatorTriStateMode;
    preMixMode: SimulatorTriStateMode;
    fastWaitMode: SimulatorFastWaitMode;
  } | null>(null);
  const allWarningsHidden =
    inputs.suspiciousMode === 'off' &&
    inputs.coldWaterSafeguardMode === 'off' &&
    effectivePreMixMode === 'off' &&
    effectiveFastWaitMode === 'all';
  const handleToggleHideAllWarnings = (checked: boolean) => {
    if (checked) {
      prevAlertModesRef.current = {
        suspiciousMode: inputs.suspiciousMode,
        coldWaterSafeguardMode: inputs.coldWaterSafeguardMode,
        preMixMode: effectivePreMixMode,
        fastWaitMode: effectiveFastWaitMode,
      };
      setInputs((prev) => ({
        ...prev,
        suspiciousMode: 'off',
        coldWaterSafeguardMode: 'off',
      }));
      handleChangePreMixMode('off');
      handleChangeFastWaitMode('all');
    } else {
      const saved = prevAlertModesRef.current;
      const restoreSuspicious =
        saved && saved.suspiciousMode !== 'off' ? saved.suspiciousMode : 'auto';
      const restoreColdWater =
        saved && saved.coldWaterSafeguardMode !== 'off' ? saved.coldWaterSafeguardMode : 'auto';
      const restorePreMix = saved && saved.preMixMode !== 'off' ? saved.preMixMode : 'auto';
      const restoreFastWait = saved ? saved.fastWaitMode : 'all';
      prevAlertModesRef.current = null;
      setInputs((prev) => ({
        ...prev,
        suspiciousMode: restoreSuspicious,
        coldWaterSafeguardMode: restoreColdWater,
      }));
      handleChangePreMixMode(restorePreMix);
      handleChangeFastWaitMode(restoreFastWait);
    }
  };
  const [openInfoTip, setOpenInfoTip] = useState<
    | 'header'
    | 'allValues'
    | 'season'
    | 'suspicious'
    | 'coldWater'
    | 'preMix'
    | 'fastWait'
    | 'hideWarnings'
    | null
  >(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (!openInfoTip) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target || !target.closest(`[data-info-tip="${openInfoTip}"]`)) {
        setOpenInfoTip(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenInfoTip(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openInfoTip]);

  const livePreviewCalc = useMemo(() => simulateWaterGuruReport(inputs), [inputs]);

  const getCurrentModeLabel = (preset: SimulatorValuePreset) =>
    preset === 'high'
      ? 'All High Dry-Run'
      : preset === 'low'
        ? 'All Low Dry-Run'
        : 'Balanced / Custom Dry-Run';

  const handleChangeValuePreset = (presetMode: SimulatorValuePreset) => {
    setValuePreset(presetMode);
    const preset =
      presetMode === 'high'
        ? HIGH_WATERGURU_PRESET
        : presetMode === 'low'
          ? LOW_WATERGURU_PRESET
          : BALANCED_WATERGURU_DEFAULTS;
    const next: WaterGuruSimInputs = {
      ...preset,
      seasonMode: inputs.seasonMode,
      suspiciousMode: inputs.suspiciousMode,
      coldWaterSafeguardMode: inputs.coldWaterSafeguardMode,
    };
    setInputs(next);
    if (previewOpen) {
      const nextReport = simulateWaterGuruReport(next);
      onSimulatedResult?.({
        modeLabel:
          presetMode === 'high'
            ? 'All High Preset'
            : presetMode === 'low'
              ? 'All Low Preset'
              : 'Normal Target Preset',
        result: nextReport,
      });
    }
  };

  const handleResetBalanced = () => {
    setValuePreset('normal');
    const next = { ...BALANCED_WATERGURU_DEFAULTS };
    setInputs(next);
    if (previewOpen) {
      const nextReport = simulateWaterGuruReport(next);
      onSimulatedResult?.({ modeLabel: 'Balanced Target Defaults', result: nextReport });
    }
  };

  const handleFieldChange = (key: SimFieldMeta['key'], value: string) => {
    setInputs((prev) => ({ ...prev, [key]: value }));
  };

  const handleGenerate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPreviewOpen(true);
    onSimulatedResult?.({
      modeLabel: getCurrentModeLabel(valuePreset),
      result: livePreviewCalc,
    });
  };

  const handleTogglePreview = () => {
    setPreviewOpen((prev) => {
      const next = !prev;
      if (next) {
        onSimulatedResult?.({
          modeLabel: getCurrentModeLabel(valuePreset),
          result: livePreviewCalc,
        });
      }
      return next;
    });
  };

  const handleSendToLatest = () => {
    const report = simulateWaterGuruReport(inputs);
    const modeLabel = getCurrentModeLabel(valuePreset);
    onSimulatedResult?.({ modeLabel, result: report });
    onSendToLatestReport?.({ modeLabel, result: report });
  };

  const handleOpenSendEmail = () => {
    const report = simulateWaterGuruReport(inputs);
    const modeLabel = getCurrentModeLabel(valuePreset);
    onSimulatedResult?.({ modeLabel, result: report });
    onOpenSendEmail?.({ modeLabel, result: report });
  };

  return (
    <div className="cw-sim-card">
      <div className="cw-sim-header">
        <div className="cw-sim-title-row" data-info-tip="header">
          <FlaskConical size={18} aria-hidden="true" className="cw-sim-icon" />
          <div className="cw-sim-title-group">
            <h2>
              WaterGuru Dosing Report Simulator{' '}
              <span className="cw-sim-title-tail">
                (Dry-Run)
                <button
                  type="button"
                  className={`cw-card-info-btn${openInfoTip === 'header' ? ' is-open' : ''}`}
                  aria-label="About WaterGuru Dosing Report Simulator"
                  aria-expanded={openInfoTip === 'header'}
                  title="Test Balanced and Out-of-Balance dosing reports using all WaterGuru chemistry inputs for your 13,440-gallon pool."
                  onClick={() =>
                    setOpenInfoTip((prev) => (prev === 'header' ? null : 'header'))
                  }
                >
                  i
                </button>
              </span>
            </h2>
            {openInfoTip === 'header' && (
              <span className="cw-sim-info-popover cw-sim-info-popover-wide" role="note">
                Test Balanced and Out-of-Balance dosing reports using all WaterGuru chemistry inputs
                for your 13,440-gallon pool.
              </span>
            )}
          </div>
        </div>
        <div className="cw-sim-header-actions">
          <span className="cw-sim-sandbox-pill">
            Sandbox Only &middot; Does Not Modify Log or Charts
          </span>
          <div className="cw-sim-header-controls">
            {onToggleTestMode && (
              <label
                className={`cw-sim-flag-label cw-sim-testmode-label${testMode ? ' is-on' : ''}`}
                title={
                  testMode
                    ? 'Test Mode is ON — Apps Script emails and SMS route to test recipients only.'
                    : 'Test Mode is OFF — Apps Script emails and SMS route to live recipients.'
                }
              >
                <input
                  type="checkbox"
                  checked={testMode}
                  disabled={isTestModeBusy}
                  onChange={(e) => onToggleTestMode(e.target.checked)}
                />
                <span>Test Mode {testMode ? '(ON)' : '(OFF)'}</span>
              </label>
            )}
            <button
              type="button"
              className="cw-btn-primary cw-sim-run-btn cw-sim-header-reset-btn"
              onClick={handleResetBalanced}
            >
              <RotateCcw size={13} aria-hidden="true" />
              Reset Targets
            </button>
          </div>
        </div>
      </div>

      <form onSubmit={handleGenerate}>
        <div className="cw-sim-controls-bar">
          <div className="cw-sim-checkbox-group" data-info-tip="allValues">
            <label className="cw-sim-inline-select">
              <span>Set All Values:</span>
              <select
                aria-label="Set all chemistry values preset"
                value={valuePreset}
                onChange={(e) => handleChangeValuePreset(e.target.value as SimulatorValuePreset)}
              >
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="low">Low</option>
              </select>
            </label>
            <button
              type="button"
              className={`cw-card-info-btn${openInfoTip === 'allValues' ? ' is-open' : ''}`}
              aria-label="About Set All Values preset"
              aria-expanded={openInfoTip === 'allValues'}
              title="Quick-fill all WaterGuru inputs to Normal (balanced), High, or Low out-of-range values."
              onClick={() =>
                setOpenInfoTip((prev) => (prev === 'allValues' ? null : 'allValues'))
              }
            >
              i
            </button>
            {openInfoTip === 'allValues' && (
              <span className="cw-sim-info-popover cw-sim-info-popover-wide" role="note">
                Quick-fill all WaterGuru inputs to Normal (balanced), High, or Low out-of-range
                values.
              </span>
            )}
          </div>

          <div className="cw-sim-checkbox-group" data-info-tip="season">
              <label className="cw-sim-inline-select">
                <span>Season:</span>
                <select
                  aria-label="Simulated season mode"
                  value={inputs.seasonMode}
                  onChange={(e) =>
                    setInputs((prev) => ({
                      ...prev,
                      seasonMode: e.target.value as SimulatorSeasonMode,
                    }))
                  }
                >
                  <option value="auto">Auto (from Temp)</option>
                  <option value="winter">Force Winter / Cool</option>
                  <option value="summer">Force Summer</option>
                </select>
              </label>
              <button
                type="button"
                className={`cw-card-info-btn${openInfoTip === 'season' ? ' is-open' : ''}`}
                aria-label="About Season mode"
                aria-expanded={openInfoTip === 'season'}
                title="Auto picks Summer at 80°F or higher (FC 2.5–4.5 ppm, CYA 45) and Winter / Cool below 80°F (FC 1.2–3.0 ppm, CYA 35). Force options override temperature."
                onClick={() =>
                  setOpenInfoTip((prev) => (prev === 'season' ? null : 'season'))
                }
              >
                i
              </button>
              {openInfoTip === 'season' && (
                <span className="cw-sim-info-popover cw-sim-info-popover-wide" role="note">
                  Auto uses Water Temp (&ge; 80&deg;F = Summer: FC 2.5&ndash;4.5 ppm, CYA 45; &lt;
                  80&deg;F = Winter / Cool: FC 1.2&ndash;3.0 ppm, CYA 35). Force Winter or Summer
                  overrides temperature.
                </span>
              )}
            </div>

            <div className="cw-sim-checkbox-group" data-info-tip="suspicious">
              <label className="cw-sim-inline-select">
                <span>Suspicious Data:</span>
                <select
                  aria-label="Suspicious data mode"
                  value={inputs.suspiciousMode}
                  onChange={(e) =>
                    setInputs((prev) => ({
                      ...prev,
                      suspiciousMode: e.target.value as SimulatorTriStateMode,
                    }))
                  }
                >
                  <option value="auto">Auto</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
              </label>
              <button
                type="button"
                className={`cw-card-info-btn${openInfoTip === 'suspicious' ? ' is-open' : ''}`}
                aria-label="About Suspicious Data mode"
                aria-expanded={openInfoTip === 'suspicious'}
                title="Auto triggers on low skimmer flow (≤ 2), pH outside 6.6–8.4, or FC > 12 ppm. On forces the Suspicious Data alert; Off suppresses it."
                onClick={() =>
                  setOpenInfoTip((prev) => (prev === 'suspicious' ? null : 'suspicious'))
                }
              >
                i
              </button>
              {openInfoTip === 'suspicious' && (
                <span
                  className="cw-sim-info-popover cw-sim-info-popover-wide cw-sim-info-popover-right"
                  role="note"
                >
                  Auto triggers on low skimmer flow (&le; 2), pH outside 6.6&ndash;8.4, or FC &gt;
                  12 ppm. On forces the Suspicious Data alert; Off suppresses it regardless of
                  inputs.
                </span>
              )}
            </div>

            <div className="cw-sim-checkbox-group" data-info-tip="coldWater">
              <label className="cw-sim-inline-select">
                <span>Cold-Water Safeguard:</span>
                <select
                  aria-label="Cold-water safeguard mode"
                  value={inputs.coldWaterSafeguardMode}
                  onChange={(e) =>
                    setInputs((prev) => ({
                      ...prev,
                      coldWaterSafeguardMode: e.target.value as SimulatorTriStateMode,
                    }))
                  }
                >
                  <option value="auto">Auto</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
              </label>
              <button
                type="button"
                className={`cw-card-info-btn${openInfoTip === 'coldWater' ? ' is-open' : ''}`}
                aria-label="About Cold-Water Safeguard mode"
                aria-expanded={openInfoTip === 'coldWater'}
                title="Auto activates below 65°F and pauses routine CYA & CH dosing unless LSI drops below −0.30. On forces it active; Off disables it."
                onClick={() =>
                  setOpenInfoTip((prev) => (prev === 'coldWater' ? null : 'coldWater'))
                }
              >
                i
              </button>
              {openInfoTip === 'coldWater' && (
                <span
                  className="cw-sim-info-popover cw-sim-info-popover-wide cw-sim-info-popover-right"
                  role="note"
                >
                  Auto activates below 65&deg;F and pauses routine CYA &amp; CH dosing unless LSI
                  drops below &minus;0.30. On forces the safeguard active; Off disables it regardless
                  of temperature.
                </span>
              )}
            </div>

            <div className="cw-sim-checkbox-group" data-info-tip="preMix">
              <label className="cw-sim-inline-select">
                <span>PRE-MIX / UNBLENDED:</span>
                <select
                  aria-label="PRE-MIX / UNBLENDED banner mode"
                  value={effectivePreMixMode}
                  onChange={(e) =>
                    handleChangePreMixMode(e.target.value as SimulatorTriStateMode)
                  }
                >
                  <option value="auto">Auto</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
              </label>
              <button
                type="button"
                className={`cw-card-info-btn${openInfoTip === 'preMix' ? ' is-open' : ''}`}
                aria-label="About PRE-MIX / UNBLENDED mode"
                aria-expanded={openInfoTip === 'preMix'}
                title="Auto displays PRE-MIX / UNBLENDED only when a recent evening dose has not completed overnight blending. On forces the banner visible; Off hides it."
                onClick={() =>
                  setOpenInfoTip((prev) => (prev === 'preMix' ? null : 'preMix'))
                }
              >
                i
              </button>
              {openInfoTip === 'preMix' && (
                <span
                  className="cw-sim-info-popover cw-sim-info-popover-wide cw-sim-info-popover-right"
                  role="note"
                >
                  Auto displays PRE-MIX / UNBLENDED only when a recent evening dose has not
                  completed overnight blending. On forces the banner visible for testing; Off hides
                  it.
                </span>
              )}
            </div>

            <div className="cw-sim-checkbox-group" data-info-tip="fastWait">
              <label className="cw-sim-inline-select">
                <span>5-Sec Wait:</span>
                <select
                  aria-label="5 second simulated wait mode"
                  value={effectiveFastWaitMode}
                  onChange={(e) =>
                    handleChangeFastWaitMode(e.target.value as SimulatorFastWaitMode)
                  }
                >
                  <option value="all">All</option>
                  <option value="thirty_min_only">30 Min Only</option>
                  <option value="auto">Auto</option>
                </select>
              </label>
              <button
                type="button"
                className={`cw-card-info-btn${openInfoTip === 'fastWait' ? ' is-open' : ''}`}
                aria-label="About 5-Sec Wait mode"
                aria-expanded={openInfoTip === 'fastWait'}
                title="All shortens every simulated wait timer (including 4-hour waits and final Cleaning Mode) to 5 seconds. 30 Min Only shortens 30-minute waits while keeping 4-hour waits full length. Auto uses real wait durations."
                onClick={() =>
                  setOpenInfoTip((prev) => (prev === 'fastWait' ? null : 'fastWait'))
                }
              >
                i
              </button>
              {openInfoTip === 'fastWait' && (
                <span
                  className="cw-sim-info-popover cw-sim-info-popover-wide cw-sim-info-popover-right"
                  role="note"
                >
                  <strong>All</strong> (default) shortens every simulated wait timer to 5 seconds
                  for fast testing. <strong>30 Min Only</strong> shortens 30-min timers while
                  keeping 4-hr waits full length. <strong>Auto</strong> uses real durations.
                </span>
              )}
            </div>

            <div className="cw-sim-checkbox-group" data-info-tip="hideWarnings">
              <label className="cw-sim-flag-label">
                <input
                  type="checkbox"
                  checked={allWarningsHidden}
                  onChange={(e) => handleToggleHideAllWarnings(e.target.checked)}
                />
                <span>Hide All Warnings &amp; Notices</span>
              </label>
              <button
                type="button"
                className={`cw-card-info-btn${openInfoTip === 'hideWarnings' ? ' is-open' : ''}`}
                aria-label="About Hide All Warnings and Notices"
                aria-expanded={openInfoTip === 'hideWarnings'}
                title="Sets Suspicious Data: Off, Cold-Water Safeguard: Off, PRE-MIX / UNBLENDED: Off, and 5-Sec Wait: All for clean fast testing."
                onClick={() =>
                  setOpenInfoTip((prev) => (prev === 'hideWarnings' ? null : 'hideWarnings'))
                }
              >
                i
              </button>
              {openInfoTip === 'hideWarnings' && (
                <span
                  className="cw-sim-info-popover cw-sim-info-popover-wide cw-sim-info-popover-right"
                  role="note"
                >
                  Turns <strong>Suspicious Data: Off</strong>,{' '}
                  <strong>Cold-Water Safeguard: Off</strong>,{' '}
                  <strong>PRE-MIX / UNBLENDED: Off</strong>, and sets{' '}
                  <strong>5-Sec Wait: All</strong>. Uncheck to restore Auto defaults.
                </span>
              )}
            </div>
        </div>

        {(onOpenSendEmail || onSendToLatestReport) && (
          <div className="cw-sim-send-bar">
            {onOpenSendEmail && (
              <button
                type="button"
                className="cw-btn-primary cw-sim-run-btn"
                onClick={handleOpenSendEmail}
              >
                <Mail size={14} aria-hidden="true" />
                Send Dosing Email
              </button>
            )}
            {onSendToLatestReport && (
              <button
                type="button"
                className="cw-btn-primary cw-sim-run-btn"
                onClick={handleSendToLatest}
              >
                Send to Dosing Page
                <ArrowUpRight size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <div className="cw-sim-fields-grid">
          {WATERGURU_FIELD_LIST.map((field) => {
            const metricKey =
              field.key === 'ta'
                ? 'carbAlk'
                : field.key === 'tempF' || field.key === 'flow'
                  ? 'tempFlow'
                  : field.key;
            const liveMetric = livePreviewCalc.metrics.find((m) => m.key === metricKey);
            const pillClass =
              field.key === 'tds'
                ? parseFinite(inputs.tds, 1000) >= 2000
                  ? 'high'
                  : 'ok'
                : liveMetric?.status || 'ok';

            return (
              <div key={field.key} className="cw-sim-field">
                <div className="cw-sim-field-top">
                  <label htmlFor={`cw-sim-${field.key}`}>{field.label}</label>
                  <span className={`cw-sim-mini-dot ${pillClass}`} aria-hidden="true" />
                </div>
                <div className="cw-sim-input-wrap">
                  <input
                    id={`cw-sim-${field.key}`}
                    type="number"
                    className="cw-edit-input"
                    value={inputs[field.key]}
                    step={field.step}
                    min={field.min}
                    max={field.max}
                    onChange={(e) => handleFieldChange(field.key, e.target.value)}
                    required
                  />
                  <span className="cw-sim-unit">{field.unit}</span>
                </div>
                <span className="cw-sim-hint">{field.targetHint}</span>
              </div>
            );
          })}
        </div>

        <div className="cw-sim-derived-bar">
          <span>
            Live Derived: <strong>Carb Alk {livePreviewCalc.carbAlk} ppm</strong> &middot;{' '}
            <strong>
              LSI {livePreviewCalc.lsi >= 0 ? '+' : ''}
              {livePreviewCalc.lsi.toFixed(2)}
            </strong>{' '}
            &middot; <strong>{livePreviewCalc.activeSeason}</strong>
            {livePreviewCalc.coldGuardActive
              ? livePreviewCalc.parsedValues.tempF < 65
                ? ' · Cold Guard Active (<65°F)'
                : ' · Cold Guard Active'
              : ''}
          </span>
          <div className="cw-sim-actions-row">
            <button
              type="button"
              className={`cw-refresh-btn cw-sim-run-btn cw-sim-preview-toggle${previewOpen ? ' is-active' : ''}`}
              aria-pressed={previewOpen}
              onClick={handleTogglePreview}
            >
              <Sparkles size={14} aria-hidden="true" />
              Preview Here
            </button>
          </div>
        </div>
      </form>

      {previewOpen && (
        <div className="cw-sim-inline-preview-wrap">
          <SimulatedReportPreview
            report={livePreviewCalc}
            poolName={poolName}
            enableSandboxCompletion
            preMixMode={effectivePreMixMode}
            fastWaitMode={effectiveFastWaitMode}
            showAllCardDetails={showAllCardDetails}
            onToggleShowAllCardDetails={onToggleShowAllCardDetails}
            flowHistoryPoints={flowHistoryPoints}
            hiddenLogRowKeys={hiddenLogRowKeys}
          />
        </div>
      )}
    </div>
  );
}
