export const POOL_TIME_ZONE = 'America/Los_Angeles';

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const timestampFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: POOL_TIME_ZONE,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZoneName: 'short',
});

const timeOnlyFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: POOL_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const shortDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: POOL_TIME_ZONE,
  month: 'short',
  day: 'numeric',
});

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: POOL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const pacificPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: POOL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function toValidDate(value: number | Date | string | null | undefined): Date | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d : null;
  }
  if (typeof value === 'string') {
    const ms = parseTimestampMs(value);
    return ms !== null ? new Date(ms) : null;
  }
  return null;
}

function normalizePacificTz(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned === 'PST' || cleaned === 'PDT') return cleaned;
  if (cleaned.includes('-8')) return 'PST';
  if (cleaned.includes('-7')) return 'PDT';
  return cleaned || 'PT';
}

export function getPacificWallClockParts(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = pacificPartsFormatter.formatToParts(date);
  const num = (type: Intl.DateTimeFormatPartTypes) => {
    const raw = parts.find((p) => p.type === type)?.value ?? '0';
    return parseInt(raw, 10);
  };
  const rawHour = num('hour');
  return {
    year: num('year'),
    month: num('month'),
    day: num('day'),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: num('minute'),
    second: num('second'),
  };
}

/**
 * Returns the UTC epoch ms for a specific Pacific wall-clock time (e.g. 10:30 AM)
 * on the calendar day immediately following `fromMs` in America/Los_Angeles.
 * Safely handles month/year rollovers and PST/PDT daylight-saving transitions.
 */
export function getNextDayPacificTimeMs(
  fromMs: number,
  hour: number,
  minute: number
): number | null {
  const date = toValidDate(fromMs);
  if (!date) return null;
  const p = getPacificWallClockParts(date);
  const nextCal = new Date(Date.UTC(p.year, p.month - 1, p.day + 1, 12, 0, 0));
  const nextYear = nextCal.getUTCFullYear();
  const nextMonth = nextCal.getUTCMonth() + 1;
  const nextDay = nextCal.getUTCDate();
  const localStr = `${nextYear}-${pad2(nextMonth)}-${pad2(nextDay)}T${pad2(hour)}:${pad2(minute)}:00`;
  const iso = pacificDateTimeLocalToISO(localStr);
  if (!iso) return null;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Returns the America/Los_Angeles UTC offset in minutes at a given UTC instant
 * (e.g. -480 for PST, -420 for PDT). Works identically in Chrome and Safari.
 */
function getPacificOffsetMinutesAt(utcMs: number): number {
  const p = getPacificWallClockParts(new Date(utcMs));
  const asUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtcMs - utcMs) / 60000);
}

