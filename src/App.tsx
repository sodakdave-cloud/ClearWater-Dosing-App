import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ChartsSection,
  type ChartPoint,
  type ChartRowsPayload,
} from './components/ChartsSection';
import { HelpSection } from './components/HelpSection';
import { LoggerSheetSection } from './components/LoggerSheetSection';
import { QuickReorderSection } from './components/QuickReorderSection';
import { TestPageSection } from './components/TestPageSection';
import { normalizeReorderLinks, type ReorderLinkItem } from './services/reorderApi';
import {
  sanitizeReportHtml,
  scaleReportTo13440Gallons,
  stripChemistryRangesSection,
  tagInactiveCardBars,
  toSafeHttpUrl,
} from './utils/sanitize';

type TabName =
  | 'report'
  | 'charts'
  | 'comparison'
  | 'equipment'
  | 'sheet'
  | 'reorder'
  | 'test'
  | 'help';

interface PortalData {
  poolName?: string;
  volumeGallons?: string | number;
  testMode?: boolean;
  latestReportName?: string;
  latestReportDate?: string;
  latestReportHtml?: string;
  chartsPageUrl?: string;
  sheetPageUrl?: string;
  reorderPageUrl?: string;
  testPageUrl?: string;
  sheetUrl?: string;
  uploadFormUrl?: string;
}

interface PortalResponse {
  ok?: boolean;
  error?: string;
  portalData?: PortalData;
  chartRows?: ChartRowsPayload;
  reorderLinks?: unknown;
  reorder_links?: unknown;
}

const GAS_HOST = 'script.google.com';
const CW_STAGING_ID = 'AKfycbx3csKZQwhAd0Wjs90Q0737oQS4B5aDSdXO2D1KIABdGb1HJC-wO-i2v9gJ4AqnxB5U';
const API_URL = 'https://' + GAS_HOST + '/macros/s/' + CW_STAGING_ID + '/exec?format=json&env=staging';

const SUBMENU_TABS: TabName[] = ['comparison', 'equipment', 'sheet', 'reorder'];

