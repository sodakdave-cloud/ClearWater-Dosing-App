import type { ChartPoint } from '../components/ChartsSection';
import { EQUIPMENT_ROSTER } from '../components/EquipmentRosterSection';
import { SEASONAL_MAINTENANCE_GROUPS } from '../components/SeasonalMaintenanceSection';
import type {
  DoseCompletionRecord,
  EquipmentHistoryRecord,
  MaintenanceCompletionRecord,
} from '../services/reorderApi';
import {
  formatPoolDayKey,
  formatPoolShortDate,
  formatPoolTimestamp,
  getPacificWallClockParts,
  pacificDateTimeLocalToISO,
  parseTimestampMs,
} from './time';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_YEAR_DAYS = 365;
const MIN_YEAR_SPAN_MS = 364 * ONE_DAY_MS;

export interface SandboxSampleDataInput {
  existingPoints: ChartPoint[];
  existingDoseCompletions: DoseCompletionRecord[];
  existingMaintenanceCompletions: MaintenanceCompletionRecord[];
  existingEquipmentHistory: EquipmentHistoryRecord[];
  nowMs?: number;
}

export interface SandboxSampleDataBundle {
  chartPoints: ChartPoint[];
  doseCompletions: DoseCompletionRecord[];
  maintenanceCompletions: MaintenanceCompletionRecord[];
  equipmentHistory: EquipmentHistoryRecord[];
  generatedCounts: {
    readings: number;
    doses: number;
    maintenance: number;
    equipment: number;
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Deterministic PRNG (Mulberry32) so sandbox history is realistic and stable. */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Standard Langelier Saturation Index (LSI) using carbonate alkalinity
 * (matching ClearWater's 13,440 gal low-TDS / 50 ppm borate model).
 */
function calculateLsi(
  ph: number,
  tempF: number,
  ch: number,
  carbAlk: number,
  tds = 500
): number {
  const tempC = ((tempF - 32) * 5) / 9;
  const tf = 0.0156 * tempC + 0.05;
  const cf = Math.log10(Math.max(10, ch)) - 0.4;
  const af = Math.log10(Math.max(10, carbAlk));
  const tdsFactor = (Math.log10(Math.max(50, tds)) - 1) / 10;
  return roundTo(ph + tf + cf + af - (12.1 + tdsFactor), 2);
}

/** Returns calendar date parts (YYYY-MM-DD) offset by `deltaDays` from the Pacific calendar day of `nowMs`. */
function getPacificCalendarDateOffset(
  nowMs: number,
  deltaDays: number
): {
  year: number;
  month: number;
  day: number;
  dayKey: string;
  dayOfYear: number;
  dayOfWeek: number; // 0 = Sun ... 6 = Sat
} {
  const base = getPacificWallClockParts(new Date(nowMs));
  const calUtc = new Date(Date.UTC(base.year, base.month - 1, base.day + deltaDays, 12, 0, 0));
  const year = calUtc.getUTCFullYear();
  const month = calUtc.getUTCMonth() + 1;
  const day = calUtc.getUTCDate();
  const startOfYearUtc = Date.UTC(year, 0, 1, 12, 0, 0);
  const dayOfYear = Math.floor((calUtc.getTime() - startOfYearUtc) / ONE_DAY_MS) + 1;
  const dayOfWeek = calUtc.getUTCDay();
  return {
    year,
    month,
    day,
    dayKey: `${year}-${pad2(month)}-${pad2(day)}`,
    dayOfYear,
    dayOfWeek,
  };
}

function buildPacificDateTimeMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): { ts: number; iso: string } | null {
  const localStr = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00`;
  const iso = pacificDateTimeLocalToISO(localStr);
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  return { ts, iso };
}

function parseDateOnlyMs(ymd: string): number | null {
  const m = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return Number.isFinite(ms) ? ms : null;
}

function hasAtLeastOneYearOfData(timestampsMs: number[], nowMs: number): boolean {
  let oldest: number | null = null;
  for (const ts of timestampsMs) {
    if (!Number.isFinite(ts) || ts <= 0) continue;
    if (oldest === null || ts < oldest) {
      oldest = ts;
    }
  }
  return oldest !== null && nowMs - oldest >= MIN_YEAR_SPAN_MS;
}

/**
 * Generates realistic, deterministic 1-year sample data in Sandbox Mode for any report/dataset
 * (WaterGuru readings, Dosing Log, Seasonal Maintenance, Equipment History) that does not yet
 * have at least 1 year of data. Only generates entries for missing calendar days — never
 * overwriting or duplicating existing real records.
 */
export function buildSandboxMissingYearData(
  input: SandboxSampleDataInput
): SandboxSampleDataBundle {
  const nowMs =
    typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const todayKey = formatPoolDayKey(nowMs);

  const realPoints = input.existingPoints.filter((pt) => !pt.isSandbox && Number.isFinite(pt.ts));
  const realPointTimestamps = realPoints.map((pt) => pt.ts);
  const readingsHaveYear = hasAtLeastOneYearOfData(realPointTimestamps, nowMs);

  const existingReadingDays = new Set<string>();
  for (const pt of realPoints) {
    const key = formatPoolDayKey(pt.ts);
    if (key) existingReadingDays.add(key);
  }
  // Never overwrite today's active sandbox point or today's live reading
  if (todayKey) {
    existingReadingDays.add(todayKey);
  }

  const generatedChartPoints: ChartPoint[] = [];

  if (!readingsHaveYear) {
    const rand = createSeededRng(20260417);
    let fcState = 2.4;
    let phState = 7.64;
    let taState = 98;
    let chState = 282;
    let cyaState = 36;

    for (let offset = -ONE_YEAR_DAYS; offset <= -1; offset += 1) {
      const cal = getPacificCalendarDateOffset(nowMs, offset);
      if (existingReadingDays.has(cal.dayKey)) {
        // Sync running chemistry state to the real reading on this day so transitions stay smooth
        const realForDay = realPoints.find((pt) => formatPoolDayKey(pt.ts) === cal.dayKey);
        if (realForDay) {
          if (typeof realForDay.fc === 'number' && Number.isFinite(realForDay.fc)) {
            fcState = realForDay.fc;
          }
          if (typeof realForDay.ph === 'number' && Number.isFinite(realForDay.ph)) {
            phState = realForDay.ph;
          }
          if (typeof realForDay.ta === 'number' && Number.isFinite(realForDay.ta)) {
            taState = realForDay.ta;
          }
          if (typeof realForDay.ch === 'number' && Number.isFinite(realForDay.ch)) {
            chState = realForDay.ch;
          }
          if (typeof realForDay.cya === 'number' && Number.isFinite(realForDay.cya)) {
            cyaState = realForDay.cya;
          }
        }
        continue;
      }

      // Realistic Las Vegas seasonal pool water temp curve (~53°F mid-Jan -> ~88°F late-Jul)
      const seasonalAngle = ((cal.dayOfYear - 20) / 365) * 2 * Math.PI;
      const baseTemp = 70.5 - 17.5 * Math.cos(seasonalAngle);
      const tempF = roundTo(clamp(baseTemp + (rand() - 0.5) * 2.4, 51, 90), 1);
      const isSummer = tempF >= 80;
      const season: 'Summer' | 'Winter' = isSummer ? 'Summer' : 'Winter';

      // Daily FC decay & periodic restock cycles (higher UV burn in summer)
      const dailyFcLoss = isSummer ? 0.55 + rand() * 0.45 : 0.22 + rand() * 0.24;
      fcState -= dailyFcLoss;
      const fcFloor = isSummer ? 2.4 : 1.3;
      if (fcState < fcFloor) {
        fcState = (isSummer ? 3.9 : 2.5) + (rand() - 0.35) * 0.5;
      }
      const fc = roundTo(clamp(fcState, 0.8, 5.2), 1);

      // Gentle pH drift upward (slightly higher after weekend heated spa sessions) + acid correction
      const isWeekendPostSpa = cal.dayOfWeek === 0 || cal.dayOfWeek === 1;
      phState += (isWeekendPostSpa ? 0.07 : 0.035) + (rand() - 0.35) * 0.03;
      if (phState >= 7.86) {
        phState = 7.56 + (rand() - 0.4) * 0.06;
        taState = Math.max(82, taState - 2.2);
      }
      const ph = roundTo(clamp(phState, 7.38, 7.95), 2);

      // TA slowly climbs with Las Vegas fill-water evaporation & rebounds gently
      taState += (isSummer ? 0.45 : 0.18) + (rand() - 0.5) * 1.4;
      if (taState > 114) taState -= 4;
      const ta = Math.round(clamp(taState, 82, 118));
      // 50 ppm borates + CYA correction (~18 ppm offset in ClearWater model)
      const carbAlk = Math.max(55, ta - 18);

      // CH rises gradually over summer evaporation, with realistic optical dip below 65°F
      chState += (isSummer ? 0.18 : 0.04) + (rand() - 0.5) * 2.2;
      if (chState > 325) chState = 278;
      const coldChOffset = tempF < 65 ? -24 : 0;
      const ch = Math.round(clamp(chState + coldChOffset, 225, 335));

      // CYA sits around 30–35 in winter and 40–45 in summer (with <65°F cold optical dip)
      const targetCya = isSummer ? 42 : 33;
      cyaState += (targetCya - cyaState) * 0.08 + (rand() - 0.5) * 1.5;
      const coldCyaOffset = tempF < 65 ? -6 : 0;
      const cya = Math.round(clamp(cyaState + coldCyaOffset, 20, 48));

      // WaterGuru SENSE S2 runs daily at 10:30 AM PT (mid-Clean Mode high flow ~11.8–13.6 GPM)
      const minuteJitter = Math.floor(rand() * 5); // 10:30 - 10:34 AM
      const dt = buildPacificDateTimeMs(cal.year, cal.month, cal.day, 10, 30 + minuteJitter);
      if (!dt) continue;

      const flow = roundTo(12.2 + (rand() - 0.45) * 1.6, 1);
      const lsi = calculateLsi(ph, tempF, ch, carbAlk, 500);

      generatedChartPoints.push({
        ts: dt.ts,
        label: formatPoolTimestamp(dt.ts),
        shortDate: formatPoolShortDate(dt.ts),
        season,
        fc,
        ph,
        ta,
        carbAlk,
        ch,
        cya,
        tempF,
        lsi,
        flow,
        lowFlow: false,
        suspicious: false,
        isSandbox: true,
      });
    }
  }

  // 2. Dosing Log / Completions — only generate on missing days if existing dosing log < 1 year
  const realDoseTimestamps = input.existingDoseCompletions
    .map((rec) => parseTimestampMs(rec.completedAtISO) ?? parseTimestampMs(rec.reportTimestamp))
    .filter((ms): ms is number => ms !== null);
  const dosesHaveYear = hasAtLeastOneYearOfData(realDoseTimestamps, nowMs);

  const existingDoseDays = new Set<string>();
  for (const rec of input.existingDoseCompletions) {
    const ms = parseTimestampMs(rec.completedAtISO) ?? parseTimestampMs(rec.reportTimestamp);
    if (ms !== null) {
      const key = formatPoolDayKey(ms);
      if (key) existingDoseDays.add(key);
    }
  }
  if (todayKey) {
    existingDoseDays.add(todayKey);
  }

  const generatedDoseCompletions: DoseCompletionRecord[] = [];

  if (!dosesHaveYear) {
    const doseRand = createSeededRng(20260903);
    const combinedByDay = new Map<string, ChartPoint>();
    for (const pt of generatedChartPoints) {
      const key = formatPoolDayKey(pt.ts);
      if (key) combinedByDay.set(key, pt);
    }
    for (const pt of realPoints) {
      const key = formatPoolDayKey(pt.ts);
      if (key) combinedByDay.set(key, pt);
    }

    for (let offset = -ONE_YEAR_DAYS; offset <= -1; offset += 1) {
      const cal = getPacificCalendarDateOffset(nowMs, offset);
      if (existingDoseDays.has(cal.dayKey)) continue;

      const dayPoint = combinedByDay.get(cal.dayKey);
      const tempF =
        dayPoint && typeof dayPoint.tempF === 'number' && Number.isFinite(dayPoint.tempF)
          ? dayPoint.tempF
          : 70.5 - 17.5 * Math.cos(((cal.dayOfYear - 20) / 365) * 2 * Math.PI);
      const isSummer = tempF >= 80;
      const fcVal =
        dayPoint && typeof dayPoint.fc === 'number' && Number.isFinite(dayPoint.fc)
          ? dayPoint.fc
          : null;
      const phVal =
        dayPoint && typeof dayPoint.ph === 'number' && Number.isFinite(dayPoint.ph)
          ? dayPoint.ph
          : null;

      // Decide realistic acid / chlorine dosing steps for this day
      const needsAcid =
        phVal !== null
          ? phVal >= 7.78
          : cal.dayOfWeek === 0 || (isSummer && cal.dayOfWeek === 3);
      const needsChlorine =
        fcVal !== null
          ? fcVal < (isSummer ? 3.0 : 1.9)
          : isSummer
            ? cal.dayOfWeek === 1 || cal.dayOfWeek === 3 || cal.dayOfWeek === 5
            : cal.dayOfWeek === 2 || cal.dayOfWeek === 5;

      if (!needsAcid && !needsChlorine) continue;

      const reportDt =
        dayPoint && Number.isFinite(dayPoint.ts)
          ? {
              ts: dayPoint.ts,
              iso:
                buildPacificDateTimeMs(cal.year, cal.month, cal.day, 10, 30)?.iso ??
                new Date(dayPoint.ts).toISOString(),
            }
          : buildPacificDateTimeMs(cal.year, cal.month, cal.day, 10, 30);
      if (!reportDt) continue;

      const eveningHour = 18 + Math.floor(doseRand() * 3); // 6:00 PM - 8:59 PM PT
      const eveningMinute = Math.floor(doseRand() * 25);
      const firstDoseDt = buildPacificDateTimeMs(
        cal.year,
        cal.month,
        cal.day,
        eveningHour,
        eveningMinute
      );
      if (!firstDoseDt) continue;

      let stepNumber = 1;

      if (needsAcid) {
        const acidOz =
          phVal !== null && phVal >= 7.86
            ? 12 + Math.floor(doseRand() * 6)
            : 8 + Math.floor(doseRand() * 5);
        generatedDoseCompletions.push({
          reportTimestamp: reportDt.iso,
          stepNumber,
          chemical: '31.45% Muriatic Acid',
          amount: `${acidOz} fl oz`,
          completedAtISO: firstDoseDt.iso,
          completedBy: 'Sandbox',
          comment: 'Sandbox sample dosing log',
          loggedAtISO: firstDoseDt.iso,
        });
        stepNumber += 1;
      }

      if (needsChlorine) {
        const clMinuteOffset = needsAcid ? 32 : 0;
        const clTotalMin = eveningHour * 60 + eveningMinute + clMinuteOffset;
        const clHour = Math.min(22, Math.floor(clTotalMin / 60));
        const clMinute = clTotalMin % 60;
        const clDt = buildPacificDateTimeMs(cal.year, cal.month, cal.day, clHour, clMinute);
        if (clDt) {
          const clOz = isSummer
            ? 24 + Math.floor(doseRand() * 20)
            : 14 + Math.floor(doseRand() * 14);
          generatedDoseCompletions.push({
            reportTimestamp: reportDt.iso,
            stepNumber,
            chemical: '12.5% Liquid Chlorine (Hasachlor)',
            amount: `${clOz} fl oz`,
            completedAtISO: clDt.iso,
            completedBy: 'Sandbox',
            comment: 'Sandbox sample dosing log',
            loggedAtISO: clDt.iso,
          });
        }
      }
    }
  }

  // 3. Seasonal Maintenance History — fill past-year completions on missing days if < 1 year
  const realMaintTimestamps = input.existingMaintenanceCompletions
    .map((rec) => parseTimestampMs(rec.completedAtISO))
    .filter((ms): ms is number => ms !== null);
  const maintHasYear = hasAtLeastOneYearOfData(realMaintTimestamps, nowMs);

  const existingMaintDays = new Set<string>();
  const existingMaintTaskYear = new Set<string>();
  for (const rec of input.existingMaintenanceCompletions) {
    const ms = parseTimestampMs(rec.completedAtISO);
    if (ms !== null) {
      const key = formatPoolDayKey(ms);
      if (key) existingMaintDays.add(key);
    }
    existingMaintTaskYear.add(`${rec.year}::${rec.taskId}`);
  }

  const generatedMaintenanceCompletions: MaintenanceCompletionRecord[] = [];

  if (!maintHasYear) {
    // Representative seasonal offsets across the last 365 days (35 to 350 days ago)
    const preferredOffsetsBySeason: Record<string, number[]> = {
      spring: [-275, -271, -264, -260],
      'late-spring': [-225, -219],
      summer: [-175, -168],
      fall: [-95, -91, -84],
      winter: [-335, -328],
    };

    for (const group of SEASONAL_MAINTENANCE_GROUPS) {
      const offsets = preferredOffsetsBySeason[group.id] ?? [-180, -172, -164];
      group.tasks.forEach((task, idx) => {
        let targetOffset = offsets[idx % offsets.length] - Math.floor(idx / offsets.length) * 6;
        targetOffset = clamp(targetOffset, -ONE_YEAR_DAYS, -35);

        let cal = getPacificCalendarDateOffset(nowMs, targetOffset);
        // Never duplicate an existing calendar day or task+year record
        let attempts = 0;
        while (existingMaintDays.has(cal.dayKey) && attempts < 10) {
          targetOffset -= 1;
          if (targetOffset < -ONE_YEAR_DAYS) break;
          cal = getPacificCalendarDateOffset(nowMs, targetOffset);
          attempts += 1;
        }
        if (
          existingMaintDays.has(cal.dayKey) ||
          existingMaintTaskYear.has(`${cal.year}::${task.id}`)
        ) {
          return;
        }

        const dt = buildPacificDateTimeMs(cal.year, cal.month, cal.day, 11, 15);
        if (!dt) return;

        existingMaintDays.add(cal.dayKey);
        existingMaintTaskYear.add(`${cal.year}::${task.id}`);
        generatedMaintenanceCompletions.push({
          year: cal.year,
          taskId: task.id,
          season: group.title,
          taskTitle: task.title,
          completedAtISO: dt.iso,
          completedBy: 'Sandbox',
          notes: 'Sandbox 1-year sample maintenance history',
          loggedAtISO: dt.iso,
        });
      });
    }
  }

  // 4. Equipment Replacement History — fill past-year entries on missing days if < 1 year
  const realEquipTimestamps = input.existingEquipmentHistory
    .map((rec) => parseDateOnlyMs(rec.replacedDate) ?? parseTimestampMs(rec.loggedAtISO))
    .filter((ms): ms is number => ms !== null);
  const equipHasYear = hasAtLeastOneYearOfData(realEquipTimestamps, nowMs);

  const existingEquipDays = new Set<string>();
  for (const rec of input.existingEquipmentHistory) {
    if (rec.replacedDate) existingEquipDays.add(rec.replacedDate.slice(0, 10));
  }

  const generatedEquipmentHistory: EquipmentHistoryRecord[] = [];

  if (!equipHasYear) {
    const sampleSchedule: Array<{
      equipmentId: string;
      offsetDays: number;
      partReplaced: string;
      warrantyDays: number;
      notes: string;
    }> = [
      {
        equipmentId: 'water-monitor',
        offsetDays: -340,
        partReplaced: 'WaterGuru C5+ Cassette + 4× C alkaline batteries',
        warrantyDays: 90,
        notes: 'Sandbox sample routine cassette swap',
      },
      {
        equipmentId: 'water-monitor',
        offsetDays: -265,
        partReplaced: 'WaterGuru C5+ Cassette',
        warrantyDays: 90,
        notes: 'Sandbox sample routine cassette swap',
      },
      {
        equipmentId: 'ozone-uv-aop',
        offsetDays: -255,
        partReplaced: '2× Jandy Kit R0991800 UV-C lamps + 1-way ozone check valve',
        warrantyDays: 365,
        notes: 'Sandbox sample annual AOP lamp & check-valve service',
      },
      {
        equipmentId: 'water-monitor',
        offsetDays: -185,
        partReplaced: 'WaterGuru C5+ Cassette + 4× C alkaline batteries',
        warrantyDays: 90,
        notes: 'Sandbox sample mid-summer cassette swap',
      },
      {
        equipmentId: 'water-monitor',
        offsetDays: -110,
        partReplaced: 'WaterGuru C5+ Cassette',
        warrantyDays: 90,
        notes: 'Sandbox sample fall cassette swap',
      },
      {
        equipmentId: 'automation-wifi',
        offsetDays: -75,
        partReplaced: '1× 9V lithium backup battery',
        warrantyDays: 365,
        notes: 'Sandbox sample annual AquaLink RS clock battery swap',
      },
    ];

    sampleSchedule.forEach((item, idx) => {
      const rosterItem = EQUIPMENT_ROSTER.find((eq) => eq.id === item.equipmentId);
      if (!rosterItem) return;

      let offset = item.offsetDays;
      let cal = getPacificCalendarDateOffset(nowMs, offset);
      let attempts = 0;
      while (existingEquipDays.has(cal.dayKey) && attempts < 8) {
        offset -= 1;
        if (offset < -ONE_YEAR_DAYS) break;
        cal = getPacificCalendarDateOffset(nowMs, offset);
        attempts += 1;
      }
      if (existingEquipDays.has(cal.dayKey)) return;

      const warrantyCal = getPacificCalendarDateOffset(nowMs, offset + item.warrantyDays);
      const dt = buildPacificDateTimeMs(cal.year, cal.month, cal.day, 14, 0);
      existingEquipDays.add(cal.dayKey);

      generatedEquipmentHistory.push({
        id: `sandbox-eq-${cal.dayKey}-${idx}`,
        equipmentId: rosterItem.id,
        equipmentName: `${rosterItem.system} (${rosterItem.brandModel})`,
        partReplaced: item.partReplaced,
        replacedDate: cal.dayKey,
        replacedBy: 'Sandbox',
        warrantyExpires: warrantyCal.dayKey,
        notes: item.notes,
        loggedBy: 'Sandbox',
        loggedAtISO: dt?.iso ?? new Date(nowMs + offset * ONE_DAY_MS).toISOString(),
      });
    });
  }

  return {
    chartPoints: generatedChartPoints,
    doseCompletions: generatedDoseCompletions,
    maintenanceCompletions: generatedMaintenanceCompletions,
    equipmentHistory: generatedEquipmentHistory,
    generatedCounts: {
      readings: generatedChartPoints.length,
      doses: generatedDoseCompletions.length,
      maintenance: generatedMaintenanceCompletions.length,
      equipment: generatedEquipmentHistory.length,
    },
  };
}
