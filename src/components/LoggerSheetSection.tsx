import { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, FileText } from 'lucide-react';
import type { DoseCompletionRecord, WeatherHistoryRecord } from '../services/reorderApi';
import {
  analyzeWeatherAnomalies,
  getWeatherForTimestamp,
  isExtremeUvDay,
  isHighWindDay,
  type WeatherByDateMap,
} from '../utils/weather';
import {
  analyzeDoseEffectiveness,
  evaluatePostDoseReading,
  summarizeChemicalUsage,
  type DoseEffectivenessEntry,
  type UsageWindow,
} from '../utils/dosingAnalytics';
import { isSkippedText, stripSkippedPrefix } from '../utils/skippedStatus';
import {
  formatPoolTimeOnly,
  formatPoolTimestamp,
  getPacificWallClockParts,
  pacificDateTimeLocalToISO,
  parseTimestampMs,
} from '../utils/time';
import type { ChartPoint } from './ChartsSection';

type ReadingsTimeWindow = '7d' | '30d' | 'ytd' | 'all';

const READINGS_WINDOW_OPTIONS: ReadonlyArray<{ id: ReadingsTimeWindow; label: string }> = [
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: 'ytd', label: 'YTD' },
  { id: 'all', label: 'All Time' },
];

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export function getLogRowKey(point: Pick<ChartPoint, 'ts' | 'label'>): string {
  if (Number.isFinite(point.ts) && point.ts > 0) {
    return String(Math.round(point.ts));
  }
  return String(point.label || '').trim();
}

