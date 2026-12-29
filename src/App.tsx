import { useCallback, useEffect, useRef, useState } from 'react';
import {
  sanitizeReportHtml,
  sanitizeSheetHtml,
  scaleReportTo13440Gallons,
  stripChemistryRangesSection,
  toSafeHttpUrl,
} from './utils/sanitize';

type TabName =
  | 'report'
  | 'charts'
  | 'comparison'
  | 'equipment'
  | 'sheet'
  | 'reorder'
  | 'test';

interface PortalData {
  poolName?: string;
  volumeGallons?: string | number;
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
}

const GAS_HOST = 'script.google.com';
const CW_STAGING_ID = 'AKfycbyDEWwtB4FDJBLBJKbYCnmCYQrdGpUlEF6J9TOo12cy2eDrGjEYGVmyS3DaDTrgWg15';
const API_URL = 'https://' + GAS_HOST + '/macros/s/' + CW_STAGING_ID + '/exec?format=json&env=staging';
const FALLBACK_CHARTS_URL = 'https://' + GAS_HOST + '/macros/s/' + CW_STAGING_ID + '/exec?page=charts&env=staging';
const FALLBACK_REORDER_URL = 'https://' + GAS_HOST + '/macros/s/' + CW_STAGING_ID + '/exec?page=reorder&env=staging';
const FALLBACK_TEST_PAGE_URL = 'https://' + GAS_HOST + '/macros/s/' + CW_STAGING_ID + '/exec?page=test&env=staging';

const SUBMENU_TABS: TabName[] = ['comparison', 'equipment', 'sheet', 'reorder'];