function formatPoolGallons(rawVolume: string | number | undefined): string {
  const normalized = String(rawVolume ?? '').replace(/,/g, '').trim();
  if (!normalized || normalized === '13000') {
    return '13,440';
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num.toLocaleString('en-US') : String(rawVolume);
}

function computeSeasonStats(points: ChartPoint[] | undefined): {
  latestTempF: number | null;
  consecutiveSummerDays: number | null;
} {
  if (!points || points.length === 0) {
    return { latestTempF: null, consecutiveSummerDays: null };
  }

  const byDay = new Map<string, { ts: number; tempF: number }>();
  for (const pt of points) {
    if (typeof pt.tempF !== 'number' || !Number.isFinite(pt.tempF)) continue;
    const key = pt.shortDate || String(pt.ts);
    const existing = byDay.get(key);
    if (!existing || pt.ts > existing.ts) {
      byDay.set(key, { ts: pt.ts, tempF: pt.tempF });
    }
  }

  const daily = Array.from(byDay.values()).sort((a, b) => b.ts - a.ts);
  if (daily.length === 0) {
    return { latestTempF: null, consecutiveSummerDays: null };
  }

  let consecutiveSummerDays = 0;
  for (const day of daily) {
    if (day.tempF >= 80) {
      consecutiveSummerDays += 1;
    } else {
      break;
    }
  }

  return {
    latestTempF: daily[0].tempF,
    consecutiveSummerDays,
  };
}

export default function App() {
  const [currentTab, setCurrentTab] = useState<TabName>('report');
  const [activeView, setActiveView] = useState<TabName | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [poolName, setPoolName] = useState<string>('Backyard Pool');
  const [poolSubtitle, setPoolSubtitle] = useState<string>('Backyard Pool \u00b7 13,440 gal');
  const [reportMeta, setReportMeta] = useState<string>('');
  const [reportHtml, setReportHtml] = useState<string>('');
  const [hasLoadedReport, setHasLoadedReport] = useState<boolean>(false);

  const [chartRows, setChartRows] = useState<ChartRowsPayload | null>(null);
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const [reorderLinks, setReorderLinks] = useState<ReorderLinkItem[] | null>(null);
  const [uploadFormUrl, setUploadFormUrl] = useState<string | null>('#');
  const [initialTestMode, setInitialTestMode] = useState<boolean>(false);
  const [showAllCardDetails, setShowAllCardDetails] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('cw_show_all_card_details') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleShowAllCardDetails = useCallback((checked: boolean) => {
    setShowAllCardDetails(checked);
    try {
      window.localStorage.setItem('cw_show_all_card_details', String(checked));
    } catch {
      // Ignore storage failures in restricted browsing modes
    }
  }, []);

  const dropdownRef = useRef<HTMLDetailsElement | null>(null);
  const reportContainerRef = useRef<HTMLDivElement | null>(null);
  const currentTabRef = useRef<TabName>('report');
  const retryTimerRef = useRef<number | null>(null);
  const [legendToggleSlot, setLegendToggleSlot] = useState<HTMLElement | null>(null);

  const reportMarkup = useMemo(() => ({ __html: reportHtml }), [reportHtml]);

  useLayoutEffect(() => {
    const slot = reportContainerRef.current?.querySelector<HTMLElement>('#cw-legend-toggle-slot') ?? null;
    setLegendToggleSlot(slot);
  }, [reportHtml, hasLoadedReport]);

  const handleReportClick = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;

    const instrBtn = target?.closest<HTMLButtonElement>('.cw-instructions-btn');
    if (instrBtn) {
      const card = instrBtn.closest('.cw-dosing-card');
      if (!card) return;
      const isOpen = card.classList.toggle('cw-instructions-open');
      instrBtn.setAttribute('aria-expanded', String(isOpen));
      return;
    }

    const btn = target?.closest<HTMLButtonElement>('.cw-card-info-btn');
    if (!btn) return;
    const card = btn.closest('.cw-chem-card, .cw-safeguard-card');
    if (!card) return;
    const isOpen = card.classList.toggle('cw-info-open');
    btn.setAttribute('aria-expanded', String(isOpen));
    btn.setAttribute('title', isOpen ? 'Hide info' : 'More info');
  }, []);

  const closeDropdown = useCallback(() => {
    const dropdown = dropdownRef.current;
    if (dropdown && dropdown.hasAttribute('open')) {
      dropdown.removeAttribute('open');
    }
  }, []);

  const showTab = useCallback(
    (tabName: TabName) => {
      currentTabRef.current = tabName;
      setCurrentTab(tabName);
      setActiveView(tabName);
      closeDropdown();
      window.scrollTo(0, 0);
    },
    [closeDropdown]
  );

  const loadPortalData = useCallback(
    async (retryCount?: number) => {
      const attempt = retryCount || 0;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }

      setIsLoading(true);
      setErrorMsg(null);

      try {
        const res = await fetch(API_URL, { redirect: 'follow', cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data: PortalResponse = await res.json();
        setIsLoading(false);

        if (!data || !data.ok || !data.portalData) {
          throw new Error(data && data.error ? data.error : 'Invalid response payload');
        }

        const p = data.portalData;
        if (p.poolName) {
          setPoolName(p.poolName);
          setPoolSubtitle(p.poolName + ' \u00b7 ' + formatPoolGallons(p.volumeGallons) + ' gal');
        }

        setReportMeta(
          (p.latestReportName || 'Latest Report') +
            (p.latestReportDate ? ' \u00b7 ' + p.latestReportDate : '')
        );
        const seasonStats = computeSeasonStats(data.chartRows?.points);
        setReportHtml(
          p.latestReportHtml
            ? tagInactiveCardBars(
                scaleReportTo13440Gallons(
                  stripChemistryRangesSection(sanitizeReportHtml(p.latestReportHtml))
                ),
                seasonStats
              )
            : ''
        );
        setHasLoadedReport(true);

        setChartRows(data.chartRows ?? null);
        setSheetUrl(toSafeHttpUrl(p.sheetUrl));
        setUploadFormUrl(toSafeHttpUrl(p.uploadFormUrl));
        setReorderLinks(normalizeReorderLinks(data.reorder_links ?? data.reorderLinks));
        setInitialTestMode(Boolean(p.testMode));

        showTab(currentTabRef.current);
      } catch (err) {
        if (attempt < 2) {
          retryTimerRef.current = window.setTimeout(() => {
            loadPortalData(attempt + 1);
          }, 800);
          return;
        }
        setIsLoading(false);
        const message = err instanceof Error ? err.message : String(err);
        setErrorMsg(
          'Unable to load ClearWater Dosing report (' +
            message +
            '). Click Refresh Data to try again.'
        );
      }
    },
    [showTab]
  );

  useEffect(() => {
    loadPortalData(0);

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        loadPortalData(0);
      }
    };

    const handleDocumentClick = (e: MouseEvent) => {
      const dropdown = dropdownRef.current;
      if (dropdown && dropdown.hasAttribute('open') && !dropdown.contains(e.target as Node)) {
        dropdown.removeAttribute('open');
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('click', handleDocumentClick);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('click', handleDocumentClick);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
    };
  }, [loadPortalData]);

  const isSubmenuActive = SUBMENU_TABS.includes(currentTab);

  return (
    <>
      <header className="cw-topbar">
        <div className="cw-topbar-inner">
          <div className="cw-brand-row">
            <a href="https://sodakdave.com" className="cw-home-btn">
              &larr; sodakdave.com
            </a>
            <div>
              <div className="cw-title">ClearWater Dosing</div>
              <div className="cw-subtitle" id="cw-pool-subtitle">
                {poolSubtitle}
              </div>
            </div>
          </div>
          <nav className="cw-nav-row" aria-label="Portal pages">
            <button
              type="button"
              id="tab-report"
              className={`cw-nav-btn${currentTab === 'report' ? ' active' : ''}`}
              onClick={() => showTab('report')}
            >
              Latest Report
            </button>
            <button
              type="button"
              id="tab-charts"
              className={`cw-nav-btn${currentTab === 'charts' ? ' active' : ''}`}
              onClick={() => showTab('charts')}
            >
              Charts
            </button>
            <details className="cw-dropdown" id="cw-ref-dropdown" ref={dropdownRef}>
              <summary
                id="tab-ref-group"
                className={`cw-nav-btn${isSubmenuActive ? ' active' : ''}`}
              >
                Reports &amp; Reference &#9662;
              </summary>
              <div className="cw-dropdown-menu">
                <a
                  href="#comparison"
                  id="tab-comparison"
                  className={currentTab === 'comparison' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('comparison');
                  }}
                >
                  Pool Comparison
                </a>
                <a
                  href="#equipment"
                  id="tab-equipment"
                  className={currentTab === 'equipment' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('equipment');
                  }}
                >
                  Equipment Schedule
                </a>
                <a
                  href="#sheet"
                  id="tab-sheet"
                  className={currentTab === 'sheet' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('sheet');
                  }}
                >
                  Logger Sheet
                </a>
                <a
                  href="#reorder"
                  id="tab-reorder"
                  className={currentTab === 'reorder' ? 'active' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    showTab('reorder');
                  }}
                >
                  Quick Reorder
                </a>
              </div>
            </details>
            {uploadFormUrl !== null && (
              <a
                id="nav-upload-link"
                href={uploadFormUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="cw-nav-btn"
              >
                Upload Screenshot &#8599;
              </a>
            )}
            <button
              type="button"
              id="tab-test"
              className={`cw-nav-btn${currentTab === 'test' ? ' active' : ''}`}
              onClick={() => showTab('test')}
            >
              Test Page
            </button>
            <button
              type="button"
              id="tab-help"
              className={`cw-nav-btn${currentTab === 'help' ? ' active' : ''}`}
              onClick={() => showTab('help')}
            >
              Help
            </button>
          </nav>
        </div>
      </header>

      <main className="cw-main">
        <div id="cw-loading" className={`cw-loading${isLoading ? '' : ' cw-hidden'}`}>
          Loading latest pool chemistry &amp; dosing report...
        </div>
        <div id="cw-error" className={`cw-error-box${errorMsg ? '' : ' cw-hidden'}`}>
          {errorMsg}
        </div>

        <section
          id="view-charts"
          className={`cw-view${activeView === 'charts' ? ' active' : ''}`}
        >
          <ChartsSection chartRows={chartRows} poolName={poolName} />
        </section>

        <section
          id="view-test"
          className={`cw-view${activeView === 'test' ? ' active' : ''}`}
        >
          <TestPageSection
            poolName={poolName}
            initialTestMode={initialTestMode}
            isActive={activeView === 'test'}
          />
        </section>

        <section
          id="view-sheet"
          className={`cw-view${activeView === 'sheet' ? ' active' : ''}`}
        >
          <LoggerSheetSection points={chartRows?.points ?? []} sheetUrl={sheetUrl} />
        </section>

        <section
          id="view-report"
          className={`cw-view${activeView === 'report' ? ' active' : ''}`}
        >
          {hasLoadedReport && reportHtml ? (
            <>
              <div
                ref={reportContainerRef}
                id="cw-report-container"
                className={`cw-report-wrap${showAllCardDetails ? '' : ' cw-hide-inactive-bars'}`}
                onClick={handleReportClick}
                dangerouslySetInnerHTML={reportMarkup}
              />
              {legendToggleSlot
                ? createPortal(
                    <button
                      id="cw-show-all-card-details"
                      type="button"
                      className={`cw-paused-toggle-btn${showAllCardDetails ? ' active' : ''}`}
                      aria-pressed={showAllCardDetails}
                      onClick={() => handleToggleShowAllCardDetails(!showAllCardDetails)}
                    >
                      Show Paused
                    </button>,
                    legendToggleSlot
                  )
                : null}
            </>
          ) : (
            <div id="cw-report-container" className="cw-report-wrap">
              {hasLoadedReport ? (
                <div className="cw-card">
                  <p>No report generated yet.</p>
                </div>
              ) : null}
            </div>
          )}
          <div className="cw-report-footer">
            {reportMeta ? (
              <span className="cw-report-footer-meta" id="cw-report-meta">
                {reportMeta}
              </span>
            ) : (
              <span />
            )}
            <div className="cw-status-actions">
              {!legendToggleSlot && hasLoadedReport && reportHtml ? (
                <button
                  id="cw-show-all-card-details"
                  type="button"
                  className={`cw-paused-toggle-btn${showAllCardDetails ? ' active' : ''}`}
                  aria-pressed={showAllCardDetails}
                  onClick={() => handleToggleShowAllCardDetails(!showAllCardDetails)}
                >
                  Show Paused
                </button>
              ) : null}
              <button
                type="button"
                className="cw-refresh-btn"
                onClick={() => loadPortalData(0)}
              >
                Refresh Data
              </button>
            </div>
          </div>
        </section>

        <section
          id="view-comparison"
          className={`cw-view${activeView === 'comparison' ? ' active' : ''}`}
        >
          <div className="cw-card">
            <h1>Pool vs. Spa Chemistry Profile</h1>
            <p>
              Quick comparison of sanitation and water balance targets across your pool and spa
              systems.
            </p>
            <div className="cw-table-wrap">
              <table className="cw-table">
                <thead>
                  <tr>
                    <th>Attribute</th>
                    <th>Backyard Pool (Las Vegas)</th>
                    <th>Hot Tub / Spa</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>Volume</strong>
                    </td>
                    <td>13,440 gallons (Uniform Depth)</td>
                    <td>225 gallons</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Primary Sanitizer</strong>
                    </td>
                    <td>12.5% Hasachlor Liquid Chlorine + Jandy Ozone/UV</td>
                    <td>FROG Serene Floating Bromine System</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>pH Target</strong>
                    </td>
                    <td>7.5&ndash;7.7 (31.45% Muriatic Acid)</td>
                    <td>7.4&ndash;7.6 (Dry Acid / pH Decrease)</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Borate Buffer</strong>
                    </td>
                    <td>50 ppm (Granular Boric Acid)</td>
                    <td>50 ppm (Hot Tub Borate Powder)</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Monitoring</strong>
                    </td>
                    <td>WaterGuru SENSE S2 (C5+ Cassette)</td>
                    <td>WaterGuru SENSE S3 Solar</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section
          id="view-equipment"
          className={`cw-view${activeView === 'equipment' ? ' active' : ''}`}
        >
          <div className="cw-card">
            <h1>Pool Equipment &amp; Maintenance Reference</h1>
            <p>
              13,440-gallon uniform-depth outdoor plaster pool with spa-to-pool spillover (Las
              Vegas, NV).
            </p>
            <div className="cw-table-wrap">
              <table className="cw-table">
                <thead>
                  <tr>
                    <th>System</th>
                    <th>Model / Specification</th>
                    <th>Replacement / Maintenance</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>Water Monitor</strong>
                    </td>
                    <td>WaterGuru SENSE S2</td>
                    <td>WaterGuru Cassette C5+ (3-pack)</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Sanitation (AOP)</strong>
                    </td>
                    <td>Jandy JAOPX200 Ozone + UV (215 mg/hr)</td>
                    <td>2&times; Jandy Kit R0991800 UV lamps</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Cartridge Filter</strong>
                    </td>
                    <td>Jandy CL460 (460 sq. ft., 150 GPM max)</td>
                    <td>4&times; Jandy R0554600 replacement cartridges</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Heater</strong>
                    </td>
                    <td>Jandy JXiQ400NK (400,000 BTU Natural Gas)</td>
                    <td>Annual burner &amp; header inspection</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Automation &amp; Valves</strong>
                    </td>
                    <td>Jandy AquaLink RS (6612F) + iAquaLink 3.0 (iQ30)</td>
                    <td>2&times; Jandy JVA2444 24 VAC valve actuators</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Variable-Speed Pump</strong>
                    </td>
                    <td>Century M48AB29A04 / Hayward SP3220Z1ECM3 (2.70 THP)</td>
                    <td>Scheduled Clean Mode aligned with WaterGuru test window</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section
          id="view-reorder"
          className={`cw-view${activeView === 'reorder' ? ' active' : ''}`}
        >
          <QuickReorderSection
            links={reorderLinks}
            isActive={activeView === 'reorder'}
            onLinksChange={setReorderLinks}
          />
        </section>

        <section
          id="view-help"
          className={`cw-view${activeView === 'help' ? ' active' : ''}`}
        >
          <HelpSection onNavigateTab={(tab) => showTab(tab)} />
        </section>
      </main>
    </>
  );
}
