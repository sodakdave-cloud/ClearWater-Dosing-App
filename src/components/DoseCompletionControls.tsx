import { useEffect, useState } from 'react';
import type { DoseCompletionRecord } from '../services/reorderApi';
import { computeWaitCountdown, type PostDoseEvaluation } from '../utils/dosingAnalytics';
import {
  buildAppleShortcutUrl,
  downloadCalendarAlarmIcs,
  formatLiveClockMs,
  type DosingAlertPrefs,
} from '../utils/dosingAlerts';
import type { DosingWaitSeverity } from '../utils/dosingWait';
import { formatSkippedText, isSkippedText, stripSkippedPrefix } from '../utils/skippedStatus';
import {
  formatPoolTimestamp,
  pacificDateTimeLocalToISO,
  toPacificDateTimeLocalValue,
} from '../utils/time';

export interface ParsedDosingStep {
  stepNumber: number;
  displayStepNumber?: number;
  isPrepStep?: boolean;
  chemical: string;
  amount: string;
  instructions?: string;
}

interface MixingWindowBannerProps {
  completedAtISO?: string;
  completedBy?: string;
  evaluation?: PostDoseEvaluation | null;
}

export function MixingWindowBanner({
  completedAtISO,
  completedBy,
  evaluation,
}: MixingWindowBannerProps) {
  if (evaluation && evaluation.status !== 'none') {
    const toneClass =
      evaluation.status === 'pre_mix_unblended'
        ? ' cw-mixing-banner-premix'
        : evaluation.status === 'expected_post_dose'
          ? ' cw-mixing-banner-expected'
          : evaluation.status === 'opposite_direction'
            ? ' cw-mixing-banner-alert'
            : '';

    return (
      <div className={`cw-mixing-banner${toneClass}`} role="status">
        <div className="cw-mixing-banner-icon" aria-hidden="true">
          {evaluation.status === 'pre_mix_unblended' ? (
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <polyline points="12 8 12 12 14.5 13.5" />
            </svg>
          ) : evaluation.status === 'expected_post_dose' ? (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
          ) : evaluation.status === 'opposite_direction' ? (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          ) : (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          )}
        </div>
        <div className="cw-mixing-banner-body">
          {evaluation.status === 'pre_mix_unblended' && (
            <span className="cw-premix-tag">PRE-MIX / UNBLENDED</span>
          )}{' '}
          <strong>{evaluation.headline}:</strong> {evaluation.summary}
        </div>
      </div>
    );
  }

  if (!completedAtISO) return null;
  const formattedTime = formatPoolTimestamp(completedAtISO, completedAtISO);

  return (
    <div className="cw-mixing-banner" role="status">
      <div className="cw-mixing-banner-icon" aria-hidden="true">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      </div>
      <div className="cw-mixing-banner-body">
        <strong>Post-Dose Mixing Window:</strong> Chemicals were added at{' '}
        <strong>{formattedTime}</strong>
        {completedBy ? (
          <>
            {' '}
            by <strong>{completedBy}</strong>
          </>
        ) : null}
        . Allow full high-speed circulation before acting on transient FC/pH shifts.
      </div>
    </div>
  );
}

interface WaitCountdownBadgeProps {
  prevCompletedAtISO: string;
  waitMinutes: number;
  nominalWaitMinutes?: number;
  severity: DosingWaitSeverity;
  nextAlreadyCompleted?: boolean;
  nextStepLabel?: string;
  alertPrefs?: DosingAlertPrefs;
}

export function WaitCountdownBadge({
  prevCompletedAtISO,
  waitMinutes,
  nominalWaitMinutes,
  severity,
  nextAlreadyCompleted = false,
  nextStepLabel,
  alertPrefs,
}: WaitCountdownBadgeProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  if (nextAlreadyCompleted) {
    return null;
  }

  const countdown = computeWaitCountdown(prevCompletedAtISO, waitMinutes, nowMs);
  if (!countdown) return null;

  const effectiveNominalMinutes = nominalWaitMinutes ?? waitMinutes;
  const isOnRed =
    severity === 'critical' || severity === 'caution' || effectiveNominalMinutes !== 30;
  const remainingMs = Math.max(0, countdown.readyAtMs - nowMs);
  const remainingMins = remainingMs / 60000;
  const liveClock = formatLiveClockMs(remainingMs);
  const actionTitle = nextStepLabel ? `Add ${nextStepLabel}` : 'Next pool chemical step ready';
  const shortcutHref =
    !countdown.isReady && alertPrefs
      ? buildAppleShortcutUrl({
          shortcutName: alertPrefs.shortcutName,
          inputMode: alertPrefs.shortcutInputMode,
          remainingMinutes: remainingMins,
          readyAtLabel: countdown.readyAtLabel,
          title: actionTitle,
          nextActionLabel: nextStepLabel || 'Next chemical step',
        })
      : null;

  return (
    <div
      className={`cw-wait-countdown${countdown.isReady ? ' is-ready' : ' is-waiting'}${isOnRed ? ' on-dark' : ''}`}
      role="status"
    >
      <div className="cw-wait-countdown-main">
        {countdown.isReady ? (
          <>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span>
              Wait complete &middot; Safe to dose (since {countdown.readyAtLabel})
            </span>
          </>
        ) : (
          <>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            <span>
              Safe to dose at <strong>{countdown.readyAtLabel}</strong> &middot;{' '}
              <strong className="cw-wait-countdown-clock">{liveClock}</strong> left
            </span>
          </>
        )}
      </div>
      {!countdown.isReady && (
        <div className="cw-wait-countdown-actions">
          {shortcutHref && (
            <a
              href={shortcutHref}
              className="cw-wait-action-btn"
              title="Launch Apple Shortcut to start an iPhone Clock timer"
            >
              iPhone Timer
            </a>
          )}
          <button
            type="button"
            className="cw-wait-action-btn"
            title="Add a Calendar reminder alarm for when this wait expires"
            onClick={() =>
              downloadCalendarAlarmIcs({
                title: `ClearWater: ${actionTitle}`,
                description: `Wait time finished. Ready for ${nextStepLabel || 'next pool chemical step'}.`,
                fireAtMs: countdown.readyAtMs,
              })
            }
          >
            .ics Alarm
          </button>
        </div>
      )}
    </div>
  );
}

