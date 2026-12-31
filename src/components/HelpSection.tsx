import { useMemo, useState } from 'react';
import {
  DESIGN_DOCS,
  DesignDocViewer,
  getDesignDocUrl,
  type DesignDocMeta,
} from './DesignDocViewer';

export type HelpTargetTab =
  | 'report'
  | 'charts'
  | 'comparison'
  | 'equipment'
  | 'maintenance'
  | 'sheet'
  | 'reorder'
  | 'test';

interface HelpSectionProps {
  onNavigateTab: (tab: HelpTargetTab) => void;
}

type HelpCategory = 'all' | 'workflow' | 'chemistry' | 'editing' | 'troubleshooting' | 'docs';

interface WorkflowGuideItem {
  id: string;
  title: string;
  summary: string;
  actionLabel: string;
  targetTab: HelpTargetTab;
  keywords: string;
}

interface ChemistryRow {
  parameter: string;
  target: string;
  adjustment: string;
  notes: string;
}

interface FaqItem {
  id: string;
  category: Exclude<HelpCategory, 'all' | 'docs'>;
  question: string;
  answer: string;
  actionLabel?: string;
  targetTab?: HelpTargetTab;
}

const CATEGORY_TABS: { id: HelpCategory; label: string }[] = [
  { id: 'all', label: 'All Topics' },
  { id: 'workflow', label: 'Daily Workflow' },
  { id: 'chemistry', label: 'Chemistry & Dosing' },
  { id: 'editing', label: 'Editing & Passcode' },
  { id: 'troubleshooting', label: 'Troubleshooting' },
  { id: 'docs', label: 'Design Docs' },
];

const WORKFLOW_ITEMS: WorkflowGuideItem[] = [
  {
    id: 'report',
    title: 'Dosing Report',
    summary:
      'Displays the most recent WaterGuru Cloud reading and highlighted dosing steps for your 13,440-gallon pool in Las Vegas local time (PST/PDT). Mark individual steps—or all steps at once—complete with an editable Pacific Time timestamp (passcode-gated), watch for the Post-Dose Mixing Window banner, toggle Show Paused in the legend bar, and tap any circular i icon or Instructions button for guidance details.',
    actionLabel: 'Open Dosing Report',
    targetTab: 'report',
    keywords:
      'latest report dosing refresh waterguru reading 13440 gallons show paused instructions season safeguard info mark complete mixing window pacific time pst pdt',
  },
  {
    id: 'charts',
    title: 'Pool Health Charts',
    summary:
      'Interactive time-series charts for Free Chlorine, pH, LSI, Alkalinity, Calcium Hardness, CYA, Water Temperature, and Skimmer Flow—all formatted in Las Vegas local time (PST/PDT). Filter by 30D–365D or All, switch Winter/Summer FC bands, and hover any point for exact readings.',
    actionLabel: 'Open Charts',
    targetTab: 'charts',
    keywords: 'charts graphs trend history target band window winter summer svg pacific time pst pdt',
  },
  {
    id: 'sheet',
    title: 'WaterGuru Log',
    summary:
      'Read-only table of logged WaterGuru Cloud readings sorted newest first in Las Vegas local time (PST/PDT), including Low Flow/Suspicious flags, green Dosed completion pill badges, and a direct link to open the full Google Sheet.',
    actionLabel: 'Open WaterGuru Log',
    targetTab: 'sheet',
    keywords: 'waterguru log logger sheet spreadsheet table history log read only dosed badge pacific time pst pdt',
  },
  {
    id: 'reorder',
    title: 'Reorder Consumables',
    summary:
      'Grouped direct links for restocking WaterGuru C5+ cassettes, liquid chlorine, acid, and replacement parts. Unlock with your passcode to add, edit, delete, or drag-and-drop reorder links.',
    actionLabel: 'Open Reorder Consumables',
    targetTab: 'reorder',
    keywords: 'reorder consumables quick reorder links supplies cassettes amazon waterguru edit',
  },
  {
    id: 'reference',
    title: 'Pool Comparison & Equipment Schedule',
    summary:
      '3-way Las Vegas comparison of your Backyard Pool (Ozone/UV, 50 ppm Borates, WaterGuru SENSE S2) against a standard DIY pool and a weekly Las Vegas pool cleaning service, plus full equipment maintenance specs for your Jandy AOP, CL460 filter, heater, AquaLink, and pump.',
    actionLabel: 'Open Pool Comparison',
    targetTab: 'comparison',
    keywords:
      'equipment schedule pool comparison standard diy las vegas pool service jandy pump filter heater ozone uv borates waterguru',
  },
  {
    id: 'test',
    title: 'Tools & Simulator',
    summary:
      'Admin-restricted console for toggling Test Mode, simulating dry-run dosing reports, running WaterGuru Cloud polls, checking Gmail/SMS quotas, rebuilding charts, and verifying Google Apps Script triggers.',
    actionLabel: 'Open Tools & Simulator',
    targetTab: 'test',
    keywords: 'tools test page diagnostics runner test mode sandbox simulator triggers sms email quota passcode',
  },
];

