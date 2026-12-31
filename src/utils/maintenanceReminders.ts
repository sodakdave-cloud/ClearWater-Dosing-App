import type { MaintenanceCompletionRecord } from '../services/reorderApi';
import type { SeasonGroup, SeasonalTaskItem } from '../components/SeasonalMaintenanceSection';
import { isSkippedText } from './skippedStatus';
import { POOL_TIME_ZONE } from './time';

export const MAINTENANCE_REMINDERS_STORAGE_KEY = 'cw_maint_reminders_v1';
export const MAINTENANCE_REMINDERS_OVERRIDE_KEY = 'maint-reminders:v1';

export interface MaintenanceReminderConfig {
  enabled: boolean;
  customDateISO?: string; // YYYY-MM-DD in Pacific time
  leadDays?: number; // 0, 7, 14, or 30
  snoozedUntilISO?: string; // YYYY-MM-DD in Pacific time
}

export type MaintenanceReminderMap = Record<string, MaintenanceReminderConfig>;

export type MaintenanceDueStatus =
  | 'completed'
  | 'overdue'
  | 'due'
  | 'upcoming'
  | 'snoozed'
  | 'muted'
  | 'scheduled';

export interface MaintenanceDueEvaluation {
  taskId: string;
  taskTitle: string;
  seasonId: string;
  seasonTitle: string;
  months: string;
  cadence?: string;
  status: MaintenanceDueStatus;
  badgeText: string;
  detailText: string;
  dueDateLabel: string;
  daysUntilDue?: number;
  snoozedUntilISO?: string;
  isCustomDate: boolean;
  enabled: boolean;
}

export interface MaintenanceReminderSummary {
  byTaskId: Record<string, MaintenanceDueEvaluation>;
  dueItems: MaintenanceDueEvaluation[];
  overdueCount: number;
  dueCount: number;
  upcomingCount: number;
}

interface SeasonWindowRule {
  startMonth: number; // 1-12
  startDay: number;
  endMonth: number; // 1-12
  endDay: number;
  wrapsYear?: boolean;
  windowLabel: string;
  graceDaysAfterEnd: number;
}

const SEASON_WINDOW_RULES: Record<string, SeasonWindowRule> = {
  spring: {
    startMonth: 3,
    startDay: 1,
    endMonth: 4,
    endDay: 30,
    windowLabel: 'Mar 1 – Apr 30',
    graceDaysAfterEnd: 45,
  },
  'late-spring': {
    startMonth: 5,
    startDay: 1,
    endMonth: 5,
    endDay: 31,
    windowLabel: 'May 1 – May 31',
    graceDaysAfterEnd: 45,
  },
  summer: {
    startMonth: 6,
    startDay: 1,
    endMonth: 8,
    endDay: 31,
    windowLabel: 'Jun 1 – Aug 31',
    graceDaysAfterEnd: 45,
  },
  fall: {
    startMonth: 10,
    startDay: 1,
    endMonth: 10,
    endDay: 31,
    windowLabel: 'Oct 1 – Oct 31',
    graceDaysAfterEnd: 45,
  },
  winter: {
    startMonth: 11,
    startDay: 1,
    endMonth: 2,
    endDay: 28,
    wrapsYear: true,
    windowLabel: 'Nov 1 – Feb 28',
    graceDaysAfterEnd: 31,
  },
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getPacificYMD(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  iso: string;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: POOL_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = Number(parts.find((p) => p.type === 'year')?.value);
    const month = Number(parts.find((p) => p.type === 'month')?.value);
    const day = Number(parts.find((p) => p.type === 'day')?.value);
    if (Number.isFinite(year) && Number.isFinite(month) && Number.isFinite(day)) {
      return {
        year,
        month,
        day,
        iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      };
    }
  } catch {
    // Fallback below
  }
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return {
    year,
    month,
    day,
    iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
}

function toUtcDayEpoch(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day);
}

function parseYmdToUtcEpoch(iso?: string): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isFinite(y) || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return Date.UTC(y, mo - 1, d);
}

