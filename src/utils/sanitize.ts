import DOMPurify from 'dompurify';
import {
  slugifyOverrideKey,
  type ContentEditKind,
  type ContentEditTarget,
} from './contentOverrides';
import { formatPoolTimestamp, parseTimestampMs } from './time';
import { getChemicalWhyItMatters, getDosingWaitGuidance } from './dosingWait';
import {
  derivePumpSpeedInfo,
  deriveWaterGuruFlowTargets,
  evaluateFlowRangeStatus,
  type FlowHistorySample,
  type FlowRangeStatus,
  type PumpSpeedInfo,
  type WaterGuruFlowTargets,
} from './pumpSpeed';

const REMOVED_REPORT_SECTION_HEADING_RE =
  /^(?:target\s*(?:&|and)\s*acceptable\s+chemistry\s+ranges|[\W_]*retest\s+waterguru\s*\(if\s+needed\)[\W_]*)$/i;

const LEGACY_POOL_GALLONS = 13000;
const TARGET_POOL_GALLONS = 13440;
const VOLUME_SCALE = TARGET_POOL_GALLONS / LEGACY_POOL_GALLONS;

export function toSafeHttpUrl(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeReportHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus'],
  });
}

export function sanitizeSheetHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel', 'open'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'header'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus'],
  });
}

const SUSPICIOUS_BAD_READING_SENTENCE_RE =
  /WaterGuru\s+may\s+have\s+reported\s+a\s+bad\s+reading\s*\(e\.g\.,\s*due\s+to\s+low\s+flow\)\.\s*/gi;
const UNIFORM_DEPTH_CARD_RE = /^UNIFORM-DEPTH\s+APPLICATION\s*:/i;
const DUPLICATE_SUSPICIOUS_READING_CARD_RE =
  /^SUSPICIOUS\s+READING\s*[—–-]\s*VERIFY\s+BEFORE\s+DOSING\s*:/i;

export function stripChemistryRangesSection(sanitizedHtml: string): string {
  if (typeof DOMParser === 'undefined') {
    return sanitizedHtml;
  }
  const doc = new DOMParser().parseFromString(sanitizedHtml, 'text/html');
  const candidates = Array.from(doc.body.querySelectorAll('div, h1, h2, h3, h4, section'));

  for (const el of candidates) {
    if (!doc.body.contains(el)) continue;
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
    if (REMOVED_REPORT_SECTION_HEADING_RE.test(text)) {
      const parent = el.parentElement;
      if (parent && parent !== doc.body && parent.firstElementChild === el) {
        parent.remove();
      } else {
        el.remove();
      }
      continue;
    }

    if (
      !el.querySelector('div, table, ul, ol') &&
      (UNIFORM_DEPTH_CARD_RE.test(text) || DUPLICATE_SUSPICIOUS_READING_CARD_RE.test(text))
    ) {
      el.remove();
      continue;
    }

    if (el.children.length === 0 && SUSPICIOUS_BAD_READING_SENTENCE_RE.test(el.textContent || '')) {
      SUSPICIOUS_BAD_READING_SENTENCE_RE.lastIndex = 0;
      const updated = (el.textContent || '').replace(SUSPICIOUS_BAD_READING_SENTENCE_RE, '').trim();
      if (updated) {
        el.textContent = updated;
      } else {
        el.remove();
      }
    }
  }

  return doc.body.innerHTML;
}

/**
 * Scales volume-dependent dosing calculations from 13,000 gal to 13,440 gal
 * when the upstream Apps Script report is still generated for 13,000 gal.
 * Automatically becomes a no-op once Apps Script outputs 13,440 gal directly.
 */
