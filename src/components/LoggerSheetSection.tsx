import { useMemo, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { DoseCompletionRecord } from '../services/reorderApi';
import { toSafeHttpUrl } from '../utils/sanitize';
import { formatPoolTimeOnly, formatPoolTimestamp, parseTimestampMs } from '../utils/time';
import type { ChartPoint } from './ChartsSection';
import { PrintButton } from './PrintButton';

export function getLogRowKey(point: Pick<ChartPoint, 'ts' | 'label'>): string {
  if (Number.isFinite(point.ts) && point.ts > 0) {
    return String(Math.round(point.ts));
  }
  return String(point.label || '').trim();
}

interface LoggerSheetSectionProps {
  points: ChartPoint[];
  sheetUrl: string | null;
  completions?: DoseCompletionRecord[];
  hiddenRowKeys?: string[];
  isAdmin?: boolean;
  isBusy?: boolean;
  statusMessage?: { text: string; isError: boolean } | null;
  onToggleHideRow?: (row: ChartPoint, hide: boolean) => Promise<boolean>;
}

const MATCH_TOLERANCE_MS = 5 * 60 * 1000;

function fmt(val: number | null | undefined, decimals: number, showPlus?: boolean): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return '\u2014';
  }
  if (decimals === 2) {
    return (showPlus && val > 0 ? '+' : '') + val.toFixed(2);
  }
  if (decimals === 1) {
    return val.toFixed(1);
  }
  return String(Math.round(val));
}

