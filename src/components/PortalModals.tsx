import { useEffect, useRef, useState } from 'react';

interface PasscodeModalProps {
  open: boolean;
  title?: string;
  description?: string;
  onVerify: (
    passcode: string
  ) => Promise<{ ok: true; editor?: string } | { ok: false; error: string }>;
  onSuccess: (passcode: string, editor: string) => void;
  onCancel: () => void;
}

export function PasscodeModal({
  open,
  title = 'Owner Passcode Required',
  description = 'Enter your ClearWater passcode to unlock editing.',
  onVerify,
  onSuccess,
  onCancel,
}: PasscodeModalProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setValue('');
      setError(null);
      setIsChecking(false);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isChecking) {
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, isChecking, onCancel]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isChecking) return;
    const trimmed = value.trim();
    if (!trimmed) {
      setError('Please enter your passcode.');
      inputRef.current?.focus();
      return;
    }

    setIsChecking(true);
    setError(null);
    const result = await onVerify(trimmed);
    setIsChecking(false);

    if (result.ok) {
      onSuccess(trimmed, result.editor || 'Editor');
      return;
    }

    setError(result.error || 'Incorrect passcode.');
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 10);
  };

  return (
    <div
      id="passcode-modal"
      className="cw-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="passcode-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isChecking) {
          onCancel();
        }
      }}
    >
      <div className="cw-modal-card">
        <h2 id="passcode-modal-title">{title}</h2>
        <p>{description}</p>
        <form onSubmit={handleSubmit} className="cw-modal-form" autoComplete="on">
          <input
            type="text"
            name="username"
            autoComplete="username"
            value="clearwater-editor"
            readOnly
            className="cw-keychain-username"
            tabIndex={-1}
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="password"
            name="password"
            className="cw-edit-input"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Enter passcode"
            autoComplete="current-password"
            disabled={isChecking}
            required
          />
          {error && (
            <div className="cw-modal-error" role="alert">
              {error}
            </div>
          )}
          <div className="cw-modal-actions">
            <button
              type="button"
              className="cw-refresh-btn"
              disabled={isChecking}
              onClick={onCancel}
            >
              Cancel
            </button>
            <button type="submit" className="cw-btn-primary" disabled={isChecking}>
              {isChecking ? 'Checking...' : 'Unlock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ConfirmModalProps {
  open: boolean;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  message,
  confirmLabel = 'Delete',
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onCancel]);

  if (!open) {
    return null;
  }

  return (
    <div
      id="confirm-modal"
      className="cw-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <div className="cw-modal-card">
        <h2 id="confirm-modal-title">Confirm Action</h2>
        <p>{message}</p>
        <div className="cw-modal-actions">
          <button type="button" className="cw-refresh-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="cw-btn-danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