export function scaleReportTo13440Gallons(html: string): string {
  if (!/\b13,000\s*(?:gal|gallons?)\b/i.test(html)) {
    return html;
  }

  let out = html.replace(/\b13,000(\s*(?:gal|gallons?))\b/gi, '13,440$1');

  // Scale liquid dosing tuples: "25 fl oz (3.1 cups / 732 mL)"
  out = out.replace(
    /(\d+(?:\.\d+)?)\s*fl\s*oz\s*\(\s*(\d+(?:\.\d+)?)\s*cups?\s*\/\s*(\d+(?:\.\d+)?)\s*mL\s*\)/gi,
    (_match, _flOz, _cups, mlStr) => {
      const scaledMl = Math.round(parseFloat(mlStr) * VOLUME_SCALE);
      const scaledFlOz = Math.round(scaledMl / 29.5735);
      const scaledCups = (scaledMl / 236.588).toFixed(1);
      const cupUnit = Number(scaledCups) === 1 ? 'cup' : 'cups';
      return `${scaledFlOz} fl oz (${scaledCups} ${cupUnit} / ${scaledMl} mL)`;
    }
  );

  // Scale dry weight dosing tuples: "2.5 lb (40 oz / 1134 g)"
  out = out.replace(
    /(\d+(?:\.\d+)?)\s*lbs?\s*\(\s*(\d+(?:\.\d+)?)\s*oz\s*\/\s*(\d+(?:\.\d+)?)\s*g\s*\)/gi,
    (_match, _lb, _oz, gStr) => {
      const scaledG = Math.round(parseFloat(gStr) * VOLUME_SCALE);
      const scaledOz = (scaledG / 28.3495).toFixed(1);
      const scaledLb = (scaledG / 453.592).toFixed(2).replace(/\.?0+$/, '');
      return `${scaledLb} lb (${scaledOz} oz / ${scaledG} g)`;
    }
  );

  // Scale chlorine rate guidance: "(13 fl oz per 1.0 ppm)"
  out = out.replace(
    /\((\d+(?:\.\d+)?)\s*fl\s*oz\s+per\s+1\.0\s*ppm\)/gi,
    (_match, flOzStr) => {
      const scaled = (parseFloat(flOzStr) * VOLUME_SCALE).toFixed(1);
      return `(${scaled} fl oz per 1.0 ppm)`;
    }
  );

  // Scale acid drop guidance: "(~24 fl oz drops 7.9 → 7.5)"
  out = out.replace(
    /\(~(\d+(?:\.\d+)?)\s*fl\s*oz\s+drops/gi,
    (_match, flOzStr) => {
      const scaled = Math.round(parseFloat(flOzStr) * VOLUME_SCALE);
      return `(~${scaled} fl oz drops`;
    }
  );

  // Scale borate top-off guidance: "(~1.7 cups granular boric acid per 1 ppm needed)"
  out = out.replace(
    /\(~(\d+(?:\.\d+)?)\s*cups?\s+granular\s+boric\s+acid\s+per\s+1\s*ppm/gi,
    (_match, cupsStr) => {
      const scaled = (parseFloat(cupsStr) * VOLUME_SCALE).toFixed(1);
      return `(~${scaled} cups granular boric acid per 1 ppm`;
    }
  );

  return out;
}

const CHEMISTRY_RANGES_HEADING_RE = /^chemistry\s+ranges\s*(?:&|and)\s*live\s+readings$/i;
const PAUSED_BADGE_RE = /\(\s*paused\b[^)]*\)|\bpaused\b/i;
const OUT_OF_SEASON_BADGE_RE =
  /\(\s*(?:summer|winter|cool|off-?season|out\s+of\s+season|inactive)\s*(?:target|mode|season)?\s*\)/i;
const MUTED_TITLE_COLOR_RE = /color\s*:\s*(?:#64748b|rgb\(\s*100\s*,\s*116\s*,\s*139\s*\))/i;
const MUTED_BAR_COLOR_RE = /#94a3b8|rgb\(\s*148\s*,\s*163\s*,\s*184\s*\)/i;
const ACTIVE_BAR_COLOR_RE =
  /#0284c7|#f59e0b|#dc2626|rgb\(\s*2\s*,\s*132\s*,\s*199\s*\)|rgb\(\s*245\s*,\s*158\s*,\s*11\s*\)|rgb\(\s*220\s*,\s*38\s*,\s*38\s*\)/i;

function isBarElement(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  const strippedText = (el.textContent || '').replace(/[\s\u00a0\u200b▼▲|]+/g, '');
  if (tag === 'TABLE') {
    return strippedText.length === 0;
  }
  if (tag === 'DIV') {
    return el.querySelector('table') !== null && strippedText.length === 0;
  }
  return false;
}

function isOutOfSeasonOrPausedCard(headerEl: Element, barEls: Element[]): boolean {
  const headerText = (headerEl.textContent || '').replace(/\s+/g, ' ').trim();

  // Check explicit paused badge or label in the card header
  const badgeSpans = Array.from(headerEl.querySelectorAll('span'));
  const hasPausedBadge =
    /\(\s*paused\b[^)]*\)/i.test(headerText) ||
    badgeSpans.some((span) => PAUSED_BADGE_RE.test((span.textContent || '').trim()));
  if (hasPausedBadge) {
    return true;
  }

  // Check explicit out-of-season target badge (e.g. "(Summer target)", "(Winter target)")
  if (OUT_OF_SEASON_BADGE_RE.test(headerText)) {
    return true;
  }

  // Check muted slate card title color used for inactive seasonal cards
  const firstCell = headerEl.querySelector('td');
  const firstCellStyle = firstCell?.getAttribute('style') || '';
  if (MUTED_TITLE_COLOR_RE.test(firstCellStyle)) {
    return true;
  }

  // Fallback: grayed-out range bar without active band colors
  const combinedBarHtml = barEls.map((el) => el.outerHTML).join('');
  if (MUTED_BAR_COLOR_RE.test(combinedBarHtml) && !ACTIVE_BAR_COLOR_RE.test(combinedBarHtml)) {
    return true;
  }

  return false;
}

export interface ReportTagOptions {
  latestTempF?: number | null;
  consecutiveSummerDays?: number | null;
  latestFlow?: number | null;
  readingTimestampMs?: number | null;
  lowFlow?: boolean | null;
  flowHistoryPoints?: ReadonlyArray<FlowHistorySample> | null;
  hiddenLogRowKeys?: ReadonlyArray<string> | null;
  contentOverrides?: Record<string, string>;
}

interface FlowBandSpec {
  weight: number;
  min: number;
  max: number;
  tone: 'red' | 'amber' | 'ideal';
}

const FLOW_BAND_COLORS: Record<FlowBandSpec['tone'], string> = {
  red: '#DC2626',
  amber: '#F59E0B',
  ideal: '#0284C7',
};

function getFlowBadgeAppearance(status: FlowRangeStatus): { style: string; prefix: string } {
  switch (status) {
    case 'ok':
      return {
        style: 'background:#E0F2FE;color:#0369A1;border:1px solid #38BDF8;',
        prefix: '✓ ',
      };
    case 'warn':
      return {
        style: 'background:#FEF3C7;color:#92400E;border:1px solid #F59E0B;',
        prefix: '! ',
      };
    case 'high':
      return {
        style: 'background:#FEE2E2;color:#991B1B;border:1px solid #F87171;',
        prefix: '▲ ',
      };
    case 'low':
      return {
        style: 'background:#FEE2E2;color:#991B1B;border:1px solid #F87171;',
        prefix: '▼ ',
      };
    case 'unknown':
    default:
      return {
        style: 'background:#F1F5F9;color:#475569;border:1px solid #CBD5E1;',
        prefix: '',
      };
  }
}

function buildFlowRangeBarElement(
  doc: Document,
  value: number | null,
  targets: WaterGuruFlowTargets
): HTMLDivElement {
  const bands: FlowBandSpec[] = [
    { weight: 16, min: 0, max: targets.lowCutoff, tone: 'red' },
    { weight: 16, min: targets.lowCutoff, max: targets.min, tone: 'amber' },
    { weight: 36, min: targets.min, max: targets.max, tone: 'ideal' },
    { weight: 16, min: targets.max, max: targets.watchHigh, tone: 'amber' },
    { weight: 16, min: targets.watchHigh, max: targets.scaleMax, tone: 'red' },
  ];

  const hasValue = typeof value === 'number' && Number.isFinite(value);
  let markerPct: number | null = null;
  if (hasValue) {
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
    markerPct = Math.max(2, Math.min(98, markerPct ?? 50));
  }

  type Segment = { kind: 'band'; width: number; color: string } | { kind: 'marker' };
  const segments: Segment[] = [];
  let cursor = 0;
  let markerInserted = false;
  const scaleFactor = markerPct !== null ? 0.99 : 1;

  for (const band of bands) {
    const start = cursor;
    const end = cursor + band.weight;
    const color = FLOW_BAND_COLORS[band.tone];

    if (markerPct !== null && !markerInserted && markerPct >= start && markerPct <= end) {
      const leftW = (markerPct - start) * scaleFactor;
      const rightW = (end - markerPct) * scaleFactor;
      if (leftW >= 0.4) {
        segments.push({ kind: 'band', width: leftW, color });
      }
      segments.push({ kind: 'marker' });
      if (rightW >= 0.4) {
        segments.push({ kind: 'band', width: rightW, color });
      }
      markerInserted = true;
    } else {
      segments.push({ kind: 'band', width: band.weight * scaleFactor, color });
    }
    cursor = end;
  }

  if (markerPct !== null && !markerInserted) {
    segments.push({ kind: 'marker' });
  }

  const wrap = doc.createElement('div');
  wrap.setAttribute('style', 'padding:6px 0 4px;');

  const table = doc.createElement('table');
  table.setAttribute('role', 'presentation');
  table.setAttribute('width', '100%');
  table.setAttribute('cellspacing', '0');
  table.setAttribute('cellpadding', '0');
  table.setAttribute('border', '0');
  table.setAttribute('style', 'border-collapse:collapse;table-layout:fixed;');

  const tbody = doc.createElement('tbody');
  const topRow = doc.createElement('tr');
  topRow.setAttribute('height', '5');
  const midRow = doc.createElement('tr');
  midRow.setAttribute('height', '14');
  const botRow = doc.createElement('tr');
  botRow.setAttribute('height', '5');

  const lastIdx = segments.length - 1;
  segments.forEach((seg, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === lastIdx;
    const nextIsBand = idx < lastIdx && segments[idx + 1].kind === 'band';

    const tdTop = doc.createElement('td');
    const tdMid = doc.createElement('td');
    const tdBot = doc.createElement('td');
    tdTop.textContent = '\u00a0';
    tdMid.textContent = '\u00a0';
    tdBot.textContent = '\u00a0';

    if (seg.kind === 'marker') {
      tdTop.setAttribute('width', '6');
      tdTop.setAttribute('height', '5');
      tdTop.setAttribute(
        'style',
        'width:6px;height:5px;padding:0;font-size:1px;line-height:5px;background:#0F172A;border-left:1.5px solid #FFFFFF;border-right:1.5px solid #FFFFFF;border-radius:3px 3px 0 0;'
      );
      tdMid.setAttribute('width', '6');
      tdMid.setAttribute('height', '14');
      tdMid.setAttribute(
        'style',
        'width:6px;height:14px;padding:0;font-size:1px;line-height:14px;background:#0F172A;border-left:1.5px solid #FFFFFF;border-right:1.5px solid #FFFFFF;'
      );
      tdBot.setAttribute('width', '6');
      tdBot.setAttribute('height', '5');
      tdBot.setAttribute(
        'style',
        'width:6px;height:5px;padding:0;font-size:1px;line-height:5px;background:#0F172A;border-left:1.5px solid #FFFFFF;border-right:1.5px solid #FFFFFF;border-radius:0 0 3px 3px;'
      );
    } else {
      const w = `${Math.max(0.5, Math.round(seg.width * 100) / 100)}%`;
      const radius = isFirst
        ? 'border-radius:7px 0 0 7px;'
        : isLast
          ? 'border-radius:0 7px 7px 0;'
          : '';
      const borderRight = nextIsBand ? 'border-right:1px solid #FFFFFF;' : '';
      tdTop.setAttribute('height', '5');
      tdTop.setAttribute('style', `width:${w};height:5px;padding:0;font-size:1px;line-height:5px;`);
      tdMid.setAttribute('height', '14');
      tdMid.setAttribute(
        'style',
        `width:${w};height:14px;padding:0;font-size:1px;line-height:14px;background:${seg.color};${borderRight}${radius}`
      );
      tdBot.setAttribute('height', '5');
      tdBot.setAttribute('style', `width:${w};height:5px;padding:0;font-size:1px;line-height:5px;`);
    }

    topRow.appendChild(tdTop);
    midRow.appendChild(tdMid);
    botRow.appendChild(tdBot);
  });

  tbody.appendChild(topRow);
  tbody.appendChild(midRow);
  tbody.appendChild(botRow);
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

function buildPumpFlowRangeCardElement(
  doc: Document,
  pumpSpeed: PumpSpeedInfo,
  flow: number | null,
  lowFlow: boolean | null,
  targets: WaterGuruFlowTargets
): HTMLDivElement {
  const status = evaluateFlowRangeStatus(flow, lowFlow, targets);
  const badge = getFlowBadgeAppearance(status);
  const hasFlow = typeof flow === 'number' && Number.isFinite(flow);

  const card = doc.createElement('div');
  card.className = 'cw-flow-range-card';
  card.setAttribute(
    'style',
    'background:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;padding:12px 14px;margin-bottom:10px;'
  );

  const headerTable = doc.createElement('table');
  headerTable.setAttribute('role', 'presentation');
  headerTable.setAttribute('width', '100%');
  headerTable.setAttribute('cellpadding', '0');
  headerTable.setAttribute('cellspacing', '0');
  headerTable.setAttribute('border', '0');
  headerTable.setAttribute('style', 'border-collapse:collapse;margin-bottom:4px;');

  const headerTbody = doc.createElement('tbody');
  const headerTr = doc.createElement('tr');

  const titleTd = doc.createElement('td');
  titleTd.setAttribute(
    'style',
    'vertical-align:top;font-size:13px;font-weight:700;color:#0F172A;padding-right:8px;'
  );
  titleTd.textContent = 'Pump Speed & Skimmer Flow';

  const rightTd = doc.createElement('td');
  rightTd.setAttribute('style', 'vertical-align:top;text-align:right;');

  const liveSpan = doc.createElement('span');
  liveSpan.setAttribute(
    'style',
    `display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;margin-right:6px;margin-bottom:2px;${badge.style}`
  );
  liveSpan.appendChild(
    doc.createTextNode(`${hasFlow ? badge.prefix : ''}Live: ${pumpSpeed.shortLabel}`)
  );
  if (pumpSpeed.mode !== 'unknown') {
    const rpmSmall = doc.createElement('small');
    rpmSmall.className = 'cw-flow-rpm-est';
    rpmSmall.setAttribute('style', 'font-size:0.74em;font-weight:600;opacity:0.8;margin-left:4px;');
    rpmSmall.textContent = `(${pumpSpeed.rpmEstimate})`;
    liveSpan.appendChild(rpmSmall);
  }
  liveSpan.appendChild(
    doc.createTextNode(hasFlow ? ` · Flow ${flow.toFixed(1)} GPM` : ' · Flow —')
  );

  const idealSpan = doc.createElement('span');
  idealSpan.setAttribute('style', 'display:inline-block;font-size:12px;font-weight:700;color:#0369A1;');
  idealSpan.textContent = targets.isAutoAdjusted
    ? `Target: ${targets.min.toFixed(1)} – ${targets.max.toFixed(1)} GPM (WaterGuru Min–Max · Auto)`
    : `Target: ${targets.min.toFixed(1)} – ${targets.max.toFixed(1)} GPM (WaterGuru Min–Max)`;

  rightTd.appendChild(liveSpan);
  rightTd.appendChild(idealSpan);
  headerTr.appendChild(titleTd);
  headerTr.appendChild(rightTd);
  headerTbody.appendChild(headerTr);
  headerTable.appendChild(headerTbody);

  const barEl = buildFlowRangeBarElement(doc, hasFlow ? flow : null, targets);

  const noteEl = doc.createElement('div');
  noteEl.setAttribute('style', 'font-size:12px;color:#475569;margin-top:6px;line-height:1.45;');
  const calibrationText = targets.isAutoAdjusted
    ? `WaterGuru recommends ~20–25 GPM during the daily measurement window (Action Needed Low Flow ≤ ${targets.lowCutoff.toFixed(0)} GPM; 15 GPM min floor). Ideal target (${targets.min.toFixed(1)}–${targets.max.toFixed(1)} GPM) auto-adjusted from ${targets.sampleCount} accurate WaterGuru log tests${
        targets.observedMin !== null && targets.observedMax !== null
          ? ` (observed ${targets.observedMin.toFixed(1)}–${targets.observedMax.toFixed(1)} GPM)`
          : ''
      }; hidden, low-flow (≤ ${targets.lowCutoff.toFixed(0)} GPM), and suspicious tests are ignored.`
    : `WaterGuru recommends ~20–25 GPM during the daily measurement window (Ideal ${targets.baselineMin.toFixed(1)}–${targets.baselineMax.toFixed(1)} GPM; Action Needed Low Flow ≤ ${targets.lowCutoff.toFixed(0)} GPM). Automatically calibrates once 3+ accurate non-hidden WaterGuru log tests are recorded.`;
  noteEl.textContent = `Current Pump: ${pumpSpeed.label} (${pumpSpeed.rpmEstimate}). ${calibrationText} ${pumpSpeed.detail}`;

  card.appendChild(headerTable);
  card.appendChild(barEl);
  card.appendChild(noteEl);
  return card;
}

export function readEditTargetFromPencil(btn: HTMLButtonElement): ContentEditTarget | null {
  const key = btn.getAttribute('data-edit-key') || '';
  if (!key) return null;
  const label = btn.getAttribute('data-edit-label') || 'Report Note';
  const rawKind = btn.getAttribute('data-edit-kind');
  const kind: ContentEditKind =
    rawKind === 'instructions' || rawKind === 'info' ? rawKind : 'why';
  const defaultValue = btn.getAttribute('data-edit-default') || '';
  const container = btn.parentElement;
  const textNode = container?.querySelector('.cw-editable-text');
  const currentValue = (textNode?.textContent || defaultValue).trim();
  return {
    key,
    label,
    kind,
    currentValue,
    defaultValue,
  };
}

/**
 * Tags chemistry range cards, legend mount slot, More info toggles, dosing instructions,
 * safeguard cards, and the active Season card inside the sanitized Latest Report HTML.
 */
export function tagInactiveCardBars(
  sanitizedHtml: string,
  options?: ReportTagOptions
): string {
  if (typeof DOMParser === 'undefined' || !sanitizedHtml) {
    return sanitizedHtml;
  }

  const doc = new DOMParser().parseFromString(sanitizedHtml, 'text/html');
  const allNodes = Array.from(doc.body.querySelectorAll('div, h1, h2, h3, h4, section'));

  // Tag the Dosing Report header title line so it can be right-justified on the report page
  const reportRoot = doc.body.firstElementChild;
  const reportHeader = reportRoot?.firstElementChild ?? null;
  if (reportHeader) {
    const headerTitleCandidate =
      Array.from(reportHeader.querySelectorAll('div, h1, h2, h3, h4, p, td, th')).find((el) => {
        if (el.children.length > 1) return false;
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        return /ClearWater\s+Dosing\s+Report/i.test(text);
      }) ?? reportHeader.firstElementChild;
    if (headerTitleCandidate) {
      headerTitleCandidate.classList.add('cw-report-title-line');
    }
  }

  // Normalize any "WaterGuru Cloud: <timestamp>" header line into explicit Las Vegas PT (PST/PDT)
  // so Chrome and Safari always display identical Pacific timestamps.
  let parsedReportTimestampMs: number | null = null;
  for (const el of allNodes) {
    if (el.children.length > 0) continue;
    const raw = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const wgMatch = raw.match(/^(WaterGuru(?:\s+Cloud)?\s*:\s*)(.+)$/i);
    if (!wgMatch) continue;
    const parsedMs = parseTimestampMs(wgMatch[2]);
    if (parsedMs !== null) {
      if (parsedReportTimestampMs === null) {
        parsedReportTimestampMs = parsedMs;
      }
      if (/^WaterGuru\s+Cloud\s*:/i.test(wgMatch[1])) {
        el.textContent = `${wgMatch[1]}${formatPoolTimestamp(parsedMs, wgMatch[2])}`;
      }
    }
  }

  const fullTextForFlow = (doc.body.textContent || '').replace(/\s+/g, ' ');
  const flowTextMatch = fullTextForFlow.match(/Skimmer\s+Flow\s*:\s*(\d+(?:\.\d+)?)/i);
  const parsedReportFlow =
    flowTextMatch && Number.isFinite(Number.parseFloat(flowTextMatch[1]))
      ? Number.parseFloat(flowTextMatch[1])
      : null;

  const effectiveFlow =
    typeof options?.latestFlow === 'number' && Number.isFinite(options.latestFlow)
      ? options.latestFlow
      : parsedReportFlow;
  const effectiveTsMs =
    typeof options?.readingTimestampMs === 'number' && Number.isFinite(options.readingTimestampMs)
      ? options.readingTimestampMs
      : parsedReportTimestampMs;
  const pumpSpeed = derivePumpSpeedInfo(effectiveFlow, effectiveTsMs, options?.lowFlow ?? null);

  const headingEl = allNodes.find((el) => {
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
    return CHEMISTRY_RANGES_HEADING_RE.test(text);
  });

  const createExpandToggleIconButton = (
    className: string,
    label: string
  ): HTMLButtonElement => {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);

    const svgNS = 'http://www.w3.org/2000/svg';
    const makeIcon = (iconClass: string, paths: string[]) => {
      const svg = doc.createElementNS(svgNS, 'svg');
      svg.setAttribute('class', iconClass);
      svg.setAttribute('width', '14');
      svg.setAttribute('height', '14');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2.2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      for (const d of paths) {
        const p = doc.createElementNS(svgNS, 'path');
        p.setAttribute('d', d);
        svg.appendChild(p);
      }
      return svg;
    };

    btn.appendChild(
      makeIcon('cw-toggle-icon-expand', [
        'M15 3h6v6',
        'M9 21H3v-6',
        'M21 3l-7 7',
        'M3 21l7-7',
      ])
    );
    btn.appendChild(
      makeIcon('cw-toggle-icon-shrink', [
        'M4 14h6v6',
        'M20 10h-6V4',
        'M14 10l7-7',
        'M3 21l7-7',
      ])
    );
    return btn;
  };

  if (headingEl && !headingEl.classList.contains('cw-chem-ranges-heading')) {
    headingEl.classList.add('cw-chem-ranges-heading');
    if (!headingEl.querySelector('.cw-chem-expand-btn')) {
      headingEl.appendChild(
        createExpandToggleIconButton(
          'cw-chem-expand-btn cw-section-expand-icon-btn',
          'Expand Chemistry Ranges'
        )
      );
    }
  }

  // Insert mixing-window banner slot and Mark All Complete header slot around "Recommended Dosing Plan"
  const dosingPlanHeading = allNodes.find((el) => {
    if (el.children.length > 0) return false;
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
    return /^Recommended\s+Dosing\s+Plan\b/i.test(text);
  });

  let mixingSlotEl: HTMLElement | null = doc.body.querySelector('#cw-mixing-window-slot');

  if (dosingPlanHeading && dosingPlanHeading.parentNode) {
    if (!mixingSlotEl) {
      mixingSlotEl = doc.createElement('div');
      mixingSlotEl.id = 'cw-mixing-window-slot';
      dosingPlanHeading.parentNode.insertBefore(mixingSlotEl, dosingPlanHeading);
    }

    if (!doc.body.querySelector('.cw-dosing-plan-header')) {
      const headerRow = doc.createElement('div');
      headerRow.className = 'cw-dosing-plan-header';

      const titleSpan = doc.createElement('span');
      titleSpan.className = 'cw-dosing-plan-title';
      titleSpan.textContent = (dosingPlanHeading.textContent || '').trim();
      headerRow.appendChild(titleSpan);

      dosingPlanHeading.parentNode.insertBefore(headerRow, dosingPlanHeading);
      dosingPlanHeading.remove();
    }
  } else if (!mixingSlotEl) {
    mixingSlotEl = doc.createElement('div');
    mixingSlotEl.id = 'cw-mixing-window-slot';
    doc.body.insertBefore(mixingSlotEl, doc.body.firstChild);
  }

  const searchRoot =
    headingEl?.parentElement && headingEl.parentElement !== doc.body
      ? headingEl.parentElement
      : doc.body;

  const candidateCards = Array.from(searchRoot.children).filter(
    (child) => child.tagName.toUpperCase() === 'DIV' && child.children.length >= 2
  );

  // Locate the chemistry legend bar ("Ideal / Watch / Buffer / Action Needed / Current Reading")
  // and append a mount slot right after "Current Reading" for the React toggle button portal.
  const legendBar = candidateCards.find((el) => {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    return /ideal/i.test(text) && /current\s+reading/i.test(text) && !el.querySelector('table');
  });

  if (legendBar && !legendBar.querySelector('#cw-legend-toggle-slot')) {
    legendBar.classList.add('cw-legend-bar');
    const slot = doc.createElement('span');
    slot.id = 'cw-legend-toggle-slot';
    slot.className = 'cw-legend-toggle-slot';
    legendBar.appendChild(slot);
  }

  // Insert the Pump Speed & Skimmer Flow card directly above the first Free Chlorine card
  // inside Chemistry Ranges & Live Readings using the same card format and auto-adjusted targets.
  if (headingEl && !searchRoot.querySelector('.cw-flow-range-card')) {
    const firstChemCard =
      candidateCards.find((card) => {
        const ch = Array.from(card.children);
        const header = ch[0];
        if (!header) return false;
        const hasBar = ch.slice(1).some((child) => isBarElement(child));
        return hasBar && /Free\s+Chlorine/i.test((header.textContent || '').replace(/\s+/g, ' '));
      }) ??
      candidateCards.find((card) => Array.from(card.children).slice(1).some((child) => isBarElement(child))) ??
      null;

    if (firstChemCard && firstChemCard.parentNode) {
      const flowTargets = deriveWaterGuruFlowTargets(
        options?.flowHistoryPoints,
        options?.hiddenLogRowKeys
      );
      const flowCard = buildPumpFlowRangeCardElement(
        doc,
        pumpSpeed,
        effectiveFlow,
        options?.lowFlow ?? null,
        flowTargets
      );
      firstChemCard.parentNode.insertBefore(flowCard, firstChemCard);
      const insertIdx = candidateCards.indexOf(firstChemCard);
      if (insertIdx >= 0) {
        candidateCards.splice(insertIdx, 0, flowCard);
      } else {
        candidateCards.unshift(flowCard);
      }
    }
  }

  let reportTempF: number | null = null;

  for (const card of candidateCards) {
    const children = Array.from(card.children);
    const headerEl = children[0];
    if (!headerEl) continue;

    const barEls = children.slice(1).filter((child) => isBarElement(child));
    if (barEls.length === 0) continue;

    card.classList.add('cw-chem-card');

    if (isOutOfSeasonOrPausedCard(headerEl, barEls)) {
      card.classList.add('cw-inactive-card');
    }

    const titleCell = headerEl.querySelector('td') ?? headerEl;
    for (const node of Array.from(titleCell.childNodes)) {
      if (node.nodeType === 3 && node.nodeValue) {
        node.nodeValue = node.nodeValue
          .replace(
            /Free\s+Chlorine\s*[—–-]?\s*Winter(?:\s*\/\s*Cool)?\s*\(\s*(<\s*65°F)\s*\)/gi,
            'Free Chlorine Winter $1'
          )
          .replace(/Free\s+Chlorine\s*[—–-]\s*Winter(?:\s*\/\s*Cool)?/gi, 'Free Chlorine Winter')
          .replace(
            /Free\s+Chlorine\s*[—–-]?\s*Summer(?:\s+Peak\s+Heat)?\s*\(\s*(≥\s*80°F)\s*\)/gi,
            'Free Chlorine Summer $1'
          )
          .replace(/Free\s+Chlorine\s*[—–-]\s*Summer(?:\s+Peak\s+Heat)?/gi, 'Free Chlorine Summer')
          .replace(
            /Total\s+Alkalinity\s*\(\s*(?:Raw\s+)?WaterGuru\s+Reading\s*\)/gi,
            'Total Alkalinity (WaterGuru Raw)'
          );
      }
    }

    const titleText = (titleCell.textContent || '').replace(/\s+/g, ' ').trim();
    const headerSpans = Array.from(headerEl.querySelectorAll('span'));
    let liveSpan: HTMLSpanElement | null = null;
    let idealSpan: HTMLSpanElement | null = null;

    for (const span of headerSpans) {
      const spanText = (span.textContent || '').replace(/\s+/g, ' ').trim();
      if (/\bLive\b/i.test(spanText)) {
        span.classList.add('cw-live-reading');
        liveSpan = span;
        if (/water\s+temperature/i.test(titleText)) {
          const tempMatch = spanText.match(/(-?\d+(?:\.\d+)?)\s*°\s*F/i);
          if (tempMatch) {
            reportTempF = Math.round(Number(tempMatch[1]));
          }
        }
      } else if (spanText.length > 0) {
        span.classList.add('cw-ideal-target');
        idealSpan = span;
      }
    }

    const noteEls = children
      .slice(1)
      .filter((child) => !barEls.includes(child) && (child.textContent || '').trim().length > 0);

    if (idealSpan && /pH\s+Balance/i.test(titleText)) {
      const idealText = (idealSpan.textContent || '').replace(/\bAcceptable\b/gi, 'Target');
      idealSpan.textContent = idealText;
    }

    if (liveSpan && idealSpan) {
      const liveText = (liveSpan.textContent || '').replace(/\s+/g, ' ').trim();
      const targetTagMatch = liveText.match(/\s*\(\s*(Summer|Winter)\s+target\s*\)/i);
      if (targetTagMatch) {
        const seasonWord = targetTagMatch[1].toLowerCase();
        const combinedNoteText = noteEls
          .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
          .join(' ');
        const topOffMatch = combinedNoteText.match(/Top\s+off\s+to\s+([\d.]+(?:\s*[–-]\s*[\d.]+)?\s*ppm)/i);
        const targetDose = topOffMatch
          ? topOffMatch[1].replace(/\s*([–-])\s*/g, '$1')
          : seasonWord === 'summer'
            ? '4.5 ppm'
            : '2.5–3.0 ppm';
        const formattedTag = `(${targetDose} Target)`;

        liveSpan.textContent = liveText.replace(targetTagMatch[0], '').trim();
        const idealText = (idealSpan.textContent || '').replace(/\s+/g, ' ').trim();
        if (!idealText.toLowerCase().includes(formattedTag.toLowerCase())) {
          idealSpan.textContent = `${idealText} ${formattedTag}`;
        }
      }
    }

    if (noteEls.length > 0) {
      for (const noteEl of noteEls) {
        noteEl.classList.add('cw-card-note');
      }

      const primaryBarEl = barEls[0];
      if (primaryBarEl && !card.querySelector('.cw-card-info-btn')) {
        let barRowEl: Element;
        if (primaryBarEl.tagName.toUpperCase() === 'DIV') {
          barRowEl = primaryBarEl;
          barRowEl.classList.add('cw-card-bar-row');
          const track = doc.createElement('div');
          track.className = 'cw-card-bar-track';
          while (barRowEl.firstChild) {
            track.appendChild(barRowEl.firstChild);
          }
          barRowEl.appendChild(track);
        } else {
          barRowEl = doc.createElement('div');
          barRowEl.className = 'cw-card-bar-row';
          const track = doc.createElement('div');
          track.className = 'cw-card-bar-track';
          primaryBarEl.parentNode?.insertBefore(barRowEl, primaryBarEl);
          track.appendChild(primaryBarEl);
          barRowEl.appendChild(track);
        }

        const infoBtn = doc.createElement('button');
        infoBtn.type = 'button';
        infoBtn.className = 'cw-card-info-btn';
        infoBtn.setAttribute('aria-expanded', 'false');
        infoBtn.setAttribute('aria-label', 'More info');
        infoBtn.setAttribute('title', 'More info');
        infoBtn.textContent = 'i';
        barRowEl.appendChild(infoBtn);
      }
    }
  }

  // Group Chemistry Ranges cards inside a wrapper so Dosing Timer mode can shrink them into a compact summary grid
  const taggedChemCards = Array.from(searchRoot.children).filter((child) =>
    child.classList.contains('cw-chem-card')
  );
  if (taggedChemCards.length > 0 && !searchRoot.querySelector(':scope > .cw-chem-cards-group')) {
    const chemGroup = doc.createElement('div');
    chemGroup.className = 'cw-chem-cards-group';
    const firstChemEl = taggedChemCards[0];
    if (firstChemEl.parentNode) {
      firstChemEl.parentNode.insertBefore(chemGroup, firstChemEl);
      for (const cardEl of taggedChemCards) {
        chemGroup.appendChild(cardEl);
      }
    }
  }

  // Tag dosing step cards (Step 1, Step 2, ...), mount completion slots, and tuck instructions
  const STEP_HEADER_RE = /^Step\s+(\d+)\s*[·•-]\s*(.*)$/i;
  const allDivs = Array.from(doc.body.querySelectorAll('div'));
  for (const div of allDivs) {
    if (div.children.length < 2 || div.querySelector('table')) continue;
    const stepHeader = div.children[0];
    const stepHeaderText = (stepHeader.textContent || '').replace(/\s+/g, ' ').trim();
    const stepMatch = stepHeaderText.match(STEP_HEADER_RE);
    if (!stepMatch) continue;

    const stepNumber = parseInt(stepMatch[1], 10);
    if (!Number.isFinite(stepNumber) || stepNumber <= 0) continue;

    const instructionEls = Array.from(div.children)
      .slice(2)
      .filter((child) => (child.textContent || '').trim().length > 0);

    div.classList.add('cw-dosing-card');

    const appendInlineInfoTrigger = (
      container: Element,
      text: string,
      ariaLabel: string
    ) => {
      const trimmed = text.trim();
      const lastSpaceIdx = trimmed.lastIndexOf(' ');
      const leading = lastSpaceIdx >= 0 ? trimmed.slice(0, lastSpaceIdx + 1) : '';
      const lastToken = lastSpaceIdx >= 0 ? trimmed.slice(lastSpaceIdx + 1) : trimmed;

      if (leading) {
        container.appendChild(doc.createTextNode(leading));
      }

      const tail = doc.createElement('span');
      tail.className = 'cw-inline-info-tail';
      if (lastToken) {
        tail.appendChild(doc.createTextNode(lastToken));
      }

      const infoBtn = doc.createElement('button');
      infoBtn.type = 'button';
      infoBtn.className = 'cw-card-info-btn';
      infoBtn.setAttribute('aria-expanded', 'false');
      infoBtn.setAttribute('aria-label', ariaLabel);
      infoBtn.setAttribute('title', 'More info');
      infoBtn.textContent = 'i';

      tail.appendChild(infoBtn);
      container.appendChild(tail);
    };

    const displayStepNumber = stepNumber + 1;

    stepHeader.classList.add('cw-dosing-step-header');
    if (!stepHeader.querySelector('.cw-dosing-step-badge')) {
      const restMeta = (stepMatch[2] || '').trim();
      stepHeader.textContent = '';
      const badgeEl = doc.createElement('span');
      badgeEl.className = 'cw-dosing-step-badge';
      badgeEl.textContent = `Step ${displayStepNumber}`;
      stepHeader.appendChild(badgeEl);
      if (restMeta) {
        const metaEl = doc.createElement('span');
        metaEl.className = 'cw-dosing-step-meta';
        appendInlineInfoTrigger(
          metaEl,
          restMeta,
          `Why Step ${displayStepNumber} matters`
        );
        stepHeader.appendChild(metaEl);
      } else {
        appendInlineInfoTrigger(
          stepHeader,
          '',
          `Why Step ${displayStepNumber} matters`
        );
      }
    }

    const doseLine = div.children[1];
    const amountSpan = doseLine?.querySelector('span');
    let amountText = '';
    let chemicalText = '';

    if (doseLine && amountSpan) {
      doseLine.classList.add('cw-dosing-headline');
      amountSpan.classList.add('cw-dosing-amount');
      amountText = (amountSpan.textContent || '').replace(/\s+/g, ' ').trim();
      const prevNode = amountSpan.previousSibling;
      if (prevNode && prevNode.nodeType === 3 && prevNode.nodeValue) {
        prevNode.nodeValue = prevNode.nodeValue.replace(/\s*[—–-]\s*$/, '');
      }
      const cloned = doseLine.cloneNode(true) as Element;
      cloned.querySelectorAll('.cw-dosing-amount').forEach((s) => s.remove());
      chemicalText = (cloned.textContent || '')
        .replace(/\s+/g, ' ')
        .replace(/\s*[—–-]\s*$/, '')
        .trim();
    } else if (doseLine) {
      chemicalText = (doseLine.textContent || '').replace(/\s+/g, ' ').trim();
    }

    if (!chemicalText) {
      chemicalText = (stepMatch[2] || `Step ${displayStepNumber}`).trim();
    }

    div.setAttribute('data-step-number', String(stepNumber));
    div.setAttribute('data-display-step-number', String(displayStepNumber));
    div.setAttribute('data-chemical', chemicalText);
    div.setAttribute('data-amount', amountText);

    const stepInfoBtn = stepHeader.querySelector<HTMLButtonElement>('.cw-card-info-btn');
    if (stepInfoBtn) {
      stepInfoBtn.setAttribute('aria-label', `Why ${chemicalText} matters`);
    }

    for (const instrEl of instructionEls) {
      instrEl.classList.add('cw-dosing-instructions');
    }

    let actionsRow = div.querySelector('.cw-dosing-actions');
    if (!actionsRow) {
      actionsRow = doc.createElement('div');
      actionsRow.className = 'cw-dosing-actions';
      if (instructionEls.length > 0) {
        div.insertBefore(actionsRow, instructionEls[0]);
      } else {
        div.appendChild(actionsRow);
      }
    }

    if (!div.querySelector('.cw-dosing-why-note')) {
      const whyNote = doc.createElement('div');
      whyNote.className = 'cw-dosing-why-note';
      whyNote.textContent = getChemicalWhyItMatters(chemicalText);
      if (actionsRow.nextSibling) {
        div.insertBefore(whyNote, actionsRow.nextSibling);
      } else {
        div.appendChild(whyNote);
      }
    }

    if (instructionEls.length > 0 && !div.querySelector('.cw-instructions-btn')) {
      const instrBtn = doc.createElement('button');
      instrBtn.type = 'button';
      instrBtn.className = 'cw-instructions-btn';
      instrBtn.setAttribute('aria-expanded', 'false');
      instrBtn.textContent = 'Instructions';
      actionsRow.appendChild(instrBtn);
    }

    if (!div.querySelector('.cw-dosing-complete-slot')) {
      const completeSlot = doc.createElement('div');
      completeSlot.className = 'cw-dosing-complete-slot';
      completeSlot.setAttribute('data-step-slot', String(stepNumber));
      actionsRow.appendChild(completeSlot);
    }
  }

  // Insert inter-step wait-time connectors between consecutive chemical dosing cards
  const dosingCards = Array.from(doc.body.querySelectorAll('.cw-dosing-card'));
  const priorChemicals: string[] = [];
  for (let i = 0; i < dosingCards.length; i += 1) {
    const currentCard = dosingCards[i];
    const currentChem = currentCard.getAttribute('data-chemical') || '';

    if (i > 0) {
      const prevCard = dosingCards[i - 1];
      const prevChem = prevCard.getAttribute('data-chemical') || '';
      const sameParent =
        prevCard.parentNode && prevCard.parentNode === currentCard.parentNode;

      if (sameParent) {
        let alreadyHasWait = false;
        let sibling: Element | null = prevCard.nextElementSibling;
        while (sibling && sibling !== currentCard) {
          if (
            sibling.classList.contains('cw-dosing-wait-connector') ||
            /\bwait\b/i.test(sibling.textContent || '')
          ) {
            alreadyHasWait = true;
            break;
          }
          sibling = sibling.nextElementSibling;
        }

        if (!alreadyHasWait) {
          const wait = getDosingWaitGuidance(
            prevChem,
            currentChem,
            priorChemicals.slice(0, -1)
          );
          if (wait) {
            const connector = doc.createElement('div');
            connector.className = `cw-dosing-wait-connector cw-wait-${wait.severity}${wait.waitMinutes !== 30 ? ' cw-wait-nonstandard' : ''}`;
            connector.setAttribute('role', 'note');
            const prevStepNum = prevCard.getAttribute('data-step-number') || '';
            const nextStepNum = currentCard.getAttribute('data-step-number') || '';
            connector.setAttribute('data-prev-step', prevStepNum);
            connector.setAttribute('data-next-step', nextStepNum);
            connector.setAttribute('data-wait-minutes', String(wait.waitMinutes));
            connector.setAttribute('data-wait-severity', wait.severity);

            const svgNS = 'http://www.w3.org/2000/svg';
            const iconSvg = doc.createElementNS(svgNS, 'svg');
            iconSvg.setAttribute('class', 'cw-dosing-wait-icon');
            iconSvg.setAttribute('width', '14');
            iconSvg.setAttribute('height', '14');
            iconSvg.setAttribute('viewBox', '0 0 24 24');
            iconSvg.setAttribute('fill', 'none');
            iconSvg.setAttribute('stroke', 'currentColor');
            iconSvg.setAttribute('stroke-width', '2.2');
            iconSvg.setAttribute('stroke-linecap', 'round');
            iconSvg.setAttribute('stroke-linejoin', 'round');
            iconSvg.setAttribute('aria-hidden', 'true');

            const circle = doc.createElementNS(svgNS, 'circle');
            circle.setAttribute('cx', '12');
            circle.setAttribute('cy', '12');
            circle.setAttribute('r', '10');
            iconSvg.appendChild(circle);

            const polyline = doc.createElementNS(svgNS, 'polyline');
            polyline.setAttribute('points', '12 6 12 12 16 14');
            iconSvg.appendChild(polyline);

            const body = doc.createElement('div');
            body.className = 'cw-dosing-wait-body';

            const summary = doc.createElement('div');
            summary.className = 'cw-dosing-wait-summary';

            const titleEl = doc.createElement('strong');
            titleEl.className = 'cw-dosing-wait-title';
            titleEl.textContent = wait.title;

            const waitInfoBtn = doc.createElement('button');
            waitInfoBtn.type = 'button';
            waitInfoBtn.className = 'cw-card-info-btn';
            waitInfoBtn.setAttribute('aria-expanded', 'false');
            waitInfoBtn.setAttribute('aria-label', `Why ${wait.title} matters`);
            waitInfoBtn.setAttribute('title', 'More info');
            waitInfoBtn.textContent = 'i';

            const trimmedDetail = wait.detail.trim();
            if (trimmedDetail) {
              const detailEl = doc.createElement('span');
              detailEl.className = 'cw-dosing-wait-detail';
              detailEl.appendChild(doc.createTextNode(' · '));

              const lastSpaceIdx = trimmedDetail.lastIndexOf(' ');
              const leadingDetail =
                lastSpaceIdx >= 0 ? trimmedDetail.slice(0, lastSpaceIdx + 1) : '';
              const lastDetailToken =
                lastSpaceIdx >= 0 ? trimmedDetail.slice(lastSpaceIdx + 1) : trimmedDetail;

              if (leadingDetail) {
                detailEl.appendChild(doc.createTextNode(leadingDetail));
              }

              const waitTail = doc.createElement('span');
              waitTail.className = 'cw-inline-info-tail';
              waitTail.appendChild(doc.createTextNode(lastDetailToken));
              waitTail.appendChild(waitInfoBtn);
              detailEl.appendChild(waitTail);

              summary.appendChild(titleEl);
              summary.appendChild(detailEl);
            } else {
              const titleTail = doc.createElement('span');
              titleTail.className = 'cw-inline-info-tail';
              titleTail.appendChild(titleEl);
              titleTail.appendChild(waitInfoBtn);
              summary.appendChild(titleTail);
            }

            const waitTimerSlot = doc.createElement('div');
            waitTimerSlot.className = 'cw-dosing-wait-timer-slot';
            waitTimerSlot.setAttribute('data-prev-step', prevStepNum);
            waitTimerSlot.setAttribute('data-next-step', nextStepNum);
            waitTimerSlot.setAttribute('data-wait-minutes', String(wait.waitMinutes));
            waitTimerSlot.setAttribute('data-wait-severity', wait.severity);

            const waitNote = doc.createElement('div');
            waitNote.className = 'cw-dosing-wait-note';
            waitNote.textContent = wait.whyItMatters;

            body.appendChild(summary);
            body.appendChild(waitTimerSlot);
            body.appendChild(waitNote);

            connector.appendChild(iconSvg);
            connector.appendChild(body);

            currentCard.parentNode.insertBefore(connector, currentCard);
          }
        }
      }
    }

    priorChemicals.push(currentChem);
  }

  // Insert Start Adding Chemicals launcher, Dosing Steps toggle bar, Mark Complete reminder, Step 1 (Cleaning Mode), and Final Step (Skim & Brush)
  if (dosingCards.length > 0) {
    const firstCard = dosingCards[0];

    if (firstCard.parentNode && !doc.body.querySelector('.cw-dosing-mark-tip')) {
      const markTip = doc.createElement('div');
      markTip.className = 'cw-dosing-mark-tip cw-dosing-mark-tip-top';
      markTip.setAttribute('role', 'note');

      const tipRow = doc.createElement('div');
      tipRow.className = 'cw-dosing-mark-tip-row';

      const tipSummary = doc.createElement('div');
      tipSummary.className = 'cw-dosing-mark-tip-summary';
      tipSummary.appendChild(
        doc.createTextNode('Tap Mark Complete after each step to log your ')
      );

      const tipTail = doc.createElement('span');
      tipTail.className = 'cw-inline-info-tail';
      tipTail.appendChild(doc.createTextNode('progress'));

      const tipInfoBtn = doc.createElement('button');
      tipInfoBtn.type = 'button';
      tipInfoBtn.className = 'cw-card-info-btn';
      tipInfoBtn.setAttribute('aria-expanded', 'false');
      tipInfoBtn.setAttribute('aria-label', 'Why marking doses complete matters');
      tipInfoBtn.setAttribute('title', 'More info');
      tipInfoBtn.textContent = 'i';

      tipTail.appendChild(tipInfoBtn);
      tipSummary.appendChild(tipTail);
      tipRow.appendChild(tipSummary);

      const tipNote = doc.createElement('div');
      tipNote.className = 'cw-dosing-mark-tip-note';
      tipNote.textContent =
        'Why this matters: (1) Prevents double-dosing — everyone caring for the pool can see immediately that a step was already taken care of, by whom, and when. (2) Explains post-dose reading shifts — if a WaterGuru or manual test runs soon after dosing, the logged timestamp explains why temporary FC, pH, or alkalinity readings may look off while chemicals finish mixing.';

      markTip.appendChild(tipRow);
      markTip.appendChild(tipNote);

      firstCard.parentNode.insertBefore(markTip, firstCard);
    }

    const insertAnchor = doc.body.querySelector('.cw-dosing-mark-tip') ?? firstCard;

    if (insertAnchor.parentNode && !doc.body.querySelector('.cw-dosing-launcher')) {
      const launcher = doc.createElement('div');
      launcher.className = 'cw-dosing-launcher';

      const launcherTop = doc.createElement('div');
      launcherTop.className = 'cw-dosing-launcher-top';

      const prepStartBtn = doc.createElement('button');
      prepStartBtn.type = 'button';
      prepStartBtn.className = 'cw-prep-start-btn';
      prepStartBtn.setAttribute('aria-expanded', 'false');
      prepStartBtn.textContent = 'Start Adding Chemicals';
      launcherTop.appendChild(prepStartBtn);

      const infoBtn = doc.createElement('button');
      infoBtn.type = 'button';
      infoBtn.className = 'cw-card-info-btn';
      infoBtn.setAttribute('aria-expanded', 'false');
      infoBtn.setAttribute('aria-label', 'About Start Adding Chemicals');
      infoBtn.setAttribute('title', 'More info');
      infoBtn.textContent = 'i';
      launcherTop.appendChild(infoBtn);

      const launcherNote = doc.createElement('div');
      launcherNote.className = 'cw-dosing-launcher-note';
      launcherNote.textContent = 'Starts the guided countdown timer & step alerts';

      const sessionSlot = doc.createElement('div');
      sessionSlot.className = 'cw-dosing-session-slot';

      launcher.appendChild(launcherTop);
      launcher.appendChild(launcherNote);
      launcher.appendChild(sessionSlot);

      insertAnchor.parentNode.insertBefore(launcher, insertAnchor);
    }

    if (insertAnchor.parentNode && !doc.body.querySelector('.cw-dosing-steps-bar')) {
      const stepsBar = doc.createElement('div');
      stepsBar.className = 'cw-dosing-steps-bar';

      const stepsBarTitle = doc.createElement('span');
      stepsBarTitle.className = 'cw-dosing-steps-bar-title';
      stepsBarTitle.textContent = 'Dosing Steps';
      stepsBar.appendChild(stepsBarTitle);

      stepsBar.appendChild(
        createExpandToggleIconButton(
          'cw-steps-expand-btn cw-section-expand-icon-btn',
          'Expand Dosing Steps'
        )
      );

      insertAnchor.parentNode.insertBefore(stepsBar, insertAnchor);
    }

    if (firstCard.parentNode && !doc.body.querySelector('.cw-dosing-prep-step')) {
      const CLEANING_MODE_STEP_NUM = 100;
      const prepCard = doc.createElement('div');
      prepCard.className = 'cw-dosing-card cw-dosing-prep-step';
      prepCard.setAttribute('data-step-number', String(CLEANING_MODE_STEP_NUM));
      prepCard.setAttribute('data-display-step-number', '1');
      prepCard.setAttribute('data-is-prep-step', 'true');
      prepCard.setAttribute('data-chemical', 'Set Pool to Cleaning Mode');
      prepCard.setAttribute('data-amount', 'High-Speed Circulation');

      const stepHeader = doc.createElement('div');
      stepHeader.className = 'cw-dosing-step-header';

      const badgeEl = doc.createElement('span');
      badgeEl.className = 'cw-dosing-step-badge';
      badgeEl.textContent = 'Step 1';
      stepHeader.appendChild(badgeEl);

      const metaEl = doc.createElement('span');
      metaEl.className = 'cw-dosing-step-meta';
      metaEl.appendChild(doc.createTextNode('Before Adding '));

      const metaTail = doc.createElement('span');
      metaTail.className = 'cw-inline-info-tail';
      metaTail.appendChild(doc.createTextNode('Chemicals'));

      const prepInfoBtn = doc.createElement('button');
      prepInfoBtn.type = 'button';
      prepInfoBtn.className = 'cw-card-info-btn';
      prepInfoBtn.setAttribute('aria-expanded', 'false');
      prepInfoBtn.setAttribute('aria-label', 'Why Set Pool to Cleaning Mode matters');
      prepInfoBtn.setAttribute('title', 'More info');
      prepInfoBtn.textContent = 'i';

      metaTail.appendChild(prepInfoBtn);
      metaEl.appendChild(metaTail);
      stepHeader.appendChild(metaEl);

      const headline = doc.createElement('div');
      headline.className = 'cw-dosing-headline';
      headline.appendChild(doc.createTextNode('Set Pool to Cleaning Mode'));

      const amountSpan = doc.createElement('span');
      amountSpan.className = 'cw-dosing-amount';
      amountSpan.textContent = 'High-Speed Circulation';
      headline.appendChild(amountSpan);

      const actionsRow = doc.createElement('div');
      actionsRow.className = 'cw-dosing-actions';

      const instrBtn = doc.createElement('button');
      instrBtn.type = 'button';
      instrBtn.className = 'cw-instructions-btn';
      instrBtn.setAttribute('aria-expanded', 'false');
      instrBtn.textContent = 'Instructions';
      actionsRow.appendChild(instrBtn);

      const completeSlot = doc.createElement('div');
      completeSlot.className = 'cw-dosing-complete-slot';
      completeSlot.setAttribute('data-step-slot', String(CLEANING_MODE_STEP_NUM));
      actionsRow.appendChild(completeSlot);

      const whyNote = doc.createElement('div');
      whyNote.className = 'cw-dosing-why-note';
      whyNote.textContent =
        'Why this matters: Running high-speed Cleaning Mode while adding chemicals and for 30 minutes afterward disperses pre-dissolved doses immediately away from Spring 2026 plaster, skimmer, heater, and Ozone/UV equipment. Evening doses (5:00–10:00 PM) then blend overnight via 24/7 low-speed laminar spa-to-pool spillover and get homogenized during the 10:00 AM Clean cycle ahead of the 10:30 AM WaterGuru test.';

      const instructionsDiv = doc.createElement('div');
      instructionsDiv.className = 'cw-dosing-instructions';
      instructionsDiv.textContent =
        'Switch the pool into Cleaning Mode (high-speed circulation) before adding chemicals and keep it running for 30 minutes after your final addition (standard dosing window: 5:00 PM – 10:00 PM PT).';

      prepCard.appendChild(stepHeader);
      prepCard.appendChild(headline);
      prepCard.appendChild(actionsRow);
      prepCard.appendChild(whyNote);
      prepCard.appendChild(instructionsDiv);

      firstCard.parentNode.insertBefore(prepCard, firstCard);
    }

    const lastCard = dosingCards[dosingCards.length - 1];
    if (lastCard.parentNode && !doc.body.querySelector('.cw-dosing-finish-card')) {
      const finishCard = doc.createElement('div');
      finishCard.className = 'cw-dosing-finish-card';

      const headerRow = doc.createElement('div');
      headerRow.className = 'cw-dosing-finish-header';

      const headerMain = doc.createElement('div');
      headerMain.className = 'cw-dosing-finish-header-main';

      const badge = doc.createElement('span');
      badge.className = 'cw-dosing-finish-badge';
      badge.textContent = 'Final Step';

      const title = doc.createElement('span');
      title.className = 'cw-dosing-finish-title';
      title.appendChild(doc.createTextNode('Skim with Net & Brush Pool (If Time '));

      const tail = doc.createElement('span');
      tail.className = 'cw-dosing-finish-tail';
      tail.appendChild(doc.createTextNode('Allows)'));

      const infoBtn = doc.createElement('button');
      infoBtn.type = 'button';
      infoBtn.className = 'cw-card-info-btn';
      infoBtn.setAttribute('aria-expanded', 'false');
      infoBtn.setAttribute('aria-label', 'Why skimming and brushing are important');
      infoBtn.setAttribute('title', 'More info');
      infoBtn.textContent = 'i';

      tail.appendChild(infoBtn);
      title.appendChild(tail);

      headerMain.appendChild(badge);
      headerMain.appendChild(title);
      headerRow.appendChild(headerMain);

      const allSlot = doc.createElement('span');
      allSlot.id = 'cw-dosing-all-slot';
      allSlot.className = 'cw-dosing-all-slot';
      headerRow.appendChild(allSlot);

      const infoPanel = doc.createElement('div');
      infoPanel.className = 'cw-dosing-finish-info-panel';

      const prompt = doc.createElement('div');
      prompt.className = 'cw-dosing-finish-prompt';
      prompt.textContent =
        'Skim floating leaves and surface debris with the leaf net, and brush pool walls, steps, and tile line if time allows.';

      const note = doc.createElement('div');
      note.className = 'cw-dosing-finish-note';
      note.textContent =
        'Why this matters: Skimming removes leaves, pollen, and insects before they sink, decompose, and consume Free Chlorine or add phosphates. Brushing dislodges microscopic biofilm, early algae spores, and fine calcium deposits from walls, steps, and low-flow corners so chlorine and Ozone/UV can sanitize effectively—while helping mix freshly added chemicals evenly across the pool.';

      infoPanel.appendChild(prompt);
      infoPanel.appendChild(note);

      finishCard.appendChild(headerRow);
      finishCard.appendChild(infoPanel);

      const allFormSlot = doc.createElement('div');
      allFormSlot.id = 'cw-dosing-all-form-slot';
      allFormSlot.className = 'cw-dosing-all-form-slot';
      finishCard.appendChild(allFormSlot);

      lastCard.parentNode.insertBefore(finishCard, lastCard.nextSibling);
    }
  } else if (!doc.body.querySelector('.cw-balanced-hero')) {
    const fullBodyText = (doc.body.textContent || '').replace(/\s+/g, ' ');
    const isSuspicious =
      /SUSPICIOUS\s+(?:DATA|READING)|VERIFY\s+BEFORE\s+DOSING|DOSING\s+HELD/i.test(fullBodyText);
    const dosingHeader = doc.body.querySelector('.cw-dosing-plan-header');
    const hasChemCards = doc.body.querySelector('.cw-chem-card') !== null;

    if (!isSuspicious && (dosingHeader || hasChemCards)) {
      const BALANCED_BOX_RE =
        /no\s+(?:chemical\s+)?(?:dosing|chemicals?)\s+(?:needed|required)|all\s+(?:chemistry|parameters)\s+(?:are\s+)?balanced|pool\s+(?:is\s+)?balanced|within\s+target/i;
      let existingBalancedBox: Element | null = null;
      let subtitleText = 'All chemistry readings are in target — no chemicals needed.';

      if (dosingHeader?.nextElementSibling) {
        const nextEl = dosingHeader.nextElementSibling;
        const nextText = (nextEl.textContent || '').replace(/\s+/g, ' ').trim();
        if (
          nextEl.tagName.toUpperCase() === 'DIV' &&
          !nextEl.querySelector('table, .cw-chem-card, .cw-safeguard-card') &&
          BALANCED_BOX_RE.test(nextText)
        ) {
          existingBalancedBox = nextEl;
          if (nextEl.children.length >= 2) {
            const subCandidate = (nextEl.children[1].textContent || '').replace(/\s+/g, ' ').trim();
            if (subCandidate && subCandidate.length <= 220) {
              subtitleText = subCandidate;
            }
          }
        }
      }

      const balancedHero = doc.createElement('div');
      balancedHero.className = 'cw-balanced-hero';
      balancedHero.setAttribute('role', 'status');
      balancedHero.setAttribute('aria-label', 'Pool chemistry balanced — no chemicals needed');

      const svgNS = 'http://www.w3.org/2000/svg';
      const iconWrap = doc.createElement('div');
      iconWrap.className = 'cw-balanced-hero-icon-wrap';
      iconWrap.setAttribute('aria-hidden', 'true');

      const checkSvg = doc.createElementNS(svgNS, 'svg');
      checkSvg.setAttribute('class', 'cw-balanced-hero-icon');
      checkSvg.setAttribute('viewBox', '0 0 24 24');
      checkSvg.setAttribute('fill', 'none');
      checkSvg.setAttribute('stroke', 'currentColor');
      checkSvg.setAttribute('stroke-width', '2.6');
      checkSvg.setAttribute('stroke-linecap', 'round');
      checkSvg.setAttribute('stroke-linejoin', 'round');

      const checkPath = doc.createElementNS(svgNS, 'polyline');
      checkPath.setAttribute('points', '20 6 9 17 4 12');
      checkSvg.appendChild(checkPath);
      iconWrap.appendChild(checkSvg);

      const titleEl = doc.createElement('div');
      titleEl.className = 'cw-balanced-hero-title';
      titleEl.textContent = 'BALANCED';

      const subEl = doc.createElement('div');
      subEl.className = 'cw-balanced-hero-sub';
      subEl.textContent = subtitleText;

      balancedHero.appendChild(iconWrap);
      balancedHero.appendChild(titleEl);
      balancedHero.appendChild(subEl);

      if (existingBalancedBox && existingBalancedBox.parentNode) {
        existingBalancedBox.parentNode.replaceChild(balancedHero, existingBalancedBox);
      } else if (dosingHeader && dosingHeader.parentNode) {
        dosingHeader.parentNode.insertBefore(balancedHero, dosingHeader.nextSibling);
      } else if (searchRoot !== doc.body && searchRoot.parentNode) {
        searchRoot.parentNode.insertBefore(balancedHero, searchRoot);
      } else {
        doc.body.insertBefore(balancedHero, doc.body.firstChild);
      }
    }
  }

  // Tuck Cold-Water CYA & CH Safeguard detail text behind a More info icon
  const COLD_WATER_SAFEGUARD_RE = /^(COLD-WATER\s+(?:CYA|CH)\s+SAFEGUARD\s+ACTIVE)\s*:\s*([\s\S]+)$/i;
  let firstSafeguardCard: Element | null = null;
  for (const div of allDivs) {
    if (div.children.length > 0 || div.classList.contains('cw-safeguard-card')) continue;
    const rawText = (div.textContent || '').replace(/\s+/g, ' ').trim();
    const match = rawText.match(COLD_WATER_SAFEGUARD_RE);
    if (!match) continue;

    const [, titleText, detailText] = match;
    div.classList.add('cw-safeguard-card');
    div.textContent = '';

    const headerRow = doc.createElement('div');
    headerRow.className = 'cw-safeguard-header';

    const titleSpan = doc.createElement('span');
    titleSpan.className = 'cw-safeguard-title';
    titleSpan.textContent = titleText;
    headerRow.appendChild(titleSpan);

    const infoBtn = doc.createElement('button');
    infoBtn.type = 'button';
    infoBtn.className = 'cw-card-info-btn';
    infoBtn.setAttribute('aria-expanded', 'false');
    infoBtn.setAttribute('aria-label', 'More info');
    infoBtn.setAttribute('title', 'More info');
    infoBtn.textContent = 'i';
    headerRow.appendChild(infoBtn);

    const noteDiv = doc.createElement('div');
    noteDiv.className = 'cw-safeguard-note';
    noteDiv.textContent = detailText;

    div.appendChild(headerRow);
    div.appendChild(noteDiv);

    if (!firstSafeguardCard) {
      firstSafeguardCard = div;
    }
  }

  // Insert an active Season card explaining why the current season mode is triggered
  if (!doc.body.querySelector('.cw-season-card')) {
    const bodyText = (doc.body.textContent || '').replace(/\s+/g, ' ');
    const isSummer =
      /Recommended\s+Dosing\s+Plan\s*\(\s*Summer\b/i.test(bodyText) ||
      /\bSummer\s+Season\b/i.test(bodyText);
    const isWinter =
      !isSummer &&
      (/Recommended\s+Dosing\s+Plan\s*\(\s*Winter\b/i.test(bodyText) ||
        /\bWinter\s+Season\b/i.test(bodyText));

    if (isSummer || isWinter) {
      const effectiveTempF =
        reportTempF ??
        (typeof options?.latestTempF === 'number' && Number.isFinite(options.latestTempF)
          ? Math.round(options.latestTempF)
          : null);
      const summerDays =
        typeof options?.consecutiveSummerDays === 'number' &&
        Number.isFinite(options.consecutiveSummerDays)
          ? Math.min(4, Math.max(0, Math.round(options.consecutiveSummerDays)))
          : null;

      const buildSeasonCard = (
        title: string,
        detail: string,
        extraClasses: string
      ): HTMLDivElement => {
        const cardEl = doc.createElement('div');
        cardEl.className = `cw-safeguard-card cw-season-card ${extraClasses}`;

        const rowEl = doc.createElement('div');
        rowEl.className = 'cw-safeguard-header';

        const titleEl = doc.createElement('span');
        titleEl.className = 'cw-safeguard-title';
        titleEl.textContent = title;
        rowEl.appendChild(titleEl);

        const btnEl = doc.createElement('button');
        btnEl.type = 'button';
        btnEl.className = 'cw-card-info-btn';
        btnEl.setAttribute('aria-expanded', 'false');
        btnEl.setAttribute('aria-label', 'More info');
        btnEl.setAttribute('title', 'More info');
        btnEl.textContent = 'i';
        rowEl.appendChild(btnEl);

        const noteEl = doc.createElement('div');
        noteEl.className = 'cw-safeguard-note';
        noteEl.textContent = detail;

        cardEl.appendChild(rowEl);
        cardEl.appendChild(noteEl);
        return cardEl;
      };

      const tempPart = effectiveTempF !== null ? ` (${effectiveTempF}°F)` : '';
      const daysPart =
        summerDays !== null ? ` (${summerDays}/4 consecutive days ≥ 80°F)` : '';
      const coldGuardPart =
        effectiveTempF !== null && effectiveTempF < 65
          ? ' and below the 65°F Cold Guard threshold'
          : '';

      const activeSeasonCard = isSummer
        ? buildSeasonCard(
            'SUMMER SEASON ACTIVE',
            `Water temperature${tempPart} has held ≥ 80°F for 4 consecutive days. Summer Free Chlorine targets (2.5 – 4.5 ppm, dose after sunset) and Summer CYA targets (40 – 45 ppm) are active to counter high Las Vegas UV burn-off.`,
            'cw-season-summer'
          )
        : buildSeasonCard(
            'WINTER SEASON ACTIVE',
            `Water temperature${tempPart} is below the 80°F summer threshold${daysPart}${coldGuardPart}. Winter Free Chlorine targets (1.2 – 3.0 ppm) remain active until water holds ≥ 80°F for 4 consecutive days.`,
            'cw-season-winter'
          );

      const inactiveSeasonCard = isSummer
        ? buildSeasonCard(
            'WINTER SEASON INACTIVE',
            `Inactive while Summer Season is active${tempPart}. Reactivates automatically once water cools below the summer threshold, returning Free Chlorine targets to 1.2 – 3.0 ppm and engaging Cold-Water CYA & CH safeguards below 65°F.`,
            'cw-season-inactive cw-inactive-card'
          )
        : buildSeasonCard(
            'SUMMER SEASON INACTIVE',
            `Inactive while water temperature${tempPart} remains below 80°F${daysPart}. Activates automatically once water holds ≥ 80°F for 4 consecutive days, switching Free Chlorine targets to 2.5 – 4.5 ppm (dose after sunset) and CYA to 40 – 45 ppm.`,
            'cw-season-inactive cw-inactive-card'
          );

      if (firstSafeguardCard && firstSafeguardCard.parentNode) {
        firstSafeguardCard.parentNode.insertBefore(activeSeasonCard, firstSafeguardCard);
        firstSafeguardCard.parentNode.insertBefore(inactiveSeasonCard, firstSafeguardCard);
      } else if (searchRoot !== doc.body && searchRoot.parentNode) {
        const nextNode = searchRoot.nextSibling;
        searchRoot.parentNode.insertBefore(activeSeasonCard, nextNode);
        searchRoot.parentNode.insertBefore(inactiveSeasonCard, nextNode);
      } else {
        doc.body.appendChild(activeSeasonCard);
        doc.body.appendChild(inactiveSeasonCard);
      }
    }
  }

  // Tag all elements below Chemistry Ranges & Live Readings (cards, legends,
  // warnings, safeguards, and season cards) so shrinking the section hides
  // every card below the heading cleanly.
  if (headingEl) {
    const isDosingSectionEl = (el: Element): boolean =>
      el.matches(
        '.cw-dosing-plan-header, .cw-dosing-launcher, .cw-dosing-steps-bar, .cw-dosing-mark-tip, .cw-dosing-prep-card, .cw-dosing-card, .cw-dosing-wait-connector, .cw-dosing-finish-card, #cw-mixing-window-slot'
      ) ||
      Boolean(
        el.querySelector(
          '.cw-dosing-plan-header, .cw-dosing-launcher, .cw-dosing-steps-bar, .cw-dosing-card, .cw-dosing-finish-card'
        )
      );

    let cursor: Element | null = headingEl.nextElementSibling;
    while (cursor) {
      if (!isDosingSectionEl(cursor)) {
        cursor.classList.add('cw-chem-section-below');
      }
      cursor = cursor.nextElementSibling;
    }

    if (searchRoot !== doc.body) {
      let outerCursor: Element | null = searchRoot.nextElementSibling;
      while (outerCursor) {
        if (!isDosingSectionEl(outerCursor)) {
          outerCursor.classList.add('cw-chem-section-below');
        }
        outerCursor = outerCursor.nextElementSibling;
      }
    }
  }

  // Attach admin-only edit pencil buttons and apply any saved overrides to all
  // "Why this matters", "Info", and "Instructions" blocks inside the report.
  const overrides = options?.contentOverrides ?? {};
  const svgNS = 'http://www.w3.org/2000/svg';

  const makePencilButton = (
    key: string,
    label: string,
    kind: ContentEditKind,
    defaultText: string
  ): HTMLButtonElement => {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'cw-admin-edit-pencil';
    btn.setAttribute('data-edit-key', key);
    btn.setAttribute('data-edit-label', label);
    btn.setAttribute('data-edit-kind', kind);
    btn.setAttribute('data-edit-default', defaultText);
    btn.setAttribute('title', `Edit ${label} (Admin)`);
    btn.setAttribute('aria-label', `Edit ${label}`);

    const svg = doc.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const p1 = doc.createElementNS(svgNS, 'path');
    p1.setAttribute(
      'd',
      'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z'
    );
    const p2 = doc.createElementNS(svgNS, 'path');
    p2.setAttribute('d', 'm15 5 4 4');
    svg.appendChild(p1);
    svg.appendChild(p2);
    btn.appendChild(svg);
    return btn;
  };

  const wireEditableBlock = (
    el: Element | null,
    key: string,
    label: string,
    kind: ContentEditKind
  ) => {
    if (!el || el.querySelector('.cw-admin-edit-pencil')) return;
    const defaultText = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!defaultText) return;
    const effectiveText = overrides[key]?.trim() || defaultText;

    el.classList.add('cw-editable-note-block');
    el.textContent = '';

    const textSpan = doc.createElement('span');
    textSpan.className = 'cw-editable-text';
    textSpan.textContent = effectiveText;

    el.appendChild(textSpan);
    el.appendChild(makePencilButton(key, label, kind, defaultText));
  };

  // 1. Chemistry range card info notes
  const chemCards = Array.from(doc.body.querySelectorAll('.cw-chem-card'));
  for (const card of chemCards) {
    const titleCell = card.querySelector('td') ?? card.firstElementChild;
    const cardTitle =
      (titleCell?.textContent || '')
        .replace(/\s+/g, ' ')
        .replace(/\bLive:.*$/i, '')
        .trim() || 'Chemistry Card';
    const noteEls = Array.from(card.querySelectorAll(':scope > .cw-card-note'));
    if (noteEls.length === 0) continue;
    // Merge multiple sibling note divs into the first so editing covers the whole info block cleanly
    if (noteEls.length > 1) {
      const combined = noteEls
        .map((n) => (n.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join(' ');
      noteEls[0].textContent = combined;
      for (let idx = 1; idx < noteEls.length; idx += 1) {
        noteEls[idx].remove();
      }
    }
    wireEditableBlock(
      noteEls[0],
      `chem:${slugifyOverrideKey(cardTitle)}`,
      `${cardTitle} Info`,
      'info'
    );
  }

  // 2. Safeguard & Season card info notes
  const safeguardCards = Array.from(doc.body.querySelectorAll('.cw-safeguard-card'));
  for (const card of safeguardCards) {
    const titleText =
      (card.querySelector('.cw-safeguard-title')?.textContent || '').trim() || 'Safeguard Info';
    wireEditableBlock(
      card.querySelector('.cw-safeguard-note'),
      `safeguard:${slugifyOverrideKey(titleText)}`,
      titleText,
      'info'
    );
  }

  // 3. Dosing card "Why this matters" & "Instructions"
  const finalDosingCards = Array.from(doc.body.querySelectorAll('.cw-dosing-card'));
  for (const card of finalDosingCards) {
    const chemName = (card.getAttribute('data-chemical') || 'Dosing Step').trim();
    const chemSlug = slugifyOverrideKey(chemName);
    const isPrepStep = card.getAttribute('data-is-prep-step') === 'true';
    const whyKey =
      isPrepStep && !overrides[`dose-why:${chemSlug}`] && overrides['prep-why']
        ? 'prep-why'
        : `dose-why:${chemSlug}`;
    wireEditableBlock(
      card.querySelector(':scope > .cw-dosing-why-note'),
      whyKey,
      `${chemName} — Why This Matters`,
      'why'
    );

    const instrEls = Array.from(card.querySelectorAll(':scope > .cw-dosing-instructions'));
    if (instrEls.length > 0) {
      if (instrEls.length > 1) {
        const combined = instrEls
          .map((n) => (n.textContent || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean)
          .join(' ');
        instrEls[0].textContent = combined;
        for (let idx = 1; idx < instrEls.length; idx += 1) {
          instrEls[idx].remove();
        }
      }
      wireEditableBlock(
        instrEls[0],
        `dose-instr:${chemSlug}`,
        `${chemName} — Instructions`,
        'instructions'
      );
    }
  }

  // 4. Wait card "Why this matters"
  const waitCards = Array.from(doc.body.querySelectorAll('.cw-dosing-wait-connector'));
  for (const waitEl of waitCards) {
    const waitTitle = (waitEl.querySelector('.cw-dosing-wait-title')?.textContent || 'Wait').trim();
    const waitDetail = (waitEl.querySelector('.cw-dosing-wait-detail')?.textContent || '').trim();
    const waitKey = `wait-why:${slugifyOverrideKey(`${waitTitle}-${waitDetail.slice(0, 48)}`)}`;
    wireEditableBlock(
      waitEl.querySelector('.cw-dosing-wait-note'),
      waitKey,
      `${waitTitle} — Why This Matters`,
      'why'
    );
  }

  // 5. Cleaning Mode, Skim & Brush, and Mark Complete Tip "Why this matters"
  wireEditableBlock(
    doc.body.querySelector('.cw-dosing-prep-card .cw-dosing-prep-note'),
    'prep-why',
    'Cleaning Mode — Why This Matters',
    'why'
  );
  wireEditableBlock(
    doc.body.querySelector('.cw-dosing-finish-card .cw-dosing-finish-note'),
    'finish-why',
    'Skim & Brush — Why This Matters',
    'why'
  );
  wireEditableBlock(
    doc.body.querySelector('.cw-dosing-mark-tip .cw-dosing-mark-tip-note'),
    'mark-tip-why',
    'Mark Complete — Why This Matters',
    'why'
  );

  return doc.body.innerHTML;
}
