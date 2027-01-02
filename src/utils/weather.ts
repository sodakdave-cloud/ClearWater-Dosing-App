import type { WeatherHistoryRecord } from '../services/reorderApi';
import { formatPoolDayKey } from './time';

export const LAS_VEGAS_LAT = 36.17;
export const LAS_VEGAS_LON = -115.14;

export const HIGH_WIND_GUST_THRESHOLD_MPH = 25;
export const EXTREME_UV_THRESHOLD = 9;
export const MEASURABLE_PRECIP_THRESHOLD_IN = 0.05;

const WEATHER_CACHE_STORAGE_KEY = 'cw_weather_backfill_v1';
const HISTORICAL_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days for past archive dates
const RECENT_CACHE_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours for today / yesterday

export type WeatherByDateMap = Record<string, WeatherHistoryRecord>;

export interface WeatherAnomalyFlag {
  kind: 'wind' | 'uv' | 'precip';
  severity: 'warn' | 'info';
  shortLabel: string;
  message: string;
}

interface CachedWeatherEntry {
  record: WeatherHistoryRecord;
  fetchedAt: number;
}

function parseOptionalNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(num) ? num : null;
}

function addUtcDaysToYmd(ymd: string, deltaDays: number): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays, 12));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

function loadWeatherCache(): Record<string, CachedWeatherEntry> {
  try {
    const raw = window.localStorage.getItem(WEATHER_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const now = Date.now();
    const todayYmd = formatPoolDayKey(now);
    const recentCutoffYmd = addUtcDaysToYmd(todayYmd, -2);
    const valid: Record<string, CachedWeatherEntry> = {};

    for (const [dateKey, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const fetchedAt = typeof obj.fetchedAt === 'number' ? obj.fetchedAt : 0;
      const rec = obj.record as WeatherHistoryRecord | undefined;
      if (!rec || typeof rec !== 'object' || rec.date !== dateKey) continue;
      const ttl = dateKey >= recentCutoffYmd ? RECENT_CACHE_TTL_MS : HISTORICAL_CACHE_TTL_MS;
      if (now - fetchedAt > ttl) continue;
      valid[dateKey] = { record: rec, fetchedAt };
    }
    return valid;
  } catch {
    return {};
  }
}

function saveWeatherCache(entries: Record<string, CachedWeatherEntry>): void {
  try {
    // Keep at most 450 most recent dates in localStorage
    const keys = Object.keys(entries).sort().slice(-450);
    const trimmed: Record<string, CachedWeatherEntry> = {};
    for (const k of keys) {
      trimmed[k] = entries[k];
    }
    window.localStorage.setItem(WEATHER_CACHE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function loadCachedOpenMeteoWeatherMap(): WeatherByDateMap {
  const cache = loadWeatherCache();
  const out: WeatherByDateMap = {};
  for (const [dateKey, entry] of Object.entries(cache)) {
    out[dateKey] = entry.record;
  }
  return out;
}

/**
 * Merges Apps Script `weatherHistory` (authoritative) with optional Open-Meteo backfill records
 * keyed by local America/Los_Angeles YYYY-MM-DD date.
 */
export function buildWeatherByDateMap(
  gasRecords: WeatherHistoryRecord[],
  fallbackMap: WeatherByDateMap = {}
): WeatherByDateMap {
  const map: WeatherByDateMap = {};

  for (const [dateKey, rec] of Object.entries(fallbackMap)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      map[dateKey] = rec;
    }
  }

  for (const rec of gasRecords) {
    if (!rec.date || !/^\d{4}-\d{2}-\d{2}$/.test(rec.date)) continue;
    const existing = map[rec.date];
    // Apps Script record takes precedence for every non-null field, while preserving any Open-Meteo
    // metric (e.g. peakUvIndex) if the GAS record omitted that specific field.
    map[rec.date] = existing
      ? {
          date: rec.date,
          highTempF: rec.highTempF ?? existing.highTempF,
          lowTempF: rec.lowTempF ?? existing.lowTempF,
          maxWindGustMph: rec.maxWindGustMph ?? existing.maxWindGustMph,
          peakUvIndex: rec.peakUvIndex ?? existing.peakUvIndex,
          precipIn: rec.precipIn ?? existing.precipIn,
          solarRadiationMj: rec.solarRadiationMj ?? existing.solarRadiationMj,
          source: 'gas',
        }
      : { ...rec, source: 'gas' };
  }

  return map;
}

/**
 * Resolves the local America/Los_Angeles YYYY-MM-DD day key for a reading/dose timestamp
 * and returns its corresponding weather entry if present.
 */
export function getWeatherForTimestamp(
  weatherByDate: WeatherByDateMap | undefined,
  ts: number | string | Date | null | undefined,
  fallbackLabel?: string
): WeatherHistoryRecord | null {
  if (!weatherByDate) return null;
  const dayKey =
    formatPoolDayKey(ts) || (fallbackLabel ? formatPoolDayKey(fallbackLabel) : '');
  if (!dayKey) return null;
  return weatherByDate[dayKey] ?? null;
}

/**
 * Evaluates purely diagnostic weather-driven pool demand/anomaly flags.
 * Does NOT modify any chemical dosing calculations or targets.
 */
export function analyzeWeatherAnomalies(
  weather: WeatherHistoryRecord | null | undefined
): WeatherAnomalyFlag[] {
  if (!weather) return [];
  const flags: WeatherAnomalyFlag[] = [];

  if (
    weather.maxWindGustMph !== null &&
    Number.isFinite(weather.maxWindGustMph) &&
    weather.maxWindGustMph >= HIGH_WIND_GUST_THRESHOLD_MPH
  ) {
    const mphText = `${Math.round(weather.maxWindGustMph)} mph`;
    flags.push({
      kind: 'wind',
      severity: 'warn',
      shortLabel: `High Wind (${mphText})`,
      message: `High wind gusts (${mphText}) — possible dust/pH & FC demand spike`,
    });
  }

  if (
    weather.peakUvIndex !== null &&
    Number.isFinite(weather.peakUvIndex) &&
    weather.peakUvIndex >= EXTREME_UV_THRESHOLD
  ) {
    const uvText = weather.peakUvIndex.toFixed(1);
    flags.push({
      kind: 'uv',
      severity: 'warn',
      shortLabel: `Extreme UV (${uvText})`,
      message: `Extreme UV (${uvText}) — elevated afternoon FC burn-off`,
    });
  }

  if (
    weather.precipIn !== null &&
    Number.isFinite(weather.precipIn) &&
    weather.precipIn >= MEASURABLE_PRECIP_THRESHOLD_IN
  ) {
    const inText = `${weather.precipIn.toFixed(2)} in`;
    flags.push({
      kind: 'precip',
      severity: 'info',
      shortLabel: `Rain (${inText})`,
      message: `Rain (${inText}) — possible surface dilution & windblown organic load`,
    });
  }

  return flags;
}

export function isHighWindDay(weather: WeatherHistoryRecord | null | undefined): boolean {
  return Boolean(
    weather &&
      weather.maxWindGustMph !== null &&
      Number.isFinite(weather.maxWindGustMph) &&
      weather.maxWindGustMph >= HIGH_WIND_GUST_THRESHOLD_MPH
  );
}

export function isExtremeUvDay(weather: WeatherHistoryRecord | null | undefined): boolean {
  return Boolean(
    weather &&
      weather.peakUvIndex !== null &&
      Number.isFinite(weather.peakUvIndex) &&
      weather.peakUvIndex >= EXTREME_UV_THRESHOLD
  );
}

interface OpenMeteoDailyPayload {
  daily?: {
    time?: string[];
    temperature_2m_max?: Array<number | null>;
    temperature_2m_min?: Array<number | null>;
    wind_gusts_10m_max?: Array<number | null>;
    uv_index_max?: Array<number | null>;
    precipitation_sum?: Array<number | null>;
    shortwave_radiation_sum?: Array<number | null>;
  };
}

function parseOpenMeteoResponse(payload: OpenMeteoDailyPayload): WeatherHistoryRecord[] {
  const daily = payload?.daily;
  if (!daily || !Array.isArray(daily.time)) return [];

  const records: WeatherHistoryRecord[] = [];
  for (let i = 0; i < daily.time.length; i += 1) {
    const date = String(daily.time[i] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    const highTempF = parseOptionalNumber(daily.temperature_2m_max?.[i]);
    const lowTempF = parseOptionalNumber(daily.temperature_2m_min?.[i]);
    const maxWindGustMph = parseOptionalNumber(daily.wind_gusts_10m_max?.[i]);
    const peakUvIndex = parseOptionalNumber(daily.uv_index_max?.[i]);
    const precipIn = parseOptionalNumber(daily.precipitation_sum?.[i]);
    const solarRadiationMj = parseOptionalNumber(daily.shortwave_radiation_sum?.[i]);

    if (
      highTempF === null &&
      lowTempF === null &&
      maxWindGustMph === null &&
      peakUvIndex === null &&
      precipIn === null &&
      solarRadiationMj === null
    ) {
      continue;
    }

    records.push({
      date,
      highTempF,
      lowTempF,
      maxWindGustMph,
      peakUvIndex,
      precipIn,
      solarRadiationMj,
      source: 'open-meteo',
    });
  }
  return records;
}

/**
 * Fetches missing Las Vegas (36.17, -115.14) historical/recent daily weather from Open-Meteo
 * in America/Los_Angeles timezone (Fahrenheit, mph, inches).
 * Uses Open-Meteo's Forecast API (with `uv_index_max`) for the last ~90 days and
 * Open-Meteo's Archive API for older historical dates, caching results in localStorage.
 */
export async function fetchOpenMeteoWeatherBackfill(
  targetDates: string[],
  signal?: AbortSignal
): Promise<WeatherByDateMap> {
  const todayYmd = formatPoolDayKey(Date.now());
  if (!todayYmd) return {};

  // Only request valid non-future YYYY-MM-DD dates (within last 2 years)
  const earliestAllowedYmd = addUtcDaysToYmd(todayYmd, -730);
  const uniqueDates = Array.from(
    new Set(
      targetDates.filter(
        (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayYmd && d >= earliestAllowedYmd
      )
    )
  ).sort();

  if (uniqueDates.length === 0) return {};

  const cache = loadWeatherCache();
  const uncachedDates = uniqueDates.filter((d) => !cache[d]);
  if (uncachedDates.length === 0) {
    const out: WeatherByDateMap = {};
    for (const d of uniqueDates) {
      if (cache[d]) out[d] = cache[d].record;
    }
    return out;
  }

  // Open-Meteo forecast API reliably supports recent history (~90 days) WITH uv_index_max;
  // older dates use the ERA5 archive API.
  const forecastCutoffYmd = addUtcDaysToYmd(todayYmd, -85);
  const recentDates = uncachedDates.filter((d) => d >= forecastCutoffYmd);
  const archiveDates = uncachedDates.filter((d) => d < forecastCutoffYmd);

  const fetchedRecords: WeatherHistoryRecord[] = [];
  const requests: Array<Promise<void>> = [];

  if (recentDates.length > 0) {
    const startDate = recentDates[0];
    const endDate = recentDates[recentDates.length - 1];
    const params = new URLSearchParams({
      latitude: String(LAS_VEGAS_LAT),
      longitude: String(LAS_VEGAS_LON),
      start_date: startDate,
      end_date: endDate,
      daily:
        'temperature_2m_max,temperature_2m_min,wind_gusts_10m_max,uv_index_max,precipitation_sum,shortwave_radiation_sum',
      temperature_unit: 'fahrenheit',
      wind_speed_unit: 'mph',
      precipitation_unit: 'inch',
      timezone: 'America/Los_Angeles',
    });
    const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
    requests.push(
      fetch(url, { signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((json: OpenMeteoDailyPayload | null) => {
          if (json) {
            fetchedRecords.push(...parseOpenMeteoResponse(json));
          }
        })
        .catch(() => {
          // Graceful fallback if offline or rate-limited
        })
    );
  }

  if (archiveDates.length > 0) {
    const startDate = archiveDates[0];
    const endDate = archiveDates[archiveDates.length - 1];
    const params = new URLSearchParams({
      latitude: String(LAS_VEGAS_LAT),
      longitude: String(LAS_VEGAS_LON),
      start_date: startDate,
      end_date: endDate,
      daily:
        'temperature_2m_max,temperature_2m_min,wind_gusts_10m_max,precipitation_sum,shortwave_radiation_sum',
      temperature_unit: 'fahrenheit',
      wind_speed_unit: 'mph',
      precipitation_unit: 'inch',
      timezone: 'America/Los_Angeles',
    });
    const url = `https://archive-api.open-meteo.com/v1/archive?${params.toString()}`;
    requests.push(
      fetch(url, { signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((json: OpenMeteoDailyPayload | null) => {
          if (json) {
            fetchedRecords.push(...parseOpenMeteoResponse(json));
          }
        })
        .catch(() => {
          // Graceful fallback if offline or rate-limited
        })
    );
  }

  await Promise.all(requests);

  const now = Date.now();
  for (const rec of fetchedRecords) {
    cache[rec.date] = { record: rec, fetchedAt: now };
  }
  if (fetchedRecords.length > 0) {
    saveWeatherCache(cache);
  }

  const out: WeatherByDateMap = {};
  for (const [dateKey, entry] of Object.entries(cache)) {
    out[dateKey] = entry.record;
  }
  return out;
}