interface StepCompletionControlProps {
  step: ParsedDosingStep;
  completion: DoseCompletionRecord | undefined;
  isUnlocked: boolean;
  isBusy: boolean;
  onRequestUnlock: () => Promise<boolean>;
  onSave: (step: ParsedDosingStep, completedAtISO: string, comment: string) => Promise<boolean>;
  onUndo: (step: ParsedDosingStep) => Promise<boolean>;
}

export function StepCompletionControl({
  step,
  completion,
  isUnlocked,
  isBusy,
  onRequestUnlock,
  onSave,
  onUndo,
}: StepCompletionControlProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [dateTimeVal, setDateTimeVal] = useState<string>('');
  const [commentVal, setCommentVal] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);

  const openForm = async () => {
    setLocalError(null);
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setDateTimeVal(
      completion
        ? toPacificDateTimeLocalValue(completion.completedAtISO)
        : toPacificDateTimeLocalValue(new Date())
    );
    setCommentVal(stripSkippedPrefix(completion?.comment));
    setIsEditing(true);
  };

  const handleCancel = () => {
    setLocalError(null);
    setIsEditing(false);
  };

  const saveWithMode = async (skipped: boolean) => {
    if (isBusy) return;
    const iso = pacificDateTimeLocalToISO(dateTimeVal);
    if (!iso) {
      setLocalError('Please choose a valid Las Vegas date and time.');
      return;
    }
    setLocalError(null);
    const finalComment = skipped
      ? formatSkippedText(commentVal)
      : stripSkippedPrefix(commentVal);
    const saved = await onSave(step, iso, finalComment);
    if (saved) {
      setIsEditing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await saveWithMode(false);
  };

  if (isEditing && isUnlocked) {
    return (
      <form className="cw-dose-inline-form" onSubmit={handleSubmit}>
        <label className="cw-dose-time-label" htmlFor={`cw-dose-dt-${step.stepNumber}`}>
          Added at <span className="cw-dose-tz-tag">(Las Vegas PT)</span>
        </label>
        <div className="cw-dose-inline-row">
          <input
            id={`cw-dose-dt-${step.stepNumber}`}
            type="datetime-local"
            className="cw-dose-datetime-input"
            value={dateTimeVal}
            onChange={(e) => setDateTimeVal(e.target.value)}
            disabled={isBusy}
            required
          />
          <input
            id={`cw-dose-comment-${step.stepNumber}`}
            type="text"
            className="cw-dose-comment-input"
            aria-label="Completion comment (optional)"
            placeholder="Comment or skip reason (optional)"
            value={commentVal}
            onChange={(e) => setCommentVal(e.target.value)}
            maxLength={200}
            disabled={isBusy}
          />
          <button type="submit" className="cw-dose-save-btn" disabled={isBusy}>
            {isBusy ? 'Saving...' : 'Save'}
          </button>
          <button
            type="button"
            className="cw-dose-skip-btn"
            disabled={isBusy}
            onClick={() => void saveWithMode(true)}
          >
            Skipped
          </button>
          <button
            type="button"
            className="cw-dose-cancel-btn"
            disabled={isBusy}
            onClick={handleCancel}
          >
            Cancel
          </button>
        </div>
        {localError && (
          <div className="cw-dose-inline-error" role="alert">
            {localError}
          </div>
        )}
      </form>
    );
  }

  if (completion) {
    const skipped = isSkippedText(completion.comment);
    const displayComment = stripSkippedPrefix(completion.comment);
    return (
      <div className="cw-dose-completed-wrap">
        <div className="cw-dose-completed-bar">
          <span className={`cw-dose-completed-badge${skipped ? ' is-skipped' : ''}`}>
            {skipped ? (
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
              </svg>
            ) : (
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
            <span>
              {skipped ? 'Skipped' : 'Completed'} &middot;{' '}
              {formatPoolTimestamp(completion.completedAtISO)}
              {completion.completedBy ? ` \u00b7 by ${completion.completedBy}` : ''}
            </span>
          </span>
          {isUnlocked && (
            <div className="cw-dose-completed-actions">
              <button
                type="button"
                className="cw-dose-link-btn"
                disabled={isBusy}
                onClick={() => void openForm()}
              >
                Edit
              </button>
              <button
                type="button"
                className="cw-dose-link-btn cw-dose-undo-btn"
                disabled={isBusy}
                onClick={() => void onUndo(step)}
              >
                Undo
              </button>
            </div>
          )}
        </div>
        {displayComment && (
          <div className="cw-dose-completed-comment">
            <strong>{skipped ? 'Reason:' : 'Comment:'}</strong> {displayComment}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="cw-dose-action-row">
      <button
        type="button"
        className={`cw-mark-complete-btn${!isUnlocked ? ' is-guest-disabled' : ''}`}
        disabled={isBusy || !isUnlocked}
        aria-disabled={!isUnlocked || undefined}
        title={!isUnlocked ? 'Sign in to mark complete' : undefined}
        onClick={() => {
          if (!isUnlocked) return;
          void openForm();
        }}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
        <span>Mark Complete</span>
      </button>
    </div>
  );
}

interface MarkAllCompleteButtonProps {
  allCompleted: boolean;
  isOpen: boolean;
  isBusy: boolean;
  isGuestDisabled?: boolean;
  onToggleOpen: () => void;
}

export function MarkAllCompleteButton({
  allCompleted,
  isOpen,
  isBusy,
  isGuestDisabled = false,
  onToggleOpen,
}: MarkAllCompleteButtonProps) {
  return (
    <button
      type="button"
      className={`cw-mark-all-btn${allCompleted ? ' completed' : ''}${isGuestDisabled ? ' is-guest-disabled' : ''}`}
      disabled={isBusy || isGuestDisabled}
      aria-disabled={isGuestDisabled || undefined}
      title={isGuestDisabled ? 'Sign in to mark complete' : undefined}
      aria-expanded={isOpen}
      onClick={() => {
        if (isGuestDisabled) return;
        onToggleOpen();
      }}
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <polyline points="20 6 9 17 4 12" />
      </svg>
      <span>{allCompleted ? 'Update All Times' : 'Mark All Complete'}</span>
    </button>
  );
}

interface MarkAllCompleteFormProps {
  stepCount: number;
  initialValue: string;
  isBusy: boolean;
  statusMessage?: { text: string; isError: boolean } | null;
  onSaveAll: (completedAtISO: string, comment: string) => Promise<boolean>;
  onCancel: () => void;
}

export function MarkAllCompleteForm({
  stepCount,
  initialValue,
  isBusy,
  statusMessage,
  onSaveAll,
  onCancel,
}: MarkAllCompleteFormProps) {
  const [dateTimeVal, setDateTimeVal] = useState<string>(initialValue);
  const [commentVal, setCommentVal] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);

  const saveAllWithMode = async (skipped: boolean) => {
    if (isBusy) return;
    const iso = pacificDateTimeLocalToISO(dateTimeVal);
    if (!iso) {
      setLocalError('Please choose a valid Las Vegas date and time.');
      return;
    }
    setLocalError(null);
    const finalComment = skipped
      ? formatSkippedText(commentVal)
      : stripSkippedPrefix(commentVal);
    await onSaveAll(iso, finalComment);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await saveAllWithMode(false);
  };

  return (
    <form className="cw-dose-all-form" onSubmit={handleSubmit}>
      <label className="cw-dose-time-label" htmlFor="cw-dose-dt-all">
        {stepCount === 1 ? 'Mark 1 step added at' : `Mark all ${stepCount} steps added at`}{' '}
        <span className="cw-dose-tz-tag">(Las Vegas PT)</span>
      </label>
      <div className="cw-dose-inline-row">
        <input
          id="cw-dose-dt-all"
          type="datetime-local"
          className="cw-dose-datetime-input"
          value={dateTimeVal}
          onChange={(e) => setDateTimeVal(e.target.value)}
          disabled={isBusy}
          required
        />
        <input
          id="cw-dose-comment-all"
          type="text"
          className="cw-dose-comment-input"
          aria-label="Comment for all steps (optional)"
          placeholder="Comment or skip reason (optional)"
          value={commentVal}
          onChange={(e) => setCommentVal(e.target.value)}
          maxLength={200}
          disabled={isBusy}
        />
        <button type="submit" className="cw-dose-save-btn" disabled={isBusy}>
          {isBusy ? 'Saving...' : 'Save All'}
        </button>
        <button
          type="button"
          className="cw-dose-skip-btn"
          disabled={isBusy}
          onClick={() => void saveAllWithMode(true)}
        >
          Skipped
        </button>
        <button
          type="button"
          className="cw-dose-cancel-btn"
          disabled={isBusy}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
      {localError && (
        <div className="cw-dose-inline-error" role="alert">
          {localError}
        </div>
      )}
      {statusMessage && (
        <div
          className={`cw-dose-inline-status${statusMessage.isError ? ' error' : ''}`}
          role="status"
        >
          {statusMessage.text}
        </div>
      )}
    </form>
  );
}
