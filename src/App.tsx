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
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Droplets,
  Eye,
  EyeOff,
  FlaskConical,
  History,
  Home,
  LayoutGrid,
  LineChart,
  LogIn,
  LogOut,
  Pencil,
  Printer,
  RefreshCw,
  RotateCcw,
  Scale,
  ShoppingCart,
  SlidersHorizontal,
  Tag,
  Upload,
  User,
  Wrench,
} from 'lucide-react';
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
  WaitCountdownBadge,
  type ParsedDosingStep,
} from './components/DoseCompletionControls';
import { DosingSessionPanel } from './components/DosingSessionPanel';
import {
  buildAppleShortcutUrl,
  loadActiveDosingSession,
  loadDosingAlertPrefs,
  openAppleShortcutUrl,
  saveActiveDosingSession,
  saveDosingAlertPrefs,
  unlockWebAudio,
  type ActiveDosingSession,
  type DosingAlertPrefs,
} from './utils/dosingAlerts';
import {
  CUSTOM_EQUIPMENT_OVERRIDE_KEY,
  EQUIPMENT_CONTRACTORS_OVERRIDE_KEY,
  EQUIPMENT_RECEIPTS_OVERRIDE_KEY,
  EquipmentRosterSection,
  buildSyncableReceiptsPayload,
  loadCachedCustomEquipment,
  loadCachedEquipmentContractors,
  loadCachedEquipmentReceipts,
  parseContractorsFromOverride,
  parseCustomEquipmentFromOverride,
  parseReceiptsFromOverride,
  saveCachedCustomEquipment,
  saveCachedEquipmentContractors,
  saveCachedEquipmentReceipts,
  type EquipmentContractor,
  type EquipmentReceiptMap,
  type EquipmentRosterItem,
} from './components/EquipmentRosterSection';
import { HelpSection } from './components/HelpSection';
import { getLogRowKey, LoggerSheetSection } from './components/LoggerSheetSection';
import {
  AdminPasswordConfirmModal,
  ContentEditModal,
  ManageVersionModal,
  PasscodeModal,
} from './components/PortalModals';
import { QuickReorderSection } from './components/QuickReorderSection';
import {
  SimulatedReportPreview,
  type SimulatedReportResult,
  type SimulatorFastWaitMode,
  type SimulatorSeasonMode,
  type SimulatorTriStateMode,
} from './components/ReportSimulatorCard';
import { SandboxEmailModal } from './components/SandboxEmailModal';
import {
  SEASONAL_MAINTENANCE_GROUPS,
  SeasonalMaintenanceSection,
} from './components/SeasonalMaintenanceSection';
import {
  APP_VERSION_OVERRIDE_KEY,
  fetchStaticAppVersion,
  loadLocalAppVersion,
  normalizeVersionString,
  resolveEffectiveAppVersion,
  saveLocalAppVersion,
  type VersionJsonPayload,
} from './utils/appVersion';
import { formatSkippedText, isSkippedText } from './utils/skippedStatus';
import {
  buildPastDosingReport,
  getPastReportOverrideKey,
  parsePastReportOverride,
  type PastReportOverride,
} from './utils/pastReports';
import { buildSandboxMissingYearData } from './utils/sandboxSampleData';
import { TestPageSection } from './components/TestPageSection';
import {
  isAuthFailureError,
  isForbiddenAdminError,
  logEquipmentReplacementAction,
  markDoseCompleteAction,
  markMaintenanceCompleteAction,
  normalizeContentOverrides,
  normalizeDoseCompletions,
  normalizeEquipmentHistory,
  normalizeHiddenLogRowKeys,
  normalizeMaintenanceCompletions,
  normalizeReorderLinks,
  normalizeWeatherHistory,
  revokeSessionTokenAction,
  saveContentOverrideAction,
  sendSandboxReportEmailAction,
  toggleHideLogRowAction,
  verifyPasscodeAction,
  verifySessionTokenAction,
  type DoseCompletionRecord,
  type DoseCompletionStepInput,
  type EquipmentHistoryRecord,
  type MaintenanceCompletionRecord,
  type ReorderLinkItem,
  type SandboxEmailPayload,
  type WeatherHistoryRecord,
} from './services/reorderApi';
import {
  loadCachedContentOverrides,
  saveCachedContentOverrides,
  type ContentEditTarget,
} from './utils/contentOverrides';
import {
  evaluateAllMaintenanceReminders,
  loadCachedMaintenanceReminders,
  MAINTENANCE_REMINDERS_OVERRIDE_KEY,
  parseRemindersFromOverride,
  saveCachedMaintenanceReminders,
  type MaintenanceReminderConfig,
  type MaintenanceReminderMap,
} from './utils/maintenanceReminders';
import {
  readEditTargetFromPencil,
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
  evaluatePostDoseReading,
  summarizeChemicalUsage,
} from './utils/dosingAnalytics';
import type { DosingWaitSeverity } from './utils/dosingWait';
import {
  formatPoolDayKey,
  formatPoolShortDate,
  formatPoolTimestamp,
  parseTimestampMs,
  toPacificDateTimeLocalValue,
  toPacificISOString,
} from './utils/time';
import {
  buildWeatherByDateMap,
  fetchOpenMeteoWeatherBackfill,
  loadCachedOpenMeteoWeatherMap,
  type WeatherByDateMap,
} from './utils/weather';

interface MountedWaitTimerSlot {
  slotEl: HTMLElement;
  prevStep: number;
  nextStep: number;
  waitMinutes: number;
  severity: DosingWaitSeverity;
}

interface QaProductionSnapshot {
  doseCompletions: DoseCompletionRecord[];
  maintenanceCompletions: MaintenanceCompletionRecord[];
  maintenanceReminders: MaintenanceReminderMap;
  equipmentHistory: EquipmentHistoryRecord[];
  equipmentContractors: EquipmentContractor[];
  customEquipment: EquipmentRosterItem[];
  equipmentReceipts: EquipmentReceiptMap;
  hiddenLogRowKeys: string[];
  contentOverrides: Record<string, string>;
  reorderLinks: ReorderLinkItem[] | null;
  activeDosingSession: ActiveDosingSession | null;
  dosingAlertPrefs: DosingAlertPrefs;
}

function cloneSnapshotValue<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

type TabName =
  | 'report'
  | 'history'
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
  hiddenLogRows?: unknown;
  contentOverrides?: unknown;
  weatherHistory?: unknown;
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
  hiddenLogRows?: unknown;
  contentOverrides?: unknown;
  weatherHistory?: unknown;
}

const DOSE_COMPLETIONS_STORAGE_KEY = 'cw_dose_completions_v1';
const MAINT_COMPLETIONS_STORAGE_KEY = 'cw_maintenance_completions_v1';
const EQUIP_HISTORY_STORAGE_KEY = 'cw_equipment_history_v1';
const HIDDEN_LOG_ROWS_STORAGE_KEY = 'cw_hidden_log_rows_v1';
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

