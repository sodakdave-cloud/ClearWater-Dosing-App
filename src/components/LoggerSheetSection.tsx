import { useMemo } from 'react';
import { toSafeHttpUrl } from '../utils/sanitize';
import type { ChartPoint } from './ChartsSection';
import { PrintButton } from './PrintButton';

interface LoggerSheetSectionProps {
  points: ChartPoint[];
  sheetUrl: string | null;
}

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

export function LoggerSheetSection({ points, sheetUrl }: LoggerSheetSectionProps) {
  const newestFirst = useMemo(() => [...points].sort((a, b) => b.ts - a.ts), [points]);
  const safeSheetUrl = toSafeHttpUrl(sheetUrl ?? undefined);

  return (
    <div className="cw-sheet-wrap">
      <div className="header">
        <div>
          <h1>WaterGuru Cloud Log (Read-Only)</h1>
          <p>
            Showing latest {newestFirst.length} of {newestFirst.length} logged readings (newest
            first)
          </p>
        </div>
        <div className="cw-header-actions">
          <span className="readonly-pill">Read-Only Log</span>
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
        {newestFirst.length === 0 ? (
          <div className="empty-state">
            <h2>No logged readings yet</h2>
            <p>WaterGuru Cloud readings will appear here as soon as they are logged.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Timestamp</th>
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
                </tr>
              </thead>
              <tbody>
                {newestFirst.map((row, idx) => (
                  <tr key={`${row.ts}-${idx}`}>
                    <td className="nowrap">{row.label}</td>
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
                      {row.suspicious ? (
                        <span className="badge badge-warn">Suspicious</span>
                      ) : row.lowFlow ? (
                        <span className="badge badge-warn">Low Flow</span>
                      ) : (
                        <span className="badge badge-ok">OK</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