export function addDaysToYmd(iso: string, days: number): string {
  const epoch = parseYmdToUtcEpoch(iso);
  if (epoch === null) return iso;
  const dt = new Date(epoch + days * MS_PER_DAY);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortYmd(iso: string): string {
  const epoch = parseYmdToUtcEpoch(iso);
  if (epoch === null) return iso;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(epoch));
}

export function normalizeMaintenanceReminders(raw: unknown): MaintenanceReminderMap {
  const out: MaintenanceReminderMap = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [taskId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!taskId || !value || typeof value !== 'object') continue;
    const obj = value as Record<string, unknown>;
    const enabled = obj.enabled !== false;
    const customDateISO =
      typeof obj.customDateISO === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.customDateISO.trim())
        ? obj.customDateISO.trim()
        : undefined;
    const snoozedUntilISO =
      typeof obj.snoozedUntilISO === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(obj.snoozedUntilISO.trim())
        ? obj.snoozedUntilISO.trim()
        : undefined;
    const leadNum = Number(obj.leadDays);
    const leadDays = Number.isFinite(leadNum) && leadNum >= 0 && leadNum <= 60 ? Math.round(leadNum) : 0;
    out[taskId] = {
      enabled,
      ...(customDateISO ? { customDateISO } : {}),
      ...(leadDays > 0 ? { leadDays } : {}),
      ...(snoozedUntilISO ? { snoozedUntilISO } : {}),
    };
  }
  return out;
}

