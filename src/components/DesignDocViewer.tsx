import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { toSafeHttpUrl } from '../utils/sanitize';

export interface DesignDocMeta {
  id: string;
  title: string;
  shortTitle: string;
  file: string;
  externalUrl?: string;
  scope: string;
  summary: string;
  keywords: string;
}

export const DESIGN_DOCS: DesignDocMeta[] = [
  {
    id: 'sodakdave-hub-design',
    title: 'Parent Hub Architecture & Shared Conventions',
    shortTitle: 'sodakdave.com (Live)',
    file: 'DESIGN.md',
    externalUrl: 'https://sodakdave.com/DESIGN.md',
    scope: 'Live from sodakdave.com · Single Source of Truth',
    summary:
      'Fetched live from https://sodakdave.com/DESIGN.md (no-store) for parent hub architecture, shared edit/reorder conventions, visual palette, and cross-site patterns.',
    keywords:
      'sodakdave hub ecosystem design.md canonical github pages ideas tasks palette conventions live remote',
  },
  {
    id: 'architecture',
    title: 'System Architecture & Frontend Design',
    shortTitle: 'Architecture',
    file: 'architecture.md',
    scope: 'Frontend · UI · Security',
    summary:
      'SPA navigation (including Lookup Old Reports, separate WaterGuru/Dosing Logs, and Admin Manage Version), Dosing Report cards (Pump Speed & Skimmer Flow with auto-adjusting targets, inline Start Adding Chemicals, Wait cards, Skim & Brush), Sandbox 1-year generator, Build Information footer, accessibility, and HTML/URL sanitization.',
    keywords:
      'architecture frontend react vite spa pump speed skimmer flow rpm lookup old reports waterguru log filters tools simulator sandbox manage version build information cleaning mode wait cards accessibility edit mode modals security dompurify',
  },
  {
    id: 'gas-api-contract',
    title: 'Google Apps Script API Contract',
    shortTitle: 'GAS API',
    file: 'gas-api-contract.md',
    scope: 'Backend · JSON · Auth',
    summary:
      'Exact ?format=json payload schema, named-user auth (Dave/Tim/Paul), Manage Version password re-verification, 30-day device sessions, plus ?action= specs for dosing/maintenance/equipment logging, hidden log rows, Lookup Old Reports overrides, diagnostics, and reorder sync.',
    keywords:
      'api contract gas google apps script json actions authCheck markDoseComplete markMaintenanceComplete logEquipmentReplacement toggleHideLogRow saveContentOverride app-version sendSandboxReportEmail runTest saveReorderLinks',
  },
  {
    id: 'pool-chemistry-spec',
    title: 'Pool Chemistry & Equipment Specification',
    shortTitle: 'Chemistry & Gear',
    file: 'pool-chemistry-spec.md',
    scope: '13,440 gal · Hardware · Safety',
    summary:
      '13,440-gallon Las Vegas pool profile, Winter/Summer targets, Pump Speed RPM inference & auto-adjusting WaterGuru accurate Flow Targets (ignoring hidden/flagged tests), Carbonate Alkalinity vs raw TA, equipment schedule, 5-gallon pre-dissolve protocol, inter-step wait windows, and Cleaning Mode / Skim & Brush guidance.',
    keywords:
      'chemistry 13440 gallons targets pump speed rpm skimmer flow auto adjust lsi borates boric acid pre-dissolve wait times cleaning mode jandy waterguru equipment dosing safety',
  },
  {
    id: 'deployment-guide',
    title: 'Build & Deployment Guide',
    shortTitle: 'Deployment',
    file: 'deployment-guide.md',
    scope: 'GitHub Pages · Versioning · GAS',
    summary:
      'Vite subfolder base path (/ClearWater-Dosing-App/), automatic version bumping (version.json, bump-version.mjs, GitHub Actions), Build Information footer metadata, Admin Manage Version, Apps Script deployment versioning, password resets, and release checklist.',
    keywords:
      'deploy deployment github pages vite base path static yml bump-version version.json build information manage version actions versioning script properties resetUserPassword',
  },
];