const CHEMISTRY_ROWS: ChemistryRow[] = [
  {
    parameter: 'Free Chlorine (FC)',
    target: '1.2–3.0 ppm (Winter) / 2.5–4.5 ppm (Summer)',
    adjustment: '12.5% Hasachlor Liquid Chlorine',
    notes:
      'Supported by Jandy Ozone + UV AOP system; switches to Summer targets (4.5 ppm top-off after sunset) after 4 consecutive days ≥ 80°F.',
  },
  {
    parameter: 'pH Balance',
    target: '7.2–7.7 Target (7.5–7.7 ideal)',
    adjustment: '31.45% Muriatic Acid',
    notes: 'Add slowly in front of a deep-end return with pump running; never mix with chlorine.',
  },
  {
    parameter: 'Carbonate Alkalinity',
    target: '70–100 ppm (80 ppm ideal)',
    adjustment: 'Baking Soda (up) / Muriatic Acid (down)',
    notes: 'Calculated by subtracting CYA and 50 ppm borate contributions from raw WaterGuru TA.',
  },
  {
    parameter: 'Calcium Hardness (CH)',
    target: '240–300 ppm (270 ppm ideal)',
    adjustment: 'Calcium Chloride / Partial drain',
    notes: 'Protects Las Vegas plaster surfaces from etching or scaling.',
  },
  {
    parameter: 'Cyanuric Acid (CYA)',
    target: '30–50 ppm (40 ppm ideal)',
    adjustment: 'Stabilizer / Partial dilution',
    notes: 'Shields chlorine from UV degradation without over-stabilizing.',
  },
  {
    parameter: 'Langelier Saturation Index (LSI)',
    target: '-0.30 to +0.30 (0.00 balanced)',
    adjustment: 'Balanced via pH, Temp, CH, and Carb Alk',
    notes: 'Negative values risk plaster etching; positive values risk calcium scaling.',
  },
  {
    parameter: 'Borate Buffer',
    target: '50 ppm',
    adjustment: 'Granular Boric Acid',
    notes: 'Stabilizes pH drift and softens water feel.',
  },
  {
    parameter: 'Water Temp & Skimmer Flow',
    target: 'Cold Guard < 65°F · Flow > 2',
    adjustment: 'Check skimmer basket & pump schedule',
    notes: 'Align Clean Mode pump window with WaterGuru test time to avoid low-flow alerts.',
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'faq-passcode-location',
    category: 'editing',
    question: 'How do user passwords, first sign-in setup (Dave, Tim, Paul), and Stay Signed In work?',
    answer:
      'Dave and Tim have Admin access (dosing completion, Quick Reorder editing, and Tools & Simulator diagnostics), while Paul has Dosing access (marking dosing steps complete and viewing reports). On each user’s first sign-in, selecting their name automatically switches to a one-time Create Password form (stored as a salted hash in Apps Script — never in plaintext). Check "Stay signed in on this device (30 days)" to save a revocable device cookie so the header shows who is signed in on future visits without re-entering a password. Open the user avatar menu in the header anytime to sign out.',
  },
  {
    id: 'faq-edit-reorder',
    category: 'editing',
    question: 'How do I add, edit, or reorder Quick Reorder links?',
    answer:
      'Open Utilities → Reorder Consumables and click Edit Links. After signing in, click + Add New to create a link, Edit or Delete on any row, or drag cards (or press ↑ / ↓) to reorder them. Changes save directly to Google Apps Script. Click Done Editing—or switch to another tab—to exit edit mode cleanly.',
    actionLabel: 'Go to Quick Reorder',
    targetTab: 'reorder',
  },
  {
    id: 'faq-edit-tests',
    category: 'editing',
    question: 'How do I customize the diagnostic cards on the Tools & Simulator page?',
    answer:
      'Sign in as an Admin on the Tools & Simulator page, then click Edit Cards in the top-right header. You can add new Apps Script function cards, update descriptions or sections, delete cards, drag-and-drop or arrow-reorder them, or click Reset Defaults to restore the standard functions. Edits save immediately in your browser and automatically sync across devices if getTestCards and saveTestCards are deployed in Apps Script.',
    actionLabel: 'Go to Tools & Simulator',
    targetTab: 'test',
  },
  {
    id: 'faq-test-mode',
    category: 'workflow',
    question: 'How do I test emails or SMS without notifying live recipients?',
    answer:
      'Open Tools & Simulator from the user avatar menu and toggle Test Mode ON before running any email or SMS diagnostic. While Test Mode is ON, notifications route only to your configured test email and phone number. Toggle Test Mode OFF when finished so scheduled live alerts resume normally.',
    actionLabel: 'Open Tools & Simulator',
    targetTab: 'test',
  },
  {
    id: 'faq-suspicious',
    category: 'troubleshooting',
    question: 'Why is a WaterGuru reading flagged as Suspicious or Low Flow?',
    answer:
      'Readings are flagged when skimmer flow drops to 2 or below or when a measurement jumps unexpectedly relative to the previous valid baseline. Check that the skimmer basket is clear, the WaterGuru C5+ cassette is seated properly, and the pump is running during the scheduled test window before adding chemicals.',
    actionLabel: 'Inspect Logger Sheet',
    targetTab: 'sheet',
  },
  {
    id: 'faq-gas-deploy',
    category: 'troubleshooting',
    question: 'Why did my Google Apps Script backend edits not take effect?',
    answer:
      'Saving code in the Apps Script editor does not update your live web app URL. In Apps Script, open Deploy → Manage deployments, click the Edit pencil on your active deployment, choose Version: New version, and click Deploy. Frontend-only changes pushed through GitHub Pages deploy automatically without touching Apps Script.',
  },
  {
    id: 'faq-refresh',
    category: 'troubleshooting',
    question: 'How do I pull a brand-new reading right away?',
    answer:
      'Open the user avatar menu in the top-right corner and click Refresh Data to fetch the newest stored report and log rows immediately. To force Apps Script to poll WaterGuru Cloud right now, open Tools & Simulator from the user avatar menu and run pollWaterGuruCloud() or syncLatestWaterGuruAndSendEmail().',
    actionLabel: 'Go to Dosing Report',
    targetTab: 'report',
  },
  {
    id: 'faq-dosing-safety',
    category: 'chemistry',
    question: 'What is the safest order for adding liquid chlorine and muriatic acid?',
    answer:
      'Always keep the variable-speed pump running when dosing, and pre-dissolve or pre-dilute every chemical separately in a 5-gallon bucket of pool water first. Add 12.5% liquid chlorine and 31.45% muriatic acid separately—never mix them or pour them in the same spot—wait at least 30 minutes of full circulation between additions, and rinse the bucket thoroughly afterward.',
  },
];

