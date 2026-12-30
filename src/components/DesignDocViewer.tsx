import { Fragment, useEffect, useState, type ReactNode } from 'react';

export interface DesignDocMeta {
  id: string;
  title: string;
  file: string;
  scope: string;
  summary: string;
  keywords: string;
}

export const DESIGN_DOCS: DesignDocMeta[] = [
  {
    id: 'architecture',
    title: 'System Architecture & Frontend Design',
    file: 'architecture.md',
    scope: 'Frontend · UI · Security',
    summary:
      'SPA view layout, native zero-iframe architecture for Charts/Logger/Test Page, Edit Mode pattern, modal flows, and HTML/URL sanitization.',
    keywords: 'architecture frontend react vite spa iframe edit mode modals security dompurify',
  },
  {
    id: 'gas-api-contract',
    title: 'Google Apps Script API Contract',
    file: 'gas-api-contract.md',
    scope: 'Backend · JSON · Auth',
    summary:
      'Exact ?format=json payload schema and ?action= endpoint specs for verifyTestPageAccess, runTest, getReorderLinks, saveReorderLinks, and optional test-card sync.',
    keywords: 'api contract gas google apps script json actions verifyTestPageAccess runTest saveReorderLinks',
  },
  {
    id: 'pool-chemistry-spec',
    title: 'Pool Chemistry & Equipment Specification',
    file: 'pool-chemistry-spec.md',
    scope: '13,440 gal · Hardware · Safety',
    summary:
      '13,440-gallon Las Vegas pool profile, Winter/Summer targets, Carbonate Alkalinity vs raw TA, volume scaling safeguard, equipment schedule, and dosing safety protocol.',
    keywords: 'chemistry 13440 gallons targets lsi borates jandy waterguru equipment dosing safety',
  },
  {
    id: 'deployment-guide',
    title: 'Build & Deployment Guide',
    file: 'deployment-guide.md',
    scope: 'GitHub Pages · CI/CD · GAS',
    summary:
      'Vite subfolder base path (/ClearWater-Dosing-App/), GitHub Actions static workflow, Apps Script deployment versioning, Script Properties passcode, and release checklist.',
    keywords: 'deploy deployment github pages vite base path static yml actions versioning script properties',
  },
];

export function getDesignDocUrl(file: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}docs/${file}`;
}

function renderInline(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push(<Fragment key={keyIdx++}>{text.slice(lastIdx, match.index)}</Fragment>);
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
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
      i += 2; // Skip header and separator row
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

    // Paragraph (join contiguous plain lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('|') &&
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

  const rawUrl = getDesignDocUrl(doc.file);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setContent(null);

    fetch(rawUrl, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        if (!active) return;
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
  }, [rawUrl]);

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
              {item.title.split('—')[0].replace('Google Apps Script ', 'GAS ').replace('System ', '').replace('Build & ', '')}
            </button>
          ))}
        </div>

        <a
          href={rawUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="cw-refresh-btn"
        >
          Raw .md &#8599;
        </a>
      </div>

      {loading && <div className="cw-doc-state">Loading {doc.file}...</div>}
      {error && (
        <div className="cw-status-banner error" role="alert">
          Unable to load {doc.file} ({error}).
        </div>
      )}
      {!loading && !error && content !== null && (
        <article className="cw-doc-prose">{renderMarkdownBlocks(content)}</article>
      )}
    </div>
  );
}
