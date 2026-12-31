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
  sanitizeReportHtml,
  stripChemistryRangesSection,
  tagInactiveCardBars,
} from '../utils/sanitize';
import { buildSimulatedProductionReportHtml } from '../utils/simulatedReportHtml';
import type { DoseCompletionRecord } from '../services/reorderApi';
import {
  MarkAllCompleteButton,
  MarkAllCompleteForm,
  StepCompletionControl,
  type ParsedDosingStep,
} from './DoseCompletionControls';

export type SimulatorSeasonMode = 'auto' | 'winter' | 'summer';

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
  suspiciousFlag: boolean;
  coldWaterSafeguard: boolean;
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
  flow: '12',
  borates: '50',
  tds: '1000',
  seasonMode: 'auto',
  suspiciousFlag: false,
  coldWaterSafeguard: false,
};

/** Out-of-range values that trigger an Out-of-Balance Dosing Report with alerts & steps */
export const OUT_OF_BALANCE_WATERGURU_PRESET: WaterGuruSimInputs = {
  fc: '0.4',
  ph: '8.2',
  ta: '145',
  ch: '180',
  cya: '15',
  tempF: '86',
  flow: '1.5',
  borates: '20',
  tds: '2400',
  seasonMode: 'auto',
  suspiciousFlag: false,
  coldWaterSafeguard: false,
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

export function simulateWaterGuruReport(inputs: WaterGuruSimInputs): SimulatedReportResult {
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
  const coldGuardActive = inputs.coldWaterSafeguard || tempF < 65;
  const lowFlowDetected = flow <= 2;
  const suspiciousTriggered = inputs.suspiciousFlag || lowFlowDetected;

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
  if (inputs.suspiciousFlag) {
    safeguards.push(
      'Suspicious Reading Flag enabled: Dosing recommendations are paused for verification.'
    );
  }
  if (coldGuardActive) {
    safeguards.push(
      tempF < 65
        ? `Cold-Water Safeguard active (${tempF.toFixed(0)}°F < 65°F): Routine CYA and CH additions are paused until water warms, unless LSI drops below −0.30.`
        : `Cold-Water Safeguard active (set in Sandbox · ${tempF.toFixed(0)}°F): Routine CYA and CH additions are paused until water holds > 65°F for 3 consecutive days, unless LSI drops below −0.30.`
    );
  }

  // 1. Free Chlorine
  let fcStatus: MetricStatus = 'ok';
  let fcStatusLabel = 'In Target';
  let fcNote = `Ideal ${fcMin.toFixed(1)}–${fcMax.toFixed(1)} ppm (${activeSeason})`;
  if (fc < fcMin) {
    fcStatus = 'low';
    fcStatusLabel = 'Low';
    fcNote = `Below ${fcMin.toFixed(1)} ppm ${activeSeason} floor`;
  } else if (fc > fcMax) {
    fcStatus = 'high';
    fcStatusLabel = 'High';
    fcNote = `Above ${fcMax.toFixed(1)} ppm target — let UV/AOP drift down`;
  }
  metrics.push({
    key: 'fc',
    label: 'Free Chlorine (FC)',
    valueDisplay: `${fc.toFixed(1)} ppm`,
    targetDisplay: `${fcMin.toFixed(1)}–${fcMax.toFixed(1)} ppm`,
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
    valueDisplay: `${tempF.toFixed(0)}°F · Flow ${flow.toFixed(1)}`,
    targetDisplay: 'Flow > 2 (Ideal 8–15)',
    status: lowFlowDetected ? 'low' : 'ok',
    statusLabel: lowFlowDetected ? 'Low Flow' : activeSeason,
    note: lowFlowDetected
      ? 'Flow ≤ 2 — reading flagged as potentially inaccurate'
      : `TDS ${tds.toFixed(0)} ppm · Normal skimmer circulation`,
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
        'Pre-dissolve completely in a 5-gallon bucket of pool water and broadcast slowly near active wall return jets with the pump running on high.',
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
        ? 'Wait at least 30 minutes after Muriatic Acid addition with full pump circulation before pouring liquid chlorine slowly in front of active return jets (best applied after sunset to minimize UV loss).'
        : 'Pour slowly in front of active return jets with the pump running on high (best applied after sunset to minimize UV loss).',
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
        'Pre-dissolve in a 5-gallon bucket of pool water and pour slowly around the perimeter in front of active return jets with high-speed circulation.',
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
        'Pre-dissolve in a 5-gallon bucket of pool water (solution warms as it dissolves). Add slowly in front of return jets, separated from alkalinity/pH chemicals.',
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
        'Shake jug thoroughly, pre-dilute in a 5-gallon bucket of pool water, and pour slowly into the skimmer or in front of return jets during Clean Mode.',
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
        'Broadcast slowly across the pool with the pump running at high speed and brush any settled granules until fully dissolved.',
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
    overallSummary = `Low skimmer flow or suspicious reading detected (${outOfRangeCount} metric${outOfRangeCount === 1 ? '' : 's'} outside target). Hold dosing until flow and cassette seating are verified.`;
  } else if (steps.length > 0 || outOfRangeCount > 0) {
    overallStatus = 'action_required';
    overallHeadline = `Out-of-Balance Report — ${steps.length} Dosing Step${steps.length === 1 ? '' : 's'} Recommended`;
    overallSummary = `${outOfRangeCount} parameter${outOfRangeCount === 1 ? '' : 's'} out of target range (LSI ${lsi >= 0 ? '+' : ''}${lsi.toFixed(2)}). Follow the ordered 13,440-gallon dosing steps below.`;
  }

  return {
    generatedAtLabel: formatPoolTimestamp(new Date()),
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
}

interface SandboxMountedStepSlot extends ParsedDosingStep {
  slotEl: HTMLElement;
  cardEl: HTMLElement;
}

export function SimulatedReportPreview({
  report,
  poolName = 'Backyard Pool',
  enableSandboxCompletion = false,
  editorName = 'Sandbox User',
  showAllCardDetails,
  onToggleShowAllCardDetails,
  controlledCompletions,
  onSaveSingle,
  onUndoSingle,
  onSaveAll,
}: {
  report: SimulatedReportResult;
  poolName?: string;
  enableSandboxCompletion?: boolean;
  editorName?: string;
  showAllCardDetails?: boolean;
  onToggleShowAllCardDetails?: (checked: boolean) => void;
  controlledCompletions?: Record<number, DoseCompletionRecord>;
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
  const [markAllSlot, setMarkAllSlot] = useState<HTMLElement | null>(null);
  const [markAllFormSlot, setMarkAllFormSlot] = useState<HTMLElement | null>(null);
  const [stepSlots, setStepSlots] = useState<SandboxMountedStepSlot[]>([]);

  const processedHtml = useMemo(() => {
    const rawHtml = buildSimulatedProductionReportHtml(report, poolName);
    const tagged = tagInactiveCardBars(
      stripChemistryRangesSection(sanitizeReportHtml(rawHtml)),
      {
        latestTempF: report.parsedValues.tempF,
        consecutiveSummerDays: report.activeSeason === 'Summer' ? 4 : 0,
      }
    );
    // Prefix slot IDs so sandbox portals never collide with hidden live-report DOM IDs
    return tagged.replace(/\bid="cw-/g, 'id="cw-sb-');
  }, [report, poolName]);

  const markup = useMemo(() => ({ __html: processedHtml }), [processedHtml]);

  useLayoutEffect(() => {
    const root = containerRef.current;
    setLegendToggleSlot(root?.querySelector<HTMLElement>('.cw-legend-toggle-slot') ?? null);
    setMarkAllSlot(root?.querySelector<HTMLElement>('.cw-dosing-all-slot') ?? null);
    setMarkAllFormSlot(root?.querySelector<HTMLElement>('.cw-dosing-all-form-slot') ?? null);

    if (!root) {
      setStepSlots([]);
      return;
    }

    const cards = Array.from(root.querySelectorAll<HTMLElement>('.cw-dosing-card'));
    const discovered: SandboxMountedStepSlot[] = [];
    for (const cardEl of cards) {
      const slotEl = cardEl.querySelector<HTMLElement>('.cw-dosing-complete-slot');
      const stepNumber = parseInt(cardEl.getAttribute('data-step-number') || '', 10);
      if (!slotEl || !Number.isFinite(stepNumber) || stepNumber <= 0) continue;
      discovered.push({
        slotEl,
        cardEl,
        stepNumber,
        chemical: cardEl.getAttribute('data-chemical') || `Step ${stepNumber}`,
        amount: cardEl.getAttribute('data-amount') || '',
      });
    }
    setStepSlots(discovered);
  }, [processedHtml]);

  useEffect(() => {
    for (const slot of stepSlots) {
      const isDone = Boolean(sandboxCompletions[slot.stepNumber]);
      slot.cardEl.classList.toggle('cw-dosing-card-completed', isDone);
    }
  }, [stepSlots, sandboxCompletions]);

  const handleReportClick = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;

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
    const card = btn.closest('.cw-chem-card, .cw-safeguard-card');
    if (!card) return;
    const isOpen = card.classList.toggle('cw-info-open');
    btn.setAttribute('aria-expanded', String(isOpen));
    btn.setAttribute('title', isOpen ? 'Hide info' : 'More info');
  }, []);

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

  return (
    <>
      <div
        ref={containerRef}
        className={`cw-report-wrap${effectiveShowPaused ? '' : ' cw-hide-inactive-bars'}`}
        onClick={handleReportClick}
        dangerouslySetInnerHTML={markup}
      />
      {enableSandboxCompletion && markAllSlot && stepSlots.length >= 2
        ? createPortal(
            <MarkAllCompleteButton
              allCompleted={allCompleted}
              isOpen={sandboxMarkAllOpen}
              isBusy={false}
              onToggleOpen={() => setSandboxMarkAllOpen((prev) => !prev)}
            />,
            markAllSlot
          )
        : null}
      {enableSandboxCompletion && markAllFormSlot && sandboxMarkAllOpen && stepSlots.length >= 2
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
      {enableSandboxCompletion &&
        stepSlots.map((slot) =>
          createPortal(
            <StepCompletionControl
              key={`sandbox-${report.generatedAtLabel}-step-${slot.stepNumber}`}
              step={slot}
              completion={sandboxCompletions[slot.stepNumber]}
              isUnlocked={true}
              isBusy={false}
              onRequestUnlock={async () => true}
              onSave={handleSandboxSaveSingle}
              onUndo={handleSandboxUndoSingle}
            />,
            slot.slotEl
          )
        )}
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
    unit: 'index',
    targetHint: 'Normal > 2 (Ideal 8–15)',
    step: '0.5',
    min: '0',
    max: '30',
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
}: ReportSimulatorCardProps) {
  const [inputs, setInputs] = useState<WaterGuruSimInputs>(() => ({
    ...BALANCED_WATERGURU_DEFAULTS,
  }));
  const [outOfRangeChecked, setOutOfRangeChecked] = useState(false);
  const [openInfoTip, setOpenInfoTip] = useState<'header' | 'outOfRange' | null>(null);
  const headerInfoRef = useRef<HTMLDivElement | null>(null);
  const outOfRangeInfoRef = useRef<HTMLDivElement | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (!openInfoTip) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const activeRef = openInfoTip === 'header' ? headerInfoRef.current : outOfRangeInfoRef.current;
      if (activeRef && !activeRef.contains(target)) {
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

  const getCurrentModeLabel = (isOutOfRange: boolean) =>
    isOutOfRange ? 'Out-of-Balance Dry-Run' : 'Balanced / Custom Dry-Run';

  const handleToggleOutOfRange = (checked: boolean) => {
    setOutOfRangeChecked(checked);
    const next = checked
      ? { ...OUT_OF_BALANCE_WATERGURU_PRESET }
      : { ...BALANCED_WATERGURU_DEFAULTS };
    setInputs(next);
    if (previewOpen) {
      const nextReport = simulateWaterGuruReport(next);
      onSimulatedResult?.({
        modeLabel: checked ? 'Out-of-Balance Preset' : 'Balanced Target Preset',
        result: nextReport,
      });
    }
  };

  const handleResetBalanced = () => {
    setOutOfRangeChecked(false);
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
      modeLabel: getCurrentModeLabel(outOfRangeChecked),
      result: livePreviewCalc,
    });
  };

  const handleTogglePreview = () => {
    setPreviewOpen((prev) => {
      const next = !prev;
      if (next) {
        onSimulatedResult?.({
          modeLabel: getCurrentModeLabel(outOfRangeChecked),
          result: livePreviewCalc,
        });
      }
      return next;
    });
  };

  const handleSendToLatest = () => {
    const report = simulateWaterGuruReport(inputs);
    const modeLabel = getCurrentModeLabel(outOfRangeChecked);
    onSimulatedResult?.({ modeLabel, result: report });
    onSendToLatestReport?.({ modeLabel, result: report });
  };

  const handleOpenSendEmail = () => {
    const report = simulateWaterGuruReport(inputs);
    const modeLabel = getCurrentModeLabel(outOfRangeChecked);
    onSimulatedResult?.({ modeLabel, result: report });
    onOpenSendEmail?.({ modeLabel, result: report });
  };

  return (
    <div className="cw-sim-card">
      <div className="cw-sim-header">
        <div className="cw-sim-title-row" ref={headerInfoRef}>
          <FlaskConical size={18} aria-hidden="true" className="cw-sim-icon" />
          <div className="cw-sim-title-group">
            <h2>WaterGuru Dosing Report Simulator (Dry-Run)</h2>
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
        </div>
      </div>

      <form onSubmit={handleGenerate}>
        <div className="cw-sim-controls-bar">
          <div className="cw-sim-checkbox-group" ref={outOfRangeInfoRef}>
            <label className="cw-sim-checkbox-label">
              <input
                type="checkbox"
                checked={outOfRangeChecked}
                onChange={(e) => handleToggleOutOfRange(e.target.checked)}
              />
              <span>
                <strong>Set all values out of range</strong>
              </span>
            </label>
            <button
              type="button"
              className={`cw-card-info-btn${openInfoTip === 'outOfRange' ? ' is-open' : ''}`}
              aria-label="About Set all values out of range"
              aria-expanded={openInfoTip === 'outOfRange'}
              title="Generate an Out-of-Balance report"
              onClick={() =>
                setOpenInfoTip((prev) => (prev === 'outOfRange' ? null : 'outOfRange'))
              }
            >
              i
            </button>
            {openInfoTip === 'outOfRange' && (
              <span className="cw-sim-info-popover" role="note">
                Generate an Out-of-Balance report
              </span>
            )}
          </div>

          <div className="cw-sim-controls-right">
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

            <label className="cw-sim-flag-label">
              <input
                type="checkbox"
                checked={inputs.suspiciousFlag}
                onChange={(e) =>
                  setInputs((prev) => ({ ...prev, suspiciousFlag: e.target.checked }))
                }
              />
              <span>Flag Suspicious Data</span>
            </label>

            <label className="cw-sim-flag-label">
              <input
                type="checkbox"
                checked={inputs.coldWaterSafeguard}
                onChange={(e) =>
                  setInputs((prev) => ({ ...prev, coldWaterSafeguard: e.target.checked }))
                }
              />
              <span>Cold-Water Safeguard Active</span>
            </label>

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
          </div>
        </div>

        <div className="cw-sim-send-bar">
          <button
            type="button"
            className="cw-btn-primary cw-sim-run-btn"
            onClick={handleResetBalanced}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset Targets
          </button>
          {onOpenSendEmail && (
            <button
              type="button"
              className="cw-btn-primary cw-sim-run-btn"
              onClick={handleOpenSendEmail}
            >
              <Mail size={14} aria-hidden="true" />
              Send Dosing Report Email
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
            showAllCardDetails={showAllCardDetails}
            onToggleShowAllCardDetails={onToggleShowAllCardDetails}
          />
        </div>
      )}
    </div>
  );
}