export function LoggerSheetSection({
  points,
  sheetUrl,
  completions = [],
  hiddenRowKeys = [],
  isAdmin = false,
  isBusy = false,
  statusMessage = null,
  onToggleHideRow,
}: LoggerSheetSectionProps) {
  const [showHiddenRows, setShowHiddenRows] = useState(false);
  const [busyRowKey, setBusyRowKey] = useState<string | null>(null);

  const hiddenSet = useMemo(() => new Set(hiddenRowKeys), [hiddenRowKeys]);
  const newestFirst = useMemo(() => [...points].sort((a, b) => b.ts - a.ts), [points]);
  const safeSheetUrl = toSafeHttpUrl(sheetUrl ?? undefined);

  const isRowHidden = (row: ChartPoint): boolean =>
    Boolean(row.hidden) || hiddenSet.has(getLogRowKey(row));

  const hiddenCount = useMemo(
    () => newestFirst.filter((row) => isRowHidden(row)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [newestFirst, hiddenSet]
  );

  const displayedRows = useMemo(() => {
    if (isAdmin && showHiddenRows) {
      return newestFirst;
    }
    return newestFirst.filter((row) => !isRowHidden(row));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, showHiddenRows, newestFirst, hiddenSet]);

  const activeCount = newestFirst.length - hiddenCount;

  const parsedCompletions = useMemo(
    () =>
      completions
        .map((rec) => ({
          rec,
          reportMs: parseTimestampMs(rec.reportTimestamp),
          completedMs: parseTimestampMs(rec.completedAtISO),
        }))
        .filter((entry) => entry.completedMs !== null),
    [completions]
  );

  const getDoseBadgeForRow = (row: ChartPoint): { label: string; title: string } | null => {
    if (parsedCompletions.length === 0) return null;
    const rowFormatted = formatPoolTimestamp(row.ts, row.label);
    const matched = parsedCompletions.filter(({ rec, reportMs }) => {
      if (reportMs !== null && Number.isFinite(row.ts)) {
        return Math.abs(reportMs - row.ts) <= MATCH_TOLERANCE_MS;
      }
      return rec.reportTimestamp === row.label || rec.reportTimestamp === rowFormatted;
    });
    if (matched.length === 0) return null;

    matched.sort((a, b) => (b.completedMs ?? 0) - (a.completedMs ?? 0));
    const latest = matched[0];
    const timeText = formatPoolTimeOnly(latest.completedMs);
    const fullTime = formatPoolTimestamp(latest.completedMs);
    const editorName = latest.rec.completedBy?.trim() || '';
    const details = matched
      .map((m) => {
        const base = m.rec.amount
          ? `${m.rec.chemical} (${m.rec.amount})`
          : m.rec.chemical || `Step ${m.rec.stepNumber}`;
        return m.rec.comment ? `${base} — "${m.rec.comment}"` : base;
      })
      .join(', ');

    const baseLabel = timeText ? `Dosed ${timeText}` : 'Dosed';
    return {
      label: editorName ? `${baseLabel} \u00b7 ${editorName}` : baseLabel,
      title: `Completed ${fullTime}${editorName ? ` by ${editorName}` : ''}${details ? ` — ${details}` : ''}`,
    };
  };

  const handleToggleRow = async (row: ChartPoint, hide: boolean) => {
    if (!onToggleHideRow || isBusy) return;
    const key = getLogRowKey(row);
    setBusyRowKey(key);
    try {
      await onToggleHideRow(row, hide);
    } finally {
      setBusyRowKey(null);
    }
  };

  return (
    <div className="cw-sheet-wrap">
      <div className="header">
        <div>
          <h1>WaterGuru Log</h1>
          <p>
            Showing {activeCount} active {activeCount === 1 ? 'reading' : 'readings'}
            {hiddenCount > 0 ? ` (${hiddenCount} hidden from charts)` : ''} &middot; Newest first
            &middot; Las Vegas time (PST/PDT)
          </p>
        </div>
        <div className="cw-header-actions">
          {isAdmin && hiddenCount > 0 && (
            <button
              type="button"
              className="cw-sheet-open-btn cw-log-hidden-toggle"
              onClick={() => setShowHiddenRows((prev) => !prev)}
            >
              {showHiddenRows ? (
                <>
                  <EyeOff size={13} aria-hidden="true" />
                  Hide Hidden ({hiddenCount})
                </>
              ) : (
                <>
                  <Eye size={13} aria-hidden="true" />
                  Show Hidden ({hiddenCount})
                </>
              )}
            </button>
          )}
          {!isAdmin && <span className="readonly-pill">Read-Only Log</span>}
          {safeSheetUrl && (
            <a
              href={safeSheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="cw-sheet-open-btn"
            >
              Open Full Sheet &#8599;
            </a>
          )}
          <PrintButton variant="light" label="Print Log" />
        </div>
      </div>

      <div className="panel">
        {statusMessage && (
          <div
            role="status"
            className={`cw-status-banner cw-equip-status-banner${statusMessage.isError ? ' error' : ''}`}
          >
            {statusMessage.text}
          </div>
        )}

        {displayedRows.length === 0 ? (
          <div className="empty-state">
            <h2>{hiddenCount > 0 ? 'All logged readings are currently hidden' : 'No logged readings yet'}</h2>
            <p>
              {hiddenCount > 0 && isAdmin
                ? 'Click "Show Hidden" above to inspect or unhide readings.'
                : 'WaterGuru Cloud readings will appear here as soon as they are logged.'}
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Timestamp (PT)</th>
                  <th>Season</th>
                  <th>Free Chlorine (ppm)</th>
                  <th>pH</th>
                  <th>Total Alk (ppm)</th>
                  <th>Carb Alk (ppm)</th>
                  <th>Calcium (ppm)</th>
                  <th>CYA (ppm)</th>
                  <th>Temp (&deg;F)</th>
                  <th>LSI</th>
                  <th>Flow</th>
                  <th>Status</th>
                  {isAdmin && <th className="cw-log-admin-col">Chart / Log</th>}
                </tr>
              </thead>
              <tbody>
                {displayedRows.map((row, idx) => {
                  const rowKey = getLogRowKey(row);
                  const hidden = isRowHidden(row);
                  const doseBadge = getDoseBadgeForRow(row);
                  const rowBusy = isBusy && busyRowKey === rowKey;

                  return (
                    <tr
                      key={`${rowKey}-${idx}`}
                      className={
                        [
                          hidden ? 'cw-log-row-hidden' : '',
                          row.isSandbox ? 'cw-log-row-sandbox' : '',
                        ]
                          .filter(Boolean)
                          .join(' ') || undefined
                      }
                    >
                      <td className="nowrap">{formatPoolTimestamp(row.ts, row.label)}</td>
                      <td className="nowrap">{row.season || '\u2014'}</td>
                      <td className="nowrap">{fmt(row.fc, 1)}</td>
                      <td className="nowrap">{fmt(row.ph, 2)}</td>
                      <td className="nowrap">{fmt(row.ta, 0)}</td>
                      <td className="nowrap">{fmt(row.carbAlk, 0)}</td>
                      <td className="nowrap">{fmt(row.ch, 0)}</td>
                      <td className="nowrap">{fmt(row.cya, 0)}</td>
                      <td className="nowrap">{fmt(row.tempF, 1)}</td>
                      <td className="nowrap">{fmt(row.lsi, 2, true)}</td>
                      <td className="nowrap">{fmt(row.flow, 1)}</td>
                      <td className="nowrap">
                        <span className="cw-status-badges">
                          {row.isSandbox && (
                            <span
                              className="badge badge-sandbox"
                              title="Simulated sandbox reading — in memory only, not saved to history"
                            >
                              Sandbox
                            </span>
                          )}
                          {hidden && (
                            <span
                              className="badge badge-hidden"
                              title="Excluded from Charts and hidden from non-admins"
                            >
                              Hidden
                            </span>
                          )}
                          {row.suspicious ? (
                            <span className="badge badge-warn">Suspicious</span>
                          ) : row.lowFlow ? (
                            <span className="badge badge-warn">Low Flow</span>
                          ) : (
                            <span className="badge badge-ok">OK</span>
                          )}
                          {doseBadge && (
                            <span className="badge badge-dosed" title={doseBadge.title}>
                              {doseBadge.label}
                            </span>
                          )}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="nowrap cw-log-admin-col">
                          <button
                            type="button"
                            className={`cw-log-hide-btn${hidden ? ' unhide' : ''}`}
                            disabled={isBusy}
                            title={
                              hidden
                                ? 'Restore this row to the WaterGuru Log and Charts'
                                : 'Hide this row from the WaterGuru Log and exclude it from Charts'
                            }
                            onClick={() => {
                              void handleToggleRow(row, !hidden);
                            }}
                          >
                            {hidden ? (
                              <>
                                <Eye size={12} aria-hidden="true" />
                                {rowBusy ? 'Saving...' : 'Unhide'}
                              </>
                            ) : (
                              <>
                                <EyeOff size={12} aria-hidden="true" />
                                {rowBusy ? 'Saving...' : 'Hide'}
                              </>
                            )}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
