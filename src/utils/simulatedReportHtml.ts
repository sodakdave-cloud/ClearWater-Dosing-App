import type { SimulatedReportResult } from '../components/ReportSimulatorCard';
import { derivePumpSpeedInfo } from './pumpSpeed';

interface BandSpec {
  weight: number; // Base percentages summing to 100
  min: number;
  max: number;
  tone: 'red' | 'amber' | 'ideal';
}

const ACTIVE_COLORS: Record<BandSpec['tone'], string> = {
  red: '#DC2626',
  amber: '#F59E0B',
  ideal: '#0284C7',
};

const MUTED_COLORS: Record<BandSpec['tone'], string> = {
  red: '#E2E8F0',
  amber: '#CBD5E1',
  ideal: '#94A3B8',
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function roundPct(n: number): string {
  return `${Math.max(0.5, Math.round(n * 100) / 100)}%`;
}

/**
 * Computes the proportional 0..100 position of `value` across piecewise bands,
 * matching the exact Apps Script production range-bar table algorithm.
 */
function buildRangeBarHtml(value: number, bands: BandSpec[], muted: boolean): string {
  const palette = muted ? MUTED_COLORS : ACTIVE_COLORS;

  // Map raw value into a 0..100 bar coordinate across the band thresholds
  let markerPct = 0;
  let accum = 0;
  let placed = false;

  for (let i = 0; i < bands.length; i += 1) {
    const b = bands[i];
    if (i === 0 && value <= b.min) {
      markerPct = 2;
      placed = true;
      break;
    }
    if (value <= b.max) {
      const span = Math.max(0.0001, b.max - b.min);
      const frac = Math.max(0, Math.min(1, (value - b.min) / span));
      markerPct = accum + frac * b.weight;
      placed = true;
      break;
    }
    accum += b.weight;
  }

  if (!placed) {
    markerPct = 98;
  }

  markerPct = Math.max(2, Math.min(98, markerPct));

  type Segment =
    | { kind: 'band'; width: number; color: string }
    | { kind: 'marker' };

  const segments: Segment[] = [];
  let cursor = 0;
  let markerInserted = false;

  for (const band of bands) {
    const start = cursor;
    const end = cursor + band.weight;
    const color = palette[band.tone];

    if (!markerInserted && markerPct >= start && markerPct <= end) {
      const leftW = (markerPct - start) * 0.99;
      const rightW = (end - markerPct) * 0.99;
      if (leftW >= 0.4) {
        segments.push({ kind: 'band', width: leftW, color });
      }
      segments.push({ kind: 'marker' });
      if (rightW >= 0.4) {
        segments.push({ kind: 'band', width: rightW, color });
      }
      markerInserted = true;
    } else {
      segments.push({ kind: 'band', width: band.weight * 0.99, color });
    }
    cursor = end;
  }

  if (!markerInserted) {
    segments.push({ kind: 'marker' });
  }

  const lastIdx = segments.length - 1;
  const topCells: string[] = [];
  const midCells: string[] = [];
  const botCells: string[] = [];

  segments.forEach((seg, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === lastIdx;
    const nextIsBand = idx < lastIdx && segments[idx + 1].kind === 'band';

    if (seg.kind === 'marker') {
      topCells.push(
        '<td width="6" height="5" style="width:6px;height:5px;padding:0;font-size:1px;line-height:5px;background:#0F172A;border-left:1.5px solid #FFFFFF;border-right:1.5px solid #FFFFFF;border-radius:3px 3px 0 0;">&nbsp;</td>'
      );
      midCells.push(
        '<td width="6" height="14" style="width:6px;height:14px;padding:0;font-size:1px;line-height:14px;background:#0F172A;border-left:1.5px solid #FFFFFF;border-right:1.5px solid #FFFFFF;">&nbsp;</td>'
      );
      botCells.push(
        '<td width="6" height="5" style="width:6px;height:5px;padding:0;font-size:1px;line-height:5px;background:#0F172A;border-left:1.5px solid #FFFFFF;border-right:1.5px solid #FFFFFF;border-radius:0 0 3px 3px;">&nbsp;</td>'
      );
    } else {
      const w = roundPct(seg.width);
      const radius = isFirst
        ? 'border-radius:7px 0 0 7px;'
        : isLast
          ? 'border-radius:0 7px 7px 0;'
          : '';
      const borderRight = nextIsBand ? 'border-right:1px solid #FFFFFF;' : '';
      topCells.push(
        `<td height="5" style="width:${w};height:5px;padding:0;font-size:1px;line-height:5px;">&nbsp;</td>`
      );
      midCells.push(
        `<td height="14" style="width:${w};height:14px;padding:0;font-size:1px;line-height:14px;background:${seg.color};${borderRight}${radius}">&nbsp;</td>`
      );
      botCells.push(
        `<td height="5" style="width:${w};height:5px;padding:0;font-size:1px;line-height:5px;">&nbsp;</td>`
      );
    }
  });

  return `<div style="padding:6px 0 4px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;table-layout:fixed;"><tr height="5">${topCells.join('')}</tr><tr height="14">${midCells.join('')}</tr><tr height="5">${botCells.join('')}</tr></table></div>`;
}

type BadgeKind = 'ok' | 'warn' | 'high' | 'low' | 'inactive';

function getLiveBadgeStyle(kind: BadgeKind): string {
  switch (kind) {
    case 'ok':
      return 'background:#E0F2FE;color:#0369A1;border:1px solid #38BDF8;';
    case 'warn':
      return 'background:#FEF3C7;color:#92400E;border:1px solid #F59E0B;';
    case 'high':
    case 'low':
      return 'background:#FEE2E2;color:#991B1B;border:1px solid #F87171;';
    case 'inactive':
      return 'background:#F1F5F9;color:#475569;border:1px solid #CBD5E1;';
  }
}

function getLiveBadgePrefix(kind: BadgeKind): string {
  switch (kind) {
    case 'ok':
      return '✓ ';
    case 'warn':
      return '! ';
    case 'high':
      return '▲ ';
    case 'low':
      return '▼ ';
    case 'inactive':
      return '';
  }
}

interface RangeCardConfig {
  title: string;
  liveText: string;
  idealText: string;
  badgeKind: BadgeKind;
  value: number;
  bands: BandSpec[];
  note: string;
  highlightActive?: boolean;
  muted?: boolean;
}

function buildRangeCardHtml(cfg: RangeCardConfig): string {
  const cardBg = cfg.highlightActive ? '#F8FAFC' : '#FFFFFF';
  const cardBorder = cfg.highlightActive ? '#BAE6FD' : '#E2E8F0';
  const titleColor = cfg.muted ? '#64748B' : '#0F172A';
  const idealColor = cfg.muted ? '#64748B' : '#0369A1';
  const noteColor = cfg.muted ? '#64748B' : '#475569';
  const badgeStyle = getLiveBadgeStyle(cfg.muted ? 'inactive' : cfg.badgeKind);
  const badgePrefix = getLiveBadgePrefix(cfg.muted ? 'inactive' : cfg.badgeKind);

  return (
    `<div style="background:${cardBg};border:1px solid ${cardBorder};border-radius:8px;padding:12px 14px;margin-bottom:10px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-bottom:4px;"><tr>` +
    `<td style="vertical-align:top;font-size:13px;font-weight:700;color:${titleColor};padding-right:8px;">${escapeHtml(cfg.title)}</td>` +
    `<td style="vertical-align:top;text-align:right;">` +
    `<span style="display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap;margin-right:6px;margin-bottom:2px;${badgeStyle}">${badgePrefix}${escapeHtml(cfg.liveText)}</span>` +
    `<span style="display:inline-block;font-size:12px;font-weight:700;color:${idealColor};">${escapeHtml(cfg.idealText)}</span>` +
    `</td></tr></table>` +
    buildRangeBarHtml(cfg.value, cfg.bands, Boolean(cfg.muted)) +
    `<div style="font-size:12px;color:${noteColor};margin-top:6px;line-height:1.45;">${escapeHtml(cfg.note)}</div>` +
    `</div>`
  );
}

export interface SimulatedReportHtmlOptions {
  modeBadge?: 'sandbox' | 'historical' | 'none';
  timestampMs?: number | null;
}

/**
 * Generates HTML matching the exact Production ClearWater Apps Script Latest Report layout,
 * ready to be passed through sanitizeReportHtml -> stripChemistryRangesSection -> tagInactiveCardBars.
 */
export function buildSimulatedProductionReportHtml(
  report: SimulatedReportResult,
  poolName: string,
  options?: SimulatedReportHtmlOptions
): string {
  const v = report.parsedValues;
  const isSummer = report.activeSeason === 'Summer';
  const seasonLabel = isSummer ? 'Summer' : 'Winter';
  const safePoolName = escapeHtml(poolName || 'Backyard Pool');
  const headerBg = report.suspiciousTriggered ? '#991B1B' : '#0369A1';
  const modeBadge = options?.modeBadge ?? 'sandbox';
  const pumpSpeed = derivePumpSpeedInfo(
    v.flow,
    options?.timestampMs ?? null,
    report.lowFlowDetected
  );

  // Status badge(s) in header banner
  const headerBadges: string[] = [];
  if (report.suspiciousTriggered) {
    headerBadges.push(
      '<span style="display:inline-block;background:#FEE2E2;color:#991B1B;font-size:11px;font-weight:700;padding:2px 8px;border-radius:4px;white-space:nowrap;margin-right:6px;">SUSPICIOUS DATA</span>'
    );
  } else if (report.overallStatus === 'balanced') {
    headerBadges.push(
      '<span style="display:inline-block;background:#DCFCE7;color:#166534;font-size:11px;font-weight:700;padding:2px 8px;border-radius:4px;white-space:nowrap;margin-right:6px;">BALANCED</span>'
    );
  }
  if (modeBadge === 'historical') {
    headerBadges.push(
      '<span style="display:inline-block;background:#E0F2FE;color:#075985;font-size:11px;font-weight:700;padding:2px 8px;border-radius:4px;white-space:nowrap;">PAST REPORT</span>'
    );
  } else if (modeBadge === 'sandbox') {
    headerBadges.push(
      '<span style="display:inline-block;background:#DBEAFE;color:#1E40AF;font-size:11px;font-weight:700;padding:2px 8px;border-radius:4px;white-space:nowrap;">SANDBOX DRY-RUN</span>'
    );
  }

  // Suspicious Data alert box (exact production structure)
  let suspiciousBoxHtml = '';
  if (report.suspiciousTriggered) {
    const reasons: string[] = [];
    if (report.lowFlowDetected) {
      reasons.push(
        `Low or insufficient skimmer flow detected (${v.flow.toFixed(1)} ≤ 2).`
      );
    }
    if (v.ph < 6.6 || v.ph > 8.4) {
      reasons.push(`pH (${v.ph.toFixed(2)}) is outside plausible pool range (6.6–8.4).`);
    }
    if (v.fc > 12) {
      reasons.push(`Free Chlorine (${v.fc.toFixed(1)} ppm) is unusually high (>12 ppm).`);
    }
    if (reasons.length === 0) {
      reasons.push(
        'Manual Suspicious Data flag enabled in Tools & Simulator.'
      );
    }

    suspiciousBoxHtml =
      `<div style="background:#FEF2F2;border:2px solid #DC2626;color:#991B1B;border-radius:8px;padding:12px 14px;margin-bottom:14px;">` +
      `<div style="font-size:13px;font-weight:700;margin-bottom:4px;">SUSPICIOUS DATA — VERIFY BEFORE DOSING</div>` +
      `<div style="font-size:12px;margin-bottom:6px;">Double-check with a WaterGuru test or manual test kit before adding chemicals:</div>` +
      `<ul style="margin:0;padding-left:18px;font-size:12px;line-height:1.5;">` +
      reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('') +
      `</ul></div>`;
  }

  // Recommended Dosing Plan section (exact production structure so tagInactiveCardBars upgrades every card)
  const dosingHeadingHtml = `<div style="font-size:13px;font-weight:700;color:#0F172A;margin:0 0 8px;">Recommended Dosing Plan (${seasonLabel})</div>`;

  let dosingCardsHtml = '';
  if (report.steps.length === 0 && report.suspiciousTriggered) {
    dosingCardsHtml =
      `<div style="border:1px solid #FECACA;border-radius:8px;padding:12px 14px;margin-bottom:10px;background:#FEF2F2;color:#991B1B;">` +
      `<div style="font-size:14px;font-weight:700;">Dosing Held — Verify Reading Before Adding Chemicals</div>` +
      `<div style="font-size:12px;margin-top:4px;line-height:1.5;color:#7F1D1D;">${escapeHtml(report.overallSummary)}</div>` +
      `</div>`;
  } else if (report.steps.length === 0) {
    dosingCardsHtml =
      `<div style="border:1px solid #BBF7D0;border-radius:8px;padding:12px 14px;margin-bottom:10px;background:#F0FDF4;color:#166534;">` +
      `<div style="font-size:14px;font-weight:700;">✓ All Chemistry Balanced — No Chemicals Needed</div>` +
      `<div style="font-size:12px;margin-top:4px;line-height:1.5;color:#15803D;">${escapeHtml(report.overallSummary)}</div>` +
      `</div>`;
  } else {
    dosingCardsHtml = report.steps
      .map(
        (step) =>
          `<div style="border:1px solid #E2E8F0;border-radius:8px;padding:12px 14px;margin-bottom:10px;background:#FFFFFF;">` +
          `<div style="font-size:12px;color:#475569;font-weight:600;">Step ${step.stepNumber} · ${escapeHtml(step.category)} (${escapeHtml(step.reason)})</div>` +
          `<div style="font-size:15px;font-weight:700;color:#0F172A;margin-top:4px;">${escapeHtml(step.chemical)} — <span style="color:#0369A1;">${escapeHtml(step.amount)}</span></div>` +
          `<div style="font-size:13px;color:#334155;margin-top:6px;line-height:1.5;">${escapeHtml(step.instructions)}</div>` +
          `</div>`
      )
      .join('');
  }

  // Compute badge kinds for each of the 8 production chemistry range cards
  const winterFcBadge: BadgeKind =
    v.fc < 0.7 ? 'low' : v.fc < 1.2 ? 'warn' : v.fc <= 3.0 ? 'ok' : v.fc <= 4.0 ? 'warn' : 'high';
  const summerFcBadge: BadgeKind =
    v.fc < 1.5 ? 'low' : v.fc < 2.5 ? 'warn' : v.fc <= 4.5 ? 'ok' : v.fc <= 5.5 ? 'warn' : 'high';
  const phBadge: BadgeKind =
    v.ph < 7.2 ? 'low' : v.ph < 7.5 ? 'warn' : v.ph <= 7.7 ? 'ok' : 'high';
  const taBadge: BadgeKind =
    v.carbAlk < 55
      ? 'low'
      : v.carbAlk < 70
        ? 'warn'
        : v.carbAlk <= 100
          ? 'ok'
          : v.carbAlk <= 115
            ? 'warn'
            : 'high';
  const chPaused = report.coldGuardActive && v.lsi >= -0.45;
  const chBadge: BadgeKind =
    v.ch < 180 ? 'low' : v.ch < 240 ? 'warn' : v.ch <= 300 ? 'ok' : v.ch <= 360 ? 'warn' : 'high';
  const cyaPaused = report.coldGuardActive;
  const cyaBadge: BadgeKind =
    v.cya < 20 ? 'low' : v.cya < 30 ? 'warn' : v.cya <= 50 ? 'ok' : v.cya <= 65 ? 'warn' : 'high';
  const tempBadge: BadgeKind =
    v.tempF < 50
      ? 'low'
      : v.tempF < 65
        ? 'warn'
        : v.tempF < 80
          ? 'ok'
          : v.tempF <= 90
            ? 'warn'
            : 'high';
  const lsiBadge: BadgeKind =
    v.lsi < -0.6
      ? 'low'
      : v.lsi < -0.3
        ? 'warn'
        : v.lsi <= 0.3
          ? 'ok'
          : v.lsi <= 0.6
            ? 'warn'
            : 'high';

  const lsiFormatted = `${v.lsi >= 0 ? '+' : ''}${v.lsi.toFixed(2)}`;

  const cardsHtml = [
    // 1. Free Chlorine — Winter / Cool (< 65°F)
    buildRangeCardHtml({
      title: 'Free Chlorine — Winter / Cool (< 65°F)',
      liveText: isSummer
        ? `Live: ${v.fc.toFixed(1)} ppm (Winter target)`
        : `Live: ${v.fc.toFixed(1)} ppm`,
      idealText: 'Ideal: 1.2 – 3.0 ppm (Target: 1.0 – 3.0 ppm)',
      badgeKind: winterFcBadge,
      value: v.fc,
      bands: [
        { weight: 15, min: 0.0, max: 0.7, tone: 'red' },
        { weight: 10, min: 0.7, max: 1.2, tone: 'amber' },
        { weight: 45, min: 1.2, max: 3.0, tone: 'ideal' },
        { weight: 15, min: 3.0, max: 4.0, tone: 'amber' },
        { weight: 15, min: 4.0, max: 5.5, tone: 'red' },
      ],
      note: 'Winter/spring (<65°F, mostly swim-free): hold 1.0–3.0 ppm and top off to 2.5–3.0 ppm using 12.5% Hasachlor (13.4 fl oz per 1.0 ppm) when FC dips to 1.0–1.2 ppm (handle small post-spa top-offs in the 5:00–10:00 PM window).',
      highlightActive: !isSummer,
      muted: isSummer,
    }),

    // 2. Free Chlorine — Summer Peak Heat (≥ 80°F)
    buildRangeCardHtml({
      title: 'Free Chlorine — Summer Peak Heat (≥ 80°F)',
      liveText: isSummer
        ? `Live: ${v.fc.toFixed(1)} ppm`
        : `Live: ${v.fc.toFixed(1)} ppm (Summer target)`,
      idealText: 'Ideal: 2.5 – 4.5 ppm',
      badgeKind: summerFcBadge,
      value: v.fc,
      bands: [
        { weight: 20, min: 0.0, max: 1.5, tone: 'red' },
        { weight: 15, min: 1.5, max: 2.5, tone: 'amber' },
        { weight: 40, min: 2.5, max: 4.5, tone: 'ideal' },
        { weight: 10, min: 4.5, max: 5.5, tone: 'amber' },
        { weight: 15, min: 5.5, max: 7.5, tone: 'red' },
      ],
      note: 'Dose during the 5:00–10:00 PM window (+30 min Clean Mode) to prevent UV burn-off. Top off to 4.5 ppm when FC dips to ≤ 2.5 ppm.',
      highlightActive: isSummer,
      muted: !isSummer,
    }),

    // 3. pH Balance
    buildRangeCardHtml({
      title: 'pH Balance',
      liveText: `Live: ${v.ph.toFixed(2)}`,
      idealText: 'Ideal: 7.5 – 7.7 (Acceptable: 7.2 – 7.7)',
      badgeKind: phBadge,
      value: v.ph,
      bands: [
        { weight: 15, min: 6.8, max: 7.2, tone: 'red' },
        { weight: 20, min: 7.2, max: 7.5, tone: 'amber' },
        { weight: 35, min: 7.5, max: 7.7, tone: 'ideal' },
        { weight: 30, min: 7.7, max: 8.2, tone: 'red' },
      ],
      note: '50 ppm borate buffer locks pH steady. Only add pre-diluted 31.45% muriatic acid when pH reaches 7.8+ (~25 fl oz drops 7.9 → 7.5).',
    }),

    // 4. Total Alkalinity (Raw WaterGuru Reading)
    buildRangeCardHtml({
      title: 'Total Alkalinity (Raw WaterGuru Reading)',
      liveText: `Live: ${Math.round(v.ta)} ppm (Carb ${v.carbAlk})`,
      idealText: 'Raw Target: 90 – 115 ppm (Carb Alk: 70 – 100 ppm)',
      badgeKind: taBadge,
      value: v.carbAlk,
      bands: [
        { weight: 15, min: 30, max: 55, tone: 'red' },
        { weight: 15, min: 55, max: 70, tone: 'amber' },
        { weight: 40, min: 70, max: 100, tone: 'ideal' },
        { weight: 15, min: 100, max: 115, tone: 'amber' },
        { weight: 15, min: 115, max: 150, tone: 'red' },
      ],
      note: 'Subtract ~18 ppm borate alkalinity from raw WaterGuru TA to get true Carbonate Alkalinity. Only run an acid drawdown if Carb Alk > 110 ppm AND pH ≥ 7.8.',
    }),

    // 5. Calcium Hardness (CH)
    buildRangeCardHtml({
      title: 'Calcium Hardness (CH)',
      liveText: chPaused
        ? `Live: ${Math.round(v.ch)} ppm (Paused)`
        : `Live: ${Math.round(v.ch)} ppm`,
      idealText: 'Ideal: 240 – 300 ppm',
      badgeKind: chBadge,
      value: v.ch,
      bands: [
        { weight: 20, min: 100, max: 180, tone: 'red' },
        { weight: 15, min: 180, max: 240, tone: 'amber' },
        { weight: 35, min: 240, max: 300, tone: 'ideal' },
        { weight: 15, min: 300, max: 360, tone: 'amber' },
        { weight: 15, min: 360, max: 480, tone: 'red' },
      ],
      note: 'Protects Spring 2026 plaster. Below 65°F, optical CH dips (≤ 180 ppm) are paused automatically unless normal-pH LSI drops below -0.45.',
      muted: chPaused,
    }),

    // 6. Cyanuric Acid (CYA)
    buildRangeCardHtml({
      title: 'Cyanuric Acid (CYA)',
      liveText: cyaPaused
        ? `Live: ${Math.round(v.cya)} ppm (Paused)`
        : `Live: ${Math.round(v.cya)} ppm`,
      idealText: 'Winter: ~30 ppm · Summer (May+): 40 – 45 ppm',
      badgeKind: cyaBadge,
      value: v.cya,
      bands: [
        { weight: 15, min: 0, max: 20, tone: 'red' },
        { weight: 15, min: 20, max: 30, tone: 'amber' },
        { weight: 40, min: 30, max: 50, tone: 'ideal' },
        { weight: 15, min: 50, max: 65, tone: 'amber' },
        { weight: 15, min: 65, max: 90, tone: 'red' },
      ],
      note: 'Paused automatically below 65°F due to cold optical pad drift until water holds > 65°F for 3 consecutive days. Resume watching in May.',
      muted: cyaPaused,
    }),

    // 7. Water Temperature
    buildRangeCardHtml({
      title: 'Water Temperature',
      liveText: `Live: ${Math.round(v.tempF)}°F`,
      idealText: 'Cold Guard: <65°F · Summer Mode: ≥80°F',
      badgeKind: tempBadge,
      value: v.tempF,
      bands: [
        { weight: 15, min: 35, max: 50, tone: 'red' },
        { weight: 15, min: 50, max: 65, tone: 'amber' },
        { weight: 40, min: 65, max: 80, tone: 'ideal' },
        { weight: 15, min: 80, max: 90, tone: 'amber' },
        { weight: 15, min: 90, max: 105, tone: 'red' },
      ],
      note: 'Below 65°F triggers Cold-Water CYA & CH safeguards. Holding ≥80°F for 4 consecutive days switches Free Chlorine to Summer targets.',
    }),

    // 8. Langelier Saturation Index (LSI) & Borates
    buildRangeCardHtml({
      title: 'Langelier Saturation Index (LSI) & Borates',
      liveText: `Live LSI: ${lsiFormatted}`,
      idealText: `LSI: -0.30 to +0.30 · Borates: ${Math.round(v.borates)} ppm`,
      badgeKind: lsiBadge,
      value: v.lsi,
      bands: [
        { weight: 20, min: -1.2, max: -0.6, tone: 'red' },
        { weight: 15, min: -0.6, max: -0.3, tone: 'amber' },
        { weight: 30, min: -0.3, max: 0.3, tone: 'ideal' },
        { weight: 15, min: 0.3, max: 0.6, tone: 'amber' },
        { weight: 20, min: 0.6, max: 1.2, tone: 'red' },
      ],
      note: `No salt added (low TDS) — 50 ppm borates + CYA provide skin/eye comfort and pH buffering without evaporating; top off (~1.8 cups granular boric acid per 1 ppm needed) only after draining or heavy splash-out. Current TDS: ${Math.round(v.tds)} ppm · Skimmer Flow: ${v.flow.toFixed(1)}.`,
    }),
  ].join('');

  const legendBarHtml =
    `<div style="line-height:1.8;font-size:11px;color:#475569;margin-bottom:10px;padding:6px 10px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:6px;">` +
    `<span style="display:inline-block;margin-right:14px;white-space:nowrap;"><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#0284C7;vertical-align:middle;margin-right:4px;"></span><strong>Ideal</strong></span>` +
    `<span style="display:inline-block;margin-right:14px;white-space:nowrap;"><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#F59E0B;vertical-align:middle;margin-right:4px;"></span><strong>Watch / Buffer</strong></span>` +
    `<span style="display:inline-block;margin-right:14px;white-space:nowrap;"><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#DC2626;vertical-align:middle;margin-right:4px;"></span><strong>Action Needed</strong></span>` +
    `<span style="display:inline-block;margin-right:14px;white-space:nowrap;"><span style="display:inline-block;width:3px;height:11px;background:#0F172A;vertical-align:middle;margin-right:4px;"></span><strong>Current Reading</strong></span>` +
    `</div>`;

  // Cold-Water Safeguards (exact text format so tagInactiveCardBars wraps them into .cw-safeguard-card with i button)
  const coldSafeguardsHtml = report.coldGuardActive
    ? `<div style="background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;border-radius:8px;padding:10px 12px;margin-bottom:8px;font-size:12px;line-height:1.5;">COLD-WATER CYA SAFEGUARD ACTIVE: Water temperature (${Math.round(v.tempF)}°F) causes cold optical pad drift (~10-15 ppm false-low). Automatic stabilizer dosing is paused until readings hold above 65°F for 3 consecutive days.</div>` +
      `<div style="background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;border-radius:8px;padding:10px 12px;margin-bottom:8px;font-size:12px;line-height:1.5;">COLD-WATER CH SAFEGUARD ACTIVE: Water temperature (${Math.round(v.tempF)}°F) can cause optical CH variance (~30–40 ppm false-low). Automatic calcium dosing is paused while LSI (${lsiFormatted}) remains balanced above -0.45.</div>`
    : '';

  return (
    `<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:640px;margin:0 auto;color:#0F172A;">` +
    `<div style="background:${headerBg};color:#FFFFFF;padding:16px 20px;border-radius:10px 10px 0 0;">` +
    `<div class="cw-report-title-line" style="font-size:16px;font-weight:700;">ClearWater Dosing Report</div>` +
    `<div style="margin-top:6px;">${headerBadges.join('')}</div>` +
    `<div style="font-size:12px;opacity:0.9;margin-top:4px;">${safePoolName} · 13,440 gal · Uniform Depth · Ozone + UV · ${Math.round(v.borates)} ppm Borates · ${seasonLabel} Season</div>` +
    `<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.25);font-size:12px;font-weight:600;">WaterGuru: ${escapeHtml(report.generatedAtLabel)}</div>` +
    `<div style="margin-top:3px;font-size:12px;opacity:0.95;">Pump Speed: <strong>${escapeHtml(pumpSpeed.label)}</strong> (${escapeHtml(pumpSpeed.rpmEstimate)} · Skimmer Flow: ${v.flow.toFixed(1)})</div>` +
    `</div>` +
    `<div style="border:1px solid #E2E8F0;border-top:none;padding:18px 20px;border-radius:0 0 10px 10px;background:#F8FAFC;">` +
    suspiciousBoxHtml +
    dosingHeadingHtml +
    dosingCardsHtml +
    `<div style="margin:14px 0;">` +
    `<div style="font-size:13px;font-weight:700;color:#0F172A;margin:0 0 8px;">Chemistry Ranges &amp; Live Readings</div>` +
    legendBarHtml +
    cardsHtml +
    `</div>` +
    coldSafeguardsHtml +
    `</div></div>`
  );
}
