import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Mail, Send } from 'lucide-react';
import type { SandboxEmailPayload } from '../services/reorderApi';
import type { SimulatedReportResult } from './ReportSimulatorCard';
import { getDosingWaitGuidance } from '../utils/dosingWait';

interface SandboxEmailModalProps {
  open: boolean;
  poolName: string;
  modeLabel: string;
  report: SimulatedReportResult | null;
  isBusy: boolean;
  statusMessage: { text: string; isError: boolean; notDeployed?: boolean } | null;
  onSend: (params: {
    to: string;
    subject: string;
    note: string;
    payload: SandboxEmailPayload;
  }) => Promise<boolean>;
  onClose: () => void;
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateRecipientList(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null; // Blank = use Apps Script default CW_TEST_RECIPIENT_EMAIL
  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.length > 5) {
    return 'Enter up to 5 comma-separated email addresses.';
  }
  for (const addr of parts) {
    if (!SIMPLE_EMAIL_RE.test(addr)) {
      return `Invalid email address: "${addr}"`;
    }
  }
  return null;
}

function buildDefaultSubject(poolName: string, report: SimulatedReportResult): string {
  const prefix = report.suspiciousTriggered
    ? '[SANDBOX] [SUSPICIOUS DATA]'
    : report.overallStatus === 'balanced'
      ? '[SANDBOX] [BALANCED]'
      : '[SANDBOX] [DOSING NEEDED]';
  return `${prefix} ClearWater Dosing Report — ${poolName || 'Backyard Pool'}`;
}

function buildPlainTextBody(
  poolName: string,
  modeLabel: string,
  report: SimulatedReportResult,
  note: string
): string {
  const v = report.parsedValues;
  const lsiStr = `${v.lsi >= 0 ? '+' : ''}${v.lsi.toFixed(2)}`;
  const lines: string[] = [
    `ClearWater Dosing Report — SANDBOX DRY-RUN (${modeLabel})`,
    `${poolName || 'Backyard Pool'} · 13,440 gal · ${report.activeSeason} Season`,
    `Simulated Reading: ${report.generatedAtLabel}`,
    'Note: Sandbox dry-run email only — WaterGuru Log, Charts, and history were not modified.',
  ];

  if (note.trim()) {
    lines.push('', `Admin Note: ${note.trim()}`);
  }

  lines.push(
    '',
    `Status: ${report.overallHeadline}`,
    report.overallSummary,
    '',
    '--- Simulated WaterGuru Chemistry ---',
    `Free Chlorine (FC): ${v.fc.toFixed(1)} ppm`,
    `pH: ${v.ph.toFixed(2)}`,
    `Total Alkalinity (Raw): ${Math.round(v.ta)} ppm (Carb Alk: ${v.carbAlk} ppm)`,
    `Calcium Hardness (CH): ${Math.round(v.ch)} ppm`,
    `Cyanuric Acid (CYA): ${Math.round(v.cya)} ppm`,
    `Water Temp: ${Math.round(v.tempF)}°F | Skimmer Flow: ${v.flow.toFixed(1)}`,
    `LSI: ${lsiStr} | Borates: ${Math.round(v.borates)} ppm | TDS: ${Math.round(v.tds)} ppm`
  );

  if (report.safeguards.length > 0) {
    lines.push('', '--- Safeguards & Flags ---');
    for (const s of report.safeguards) {
      lines.push(`• ${s}`);
    }
  }

  lines.push('', `--- Recommended Dosing Plan (${report.activeSeason}) ---`);
  if (report.steps.length === 0) {
    lines.push('All chemistry balanced — no chemicals needed.');
  } else {
    lines.push(
      'Before Adding Chemicals: Set the pool into Cleaning Mode (high-speed pump circulation) while adding chemicals and keep it running for 30 minutes after your final addition (standard dosing window: 5:00 PM – 10:00 PM PT).'
    );
    const priorChemicals: string[] = [];
    for (let i = 0; i < report.steps.length; i += 1) {
      const step = report.steps[i];
      if (i > 0) {
        const prevStep = report.steps[i - 1];
        const wait = getDosingWaitGuidance(
          prevStep.chemical,
          step.chemical,
          priorChemicals.slice(0, -1)
        );
        if (wait) {
          lines.push(`  ⏱ ${wait.title}: ${wait.detail}`);
        }
        if (i === 1) {
          lines.push(
            'While Waiting: Skim floating debris with the leaf net and brush pool walls, steps, and tile line if time allows.'
          );
        }
      }
      lines.push(
        `Step ${step.stepNumber} · ${step.category} (${step.reason})`,
        `  ${step.chemical} — ${step.amount}`,
        `  ${step.instructions}`
      );
      priorChemicals.push(step.chemical);
    }
    if (report.steps.length === 1) {
      lines.push(
        'Final Step: Skim floating debris with the leaf net and brush pool walls, steps, and tile line if time allows.'
      );
    }
  }

  return lines.join('\n');
}