export function HelpSection({ onNavigateTab }: HelpSectionProps) {
  const [activeCategory, setActiveCategory] = useState<HelpCategory>('all');
  const [query, setQuery] = useState('');
  const [selectedDoc, setSelectedDoc] = useState<DesignDocMeta | null>(null);
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({
    'faq-passcode-location': true,
  });

  const normalizedQuery = query.trim().toLowerCase();

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const filteredWorkflow = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'workflow') return [];
    if (!normalizedQuery) return WORKFLOW_ITEMS;
    return WORKFLOW_ITEMS.filter((item) =>
      `${item.title} ${item.summary} ${item.keywords}`.toLowerCase().includes(normalizedQuery)
    );
  }, [activeCategory, normalizedQuery]);

  const filteredChemistry = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'chemistry') return [];
    if (!normalizedQuery) return CHEMISTRY_ROWS;
    return CHEMISTRY_ROWS.filter((row) =>
      `${row.parameter} ${row.target} ${row.adjustment} ${row.notes}`
        .toLowerCase()
        .includes(normalizedQuery)
    );
  }, [activeCategory, normalizedQuery]);

  const showEditingGuide = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'editing') return false;
    if (!normalizedQuery) return true;
    const editingCorpus =
      'passcode script properties edit links quick reorder drag drop arrow test cards edit mode lock session memory reset defaults';
    return editingCorpus.includes(normalizedQuery);
  }, [activeCategory, normalizedQuery]);

  const filteredFaqs = useMemo(() => {
    if (activeCategory === 'docs') return [];
    return FAQ_ITEMS.filter((item) => {
      if (activeCategory !== 'all' && item.category !== activeCategory) return false;
      if (!normalizedQuery) return true;
      return `${item.question} ${item.answer}`.toLowerCase().includes(normalizedQuery);
    });
  }, [activeCategory, normalizedQuery]);

  const filteredDocs = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'docs') return [];
    if (!normalizedQuery) return DESIGN_DOCS;
    return DESIGN_DOCS.filter((doc) =>
      `${doc.title} ${doc.scope} ${doc.summary} ${doc.keywords}`
        .toLowerCase()
        .includes(normalizedQuery)
    );
  }, [activeCategory, normalizedQuery]);

  const hasAnyResults =
    filteredWorkflow.length > 0 ||
    filteredChemistry.length > 0 ||
    showEditingGuide ||
    filteredFaqs.length > 0 ||
    filteredDocs.length > 0;

  return (
    <div className="cw-help-wrap">
      <div className="cw-help-header">
        <div>
          <h1>ClearWater Dosing Help &amp; Reference</h1>
          <p>
            Backyard Pool &middot; 13,440 gal &middot; Portal guide, chemistry targets, editing
            controls, and troubleshooting
          </p>
        </div>
      </div>

      <div className="cw-help-panel">
        {selectedDoc ? (
          <DesignDocViewer
            doc={selectedDoc}
            onClose={() => setSelectedDoc(null)}
            onSelectDoc={(nextDoc) => setSelectedDoc(nextDoc)}
          />
        ) : (
          <>
            <div className="cw-help-toolbar">
              <div className="cw-help-search-wrap">
                <label htmlFor="cw-help-search" className="cw-sr-only">
                  Search help topics
                </label>
                <input
                  id="cw-help-search"
                  type="search"
                  className="cw-help-search"
                  placeholder="Search dosing targets, passcode, charts, design docs..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <div className="cw-help-tabs" role="tablist" aria-label="Help categories">
                {CATEGORY_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeCategory === tab.id}
                    className={`cw-seg-btn${activeCategory === tab.id ? ' active' : ''}`}
                    onClick={() => setActiveCategory(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

        {!hasAnyResults ? (
          <div className="cw-help-empty">
            <h2>No matching help topics</h2>
            <p>
              Nothing matched &ldquo;{query.trim()}&rdquo;. Try searching for chlorine, pH,
              passcode, charts, or test mode.
            </p>
            <button
              type="button"
              className="cw-refresh-btn"
              onClick={() => {
                setQuery('');
                setActiveCategory('all');
              }}
            >
              Reset Search &amp; Filters
            </button>
          </div>
        ) : (
          <div className="cw-help-sections">
            {filteredWorkflow.length > 0 && (
              <section className="cw-help-section" aria-labelledby="help-sec-workflow">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-workflow">01. Portal Tour &amp; Daily Workflow</h2>
                  <p>
                    Each page connects to your live WaterGuru Cloud feed and Google Apps Script
                    backend—no separate logins required for read-only views.
                  </p>
                </div>

                <div className="cw-help-guide-grid">
                  {filteredWorkflow.map((item) => (
                    <div key={item.id} className="cw-help-guide-item">
                      <h3>{item.title}</h3>
                      <p>{item.summary}</p>
                      <button
                        type="button"
                        className="cw-help-inline-link"
                        onClick={() => onNavigateTab(item.targetTab)}
                      >
                        {item.actionLabel} &rarr;
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {filteredChemistry.length > 0 && (
              <section className="cw-help-section" aria-labelledby="help-sec-chemistry">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-chemistry">02. Chemistry Targets &amp; Dosing Rules (13,440 gal)</h2>
                  <p>
                    All automated dosing recommendations use your 13,440-gallon uniform-depth
                    plaster volume with 50 ppm borates and Jandy Ozone/UV sanitation.
                  </p>
                </div>

                <div className="cw-table-wrap">
                  <table className="cw-table cw-help-table">
                    <thead>
                      <tr>
                        <th>Parameter</th>
                        <th>Target Range</th>
                        <th>Primary Adjustment</th>
                        <th>Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredChemistry.map((row) => (
                        <tr key={row.parameter}>
                          <td>
                            <strong>{row.parameter}</strong>
                          </td>
                          <td className="cw-tabular">{row.target}</td>
                          <td>{row.adjustment}</td>
                          <td>{row.notes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {showEditingGuide && (
              <section className="cw-help-section" aria-labelledby="help-sec-editing">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-editing">03. Passcode, Quick Reorder &amp; Test Card Editing</h2>
                  <p>
                    Write actions and diagnostics are gated behind one shared owner passcode
                    verified directly by Google Apps Script.
                  </p>
                </div>

                <ol className="cw-help-steps">
                  <li>
                    <strong>Unlocking Edit Mode:</strong> Click <em>Edit Links</em> on Quick Reorder
                    or sign in on the Tools &amp; Simulator page. Your session token is stored securely
                    only for the active tab and is never saved to browser storage.
                  </li>
                  <li>
                    <strong>Adding &amp; Updating Items:</strong> Use <em>+ Add New</em> or{' '}
                    <em>+ Add Test Card</em> to open the form, or click <em>Edit</em> on any item to
                    update it in place. Required fields and link URLs (<code>https://</code>) are
                    validated before saving.
                  </li>
                  <li>
                    <strong>Reordering &amp; Deleting:</strong> Drag any card onto another card (or
                    click the <em>&uarr;</em> / <em>&darr;</em> buttons) to reorder immediately with
                    automatic rollback if saving fails. Deleting always asks for confirmation first.
                  </li>
                  <li>
                    <strong>Exiting Cleanly:</strong> Click <em>Done Editing</em>—or simply switch
                    to another navigation tab—to close the form and return to normal read-only view.
                  </li>
                </ol>
              </section>
            )}

            {filteredFaqs.length > 0 && (
              <section className="cw-help-section" aria-labelledby="help-sec-faq">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-faq">04. Frequently Asked Questions &amp; Troubleshooting</h2>
                  <p>Quick answers for common sensor alerts, deployments, and testing workflows.</p>
                </div>

                <div className="cw-faq-list">
                  {filteredFaqs.map((faq) => {
                    const isOpen = Boolean(openFaqIds[faq.id] || normalizedQuery);
                    return (
                      <div key={faq.id} className="cw-faq-item">
                        <button
                          type="button"
                          className="cw-faq-trigger"
                          aria-expanded={isOpen}
                          aria-controls={`faq-panel-${faq.id}`}
                          onClick={() => toggleFaq(faq.id)}
                        >
                          <span>{faq.question}</span>
                          <span className="cw-faq-chevron" aria-hidden="true">
                            {isOpen ? '\u2212' : '+'}
                          </span>
                        </button>
                        {isOpen && (
                          <div id={`faq-panel-${faq.id}`} className="cw-faq-body">
                            <p>{faq.answer}</p>
                            {faq.actionLabel && faq.targetTab && (
                              <button
                                type="button"
                                className="cw-help-inline-link"
                                onClick={() => onNavigateTab(faq.targetTab!)}
                              >
                                {faq.actionLabel} &rarr;
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {filteredDocs.length > 0 && (
              <section className="cw-help-section" aria-labelledby="help-sec-docs">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-docs">05. Project Design Documentation</h2>
                  <p>
                    ClearWater Dosing technical specs plus live hub architecture fetched directly
                    from <code>sodakdave.com/DESIGN.md</code> as the single source of truth.
                  </p>
                </div>

                <div className="cw-hub-pointer-row">
                  <span>Parent Hub Links:</span>
                  <a
                    href="https://sodakdave.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cw-help-ext-link"
                  >
                    sodakdave.com &#8599;
                  </a>
                  <span aria-hidden="true">&middot;</span>
                  <a
                    href="https://sodakdave.com/#projects"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cw-help-ext-link"
                  >
                    Projects &#8599;
                  </a>
                  <span aria-hidden="true">&middot;</span>
                  <a
                    href="https://sodakdave.com/#ideas"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cw-help-ext-link"
                  >
                    Ideas &#8599;
                  </a>
                  <span aria-hidden="true">&middot;</span>
                  <a
                    href="https://sodakdave.com/#tasks"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cw-help-ext-link"
                  >
                    Tasks &#8599;
                  </a>
                </div>

                <div className="cw-help-guide-grid">
                  {filteredDocs.map((doc) => (
                    <div key={doc.id} className="cw-help-guide-item">
                      <div className="cw-doc-meta-line">{doc.scope}</div>
                      <h3>{doc.title}</h3>
                      <p>{doc.summary}</p>
                      <div className="cw-doc-link-row">
                        <button
                          type="button"
                          className="cw-help-inline-link"
                          onClick={() => {
                            setSelectedDoc(doc);
                            window.scrollTo(0, 0);
                          }}
                        >
                          {doc.externalUrl ? 'Read Live Doc \u2192' : 'Read Document \u2192'}
                        </button>
                        <a
                          href={getDesignDocUrl(doc)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="cw-doc-raw-link"
                        >
                          {doc.externalUrl ? 'sodakdave.com/DESIGN.md' : doc.file} &#8599;
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
          </>
        )}
      </div>
    </div>
  );
}
