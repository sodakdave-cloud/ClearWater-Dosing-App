import { useState } from 'react';
import type { DoseCompletionRecord } from '../services/reorderApi';
import {
  formatPoolTimestamp,
  pacificDateTimeLocalToISO,
  toPacificDateTimeLocalValue,
} from '../utils/time';

export interface ParsedDosingStep {
  stepNumber: number;
  chemical: string;
  amount: string;
}

interface MixingWindowBannerProps {
  completedAtISO: string;
  completedBy?: string;
}

export function MixingWindowBanner({ completedAtISO, completedBy }: MixingWindowBannerProps) {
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
    setCommentVal(completion?.comment || '');
    setIsEditing(true);
  };

  const handleCancel = () => {
    setLocalError(null);
    setIsEditing(false);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBusy) return;
    const iso = pacificDateTimeLocalToISO(dateTimeVal);
    if (!iso) {
      setLocalError('Please choose a valid Las Vegas date and time.');
      return;
    }
    setLocalError(null);
    const saved = await onSave(step, iso, commentVal.trim());
    if (saved) {
      setIsEditing(false);
    }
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
            placeholder="Comment (optional, e.g. split dose, pump on high)"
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
    return (
      <div className="cw-dose-completed-wrap">
        <div className="cw-dose-completed-bar">
          <span className="cw-dose-completed-badge">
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
            <span>
              Completed &middot; {formatPoolTimestamp(completion.completedAtISO)}
              {completion.completedBy ? ` \u00b7 by ${completion.completedBy}` : ''}
            </span>
          </span>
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
        </div>
        {completion.comment && (
          <div className="cw-dose-completed-comment">
            <strong>Comment:</strong> {completion.comment}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="cw-dose-action-row">
      <button
        type="button"
        className="cw-mark-complete-btn"
        disabled={isBusy}
        onClick={() => void openForm()}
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
  onToggleOpen: () => void;
}

export function MarkAllCompleteButton({
  allCompleted,
  isOpen,
  isBusy,
  onToggleOpen,
}: MarkAllCompleteButtonProps) {
  return (
    <button
      type="button"
      className={`cw-mark-all-btn${allCompleted ? ' completed' : ''}`}
      disabled={isBusy}
      aria-expanded={isOpen}
      onClick={onToggleOpen}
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

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBusy) return;
    const iso = pacificDateTimeLocalToISO(dateTimeVal);
    if (!iso) {
      setLocalError('Please choose a valid Las Vegas date and time.');
      return;
    }
    setLocalError(null);
    await onSaveAll(iso, commentVal.trim());
  };

  return (
    <form className="cw-dose-all-form" onSubmit={handleSubmit}>
      <label className="cw-dose-time-label" htmlFor="cw-dose-dt-all">
        Mark all {stepCount} steps added at <span className="cw-dose-tz-tag">(Las Vegas PT)</span>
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
          placeholder="Comment (optional)"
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