function formatOffsetIso(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Converts a Pacific wall-clock timestamp (YYYY-MM-DDTHH:MM or YYYY-MM-DDTHH:MM:SS)
 * into an explicit-offset ISO-8601 string (e.g. "2026-12-30T19:00:00-08:00").
 * Never relies on browser-local timezone parsing.
 */
export function pacificDateTimeLocalToISO(localVal: string): string | null {
  const match = localVal
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  const hour = parseInt(match[4], 10);
  const minute = parseInt(match[5], 10);
  const second = match[6] ? parseInt(match[6], 10) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  // Iteratively converge on the exact Pacific UTC offset for this wall-clock instant
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let offsetMin = getPacificOffsetMinutesAt(wallAsUtc + 8 * 60 * 60 * 1000);
  let utcMs = wallAsUtc - offsetMin * 60 * 1000;
  offsetMin = getPacificOffsetMinutesAt(utcMs);
  utcMs = wallAsUtc - offsetMin * 60 * 1000;

  if (!Number.isFinite(utcMs)) return null;

  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${pad2(second)}${formatOffsetIso(offsetMin)}`;
}

/**
 * Formats an epoch ms, Date, or ISO string as an explicit-offset America/Los_Angeles ISO string.
 */
export function toPacificISOString(value: number | Date | string): string | null {
  const date = toValidDate(value);
  if (!date) return null;
  const utcMs = date.getTime();
  const p = getPacificWallClockParts(date);
  const offsetMin = getPacificOffsetMinutesAt(utcMs);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}${formatOffsetIso(offsetMin)}`;
}

/**
 * Formats a Date/timestamp into "YYYY-MM-DDTHH:MM" in America/Los_Angeles for <input type="datetime-local">.
 */
export function toPacificDateTimeLocalValue(value?: number | Date | string | null): string {
  const date = value !== undefined && value !== null ? toValidDate(value) : new Date();
  const target = date ?? new Date();
  const p = getPacificWallClockParts(target);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}

/**
 * Safely parses Unix ms, explicit-offset ISO strings, timezone-naive ISO strings (interpreted as
 * America/Los_Angeles), or formatted Pacific strings like "Dec 30, 2026 · 7:34 PM PST"
 * identically across Chrome, Safari, and Firefox.
 */
export function parseTimestampMs(value: number | string | Date | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.getTime() : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Numeric epoch ms string
  if (/^\d{10,13}$/.test(trimmed)) {
    const num = Number(trimmed);
    return Number.isFinite(num) ? (trimmed.length === 10 ? num * 1000 : num) : null;
  }

  // ISO-8601 with explicit offset (Z or ±HH:MM or ±HHMM) — standard across all browsers
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  // Timezone-naive YYYY-MM-DD[T ]HH:MM(:SS) — explicitly interpret as America/Los_Angeles
  const naiveIso = pacificDateTimeLocalToISO(trimmed);
  if (naiveIso) {
    const parsed = Date.parse(naiveIso);
    return Number.isFinite(parsed) ? parsed : null;
  }

  // Formatted date strings like "Dec 30, 2026 · 7:34 PM PST" or "Dec 30, 2026, 7:34 PM"
  const readableMatch = trimmed.match(
    /^([A-Za-z]{3,9})\s+(\d{1,2}),\s*(\d{4})\s*(?:[\u00b7,\-|]|at)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)(?:\s*(PST|PDT|PT))?$/i
  );
  if (readableMatch) {
    const monthKey = readableMatch[1].slice(0, 3).toLowerCase();
    const monthIdx = MONTH_INDEX[monthKey];
    if (monthIdx === undefined) return null;

    const day = parseInt(readableMatch[2], 10);
    const year = parseInt(readableMatch[3], 10);
    let hour = parseInt(readableMatch[4], 10);
    const minute = parseInt(readableMatch[5], 10);
    const second = readableMatch[6] ? parseInt(readableMatch[6], 10) : 0;
    const ampm = readableMatch[7].toUpperCase();
    const tzTag = (readableMatch[8] || '').toUpperCase();

    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;

    if (tzTag === 'PST') {
      const iso = `${year}-${pad2(monthIdx + 1)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}-08:00`;
      const parsed = Date.parse(iso);
      return Number.isFinite(parsed) ? parsed : null;
    }
    if (tzTag === 'PDT') {
      const iso = `${year}-${pad2(monthIdx + 1)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}-07:00`;
      const parsed = Date.parse(iso);
      return Number.isFinite(parsed) ? parsed : null;
    }

    const localStr = `${year}-${pad2(monthIdx + 1)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
    const iso = pacificDateTimeLocalToISO(localStr);
    if (iso) {
      const parsed = Date.parse(iso);
      return Number.isFinite(parsed) ? parsed : null;
    }
  }

  return null;
}

/**
 * Formats a Unix timestamp (ms), ISO string, or Date in Las Vegas local time
 * (America/Los_Angeles, PST/PDT) regardless of the viewer's browser or OS timezone.
 * Example: "Dec 30, 2026 · 7:34 PM PST"
 */
export function formatPoolTimestamp(
  value: number | Date | string | null | undefined,
  fallback = '\u2014'
): string {
  const date = toValidDate(value);
  if (!date) return fallback;

  const parts = timestampFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';

  const month = get('month');
  const day = get('day');
  const year = get('year');
  const hour = get('hour');
  const minute = get('minute');
  const dayPeriod = get('dayPeriod');
  const tz = normalizePacificTz(get('timeZoneName'));

  if (!month || !day || !year || !hour || !minute) {
    return timestampFormatter.format(date);
  }

  const timePart = dayPeriod ? `${hour}:${minute} ${dayPeriod}` : `${hour}:${minute}`;
  return `${month} ${day}, ${year} \u00b7 ${timePart} ${tz}`;
}

/**
 * Formats a compact time string in Las Vegas local time, e.g. "7:00 PM".
 */
export function formatPoolTimeOnly(
  value: number | Date | string | null | undefined,
  fallback = ''
): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  return timeOnlyFormatter.format(date);
}

/**
 * Formats a short calendar date (e.g. "Dec 30") in Las Vegas local time (America/Los_Angeles).
 */
export function formatPoolShortDate(
  value: number | Date | string | null | undefined,
  fallback = ''
): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  return shortDateFormatter.format(date);
}

/**
 * Formats a stable YYYY-MM-DD calendar day key in Las Vegas local time (America/Los_Angeles).
 */
export function formatPoolDayKey(
  value: number | Date | string | null | undefined,
  fallback = ''
): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  return dayKeyFormatter.format(date);
}
