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
