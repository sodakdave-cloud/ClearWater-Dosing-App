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
import {
  ChartsSection,
  type ChartPoint,
  type ChartRowsPayload,
} from './components/ChartsSection';
import {
  MarkAllCompleteButton,
  MarkAllCompleteForm,
  MixingWindowBanner,
  StepCompletionControl,
  type ParsedDosingStep,
} from './components/DoseCompletionControls';
import { EquipmentRosterSection } from './components/EquipmentRosterSection';
import { HelpSection } from './components/HelpSection';
import { LoggerSheetSection } from './components/LoggerSheetSection';
import { PasscodeModal } from './components/PortalModals';
import { PrintButton } from './components/PrintButton';
import { QuickReorderSection } from './components/QuickReorderSection';
import { SeasonalMaintenanceSection } from './components/SeasonalMaintenanceSection';
import { TestPageSection } from './components/TestPageSection';
import {
  isAuthFailureError,
  logEquipmentReplacementAction,
  markDoseCompleteAction,
  markMaintenanceCompleteAction,
  normalizeDoseCompletions,
  normalizeEquipmentHistory,
  normalizeMaintenanceCompletions,
  normalizeReorderLinks,
  revokeSessionTokenAction,
  verifyPasscodeAction,
  verifySessionTokenAction,
  type DoseCompletionRecord,
  type DoseCompletionStepInput,
  type EquipmentHistoryRecord,
  type MaintenanceCompletionRecord,
  type ReorderLinkItem,
} from './services/reorderApi';
import {
  sanitizeReportHtml,
  scaleReportTo13440Gallons,
  stripChemistryRangesSection,
  tagInactiveCardBars,
  toSafeHttpUrl,
} from './utils/sanitize';
import {
  canMarkDoseComplete,
  clearEditorSession,
  formatRoleLabel,
  isAdminSession,
  loadEditorSession,
  saveEditorSession,
  type EditorSession,
} from './utils/editorSession';
import {
  formatPoolDayKey,
  formatPoolTimestamp,
  parseTimestampMs,
  toPacificDateTimeLocalValue,
  toPacificISOString,
} from './utils/time';

type TabName =
  | 'report'
  | 'charts'
  | 'comparison'
  | 'equipment'
  | 'maintenance'
  | 'sheet'
  | 'reorder'
  | 'test'
  | 'help';

interface PortalData {
  poolName?: string;
  volumeGallons?: string | number;
  testMode?: boolean;
  latestReportName?: string;
  latestReportDate?: string;
  latestReportHtml?: string;
  chartsPageUrl?: string;
  sheetPageUrl?: string;
  reorderPageUrl?: string;
  testPageUrl?: string;
  sheetUrl?: string;
  uploadFormUrl?: string;
  completions?: unknown;
  doseCompletions?: unknown;
  maintenanceCompletions?: unknown;
  equipmentHistory?: unknown;
}

interface PortalResponse {
  ok?: boolean;
  error?: string;
  portalData?: PortalData;
  chartRows?: ChartRowsPayload;
  reorderLinks?: unknown;
  reorder_links?: unknown;
  completions?: unknown;
  doseCompletions?: unknown;
  maintenanceCompletions?: unknown;
  equipmentHistory?: unknown;
}

const DOSE_COMPLETIONS_STORAGE_KEY = 'cw_dose_completions_v1';
const MAINT_COMPLETIONS_STORAGE_KEY = 'cw_maintenance_completions_v1';
const EQUIP_HISTORY_STORAGE_KEY = 'cw_equipment_history_v1';
const MIXING_WINDOW_MS = 4 * 60 * 60 * 1000;
const REPORT_MATCH_TOLERANCE_MS = 5 * 60 * 1000;

