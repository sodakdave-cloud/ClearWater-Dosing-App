import DOMPurify from 'dompurify';

const REMOVED_REPORT_SECTION_HEADING_RE =
  /^(?:target\s*(?:&|and)\s*acceptable\s+chemistry\s+ranges|retest\s+waterguru\s*\(if\s+needed\))$/i;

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

/**
 * Tags the range-bar elements inside out-of-season and paused chemistry cards
 * with `cw-inactive-card-bar` so the Latest Report view can toggle them cleanly via CSS.
 */
export function tagInactiveCardBars(sanitizedHtml: string): string {
  if (typeof DOMParser === 'undefined' || !sanitizedHtml) {
    return sanitizedHtml;
  }

  const doc = new DOMParser().parseFromString(sanitizedHtml, 'text/html');
  const allNodes = Array.from(doc.body.querySelectorAll('div, h1, h2, h3, h4, section'));

  const headingEl = allNodes.find((el) => {
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
    return CHEMISTRY_RANGES_HEADING_RE.test(text);
  });

  const searchRoot =
    headingEl?.parentElement && headingEl.parentElement !== doc.body
      ? headingEl.parentElement
      : doc.body;

  const candidateCards = Array.from(searchRoot.children).filter(
    (child) => child.tagName.toUpperCase() === 'DIV' && child.children.length >= 2
  );

  for (const card of candidateCards) {
    const children = Array.from(card.children);
    const headerEl = children[0];
    if (!headerEl) continue;

    const barEls = children.slice(1).filter((child) => isBarElement(child));
    if (barEls.length === 0) continue;

    if (isOutOfSeasonOrPausedCard(headerEl, barEls)) {
      for (const barEl of barEls) {
        barEl.classList.add('cw-inactive-card-bar');
      }
    }
  }

  return doc.body.innerHTML;
}
