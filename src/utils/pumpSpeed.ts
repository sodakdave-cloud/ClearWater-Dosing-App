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