function loadCachedCompletions(): DoseCompletionRecord[] {
  try {
    const raw = window.localStorage.getItem(DOSE_COMPLETIONS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeDoseCompletions(JSON.parse(raw));
  } catch {
    return [];
  }
}

function saveCachedCompletions(records: DoseCompletionRecord[]): void {
  try {
    window.localStorage.setItem(DOSE_COMPLETIONS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

function loadCachedMaintenanceCompletions(): MaintenanceCompletionRecord[] {
  try {
    const raw = window.localStorage.getItem(MAINT_COMPLETIONS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeMaintenanceCompletions(JSON.parse(raw));
  } catch {
    return [];
  }
}

function saveCachedMaintenanceCompletions(records: MaintenanceCompletionRecord[]): void {
  try {
    window.localStorage.setItem(MAINT_COMPLETIONS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

function loadCachedEquipmentHistory(): EquipmentHistoryRecord[] {
  try {
    const raw = window.localStorage.getItem(EQUIP_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    return normalizeEquipmentHistory(JSON.parse(raw));
  } catch {
    return [];
  }
}

function saveCachedEquipmentHistory(records: EquipmentHistoryRecord[]): void {
  try {
    window.localStorage.setItem(EQUIP_HISTORY_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

function matchesReportTimestamp(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a.trim() === b.trim()) return true;
  const aMs = parseTimestampMs(a);
  const bMs = parseTimestampMs(b);
  return aMs !== null && bMs !== null && Math.abs(aMs - bMs) <= REPORT_MATCH_TOLERANCE_MS;
}

function extractReportReadingMs(
  sanitizedHtml: string,
  points: ChartPoint[] | undefined,
  latestReportDate?: string
): number | null {
  const wgMatch = sanitizedHtml.match(/WaterGuru\s+Cloud\s*:\s*([^<]+)/i);
  if (wgMatch) {
    const parsed = parseTimestampMs(wgMatch[1].replace(/\s+/g, ' ').trim());
    if (parsed !== null) return parsed;
  }
  if (points && points.length > 0) {
    let maxTs = -Infinity;
    for (const pt of points) {
      if (typeof pt.ts === 'number' && Number.isFinite(pt.ts) && pt.ts > maxTs) {
        maxTs = pt.ts;
      }
    }
    if (Number.isFinite(maxTs) && maxTs > 0) return maxTs;
  }
  return parseTimestampMs(latestReportDate);
}

function applyStepCompletionUpdates(
  existing: DoseCompletionRecord[],
  reportTimestamp: string,
  updates: DoseCompletionStepInput[],
  completedBy: string
): DoseCompletionRecord[] {
  const updatedStepNumbers = new Set(updates.map((u) => u.stepNumber));
  const kept = existing.filter(
    (rec) =>
      !(
        matchesReportTimestamp(rec.reportTimestamp, reportTimestamp) &&
        updatedStepNumbers.has(rec.stepNumber)
      )
  );
  const loggedAtISO = toPacificISOString(new Date()) ?? new Date().toISOString();
  const additions: DoseCompletionRecord[] = updates
    .filter((u): u is DoseCompletionStepInput & { completedAtISO: string } =>
      Boolean(u.completedAtISO)
    )
    .map((u) => ({
      reportTimestamp,
      stepNumber: u.stepNumber,
      chemical: u.chemical,
      amount: u.amount,
      completedAtISO: u.completedAtISO,
      ...(completedBy ? { completedBy } : {}),
      loggedAtISO,
    }));
  return [...kept, ...additions];
}

interface MountedStepSlot extends ParsedDosingStep {
  slotEl: HTMLElement;
  cardEl: HTMLElement;
}

const GAS_HOST = 'script.google.com';
const CW_STAGING_ID = 'AKfycbx3csKZQwhAd0Wjs90Q0737oQS4B5aDSdXO2D1KIABdGb1HJC-wO-i2v9gJ4AqnxB5U';
const API_URL = 'https://' + GAS_HOST + '/macros/s/' + CW_STAGING_ID + '/exec?format=json&env=staging';

const SUBMENU_TABS: TabName[] = ['charts', 'maintenance', 'equipment', 'sheet', 'reorder', 'comparison'];

function formatPoolGallons(rawVolume: string | number | undefined): string {
  const normalized = String(rawVolume ?? '').replace(/,/g, '').trim();
  if (!normalized || normalized === '13000') {
    return '13,440';
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num.toLocaleString('en-US') : String(rawVolume);
}

function computeSeasonStats(points: ChartPoint[] | undefined): {
  latestTempF: number | null;
  consecutiveSummerDays: number | null;
} {
  if (!points || points.length === 0) {
    return { latestTempF: null, consecutiveSummerDays: null };
  }

  const byDay = new Map<string, { ts: number; tempF: number }>();
  for (const pt of points) {
    if (typeof pt.tempF !== 'number' || !Number.isFinite(pt.tempF)) continue;
    const key = formatPoolDayKey(pt.ts, pt.shortDate || String(pt.ts));
    const existing = byDay.get(key);
    if (!existing || pt.ts > existing.ts) {
      byDay.set(key, { ts: pt.ts, tempF: pt.tempF });
    }
  }

  const daily = Array.from(byDay.values()).sort((a, b) => b.ts - a.ts);
  if (daily.length === 0) {
    return { latestTempF: null, consecutiveSummerDays: null };
  }

  let consecutiveSummerDays = 0;
  for (const day of daily) {
    if (day.tempF >= 80) {
      consecutiveSummerDays += 1;
    } else {
      break;
    }
  }

  return {
    latestTempF: daily[0].tempF,
    consecutiveSummerDays,
  };
}

interface RangeBarBand {
  label: string;
  min: number;
  max: number;
  color: string;
  rangeText: string;
  secondaryLabel?: string;
  secondaryRangeText?: string;
}

interface ComparisonRangeBarProps {
  minScale?: number;
  maxScale: number;
  ticks: number[];
  formatTick: (value: number, isLast: boolean) => string;
  formatSecondaryTick?: (value: number, isLast: boolean) => string;
  ariaLabel: string;
  bands: RangeBarBand[];
  swingRange?: { min: number; max: number; color: string };
  minTracks?: number;
}

function ComparisonRangeBar({
  minScale = 0,
  maxScale,
  ticks,
  formatTick,
  formatSecondaryTick,
  ariaLabel,
  bands,
  swingRange,
  minTracks = 1,
}: ComparisonRangeBarProps) {
  const padX = 8;
  const trackW = 224;
  const span = Math.max(0.0001, maxScale - minScale);
  const toX = (val: number) =>
    padX + (Math.max(0, Math.min(span, val - minScale)) / span) * trackW;
  const singleTrack = Boolean(swingRange);
  const trackH = 10;
  const rowGap = 6;
  const topPad = 4;
  const actualTracks = singleTrack ? 1 : bands.length;
  const tracksCount = Math.max(minTracks, actualTracks);
  const tracksBottom = topPad + tracksCount * trackH + Math.max(0, tracksCount - 1) * rowGap;
  const singleTrackY =
    topPad + ((tracksCount - 1) * (trackH + rowGap)) / 2;
  const svgHeight = tracksBottom + (formatSecondaryTick ? 29 : 18);

  return (
    <div className="cw-fc-bar-wrap">
      <svg
        className="cw-fc-bar-svg"
        viewBox={`0 0 240 ${svgHeight}`}
        role="img"
        aria-label={ariaLabel}
      >
        {ticks.map((tick, idx) => {
          const x = toX(tick);
          const isFirst = idx === 0;
          const isLast = idx === ticks.length - 1;
          return (
            <g key={tick}>
              <line
                x1={x}
                y1={topPad - 2}
                x2={x}
                y2={tracksBottom + 3}
                stroke="#cbd5e1"
                strokeWidth="1"
                strokeDasharray={isFirst || isLast ? undefined : '2 2'}
              />
              <text
                x={x}
                y={tracksBottom + 14}
                textAnchor={isFirst ? 'start' : isLast ? 'end' : 'middle'}
                fontSize="9"
                fill="#64748b"
                fontWeight="600"
              >
                {formatTick(tick, isLast)}
              </text>
              {formatSecondaryTick ? (
                <text
                  x={x}
                  y={tracksBottom + 25}
                  textAnchor={isFirst ? 'start' : isLast ? 'end' : 'middle'}
                  fontSize="8.5"
                  fill="#94a3b8"
                  fontWeight="600"
                >
                  {formatSecondaryTick(tick, isLast)}
                </text>
              ) : null}
            </g>
          );
        })}

        {singleTrack ? (
          <g>
            <rect
              x={padX}
              y={singleTrackY}
              width={trackW}
              height={trackH}
              rx={5}
              fill="#e2e8f0"
            />
            {swingRange ? (
              <rect
                x={toX(swingRange.min)}
                y={singleTrackY}
                width={Math.max(3, toX(swingRange.max) - toX(swingRange.min))}
                height={trackH}
                rx={5}
                fill={swingRange.color}
              />
            ) : null}
            {bands.map((band) => (
              <rect
                key={band.label}
                x={toX(band.min)}
                y={singleTrackY}
                width={Math.max(3, toX(band.max) - toX(band.min))}
                height={trackH}
                rx={5}
                fill={band.color}
              />
            ))}
          </g>
        ) : (
          bands.map((band, idx) => {
            const y =
              actualTracks === 1 && tracksCount > 1
                ? singleTrackY
                : topPad + idx * (trackH + rowGap);
            return (
              <g key={band.label}>
                <rect x={padX} y={y} width={trackW} height={trackH} rx={5} fill="#e2e8f0" />
                <rect
                  x={toX(band.min)}
                  y={y}
                  width={Math.max(3, toX(band.max) - toX(band.min))}
                  height={trackH}
                  rx={5}
                  fill={band.color}
                />
              </g>
            );
          })
        )}
      </svg>
      <div className="cw-fc-bar-legend">
        {bands.map((band) => (
          <span key={band.label} className="cw-fc-bar-legend-item">
            <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
              <rect width="9" height="9" rx="2" fill={band.color} />
            </svg>
            <span>
              <strong>{band.label}:</strong> {band.rangeText}
            </span>
          </span>
        ))}
        {bands.map((band) =>
          band.secondaryLabel && band.secondaryRangeText ? (
            <span key={`${band.label}-secondary`} className="cw-fc-bar-legend-item">
              <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
                <rect width="9" height="9" rx="2" fill={band.color} opacity="0.45" />
              </svg>
              <span>
                <strong>{band.secondaryLabel}:</strong> {band.secondaryRangeText}
              </span>
            </span>
          ) : null
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [currentTab, setCurrentTab] = useState<TabName>('report');
  const [activeView, setActiveView] = useState<TabName | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [poolName, setPoolName] = useState<string>('Backyard Pool');
  const [poolSubtitle, setPoolSubtitle] = useState<string>('Backyard Pool \u00b7 13,440 gal');
  const [reportMeta, setReportMeta] = useState<string>('');
  const [reportHtml, setReportHtml] = useState<string>('');
  const [hasLoadedReport, setHasLoadedReport] = useState<boolean>(false);

  const [chartRows, setChartRows] = useState<ChartRowsPayload | null>(null);
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const [reorderLinks, setReorderLinks] = useState<ReorderLinkItem[] | null>(null);
  const [uploadFormUrl, setUploadFormUrl] = useState<string | null>('#');
  const [initialTestMode, setInitialTestMode] = useState<boolean>(false);
  const [showAllCardDetails, setShowAllCardDetails] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('cw_show_all_card_details') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleShowAllCardDetails = useCallback((checked: boolean) => {
    setShowAllCardDetails(checked);
    try {
      window.localStorage.setItem('cw_show_all_card_details', String(checked));
    } catch {
      // Ignore storage failures in restricted browsing modes
    }
  }, []);

  const dropdownRef = useRef<HTMLDetailsElement | null>(null);
  const reportContainerRef = useRef<HTMLDivElement | null>(null);
  const currentTabRef = useRef<TabName>('report');
  const retryTimerRef = useRef<number | null>(null);

  // Named editor session persisted in tab-scoped sessionStorage until tab closes or Lock is clicked
  const [editorSession, setEditorSession] = useState<EditorSession | null>(() =>
    loadEditorSession()
  );

  // Dose completion state
  const [doseCompletions, setDoseCompletions] = useState<DoseCompletionRecord[]>(() =>
    loadCachedCompletions()
  );
  // Seasonal maintenance completion state
  const [maintenanceCompletions, setMaintenanceCompletions] = useState<
    MaintenanceCompletionRecord[]
  >(() => loadCachedMaintenanceCompletions());
  const [isSavingMaintenance, setIsSavingMaintenance] = useState<boolean>(false);
  const [maintenanceStatusMsg, setMaintenanceStatusMsg] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);
  // Equipment replacement history state
  const [equipmentHistory, setEquipmentHistory] = useState<EquipmentHistoryRecord[]>(() =>
    loadCachedEquipmentHistory()
  );
  const [isSavingEquipment, setIsSavingEquipment] = useState<boolean>(false);
  const [equipmentStatusMsg, setEquipmentStatusMsg] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);
  const [currentReportTimestamp, setCurrentReportTimestamp] = useState<string>('');
  const [latestReadingMs, setLatestReadingMs] = useState<number | null>(null);
  const [isSavingDose, setIsSavingDose] = useState<boolean>(false);
  const [doseStatusMsg, setDoseStatusMsg] = useState<{ text: string; isError: boolean } | null>(
    null
  );
  const [isMarkAllOpen, setIsMarkAllOpen] = useState<boolean>(false);
  const [markAllInitialVal, setMarkAllInitialVal] = useState<string>(() =>
    toPacificDateTimeLocalValue(new Date())
  );
  const [passcodeModalOpen, setPasscodeModalOpen] = useState<boolean>(false);
  const passcodeResolverRef = useRef<((session: EditorSession | null) => void) | null>(null);

  const handleUnlockSession = useCallback((session: EditorSession) => {
    saveEditorSession(session);
    setEditorSession(session);
  }, []);

  const handleLockSession = useCallback(() => {
    const tokenToRevoke = editorSession?.token;
    clearEditorSession();
    setEditorSession(null);
    setIsMarkAllOpen(false);
    if (tokenToRevoke) {
      void revokeSessionTokenAction(tokenToRevoke);
    }
  }, [editorSession]);

  // Verify remembered device token against Apps Script on load so revoked/expired sessions clear automatically
  const verifiedInitialTokenRef = useRef<string | null>(null);
  useEffect(() => {
    const initialToken = editorSession?.token;
    if (!initialToken || verifiedInitialTokenRef.current === initialToken) {
      return;
    }
    verifiedInitialTokenRef.current = initialToken;
    let active = true;
    void verifySessionTokenAction(initialToken).then((res) => {
      if (!active) return;
      if (res.ok) {
        const refreshed: EditorSession = {
          editor: res.editor,
          role: res.role,
          token: res.token || initialToken,
          ...(res.expiresAt ? { expiresAt: res.expiresAt } : {}),
          rememberDevice: Boolean(editorSession?.rememberDevice),
        };
        saveEditorSession(refreshed);
        setEditorSession(refreshed);
      } else if (!res.notDeployed && isAuthFailureError(res.error)) {
        clearEditorSession();
        setEditorSession(null);
        setIsMarkAllOpen(false);
      }
    });
    return () => {
      active = false;
    };
  }, [editorSession?.token, editorSession?.rememberDevice]);

  const [legendToggleSlot, setLegendToggleSlot] = useState<HTMLElement | null>(null);
  const [mixingWindowSlot, setMixingWindowSlot] = useState<HTMLElement | null>(null);
  const [markAllSlot, setMarkAllSlot] = useState<HTMLElement | null>(null);
  const [markAllFormSlot, setMarkAllFormSlot] = useState<HTMLElement | null>(null);
  const [stepSlots, setStepSlots] = useState<MountedStepSlot[]>([]);

  const reportMarkup = useMemo(() => ({ __html: reportHtml }), [reportHtml]);

  useLayoutEffect(() => {
    const root = reportContainerRef.current;
    setLegendToggleSlot(root?.querySelector<HTMLElement>('#cw-legend-toggle-slot') ?? null);
    setMixingWindowSlot(root?.querySelector<HTMLElement>('#cw-mixing-window-slot') ?? null);
    setMarkAllSlot(root?.querySelector<HTMLElement>('#cw-dosing-all-slot') ?? null);
    setMarkAllFormSlot(root?.querySelector<HTMLElement>('#cw-dosing-all-form-slot') ?? null);

    if (!root) {
      setStepSlots([]);
      return;
    }

    const cards = Array.from(root.querySelectorAll<HTMLElement>('.cw-dosing-card'));
    const discovered: MountedStepSlot[] = [];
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
  }, [reportHtml, hasLoadedReport]);

  const currentReportCompletionsByStep = useMemo(() => {
    const map = new Map<number, DoseCompletionRecord>();
    if (!currentReportTimestamp) return map;
    for (const rec of doseCompletions) {
      if (matchesReportTimestamp(rec.reportTimestamp, currentReportTimestamp)) {
        map.set(rec.stepNumber, rec);
      }
    }
    return map;
  }, [doseCompletions, currentReportTimestamp]);

  // Sync visual completed highlight on each dosing step card DOM node
  useEffect(() => {
    for (const slot of stepSlots) {
      const isDone = currentReportCompletionsByStep.has(slot.stepNumber);
      slot.cardEl.classList.toggle('cw-dosing-card-completed', isDone);
    }
  }, [stepSlots, currentReportCompletionsByStep]);

  const promptForEditorSession = useCallback((): Promise<EditorSession | null> => {
    return new Promise((resolve) => {
      passcodeResolverRef.current = resolve;
      setPasscodeModalOpen(true);
    });
  }, []);

  const ensureEditorSession = useCallback(async (): Promise<EditorSession | null> => {
    if (canMarkDoseComplete(editorSession)) {
      return editorSession;
    }
    const verified = await promptForEditorSession();
    if (verified) {
      handleUnlockSession(verified);
    }
    return verified;
  }, [editorSession, handleUnlockSession, promptForEditorSession]);

  const handleRequestUnlock = useCallback(async (): Promise<boolean> => {
    const session = await ensureEditorSession();
    return Boolean(session);
  }, [ensureEditorSession]);

  const handleReportPasscodeSuccess = useCallback((session: EditorSession) => {
    setPasscodeModalOpen(false);
    passcodeResolverRef.current?.(session);
    passcodeResolverRef.current = null;
  }, []);

  const handleReportPasscodeCancel = useCallback(() => {
    setPasscodeModalOpen(false);
    passcodeResolverRef.current?.(null);
    passcodeResolverRef.current = null;
  }, []);

  const submitDoseCompletionUpdates = useCallback(
    async (updates: DoseCompletionStepInput[]): Promise<boolean> => {
      if (!currentReportTimestamp || updates.length === 0) {
        return false;
      }

      const session = await ensureEditorSession();
      if (!session) {
        return false;
      }

      const previous = doseCompletions;
      const optimistic = applyStepCompletionUpdates(
        previous,
        currentReportTimestamp,
        updates,
        session.editor
      );
      setDoseCompletions(optimistic);
      saveCachedCompletions(optimistic);
      setIsSavingDose(true);
      setDoseStatusMsg(null);

      const res = await markDoseCompleteAction({
        auth: { token: session.token, passcode: session.passcode },
        reportTimestamp: currentReportTimestamp,
        steps: updates,
      });

      setIsSavingDose(false);

      if (res.ok) {
        if (
          (res.editor && res.editor !== session.editor) ||
          (res.role && res.role !== session.role)
        ) {
          handleUnlockSession({
            ...session,
            editor: res.editor || session.editor,
            role: res.role || session.role,
          });
        }
        const authoritative = res.completions ?? optimistic;
        setDoseCompletions(authoritative);
        saveCachedCompletions(authoritative);
        return true;
      }

      if (res.notDeployed) {
        setDoseStatusMsg({
          text: `Saved in this browser (${session.editor}) — deploy markDoseComplete in Apps Script to sync to Google Sheets.`,
          isError: false,
        });
        return true;
      }

      if (isAuthFailureError(res.error)) {
        handleLockSession();
      }
      setDoseCompletions(previous);
      saveCachedCompletions(previous);
      setDoseStatusMsg({ text: res.error || 'Unable to save dose completion.', isError: true });
      return false;
    },
    [
      currentReportTimestamp,
      doseCompletions,
      ensureEditorSession,
      handleLockSession,
      handleUnlockSession,
    ]
  );

  const handleSaveSingleStep = useCallback(
    async (step: ParsedDosingStep, completedAtISO: string): Promise<boolean> => {
      return submitDoseCompletionUpdates([
        {
          stepNumber: step.stepNumber,
          chemical: step.chemical,
          amount: step.amount,
          completedAtISO,
        },
      ]);
    },
    [submitDoseCompletionUpdates]
  );

  const handleUndoSingleStep = useCallback(
    async (step: ParsedDosingStep): Promise<boolean> => {
      return submitDoseCompletionUpdates([
        {
          stepNumber: step.stepNumber,
          chemical: step.chemical,
          amount: step.amount,
          completedAtISO: null,
        },
      ]);
    },
    [submitDoseCompletionUpdates]
  );

  const handleSaveAllSteps = useCallback(
    async (completedAtISO: string): Promise<boolean> => {
      const updates: DoseCompletionStepInput[] = stepSlots.map((slot) => ({
        stepNumber: slot.stepNumber,
        chemical: slot.chemical,
        amount: slot.amount,
        completedAtISO,
      }));
      const ok = await submitDoseCompletionUpdates(updates);
      if (ok) {
        setIsMarkAllOpen(false);
      }
      return ok;
    },
    [stepSlots, submitDoseCompletionUpdates]
  );

  const submitMaintenanceCompletion = useCallback(
    async (params: {
      year: number;
      taskId: string;
      season: string;
      taskTitle: string;
      completedAtISO: string | null;
      notes?: string;
    }): Promise<boolean> => {
      const session = await ensureEditorSession();
      if (!session) {
        return false;
      }

      const previous = maintenanceCompletions;
      const kept = previous.filter(
        (rec) => !(rec.year === params.year && rec.taskId === params.taskId)
      );
      const loggedAtISO = toPacificISOString(new Date()) ?? new Date().toISOString();
      const optimistic: MaintenanceCompletionRecord[] = params.completedAtISO
        ? [
            ...kept,
            {
              year: params.year,
              taskId: params.taskId,
              season: params.season,
              taskTitle: params.taskTitle,
              completedAtISO: params.completedAtISO,
              completedBy: session.editor,
              ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
              loggedAtISO,
            },
          ]
        : kept;

      setMaintenanceCompletions(optimistic);
      saveCachedMaintenanceCompletions(optimistic);
      setIsSavingMaintenance(true);
      setMaintenanceStatusMsg(null);

      const res = await markMaintenanceCompleteAction({
        auth: { token: session.token, passcode: session.passcode },
        year: params.year,
        taskId: params.taskId,
        season: params.season,
        taskTitle: params.taskTitle,
        completedAtISO: params.completedAtISO,
        notes: params.notes,
      });

      setIsSavingMaintenance(false);

      if (res.ok) {
        if (
          (res.editor && res.editor !== session.editor) ||
          (res.role && res.role !== session.role)
        ) {
          handleUnlockSession({
            ...session,
            editor: res.editor || session.editor,
            role: res.role || session.role,
          });
        }
        const authoritative = res.completions ?? optimistic;
        setMaintenanceCompletions(authoritative);
        saveCachedMaintenanceCompletions(authoritative);
        return true;
      }

      if (res.notDeployed) {
        setMaintenanceStatusMsg({
          text: `Saved in this browser (${session.editor}) — deploy markMaintenanceComplete in Apps Script to sync across devices.`,
          isError: false,
        });
        return true;
      }

      if (isAuthFailureError(res.error)) {
        handleLockSession();
      }
      setMaintenanceCompletions(previous);
      saveCachedMaintenanceCompletions(previous);
      setMaintenanceStatusMsg({
        text: res.error || 'Unable to save maintenance completion.',
        isError: true,
      });
      return false;
    },
    [ensureEditorSession, handleLockSession, handleUnlockSession, maintenanceCompletions]
  );

  const handleSaveMaintenanceTask = useCallback(
    (params: {
      year: number;
      taskId: string;
      season: string;
      taskTitle: string;
      completedAtISO: string;
      notes: string;
    }) => submitMaintenanceCompletion(params),
    [submitMaintenanceCompletion]
  );

  const handleUndoMaintenanceTask = useCallback(
    (params: { year: number; taskId: string; season: string; taskTitle: string }) =>
      submitMaintenanceCompletion({ ...params, completedAtISO: null, notes: '' }),
    [submitMaintenanceCompletion]
  );

  const submitEquipmentReplacement = useCallback(
    async (params: {
      id: string;
      equipmentId: string;
      equipmentName: string;
      partReplaced: string;
      replacedDate: string;
      replacedBy?: string;
      warrantyExpires?: string;
      notes?: string;
      remove?: boolean;
    }): Promise<boolean> => {
      const session = await ensureEditorSession();
      if (!session) {
        return false;
      }

      const previous = equipmentHistory;
      const kept = previous.filter((rec) => rec.id !== params.id);
      const loggedAtISO = toPacificISOString(new Date()) ?? new Date().toISOString();
      const cleanedReplacedBy = (params.replacedBy ?? '').trim() || session.editor;
      const cleanedWarrantyExpires = (params.warrantyExpires ?? '').trim();
      const optimistic: EquipmentHistoryRecord[] = params.remove
        ? kept
        : [
            ...kept,
            {
              id: params.id,
              equipmentId: params.equipmentId,
              equipmentName: params.equipmentName,
              partReplaced: params.partReplaced,
              replacedDate: params.replacedDate,
              replacedBy: cleanedReplacedBy,
              ...(cleanedWarrantyExpires ? { warrantyExpires: cleanedWarrantyExpires } : {}),
              ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
              loggedBy: session.editor,
              loggedAtISO,
            },
          ];

      setEquipmentHistory(optimistic);
      saveCachedEquipmentHistory(optimistic);
      setIsSavingEquipment(true);
      setEquipmentStatusMsg(null);

      const res = await logEquipmentReplacementAction({
        auth: { token: session.token, passcode: session.passcode },
        id: params.id,
        equipmentId: params.equipmentId,
        equipmentName: params.equipmentName,
        partReplaced: params.partReplaced,
        replacedDate: params.replacedDate,
        replacedBy: cleanedReplacedBy,
        warrantyExpires: cleanedWarrantyExpires,
        notes: params.notes,
        remove: params.remove,
      });

      setIsSavingEquipment(false);

      if (res.ok) {
        if (
          (res.editor && res.editor !== session.editor) ||
          (res.role && res.role !== session.role)
        ) {
          handleUnlockSession({
            ...session,
            editor: res.editor || session.editor,
            role: res.role || session.role,
          });
        }
        const authoritative = res.history ?? optimistic;
        setEquipmentHistory(authoritative);
        saveCachedEquipmentHistory(authoritative);
        return true;
      }

      if (res.notDeployed) {
        setEquipmentStatusMsg({
          text: `Saved in this browser (${session.editor}) — deploy logEquipmentReplacement in Apps Script to sync across devices.`,
          isError: false,
        });
        return true;
      }

      if (isAuthFailureError(res.error)) {
        handleLockSession();
      }
      setEquipmentHistory(previous);
      saveCachedEquipmentHistory(previous);
      setEquipmentStatusMsg({
        text: res.error || 'Unable to save equipment replacement record.',
        isError: true,
      });
      return false;
    },
    [ensureEditorSession, equipmentHistory, handleLockSession, handleUnlockSession]
  );

  const handleSaveEquipmentReplacement = useCallback(
    (params: {
      id: string;
      equipmentId: string;
      equipmentName: string;
      partReplaced: string;
      replacedDate: string;
      replacedBy: string;
      warrantyExpires: string;
      notes: string;
    }) => submitEquipmentReplacement(params),
    [submitEquipmentReplacement]
  );

  const handleDeleteEquipmentReplacement = useCallback(
    (entry: EquipmentHistoryRecord) =>
      submitEquipmentReplacement({
        id: entry.id,
        equipmentId: entry.equipmentId,
        equipmentName: entry.equipmentName,
        partReplaced: entry.partReplaced,
        replacedDate: entry.replacedDate,
        replacedBy: entry.replacedBy,
        warrantyExpires: entry.warrantyExpires,
        notes: entry.notes,
        remove: true,
      }),
    [submitEquipmentReplacement]
  );

  const mixingWindowInfo = useMemo(() => {
    if (doseCompletions.length === 0) return null;
    let best: { completedMs: number; completedAtISO: string; completedBy?: string } | null = null;

    for (const rec of doseCompletions) {
      const completedMs = parseTimestampMs(rec.completedAtISO);
      if (completedMs === null) continue;

      const readingWithin4h =
        latestReadingMs !== null &&
        latestReadingMs >= completedMs &&
        latestReadingMs - completedMs <= MIXING_WINDOW_MS;

      if (!readingWithin4h) continue;

      if (!best || completedMs > best.completedMs) {
        best = {
          completedMs,
          completedAtISO: rec.completedAtISO,
          completedBy: rec.completedBy,
        };
      }
    }

    if (!best) return null;
    return {
      completedAtISO: best.completedAtISO,
      completedBy: best.completedBy,
    };
  }, [doseCompletions, latestReadingMs]);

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

  const closeDropdown = useCallback(() => {
    const dropdown = dropdownRef.current;
    if (dropdown && dropdown.hasAttribute('open')) {
      dropdown.removeAttribute('open');
    }
  }, []);

  const showTab = useCallback(
    (tabName: TabName) => {
      currentTabRef.current = tabName;
      setCurrentTab(tabName);
      setActiveView(tabName);
      closeDropdown();
      window.scrollTo(0, 0);
    },
    [closeDropdown]
  );

  const loadPortalData = useCallback(
    async (retryCount?: number) => {
      const attempt = retryCount || 0;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }

      setIsLoading(true);
      setErrorMsg(null);

      try {
        const res = await fetch(API_URL, { redirect: 'follow', cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data: PortalResponse = await res.json();
        setIsLoading(false);

        if (!data || !data.ok || !data.portalData) {
          throw new Error(data && data.error ? data.error : 'Invalid response payload');
        }

        const p = data.portalData;
        if (p.poolName) {
          setPoolName(p.poolName);
          setPoolSubtitle(p.poolName + ' \u00b7 ' + formatPoolGallons(p.volumeGallons) + ' gal');
        }

        const normalizedReportDate = p.latestReportDate
          ? formatPoolTimestamp(p.latestReportDate, p.latestReportDate)
          : '';
        setReportMeta(
          (p.latestReportName || 'Latest Report') +
            (normalizedReportDate ? ' \u00b7 ' + normalizedReportDate : '')
        );
        const seasonStats = computeSeasonStats(data.chartRows?.points);
        const processedHtml = p.latestReportHtml
          ? tagInactiveCardBars(
              scaleReportTo13440Gallons(
                stripChemistryRangesSection(sanitizeReportHtml(p.latestReportHtml))
              ),
              seasonStats
            )
          : '';
        setReportHtml(processedHtml);
        setHasLoadedReport(true);

        const readingMs = extractReportReadingMs(
          processedHtml,
          data.chartRows?.points,
          p.latestReportDate
        );
        setLatestReadingMs(readingMs);
        setCurrentReportTimestamp(
          (readingMs !== null ? toPacificISOString(readingMs) : null) ||
            normalizedReportDate ||
            ''
        );

        const rawBackendCompletions =
          data.completions ??
          data.doseCompletions ??
          p.completions ??
          p.doseCompletions;
        if (Array.isArray(rawBackendCompletions)) {
          const normalized = normalizeDoseCompletions(rawBackendCompletions);
          setDoseCompletions(normalized);
          saveCachedCompletions(normalized);
        } else {
          setDoseCompletions(loadCachedCompletions());
        }
        const rawBackendMaint = data.maintenanceCompletions ?? p.maintenanceCompletions;
        if (Array.isArray(rawBackendMaint)) {
          const normalizedMaint = normalizeMaintenanceCompletions(rawBackendMaint);
          setMaintenanceCompletions(normalizedMaint);
          saveCachedMaintenanceCompletions(normalizedMaint);
        } else {
          setMaintenanceCompletions(loadCachedMaintenanceCompletions());
        }
        const rawBackendEquip = data.equipmentHistory ?? p.equipmentHistory;
        if (Array.isArray(rawBackendEquip)) {
          const normalizedEquip = normalizeEquipmentHistory(rawBackendEquip);
          setEquipmentHistory(normalizedEquip);
          saveCachedEquipmentHistory(normalizedEquip);
        } else {
          setEquipmentHistory(loadCachedEquipmentHistory());
        }
        setDoseStatusMsg(null);
        setMaintenanceStatusMsg(null);
        setEquipmentStatusMsg(null);
        setIsMarkAllOpen(false);

        setChartRows(data.chartRows ?? null);
        setSheetUrl(toSafeHttpUrl(p.sheetUrl));
        setUploadFormUrl(toSafeHttpUrl(p.uploadFormUrl));
        setReorderLinks(normalizeReorderLinks(data.reorder_links ?? data.reorderLinks));
        setInitialTestMode(Boolean(p.testMode));

        showTab(currentTabRef.current);
      } catch (err) {
        if (attempt < 2) {
          retryTimerRef.current = window.setTimeout(() => {
            loadPortalData(attempt + 1);
          }, 800);
          return;
        }
        setIsLoading(false);
        const message = err instanceof Error ? err.message : String(err);
        setErrorMsg(
          'Unable to load ClearWater Dosing report (' +
            message +
            '). Click Refresh Data to try again.'
        );
      }
    },
    [showTab]
  );

  useEffect(() => {
    loadPortalData(0);

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        loadPortalData(0);
      }
    };

    const handleDocumentClick = (e: MouseEvent) => {
      const dropdown = dropdownRef.current;
      if (dropdown && dropdown.hasAttribute('open') && !dropdown.contains(e.target as Node)) {
        dropdown.removeAttribute('open');
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('click', handleDocumentClick);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('click', handleDocumentClick);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
    };
  }, [loadPortalData]);

  const isSubmenuActive = SUBMENU_TABS.includes(currentTab);
  const printViewTitles: Record<TabName, string> = {
    report: 'Latest Report',
    charts: 'Charts',
    comparison: 'Pool Comparison',
    equipment: 'Equipment',
    maintenance: 'Maintenance',
    sheet: 'WaterGuru Log',
    reorder: 'Reorder Consumables',
    test: 'Test & Diagnostics',
    help: 'Help & Reference',
  };
  const formatPrintTimestamp = () => formatPoolTimestamp(new Date());
  const [printTimestamp, setPrintTimestamp] = useState<string>(formatPrintTimestamp);

  useEffect(() => {
    const handleBeforePrint = () => {
      setPrintTimestamp(formatPrintTimestamp());
    };
    window.addEventListener('beforeprint', handleBeforePrint);
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
    };
  }, []);

  return (
    <>
      <header className="cw-topbar">
        <div className="cw-topbar-inner">
          <div className="cw-brand-row">
            <a href="https://sodakdave.com" className="cw-home-btn">
              &larr; sodakdave.com
            </a>
            <div>
              <div className="cw-title">ClearWater Dosing</div>
              <div className="cw-subtitle" id="cw-pool-subtitle">
                {poolSubtitle}
              </div>
            </div>
          </div>
          <nav className="cw-nav-row" aria-label="Portal pages">
            <button
              type="button"
              id="tab-report"
              className={`cw-nav-btn${currentTab === 'report' ? ' active' : ''}`}
              onClick={() => showTab('report')}
            >
              Latest Report
            </button>
            <details className="cw-dropdown" id="cw-ref-dropdown" ref={dropdownRef}>
              <summary
                id="tab-ref-group"
                className={`cw-nav-btn${isSubmenuActive ? ' active' : ''}`}
              >
                Reports &amp; Reference &#9662;
              </summary>
              <div className="cw-dropdown-menu">
                <a
                  href="#charts"
                  id="tab-charts"
                  className={currentTab === 'charts' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('charts');
                  }}
                >
                  Charts
                </a>
                <a
                  href="#maintenance"
                  id="tab-maintenance"
                  className={currentTab === 'maintenance' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('maintenance');
                  }}
                >
                  Maintenance
                </a>
                <a
                  href="#equipment"
                  id="tab-equipment"
                  className={currentTab === 'equipment' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('equipment');
                  }}
                >
                  Equipment
                </a>
                <a
                  href="#sheet"
                  id="tab-sheet"
                  className={currentTab === 'sheet' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('sheet');
                  }}
                >
                  WaterGuru Log
                </a>
                <a
                  href="#reorder"
                  id="tab-reorder"
                  className={currentTab === 'reorder' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('reorder');
                  }}
                >
                  Reorder Consumables
                </a>
                <a
                  href="#comparison"
                  id="tab-comparison"
                  className={currentTab === 'comparison' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('comparison');
                  }}
                >
                  Pool Comparison
                </a>
              </div>
            </details>
            {uploadFormUrl !== null && (
              <a
                id="nav-upload-link"
                href={uploadFormUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="cw-nav-btn"
              >
                Upload Screenshot &#8599;
              </a>
            )}
            {(!editorSession || isAdminSession(editorSession)) && (
              <button
                type="button"
                id="tab-test"
                className={`cw-nav-btn${currentTab === 'test' ? ' active' : ''}`}
                onClick={() => showTab('test')}
              >
                Test Page
              </button>
            )}
            <button
              type="button"
              id="tab-help"
              className={`cw-nav-btn${currentTab === 'help' ? ' active' : ''}`}
              onClick={() => showTab('help')}
            >
              Help
            </button>
            {editorSession ? (
              <button
                type="button"
                id="cw-lock-session-btn"
                className={`cw-nav-btn cw-lock-session-btn${
                  editorSession.role === 'dosing' ? ' cw-role-dosing' : ''
                }`}
                onClick={handleLockSession}
                title={`Signed in as ${editorSession.editor} (${formatRoleLabel(
                  editorSession.role
                )} access). Click to sign out and lock.`}
              >
                {editorSession.editor} ({formatRoleLabel(editorSession.role)}) &middot; Sign Out
              </button>
            ) : (
              <button
                type="button"
                id="cw-signin-btn"
                className="cw-nav-btn cw-signin-btn"
                onClick={() => {
                  void ensureEditorSession();
                }}
              >
                Sign In
              </button>
            )}
          </nav>
        </div>
      </header>

      <main className="cw-main">
        <div className="cw-print-header" aria-hidden="true">
          <div className="cw-print-header-left">
            <strong>ClearWater Dosing</strong> &middot; {poolSubtitle}
          </div>
          <div className="cw-print-header-right">
            {printViewTitles[currentTab]} &middot; Printed {printTimestamp}
          </div>
        </div>
        <div id="cw-loading" className={`cw-loading${isLoading ? '' : ' cw-hidden'}`}>
          Loading latest pool chemistry &amp; dosing report...
        </div>
        <div id="cw-error" className={`cw-error-box${errorMsg ? '' : ' cw-hidden'}`}>
          {errorMsg}
        </div>

        <section
          id="view-charts"
          className={`cw-view${activeView === 'charts' ? ' active' : ''}`}
        >
          <ChartsSection chartRows={chartRows} poolName={poolName} />
        </section>

        <section
          id="view-test"
          className={`cw-view${activeView === 'test' ? ' active' : ''}`}
        >
          <TestPageSection
            poolName={poolName}
            initialTestMode={initialTestMode}
            isActive={activeView === 'test'}
            editorSession={editorSession}
            onUnlockSession={handleUnlockSession}
            onLockSession={handleLockSession}
            onNavigateToReport={() => showTab('report')}
          />
        </section>

        <section
          id="view-sheet"
          className={`cw-view${activeView === 'sheet' ? ' active' : ''}`}
        >
          <LoggerSheetSection
            points={chartRows?.points ?? []}
            sheetUrl={sheetUrl}
            completions={doseCompletions}
          />
        </section>

        <section
          id="view-report"
          className={`cw-view${activeView === 'report' ? ' active' : ''}`}
        >
          {doseStatusMsg && (
            <div
              role="status"
              className={`cw-status-banner cw-dose-top-status${doseStatusMsg.isError ? ' error' : ''}`}
            >
              {doseStatusMsg.text}
            </div>
          )}
          {hasLoadedReport && reportHtml ? (
            <>
              <div
                ref={reportContainerRef}
                id="cw-report-container"
                className={`cw-report-wrap${showAllCardDetails ? '' : ' cw-hide-inactive-bars'}`}
                onClick={handleReportClick}
                dangerouslySetInnerHTML={reportMarkup}
              />
              {mixingWindowSlot && mixingWindowInfo
                ? createPortal(
                    <MixingWindowBanner
                      completedAtISO={mixingWindowInfo.completedAtISO}
                      completedBy={mixingWindowInfo.completedBy}
                    />,
                    mixingWindowSlot
                  )
                : null}
              {markAllSlot && stepSlots.length >= 2
                ? createPortal(
                    <MarkAllCompleteButton
                      allCompleted={stepSlots.every((slot) =>
                        currentReportCompletionsByStep.has(slot.stepNumber)
                      )}
                      isOpen={isMarkAllOpen}
                      isBusy={isSavingDose}
                      onToggleOpen={() => {
                        void (async () => {
                          if (!isMarkAllOpen && !editorSession) {
                            const unlocked = await handleRequestUnlock();
                            if (!unlocked) return;
                          }
                          setMarkAllInitialVal(toPacificDateTimeLocalValue(new Date()));
                          setIsMarkAllOpen((prev) => !prev);
                        })();
                      }}
                    />,
                    markAllSlot
                  )
                : null}
              {markAllFormSlot && isMarkAllOpen && editorSession && stepSlots.length >= 2
                ? createPortal(
                    <MarkAllCompleteForm
                      stepCount={stepSlots.length}
                      initialValue={markAllInitialVal}
                      isBusy={isSavingDose}
                      statusMessage={doseStatusMsg}
                      onSaveAll={handleSaveAllSteps}
                      onCancel={() => setIsMarkAllOpen(false)}
                    />,
                    markAllFormSlot
                  )
                : null}
              {stepSlots.map((slot) =>
                createPortal(
                  <StepCompletionControl
                    key={`${currentReportTimestamp}-step-${slot.stepNumber}`}
                    step={slot}
                    completion={currentReportCompletionsByStep.get(slot.stepNumber)}
                    isUnlocked={Boolean(editorSession)}
                    isBusy={isSavingDose}
                    onRequestUnlock={handleRequestUnlock}
                    onSave={handleSaveSingleStep}
                    onUndo={handleUndoSingleStep}
                  />,
                  slot.slotEl
                )
              )}
              {legendToggleSlot
                ? createPortal(
                    <button
                      id="cw-show-all-card-details"
                      type="button"
                      className={`cw-paused-toggle-btn${showAllCardDetails ? ' active' : ''}`}
                      aria-pressed={showAllCardDetails}
                      onClick={() => handleToggleShowAllCardDetails(!showAllCardDetails)}
                    >
                      Show Paused
                    </button>,
                    legendToggleSlot
                  )
                : null}
            </>
          ) : (
            <div id="cw-report-container" className="cw-report-wrap">
              {hasLoadedReport ? (
                <div className="cw-card">
                  <p>No report generated yet.</p>
                </div>
              ) : null}
            </div>
          )}
          <div className="cw-report-footer">
            {reportMeta ? (
              <span className="cw-report-footer-meta" id="cw-report-meta">
                {reportMeta}
              </span>
            ) : (
              <span />
            )}
            <div className="cw-status-actions">
              {!legendToggleSlot && hasLoadedReport && reportHtml ? (
                <button
                  id="cw-show-all-card-details"
                  type="button"
                  className={`cw-paused-toggle-btn${showAllCardDetails ? ' active' : ''}`}
                  aria-pressed={showAllCardDetails}
                  onClick={() => handleToggleShowAllCardDetails(!showAllCardDetails)}
                >
                  Show Paused
                </button>
              ) : null}
              <button
                type="button"
                className="cw-refresh-btn"
                onClick={() => loadPortalData(0)}
              >
                Refresh Data
              </button>
              <PrintButton label="Print Report" />
            </div>
          </div>
        </section>

        <section
          id="view-comparison"
          className={`cw-view${activeView === 'comparison' ? ' active' : ''}`}
        >
          <div className="cw-card">
            <div className="cw-card-header-row">
              <div>
                <h1>Pool Care Comparison (Las Vegas, 13,440 gal)</h1>
                <p>
                  How your automated ClearWater setup (Ozone + UV, 50 ppm Borates, and WaterGuru
                  SENSE S2) compares against a standard DIY pool without those upgrades and a
                  typical Las Vegas weekly pool cleaning service.
                </p>
              </div>
              <div className="cw-header-actions">
                <PrintButton label="Print Comparison" />
              </div>
            </div>
            <div className="cw-table-wrap">
              <table className="cw-table cw-comparison-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th className="cw-col-highlight">
                      Your Backyard Pool
                      <div className="cw-col-sub">Ozone/UV &middot; Borates &middot; WaterGuru</div>
                    </th>
                    <th>
                      Standard DIY Pool
                      <div className="cw-col-sub">No Ozone/UV, Borates, or WaterGuru</div>
                    </th>
                    <th>
                      Las Vegas Pool Service
                      <div className="cw-col-sub">Weekly Route Cleaning</div>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>Sanitation System</strong>
                    </td>
                    <td className="cw-col-highlight">
                      12.5% Hasachlor Liquid Chlorine + Jandy JAOPX200 Ozone &amp; UV (AOP)
                    </td>
                    <td>
                      Liquid chlorine or stabilized trichlor tabs only (no secondary oxidation)
                    </td>
                    <td>
                      Weekly trichlor tabs in floater/feeder + bulk liquid shock on service day
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Free Chlorine Targets</strong>
                      <div className="cw-col-sub">Shared 0&ndash;12 ppm scale</div>
                    </td>
                    <td className="cw-col-highlight">
                      <ComparisonRangeBar
                        maxScale={12}
                        ticks={[0, 3, 6, 9, 12]}
                        minTracks={2}
                        formatTick={(v, isLast) => (isLast ? `${v} ppm` : String(v))}
                        ariaLabel="Your Backyard Pool Free Chlorine range on 0 to 12 ppm scale"
                        bands={[
                          {
                            label: 'Winter',
                            min: 1.2,
                            max: 3.0,
                            color: '#38bdf8',
                            rangeText: '1.2–3.0 ppm',
                          },
                          {
                            label: 'Summer',
                            min: 2.5,
                            max: 4.5,
                            color: '#0369a1',
                            rangeText: '2.5–4.5 ppm',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        Summer: 2.5&ndash;4.5 ppm (4.5 ppm after sunset) &middot; Winter:
                        1.2&ndash;3.0 ppm
                      </div>
                    </td>
                    <td>
                      <ComparisonRangeBar
                        maxScale={12}
                        ticks={[0, 3, 6, 9, 12]}
                        minTracks={2}
                        formatTick={(v, isLast) => (isLast ? `${v} ppm` : String(v))}
                        ariaLabel="Standard DIY Pool Free Chlorine range on 0 to 12 ppm scale"
                        bands={[
                          {
                            label: 'Winter',
                            min: 3.0,
                            max: 5.0,
                            color: '#64748b',
                            rangeText: '3.0–5.0 ppm',
                          },
                          {
                            label: 'Summer',
                            min: 5.0,
                            max: 8.0,
                            color: '#d97706',
                            rangeText: '5.0–8.0+ ppm',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        Summer: 5.0&ndash;8.0+ ppm (7.5%+ of CYA) &middot; Winter: 3.0&ndash;5.0
                        ppm
                      </div>
                    </td>
                    <td>
                      <ComparisonRangeBar
                        maxScale={12}
                        ticks={[0, 3, 6, 9, 12]}
                        minTracks={2}
                        formatTick={(v, isLast) => (isLast ? `${v} ppm` : String(v))}
                        ariaLabel="Las Vegas Pool Service Free Chlorine swing on 0 to 12 ppm scale"
                        swingRange={{ min: 1.0, max: 12.0, color: '#fecaca' }}
                        bands={[
                          {
                            label: 'Day 6 Drop',
                            min: 0.0,
                            max: 1.5,
                            color: '#f59e0b',
                            rangeText: '<1.5 ppm',
                          },
                          {
                            label: 'Route Spike',
                            min: 8.0,
                            max: 12.0,
                            color: '#dc2626',
                            rangeText: '8–12+ ppm',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        Weekly boom-and-bust swings (8&ndash;12+ ppm on route day, dropping
                        &lt;1.5 ppm by Day 6)
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>pH Stability &amp; Buffer</strong>
                      <div className="cw-col-sub">Shared 6.8&ndash;8.4 pH scale</div>
                    </td>
                    <td className="cw-col-highlight">
                      <ComparisonRangeBar
                        minScale={6.8}
                        maxScale={8.4}
                        ticks={[6.8, 7.2, 7.6, 8.0, 8.4]}
                        formatTick={(v) => v.toFixed(1)}
                        ariaLabel="Your Backyard Pool pH range on 6.8 to 8.4 scale"
                        bands={[
                          {
                            label: 'Locked Band',
                            min: 7.5,
                            max: 7.7,
                            color: '#0369a1',
                            rangeText: '7.5–7.7',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        50 ppm Borate buffer locks pH steady at 7.5&ndash;7.7; fewer muriatic acid
                        doses
                      </div>
                    </td>
                    <td>
                      <ComparisonRangeBar
                        minScale={6.8}
                        maxScale={8.4}
                        ticks={[6.8, 7.2, 7.6, 8.0, 8.4]}
                        formatTick={(v) => v.toFixed(1)}
                        ariaLabel="Standard DIY Pool pH drift range on 6.8 to 8.4 scale"
                        bands={[
                          {
                            label: 'Typical Drift',
                            min: 7.4,
                            max: 8.2,
                            color: '#d97706',
                            rangeText: '7.4–8.2+',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        No borate buffer; hard Las Vegas fill water &amp; spillover aeration push
                        pH above 8.0 quickly
                      </div>
                    </td>
                    <td>
                      <ComparisonRangeBar
                        minScale={6.8}
                        maxScale={8.4}
                        ticks={[6.8, 7.2, 7.6, 8.0, 8.4]}
                        formatTick={(v) => v.toFixed(1)}
                        ariaLabel="Las Vegas Pool Service weekly pH swing on 6.8 to 8.4 scale"
                        swingRange={{ min: 7.0, max: 8.2, color: '#fecaca' }}
                        bands={[
                          {
                            label: 'Acid Dump',
                            min: 7.0,
                            max: 7.2,
                            color: '#f59e0b',
                            rangeText: '~7.0–7.2',
                          },
                          {
                            label: 'Pre-Visit Creep',
                            min: 7.9,
                            max: 8.2,
                            color: '#dc2626',
                            rangeText: '7.9–8.2+',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        Weekly acid &ldquo;slug dosing&rdquo; swings pH from ~7.0 to 8.0+ between
                        route stops
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>CYA (Stabilizer) &amp; Drain Cycle</strong>
                      <div className="cw-col-sub">Shared 0&ndash;150 ppm scale</div>
                    </td>
                    <td className="cw-col-highlight">
                      <ComparisonRangeBar
                        maxScale={150}
                        ticks={[0, 30, 60, 90, 120, 150]}
                        minTracks={2}
                        formatTick={(v, isLast) => (isLast ? `${v} ppm` : String(v))}
                        ariaLabel="Your Backyard Pool CYA range on 0 to 150 ppm scale"
                        bands={[
                          {
                            label: 'Controlled',
                            min: 30,
                            max: 45,
                            color: '#0369a1',
                            rangeText: '30–45 ppm',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        Held at 30&ndash;45 ppm using unstabilized liquid chlorine; drains only for
                        natural CH rise (every 3&ndash;5+ yrs)
                      </div>
                    </td>
                    <td>
                      <ComparisonRangeBar
                        maxScale={150}
                        ticks={[0, 30, 60, 90, 120, 150]}
                        minTracks={2}
                        formatTick={(v, isLast) => (isLast ? `${v} ppm` : String(v))}
                        ariaLabel="Standard DIY Pool CYA range on 0 to 150 ppm scale"
                        bands={[
                          {
                            label: 'Liquid',
                            min: 30,
                            max: 50,
                            color: '#64748b',
                            rangeText: '30–50 ppm',
                          },
                          {
                            label: 'Trichlor Tabs',
                            min: 60,
                            max: 110,
                            color: '#d97706',
                            rangeText: '60–110+ ppm',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        Controlled with liquid chlorine, or climbs past 100+ ppm if relying on
                        trichlor pucks
                      </div>
                    </td>
                    <td>
                      <ComparisonRangeBar
                        maxScale={150}
                        ticks={[0, 30, 60, 90, 120, 150]}
                        minTracks={2}
                        formatTick={(v, isLast) => (isLast ? `${v} ppm` : String(v))}
                        ariaLabel="Las Vegas Pool Service CYA buildup on 0 to 150 ppm scale"
                        swingRange={{ min: 50, max: 150, color: '#fecaca' }}
                        bands={[
                          {
                            label: 'Over-Stabilized',
                            min: 100,
                            max: 150,
                            color: '#dc2626',
                            rangeText: '100–150+ ppm',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        Trichlor tabs push CYA to 100&ndash;150+ ppm within 12&ndash;18 months,
                        forcing frequent partial or full drains
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Testing &amp; Monitoring</strong>
                    </td>
                    <td className="cw-col-highlight">
                      Automated daily WaterGuru SENSE S2 + cloud dosing reports, cold-water
                      safeguards, &amp; low-flow alerts
                    </td>
                    <td>
                      Manual Taylor drop kit or strips 2&ndash;3&times;/week; easy to miss sudden
                      UV burn-off or flow issues
                    </td>
                    <td>
                      Quick dip/reagent check once per week; chemistry or equipment issues can sit
                      unnoticed up to 7 days
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Water Feel &amp; Swim Comfort</strong>
                    </td>
                    <td className="cw-col-highlight">
                      Silky-soft borate water, low chlorine odor, UV breaks down chloramines
                      (minimal eye/skin irritation)
                    </td>
                    <td>
                      Standard water feel; higher required chlorine floor and lingering chloramines
                    </td>
                    <td>
                      Harsh chlorine spikes right after service day with noticeable chloramine
                      odor
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Algae &amp; Desert UV Defense</strong>
                    </td>
                    <td className="cw-col-highlight">
                      Multi-barrier: AOP oxidizes organics + borates inhibit algae + precise
                      post-sunset dosing
                    </td>
                    <td>
                      100% dependent on holding high FC; one missed 110&deg;F summer day can trigger
                      an algae bloom
                    </td>
                    <td>
                      Relies on heavy weekly shock plus extra algicides &amp; phosphate removers
                      (often billed separately)
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Plaster &amp; LSI Protection</strong>
                    </td>
                    <td className="cw-col-highlight">
                      Daily LSI tracking (&minus;0.30 to +0.30) using true Carbonate Alkalinity
                      (adjusted for borates &amp; CYA)
                    </td>
                    <td>
                      Periodic manual LSI math; easy to misread raw TA or miss winter corrosive
                      dips
                    </td>
                    <td>
                      Rarely adjusts TA for CYA or tracks LSI; higher risk of calcium scale on
                      waterline tile &amp; plaster
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Typical Annual Cost</strong>
                      <div className="cw-col-sub">Shared $0&ndash;$2,600/yr scale</div>
                    </td>
                    <td className="cw-col-highlight">
                      <ComparisonRangeBar
                        maxScale={2600}
                        ticks={[0, 650, 1300, 1950, 2600]}
                        formatTick={(v) =>
                          v === 0 ? '$0' : v >= 1000 ? `$${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : `$${v}`
                        }
                        ariaLabel="Your Backyard Pool annual cost on $0 to $2,600 scale"
                        bands={[
                          {
                            label: 'Annual Spend',
                            min: 450,
                            max: 650,
                            color: '#0369a1',
                            rangeText: '$450–$650/yr',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        ~$450&ndash;$650/yr (bulk liquid chlorine, muriatic acid, WaterGuru C5+
                        cassettes; UV lamps every ~2 yrs)
                      </div>
                    </td>
                    <td>
                      <ComparisonRangeBar
                        maxScale={2600}
                        ticks={[0, 650, 1300, 1950, 2600]}
                        formatTick={(v) =>
                          v === 0 ? '$0' : v >= 1000 ? `$${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : `$${v}`
                        }
                        ariaLabel="Standard DIY Pool annual cost on $0 to $2,600 scale"
                        bands={[
                          {
                            label: 'Annual Spend',
                            min: 550,
                            max: 850,
                            color: '#d97706',
                            rangeText: '$550–$850/yr',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        ~$550&ndash;$850/yr (higher chlorine &amp; acid consumption, test reagents,
                        occasional shock/algicide)
                      </div>
                    </td>
                    <td>
                      <ComparisonRangeBar
                        maxScale={2600}
                        ticks={[0, 650, 1300, 1950, 2600]}
                        formatTick={(v) =>
                          v === 0 ? '$0' : v >= 1000 ? `$${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : `$${v}`
                        }
                        ariaLabel="Las Vegas Pool Service annual cost on $0 to $2,600 scale"
                        bands={[
                          {
                            label: 'Annual Spend',
                            min: 1800,
                            max: 2600,
                            color: '#dc2626',
                            rangeText: '$1,800–$2,600+/yr',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        ~$1,800&ndash;$2,600+/yr ($140&ndash;$195/mo route fee plus filter
                        cleanings, spring chems, &amp; drain fees)
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Owner Time &amp; Effort</strong>
                      <div className="cw-col-sub">Shared 0&ndash;45 min/wk &middot; 0&ndash;39 hrs/yr</div>
                    </td>
                    <td className="cw-col-highlight">
                      <ComparisonRangeBar
                        maxScale={45}
                        ticks={[0, 15, 30, 45]}
                        formatTick={(v, isLast) => (isLast ? `${v} min/wk` : String(v))}
                        formatSecondaryTick={(v, isLast) => {
                          const hrs = Math.round((v * 52) / 60);
                          return isLast ? `${hrs} hrs/yr` : String(hrs);
                        }}
                        ariaLabel="Your Backyard Pool owner effort on 0 to 45 minutes per week and 0 to 39 hours per year scale"
                        bands={[
                          {
                            label: 'Weekly',
                            min: 5,
                            max: 10,
                            color: '#0369a1',
                            rangeText: '5–10 min/wk',
                            secondaryLabel: 'Yearly',
                            secondaryRangeText: '~4–9 hrs/yr',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        ~5&ndash;10 min/week (~4&ndash;9 hrs/yr) &mdash; follow exact ClearWater
                        dosing steps + light skimming/brushing
                      </div>
                    </td>
                    <td>
                      <ComparisonRangeBar
                        maxScale={45}
                        ticks={[0, 15, 30, 45]}
                        formatTick={(v, isLast) => (isLast ? `${v} min/wk` : String(v))}
                        formatSecondaryTick={(v, isLast) => {
                          const hrs = Math.round((v * 52) / 60);
                          return isLast ? `${hrs} hrs/yr` : String(hrs);
                        }}
                        ariaLabel="Standard DIY Pool owner effort on 0 to 45 minutes per week and 0 to 39 hours per year scale"
                        bands={[
                          {
                            label: 'Weekly',
                            min: 30,
                            max: 45,
                            color: '#d97706',
                            rangeText: '30–45 min/wk',
                            secondaryLabel: 'Yearly',
                            secondaryRangeText: '26–39 hrs/yr',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        ~30&ndash;45 min/week (26&ndash;39 hrs/yr) &mdash; manual testing, dose
                        math, frequent chlorine &amp; acid adjustments
                      </div>
                    </td>
                    <td>
                      <ComparisonRangeBar
                        maxScale={45}
                        ticks={[0, 15, 30, 45]}
                        formatTick={(v, isLast) => (isLast ? `${v} min/wk` : String(v))}
                        formatSecondaryTick={(v, isLast) => {
                          const hrs = Math.round((v * 52) / 60);
                          return isLast ? `${hrs} hrs/yr` : String(hrs);
                        }}
                        ariaLabel="Las Vegas Pool Service owner oversight on 0 to 45 minutes per week and 0 to 39 hours per year scale"
                        bands={[
                          {
                            label: 'Weekly',
                            min: 0,
                            max: 10,
                            color: '#64748b',
                            rangeText: '0–10 min/wk',
                            secondaryLabel: 'Yearly',
                            secondaryRangeText: '0–9 hrs/yr',
                          },
                        ]}
                      />
                      <div className="cw-comp-note">
                        ~0&ndash;10 min/week (0&ndash;9 hrs/yr) &mdash; minimal brushing, plus
                        auditing service quality &amp; add-on chemical invoices
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section
          id="view-equipment"
          className={`cw-view${activeView === 'equipment' ? ' active' : ''}`}
        >
          <EquipmentRosterSection
            history={equipmentHistory}
            isUnlocked={canMarkDoseComplete(editorSession)}
            currentEditorName={editorSession?.editor}
            isBusy={isSavingEquipment}
            statusMessage={equipmentStatusMsg}
            onRequestUnlock={handleRequestUnlock}
            onSaveReplacement={handleSaveEquipmentReplacement}
            onDeleteReplacement={handleDeleteEquipmentReplacement}
            onNavigateMaintenance={() => showTab('maintenance')}
          />
        </section>

        <section
          id="view-maintenance"
          className={`cw-view${activeView === 'maintenance' ? ' active' : ''}`}
        >
          <SeasonalMaintenanceSection
            completions={maintenanceCompletions}
            isUnlocked={canMarkDoseComplete(editorSession)}
            isBusy={isSavingMaintenance}
            statusMessage={maintenanceStatusMsg}
            onRequestUnlock={handleRequestUnlock}
            onSaveTask={handleSaveMaintenanceTask}
            onUndoTask={handleUndoMaintenanceTask}
            onNavigateEquipment={() => showTab('equipment')}
          />
        </section>

        <section
          id="view-reorder"
          className={`cw-view${activeView === 'reorder' ? ' active' : ''}`}
        >
          <QuickReorderSection
            links={reorderLinks}
            isActive={activeView === 'reorder'}
            onLinksChange={setReorderLinks}
            editorSession={editorSession}
            onUnlockSession={handleUnlockSession}
            onLockSession={handleLockSession}
          />
        </section>

        <section
          id="view-help"
          className={`cw-view${activeView === 'help' ? ' active' : ''}`}
        >
          <HelpSection onNavigateTab={(tab) => showTab(tab)} />
        </section>
      </main>

      <PasscodeModal
        open={passcodeModalOpen}
        title="ClearWater Sign In"
        description="Select your name (Dave, Tim, or Paul) to sign in or set your password on first visit."
        onVerify={verifyPasscodeAction}
        onSuccess={handleReportPasscodeSuccess}
        onCancel={handleReportPasscodeCancel}
      />
    </>
  );
}