function formatPoolGallons(rawVolume: string | number | undefined): string {
  const normalized = String(rawVolume ?? '').replace(/,/g, '').trim();
  if (!normalized || normalized === '13000') {
    return '13,440';
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num.toLocaleString('en-US') : String(rawVolume);
}

export default function App() {
  const [currentTab, setCurrentTab] = useState<TabName>('report');
  const [activeView, setActiveView] = useState<TabName | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [poolSubtitle, setPoolSubtitle] = useState<string>('Backyard Pool \u00b7 13,440 gal');
  const [reportMeta, setReportMeta] = useState<string>('');
  const [reportHtml, setReportHtml] = useState<string>('');
  const [hasLoadedReport, setHasLoadedReport] = useState<boolean>(false);

  const [chartsFrameSrc, setChartsFrameSrc] = useState<string>('');
  const [reorderFrameSrc, setReorderFrameSrc] = useState<string>('');
  const [testFrameSrc, setTestFrameSrc] = useState<string>('');
  const [sheetHtml, setSheetHtml] = useState<string>('');
  const [isSheetLoading, setIsSheetLoading] = useState<boolean>(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [uploadFormUrl, setUploadFormUrl] = useState<string | null>('#');

  const dropdownRef = useRef<HTMLDetailsElement | null>(null);
  const currentTabRef = useRef<TabName>('report');
  const chartsUrlRef = useRef<string>(FALLBACK_CHARTS_URL);
  const reorderPageUrlRef = useRef<string>(FALLBACK_REORDER_URL);
  const testPageUrlRef = useRef<string>(FALLBACK_TEST_PAGE_URL);
  const hasLoadedSheetRef = useRef<boolean>(false);
  const retryTimerRef = useRef<number | null>(null);

  const closeDropdown = useCallback(() => {
    const dropdown = dropdownRef.current;
    if (dropdown && dropdown.hasAttribute('open')) {
      dropdown.removeAttribute('open');
    }
  }, []);

  const loadSheetHtml = useCallback(async () => {
    setIsSheetLoading(true);
    setSheetError(null);
    try {
      const res = await fetch('/api/sheet-html', { cache: 'no-store' });
      const data: { ok?: boolean; html?: string; error?: string } = await res.json();
      if (!res.ok || !data.ok || typeof data.html !== 'string') {
        throw new Error(data.error || 'HTTP ' + res.status);
      }
      setSheetHtml(sanitizeSheetHtml(data.html));
      hasLoadedSheetRef.current = true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setSheetError('Unable to load Logger Sheet (' + message + ').');
    } finally {
      setIsSheetLoading(false);
    }
  }, []);

  const showTab = useCallback(
    (tabName: TabName) => {
      currentTabRef.current = tabName;
      setCurrentTab(tabName);
      setActiveView(tabName);

      if (tabName === 'charts' && chartsUrlRef.current) {
        setChartsFrameSrc((prev) => (prev ? prev : chartsUrlRef.current));
      }
      if (tabName === 'reorder' && reorderPageUrlRef.current) {
        setReorderFrameSrc((prev) => (prev ? prev : reorderPageUrlRef.current));
      }
      if (tabName === 'test' && testPageUrlRef.current) {
        setTestFrameSrc((prev) => (prev ? prev : testPageUrlRef.current));
      }
      if (tabName === 'sheet' && !hasLoadedSheetRef.current) {
        loadSheetHtml();
      }

      closeDropdown();
      window.scrollTo(0, 0);
    },
    [closeDropdown, loadSheetHtml]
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
          setPoolSubtitle(p.poolName + ' \u00b7 ' + formatPoolGallons(p.volumeGallons) + ' gal');
        }

        setReportMeta(
          (p.latestReportName || 'Latest Report') +
            (p.latestReportDate ? ' \u00b7 ' + p.latestReportDate : '')
        );
        setReportHtml(
          p.latestReportHtml
            ? scaleReportTo13440Gallons(
                stripChemistryRangesSection(sanitizeReportHtml(p.latestReportHtml))
              )
            : ''
        );
        setHasLoadedReport(true);

        const resolvedChartsUrl = toSafeHttpUrl(p.chartsPageUrl) || FALLBACK_CHARTS_URL;
        chartsUrlRef.current = resolvedChartsUrl;
        if (currentTabRef.current === 'charts') {
          setChartsFrameSrc(resolvedChartsUrl);
        }

        const safeUploadUrl = toSafeHttpUrl(p.uploadFormUrl);
        setUploadFormUrl(safeUploadUrl);

        const resolvedReorderUrl = toSafeHttpUrl(p.reorderPageUrl) || FALLBACK_REORDER_URL;
        reorderPageUrlRef.current = resolvedReorderUrl;
        if (currentTabRef.current === 'reorder') {
          setReorderFrameSrc(resolvedReorderUrl);
        }

        const safeTestPageUrl = toSafeHttpUrl(p.testPageUrl) || FALLBACK_TEST_PAGE_URL;
        testPageUrlRef.current = safeTestPageUrl;
        if (currentTabRef.current === 'test') {
          setTestFrameSrc(safeTestPageUrl);
        }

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
          <div className="cw-gas-frame-wrap">
            <iframe
              id="cw-charts-frame"
              title="Pool Chemistry Charts"
              className="cw-gas-frame"
              loading="lazy"
              src={chartsFrameSrc || undefined}
            />
          </div>
        </section>

        <section
          id="view-test"
          className={`cw-view${activeView === 'test' ? ' active' : ''}`}
        >
          <div className="cw-gas-frame-wrap">
            <iframe
              id="cw-test-frame"
              title="ClearWater Test Page"
              className="cw-gas-frame"
              loading="lazy"
              src={testFrameSrc || undefined}
            />
          </div>
        </section>

        <section
          id="view-sheet"
          className={`cw-view${activeView === 'sheet' ? ' active' : ''}`}
        >
          <div className="cw-status-bar">
            <span>WaterGuru Cloud Log (HTML Read-Only)</span>
            <button
              type="button"
              className="cw-refresh-btn"
              onClick={loadSheetHtml}
              disabled={isSheetLoading}
            >
              {isSheetLoading ? 'Refreshing...' : 'Refresh Log'}
            </button>
          </div>
          {isSheetLoading && !sheetHtml ? (
            <div className="cw-loading">Loading WaterGuru Cloud Log...</div>
          ) : sheetError ? (
            <div className="cw-error-box">{sheetError}</div>
          ) : (
            <div
              id="cw-sheet-container"
              className="cw-sheet-wrap"
              dangerouslySetInnerHTML={{ __html: sheetHtml }}
            />
          )}
        </section>

        <section
          id="view-report"
          className={`cw-view${activeView === 'report' ? ' active' : ''}`}
        >
          <div className="cw-status-bar">
            <span id="cw-report-meta">{reportMeta}</span>
            <button
              type="button"
              className="cw-refresh-btn"
              onClick={() => loadPortalData(0)}
            >
              Refresh Data
            </button>
          </div>
          {hasLoadedReport && reportHtml ? (
            <div
              id="cw-report-container"
              className="cw-report-wrap"
              dangerouslySetInnerHTML={{ __html: reportHtml }}
            />
          ) : (
            <div id="cw-report-container" className="cw-report-wrap">
              {hasLoadedReport ? (
                <div className="cw-card">
                  <p>No report generated yet.</p>
                </div>
              ) : null}
            </div>
          )}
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
          <div className="cw-gas-frame-wrap">
            <iframe
              id="cw-reorder-frame"
              title="Quick Reorder Links"
              className="cw-gas-frame"
              loading="lazy"
              src={reorderFrameSrc || undefined}
            />
          </div>
        </section>
      </main>
    </>
  );
}