export function loadCachedMaintenanceReminders(): MaintenanceReminderMap {
  try {
    const raw = window.localStorage.getItem(MAINTENANCE_REMINDERS_STORAGE_KEY);
    if (!raw) return {};
    return normalizeMaintenanceReminders(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveCachedMaintenanceReminders(map: MaintenanceReminderMap): void {
  try {
    window.localStorage.setItem(MAINTENANCE_REMINDERS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function parseRemindersFromOverride(
  contentOverrides?: Record<string, string>
): MaintenanceReminderMap | null {
  const raw = contentOverrides?.[MAINTENANCE_REMINDERS_OVERRIDE_KEY];
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return normalizeMaintenanceReminders(parsed);
  } catch {
    return null;
  }
}

function getLatestTaskCompletion(
  taskId: string,
  completions: MaintenanceCompletionRecord[]
): MaintenanceCompletionRecord | null {
  let latest: MaintenanceCompletionRecord | null = null;
  let latestMs = -Infinity;
  for (const rec of completions) {
    if (rec.taskId !== taskId) continue;
    const ms = Date.parse(rec.completedAtISO);
    const score = Number.isFinite(ms) ? ms : Date.UTC(rec.year || 2020, 0, 1);
    if (score > latestMs) {
      latestMs = score;
      latest = rec;
    }
  }
  return latest;
}

function isCompletedForActiveCycle(
  seasonId: string,
  taskId: string,
  completions: MaintenanceCompletionRecord[],
  today: { year: number; month: number; day: number },
  customDateISO?: string
): boolean {
  const todayEpoch = toUtcDayEpoch(today.year, today.month, today.day);
  const matching = completions.filter((r) => r.taskId === taskId);
  if (!matching.length) return false;

  // Custom date: consider completed if completed on or within 30 days before the custom target date (or anytime after)
  if (customDateISO) {
    const customEpoch = parseYmdToUtcEpoch(customDateISO);
    if (customEpoch !== null) {
      const latest = getLatestTaskCompletion(taskId, matching);
      if (latest) {
        const compMs = Date.parse(latest.completedAtISO);
        if (Number.isFinite(compMs) && compMs >= customEpoch - 30 * MS_PER_DAY) {
          return true;
        }
      }
      return false;
    }
  }

  // UV-C lamps are on a 12-18 month cadence: if completed within the last 350 days, consider current
  if (taskId === 'spring-uv-lamps') {
    const latest = getLatestTaskCompletion(taskId, matching);
    if (latest) {
      const compMs = Date.parse(latest.completedAtISO);
      if (Number.isFinite(compMs) && todayEpoch - compMs < 350 * MS_PER_DAY) {
        return true;
      }
    }
  }

  // Winter spans Nov-Dec of year Y into Jan-Feb of year Y+1
  if (seasonId === 'winter') {
    if (today.month <= 3) {
      // Jan-Mar: satisfied by currentYear OR prior year Nov/Dec completion
      return matching.some(
        (r) =>
          r.year === today.year ||
          (r.year === today.year - 1 &&
            (() => {
              const ms = Date.parse(r.completedAtISO);
              if (!Number.isFinite(ms)) return true;
              const ymd = getPacificYMD(new Date(ms));
              return ymd.month >= 10;
            })())
      );
    }
    return matching.some((r) => r.year === today.year);
  }

  return matching.some((r) => r.year === today.year);
}

function getActiveSeasonWindow(
  seasonId: string,
  today: { year: number; month: number; day: number }
): { startEpoch: number; endEpoch: number; rule: SeasonWindowRule } {
  const rule = SEASON_WINDOW_RULES[seasonId] || SEASON_WINDOW_RULES.spring;
  if (rule.wrapsYear) {
    // Winter: Nov 1 -> Feb 28/29
    if (today.month <= 3) {
      // In Jan–Mar, active winter started Nov 1 of previous year
      const startEpoch = toUtcDayEpoch(today.year - 1, rule.startMonth, rule.startDay);
      const isLeap = (today.year % 4 === 0 && today.year % 100 !== 0) || today.year % 400 === 0;
      const endEpoch = toUtcDayEpoch(today.year, rule.endMonth, isLeap ? 29 : 28);
      return { startEpoch, endEpoch, rule };
    }
    const startEpoch = toUtcDayEpoch(today.year, rule.startMonth, rule.startDay);
    const nextYear = today.year + 1;
    const isLeap = (nextYear % 4 === 0 && nextYear % 100 !== 0) || nextYear % 400 === 0;
    const endEpoch = toUtcDayEpoch(nextYear, rule.endMonth, isLeap ? 29 : 28);
    return { startEpoch, endEpoch, rule };
  }

  const startEpoch = toUtcDayEpoch(today.year, rule.startMonth, rule.startDay);
  const endEpoch = toUtcDayEpoch(today.year, rule.endMonth, rule.endDay);
  return { startEpoch, endEpoch, rule };
}

export function evaluateMaintenanceTaskReminder(
  group: SeasonGroup,
  task: SeasonalTaskItem,
  completions: MaintenanceCompletionRecord[],
  config?: MaintenanceReminderConfig,
  now: Date = new Date()
): MaintenanceDueEvaluation {
  const today = getPacificYMD(now);
  const todayEpoch = toUtcDayEpoch(today.year, today.month, today.day);
  const enabled = config?.enabled !== false;
  const leadDays = config?.leadDays ?? 0;
  const customDateISO = config?.customDateISO;
  const snoozedUntilISO = config?.snoozedUntilISO;
  const isCustomDate = Boolean(customDateISO);
  const { startEpoch, endEpoch, rule } = getActiveSeasonWindow(group.id, today);

  const dueDateLabel = customDateISO
    ? `Target ${formatShortYmd(customDateISO)}`
    : rule.windowLabel;

  const completed = isCompletedForActiveCycle(
    group.id,
    task.id,
    completions,
    today,
    customDateISO
  );

  if (completed) {
    const latestRec = getLatestTaskCompletion(task.id, completions);
    const wasSkipped = Boolean(latestRec && isSkippedText(latestRec.notes));
    return {
      taskId: task.id,
      taskTitle: task.title,
      seasonId: group.id,
      seasonTitle: group.title,
      months: group.months,
      cadence: task.cadence,
      status: 'completed',
      badgeText: wasSkipped ? 'Skipped' : 'Completed',
      detailText: wasSkipped
        ? `Marked skipped for this cycle (${dueDateLabel}).`
        : `Logged complete for this cycle (${dueDateLabel}).`,
      dueDateLabel,
      isCustomDate,
      enabled,
    };
  }

  if (!enabled) {
    return {
      taskId: task.id,
      taskTitle: task.title,
      seasonId: group.id,
      seasonTitle: group.title,
      months: group.months,
      cadence: task.cadence,
      status: 'muted',
      badgeText: 'Reminder Off',
      detailText: `Reminder muted · Default window ${dueDateLabel}.`,
      dueDateLabel,
      isCustomDate,
      enabled: false,
    };
  }

  if (snoozedUntilISO) {
    const snoozeEpoch = parseYmdToUtcEpoch(snoozedUntilISO);
    if (snoozeEpoch !== null && snoozeEpoch > todayEpoch) {
      return {
        taskId: task.id,
        taskTitle: task.title,
        seasonId: group.id,
        seasonTitle: group.title,
        months: group.months,
        cadence: task.cadence,
        status: 'snoozed',
        badgeText: `Snoozed until ${formatShortYmd(snoozedUntilISO)}`,
        detailText: `Reminder snoozed until ${formatShortYmd(snoozedUntilISO)}.`,
        dueDateLabel,
        snoozedUntilISO,
        isCustomDate,
        enabled: true,
      };
    }
  }

  // Custom target date logic
  if (customDateISO) {
    const targetEpoch = parseYmdToUtcEpoch(customDateISO);
    if (targetEpoch !== null) {
      const daysUntil = Math.round((targetEpoch - todayEpoch) / MS_PER_DAY);
      if (daysUntil < 0) {
        const daysPast = Math.abs(daysUntil);
        return {
          taskId: task.id,
          taskTitle: task.title,
          seasonId: group.id,
          seasonTitle: group.title,
          months: group.months,
          cadence: task.cadence,
          status: 'overdue',
          badgeText: `Overdue ${daysPast}d`,
          detailText: `Custom reminder date (${formatShortYmd(customDateISO)}) passed ${daysPast} day${daysPast === 1 ? '' : 's'} ago.`,
          dueDateLabel,
          daysUntilDue: daysUntil,
          isCustomDate: true,
          enabled: true,
        };
      }
      if (daysUntil <= leadDays) {
        return {
          taskId: task.id,
          taskTitle: task.title,
          seasonId: group.id,
          seasonTitle: group.title,
          months: group.months,
          cadence: task.cadence,
          status: 'due',
          badgeText: daysUntil === 0 ? 'Due Today' : `Due in ${daysUntil}d`,
          detailText:
            daysUntil === 0
              ? `Custom reminder is due today (${formatShortYmd(customDateISO)}).`
              : `Custom reminder due ${formatShortYmd(customDateISO)} (${daysUntil} day${daysUntil === 1 ? '' : 's'} away).`,
          dueDateLabel,
          daysUntilDue: daysUntil,
          isCustomDate: true,
          enabled: true,
        };
      }
      if (daysUntil <= 30) {
        return {
          taskId: task.id,
          taskTitle: task.title,
          seasonId: group.id,
          seasonTitle: group.title,
          months: group.months,
          cadence: task.cadence,
          status: 'upcoming',
          badgeText: `In ${daysUntil}d`,
          detailText: `Custom reminder set for ${formatShortYmd(customDateISO)}.`,
          dueDateLabel,
          daysUntilDue: daysUntil,
          isCustomDate: true,
          enabled: true,
        };
      }
      return {
        taskId: task.id,
        taskTitle: task.title,
        seasonId: group.id,
        seasonTitle: group.title,
        months: group.months,
        cadence: task.cadence,
        status: 'scheduled',
        badgeText: `Set ${formatShortYmd(customDateISO)}`,
        detailText: `Custom reminder set for ${formatShortYmd(customDateISO)}.`,
        dueDateLabel,
        daysUntilDue: daysUntil,
        isCustomDate: true,
        enabled: true,
      };
    }
  }

  // Seasonal automatic window logic
  const effectiveStartEpoch = startEpoch - leadDays * MS_PER_DAY;
  const daysToStart = Math.round((startEpoch - todayEpoch) / MS_PER_DAY);
  const daysPastEnd = Math.round((todayEpoch - endEpoch) / MS_PER_DAY);

  if (todayEpoch >= effectiveStartEpoch && todayEpoch <= endEpoch) {
    const isEarlyLead = todayEpoch < startEpoch;
    return {
      taskId: task.id,
      taskTitle: task.title,
      seasonId: group.id,
      seasonTitle: group.title,
      months: group.months,
      cadence: task.cadence,
      status: 'due',
      badgeText: isEarlyLead ? `Due Soon (${daysToStart}d)` : 'Due Now',
      detailText: isEarlyLead
        ? `${group.title} maintenance window starts in ${daysToStart} day${daysToStart === 1 ? '' : 's'} (${rule.windowLabel}).`
        : `Active ${group.title} maintenance window (${rule.windowLabel}).`,
      dueDateLabel,
      daysUntilDue: Math.max(0, daysToStart),
      isCustomDate: false,
      enabled: true,
    };
  }

  if (daysPastEnd > 0 && daysPastEnd <= rule.graceDaysAfterEnd) {
    return {
      taskId: task.id,
      taskTitle: task.title,
      seasonId: group.id,
      seasonTitle: group.title,
      months: group.months,
      cadence: task.cadence,
      status: 'overdue',
      badgeText: `Overdue · ${group.title}`,
      detailText: `${group.title} window (${rule.windowLabel}) closed ${daysPastEnd} day${daysPastEnd === 1 ? '' : 's'} ago.`,
      dueDateLabel,
      daysUntilDue: -daysPastEnd,
      isCustomDate: false,
      enabled: true,
    };
  }

  if (daysToStart > 0 && daysToStart <= 30) {
    return {
      taskId: task.id,
      taskTitle: task.title,
      seasonId: group.id,
      seasonTitle: group.title,
      months: group.months,
      cadence: task.cadence,
      status: 'upcoming',
      badgeText: `Upcoming in ${daysToStart}d`,
      detailText: `${group.title} window opens in ${daysToStart} day${daysToStart === 1 ? '' : 's'} (${rule.windowLabel}).`,
      dueDateLabel,
      daysUntilDue: daysToStart,
      isCustomDate: false,
      enabled: true,
    };
  }

  return {
    taskId: task.id,
    taskTitle: task.title,
    seasonId: group.id,
    seasonTitle: group.title,
    months: group.months,
    cadence: task.cadence,
    status: 'scheduled',
    badgeText: rule.windowLabel,
    detailText: `Scheduled for ${group.title} (${rule.windowLabel}).`,
    dueDateLabel,
    daysUntilDue: daysToStart > 0 ? daysToStart : undefined,
    isCustomDate: false,
    enabled: true,
  };
}

export function evaluateAllMaintenanceReminders(
  groups: SeasonGroup[],
  completions: MaintenanceCompletionRecord[],
  reminderMap: MaintenanceReminderMap,
  now: Date = new Date()
): MaintenanceReminderSummary {
  const byTaskId: Record<string, MaintenanceDueEvaluation> = {};
  const dueItems: MaintenanceDueEvaluation[] = [];
  let overdueCount = 0;
  let dueCount = 0;
  let upcomingCount = 0;

  for (const group of groups) {
    for (const task of group.tasks) {
      const evaluation = evaluateMaintenanceTaskReminder(
        group,
        task,
        completions,
        reminderMap[task.id],
        now
      );
      byTaskId[task.id] = evaluation;
      if (evaluation.status === 'overdue') {
        overdueCount += 1;
        dueItems.push(evaluation);
      } else if (evaluation.status === 'due') {
        dueCount += 1;
        dueItems.push(evaluation);
      } else if (evaluation.status === 'upcoming') {
        upcomingCount += 1;
      }
    }
  }

  // Sort overdue items first, then due items
  dueItems.sort((a, b) => {
    if (a.status === 'overdue' && b.status !== 'overdue') return -1;
    if (b.status === 'overdue' && a.status !== 'overdue') return 1;
    return (a.daysUntilDue ?? 0) - (b.daysUntilDue ?? 0);
  });

  return {
    byTaskId,
    dueItems,
    overdueCount,
    dueCount,
    upcomingCount,
  };
}