export function SandboxEmailModal({
  open,
  poolName,
  modeLabel,
  report,
  isBusy,
  statusMessage,
  onSend,
  onClose,
}: SandboxEmailModalProps) {
  const [toInput, setToInput] = useState('');
  const [subjectInput, setSubjectInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !report) return;
    setSubjectInput(buildDefaultSubject(poolName, report));
    setValidationError(null);
    setCopied(false);
  }, [open, poolName, report]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, isBusy, onClose]);

  const plainTextBody = useMemo(() => {
    if (!report) return '';
    return buildPlainTextBody(poolName, modeLabel, report, noteInput);
  }, [modeLabel, noteInput, poolName, report]);

  const mailtoHref = useMemo(() => {
    const cleanTo = toInput.trim();
    const subject = subjectInput.trim() || 'ClearWater Sandbox Dosing Report';
    return `mailto:${encodeURIComponent(cleanTo)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(plainTextBody)}`;
  }, [plainTextBody, subjectInput, toInput]);

  if (!open || !report) {
    return null;
  }

  const v = report.parsedValues;
  const lsiStr = `${v.lsi >= 0 ? '+' : ''}${v.lsi.toFixed(2)}`;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBusy) return;

    const toErr = validateRecipientList(toInput);
    if (toErr) {
      setValidationError(toErr);
      return;
    }

    const cleanSubject = subjectInput.trim();
    if (!cleanSubject) {
      setValidationError('Subject is required.');
      return;
    }

    setValidationError(null);

    const payload: SandboxEmailPayload = {
      poolName: poolName || 'Backyard Pool',
      modeLabel,
      generatedAt: report.generatedAtLabel,
      overallStatus: report.overallStatus,
      overallHeadline: report.overallHeadline,
      overallSummary: report.overallSummary,
      activeSeason: report.activeSeason,
      coldGuardActive: report.coldGuardActive,
      lowFlowDetected: report.lowFlowDetected,
      suspiciousTriggered: report.suspiciousTriggered,
      values: { ...report.parsedValues },
      steps: report.steps.map((s) => ({
        stepNumber: s.stepNumber,
        category: s.category,
        chemical: s.chemical,
        amount: s.amount,
        reason: s.reason,
        instructions: s.instructions,
      })),
      safeguards: [...report.safeguards],
    };

    await onSend({
      to: toInput.trim(),
      subject: cleanSubject,
      note: noteInput.trim(),
      payload,
    });
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(
        `Subject: ${subjectInput.trim()}\n\n${plainTextBody}`
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setValidationError('Clipboard copy failed in this browser. Use Open in Mail App instead.');
    }
  };

  return (
    <div
      id="sandbox-email-modal"
      className="cw-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sandbox-email-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div className="cw-modal-card cw-sandbox-email-modal">
        <div className="cw-sandbox-email-header">
          <Mail size={18} aria-hidden="true" className="cw-sim-icon" />
          <div>
            <h2 id="sandbox-email-modal-title">Send Sandbox Report Email</h2>
            <p>
              Email this dry-run dosing report via Apps Script without modifying WaterGuru Log,
              Charts, or saved history.
            </p>
          </div>
        </div>

        <div className="cw-sandbox-email-summary">
          <span className="cw-sim-sandbox-pill">{report.overallHeadline}</span>
          <div className="cw-sandbox-email-metrics">
            FC {v.fc.toFixed(1)} &middot; pH {v.ph.toFixed(2)} &middot; Carb Alk {v.carbAlk} &middot;
            CH {Math.round(v.ch)} &middot; CYA {Math.round(v.cya)} &middot; {Math.round(v.tempF)}
            &deg;F &middot; LSI {lsiStr}
            {report.coldGuardActive ? ' · Cold Guard Active' : ''}
          </div>
        </div>

        {(validationError || statusMessage) && (
          <div
            role="status"
            className={`cw-status-banner${
              validationError || statusMessage?.isError ? ' error' : ''
            }`}
          >
            {validationError || statusMessage?.text}
          </div>
        )}

        <form onSubmit={handleSubmit} className="cw-sandbox-email-form">
          <div className="cw-sandbox-email-field">
            <label htmlFor="cw-sandbox-email-to">Recipient Email (optional)</label>
            <input
              id="cw-sandbox-email-to"
              type="text"
              className="cw-edit-input"
              value={toInput}
              onChange={(e) => setToInput(e.target.value)}
              placeholder="Leave blank for Apps Script CW_TEST_RECIPIENT_EMAIL, or enter email(s)"
              maxLength={200}
              disabled={isBusy}
            />
          </div>

          <div className="cw-sandbox-email-field">
            <label htmlFor="cw-sandbox-email-subject">Subject</label>
            <input
              id="cw-sandbox-email-subject"
              type="text"
              className="cw-edit-input"
              value={subjectInput}
              onChange={(e) => setSubjectInput(e.target.value)}
              maxLength={160}
              required
              disabled={isBusy}
            />
          </div>

          <div className="cw-sandbox-email-field">
            <label htmlFor="cw-sandbox-email-note">Optional Note (included in email)</label>
            <input
              id="cw-sandbox-email-note"
              type="text"
              className="cw-edit-input"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="e.g., Testing Cold-Water Safeguard formatting"
              maxLength={240}
              disabled={isBusy}
            />
          </div>

          <div className="cw-sandbox-email-footer">
            <div className="cw-sandbox-email-fallbacks">
              <a
                href={mailtoHref}
                className="cw-refresh-btn cw-sandbox-email-alt-btn"
                title="Compose this sandbox report in your default email client"
              >
                <ExternalLink size={13} aria-hidden="true" />
                Open in Mail App
              </a>
              <button
                type="button"
                className="cw-refresh-btn cw-sandbox-email-alt-btn"
                onClick={() => {
                  void handleCopySummary();
                }}
              >
                {copied ? (
                  <>
                    <Check size={13} aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy size={13} aria-hidden="true" />
                    Copy Text
                  </>
                )}
              </button>
            </div>

            <div className="cw-modal-actions">
              <button
                type="button"
                className="cw-refresh-btn"
                onClick={onClose}
                disabled={isBusy}
              >
                Close
              </button>
              <button type="submit" className="cw-btn-primary cw-sim-run-btn" disabled={isBusy}>
                <Send size={14} aria-hidden="true" />
                {isBusy ? 'Sending...' : 'Send via Apps Script'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