interface LoggerSheetSectionProps {
  points: ChartPoint[];
  sheetUrl?: string | null;
  completions?: DoseCompletionRecord[];
  weatherByDate?: WeatherByDateMap;
  hiddenRowKeys?: string[];
  isAdmin?: boolean;
  isBusy?: boolean;
  statusMessage?: { text: string; isError: boolean } | null;
  requestedSubView?: { view: 'readings' | 'dosing'; seq: number } | null;
  onSubViewChange?: (view: 'readings' | 'dosing') => void;
  onToggleHideRow?: (row: ChartPoint, hide: boolean) => Promise<boolean>;
  onOpenPastReport?: (row: ChartPoint) => void;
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

function formatShiftSummary(entry: DoseEffectivenessEntry): string {
  if (!entry.parameterLabel) return '\u2014';
  if (entry.actualDelta === null) {
    return entry.expectedDelta !== null
      ? `Exp ${entry.expectedDelta >= 0 ? '+' : ''}${entry.parameterLabel === 'pH' ? entry.expectedDelta.toFixed(2) : entry.expectedDelta.toFixed(1)} ${entry.unit}`.trim()
      : 'Awaiting next reading';
  }
  const decimals = entry.parameterLabel === 'pH' ? 2 : entry.parameterLabel === 'FC' ? 1 : 0;
  const actualStr = `${entry.actualDelta >= 0 ? '+' : ''}${entry.actualDelta.toFixed(decimals)}${entry.unit ? ` ${entry.unit}` : ''} ${entry.parameterLabel}`;
  if (entry.efficiencyPct !== null && entry.expectedDelta !== null) {
    return `${actualStr} (${entry.efficiencyPct}% of exp)`;
  }
  return actualStr;
}

function WeatherSummaryCell({ weather }: { weather: WeatherHistoryRecord | null }) {
  if (!weather) {
    return <span className="cw-weather-empty">{'\u2014'}</span>;
  }

  const anomalies = analyzeWeatherAnomalies(weather);
  const highWind = isHighWindDay(weather);
  const extremeUv = isExtremeUvDay(weather);
  const hasTemp = weather.highTempF !== null || weather.lowTempF !== null;
  const tempText =
    weather.highTempF !== null && weather.lowTempF !== null
      ? `${Math.round(weather.highTempF)}\u00b0/${Math.round(weather.lowTempF)}\u00b0F`
      : weather.highTempF !== null
        ? `Hi ${Math.round(weather.highTempF)}\u00b0F`
        : weather.lowTempF !== null
          ? `Lo ${Math.round(weather.lowTempF)}\u00b0F`
          : '';
  const sourceNote =
    weather.source === 'gas'
      ? `Weather_History (${weather.date})`
      : `Open-Meteo Las Vegas (${weather.date})`;

  return (
    <div className="cw-weather-cell" title={sourceNote}>
      <div className="cw-weather-badges">
        {hasTemp && <span className="cw-weather-chip cw-weather-chip-temp">{tempText}</span>}
        {weather.maxWindGustMph !== null && (
          <span
            className={`cw-weather-chip${highWind ? ' cw-weather-chip-wind-alert' : ' cw-weather-chip-wind'}`}
          >
            {highWind ? '\u25b2 ' : ''}Gust {Math.round(weather.maxWindGustMph)} mph
          </span>
        )}
        {weather.peakUvIndex !== null && (
          <span
            className={`cw-weather-chip${extremeUv ? ' cw-weather-chip-uv-alert' : ' cw-weather-chip-uv'}`}
          >
            {extremeUv ? '\u2600 ' : ''}UV {weather.peakUvIndex.toFixed(1)}
          </span>
        )}
        {weather.precipIn !== null && weather.precipIn > 0 && (
          <span className="cw-weather-chip cw-weather-chip-precip">
            {weather.precipIn.toFixed(2)} in rain
          </span>
        )}
      </div>
      {anomalies.length > 0 && (
        <div className="cw-weather-anomalies">
          {anomalies.map((flag) => (
            <div
              key={`${flag.kind}-${flag.shortLabel}`}
              className={`cw-weather-anomaly-note cw-weather-anomaly-${flag.kind}`}
            >
              {flag.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function LoggerSheetSection({
  points,
  completions = [],
  weatherByDate,
  hiddenRowKeys = [],
  isAdmin = false,
  isBusy = false,
  statusMessage = null,
  requestedSubView = null,
  onToggleHideRow,
  onOpenPastReport,
}: LoggerSheetSectionProps) {
  const [activeSubView, setActiveSubView] = useState<'readings' | 'dosing'>('readings');
  const [readingsWindow, setReadingsWindow] = useState<ReadingsTimeWindow>('30d');
  const [usageWindow, setUsageWindow] = useState<UsageWindow>('30d');
  const [showHiddenRows, setShowHiddenRows] = useState(false);
  const [busyRowKey, setBusyRowKey] = useState<string | null>(null);

  useEffect(() => {
    if (requestedSubView) {
      setActiveSubView(requestedSubView.view);
    }
  }, [requestedSubView]);

  const hiddenSet = useMemo(() => new Set(hiddenRowKeys), [hiddenRowKeys]);
  const newestFirst = useMemo(() => [...points].sort((a, b) => b.ts - a.ts), [points]);

  const isRowHidden = (row: ChartPoint): boolean =>
    Boolean(row.hidden) || hiddenSet.has(getLogRowKey(row));

  const hiddenCount = useMemo(
    () => newestFirst.filter((row) => isRowHidden(row)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [newestFirst, hiddenSet]
  );

  const allVisibleRows = useMemo(() => {
    if (isAdmin && showHiddenRows) {
      return newestFirst;
    }
    return newestFirst.filter((row) => !isRowHidden(row));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, showHiddenRows, newestFirst, hiddenSet]);

  const displayedRows = useMemo(() => {
    if (readingsWindow === 'all') {
      return allVisibleRows;
    }
    const nowMs = Date.now();
    const newestTs = allVisibleRows.length > 0 ? allVisibleRows[0].ts : nowMs;
    const anchorMs = Math.max(nowMs, Number.isFinite(newestTs) ? newestTs : nowMs);

    let cutoffMs = 0;
    if (readingsWindow === '7d') {
      cutoffMs = anchorMs - 7 * ONE_DAY_MS;
    } else if (readingsWindow === '30d') {
      cutoffMs = anchorMs - 30 * ONE_DAY_MS;
    } else if (readingsWindow === 'ytd') {
      const { year } = getPacificWallClockParts(new Date(anchorMs));
      const ytdIso = pacificDateTimeLocalToISO(`${year}-01-01T00:00:00`);
      const parsedYtd = ytdIso ? Date.parse(ytdIso) : Date.UTC(year, 0, 1);
      cutoffMs = Number.isFinite(parsedYtd) ? parsedYtd : Date.UTC(year, 0, 1);
    }

    return allVisibleRows.filter((row) => Number.isFinite(row.ts) && row.ts >= cutoffMs);
  }, [allVisibleRows, readingsWindow]);

  const prevChronoRowMap = useMemo(() => {
    const map = new Map<ChartPoint, ChartPoint | null>();
    for (let i = 0; i < allVisibleRows.length; i += 1) {
      map.set(allVisibleRows[i], allVisibleRows[i + 1] ?? null);
    }
    return map;
  }, [allVisibleRows]);

  const activeCount = newestFirst.length - hiddenCount;
  const activeReadingsWindowLabel =
    READINGS_WINDOW_OPTIONS.find((opt) => opt.id === readingsWindow)?.label ?? 'All Time';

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

  const usageSummary = useMemo(
    () => summarizeChemicalUsage(completions, usageWindow),
    [completions, usageWindow]
  );

  const analytics = useMemo(
    () => analyzeDoseEffectiveness(completions, points),
    [completions, points]
  );

  const activeUsageWindowLabel =
    READINGS_WINDOW_OPTIONS.find((opt) => opt.id === usageWindow)?.label ?? 'All Time';

  const filteredDoseEntries = useMemo(() => {
    if (usageWindow === 'all') {
      return analytics.entries;
    }
    const nowMs = Date.now();
    const newestMs =
      analytics.entries.length > 0 ? analytics.entries[0].completedMs : nowMs;
    const anchorMs = Math.max(nowMs, Number.isFinite(newestMs) ? newestMs : nowMs);

    let cutoffMs = 0;
    if (usageWindow === '7d') {
      cutoffMs = anchorMs - 7 * ONE_DAY_MS;
    } else if (usageWindow === '30d') {
      cutoffMs = anchorMs - 30 * ONE_DAY_MS;
    } else if (usageWindow === 'ytd') {
      const { year } = getPacificWallClockParts(new Date(anchorMs));
      const ytdIso = pacificDateTimeLocalToISO(`${year}-01-01T00:00:00`);
      const parsedYtd = ytdIso ? Date.parse(ytdIso) : Date.UTC(year, 0, 1);
      cutoffMs = Number.isFinite(parsedYtd) ? parsedYtd : Date.UTC(year, 0, 1);
    }

    return analytics.entries.filter((entry) => entry.completedMs >= cutoffMs);
  }, [analytics.entries, usageWindow]);

  const getDoseBadgeForRow = (
    row: ChartPoint
  ): { label: string; title: string; skipped: boolean } | null => {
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
    const allSkipped = matched.every((m) => isSkippedText(m.rec.comment));
    const latest = matched[0];
    const timeText = formatPoolTimeOnly(latest.completedMs);
    const fullTime = formatPoolTimestamp(latest.completedMs);
    const editorName = latest.rec.completedBy?.trim() || '';
    const details = matched
      .map((m) => {
        const skipped = isSkippedText(m.rec.comment);
        const cleanComment = stripSkippedPrefix(m.rec.comment);
        const base = m.rec.amount
          ? `${m.rec.chemical} (${m.rec.amount})`
          : m.rec.chemical || `Step ${m.rec.stepNumber}`;
        const prefix = skipped ? '[Skipped] ' : '';
        return cleanComment ? `${prefix}${base} — "${cleanComment}"` : `${prefix}${base}`;
      })
      .join(', ');

    const verb = allSkipped ? 'Skipped' : 'Dosed';
    const baseLabel = timeText ? `${verb} ${timeText}` : verb;
    return {
      label: editorName ? `${baseLabel} \u00b7 ${editorName}` : baseLabel,
      title: `${allSkipped ? 'Skipped' : 'Completed'} ${fullTime}${editorName ? ` by ${editorName}` : ''}${details ? ` — ${details}` : ''}`,
      skipped: allSkipped,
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
          <h1>{activeSubView === 'readings' ? 'WaterGuru Log' : 'Dosing Log'}</h1>
          <p>
            {activeSubView === 'readings' ? (
              <>
                Showing {displayedRows.length}
                {readingsWindow !== 'all' ? ` of ${allVisibleRows.length}` : ''}{' '}
                {displayedRows.length === 1 ? 'reading' : 'readings'} ({activeReadingsWindowLabel})
                {hiddenCount > 0 ? ` · ${hiddenCount} hidden from charts` : ''} &middot; Newest
                first &middot; Las Vegas time (PST/PDT)
              </>
            ) : (
              <>
                {completions.length} logged chemical {completions.length === 1 ? 'dose' : 'doses'}{' '}
                &middot; Chemical usage totals, estimated cost &amp; effectiveness &middot; Las
                Vegas time (PST/PDT)
              </>
            )}
          </p>
        </div>
        <div className="cw-header-actions">
          {activeSubView === 'readings' && isAdmin && hiddenCount > 0 && (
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
        </div>
      </div>

      {activeSubView === 'readings' ? (
        <div className="panel">
          <div className="cw-log-readings-toolbar">
            <div className="cw-toolbar-group" role="group" aria-label="WaterGuru readings time window">
              <span className="cw-toolbar-label">Window</span>
              {READINGS_WINDOW_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`cw-seg-btn${readingsWindow === opt.id ? ' active' : ''}`}
                  aria-pressed={readingsWindow === opt.id}
                  onClick={() => setReadingsWindow(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="cw-points-summary">
              {displayedRows.length}
              {readingsWindow !== 'all' ? ` of ${allVisibleRows.length}` : ''}{' '}
              {displayedRows.length === 1 ? 'reading' : 'readings'}
            </div>
          </div>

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
              <h2>
                {allVisibleRows.length > 0
                  ? `No WaterGuru readings in ${activeReadingsWindowLabel}`
                  : hiddenCount > 0
                    ? 'All logged readings are currently hidden'
                    : 'No logged readings yet'}
              </h2>
              <p>
                {allVisibleRows.length > 0 ? (
                  <>
                    Switch to <strong>All Time</strong> to view all {activeCount} logged{' '}
                    {activeCount === 1 ? 'reading' : 'readings'}.
                  </>
                ) : hiddenCount > 0 && isAdmin ? (
                  'Click "Show Hidden" above to inspect or unhide readings.'
                ) : (
                  'WaterGuru Cloud readings will appear here as soon as they are logged.'
                )}
              </p>
              {allVisibleRows.length > 0 && readingsWindow !== 'all' && (
                <button
                  type="button"
                  className="cw-btn-secondary cw-log-reset-window-btn"
                  onClick={() => setReadingsWindow('all')}
                >
                  Show All Time
                </button>
              )}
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
                    <th>Weather</th>
                    <th>Status</th>
                    {onOpenPastReport && <th className="cw-log-report-col">Report</th>}
                    {isAdmin && <th className="cw-log-admin-col">Chart / Log</th>}
                  </tr>
                </thead>
                <tbody>
                  {displayedRows.map((row, idx) => {
                    const rowKey = getLogRowKey(row);
                    const hidden = isRowHidden(row);
                    const doseBadge = getDoseBadgeForRow(row);
                    const rowBusy = isBusy && busyRowKey === rowKey;
                    const prevChronoRow = prevChronoRowMap.get(row) ?? null;
                    const postDoseEval =
                      completions.length > 0
                        ? evaluatePostDoseReading(row, prevChronoRow, completions)
                        : null;
                    const rowWeather = getWeatherForTimestamp(weatherByDate, row.ts, row.label);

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
                        <td className="cw-weather-col">
                          <WeatherSummaryCell weather={rowWeather} />
                        </td>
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
                            {postDoseEval && postDoseEval.status === 'pre_mix_unblended' ? (
                              <>
                                <span
                                  className="badge badge-premix"
                                  title={postDoseEval.summary}
                                >
                                  Pre-Mix / Unblended
                                </span>
                                {row.lowFlow && (
                                  <span className="badge badge-warn">Low Flow</span>
                                )}
                              </>
                            ) : row.suspicious ? (
                              postDoseEval && postDoseEval.status === 'expected_post_dose' ? (
                                <span
                                  className="badge badge-post-dose"
                                  title={postDoseEval.summary}
                                >
                                  Post-Dose Shift
                                </span>
                              ) : (
                                <>
                                  <span
                                    className="badge badge-warn"
                                    title={postDoseEval?.summary || undefined}
                                  >
                                    Suspicious
                                  </span>
                                  {postDoseEval && postDoseEval.status === 'mixing_window' && (
                                    <span
                                      className="badge badge-post-dose-subtle"
                                      title={postDoseEval.summary}
                                    >
                                      Mixing Window
                                    </span>
                                  )}
                                </>
                              )
                            ) : row.lowFlow ? (
                              <span className="badge badge-warn">Low Flow</span>
                            ) : (
                              <span className="badge badge-ok">OK</span>
                            )}
                            {doseBadge && (
                              <span
                                className={`badge ${doseBadge.skipped ? 'badge-skipped' : 'badge-dosed'}`}
                                title={doseBadge.title}
                              >
                                {doseBadge.label}
                              </span>
                            )}
                          </span>
                        </td>
                        {onOpenPastReport && (
                          <td className="nowrap cw-log-report-col">
                            <button
                              type="button"
                              className="cw-log-view-report-btn"
                              onClick={() => onOpenPastReport(row)}
                              title={`View dosing report for ${formatPoolTimestamp(row.ts, row.label)}`}
                            >
                              <FileText size={12} aria-hidden="true" />
                              <span>View Report</span>
                            </button>
                          </td>
                        )}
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
      ) : (
        <div className="cw-dosing-analytics-stack">
          {/* 1. Chemical Consumption Totals & Estimated Spend */}
          <div className="panel cw-analytics-panel">
            <div className="cw-analytics-head">
              <div>
                <h2>Chemical Usage &amp; Estimated Spend</h2>
                <p>
                  Totals calculated from your logged <strong>Mark Complete</strong> entries
                  (Las Vegas bulk supply averages).
                </p>
              </div>
              <div className="cw-analytics-controls">
                <div className="cw-toolbar-group" role="group" aria-label="Dosing Log time window">
                  <span className="cw-toolbar-label">Window</span>
                  {(
                    [
                      { id: '7d', label: '7 Days' },
                      { id: '30d', label: '30 Days' },
                      { id: 'ytd', label: 'YTD' },
                      { id: 'all', label: 'All Time' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`cw-seg-btn${usageWindow === opt.id ? ' active' : ''}`}
                      aria-pressed={usageWindow === opt.id}
                      onClick={() => setUsageWindow(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {usageSummary.items.length === 0 ? (
              <div className="cw-analytics-empty">
                No chemical doses logged in this window yet. Tap <strong>Mark Complete</strong> on
                any Dosing Report step to start tracking chemical consumption and spend.
              </div>
            ) : (
              <>
                <div className="cw-usage-totals-banner">
                  <div className="cw-usage-total-stat">
                    <span className="cw-usage-total-label">Logged Doses</span>
                    <strong className="cw-usage-total-val">{usageSummary.totalDoses}</strong>
                  </div>
                  <div className="cw-usage-total-stat">
                    <span className="cw-usage-total-label">Est. Chemical Spend</span>
                    <strong className="cw-usage-total-val">
                      ${usageSummary.totalEstimatedCost.toFixed(2)}
                    </strong>
                  </div>
                  {usageSummary.annualizedCostEstimate !== null && (
                    <div className="cw-usage-total-stat">
                      <span className="cw-usage-total-label">Projected Annual Rate</span>
                      <strong className="cw-usage-total-val">
                        ~${usageSummary.annualizedCostEstimate}/yr
                      </strong>
                    </div>
                  )}
                </div>

                <div className="cw-usage-grid">
                  {usageSummary.items.map((item) => (
                    <div key={item.kind} className="cw-usage-card">
                      <div className="cw-usage-card-top">
                        <span className="cw-usage-chem">{item.label}</span>
                        <span className="cw-usage-cost">${item.estimatedCost.toFixed(2)}</span>
                      </div>
                      <div className="cw-usage-qty">{item.formattedQuantity}</div>
                      <div className="cw-usage-meta">
                        {item.doseCount} {item.doseCount === 1 ? 'dose' : 'doses'}
                        {item.unitPriceLabel ? ` \u00b7 ${item.unitPriceLabel}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* 2. Dose Effectiveness & Daily Chlorine Demand */}
          <div className="panel cw-analytics-panel">
            <div className="cw-analytics-head">
              <div>
                <h2>Dose Effectiveness &amp; Chlorine Demand</h2>
                <p>
                  Compares logged doses against settled WaterGuru readings (13,440 gal) to catch
                  heat-weakened bleach or rising organic / UV demand early.
                </p>
              </div>
            </div>

            <div className="cw-demand-grid">
              <div className="cw-demand-card">
                <div className="cw-demand-label">Rolling Daily Chlorine Demand</div>
                {analytics.demand30d.doseCount > 0 ? (
                  <>
                    <div className="cw-demand-primary">
                      {analytics.demand14d.avgFlOzPerDay.toFixed(1)} fl oz/day{' '}
                      <span className="cw-demand-sub">
                        ({analytics.demand14d.avgPpmPerDay.toFixed(2)} ppm/day &middot; 14D avg)
                      </span>
                    </div>
                    <div className="cw-demand-meta">
                      30-Day Avg: {analytics.demand30d.avgFlOzPerDay.toFixed(1)} fl oz/day (
                      {analytics.demand30d.avgPpmPerDay.toFixed(2)} ppm/day across{' '}
                      {analytics.demand30d.doseCount}{' '}
                      {analytics.demand30d.doseCount === 1 ? 'dose' : 'doses'})
                    </div>
                  </>
                ) : (
                  <div className="cw-demand-meta">
                    Log liquid chlorine doses over time to track daily chlorine consumption and
                    early algae / UV lamp alerts.
                  </div>
                )}
              </div>

              <div className="cw-demand-card">
                <div className="cw-demand-label">Liquid Chlorine Effectiveness (13,440 gal)</div>
                {analytics.chlorineAvgEfficiencyPct !== null ? (
                  <>
                    <div className="cw-demand-primary">
                      {analytics.chlorineAvgEfficiencyPct}% of expected FC rise
                    </div>
                    <div className="cw-demand-meta">
                      Averaged across {analytics.chlorineEvaluatedCount} recent chlorine{' '}
                      {analytics.chlorineEvaluatedCount === 1 ? 'dose' : 'doses'} with settled
                      post-dose WaterGuru readings.
                    </div>
                  </>
                ) : (
                  <div className="cw-demand-meta">
                    Evaluates automatically once at least one logged chlorine dose has a pre-dose
                    and settled post-dose WaterGuru reading (4&ndash;26 hours later).
                  </div>
                )}
              </div>
            </div>

            {analytics.demand14d.alertNote && (
              <div className="cw-analytics-alert" role="status">
                <strong>High Chlorine Demand Alert:</strong> {analytics.demand14d.alertNote}
              </div>
            )}
            {analytics.bleachPotencyWarning && (
              <div className="cw-analytics-alert" role="status">
                <strong>Bleach Strength Check:</strong> {analytics.bleachPotencyWarning}
              </div>
            )}
          </div>

          {/* 3. Full Dosing History Table */}
          <div className="panel">
            <div className="cw-analytics-table-head">
              <h2>Dosing History Log</h2>
              <span>
                Showing {filteredDoseEntries.length}
                {usageWindow !== 'all' ? ` of ${analytics.entries.length}` : ''} logged{' '}
                {filteredDoseEntries.length === 1 ? 'dose' : 'doses'} ({activeUsageWindowLabel})
                &middot; Newest first &middot; Settled pool response &amp; daily weather
              </span>
            </div>

            {filteredDoseEntries.length === 0 ? (
              <div className="empty-state">
                <h2>
                  {analytics.entries.length > 0
                    ? `No doses logged in ${activeUsageWindowLabel}`
                    : 'No dosing history logged yet'}
                </h2>
                <p>
                  {analytics.entries.length > 0 ? (
                    <>
                      Switch to <strong>All Time</strong> to view all {analytics.entries.length}{' '}
                      logged {analytics.entries.length === 1 ? 'dose' : 'doses'}.
                    </>
                  ) : (
                    <>
                      When you tap <strong>Mark Complete</strong> on a Dosing Report step, the date,
                      time, chemical, exact amount, and who added it will appear here.
                    </>
                  )}
                </p>
                {analytics.entries.length > 0 && usageWindow !== 'all' && (
                  <button
                    type="button"
                    className="cw-btn-secondary cw-log-reset-window-btn"
                    onClick={() => setUsageWindow('all')}
                  >
                    Show All Time
                  </button>
                )}
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date &amp; Time (PT)</th>
                      <th>Chemical</th>
                      <th>Amount Dosed</th>
                      <th>Dosed By</th>
                      <th>Observed Settled Shift</th>
                      <th>Weather</th>
                      <th>Comment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDoseEntries.map((entry, idx) => {
                      const skipped = isSkippedText(entry.record.comment);
                      const cleanComment = stripSkippedPrefix(entry.record.comment);
                      const doseWeather = getWeatherForTimestamp(
                        weatherByDate,
                        entry.completedMs,
                        entry.record.completedAtISO || entry.record.reportTimestamp
                      );
                      return (
                        <tr key={`${entry.record.reportTimestamp}-${entry.record.stepNumber}-${idx}`}>
                          <td className="nowrap">
                            {formatPoolTimestamp(entry.completedMs, entry.record.completedAtISO)}
                          </td>
                          <td>
                            <strong>{entry.record.chemical}</strong>
                          </td>
                          <td className="nowrap">{entry.record.amount || '\u2014'}</td>
                          <td className="nowrap">{entry.record.completedBy || '\u2014'}</td>
                          <td className="nowrap">
                            {skipped ? (
                              <span className="badge badge-skipped">Skipped</span>
                            ) : (
                              formatShiftSummary(entry)
                            )}
                          </td>
                          <td className="cw-weather-col">
                            <WeatherSummaryCell weather={doseWeather} />
                          </td>
                          <td>{cleanComment || '\u2014'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