export function getDesignDocUrl(doc: DesignDocMeta): string {
  if (doc.externalUrl) {
    return doc.externalUrl;
  }
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}docs/${doc.file}`;
}

function renderInline(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push(<Fragment key={keyIdx++}>{text.slice(lastIdx, match.index)}</Fragment>);
    }
    const raw = match[0];
    if (raw.startsWith('[') && raw.includes('](') && raw.endsWith(')')) {
      const splitIdx = raw.indexOf('](');
      const label = raw.slice(1, splitIdx);
      const rawHref = raw.slice(splitIdx + 2, -1).trim();
      const safeHref = toSafeHttpUrl(rawHref);
      if (safeHref) {
        tokens.push(
          <a
            key={keyIdx++}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="cw-help-ext-link"
          >
            {label}
          </a>
        );
      } else {
        tokens.push(<Fragment key={keyIdx++}>{label}</Fragment>);
      }
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(<strong key={keyIdx++}>{raw.slice(2, -2)}</strong>);
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(<code key={keyIdx++}>{raw.slice(1, -1)}</code>);
    }
    lastIdx = match.index + raw.length;
  }

  if (lastIdx < text.length) {
    tokens.push(<Fragment key={keyIdx++}>{text.slice(lastIdx)}</Fragment>);
  }
  return tokens;
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function renderMarkdownBlocks(markdown: string): ReactNode[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      blocks.push(<hr key={blockKey++} className="cw-doc-hr" />);
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre key={blockKey++} className="cw-doc-code">
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote key={blockKey++} className="cw-doc-quote">
          {renderInline(quoteLines.join(' '))}
        </blockquote>
      );
      continue;
    }

    // Headings
    if (trimmed.startsWith('### ')) {
      blocks.push(<h3 key={blockKey++}>{renderInline(trimmed.slice(4))}</h3>);
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(<h2 key={blockKey++}>{renderInline(trimmed.slice(3))}</h2>);
      i++;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push(<h1 key={blockKey++}>{renderInline(trimmed.slice(2))}</h1>);
      i++;
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^\|[\s:-]+\|/.test(lines[i + 1].trim())
    ) {
      const headers = parseTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={blockKey++} className="cw-table-wrap cw-doc-table-wrap">
          <table className="cw-table">
            <thead>
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx}>{renderInline(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="cw-tabular">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={blockKey++} className="cw-doc-list">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={blockKey++} className="cw-doc-list cw-doc-olist">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('|') &&
      !lines[i].trim().startsWith('>') &&
      !/^([-*_])\1{2,}$/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(<p key={blockKey++}>{renderInline(paraLines.join(' '))}</p>);
  }

  return blocks;
}

interface DesignDocViewerProps {
  doc: DesignDocMeta;
  onClose: () => void;
  onSelectDoc: (doc: DesignDocMeta) => void;
}

export function DesignDocViewer({ doc, onClose, onSelectDoc }: DesignDocViewerProps) {
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [reloadTick, setReloadTick] = useState<number>(0);

  const rawUrl = getDesignDocUrl(doc);

  const triggerReload = useCallback(() => {
    setReloadTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setContent(null);

    fetch(rawUrl, { cache: 'no-store', redirect: 'follow' })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.text();
      })
      .then((text) => {
        if (!active) return;
        if (text.trim().toLowerCase().startsWith('<!doctype html') || text.trim().startsWith('<html')) {
          throw new Error('Received HTML page instead of Markdown');
        }
        setContent(text);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load document.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [rawUrl, reloadTick]);

  return (
    <div className="cw-doc-viewer">
      <div className="cw-doc-viewer-bar">
        <button type="button" className="cw-refresh-btn" onClick={onClose}>
          &larr; Back to Help
        </button>

        <div className="cw-doc-switcher" role="navigation" aria-label="Design documents">
          {DESIGN_DOCS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`cw-seg-btn${item.id === doc.id ? ' active' : ''}`}
              onClick={() => onSelectDoc(item)}
            >
              {item.shortTitle}
            </button>
          ))}
        </div>

        <div className="cw-header-actions">
          <button type="button" className="cw-refresh-btn" onClick={triggerReload}>
            Reload
          </button>
          <a
            href={rawUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="cw-refresh-btn"
          >
            Raw .md &#8599;
          </a>
        </div>
      </div>

      {doc.externalUrl && (
        <div className="cw-doc-source-note">
          Live source: <code>{doc.externalUrl}</code> (fetched with <code>cache: &apos;no-store&apos;</code>)
        </div>
      )}

      {loading && <div className="cw-doc-state">Loading {doc.externalUrl || doc.file}...</div>}
      {error && (
        <div className="cw-status-banner error" role="alert">
          Unable to load {doc.externalUrl || doc.file} ({error}).
          {doc.externalUrl
            ? ' Once DESIGN.md is published to sodakdave.com, click Reload to view it here.'
            : ''}
        </div>
      )}
      {!loading && !error && content !== null && (
        <article className="cw-doc-prose">{renderMarkdownBlocks(content)}</article>
      )}
    </div>
  );
}