function loadCachedHiddenLogRows(): string[] {
  try {
    const raw = window.localStorage.getItem(HIDDEN_LOG_ROWS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeHiddenLogRowKeys(JSON.parse(raw));
  } catch {
    return [];
  }
}

function saveCachedHiddenLogRows(keys: string[]): void {
  try {
    window.localStorage.setItem(HIDDEN_LOG_ROWS_STORAGE_KEY, JSON.stringify(keys));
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
      ...(u.comment?.trim() ? { comment: u.comment.trim() } : {}),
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

const SUBMENU_TABS: TabName[] = [
  'charts',
  'history',
  'maintenance',
  'equipment',
  'sheet',
  'reorder',
  'comparison',
];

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
  latestFlow: number | null;
  readingTimestampMs: number | null;
  lowFlow: boolean | null;
} {
  if (!points || points.length === 0) {
    return {
      latestTempF: null,
      consecutiveSummerDays: null,
      latestFlow: null,
      readingTimestampMs: null,
      lowFlow: null,
    };
  }

  let latestPoint: ChartPoint | null = null;
  for (const pt of points) {
    if (pt.hidden) continue;
    if (!latestPoint || pt.ts > latestPoint.ts) {
      latestPoint = pt;
    }
  }

  const byDay = new Map<string, { ts: number; tempF: number }>();
  for (const pt of points) {
    if (pt.hidden) continue;
    if (typeof pt.tempF !== 'number' || !Number.isFinite(pt.tempF)) continue;
    const key = formatPoolDayKey(pt.ts, pt.shortDate || String(pt.ts));
    const existing = byDay.get(key);
    if (!existing || pt.ts > existing.ts) {
      byDay.set(key, { ts: pt.ts, tempF: pt.tempF });
    }
  }

  const daily = Array.from(byDay.values()).sort((a, b) => b.ts - a.ts);
  const latestFlow =
    latestPoint && typeof latestPoint.flow === 'number' && Number.isFinite(latestPoint.flow)
      ? latestPoint.flow
      : null;
  const readingTimestampMs =
    latestPoint && typeof latestPoint.ts === 'number' && Number.isFinite(latestPoint.ts)
      ? latestPoint.ts
      : null;
  const lowFlow = latestPoint ? Boolean(latestPoint.lowFlow) : null;

  if (daily.length === 0) {
    return {
      latestTempF: null,
      consecutiveSummerDays: null,
      latestFlow,
      readingTimestampMs,
      lowFlow,
    };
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
    latestFlow,
    readingTimestampMs,
    lowFlow,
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
  const [rawReportHtml, setRawReportHtml] = useState<string>('');
  const [reportSeasonStats, setReportSeasonStats] = useState<{
    latestTempF: number | null;
    consecutiveSummerDays: number | null;
    latestFlow: number | null;
    readingTimestampMs: number | null;
    lowFlow: boolean | null;
  }>({
    latestTempF: null,
    consecutiveSummerDays: null,
    latestFlow: null,
    readingTimestampMs: null,
    lowFlow: null,
  });
  const [selectedPastReportTs, setSelectedPastReportTs] = useState<number | null>(null);
  const [currentLogSubView, setCurrentLogSubView] = useState<'readings' | 'dosing'>('readings');
  const [logSubViewRequest, setLogSubViewRequest] = useState<{
    view: 'readings' | 'dosing';
    seq: number;
  } | null>(null);
  const [editingPastReportTs, setEditingPastReportTs] = useState<number | null>(null);
  const [pastEditInfoOpen, setPastEditInfoOpen] = useState<boolean>(false);
  const [pastEditDraft, setPastEditDraft] = useState<{
    fc: string;
    ph: string;
    ta: string;
    ch: string;
    cya: string;
    tempF: string;
    flow: string;
    seasonMode: SimulatorSeasonMode;
    suspicious: boolean;
    adminNote: string;
  }>({
    fc: '',
    ph: '',
    ta: '',
    ch: '',
    cya: '',
    tempF: '',
    flow: '',
    seasonMode: 'auto',
    suspicious: false,
    adminNote: '',
  });
  const [pastEditNotice, setPastEditNotice] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);
  const [versionAuthModalOpen, setVersionAuthModalOpen] = useState<boolean>(false);
  const [manageVersionModalOpen, setManageVersionModalOpen] = useState<boolean>(false);
  const [isVersionManagerUnlocked, setIsVersionManagerUnlocked] = useState<boolean>(false);
  const [localAppVersion, setLocalAppVersion] = useState<string | null>(() =>
    loadLocalAppVersion()
  );
  const [sessionVersionOverride, setSessionVersionOverride] = useState<string | null>(null);
  const [versionNotice, setVersionNotice] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);
  const [contentOverrides, setContentOverrides] = useState<Record<string, string>>(() =>
    loadCachedContentOverrides()
  );
  const [editingContentTarget, setEditingContentTarget] = useState<ContentEditTarget | null>(null);
  const [isSavingContentOverride, setIsSavingContentOverride] = useState<boolean>(false);
  const [contentOverrideStatus, setContentOverrideStatus] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);
  const [hasLoadedReport, setHasLoadedReport] = useState<boolean>(false);

  const [chartRows, setChartRows] = useState<ChartRowsPayload | null>(null);
  const [gasWeatherHistory, setGasWeatherHistory] = useState<WeatherHistoryRecord[]>([]);
  const [openMeteoWeatherMap, setOpenMeteoWeatherMap] = useState<WeatherByDateMap>(() =>
    loadCachedOpenMeteoWeatherMap()
  );
  const attemptedWeatherDatesRef = useRef<Set<string>>(new Set());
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
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const reportContainerRef = useRef<HTMLDivElement | null>(null);
  const currentTabRef = useRef<TabName>('report');
  const retryTimerRef = useRef<number | null>(null);

  // Named editor session persisted in tab-scoped sessionStorage until tab closes or Lock is clicked
  const [editorSession, setEditorSession] = useState<EditorSession | null>(() =>
    loadEditorSession()
  );
  // QA Mode: isolates all adds/updates in memory and restores production snapshot on exit
  const [isQaMode, setIsQaMode] = useState<boolean>(false);
  const [qaChangeCount, setQaChangeCount] = useState<number>(0);
  const [qaResetSeq, setQaResetSeq] = useState<number>(0);
  const [qaExitNotice, setQaExitNotice] = useState<string | null>(null);
  const qaProductionSnapshotRef = useRef<QaProductionSnapshot | null>(null);
  const isQaModeRef = useRef<boolean>(false);
  isQaModeRef.current = isQaMode;

  // Admin-only role emulation ('off' = normal Admin, 'dosing' = signed-in non-admin, 'guest' = signed-out visitor)
  const [emulatedRole, setEmulatedRole] = useState<'off' | 'dosing' | 'guest'>('off');
  const isRealAdmin = isAdminSession(editorSession);
  const activeEmulatedRole: 'off' | 'dosing' | 'guest' =
    isRealAdmin || isQaMode ? emulatedRole : 'off';
  const effectiveSession = useMemo<EditorSession | null>(() => {
    if (isQaMode) {
      if (activeEmulatedRole === 'guest') return null;
      return {
        editor: editorSession ? `${editorSession.editor} (QA)` : 'QA Tester',
        role: activeEmulatedRole === 'dosing' ? 'dosing' : 'admin',
        token: 'qa-mode-local',
        passcode: '',
      };
    }
    if (!editorSession) return null;
    if (activeEmulatedRole === 'guest') return null;
    if (activeEmulatedRole === 'dosing') {
      return { ...editorSession, role: 'dosing' };
    }
    return editorSession;
  }, [isQaMode, editorSession, activeEmulatedRole]);

  // Dose completion state
  const [doseCompletions, setDoseCompletions] = useState<DoseCompletionRecord[]>(() =>
    loadCachedCompletions()
  );
  // Seasonal maintenance completion state
  const [maintenanceCompletions, setMaintenanceCompletions] = useState<
    MaintenanceCompletionRecord[]
  >(() => loadCachedMaintenanceCompletions());
  const [maintenanceReminders, setMaintenanceReminders] = useState<MaintenanceReminderMap>(() =>
    loadCachedMaintenanceReminders()
  );
  const [equipmentContractors, setEquipmentContractors] = useState<EquipmentContractor[]>(() =>
    loadCachedEquipmentContractors()
  );
  const [customEquipment, setCustomEquipment] = useState<EquipmentRosterItem[]>(() =>
    loadCachedCustomEquipment()
  );
  const [equipmentReceipts, setEquipmentReceipts] = useState<EquipmentReceiptMap>(() =>
    loadCachedEquipmentReceipts()
  );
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
  // Hidden WaterGuru Log rows (Admin-controlled, excluded from Charts)
  const [hiddenLogRowKeys, setHiddenLogRowKeys] = useState<string[]>(() =>
    loadCachedHiddenLogRows()
  );
  const [isSavingHiddenRow, setIsSavingHiddenRow] = useState<boolean>(false);
  const [logStatusMsg, setLogStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  // Sandbox dry-run state (in-memory only — applies across all pages, never saved to history)
  const [sandboxReport, setSandboxReport] = useState<{
    modeLabel: string;
    createdMs: number;
    reportTimestampISO: string;
    result: SimulatedReportResult;
  } | null>(null);
  const [simulatorPreMixMode, setSimulatorPreMixMode] = useState<SimulatorTriStateMode>('auto');
  const [simulatorFastWaitMode, setSimulatorFastWaitMode] = useState<SimulatorFastWaitMode>('all');
  const [showStepsWhileRunning, setShowStepsWhileRunning] = useState<boolean>(false);
  const [expandChemRangesWhileRunning, setExpandChemRangesWhileRunning] = useState<boolean>(false);
  const [sandboxSampleChartPoints, setSandboxSampleChartPoints] = useState<ChartPoint[]>([]);
  const [sandboxDoseCompletions, setSandboxDoseCompletions] = useState<DoseCompletionRecord[]>([]);
  const [sandboxHiddenLogRowKeys, setSandboxHiddenLogRowKeys] = useState<string[]>([]);
  const [sandboxMaintenanceCompletions, setSandboxMaintenanceCompletions] = useState<
    MaintenanceCompletionRecord[]
  >([]);
  const [sandboxEquipmentHistory, setSandboxEquipmentHistory] = useState<EquipmentHistoryRecord[]>(
    []
  );
  const [sandboxReorderLinks, setSandboxReorderLinks] = useState<ReorderLinkItem[] | null>(null);
  const [sandboxContentOverrides, setSandboxContentOverrides] = useState<Record<
    string,
    string
  > | null>(null);
  const [sandboxEmailTarget, setSandboxEmailTarget] = useState<{
    modeLabel: string;
    result: SimulatedReportResult;
  } | null>(null);
  const [isSendingSandboxEmail, setIsSendingSandboxEmail] = useState<boolean>(false);
  const [sandboxEmailStatus, setSandboxEmailStatus] = useState<{
    text: string;
    isError: boolean;
    notDeployed?: boolean;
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
    setEmulatedRole('off');
  }, []);

  const handleLockSession = useCallback(() => {
    const tokenToRevoke = editorSession?.token;
    clearEditorSession();
    setEditorSession(null);
    setEmulatedRole('off');
    setIsMarkAllOpen(false);
    setVersionAuthModalOpen(false);
    setManageVersionModalOpen(false);
    setIsVersionManagerUnlocked(false);
    setVersionNotice(null);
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
  const [sessionSlot, setSessionSlot] = useState<HTMLElement | null>(null);
  const [stepSlots, setStepSlots] = useState<MountedStepSlot[]>([]);
  const [waitTimerSlots, setWaitTimerSlots] = useState<MountedWaitTimerSlot[]>([]);
  const [dosingAlertPrefs, setDosingAlertPrefs] = useState<DosingAlertPrefs>(() =>
    loadDosingAlertPrefs()
  );
  const [activeDosingSession, setActiveDosingSession] = useState<ActiveDosingSession | null>(null);

  const reportHtml = useMemo(
    () =>
      rawReportHtml
        ? tagInactiveCardBars(rawReportHtml, {
            ...reportSeasonStats,
            flowHistoryPoints: chartRows?.points ?? null,
            hiddenLogRowKeys,
            contentOverrides,
          })
        : '',
    [rawReportHtml, reportSeasonStats, chartRows?.points, hiddenLogRowKeys, contentOverrides]
  );

  const reportMarkup = useMemo(() => ({ __html: reportHtml }), [reportHtml]);

  useLayoutEffect(() => {
    const root = reportContainerRef.current;
    setLegendToggleSlot(root?.querySelector<HTMLElement>('#cw-legend-toggle-slot') ?? null);
    setMixingWindowSlot(root?.querySelector<HTMLElement>('#cw-mixing-window-slot') ?? null);
    setMarkAllSlot(root?.querySelector<HTMLElement>('#cw-dosing-all-slot') ?? null);
    setMarkAllFormSlot(root?.querySelector<HTMLElement>('#cw-dosing-all-form-slot') ?? null);
    setSessionSlot(root?.querySelector<HTMLElement>('.cw-dosing-session-slot') ?? null);

    if (!root) {
      setStepSlots([]);
      setWaitTimerSlots([]);
      return;
    }

    const cards = Array.from(root.querySelectorAll<HTMLElement>('.cw-dosing-card'));
    const discovered: MountedStepSlot[] = [];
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
    const discoveredTimers: MountedWaitTimerSlot[] = [];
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

  // Sync visual completed / skipped highlight on each dosing step card DOM node
  useEffect(() => {
    for (const slot of stepSlots) {
      const comp = currentReportCompletionsByStep.get(slot.stepNumber);
      const isSkipped = Boolean(comp && isSkippedText(comp.comment));
      const isDone = Boolean(comp) && !isSkipped;
      slot.cardEl.classList.toggle('cw-dosing-card-completed', isDone);
      slot.cardEl.classList.toggle('cw-dosing-card-skipped', isSkipped);
    }
  }, [stepSlots, currentReportCompletionsByStep]);

  // Restore an active dosing session for the currently loaded report
  useEffect(() => {
    if (!currentReportTimestamp) {
      setActiveDosingSession(null);
      return;
    }
    setActiveDosingSession(loadActiveDosingSession(currentReportTimestamp));
  }, [currentReportTimestamp]);

  // Keep the top "Start Adding Chemicals" launcher and compact section icon toggles synced with active session state
  useEffect(() => {
    const root = reportContainerRef.current;
    if (!root) return;
    const isRunning = Boolean(activeDosingSession);
    const chemExpandBtn = root.querySelector<HTMLButtonElement>('.cw-chem-expand-btn');
    if (chemExpandBtn) {
      const chemLabel = expandChemRangesWhileRunning
        ? 'Shrink Chemistry Ranges'
        : 'Expand Chemistry Ranges';
      chemExpandBtn.setAttribute('aria-expanded', String(expandChemRangesWhileRunning));
      chemExpandBtn.setAttribute('aria-label', chemLabel);
      chemExpandBtn.setAttribute('title', chemLabel);
    }
    const stepsExpandBtn = root.querySelector<HTMLButtonElement>('.cw-steps-expand-btn');
    if (stepsExpandBtn) {
      const stepsLabel = showStepsWhileRunning ? 'Shrink Dosing Steps' : 'Expand Dosing Steps';
      stepsExpandBtn.setAttribute('aria-expanded', String(showStepsWhileRunning));
      stepsExpandBtn.setAttribute('aria-label', stepsLabel);
      stepsExpandBtn.setAttribute('title', stepsLabel);
    }
    const launcher = root.querySelector<HTMLElement>('.cw-dosing-launcher');
    const startBtn = root.querySelector<HTMLButtonElement>('.cw-prep-start-btn');
    if (!launcher || !startBtn) return;
    launcher.classList.toggle('cw-session-running', isRunning);
    startBtn.classList.toggle('is-running', isRunning);
    startBtn.setAttribute('aria-expanded', String(isRunning));
    startBtn.textContent = isRunning ? 'Dosing Timer Running' : 'Start Adding Chemicals';
  }, [activeDosingSession, sessionSlot, expandChemRangesWhileRunning, showStepsWhileRunning]);

  const handleUpdateDosingAlertPrefs = useCallback(
    (next: DosingAlertPrefs) => {
      setDosingAlertPrefs(next);
      if (isQaMode) {
        setQaChangeCount((c) => c + 1);
      } else {
        saveDosingAlertPrefs(next);
      }
    },
    [isQaMode]
  );

  const handleUpdateDosingSession = useCallback(
    (updater: (prev: ActiveDosingSession | null) => ActiveDosingSession | null) => {
      setActiveDosingSession((prev) => {
        const next = updater(prev);
        if (!isQaMode) {
          saveActiveDosingSession(next);
        }
        return next;
      });
    },
    [isQaMode]
  );

  const handleStartDosingSession = useCallback(() => {
    unlockWebAudio();
    if (!currentReportTimestamp) return;
    setShowStepsWhileRunning(false);
    setExpandChemRangesWhileRunning(false);
    setActiveDosingSession((prev) => {
      if (prev && prev.reportKey === currentReportTimestamp) {
        return prev;
      }
      const next: ActiveDosingSession = {
        reportKey: currentReportTimestamp,
        startedAtMs: Date.now(),
        firedTimerIds: [],
        scheduledPushoverIds: [],
      };
      if (!isQaMode) {
        saveActiveDosingSession(next);
      }
      return next;
    });
  }, [currentReportTimestamp, isQaMode]);

  const handleEndDosingSession = useCallback(() => {
    setActiveDosingSession(null);
    setShowStepsWhileRunning(false);
    setExpandChemRangesWhileRunning(false);
    if (!isQaMode) {
      saveActiveDosingSession(null);
    }
  }, [isQaMode]);

  const promptForEditorSession = useCallback((): Promise<EditorSession | null> => {
    return new Promise((resolve) => {
      passcodeResolverRef.current = resolve;
      setPasscodeModalOpen(true);
    });
  }, []);

  const ensureEditorSession = useCallback(async (): Promise<EditorSession | null> => {
    if (canMarkDoseComplete(effectiveSession) && effectiveSession) {
      return effectiveSession;
    }
    const verified = await promptForEditorSession();
    if (verified) {
      handleUnlockSession(verified);
    }
    return verified;
  }, [effectiveSession, handleUnlockSession, promptForEditorSession]);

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
    async (
      updates: DoseCompletionStepInput[],
      overrideReportTimestamp?: string
    ): Promise<boolean> => {
      const targetReportTs = overrideReportTimestamp || currentReportTimestamp;
      if (!targetReportTs || updates.length === 0) {
        return false;
      }

      const session = await ensureEditorSession();
      if (!session) {
        return false;
      }

      const previous = doseCompletions;
      const optimistic = applyStepCompletionUpdates(
        previous,
        targetReportTs,
        updates,
        session.editor
      );

      if (isQaMode) {
        setDoseCompletions(optimistic);
        setQaChangeCount((c) => c + 1);
        setDoseStatusMsg({
          text: 'QA Mode: dose updated in memory only — will be removed when QA Mode exits.',
          isError: false,
        });
        return true;
      }

      setDoseCompletions(optimistic);
      saveCachedCompletions(optimistic);
      setIsSavingDose(true);
      setDoseStatusMsg(null);

      const res = await markDoseCompleteAction({
        auth: { token: session.token, passcode: session.passcode },
        reportTimestamp: targetReportTs,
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
      isQaMode,
    ]
  );

  const maybeAutoOpenShortcutAfterStep = useCallback(
    (completedStep: ParsedDosingStep, completedAtISO: string, comment: string) => {
      if (
        !activeDosingSession ||
        !dosingAlertPrefs.autoOpenShortcut ||
        completedStep.isPrepStep ||
        isSkippedText(comment)
      ) {
        return;
      }
      const completedMs = Date.parse(completedAtISO);
      if (!Number.isFinite(completedMs)) return;

      const matchingWait = waitTimerSlots.find(
        (w) =>
          w.prevStep === completedStep.stepNumber &&
          !currentReportCompletionsByStep.has(w.nextStep)
      );
      let waitMinutes = matchingWait?.waitMinutes ?? 0;
      let nextTitle = '';
      let nextActionLabel = '';

      if (matchingWait) {
        const nextSlot = stepSlots.find((s) => s.stepNumber === matchingWait.nextStep);
        const completedDisplay = completedStep.displayStepNumber ?? completedStep.stepNumber;
        const nextDisplay = nextSlot ? (nextSlot.displayStepNumber ?? nextSlot.stepNumber) : matchingWait.nextStep;
        nextTitle = `Wait after Step ${completedDisplay} before Step ${nextDisplay}`;
        nextActionLabel = nextSlot
          ? `Step ${nextDisplay}: ${[nextSlot.chemical, nextSlot.amount].filter(Boolean).join(' — ')}`
          : `Step ${nextDisplay}`;
      } else {
        const chemSteps = stepSlots.filter((s) => !s.isPrepStep);
        const allOthersDone =
          chemSteps.length > 0 &&
          chemSteps.every(
            (s) =>
              s.stepNumber === completedStep.stepNumber ||
              currentReportCompletionsByStep.has(s.stepNumber)
          );
        if (allOthersDone) {
          waitMinutes = 30;
          nextTitle = 'Final Cleaning Mode Circulation (30 min)';
          nextActionLabel = 'Exit Cleaning Mode & return pump to normal schedule';
        }
      }

      if (waitMinutes <= 0) return;
      const readyAtMs = completedMs + waitMinutes * 60000;
      const remainingMs = readyAtMs - Date.now();
      if (remainingMs <= 1000) return;

      const readyAtLabel = formatPoolTimestamp(new Date(readyAtMs).toISOString());
      const url = buildAppleShortcutUrl({
        shortcutName: dosingAlertPrefs.shortcutName,
        inputMode: dosingAlertPrefs.shortcutInputMode,
        remainingMinutes: remainingMs / 60000,
        readyAtLabel,
        title: nextTitle,
        nextActionLabel,
      });
      openAppleShortcutUrl(url);
    },
    [
      activeDosingSession,
      currentReportCompletionsByStep,
      dosingAlertPrefs,
      stepSlots,
      waitTimerSlots,
    ]
  );

  const handleSaveSingleStep = useCallback(
    async (
      step: ParsedDosingStep,
      completedAtISO: string,
      comment: string,
      skipAutoShortcut = false
    ): Promise<boolean> => {
      const canLaunchSync = !skipAutoShortcut && canMarkDoseComplete(effectiveSession);
      if (canLaunchSync) {
        maybeAutoOpenShortcutAfterStep(step, completedAtISO, comment);
      }
      const ok = await submitDoseCompletionUpdates([
        {
          stepNumber: step.stepNumber,
          chemical: step.chemical,
          amount: step.amount,
          completedAtISO,
          ...(comment.trim() ? { comment: comment.trim() } : {}),
        },
      ]);
      if (ok && !skipAutoShortcut && !canLaunchSync) {
        maybeAutoOpenShortcutAfterStep(step, completedAtISO, comment);
      }
      return ok;
    },
    [effectiveSession, maybeAutoOpenShortcutAfterStep, submitDoseCompletionUpdates]
  );

  const handleQuickCompleteStep = useCallback(
    async (step: ParsedDosingStep): Promise<boolean> => {
      return handleSaveSingleStep(step, new Date().toISOString(), '', true);
    },
    [handleSaveSingleStep]
  );

  const handleQuickSkipStep = useCallback(
    async (step: ParsedDosingStep): Promise<boolean> => {
      return handleSaveSingleStep(step, new Date().toISOString(), formatSkippedText(''));
    },
    [handleSaveSingleStep]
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
    async (completedAtISO: string, comment: string): Promise<boolean> => {
      const cleanedComment = comment.trim();
      const updates: DoseCompletionStepInput[] = stepSlots.map((slot) => ({
        stepNumber: slot.stepNumber,
        chemical: slot.chemical,
        amount: slot.amount,
        completedAtISO,
        ...(cleanedComment ? { comment: cleanedComment } : {}),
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

      const previous = sandboxReport ? sandboxMaintenanceCompletions : maintenanceCompletions;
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

      if (sandboxReport) {
        setSandboxMaintenanceCompletions(optimistic);
        setMaintenanceStatusMsg({
          text: 'Sandbox mode: updated in memory only — not saved to history.',
          isError: false,
        });
        return true;
      }

      if (isQaMode) {
        setMaintenanceCompletions(optimistic);
        setQaChangeCount((c) => c + 1);
        setMaintenanceStatusMsg({
          text: 'QA Mode: updated in memory only — will be removed when QA Mode exits.',
          isError: false,
        });
        return true;
      }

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
    [
      ensureEditorSession,
      handleLockSession,
      handleUnlockSession,
      isQaMode,
      maintenanceCompletions,
      sandboxMaintenanceCompletions,
      sandboxReport,
    ]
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
      receiptUrl?: string;
      notes?: string;
      remove?: boolean;
    }): Promise<boolean> => {
      const session = await ensureEditorSession();
      if (!session) {
        return false;
      }

      const previous = sandboxReport ? sandboxEquipmentHistory : equipmentHistory;
      const kept = previous.filter((rec) => rec.id !== params.id);
      const loggedAtISO = toPacificISOString(new Date()) ?? new Date().toISOString();
      const cleanedReplacedBy = (params.replacedBy ?? '').trim() || session.editor;
      const cleanedWarrantyExpires = (params.warrantyExpires ?? '').trim();
      const cleanedReceiptUrl = (params.receiptUrl ?? '').trim();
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
              ...(cleanedReceiptUrl ? { receiptUrl: cleanedReceiptUrl } : {}),
              ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
              loggedBy: session.editor,
              loggedAtISO,
            },
          ];

      if (sandboxReport) {
        setSandboxEquipmentHistory(optimistic);
        setEquipmentStatusMsg({
          text: 'Sandbox mode: updated in memory only — not saved to history.',
          isError: false,
        });
        return true;
      }

      if (isQaMode) {
        setEquipmentHistory(optimistic);
        setQaChangeCount((c) => c + 1);
        setEquipmentStatusMsg({
          text: 'QA Mode: equipment log updated in memory only — will be removed when QA Mode exits.',
          isError: false,
        });
        return true;
      }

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
        receiptUrl: cleanedReceiptUrl,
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
    [
      ensureEditorSession,
      equipmentHistory,
      handleLockSession,
      handleUnlockSession,
      isQaMode,
      sandboxEquipmentHistory,
      sandboxReport,
    ]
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
      receiptUrl?: string;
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
        receiptUrl: entry.receiptUrl,
        notes: entry.notes,
        remove: true,
      }),
    [submitEquipmentReplacement]
  );

  const handleToggleHideLogRow = useCallback(
    async (row: ChartPoint, hide: boolean): Promise<boolean> => {
      const rowKey = getLogRowKey(row);
      const rowLabel = formatPoolTimestamp(row.ts, row.label);
      const previous = sandboxReport ? sandboxHiddenLogRowKeys : hiddenLogRowKeys;
      const optimistic = hide
        ? Array.from(new Set([...previous, rowKey]))
        : previous.filter((k) => k !== rowKey);

      if (isQaMode) {
        setHiddenLogRowKeys(optimistic);
        setQaChangeCount((c) => c + 1);
        setLogStatusMsg({
          text: `QA Mode: ${hide ? 'hid' : 'restored'} reading (${rowLabel}) in memory only — will be removed when QA Mode exits.`,
          isError: false,
        });
        return true;
      }

      if (!editorSession || !isAdminSession(editorSession)) {
        setLogStatusMsg({
          text: 'Admin access (Dave or Tim) is required to hide or unhide WaterGuru Log rows.',
          isError: true,
        });
        return false;
      }

      if (sandboxReport) {
        setSandboxHiddenLogRowKeys(optimistic);
        setLogStatusMsg({
          text: `Sandbox mode: ${hide ? 'hid' : 'restored'} reading (${rowLabel}) in memory only — not saved to history.`,
          isError: false,
        });
        return true;
      }

      setHiddenLogRowKeys(optimistic);
      saveCachedHiddenLogRows(optimistic);
      setIsSavingHiddenRow(true);
      setLogStatusMsg(null);

      const res = await toggleHideLogRowAction({
        auth: { token: editorSession.token, passcode: editorSession.passcode },
        rowKey,
        rowLabel,
        hidden: hide,
      });

      setIsSavingHiddenRow(false);

      if (res.ok) {
        if (
          (res.editor && res.editor !== editorSession.editor) ||
          (res.role && res.role !== editorSession.role)
        ) {
          handleUnlockSession({
            ...editorSession,
            editor: res.editor || editorSession.editor,
            role: res.role || editorSession.role,
          });
        }
        const authoritative = res.hiddenLogRows ?? optimistic;
        setHiddenLogRowKeys(authoritative);
        saveCachedHiddenLogRows(authoritative);
        setLogStatusMsg({
          text: hide
            ? `Hid reading (${rowLabel}) from WaterGuru Log and Charts.`
            : `Restored reading (${rowLabel}) to WaterGuru Log and Charts.`,
          isError: false,
        });
        return true;
      }

      if (res.notDeployed) {
        setLogStatusMsg({
          text: `${hide ? 'Hidden' : 'Restored'} in this browser (${editorSession.editor}) — deploy toggleHideLogRow in Apps Script to sync across devices.`,
          isError: false,
        });
        return true;
      }

      if (isForbiddenAdminError(res.error)) {
        setHiddenLogRowKeys(previous);
        saveCachedHiddenLogRows(previous);
        setLogStatusMsg({ text: res.error, isError: true });
        return false;
      }

      if (isAuthFailureError(res.error)) {
        handleLockSession();
      }
      setHiddenLogRowKeys(previous);
      saveCachedHiddenLogRows(previous);
      setLogStatusMsg({
        text: res.error || 'Unable to update hidden status for that log row.',
        isError: true,
      });
      return false;
    },
    [
      editorSession,
      handleLockSession,
      handleUnlockSession,
      hiddenLogRowKeys,
      isQaMode,
      sandboxHiddenLogRowKeys,
      sandboxReport,
    ]
  );

  const sandboxChartPoint = useMemo<ChartPoint | null>(() => {
    if (!sandboxReport) return null;
    const v = sandboxReport.result.parsedValues;
    return {
      ts: sandboxReport.createdMs,
      label: sandboxReport.result.generatedAtLabel,
      shortDate: formatPoolShortDate(sandboxReport.createdMs),
      season: sandboxReport.result.activeSeason,
      fc: v.fc,
      ph: v.ph,
      ta: v.ta,
      carbAlk: v.carbAlk,
      ch: v.ch,
      cya: v.cya,
      tempF: v.tempF,
      lsi: v.lsi,
      flow: v.flow,
      lowFlow: sandboxReport.result.lowFlowDetected,
      suspicious: sandboxReport.result.suspiciousTriggered,
      isSandbox: true,
    };
  }, [sandboxReport]);

  const effectiveHiddenLogRowKeys = sandboxReport ? sandboxHiddenLogRowKeys : hiddenLogRowKeys;

  const effectiveLogPoints = useMemo<ChartPoint[]>(() => {
    const basePoints = chartRows?.points ?? [];
    if (!sandboxChartPoint) return basePoints;
    if (sandboxSampleChartPoints.length === 0) {
      return [...basePoints, sandboxChartPoint];
    }
    return [...basePoints, ...sandboxSampleChartPoints, sandboxChartPoint].sort(
      (a, b) => a.ts - b.ts
    );
  }, [chartRows?.points, sandboxChartPoint, sandboxSampleChartPoints]);

  const effectiveDoseCompletions = useMemo<DoseCompletionRecord[]>(() => {
    if (!sandboxReport) return doseCompletions;
    return sandboxDoseCompletions;
  }, [doseCompletions, sandboxDoseCompletions, sandboxReport]);

  const weatherByDate = useMemo<WeatherByDateMap>(
    () => buildWeatherByDateMap(gasWeatherHistory, openMeteoWeatherMap),
    [gasWeatherHistory, openMeteoWeatherMap]
  );

  useEffect(() => {
    if (!hasLoadedReport && effectiveLogPoints.length === 0 && effectiveDoseCompletions.length === 0) {
      return;
    }

    const gasDateSet = new Set(gasWeatherHistory.map((rec) => rec.date));
    const neededDates = new Set<string>();

    for (const pt of effectiveLogPoints) {
      const dayKey = formatPoolDayKey(pt.ts) || formatPoolDayKey(pt.label);
      if (dayKey) neededDates.add(dayKey);
    }
    for (const rec of effectiveDoseCompletions) {
      const dayKey =
        formatPoolDayKey(rec.completedAtISO) || formatPoolDayKey(rec.reportTimestamp);
      if (dayKey) neededDates.add(dayKey);
    }

    const missingDates = Array.from(neededDates).filter(
      (dateKey) =>
        !gasDateSet.has(dateKey) &&
        !openMeteoWeatherMap[dateKey] &&
        !attemptedWeatherDatesRef.current.has(dateKey)
    );

    if (missingDates.length === 0) return;

    const controller = new AbortController();
    let cancelled = false;

    void fetchOpenMeteoWeatherBackfill(missingDates, controller.signal).then((fetchedMap) => {
      if (cancelled) return;
      for (const d of missingDates) {
        attemptedWeatherDatesRef.current.add(d);
      }
      if (Object.keys(fetchedMap).length > 0) {
        setOpenMeteoWeatherMap((prev) => ({ ...prev, ...fetchedMap }));
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    effectiveDoseCompletions,
    effectiveLogPoints,
    gasWeatherHistory,
    hasLoadedReport,
    openMeteoWeatherMap,
  ]);

  const sandboxCompletionsByStep = useMemo<Record<number, DoseCompletionRecord>>(() => {
    const map: Record<number, DoseCompletionRecord> = {};
    if (!sandboxReport) return map;
    for (const rec of sandboxDoseCompletions) {
      if (matchesReportTimestamp(rec.reportTimestamp, sandboxReport.reportTimestampISO)) {
        map[rec.stepNumber] = rec;
      }
    }
    return map;
  }, [sandboxDoseCompletions, sandboxReport]);

  const handleSandboxSaveSingleStep = useCallback(
    async (step: ParsedDosingStep, completedAtISO: string, comment: string): Promise<boolean> => {
      if (!sandboxReport) return false;
      const editorName = editorSession?.editor || 'Sandbox';
      setSandboxDoseCompletions((prev) =>
        applyStepCompletionUpdates(
          prev,
          sandboxReport.reportTimestampISO,
          [
            {
              stepNumber: step.stepNumber,
              chemical: step.chemical,
              amount: step.amount,
              completedAtISO,
              ...(comment.trim() ? { comment: comment.trim() } : {}),
            },
          ],
          editorName
        )
      );
      return true;
    },
    [editorSession?.editor, sandboxReport]
  );

  const handleSandboxUndoSingleStep = useCallback(
    async (step: ParsedDosingStep): Promise<boolean> => {
      if (!sandboxReport) return false;
      setSandboxDoseCompletions((prev) =>
        applyStepCompletionUpdates(
          prev,
          sandboxReport.reportTimestampISO,
          [
            {
              stepNumber: step.stepNumber,
              chemical: step.chemical,
              amount: step.amount,
              completedAtISO: null,
            },
          ],
          editorSession?.editor || 'Sandbox'
        )
      );
      return true;
    },
    [editorSession?.editor, sandboxReport]
  );

  const handleSandboxSaveAllSteps = useCallback(
    async (
      steps: ParsedDosingStep[],
      completedAtISO: string,
      comment: string
    ): Promise<boolean> => {
      if (!sandboxReport) return false;
      const cleanedComment = comment.trim();
      const editorName = editorSession?.editor || 'Sandbox';
      setSandboxDoseCompletions((prev) =>
        applyStepCompletionUpdates(
          prev,
          sandboxReport.reportTimestampISO,
          steps.map((step) => ({
            stepNumber: step.stepNumber,
            chemical: step.chemical,
            amount: step.amount,
            completedAtISO,
            ...(cleanedComment ? { comment: cleanedComment } : {}),
          })),
          editorName
        )
      );
      return true;
    },
    [editorSession?.editor, sandboxReport]
  );

  const handleEnterSandbox = useCallback(
    (summary: { modeLabel: string; result: SimulatedReportResult }) => {
      const createdMs = Date.now();
      const reportTimestampISO =
        toPacificISOString(createdMs) ?? new Date(createdMs).toISOString();
      const sampleBundle = buildSandboxMissingYearData({
        existingPoints: chartRows?.points ?? [],
        existingDoseCompletions: doseCompletions,
        existingMaintenanceCompletions: maintenanceCompletions,
        existingEquipmentHistory: equipmentHistory,
        nowMs: createdMs,
      });
      setSandboxReport({
        modeLabel: summary.modeLabel,
        createdMs,
        reportTimestampISO,
        result: summary.result,
      });
      setSandboxSampleChartPoints(sampleBundle.chartPoints);
      setSandboxDoseCompletions([...doseCompletions, ...sampleBundle.doseCompletions]);
      setSandboxHiddenLogRowKeys([...hiddenLogRowKeys]);
      setSandboxMaintenanceCompletions([
        ...maintenanceCompletions,
        ...sampleBundle.maintenanceCompletions,
      ]);
      setSandboxEquipmentHistory([...equipmentHistory, ...sampleBundle.equipmentHistory]);
      setSandboxReorderLinks(reorderLinks ? reorderLinks.map((item) => ({ ...item })) : null);
      setSandboxContentOverrides({ ...contentOverrides });
      setLogStatusMsg(null);
      setMaintenanceStatusMsg(null);
      setEquipmentStatusMsg(null);
    },
    [
      chartRows?.points,
      contentOverrides,
      doseCompletions,
      equipmentHistory,
      hiddenLogRowKeys,
      maintenanceCompletions,
      reorderLinks,
    ]
  );

  const handleExitSandbox = useCallback(() => {
    setSandboxReport(null);
    setSandboxSampleChartPoints([]);
    setSandboxDoseCompletions([]);
    setSandboxHiddenLogRowKeys([]);
    setSandboxMaintenanceCompletions([]);
    setSandboxEquipmentHistory([]);
    setSandboxReorderLinks(null);
    setSandboxContentOverrides(null);
    setLogStatusMsg(null);
    setMaintenanceStatusMsg(null);
    setEquipmentStatusMsg(null);
  }, []);

  const handleOpenSandboxEmail = useCallback(
    (summary: { modeLabel: string; result: SimulatedReportResult }) => {
      setSandboxEmailStatus(null);
      setSandboxEmailTarget(summary);
    },
    []
  );

  const handleSendSandboxEmail = useCallback(
    async (params: {
      to: string;
      subject: string;
      note: string;
      payload: SandboxEmailPayload;
    }): Promise<boolean> => {
      if (isQaMode) {
        setSandboxEmailStatus({
          text: 'QA Mode active: live email sending is disabled during QA. Use "Copy Text" or exit QA Mode to send real emails.',
          isError: false,
        });
        return false;
      }

      if (!editorSession || !isAdminSession(editorSession)) {
        setSandboxEmailStatus({
          text: 'Admin access (Dave or Tim) is required to send sandbox emails via Apps Script.',
          isError: true,
        });
        return false;
      }

      setIsSendingSandboxEmail(true);
      setSandboxEmailStatus(null);

      const res = await sendSandboxReportEmailAction({
        auth: { token: editorSession.token, passcode: editorSession.passcode },
        to: params.to,
        subject: params.subject,
        note: params.note,
        payload: params.payload,
      });

      setIsSendingSandboxEmail(false);

      if (res.ok) {
        if (
          (res.editor && res.editor !== editorSession.editor) ||
          (res.role && res.role !== editorSession.role)
        ) {
          handleUnlockSession({
            ...editorSession,
            editor: res.editor || editorSession.editor,
            role: res.role || editorSession.role,
          });
        }
        const targetText = res.sentTo ? ` to ${res.sentTo}` : '';
        const quotaText =
          typeof res.remainingQuota === 'number'
            ? ` (${res.remainingQuota} daily email quota remaining)`
            : '';
        setSandboxEmailStatus({
          text: `Sandbox email sent${targetText}${quotaText}. Live log & charts were not modified.`,
          isError: false,
        });
        return true;
      }

      if (res.notDeployed) {
        setSandboxEmailStatus({
          text: 'Apps Script action "sendSandboxReportEmail" is not deployed yet. Add it from Help → Design Docs → GAS API, or use "Open in Mail App" / "Copy Text" below.',
          isError: false,
          notDeployed: true,
        });
        return false;
      }

      if (isAuthFailureError(res.error)) {
        handleLockSession();
      }
      setSandboxEmailStatus({
        text: res.error || 'Unable to send sandbox email.',
        isError: true,
      });
      return false;
    },
    [editorSession, handleLockSession, handleUnlockSession]
  );

  const visibleChartRows = useMemo<ChartRowsPayload | null>(() => {
    if (!chartRows && !sandboxChartPoint) return null;
    const hiddenSet = new Set(effectiveHiddenLogRowKeys);
    const filteredPoints = effectiveLogPoints.filter(
      (pt) => !pt.hidden && !hiddenSet.has(getLogRowKey(pt))
    );
    return {
      ...(chartRows ?? { hasSheet: true, windowDays: 365 }),
      hasSheet: true,
      points: filteredPoints,
    };
  }, [chartRows, effectiveHiddenLogRowKeys, effectiveLogPoints, sandboxChartPoint]);

  const effectiveContentOverrides = useMemo(
    () => (sandboxReport && sandboxContentOverrides ? sandboxContentOverrides : contentOverrides),
    [contentOverrides, sandboxContentOverrides, sandboxReport]
  );

  const pastReportCandidates = useMemo<ChartPoint[]>(() => {
    const hiddenSet = new Set(effectiveHiddenLogRowKeys);
    const showHiddenForAdmin = isAdminSession(effectiveSession);
    const activeSandboxTs = sandboxReport?.createdMs ?? null;
    return effectiveLogPoints
      .filter((pt) => {
        if (!Number.isFinite(pt.ts)) return false;
        if (sandboxReport) {
          if (activeSandboxTs !== null && pt.ts === activeSandboxTs) return false;
        } else if (pt.isSandbox) {
          return false;
        }
        return showHiddenForAdmin || (!pt.hidden && !hiddenSet.has(getLogRowKey(pt)));
      })
      .sort((a, b) => b.ts - a.ts);
  }, [effectiveLogPoints, effectiveHiddenLogRowKeys, effectiveSession, sandboxReport]);

  const selectedPastReportIndex = useMemo(() => {
    if (pastReportCandidates.length === 0) return -1;
    if (selectedPastReportTs !== null) {
      const idx = pastReportCandidates.findIndex((pt) => pt.ts === selectedPastReportTs);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [pastReportCandidates, selectedPastReportTs]);

  const selectedPastReport = useMemo(() => {
    if (selectedPastReportIndex < 0) return null;
    const pt = pastReportCandidates[selectedPastReportIndex];
    const prevChrono = pastReportCandidates[selectedPastReportIndex + 1] ?? null;
    const override = parsePastReportOverride(
      effectiveContentOverrides[getPastReportOverrideKey(pt.ts)]
    );
    return buildPastDosingReport(pt, prevChrono, effectiveDoseCompletions, override);
  }, [
    pastReportCandidates,
    selectedPastReportIndex,
    effectiveDoseCompletions,
    effectiveContentOverrides,
  ]);

  const mixingWindowInfo = useMemo(() => {
    if (doseCompletions.length === 0) return null;
    let best: { completedMs: number; completedAtISO: string; completedBy?: string } | null = null;

    for (const rec of doseCompletions) {
      if (isSkippedText(rec.comment)) continue;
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

  const latestPostDoseEvaluation = useMemo(() => {
    const rawPts = Array.isArray(chartRows?.points) ? chartRows.points : [];
    if (rawPts.length === 0 || doseCompletions.length === 0) return null;
    const sorted = [...rawPts]
      .filter((p) => Number.isFinite(p.ts) && !p.hidden)
      .sort((a, b) => a.ts - b.ts);
    if (sorted.length === 0) return null;
    const latestPt = sorted[sorted.length - 1];
    const prevPt = sorted.length >= 2 ? sorted[sorted.length - 2] : null;
    const evalResult = evaluatePostDoseReading(latestPt, prevPt, doseCompletions);
    return evalResult.status === 'none' ? null : evalResult;
  }, [chartRows, doseCompletions]);

  const sandboxPostDoseEvaluation = useMemo(() => {
    if (!sandboxChartPoint || effectiveDoseCompletions.length === 0) return null;
    const livePts = Array.isArray(chartRows?.points)
      ? [...chartRows.points]
          .filter((p) => Number.isFinite(p.ts) && !p.hidden)
          .sort((a, b) => a.ts - b.ts)
      : [];
    const prevPt = livePts.length > 0 ? livePts[livePts.length - 1] : null;
    const evalResult = evaluatePostDoseReading(
      sandboxChartPoint,
      prevPt,
      effectiveDoseCompletions
    );
    return evalResult.status === 'none' ? null : evalResult;
  }, [chartRows, effectiveDoseCompletions, sandboxChartPoint]);

  const comparisonUsageYtd = useMemo(
    () => summarizeChemicalUsage(effectiveDoseCompletions, 'ytd'),
    [effectiveDoseCompletions]
  );

  const comparisonUsageAll = useMemo(
    () => summarizeChemicalUsage(effectiveDoseCompletions, 'all'),
    [effectiveDoseCompletions]
  );

  const isAdminUser = isAdminSession(effectiveSession);

  const handleSaveContentOverride = useCallback(
    async (key: string, value: string, label: string): Promise<boolean> => {
      const previous = contentOverrides;
      const optimistic = { ...previous, [key]: value };

      if (isQaMode) {
        setContentOverrides(optimistic);
        setQaChangeCount((c) => c + 1);
        setContentOverrideStatus(null);
        return true;
      }

      if (!editorSession || !isAdminSession(editorSession)) {
        setContentOverrideStatus({
          text: 'Admin access (Dave or Tim) is required to edit notes and instructions.',
          isError: true,
        });
        return false;
      }

      setContentOverrides(optimistic);
      saveCachedContentOverrides(optimistic);
      setIsSavingContentOverride(true);
      setContentOverrideStatus(null);

      const res = await saveContentOverrideAction({
        auth: { token: editorSession.token, passcode: editorSession.passcode },
        key,
        value,
        label,
      });

      setIsSavingContentOverride(false);

      if (res.ok) {
        if (
          (res.editor && res.editor !== editorSession.editor) ||
          (res.role && res.role !== editorSession.role)
        ) {
          handleUnlockSession({
            ...editorSession,
            editor: res.editor || editorSession.editor,
            role: res.role || editorSession.role,
          });
        }
        const authoritative = res.overrides ?? optimistic;
        setContentOverrides(authoritative);
        saveCachedContentOverrides(authoritative);
        return true;
      }

      if (res.notDeployed) {
        return true;
      }

      if (isAuthFailureError(res.error)) {
        handleLockSession();
      }
      setContentOverrides(previous);
      saveCachedContentOverrides(previous);
      setContentOverrideStatus({
        text: res.error || 'Unable to save content edit.',
        isError: true,
      });
      return false;
    },
    [contentOverrides, editorSession, handleLockSession, handleUnlockSession, isQaMode]
  );

  const handleResetContentOverride = useCallback(
    async (key: string, label: string): Promise<boolean> => {
      const previous = contentOverrides;
      const optimistic = { ...previous };
      delete optimistic[key];

      if (isQaMode) {
        setContentOverrides(optimistic);
        setQaChangeCount((c) => c + 1);
        setContentOverrideStatus(null);
        return true;
      }

      if (!editorSession || !isAdminSession(editorSession)) {
        return false;
      }

      setContentOverrides(optimistic);
      saveCachedContentOverrides(optimistic);
      setIsSavingContentOverride(true);
      setContentOverrideStatus(null);

      const res = await saveContentOverrideAction({
        auth: { token: editorSession.token, passcode: editorSession.passcode },
        key,
        value: null,
        label,
      });

      setIsSavingContentOverride(false);

      if (res.ok) {
        const authoritative = res.overrides ?? optimistic;
        setContentOverrides(authoritative);
        saveCachedContentOverrides(authoritative);
        return true;
      }

      if (res.notDeployed) {
        return true;
      }

      if (isAuthFailureError(res.error)) {
        handleLockSession();
      }
      setContentOverrides(previous);
      saveCachedContentOverrides(previous);
      setContentOverrideStatus({
        text: res.error || 'Unable to reset content override.',
        isError: true,
      });
      return false;
    },
    [contentOverrides, editorSession, handleLockSession, isQaMode]
  );

  const [remoteAppVersion, setRemoteAppVersion] = useState<VersionJsonPayload | null>(null);

  useEffect(() => {
    let active = true;
    void fetchStaticAppVersion().then((payload) => {
      if (active && payload) {
        setRemoteAppVersion(payload);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isAdminUser) {
      setVersionAuthModalOpen(false);
      setManageVersionModalOpen(false);
      setIsVersionManagerUnlocked(false);
      setVersionNotice(null);
    }
  }, [isAdminUser]);

  const effectiveAppVersion = useMemo(
    () =>
      resolveEffectiveAppVersion(
        contentOverrides,
        remoteAppVersion,
        localAppVersion,
        sessionVersionOverride
      ),
    [contentOverrides, remoteAppVersion, localAppVersion, sessionVersionOverride]
  );

  const footerBuildMeta = useMemo(() => {
    const year = new Date().getFullYear();

    const rawCommit = (effectiveAppVersion.commit || '').trim();
    const hexMatch = rawCommit.match(/^([0-9a-f]{7,40})\b/i);
    const shortCommit = hexMatch
      ? hexMatch[1].slice(0, 7)
      : !rawCommit || /local|uncommitted/i.test(rawCommit)
        ? 'local'
        : rawCommit;

    const rawBuiltAt = (effectiveAppVersion.builtAt || '').trim();
    let shortDate = '';
    if (rawBuiltAt && rawBuiltAt.toLowerCase() !== 'unknown') {
      shortDate = rawBuiltAt.split(/\s+at\s+/i)[0].trim();
    } else if (effectiveAppVersion.updatedAt) {
      const m = effectiveAppVersion.updatedAt.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) {
        const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
        shortDate = new Intl.DateTimeFormat('en-US', {
          timeZone: 'UTC',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        }).format(dt);
      }
    }
    if (!shortDate) {
      shortDate = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Los_Angeles',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(new Date());
    }

    const buildLabel = effectiveAppVersion.buildNumber.startsWith('#')
      ? `Build ${effectiveAppVersion.buildNumber}`
      : `Build #${effectiveAppVersion.buildNumber}`;

    const fullTitle = [
      `v${effectiveAppVersion.version}`,
      buildLabel,
      rawCommit || shortCommit,
      rawBuiltAt && rawBuiltAt.toLowerCase() !== 'unknown' ? rawBuiltAt : shortDate,
      effectiveAppVersion.branch,
      effectiveAppVersion.environment,
    ]
      .filter(Boolean)
      .join(' · ');

    return {
      year,
      buildLabel,
      shortCommit,
      shortDate,
      fullTitle,
    };
  }, [effectiveAppVersion]);

  const handleSaveManagedVersion = useCallback(
    async (rawNext: string): Promise<boolean> => {
      if (
        !isVersionManagerUnlocked ||
        !isAdminUser ||
        !editorSession ||
        !isAdminSession(editorSession)
      ) {
        setVersionNotice({
          text: 'Admin password confirmation is required before saving a version.',
          isError: true,
        });
        return false;
      }

      const normalized = normalizeVersionString(rawNext);
      if (!normalized) {
        setVersionNotice({
          text: 'Enter a valid version using digits, dots, hyphens, or letters (for example, 1.1.0 or 2027.01.01.1).',
          isError: true,
        });
        return false;
      }

      setVersionNotice(null);
      const prevLocal = localAppVersion;
      const prevSession = sessionVersionOverride;

      saveLocalAppVersion(normalized);
      setLocalAppVersion(normalized);
      setSessionVersionOverride(normalized);

      const ok = await handleSaveContentOverride(
        APP_VERSION_OVERRIDE_KEY,
        normalized,
        'App Version'
      );

      if (!ok) {
        saveLocalAppVersion(prevLocal);
        setLocalAppVersion(prevLocal);
        setSessionVersionOverride(prevSession);
        setVersionNotice({
          text: 'Unable to save the new version to the backend. Please verify your admin session and try again.',
          isError: true,
        });
        return false;
      }

      return true;
    },
    [
      editorSession,
      handleSaveContentOverride,
      isAdminUser,
      isVersionManagerUnlocked,
      localAppVersion,
      sessionVersionOverride,
    ]
  );

  const handleSelectPastReport = useCallback((ts: number | null) => {
    setSelectedPastReportTs(ts);
    setEditingPastReportTs(null);
    setPastEditInfoOpen(false);
    setPastEditNotice(null);
  }, []);

  const handleOpenPastReportEditor = useCallback(() => {
    if (!isAdminUser || !selectedPastReport) return;
    const eff = selectedPastReport.effectiveInputs;
    setPastEditDraft({
      fc: eff.fc,
      ph: eff.ph,
      ta: eff.ta,
      ch: eff.ch,
      cya: eff.cya,
      tempF: eff.tempF,
      flow: eff.flow,
      seasonMode: eff.seasonMode,
      suspicious: eff.suspiciousMode === 'on',
      adminNote: selectedPastReport.override?.adminNote || '',
    });
    setPastEditNotice(null);
    setEditingPastReportTs(selectedPastReport.point.ts);
  }, [isAdminUser, selectedPastReport]);

  const handleSavePastReportEdit = useCallback(async () => {
    if (!isAdminUser || !selectedPastReport) return;
    const payload: PastReportOverride = {
      fc: pastEditDraft.fc.trim(),
      ph: pastEditDraft.ph.trim(),
      ta: pastEditDraft.ta.trim(),
      ch: pastEditDraft.ch.trim(),
      cya: pastEditDraft.cya.trim(),
      tempF: pastEditDraft.tempF.trim(),
      flow: pastEditDraft.flow.trim(),
      seasonMode: pastEditDraft.seasonMode,
      suspicious: pastEditDraft.suspicious,
      ...(pastEditDraft.adminNote.trim() ? { adminNote: pastEditDraft.adminNote.trim() } : {}),
      updatedBy: effectiveSession?.editor || 'Admin',
      updatedAtISO: toPacificISOString(new Date()) ?? new Date().toISOString(),
    };
    const key = getPastReportOverrideKey(selectedPastReport.point.ts);
    if (sandboxReport) {
      setSandboxContentOverrides((prev) => ({
        ...(prev ?? contentOverrides),
        [key]: JSON.stringify(payload),
      }));
      setEditingPastReportTs(null);
      setPastEditNotice({
        text: `Sandbox edits applied for ${selectedPastReport.report.generatedAtLabel} (in memory only).`,
        isError: false,
      });
      return;
    }
    const ok = await handleSaveContentOverride(
      key,
      JSON.stringify(payload),
      `Past Report (${selectedPastReport.report.generatedAtLabel})`
    );
    if (ok) {
      setEditingPastReportTs(null);
      setPastEditNotice({
        text: `Saved Admin edits for ${selectedPastReport.report.generatedAtLabel}.`,
        isError: false,
      });
    } else {
      setPastEditNotice({
        text: 'Unable to save edits to this past report.',
        isError: true,
      });
    }
  }, [
    contentOverrides,
    effectiveSession?.editor,
    handleSaveContentOverride,
    isAdminUser,
    pastEditDraft,
    sandboxReport,
    selectedPastReport,
  ]);

  const handleResetPastReportEdit = useCallback(async () => {
    if (!isAdminUser || !selectedPastReport) return;
    const key = getPastReportOverrideKey(selectedPastReport.point.ts);
    if (sandboxReport) {
      setSandboxContentOverrides((prev) => {
        const next = { ...(prev ?? contentOverrides) };
        delete next[key];
        return next;
      });
      setEditingPastReportTs(null);
      setPastEditNotice({
        text: `Restored original values for ${selectedPastReport.report.generatedAtLabel} (sandbox).`,
        isError: false,
      });
      return;
    }
    const ok = await handleResetContentOverride(
      key,
      `Past Report (${selectedPastReport.report.generatedAtLabel})`
    );
    if (ok) {
      setEditingPastReportTs(null);
      setPastEditNotice({
        text: `Restored original WaterGuru values for ${selectedPastReport.report.generatedAtLabel}.`,
        isError: false,
      });
    }
  }, [contentOverrides, handleResetContentOverride, isAdminUser, sandboxReport, selectedPastReport]);

  const handleSavePastSingleStep = useCallback(
    async (step: ParsedDosingStep, completedAtISO: string, comment: string): Promise<boolean> => {
      if (!isAdminUser || !selectedPastReport) return false;
      const targetTs =
        toPacificISOString(selectedPastReport.point.ts) ||
        selectedPastReport.report.generatedAtLabel;
      const updates: DoseCompletionStepInput[] = [
        {
          stepNumber: step.stepNumber,
          chemical: step.chemical,
          amount: step.amount,
          completedAtISO,
          ...(comment.trim() ? { comment: comment.trim() } : {}),
        },
      ];
      if (sandboxReport) {
        setSandboxDoseCompletions((prev) =>
          applyStepCompletionUpdates(prev, targetTs, updates, effectiveSession?.editor || 'Sandbox')
        );
        return true;
      }
      return submitDoseCompletionUpdates(updates, targetTs);
    },
    [
      effectiveSession?.editor,
      isAdminUser,
      sandboxReport,
      selectedPastReport,
      submitDoseCompletionUpdates,
    ]
  );

  const handleUndoPastSingleStep = useCallback(
    async (step: ParsedDosingStep): Promise<boolean> => {
      if (!isAdminUser || !selectedPastReport) return false;
      const targetTs =
        toPacificISOString(selectedPastReport.point.ts) ||
        selectedPastReport.report.generatedAtLabel;
      const updates: DoseCompletionStepInput[] = [
        {
          stepNumber: step.stepNumber,
          chemical: step.chemical,
          amount: step.amount,
          completedAtISO: null,
        },
      ];
      if (sandboxReport) {
        setSandboxDoseCompletions((prev) =>
          applyStepCompletionUpdates(prev, targetTs, updates, effectiveSession?.editor || 'Sandbox')
        );
        return true;
      }
      return submitDoseCompletionUpdates(updates, targetTs);
    },
    [
      effectiveSession?.editor,
      isAdminUser,
      sandboxReport,
      selectedPastReport,
      submitDoseCompletionUpdates,
    ]
  );

  const handleSavePastAllSteps = useCallback(
    async (
      steps: ParsedDosingStep[],
      completedAtISO: string,
      comment: string
    ): Promise<boolean> => {
      if (!isAdminUser || !selectedPastReport) return false;
      const cleanedComment = comment.trim();
      const targetTs =
        toPacificISOString(selectedPastReport.point.ts) ||
        selectedPastReport.report.generatedAtLabel;
      const updates: DoseCompletionStepInput[] = steps.map((step) => ({
        stepNumber: step.stepNumber,
        chemical: step.chemical,
        amount: step.amount,
        completedAtISO,
        ...(cleanedComment ? { comment: cleanedComment } : {}),
      }));
      if (sandboxReport) {
        setSandboxDoseCompletions((prev) =>
          applyStepCompletionUpdates(prev, targetTs, updates, effectiveSession?.editor || 'Sandbox')
        );
        return true;
      }
      return submitDoseCompletionUpdates(updates, targetTs);
    },
    [
      effectiveSession?.editor,
      isAdminUser,
      sandboxReport,
      selectedPastReport,
      submitDoseCompletionUpdates,
    ]
  );

  const activeMaintenanceCompletions = sandboxReport
    ? sandboxMaintenanceCompletions
    : maintenanceCompletions;

  const maintenanceReminderSummary = useMemo(
    () =>
      evaluateAllMaintenanceReminders(
        SEASONAL_MAINTENANCE_GROUPS,
        activeMaintenanceCompletions,
        maintenanceReminders
      ),
    [activeMaintenanceCompletions, maintenanceReminders]
  );

  const handleUpdateMaintenanceReminder = useCallback(
    (taskId: string, config: MaintenanceReminderConfig | null) => {
      setMaintenanceReminders((prev) => {
        const next: MaintenanceReminderMap = { ...prev };
        if (config === null) {
          delete next[taskId];
        } else {
          next[taskId] = config;
        }
        if (isQaMode) {
          setQaChangeCount((c) => c + 1);
          setMaintenanceStatusMsg({
            text: 'QA Mode: reminder updated in memory only — will be removed when QA Mode exits.',
            isError: false,
          });
          return next;
        }
        saveCachedMaintenanceReminders(next);

        if (effectiveSession && isAdminSession(effectiveSession)) {
          void saveContentOverrideAction({
            auth: { token: effectiveSession.token, passcode: effectiveSession.passcode },
            key: MAINTENANCE_REMINDERS_OVERRIDE_KEY,
            value: JSON.stringify(next),
            label: 'Maintenance Reminders',
          }).catch(() => {
            // Local reminder settings already persisted
          });
        }
        return next;
      });
    },
    [effectiveSession, isQaMode]
  );

  const handleUpdateEquipmentContractors = useCallback(
    (nextContractors: EquipmentContractor[]) => {
      setEquipmentContractors(nextContractors);
      if (isQaMode) {
        setQaChangeCount((c) => c + 1);
        setEquipmentStatusMsg({
          text: 'QA Mode: contractors updated in memory only — will be removed when QA Mode exits.',
          isError: false,
        });
        return;
      }
      saveCachedEquipmentContractors(nextContractors);

      if (effectiveSession && isAdminSession(effectiveSession)) {
        void saveContentOverrideAction({
          auth: { token: effectiveSession.token, passcode: effectiveSession.passcode },
          key: EQUIPMENT_CONTRACTORS_OVERRIDE_KEY,
          value: JSON.stringify(nextContractors),
          label: 'Equipment Contractors',
        }).catch(() => {
          // Local contractor list already persisted
        });
      }
    },
    [effectiveSession, isQaMode]
  );

  const handleUpdateCustomEquipment = useCallback(
    (nextItems: EquipmentRosterItem[]) => {
      setCustomEquipment(nextItems);
      if (isQaMode) {
        setQaChangeCount((c) => c + 1);
        setEquipmentStatusMsg({
          text: 'QA Mode: equipment roster updated in memory only — will be removed when QA Mode exits.',
          isError: false,
        });
        return;
      }
      saveCachedCustomEquipment(nextItems);

      if (effectiveSession && isAdminSession(effectiveSession)) {
        void saveContentOverrideAction({
          auth: { token: effectiveSession.token, passcode: effectiveSession.passcode },
          key: CUSTOM_EQUIPMENT_OVERRIDE_KEY,
          value: JSON.stringify(nextItems),
          label: 'Custom Equipment Roster',
        }).catch(() => {
          // Local custom equipment list already persisted
        });
      }
    },
    [effectiveSession, isQaMode]
  );

  const handleUpdateEquipmentReceipts = useCallback(
    (nextReceipts: EquipmentReceiptMap) => {
      setEquipmentReceipts(nextReceipts);
      if (isQaMode) {
        setQaChangeCount((c) => c + 1);
        setEquipmentStatusMsg({
          text: 'QA Mode: receipts updated in memory only — will be removed when QA Mode exits.',
          isError: false,
        });
        return;
      }
      const savedLocally = saveCachedEquipmentReceipts(nextReceipts);
      if (!savedLocally) {
        setEquipmentStatusMsg({
          text: 'Browser storage is full for large receipt files — try pasting a Google Drive or receipt URL instead.',
          isError: true,
        });
      }

      if (effectiveSession && isAdminSession(effectiveSession)) {
        const syncable = buildSyncableReceiptsPayload(nextReceipts);
        void saveContentOverrideAction({
          auth: { token: effectiveSession.token, passcode: effectiveSession.passcode },
          key: EQUIPMENT_RECEIPTS_OVERRIDE_KEY,
          value: JSON.stringify(syncable),
          label: 'Equipment Receipts',
        }).catch(() => {
          // Local receipt attachments already persisted
        });
      }
    },
    [effectiveSession, isQaMode]
  );

  const handleReorderLinksChange = useCallback(
    (nextLinks: ReorderLinkItem[]) => {
      setReorderLinks(nextLinks);
      if (isQaMode) {
        setQaChangeCount((c) => c + 1);
      }
    },
    [isQaMode]
  );

  const handleReportClick = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;

      const chemExpandBtn = target?.closest<HTMLButtonElement>('.cw-chem-expand-btn');
      if (chemExpandBtn) {
        setExpandChemRangesWhileRunning((prev) => !prev);
        return;
      }

      const stepsExpandBtn = target?.closest<HTMLButtonElement>('.cw-steps-expand-btn');
      if (stepsExpandBtn) {
        setShowStepsWhileRunning((prev) => !prev);
        return;
      }

      const pencilBtn = target?.closest<HTMLButtonElement>('.cw-admin-edit-pencil');
      if (pencilBtn) {
        if (!isAdminUser) return;
        const editTarget = readEditTargetFromPencil(pencilBtn);
        if (editTarget) {
          setContentOverrideStatus(null);
          setEditingContentTarget(editTarget);
        }
        return;
      }

      const prepStartBtn = target?.closest<HTMLButtonElement>('.cw-prep-start-btn');
      if (prepStartBtn) {
        unlockWebAudio();
        if (!activeDosingSession) {
          handleStartDosingSession();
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
    [activeDosingSession, handleStartDosingSession, isAdminUser]
  );

  const closeDropdown = useCallback(() => {
    const dropdown = dropdownRef.current;
    if (dropdown && dropdown.hasAttribute('open')) {
      dropdown.removeAttribute('open');
    }
    setUserMenuOpen(false);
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

  const openLogSubView = useCallback(
    (view: 'readings' | 'dosing') => {
      setCurrentLogSubView(view);
      setLogSubViewRequest({ view, seq: Date.now() });
      showTab('sheet');
    },
    [showTab]
  );

  const handleSetEmulatedRole = useCallback(
    (mode: 'off' | 'dosing' | 'guest') => {
      setEmulatedRole(mode);
      if (mode !== 'off') {
        setEditingContentTarget(null);
        setEditingPastReportTs(null);
        setVersionAuthModalOpen(false);
        setManageVersionModalOpen(false);
        setIsVersionManagerUnlocked(false);
        if (mode === 'guest') {
          setIsMarkAllOpen(false);
        }
        if (currentTabRef.current === 'test') {
          showTab('report');
        }
      }
    },
    [showTab]
  );

  const loadPortalData = useCallback(
    async (retryCount?: number) => {
      if (isQaModeRef.current) {
        return;
      }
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
        const baseSanitizedHtml = p.latestReportHtml
          ? scaleReportTo13440Gallons(
              stripChemistryRangesSection(sanitizeReportHtml(p.latestReportHtml))
            )
          : '';
        setReportSeasonStats(seasonStats);
        setRawReportHtml(baseSanitizedHtml);
        setHasLoadedReport(true);

        const rawBackendOverrides = data.contentOverrides ?? p.contentOverrides;
        if (rawBackendOverrides && typeof rawBackendOverrides === 'object') {
          const normalizedOverrides = normalizeContentOverrides(rawBackendOverrides);
          if (Object.keys(normalizedOverrides).length > 0) {
            setContentOverrides((prev) => {
              const merged = { ...prev, ...normalizedOverrides };
              saveCachedContentOverrides(merged);
              return merged;
            });
            const backendReminders = parseRemindersFromOverride(normalizedOverrides);
            if (backendReminders && Object.keys(backendReminders).length > 0) {
              setMaintenanceReminders((prev) => {
                const mergedRem = { ...prev, ...backendReminders };
                saveCachedMaintenanceReminders(mergedRem);
                return mergedRem;
              });
            }
            const backendContractors = parseContractorsFromOverride(normalizedOverrides);
            if (backendContractors) {
              setEquipmentContractors(backendContractors);
              saveCachedEquipmentContractors(backendContractors);
            }
            const backendCustomEquipment = parseCustomEquipmentFromOverride(normalizedOverrides);
            if (backendCustomEquipment) {
              setCustomEquipment(backendCustomEquipment);
              saveCachedCustomEquipment(backendCustomEquipment);
            }
            const backendReceipts = parseReceiptsFromOverride(normalizedOverrides);
            if (backendReceipts && Object.keys(backendReceipts).length > 0) {
              setEquipmentReceipts((prev) => {
                const merged: EquipmentReceiptMap = { ...backendReceipts, ...prev };
                for (const [key, remoteRec] of Object.entries(backendReceipts)) {
                  const localRec = prev[key];
                  merged[key] = localRec
                    ? { ...remoteRec, ...localRec, url: localRec.url || remoteRec.url }
                    : remoteRec;
                }
                saveCachedEquipmentReceipts(merged);
                return merged;
              });
            }
          }
        }

        const readingMs = extractReportReadingMs(
          baseSanitizedHtml,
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
        const rawBackendHidden = data.hiddenLogRows ?? p.hiddenLogRows;
        if (Array.isArray(rawBackendHidden)) {
          const normalizedHidden = normalizeHiddenLogRowKeys(rawBackendHidden);
          setHiddenLogRowKeys(normalizedHidden);
          saveCachedHiddenLogRows(normalizedHidden);
        } else {
          setHiddenLogRowKeys(loadCachedHiddenLogRows());
        }
        setDoseStatusMsg(null);
        setMaintenanceStatusMsg(null);
        setEquipmentStatusMsg(null);
        setLogStatusMsg(null);
        setIsMarkAllOpen(false);

        setChartRows(data.chartRows ?? null);
        const rawBackendWeather = data.weatherHistory ?? p.weatherHistory;
        setGasWeatherHistory(normalizeWeatherHistory(rawBackendWeather));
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
      const userMenu = userMenuRef.current;
      if (userMenu && !userMenu.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };

    const handleDocumentKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('keydown', handleDocumentKeyDown);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('click', handleDocumentClick);
      document.removeEventListener('keydown', handleDocumentKeyDown);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
    };
  }, [loadPortalData]);

  const restoreProductionFromQaSnapshot = useCallback((snap: QaProductionSnapshot) => {
    const restored = cloneSnapshotValue(snap);
    setDoseCompletions(restored.doseCompletions);
    setMaintenanceCompletions(restored.maintenanceCompletions);
    setMaintenanceReminders(restored.maintenanceReminders);
    setEquipmentHistory(restored.equipmentHistory);
    setEquipmentContractors(restored.equipmentContractors);
    setCustomEquipment(restored.customEquipment);
    setEquipmentReceipts(restored.equipmentReceipts);
    setHiddenLogRowKeys(restored.hiddenLogRowKeys);
    setContentOverrides(restored.contentOverrides);
    setReorderLinks(restored.reorderLinks);
    setActiveDosingSession(restored.activeDosingSession);
    setDosingAlertPrefs(restored.dosingAlertPrefs);
    setDoseStatusMsg(null);
    setMaintenanceStatusMsg(null);
    setEquipmentStatusMsg(null);
    setLogStatusMsg(null);
    setContentOverrideStatus(null);
    setIsMarkAllOpen(false);
    setEditingContentTarget(null);
  }, []);

  const handleEnterQaMode = useCallback(() => {
    if (isQaModeRef.current) return;
    if (sandboxReport) {
      handleExitSandbox();
    }
    qaProductionSnapshotRef.current = cloneSnapshotValue<QaProductionSnapshot>({
      doseCompletions,
      maintenanceCompletions,
      maintenanceReminders,
      equipmentHistory,
      equipmentContractors,
      customEquipment,
      equipmentReceipts,
      hiddenLogRowKeys,
      contentOverrides,
      reorderLinks,
      activeDosingSession,
      dosingAlertPrefs,
    });
    isQaModeRef.current = true;
    setIsQaMode(true);
    setQaChangeCount(0);
    setQaExitNotice(null);
    setDoseStatusMsg(null);
    setMaintenanceStatusMsg(null);
    setEquipmentStatusMsg(null);
    setLogStatusMsg(null);
    setContentOverrideStatus(null);
  }, [
    activeDosingSession,
    contentOverrides,
    customEquipment,
    doseCompletions,
    dosingAlertPrefs,
    equipmentContractors,
    equipmentHistory,
    equipmentReceipts,
    handleExitSandbox,
    hiddenLogRowKeys,
    maintenanceCompletions,
    maintenanceReminders,
    reorderLinks,
    sandboxReport,
  ]);

  const handleResetQaData = useCallback(() => {
    if (!isQaModeRef.current || !qaProductionSnapshotRef.current) return;
    restoreProductionFromQaSnapshot(qaProductionSnapshotRef.current);
    setQaChangeCount(0);
    setQaResetSeq((s) => s + 1);
  }, [restoreProductionFromQaSnapshot]);

  const handleExitQaMode = useCallback(() => {
    const discarded = qaChangeCount;
    const snap = qaProductionSnapshotRef.current;
    isQaModeRef.current = false;
    setIsQaMode(false);
    setQaChangeCount(0);
    setEmulatedRole('off');
    if (snap) {
      restoreProductionFromQaSnapshot(snap);
      qaProductionSnapshotRef.current = null;
    }
    setQaExitNotice(
      discarded > 0
        ? `QA Mode deactivated — ${discarded} QA ${discarded === 1 ? 'change' : 'changes'} discarded and production restored.`
        : 'QA Mode deactivated — production restored.'
    );
    void loadPortalData(0);
  }, [loadPortalData, qaChangeCount, restoreProductionFromQaSnapshot]);

  useEffect(() => {
    if (!qaExitNotice) return;
    const timer = window.setTimeout(() => setQaExitNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [qaExitNotice]);

  const isSubmenuActive = SUBMENU_TABS.includes(currentTab);
  const printViewTitles: Record<TabName, string> = {
    report: 'Dosing Report',
    history: 'Lookup Old Reports',
    charts: 'Charts',
    comparison: 'Pool Comparison',
    equipment: 'Equipment',
    maintenance: 'Maintenance',
    sheet: 'WaterGuru Log',
    reorder: 'Reorder Consumables',
    test: 'Tools & Simulator',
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
            <a
              href="https://sodakdave.com"
              className="cw-home-btn"
              aria-label="Back to sodakdave.com"
              title="Back to sodakdave.com"
            >
              <ArrowLeft size={18} aria-hidden="true" />
              <Home size={19} aria-hidden="true" />
            </a>
            <div className="cw-brand-center">
              <div className="cw-title">ClearWater Dosing</div>
              <div className="cw-subtitle" id="cw-pool-subtitle">
                {poolSubtitle}
              </div>
            </div>
            <div className="cw-user-menu-wrap" ref={userMenuRef}>
              <button
                type="button"
                id="cw-user-avatar-btn"
                className={`cw-avatar-trigger${
                  effectiveSession
                    ? effectiveSession.role === 'dosing'
                      ? ' cw-avatar-dosing'
                      : ' cw-avatar-admin'
                    : ' cw-avatar-guest'
                }${activeEmulatedRole !== 'off' ? ' is-emulating' : ''}${userMenuOpen ? ' is-open' : ''}${currentTab === 'test' ? ' is-test-active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                aria-label={
                  activeEmulatedRole === 'dosing'
                    ? `${editorSession?.editor || 'Admin'} (Emulating Non-Admin Dosing User) menu`
                    : activeEmulatedRole === 'guest'
                      ? `${editorSession?.editor || 'Admin'} (Emulating Guest) menu`
                      : effectiveSession
                        ? `${effectiveSession.editor} (${formatRoleLabel(effectiveSession.role)}) menu`
                        : 'Account menu'
                }
                title={
                  activeEmulatedRole === 'dosing'
                    ? 'Previewing Non-Admin (Dosing User)'
                    : activeEmulatedRole === 'guest'
                      ? 'Previewing Guest (Signed Out)'
                      : effectiveSession
                        ? `${effectiveSession.editor} (${formatRoleLabel(effectiveSession.role)})`
                        : 'Account menu — Sign In or open Tools & Simulator'
                }
                onClick={() => setUserMenuOpen((prev) => !prev)}
              >
                <span className="cw-avatar-circle" aria-hidden="true">
                  {effectiveSession ? (
                    effectiveSession.editor
                      .trim()
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase() || '')
                      .join('') || 'U'
                  ) : (
                    <User size={16} />
                  )}
                </span>
                <ChevronDown size={14} className="cw-avatar-caret" aria-hidden="true" />
              </button>

              {userMenuOpen && (
                <div
                  className="cw-avatar-menu"
                  role="menu"
                  aria-label="User menu"
                >
                  <div className="cw-avatar-menu-header">
                    {activeEmulatedRole !== 'off' ? (
                      <>
                        <div className="cw-avatar-menu-name">
                          {activeEmulatedRole === 'guest'
                            ? 'Guest (Preview)'
                            : `${editorSession?.editor || 'User'} (Non-Admin)`}
                        </div>
                        <div className="cw-avatar-menu-role cw-avatar-menu-role-emulate">
                          {activeEmulatedRole === 'guest'
                            ? 'Emulating Signed-Out Guest'
                            : 'Emulating Dosing Access'}
                        </div>
                      </>
                    ) : effectiveSession ? (
                      <>
                        <div className="cw-avatar-menu-name">{effectiveSession.editor}</div>
                        <div className="cw-avatar-menu-role">
                          {formatRoleLabel(effectiveSession.role)} Access
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="cw-avatar-menu-name">Guest</div>
                        <div className="cw-avatar-menu-role">Not signed in</div>
                      </>
                    )}
                  </div>
                  <div className="cw-avatar-menu-divider" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    id="cw-avatar-refresh-btn"
                    className={`cw-avatar-menu-item${isLoading ? ' is-loading' : ''}`}
                    disabled={isLoading || isQaMode}
                    title={isQaMode ? 'Exit QA Mode to refresh live production data' : undefined}
                    onClick={() => {
                      setUserMenuOpen(false);
                      loadPortalData(0);
                    }}
                  >
                    <RefreshCw size={15} className="cw-nav-refresh-icon" aria-hidden="true" />
                    <span>
                      {isQaMode
                        ? 'Refresh Disabled (QA Mode)'
                        : isLoading
                          ? 'Refreshing...'
                          : 'Refresh Data'}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    id="cw-qa-mode-toggle-btn"
                    className={`cw-avatar-menu-item${isQaMode ? ' cw-avatar-menu-qa-active' : ' cw-avatar-menu-qa'}`}
                    onClick={() => {
                      setUserMenuOpen(false);
                      if (isQaMode) {
                        handleExitQaMode();
                      } else {
                        handleEnterQaMode();
                      }
                    }}
                  >
                    <FlaskConical size={15} aria-hidden="true" />
                    <span>{isQaMode ? 'Exit QA Mode & Restore Prod' : 'Start QA Mode'}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    id="cw-avatar-print-btn"
                    className="cw-avatar-menu-item"
                    onClick={() => {
                      setUserMenuOpen(false);
                      window.setTimeout(() => window.print(), 60);
                    }}
                  >
                    <Printer size={15} aria-hidden="true" />
                    <span>Print {printViewTitles[currentTab]}</span>
                  </button>
                  {isAdminUser && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        id="tab-test"
                        className={`cw-avatar-menu-item${currentTab === 'test' ? ' active' : ''}`}
                        onClick={() => {
                          setUserMenuOpen(false);
                          showTab('test');
                        }}
                      >
                        <SlidersHorizontal size={15} aria-hidden="true" />
                        <span>Tools &amp; Simulator</span>
                      </button>
                      {isRealAdmin && !isQaMode && (
                        <button
                          type="button"
                          role="menuitem"
                          id="cw-manage-version-btn"
                          className="cw-avatar-menu-item cw-avatar-menu-version-item"
                          onClick={() => {
                            setUserMenuOpen(false);
                            setIsVersionManagerUnlocked(false);
                            setVersionNotice(null);
                            setVersionAuthModalOpen(true);
                          }}
                        >
                          <Tag size={15} aria-hidden="true" />
                          <span>Manage Version</span>
                          <span className="cw-avatar-menu-version-badge">
                            v{effectiveAppVersion.version}
                          </span>
                        </button>
                      )}
                    </>
                  )}
                  {isRealAdmin && (
                    <>
                      <div className="cw-avatar-menu-divider" role="separator" />
                      {activeEmulatedRole !== 'dosing' && (
                        <button
                          type="button"
                          role="menuitem"
                          id="cw-emulate-dosing-btn"
                          className="cw-avatar-menu-item cw-avatar-menu-emulate"
                          onClick={() => {
                            setUserMenuOpen(false);
                            handleSetEmulatedRole('dosing');
                          }}
                        >
                          <Eye size={15} aria-hidden="true" />
                          <span>View as Non-Admin</span>
                        </button>
                      )}
                      {activeEmulatedRole !== 'guest' && (
                        <button
                          type="button"
                          role="menuitem"
                          id="cw-emulate-guest-btn"
                          className="cw-avatar-menu-item cw-avatar-menu-emulate"
                          onClick={() => {
                            setUserMenuOpen(false);
                            handleSetEmulatedRole('guest');
                          }}
                        >
                          <User size={15} aria-hidden="true" />
                          <span>View as Guest</span>
                        </button>
                      )}
                      {activeEmulatedRole !== 'off' && (
                        <button
                          type="button"
                          role="menuitem"
                          id="cw-exit-emulate-btn"
                          className="cw-avatar-menu-item cw-avatar-menu-exit-emulate"
                          onClick={() => {
                            setUserMenuOpen(false);
                            handleSetEmulatedRole('off');
                          }}
                        >
                          <EyeOff size={15} aria-hidden="true" />
                          <span>Return to Admin View</span>
                        </button>
                      )}
                    </>
                  )}
                  {editorSession ? (
                    <button
                      type="button"
                      role="menuitem"
                      id="cw-lock-session-btn"
                      className="cw-avatar-menu-item cw-avatar-menu-signout"
                      onClick={() => {
                        setUserMenuOpen(false);
                        handleLockSession();
                      }}
                    >
                      <LogOut size={15} aria-hidden="true" />
                      <span>Sign Out</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      id="cw-signin-btn"
                      className="cw-avatar-menu-item cw-avatar-menu-signin"
                      onClick={() => {
                        setUserMenuOpen(false);
                        void ensureEditorSession();
                      }}
                    >
                      <LogIn size={15} aria-hidden="true" />
                      <span>Sign In</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          <nav className="cw-nav-row" aria-label="Portal pages">
            <button
              type="button"
              id="tab-report"
              className={`cw-nav-btn${currentTab === 'report' ? ' active' : ''}`}
              onClick={() => showTab('report')}
            >
              <Droplets size={16} className="cw-nav-icon" aria-hidden="true" />
              <span>Dosing Report</span>
              {sandboxReport && <span className="cw-sandbox-tab-pill">Sandbox</span>}
            </button>
            <details className="cw-dropdown" id="cw-ref-dropdown" ref={dropdownRef}>
              <summary
                id="tab-ref-group"
                className={`cw-nav-btn${isSubmenuActive ? ' active' : ''}`}
              >
                <LayoutGrid size={16} className="cw-nav-icon" aria-hidden="true" />
                <span>Utilities &#9662;</span>
                {maintenanceReminderSummary.dueItems.length > 0 && (
                  <span
                    className={`cw-nav-warn-badge${maintenanceReminderSummary.overdueCount > 0 ? ' is-overdue' : ''}`}
                    title={`${maintenanceReminderSummary.dueItems.length} maintenance item${maintenanceReminderSummary.dueItems.length === 1 ? '' : 's'} due`}
                    aria-label={`${maintenanceReminderSummary.dueItems.length} maintenance items due`}
                  >
                    <AlertTriangle size={11} aria-hidden="true" />
                  </span>
                )}
              </summary>
              <div className="cw-dropdown-menu">
                <div className="cw-dropdown-group-label" role="presentation">
                  Data &amp; History
                </div>
                <a
                  href="#charts"
                  id="tab-charts"
                  className={currentTab === 'charts' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('charts');
                  }}
                >
                  <LineChart size={15} aria-hidden="true" />
                  <span>Charts</span>
                </a>
                <a
                  href="#sheet"
                  id="tab-sheet"
                  className={
                    currentTab === 'sheet' && currentLogSubView === 'readings'
                      ? 'active'
                      : undefined
                  }
                  onClick={(e) => {
                    e.preventDefault();
                    openLogSubView('readings');
                  }}
                >
                  <ClipboardList size={15} aria-hidden="true" />
                  <span>WaterGuru Log</span>
                </a>
                <a
                  href="#dosing-log"
                  id="tab-dosing-log"
                  className={
                    currentTab === 'sheet' && currentLogSubView === 'dosing' ? 'active' : undefined
                  }
                  onClick={(e) => {
                    e.preventDefault();
                    openLogSubView('dosing');
                  }}
                >
                  <FlaskConical size={15} aria-hidden="true" />
                  <span>Dosing Log</span>
                </a>
                <a
                  href="#history"
                  id="tab-history"
                  className={currentTab === 'history' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('history');
                  }}
                >
                  <History size={15} aria-hidden="true" />
                  <span>Lookup Old Reports</span>
                </a>
                {uploadFormUrl !== null && (
                  <a
                    id="nav-upload-link"
                    href={uploadFormUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Upload Screenshot"
                    onClick={() => closeDropdown()}
                  >
                    <Upload size={15} aria-hidden="true" />
                    <span>Upload &#8599;</span>
                  </a>
                )}

                <div className="cw-dropdown-divider" role="separator" />
                <div className="cw-dropdown-group-label" role="presentation">
                  Care &amp; Hardware
                </div>
                <a
                  href="#maintenance"
                  id="tab-maintenance"
                  className={currentTab === 'maintenance' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('maintenance');
                  }}
                >
                  <CalendarCheck size={15} aria-hidden="true" />
                  <span>Maintenance</span>
                  {maintenanceReminderSummary.dueItems.length > 0 && (
                    <span
                      className={`cw-menu-warn-pill${maintenanceReminderSummary.overdueCount > 0 ? ' is-overdue' : ''}`}
                    >
                      <AlertTriangle size={11} aria-hidden="true" />
                      <span>{maintenanceReminderSummary.dueItems.length}</span>
                    </span>
                  )}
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
                  <Wrench size={15} aria-hidden="true" />
                  <span>Equipment</span>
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
                  <ShoppingCart size={15} aria-hidden="true" />
                  <span>Reorder Consumables</span>
                </a>

                <div className="cw-dropdown-divider" role="separator" />
                <div className="cw-dropdown-group-label" role="presentation">
                  Reference
                </div>
                <a
                  href="#comparison"
                  id="tab-comparison"
                  className={currentTab === 'comparison' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('comparison');
                  }}
                >
                  <Scale size={15} aria-hidden="true" />
                  <span>Pool Comparison</span>
                </a>
              </div>
            </details>
            <button
              type="button"
              id="tab-help"
              className={`cw-nav-btn${currentTab === 'help' ? ' active' : ''}`}
              onClick={() => showTab('help')}
            >
              <CircleHelp size={16} className="cw-nav-icon" aria-hidden="true" />
              <span>Help</span>
            </button>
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

        {isQaMode && (
          <div
            className={`cw-qa-banner${currentTab === 'report' ? ' cw-sandbox-report-strip-narrow' : ''}`}
            role="status"
          >
            <div className="cw-qa-banner-body">
              <div className="cw-qa-banner-top">
                <span className="cw-qa-pill">
                  <FlaskConical size={13} aria-hidden="true" />
                  <span>QA MODE ACTIVE</span>
                </span>
                <span className="cw-qa-count-badge">
                  {qaChangeCount} {qaChangeCount === 1 ? 'QA change' : 'QA changes'} in memory
                </span>
              </div>
              <p className="cw-qa-banner-sub">
                Add and update data freely across all pages. Nothing is saved to Google Sheets or
                production storage — deactivating QA Mode removes all QA changes and restores
                production.
              </p>
            </div>
            <div className="cw-header-actions cw-qa-banner-actions">
              <button
                type="button"
                className="cw-qa-reset-btn"
                disabled={qaChangeCount === 0}
                onClick={handleResetQaData}
                title="Discard current QA edits and reset back to the production snapshot while staying in QA Mode"
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Reset QA Data</span>
              </button>
              <button
                type="button"
                className="cw-qa-exit-btn"
                onClick={handleExitQaMode}
              >
                Exit QA Mode &amp; Restore Production
              </button>
            </div>
          </div>
        )}

        {!isQaMode && qaExitNotice && (
          <div
            className={`cw-qa-restored-toast${currentTab === 'report' ? ' cw-sandbox-report-strip-narrow' : ''}`}
            role="status"
          >
            <span>{qaExitNotice}</span>
            <button
              type="button"
              className="cw-qa-restored-dismiss"
              onClick={() => setQaExitNotice(null)}
              aria-label="Dismiss QA restore notice"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeEmulatedRole !== 'off' && (
          <div
            className={`cw-emulate-strip${currentTab === 'report' ? ' cw-sandbox-report-strip-narrow' : ''}`}
            role="status"
          >
            <span className="cw-emulate-pill">
              <Eye size={13} aria-hidden="true" />
              <span>
                {activeEmulatedRole === 'guest'
                  ? 'PREVIEWING GUEST (SIGNED OUT)'
                  : 'PREVIEWING NON-ADMIN (DOSING USER)'}
              </span>
            </span>
          </div>
        )}

        {sandboxReport && (
          <div
            className={`cw-sandbox-report-strip${currentTab === 'report' ? ' cw-sandbox-report-strip-narrow' : ''}`}
            role="status"
          >
            <div>
              <span className="cw-sim-sandbox-pill">
                SANDBOX ACTIVE &middot; {sandboxReport.modeLabel}
              </span>
              <p className="cw-sandbox-report-sub">
                Using sandbox data across all pages (FC{' '}
                {sandboxReport.result.parsedValues.fc.toFixed(1)}, pH{' '}
                {sandboxReport.result.parsedValues.ph.toFixed(2)}, Carb Alk{' '}
                {sandboxReport.result.parsedValues.carbAlk}, CH{' '}
                {Math.round(sandboxReport.result.parsedValues.ch)}, CYA{' '}
                {Math.round(sandboxReport.result.parsedValues.cya)},{' '}
                {Math.round(sandboxReport.result.parsedValues.tempF)}&deg;F, LSI{' '}
                {sandboxReport.result.parsedValues.lsi >= 0 ? '+' : ''}
                {sandboxReport.result.parsedValues.lsi.toFixed(2)}). Changes stay in memory only
                and are never saved to history.
              </p>
            </div>
            <div className="cw-header-actions cw-sandbox-report-actions">
              {isAdminUser && (
                <button
                  type="button"
                  className="cw-refresh-btn"
                  onClick={() =>
                    handleOpenSandboxEmail({
                      modeLabel: sandboxReport.modeLabel,
                      result: sandboxReport.result,
                    })
                  }
                >
                  Send Dosing Email
                </button>
              )}
              {isAdminUser && currentTab !== 'test' && (
                <button
                  type="button"
                  className="cw-refresh-btn"
                  onClick={() => showTab('test')}
                >
                  Edit in Tools &amp; Simulator
                </button>
              )}
              <button
                type="button"
                className="cw-btn-primary"
                onClick={handleExitSandbox}
              >
                Exit Sandbox &rarr; Live Data
              </button>
            </div>
          </div>
        )}

        <section
          id="view-charts"
          className={`cw-view${activeView === 'charts' ? ' active' : ''}`}
        >
          <ChartsSection
            chartRows={visibleChartRows}
            poolName={poolName}
            completions={effectiveDoseCompletions}
            weatherByDate={weatherByDate}
          />
        </section>

        <section
          id="view-test"
          className={`cw-view${activeView === 'test' ? ' active' : ''}`}
        >
          <TestPageSection
            poolName={poolName}
            initialTestMode={initialTestMode}
            isActive={activeView === 'test'}
            editorSession={effectiveSession}
            onUnlockSession={handleUnlockSession}
            onLockSession={handleLockSession}
            onNavigateToReport={() => showTab('report')}
            onSendSandboxToReport={(summary) => {
              handleEnterSandbox(summary);
              showTab('report');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenSandboxEmail={handleOpenSandboxEmail}
            flowHistoryPoints={effectiveLogPoints}
            hiddenLogRowKeys={effectiveHiddenLogRowKeys}
            simulatorPreMixMode={simulatorPreMixMode}
            onChangeSimulatorPreMixMode={setSimulatorPreMixMode}
            simulatorFastWaitMode={simulatorFastWaitMode}
            onChangeSimulatorFastWaitMode={setSimulatorFastWaitMode}
            isQaMode={isQaMode}
            qaResetSeq={qaResetSeq}
            onQaMutation={() => setQaChangeCount((c) => c + 1)}
          />
        </section>

        <section
          id="view-sheet"
          className={`cw-view${activeView === 'sheet' ? ' active' : ''}`}
        >
          <LoggerSheetSection
            points={effectiveLogPoints}
            sheetUrl={sheetUrl}
            completions={effectiveDoseCompletions}
            weatherByDate={weatherByDate}
            hiddenRowKeys={effectiveHiddenLogRowKeys}
            isAdmin={isAdminUser}
            isBusy={isSavingHiddenRow}
            statusMessage={logStatusMsg}
            requestedSubView={logSubViewRequest}
            onSubViewChange={setCurrentLogSubView}
            onToggleHideRow={handleToggleHideLogRow}
            onOpenPastReport={(row) => {
              if (sandboxReport && row.ts === sandboxReport.createdMs) {
                showTab('report');
              } else {
                handleSelectPastReport(row.ts);
                showTab('history');
              }
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </section>

        <section
          id="view-history"
          className={`cw-view${activeView === 'history' ? ' active' : ''}`}
        >
          <div className="cw-history-page-wrap">
            {pastReportCandidates.length === 0 ? (
              <div className="cw-card">
                <div className="cw-empty">
                  <p>No archived dosing reports are available yet.</p>
                </div>
              </div>
            ) : (
              <>
                <div className="cw-past-reports-bar" role="region" aria-label="Lookup old dosing reports">
                  <div className="cw-past-reports-select-row">
                    <label className="cw-past-reports-label" htmlFor="cw-past-report-select">
                      <History size={15} aria-hidden="true" />
                      <span>Lookup Old Reports</span>
                    </label>
                    <select
                      id="cw-past-report-select"
                      className="cw-past-report-select"
                      aria-label="Select a historical dosing report"
                      value={selectedPastReport ? String(selectedPastReport.point.ts) : ''}
                      onChange={(e) => {
                        const num = Number(e.target.value);
                        handleSelectPastReport(Number.isFinite(num) ? num : null);
                      }}
                    >
                      {pastReportCandidates.map((pt, idx) => {
                        const tsText = formatPoolTimestamp(pt.ts, pt.label);
                        const fcText =
                          typeof pt.fc === 'number' && Number.isFinite(pt.fc)
                            ? `FC ${pt.fc.toFixed(1)}`
                            : '';
                        const phText =
                          typeof pt.ph === 'number' && Number.isFinite(pt.ph)
                            ? `pH ${pt.ph.toFixed(2)}`
                            : '';
                        const isEdited = Boolean(
                          effectiveContentOverrides[getPastReportOverrideKey(pt.ts)]
                        );
                        const metricsText = [fcText, phText, isEdited ? 'Edited' : '']
                          .filter(Boolean)
                          .join(' · ');
                        return (
                          <option key={`${pt.ts}-${idx}`} value={String(pt.ts)}>
                            {tsText}
                            {metricsText ? ` — ${metricsText}` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="cw-past-reports-nav">
                    <button
                      type="button"
                      className="cw-past-nav-btn"
                      disabled={selectedPastReportIndex >= pastReportCandidates.length - 1}
                      onClick={() => {
                        if (selectedPastReportIndex < pastReportCandidates.length - 1) {
                          handleSelectPastReport(
                            pastReportCandidates[selectedPastReportIndex + 1].ts
                          );
                        }
                      }}
                      title="View older dosing report"
                    >
                      <ChevronLeft size={14} aria-hidden="true" />
                      <span>Older</span>
                    </button>
                    <button
                      type="button"
                      className="cw-past-nav-btn"
                      disabled={selectedPastReportIndex <= 0}
                      onClick={() => {
                        if (selectedPastReportIndex > 0) {
                          handleSelectPastReport(
                            pastReportCandidates[selectedPastReportIndex - 1].ts
                          );
                        }
                      }}
                      title="View newer dosing report"
                    >
                      <span>Newer</span>
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="cw-past-nav-btn is-latest"
                      onClick={() => showTab('report')}
                    >
                      Latest Report
                    </button>
                  </div>
                </div>

                {selectedPastReport && (
                  <>
                    <div className="cw-past-report-banner" role="status">
                      <div className="cw-past-banner-text">
                        <span>
                          Archived report #{selectedPastReportIndex + 1} of{' '}
                          {pastReportCandidates.length} &middot;{' '}
                          <strong>{selectedPastReport.report.generatedAtLabel}</strong>
                        </span>
                        {selectedPastReport.hasAdminOverride && (
                          <span className="cw-past-edited-pill">Admin Edited</span>
                        )}
                      </div>
                    </div>

                    {isAdminUser && (
                      <div
                        className={`cw-past-edit-card${pastEditInfoOpen ? ' cw-info-open' : ''}`}
                        role="region"
                        aria-label="Edit Report Card"
                      >
                        <div className="cw-past-edit-card-top">
                          <div className="cw-past-edit-card-title-wrap">
                            <div className="cw-past-edit-card-heading">
                              <Pencil size={14} aria-hidden="true" />
                              <strong>Edit Report</strong>
                              <button
                                type="button"
                                className={`cw-card-info-btn${pastEditInfoOpen ? ' is-open' : ''}`}
                                aria-expanded={pastEditInfoOpen}
                                aria-label="Show Edit Report info"
                                title="Edit Report details"
                                onClick={() => setPastEditInfoOpen((prev) => !prev)}
                              >
                                i
                              </button>
                              {selectedPastReport.hasAdminOverride && (
                                <span className="cw-past-edited-pill">Admin Edited</span>
                              )}
                            </div>
                            {pastEditInfoOpen && (
                              <p className="cw-past-edit-card-sub">
                                Correct chemistry readings, season mode, or add an admin note for{' '}
                                {selectedPastReport.report.generatedAtLabel}. You can also mark or
                                edit completed dosing steps directly on the report below.
                              </p>
                            )}
                          </div>
                          <div className="cw-past-edit-card-actions">
                            <button
                              type="button"
                              className={`cw-past-edit-btn${editingPastReportTs === selectedPastReport.point.ts ? ' is-open' : ''}`}
                              onClick={() => {
                                if (editingPastReportTs === selectedPastReport.point.ts) {
                                  setEditingPastReportTs(null);
                                } else {
                                  handleOpenPastReportEditor();
                                }
                              }}
                            >
                              <Pencil size={13} aria-hidden="true" />
                              <span>
                                {editingPastReportTs === selectedPastReport.point.ts
                                  ? 'Close Editor'
                                  : 'Edit Report'}
                              </span>
                            </button>
                            {selectedPastReport.hasAdminOverride &&
                              editingPastReportTs !== selectedPastReport.point.ts && (
                                <button
                                  type="button"
                                  className="cw-btn-secondary cw-past-reset-inline-btn"
                                  disabled={isSavingContentOverride}
                                  onClick={() => void handleResetPastReportEdit()}
                                >
                                  <RotateCcw size={13} aria-hidden="true" />
                                  <span>Reset</span>
                                </button>
                              )}
                          </div>
                        </div>

                        {editingPastReportTs === selectedPastReport.point.ts && (
                          <div className="cw-past-edit-form-body">
                            <div className="cw-past-edit-grid">
                              <label className="cw-past-edit-field">
                                <span>Free Chlorine (ppm)</span>
                                <input
                                  type="number"
                                  step="0.1"
                                  value={pastEditDraft.fc}
                                  onChange={(e) =>
                                    setPastEditDraft((prev) => ({ ...prev, fc: e.target.value }))
                                  }
                                />
                              </label>
                              <label className="cw-past-edit-field">
                                <span>pH</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={pastEditDraft.ph}
                                  onChange={(e) =>
                                    setPastEditDraft((prev) => ({ ...prev, ph: e.target.value }))
                                  }
                                />
                              </label>
                              <label className="cw-past-edit-field">
                                <span>Total Alkalinity (ppm)</span>
                                <input
                                  type="number"
                                  step="1"
                                  value={pastEditDraft.ta}
                                  onChange={(e) =>
                                    setPastEditDraft((prev) => ({ ...prev, ta: e.target.value }))
                                  }
                                />
                              </label>
                              <label className="cw-past-edit-field">
                                <span>Calcium Hardness (ppm)</span>
                                <input
                                  type="number"
                                  step="5"
                                  value={pastEditDraft.ch}
                                  onChange={(e) =>
                                    setPastEditDraft((prev) => ({ ...prev, ch: e.target.value }))
                                  }
                                />
                              </label>
                              <label className="cw-past-edit-field">
                                <span>CYA / Stabilizer (ppm)</span>
                                <input
                                  type="number"
                                  step="1"
                                  value={pastEditDraft.cya}
                                  onChange={(e) =>
                                    setPastEditDraft((prev) => ({ ...prev, cya: e.target.value }))
                                  }
                                />
                              </label>
                              <label className="cw-past-edit-field">
                                <span>Water Temp (&deg;F)</span>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={pastEditDraft.tempF}
                                  onChange={(e) =>
                                    setPastEditDraft((prev) => ({
                                      ...prev,
                                      tempF: e.target.value,
                                    }))
                                  }
                                />
                              </label>
                              <label className="cw-past-edit-field">
                                <span>Skimmer Flow (GPM)</span>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={pastEditDraft.flow}
                                  onChange={(e) =>
                                    setPastEditDraft((prev) => ({ ...prev, flow: e.target.value }))
                                  }
                                />
                              </label>
                              <label className="cw-past-edit-field">
                                <span>Season Mode</span>
                                <select
                                  value={pastEditDraft.seasonMode}
                                  onChange={(e) =>
                                    setPastEditDraft((prev) => ({
                                      ...prev,
                                      seasonMode: e.target.value as SimulatorSeasonMode,
                                    }))
                                  }
                                >
                                  <option value="auto">Auto (by temp)</option>
                                  <option value="summer">Summer</option>
                                  <option value="winter">Winter</option>
                                </select>
                              </label>
                            </div>
                            <label className="cw-past-edit-check">
                              <input
                                type="checkbox"
                                checked={pastEditDraft.suspicious}
                                onChange={(e) =>
                                  setPastEditDraft((prev) => ({
                                    ...prev,
                                    suspicious: e.target.checked,
                                  }))
                                }
                              />
                              <span>Flag reading as Suspicious / Retest Recommended</span>
                            </label>
                            <label className="cw-past-edit-field cw-past-edit-note-field">
                              <span>Admin Note (displayed on this past report)</span>
                              <textarea
                                rows={2}
                                placeholder="e.g., Corrected FC using Taylor K-2006 drop test after evening spa use."
                                value={pastEditDraft.adminNote}
                                onChange={(e) =>
                                  setPastEditDraft((prev) => ({
                                    ...prev,
                                    adminNote: e.target.value,
                                  }))
                                }
                              />
                            </label>
                            <div className="cw-past-edit-actions">
                              <button
                                type="button"
                                className="cw-btn-primary"
                                disabled={isSavingContentOverride}
                                onClick={() => void handleSavePastReportEdit()}
                              >
                                {isSavingContentOverride ? 'Saving...' : 'Save Report Edits'}
                              </button>
                              {selectedPastReport.hasAdminOverride && (
                                <button
                                  type="button"
                                  className="cw-btn-secondary"
                                  disabled={isSavingContentOverride}
                                  onClick={() => void handleResetPastReportEdit()}
                                >
                                  <RotateCcw size={13} aria-hidden="true" />
                                  <span>Reset to Original</span>
                                </button>
                              )}
                              <button
                                type="button"
                                className="cw-btn-secondary"
                                onClick={() => setEditingPastReportTs(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {pastEditNotice && (
                      <div
                        role="status"
                        className={`cw-status-banner cw-dose-top-status${pastEditNotice.isError ? ' error' : ''}`}
                      >
                        {pastEditNotice.text}
                      </div>
                    )}

                    {doseStatusMsg && (
                      <div
                        role="status"
                        className={`cw-status-banner cw-dose-top-status${doseStatusMsg.isError ? ' error' : ''}`}
                      >
                        {doseStatusMsg.text}
                      </div>
                    )}

                    {selectedPastReport.override?.adminNote && (
                      <div className="cw-past-admin-note" role="note">
                        <strong>Admin Note:</strong> {selectedPastReport.override.adminNote}
                        {selectedPastReport.override.updatedBy ? (
                          <span className="cw-past-admin-note-meta">
                            {' '}
                            &mdash; {selectedPastReport.override.updatedBy}
                            {selectedPastReport.override.updatedAtISO
                              ? ` (${formatPoolTimestamp(selectedPastReport.override.updatedAtISO)})`
                              : ''}
                          </span>
                        ) : null}
                      </div>
                    )}

                    <SimulatedReportPreview
                      key={`past-${selectedPastReport.point.ts}`}
                      report={selectedPastReport.report}
                      poolName={poolName}
                      modeBadge="historical"
                      readingTimestampMs={selectedPastReport.point.ts}
                      enableSandboxCompletion={isAdminUser}
                      showReadOnlyCompletions={!isAdminUser}
                      isUnlocked={Boolean(effectiveSession)}
                      editorName={effectiveSession?.editor || 'Admin'}
                      showAllCardDetails={showAllCardDetails}
                      onToggleShowAllCardDetails={handleToggleShowAllCardDetails}
                      controlledCompletions={selectedPastReport.matchedCompletions}
                      postDoseEvaluation={selectedPastReport.postDoseEvaluation}
                      isAdmin={isAdminUser}
                      contentOverrides={effectiveContentOverrides}
                      flowHistoryPoints={effectiveLogPoints}
                      hiddenLogRowKeys={effectiveHiddenLogRowKeys}
                      onEditContent={(target) => {
                        setContentOverrideStatus(null);
                        setEditingContentTarget(target);
                      }}
                      onSaveSingle={isAdminUser ? handleSavePastSingleStep : undefined}
                      onUndoSingle={isAdminUser ? handleUndoPastSingleStep : undefined}
                      onSaveAll={isAdminUser ? handleSavePastAllSteps : undefined}
                    />
                    <div className="cw-report-footer">
                      <span className="cw-report-footer-meta">
                        Lookup Old Reports &middot; {selectedPastReport.report.generatedAtLabel}
                        {selectedPastReport.hasAdminOverride ? ' · Admin Edited' : ''}
                      </span>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </section>

        <section
          id="view-report"
          className={`cw-view${activeView === 'report' ? ' active' : ''}`}
        >
          {sandboxReport && (
            <>
              <SimulatedReportPreview
                key={sandboxReport.reportTimestampISO}
                report={sandboxReport.result}
                poolName={poolName}
                modeBadge="sandbox"
                readingTimestampMs={parseTimestampMs(sandboxReport.reportTimestampISO)}
                enableSandboxCompletion
                isUnlocked={Boolean(effectiveSession)}
                editorName={effectiveSession?.editor || 'Sandbox'}
                showAllCardDetails={showAllCardDetails}
                onToggleShowAllCardDetails={handleToggleShowAllCardDetails}
                controlledCompletions={sandboxCompletionsByStep}
                postDoseEvaluation={sandboxPostDoseEvaluation}
                preMixMode={simulatorPreMixMode}
                fastWaitMode={simulatorFastWaitMode}
                isAdmin={isAdminUser}
                contentOverrides={contentOverrides}
                flowHistoryPoints={effectiveLogPoints}
                hiddenLogRowKeys={effectiveHiddenLogRowKeys}
                onEditContent={(target) => {
                  setContentOverrideStatus(null);
                  setEditingContentTarget(target);
                }}
                onSaveSingle={handleSandboxSaveSingleStep}
                onUndoSingle={handleSandboxUndoSingleStep}
                onSaveAll={handleSandboxSaveAllSteps}
              />
              <div className="cw-report-footer">
                <span className="cw-report-footer-meta">
                  Sandbox Dry-Run &middot; {sandboxReport.modeLabel} &middot;{' '}
                  {sandboxReport.result.generatedAtLabel}
                </span>
              </div>
            </>
          )}

          <div className={sandboxReport ? 'cw-hidden' : undefined}>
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
                  className={`cw-report-wrap${showAllCardDetails ? '' : ' cw-hide-inactive-bars'}${isAdminUser ? ' cw-is-admin' : ''}${activeDosingSession && !showStepsWhileRunning ? ' cw-compact-step-cards' : ''}${activeDosingSession ? ' cw-dosing-session-active' : ''}${activeDosingSession && !expandChemRangesWhileRunning ? ' cw-dosing-session-compact-chem' : ''}`}
                  onClick={handleReportClick}
                  dangerouslySetInnerHTML={reportMarkup}
                />
              {mixingWindowSlot && (latestPostDoseEvaluation || mixingWindowInfo)
                ? createPortal(
                    <MixingWindowBanner
                      completedAtISO={mixingWindowInfo?.completedAtISO}
                      completedBy={mixingWindowInfo?.completedBy}
                      evaluation={latestPostDoseEvaluation}
                    />,
                    mixingWindowSlot
                  )
                : null}
              {markAllSlot && stepSlots.length >= 1
                ? createPortal(
                    <MarkAllCompleteButton
                      allCompleted={stepSlots.every((slot) =>
                        currentReportCompletionsByStep.has(slot.stepNumber)
                      )}
                      isOpen={isMarkAllOpen}
                      isBusy={isSavingDose}
                      isGuestDisabled={!effectiveSession}
                      onToggleOpen={() => {
                        if (!effectiveSession) return;
                        setMarkAllInitialVal(toPacificDateTimeLocalValue(new Date()));
                        setIsMarkAllOpen((prev) => !prev);
                      }}
                    />,
                    markAllSlot
                  )
                : null}
              {markAllFormSlot && isMarkAllOpen && effectiveSession && stepSlots.length >= 1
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
              {sessionSlot && activeDosingSession && stepSlots.length > 0
                ? createPortal(
                    <DosingSessionPanel
                      reportKey={currentReportTimestamp}
                      steps={stepSlots}
                      waitTimers={waitTimerSlots}
                      completionsByStep={currentReportCompletionsByStep}
                      session={activeDosingSession}
                      alertPrefs={dosingAlertPrefs}
                      auth={
                        effectiveSession
                          ? {
                              token: effectiveSession.token,
                              passcode: effectiveSession.passcode,
                            }
                          : null
                      }
                      editorName={effectiveSession?.editor}
                      isBusy={isSavingDose}
                      isSandbox={isQaMode}
                      isStepsHidden={!showStepsWhileRunning}
                      onToggleShowSteps={() => setShowStepsWhileRunning((prev) => !prev)}
                      onEndSession={handleEndDosingSession}
                      onUpdateSession={handleUpdateDosingSession}
                      onUpdateAlertPrefs={handleUpdateDosingAlertPrefs}
                      onQuickCompleteStep={
                        effectiveSession ? handleQuickCompleteStep : undefined
                      }
                      onQuickSkipStep={effectiveSession ? handleQuickSkipStep : undefined}
                    />,
                    sessionSlot
                  )
                : null}
              {waitTimerSlots.map((timerSlot) => {
                const prevCompletion = currentReportCompletionsByStep.get(timerSlot.prevStep);
                if (!prevCompletion || isSkippedText(prevCompletion.comment)) return null;
                const nextSlot = stepSlots.find((s) => s.stepNumber === timerSlot.nextStep);
                const nextDisplay = nextSlot ? (nextSlot.displayStepNumber ?? nextSlot.stepNumber) : timerSlot.nextStep;
                const nextStepLabel = nextSlot
                  ? `Step ${nextDisplay}: ${[nextSlot.chemical, nextSlot.amount].filter(Boolean).join(' — ')}`
                  : `Step ${nextDisplay}`;
                return createPortal(
                  <WaitCountdownBadge
                    key={`${currentReportTimestamp}-wait-${timerSlot.prevStep}-${timerSlot.nextStep}`}
                    prevCompletedAtISO={prevCompletion.completedAtISO}
                    waitMinutes={timerSlot.waitMinutes}
                    severity={timerSlot.severity}
                    nextAlreadyCompleted={currentReportCompletionsByStep.has(timerSlot.nextStep)}
                    nextStepLabel={nextStepLabel}
                    alertPrefs={dosingAlertPrefs}
                  />,
                  timerSlot.slotEl
                );
              })}
              {stepSlots.map((slot) =>
                createPortal(
                  <StepCompletionControl
                    key={`${currentReportTimestamp}-step-${slot.stepNumber}`}
                    step={slot}
                    completion={currentReportCompletionsByStep.get(slot.stepNumber)}
                    isUnlocked={Boolean(effectiveSession)}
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
            </div>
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
                      12.5% Hasachlor Liquid Chlorine + Jandy JAOPX200 Ozone &amp; UV (AOP) &middot; No
                      salt added (low TDS + 50 ppm borates + CYA)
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
                            min: 1.0,
                            max: 3.0,
                            color: '#38bdf8',
                            rangeText: '1.0–3.0 ppm',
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
                        Summer: 2.5&ndash;4.5 ppm (5:00&ndash;10:00 PM dosing) &middot; Winter
                        (&lt;65&deg;F): 1.0&ndash;3.0 ppm (top off at 1.0&ndash;1.2 ppm)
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

            <div className="cw-comp-actual-card">
              <div className="cw-comp-actual-head">
                <div>
                  <h2>Your Logged Chemical Spend (Actuals)</h2>
                  <p>
                    Calculated directly from your logged <strong>Mark Complete</strong> chemical
                    doses alongside the Las Vegas benchmark estimates above.
                  </p>
                </div>
                <div className="cw-comp-actual-actions">
                  <button
                    type="button"
                    className="cw-sheet-open-btn"
                    onClick={() => openLogSubView('dosing')}
                  >
                    Open Dosing History &rarr;
                  </button>
                  <button
                    type="button"
                    className="cw-sheet-open-btn"
                    onClick={() => showTab('reorder')}
                  >
                    Reorder Consumables
                  </button>
                </div>
              </div>

              {comparisonUsageAll.totalDoses === 0 ? (
                <div className="cw-comp-actual-empty">
                  No chemical doses have been logged yet. Tap <strong>Mark Complete</strong> on
                  your Dosing Report steps and your real YTD and annualized chemical spend will
                  track here automatically.
                </div>
              ) : (
                <div className="cw-comp-actual-grid">
                  <div className="cw-comp-actual-stat">
                    <span className="cw-comp-actual-label">YTD Logged Spend</span>
                    <strong className="cw-comp-actual-val">
                      ${comparisonUsageYtd.totalEstimatedCost.toFixed(2)}
                    </strong>
                    <span className="cw-comp-actual-sub">
                      {comparisonUsageYtd.totalDoses}{' '}
                      {comparisonUsageYtd.totalDoses === 1 ? 'dose' : 'doses'} logged this year
                    </span>
                  </div>
                  <div className="cw-comp-actual-stat">
                    <span className="cw-comp-actual-label">All-Time Logged Spend</span>
                    <strong className="cw-comp-actual-val">
                      ${comparisonUsageAll.totalEstimatedCost.toFixed(2)}
                    </strong>
                    <span className="cw-comp-actual-sub">
                      {comparisonUsageAll.totalDoses}{' '}
                      {comparisonUsageAll.totalDoses === 1 ? 'dose' : 'doses'} across{' '}
                      {comparisonUsageAll.spanDays} day{comparisonUsageAll.spanDays === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="cw-comp-actual-stat">
                    <span className="cw-comp-actual-label">Projected Annual Chemicals</span>
                    <strong className="cw-comp-actual-val">
                      {comparisonUsageAll.annualizedCostEstimate !== null
                        ? `~$${comparisonUsageAll.annualizedCostEstimate}/yr`
                        : 'Collecting data'}
                    </strong>
                    <span className="cw-comp-actual-sub">
                      {comparisonUsageAll.annualizedCostEstimate !== null
                        ? 'Excludes cassettes & UV lamps (~$160/yr)'
                        : 'Available after 14+ days of logged doses'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        <section
          id="view-equipment"
          className={`cw-view${activeView === 'equipment' ? ' active' : ''}`}
        >
          <EquipmentRosterSection
            history={sandboxReport ? sandboxEquipmentHistory : equipmentHistory}
            isUnlocked={canMarkDoseComplete(effectiveSession)}
            currentEditorName={effectiveSession?.editor}
            contractors={equipmentContractors}
            onUpdateContractors={handleUpdateEquipmentContractors}
            customEquipment={customEquipment}
            onUpdateCustomEquipment={handleUpdateCustomEquipment}
            receipts={equipmentReceipts}
            onUpdateReceipts={handleUpdateEquipmentReceipts}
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
            completions={sandboxReport ? sandboxMaintenanceCompletions : maintenanceCompletions}
            reminders={maintenanceReminders}
            onUpdateReminder={handleUpdateMaintenanceReminder}
            isUnlocked={canMarkDoseComplete(effectiveSession)}
            isAdmin={isAdminUser}
            isBusy={isSavingMaintenance}
            statusMessage={maintenanceStatusMsg}
            contentOverrides={contentOverrides}
            onEditContent={(target) => {
              setContentOverrideStatus(null);
              setEditingContentTarget(target);
            }}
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
            links={sandboxReport ? sandboxReorderLinks : reorderLinks}
            isActive={activeView === 'reorder'}
            isSandbox={Boolean(sandboxReport) || isQaMode}
            sandboxModeLabel={isQaMode ? 'QA Mode' : 'Sandbox mode'}
            onLinksChange={sandboxReport ? setSandboxReorderLinks : handleReorderLinksChange}
            editorSession={effectiveSession}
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

      <footer className="cw-app-footer" aria-label="Build Information">
        <div className="cw-app-footer-inner">
          <div className="cw-app-footer-row" title={footerBuildMeta.fullTitle}>
            <span className="cw-app-footer-copy">
              &copy; {footerBuildMeta.year} Dave Butterfield
            </span>
            <span className="cw-app-footer-dot" aria-hidden="true">
              &middot;
            </span>
            <span className="cw-app-footer-meta">
              <span className="cw-app-footer-token">v{effectiveAppVersion.version}</span>
              <span className="cw-app-footer-dot" aria-hidden="true">
                &middot;
              </span>
              <span className="cw-app-footer-token">{footerBuildMeta.buildLabel}</span>
              <span className="cw-app-footer-dot" aria-hidden="true">
                &middot;
              </span>
              <span className="cw-app-footer-token">{footerBuildMeta.shortCommit}</span>
              <span className="cw-app-footer-dot" aria-hidden="true">
                &middot;
              </span>
              <span className="cw-app-footer-token">{footerBuildMeta.shortDate}</span>
              <span className="cw-app-footer-dot" aria-hidden="true">
                &middot;
              </span>
              <span className="cw-app-footer-token">{effectiveAppVersion.branch}</span>
            </span>
          </div>
        </div>
      </footer>

      <PasscodeModal
        open={passcodeModalOpen}
        title="ClearWater Sign In"
        description="Select your name (Dave, Tim, or Paul) to sign in or set your password on first visit."
        onVerify={verifyPasscodeAction}
        onSuccess={handleReportPasscodeSuccess}
        onCancel={handleReportPasscodeCancel}
      />

      <ContentEditModal
        target={editingContentTarget}
        isBusy={isSavingContentOverride}
        statusMessage={contentOverrideStatus}
        onSave={handleSaveContentOverride}
        onReset={handleResetContentOverride}
        onCancel={() => {
          setEditingContentTarget(null);
          setContentOverrideStatus(null);
        }}
      />

      <AdminPasswordConfirmModal
        open={versionAuthModalOpen && isAdminUser}
        adminName={editorSession?.editor || 'Admin'}
        onVerify={verifyPasscodeAction}
        onVerified={() => {
          setVersionAuthModalOpen(false);
          setIsVersionManagerUnlocked(true);
          setVersionNotice(null);
          setManageVersionModalOpen(true);
        }}
        onCancel={() => {
          setVersionAuthModalOpen(false);
          setIsVersionManagerUnlocked(false);
        }}
      />

      <ManageVersionModal
        open={manageVersionModalOpen && isVersionManagerUnlocked && isAdminUser}
        currentVersion={effectiveAppVersion.version}
        isBusy={isSavingContentOverride}
        statusMessage={versionNotice}
        onSave={handleSaveManagedVersion}
        onCancel={() => {
          setManageVersionModalOpen(false);
          setIsVersionManagerUnlocked(false);
          setVersionNotice(null);
        }}
      />

      <SandboxEmailModal
        open={Boolean(sandboxEmailTarget)}
        poolName={poolName}
        modeLabel={sandboxEmailTarget?.modeLabel || 'Sandbox Dry-Run'}
        report={sandboxEmailTarget?.result ?? null}
        isBusy={isSendingSandboxEmail}
        statusMessage={sandboxEmailStatus}
        onSend={handleSendSandboxEmail}
        onClose={() => {
          setSandboxEmailTarget(null);
          setSandboxEmailStatus(null);
        }}
      />
    </>
  );
}
