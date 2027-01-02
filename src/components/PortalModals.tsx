import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import {
  getAuthUsersAction,
  setInitialPasswordAction,
  verifyPasscodeAction,
  type AuthCheckSuccess,
  type AuthUserSummary,
} from '../services/reorderApi';
import { formatRoleLabel, type EditorSession } from '../utils/editorSession';
import {
  bumpDateBuildVersion,
  bumpSemver,
  normalizeVersionString,
} from '../utils/appVersion';
import { toSafeHttpUrl } from '../utils/sanitize';

export interface AuthSignInFormProps {
  /** Whether the form is currently visible/active (triggers focus & user list refresh). */
  active: boolean;
  /** Restrict user picker to Admin accounts (Dave & Tim) when appropriate. */
  adminOnly?: boolean;
  submitLabel?: string;
  showCancel?: boolean;
  onVerify?: (
    passcode: string,
    rememberDevice: boolean,
    user?: string
  ) => Promise<AuthCheckSuccess | { ok: false; error: string }>;
  onSuccess: (session: EditorSession) => void;
  onCancel?: () => void;
}

const DEFAULT_AUTH_USERS: AuthUserSummary[] = [
  { name: 'Dave', role: 'admin', hasPassword: true },
  { name: 'Tim', role: 'admin', hasPassword: true },
  { name: 'Paul', role: 'dosing', hasPassword: true },
];

export function AuthSignInForm({
  active,
  adminOnly = false,
  submitLabel = 'Sign In',
  showCancel = false,
  onVerify = verifyPasscodeAction,
  onSuccess,
  onCancel,
}: AuthSignInFormProps) {
  const [users, setUsers] = useState<AuthUserSummary[]>(DEFAULT_AUTH_USERS);
  const [backendSupportsAccounts, setBackendSupportsAccounts] = useState<boolean>(false);
  const [manualSetupMode, setManualSetupMode] = useState<boolean>(false);
  const [setupCodeRequired, setSetupCodeRequired] = useState(false);
  const [selectedUserName, setSelectedUserName] = useState<string>('Dave');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [rememberDevice, setRememberDevice] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  const primaryInputRef = useRef<HTMLInputElement | null>(null);

  const visibleUsers = useMemo(() => {
    const source = users.length > 0 ? users : DEFAULT_AUTH_USERS;
    if (!adminOnly) return source;
    const admins = source.filter((u) => u.role === 'admin');
    return admins.length > 0 ? admins : source;
  }, [users, adminOnly]);

  const selectedUser = useMemo(() => {
    return (
      visibleUsers.find((u) => u.name.toLowerCase() === selectedUserName.toLowerCase()) ??
      visibleUsers[0]
    );
  }, [visibleUsers, selectedUserName]);

  const isFirstSignIn = Boolean(
    selectedUser && (backendSupportsAccounts ? !selectedUser.hasPassword : manualSetupMode)
  );

  useEffect(() => {
    if (!active) {
      setPassword('');
      setConfirmPassword('');
      setSetupCode('');
      setManualSetupMode(false);
      setError(null);
      setIsChecking(false);
      return;
    }

    let mounted = true;
    void getAuthUsersAction().then((res) => {
      if (!mounted) return;
      if (res.ok && res.users.length > 0) {
        setUsers(res.users);
        setBackendSupportsAccounts(true);
        setSetupCodeRequired(res.setupCodeRequired);
        setSelectedUserName((prev) => {
          const candidates = adminOnly ? res.users.filter((u) => u.role === 'admin') : res.users;
          const pool = candidates.length > 0 ? candidates : res.users;
          if (prev && pool.some((u) => u.name.toLowerCase() === prev.toLowerCase())) {
            return prev;
          }
          return pool[0]?.name ?? 'Dave';
        });
      } else {
        setUsers(DEFAULT_AUTH_USERS);
        setBackendSupportsAccounts(false);
        setSetupCodeRequired(false);
      }
    });

    const timer = window.setTimeout(() => {
      primaryInputRef.current?.focus();
    }, 25);

    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, [active, adminOnly]);

  const handleSelectUser = (name: string) => {
    setSelectedUserName(name);
    setPassword('');
    setConfirmPassword('');
    setSetupCode('');
    setError(null);
    window.setTimeout(() => {
      primaryInputRef.current?.focus();
    }, 15);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isChecking) return;

    const trimmedPassword = password.trim();

    if (isFirstSignIn && selectedUser) {
      if (trimmedPassword.length < 6) {
        setError('Please choose a password with at least 6 characters.');
        primaryInputRef.current?.focus();
        return;
      }
      if (trimmedPassword !== confirmPassword.trim()) {
        setError('Passwords do not match. Please re-enter to confirm.');
        return;
      }
      if (setupCodeRequired && !setupCode.trim()) {
        setError('Please enter the one-time setup code.');
        return;
      }

      setIsChecking(true);
      setError(null);
      const result = await setInitialPasswordAction({
        user: selectedUser.name,
        password: trimmedPassword,
        rememberDevice,
        setupCode: setupCodeRequired ? setupCode.trim() : undefined,
      });
      setIsChecking(false);

      if (result.ok) {
        const session: EditorSession = {
          editor: result.editor || selectedUser.name,
          role: result.role,
          ...(result.token ? { token: result.token } : { passcode: trimmedPassword }),
          ...(result.expiresAt ? { expiresAt: result.expiresAt } : {}),
          rememberDevice: Boolean(rememberDevice && result.token),
        };
        onSuccess(session);
        return;
      }

      const rawErr = result.error || 'Unable to set initial password.';
      if (/unknown action|returned html instead of json/i.test(rawErr)) {
        setError(
          'First-time password setup is not deployed in Apps Script yet. Copy the updated Code.gs handlers from Help → Design Docs → GAS API and redeploy.'
        );
      } else {
        setError(rawErr);
      }
      return;
    }

    if (!trimmedPassword) {
      setError('Please enter your password.');
      primaryInputRef.current?.focus();
      return;
    }

    setIsChecking(true);
    setError(null);
    const result = await onVerify(trimmedPassword, rememberDevice, selectedUser?.name);
    setIsChecking(false);

    if (result.ok) {
      const resolvedEditor =
        result.editor && result.editor !== 'Owner' && result.editor !== 'Editor'
          ? result.editor
          : selectedUser?.name || result.editor || 'Editor';
      const resolvedRole =
        !backendSupportsAccounts && selectedUser?.role === 'dosing' ? 'dosing' : result.role;
      const session: EditorSession = {
        editor: resolvedEditor,
        role: resolvedRole,
        ...(result.token ? { token: result.token } : { passcode: trimmedPassword }),
        ...(result.expiresAt ? { expiresAt: result.expiresAt } : {}),
        rememberDevice: Boolean(rememberDevice && result.token),
      };
      onSuccess(session);
      return;
    }

    setError(result.error || 'Incorrect password.');
    window.setTimeout(() => {
      primaryInputRef.current?.focus();
      primaryInputRef.current?.select();
    }, 10);
  };

  const keychainUsername = selectedUser
    ? `clearwater-${selectedUser.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`
    : 'clearwater-editor';

  return (
    <form onSubmit={handleSubmit} className="cw-modal-form" autoComplete="on">
      <div className="cw-user-picker" role="radiogroup" aria-label="Select user">
        {visibleUsers.map((user) => {
          const isSelected = selectedUser?.name === user.name;
          return (
            <button
              key={user.name}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={isChecking}
              className={`cw-user-chip${isSelected ? ' active' : ''}`}
              onClick={() => handleSelectUser(user.name)}
            >
              <span className="cw-user-chip-name">{user.name}</span>
              <span className="cw-user-chip-meta">
                {formatRoleLabel(user.role)}
                {backendSupportsAccounts && !user.hasPassword && (
                  <span className="cw-user-chip-setup"> &middot; Set up</span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {isFirstSignIn && selectedUser && (
        <div className="cw-first-signin-banner" role="status">
          <strong>First sign-in for {selectedUser.name}:</strong> Create your personal password
          below ({formatRoleLabel(selectedUser.role)} access).
        </div>
      )}

      <input
        type="text"
        name="username"
        autoComplete="username"
        value={keychainUsername}
        readOnly
        className="cw-keychain-username"
        tabIndex={-1}
        aria-hidden="true"
      />

      <div className="cw-auth-field-stack">
        {isFirstSignIn && setupCodeRequired && (
          <input
            type="text"
            name="setupCode"
            className="cw-edit-input"
            value={setupCode}
            onChange={(e) => setSetupCode(e.target.value)}
            placeholder="Enter one-time setup code"
            autoComplete="one-time-code"
            disabled={isChecking}
            required
          />
        )}

        <input
          ref={primaryInputRef}
          type="password"
          name={isFirstSignIn ? 'new-password' : 'password'}
          className="cw-edit-input"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={
            isFirstSignIn
              ? 'Create a new password (min 6 characters)'
              : selectedUser
                ? `Enter ${selectedUser.name}'s password`
                : 'Enter your passcode'
          }
          autoComplete={isFirstSignIn ? 'new-password' : 'current-password'}
          minLength={isFirstSignIn ? 6 : undefined}
          disabled={isChecking}
          required
        />

        {isFirstSignIn && (
          <input
            type="password"
            name="confirm-password"
            className="cw-edit-input"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm your new password"
            autoComplete="new-password"
            minLength={6}
            disabled={isChecking}
            required
          />
        )}
      </div>

      <label className="cw-remember-row">
        <input
          type="checkbox"
          checked={rememberDevice}
          onChange={(e) => setRememberDevice(e.target.checked)}
          disabled={isChecking}
        />
        <span>Stay signed in on this device (30 days)</span>
      </label>

      {!backendSupportsAccounts && (
        <button
          type="button"
          className="cw-auth-mode-toggle"
          disabled={isChecking}
          onClick={() => {
            setManualSetupMode((prev) => !prev);
            setPassword('');
            setConfirmPassword('');
            setError(null);
          }}
        >
          {manualSetupMode
            ? 'Already have a password? Sign in'
            : `First time signing in as ${selectedUser?.name}? Set your password`}
        </button>
      )}

      {error && (
        <div className="cw-modal-error" role="alert">
          {error}
        </div>
      )}

      <div className="cw-modal-actions">
        {showCancel && onCancel && (
          <button
            type="button"
            className="cw-refresh-btn"
            disabled={isChecking}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
        <button type="submit" className="cw-btn-primary" disabled={isChecking}>
          {isChecking
            ? isFirstSignIn
              ? 'Saving...'
              : 'Checking...'
            : isFirstSignIn
              ? 'Set Password & Sign In'
              : submitLabel}
        </button>
      </div>
    </form>
  );
}

interface PasscodeModalProps {
  open: boolean;
  title?: string;
  description?: string;
  adminOnly?: boolean;
  onVerify?: (
    passcode: string,
    rememberDevice: boolean,
    user?: string
  ) => Promise<AuthCheckSuccess | { ok: false; error: string }>;
  onSuccess: (session: EditorSession) => void;
  onCancel: () => void;
}

export function PasscodeModal({
  open,
  title = 'ClearWater Sign In',
  description = 'Select your name to sign in or set your password on first visit.',
  adminOnly = false,
  onVerify = verifyPasscodeAction,
  onSuccess,
  onCancel,
}: PasscodeModalProps) {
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
      id="passcode-modal"
      className="cw-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="passcode-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <div className="cw-modal-card">
        <h2 id="passcode-modal-title">{title}</h2>
        <p>{description}</p>
        <AuthSignInForm
          active={open}
          adminOnly={adminOnly}
          showCancel
          onVerify={onVerify}
          onSuccess={onSuccess}
          onCancel={onCancel}
        />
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

interface ContentEditModalProps {
  target: import('../utils/contentOverrides').ContentEditTarget | null;
  isBusy: boolean;
  statusMessage?: { text: string; isError: boolean } | null;
  onSave: (key: string, value: string, label: string) => Promise<boolean>;
  onReset: (key: string, label: string) => Promise<boolean>;
  onCancel: () => void;
}

export function ContentEditModal({
  target,
  isBusy,
  statusMessage,
  onSave,
  onReset,
  onCancel,
}: ContentEditModalProps) {
  const [draft, setDraft] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!target) {
      setDraft('');
      setLocalError(null);
      return;
    }
    setDraft(target.currentValue);
    setLocalError(null);
    const timer = window.setTimeout(() => {
      if (target.kind === 'url') {
        urlInputRef.current?.focus();
        urlInputRef.current?.select();
      } else {
        textareaRef.current?.focus();
      }
    }, 25);
    return () => window.clearTimeout(timer);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [target, isBusy, onCancel]);

  if (!target) return null;

  const isUrlEdit = target.kind === 'url';
  const isCustomized = target.currentValue.trim() !== target.defaultValue.trim();
  const kindTitle =
    target.kind === 'url'
      ? 'Edit YouTube Video Link'
      : target.kind === 'instructions'
        ? 'Edit Instructions'
        : target.kind === 'info'
          ? 'Edit Info Note'
          : 'Edit Why This Matters';

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBusy) return;
    const cleaned = draft.trim();
    if (!cleaned) {
      setLocalError(
        isUrlEdit
          ? 'URL cannot be empty. Use "Reset to Default" to restore the built-in YouTube link.'
          : 'Text cannot be empty. Use "Reset to Default" to restore the built-in copy.'
      );
      return;
    }
    if (isUrlEdit) {
      const safe = toSafeHttpUrl(cleaned);
      if (!safe) {
        setLocalError('Please enter a valid web link starting with https:// or http://');
        return;
      }
      setLocalError(null);
      const ok = await onSave(target.key, safe, target.label);
      if (ok) {
        onCancel();
      }
      return;
    }
    setLocalError(null);
    const ok = await onSave(target.key, cleaned, target.label);
    if (ok) {
      onCancel();
    }
  };

  return (
    <div
      id="content-edit-modal"
      className="cw-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="content-edit-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onCancel();
        }
      }}
    >
      <div className="cw-modal-card cw-content-edit-modal-card">
        <h2 id="content-edit-modal-title">{kindTitle}</h2>
        <p className="cw-content-edit-subtitle">
          <strong>{target.label}</strong>
          {isUrlEdit
            ? ' — Paste any valid YouTube link (https://...) to override the default video.'
            : target.isMultilineSteps
              ? ' — Enter one numbered step per line.'
              : ' — Admin edits apply immediately and override the default copy.'}
        </p>

        <form onSubmit={handleSubmit} className="cw-modal-form">
          {isUrlEdit ? (
            <input
              ref={urlInputRef}
              type="url"
              className="cw-edit-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              maxLength={1000}
              disabled={isBusy}
              required
            />
          ) : (
            <textarea
              ref={textareaRef}
              className="cw-content-edit-textarea"
              rows={target.isMultilineSteps ? 9 : 6}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={4000}
              disabled={isBusy}
              required
            />
          )}

          {localError && (
            <div className="cw-modal-error" role="alert">
              {localError}
            </div>
          )}

          {statusMessage && (
            <div
              className={`cw-status-banner${statusMessage.isError ? ' error' : ''}`}
              role="status"
            >
              {statusMessage.text}
            </div>
          )}

          <div className="cw-modal-actions cw-content-edit-actions">
            {isCustomized ? (
              <button
                type="button"
                className="cw-refresh-btn cw-content-reset-btn"
                disabled={isBusy}
                onClick={() => {
                  void (async () => {
                    const ok = await onReset(target.key, target.label);
                    if (ok) onCancel();
                  })();
                }}
              >
                Reset to Default
              </button>
            ) : (
              <span />
            )}
            <div className="cw-content-edit-right-actions">
              <button
                type="button"
                className="cw-refresh-btn"
                disabled={isBusy}
                onClick={onCancel}
              >
                Cancel
              </button>
              <button type="submit" className="cw-btn-primary" disabled={isBusy}>
                {isBusy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

interface AdminPasswordConfirmModalProps {
  open: boolean;
  adminName: string;
  onVerify?: (
    passcode: string,
    rememberDevice: boolean,
    user?: string
  ) => Promise<AuthCheckSuccess | { ok: false; error: string }>;
  onVerified: () => void;
  onCancel: () => void;
}

export function AdminPasswordConfirmModal({
  open,
  adminName,
  onVerify = verifyPasscodeAction,
  onVerified,
  onCancel,
}: AdminPasswordConfirmModalProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [adminUsers, setAdminUsers] = useState<string[]>(['Dave', 'Tim']);
  const [error, setError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const clearPasswordField = () => {
    setPassword('');
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const handleDismiss = () => {
    if (isChecking) return;
    clearPasswordField();
    setShowPassword(false);
    setError(null);
    onCancel();
  };

  useEffect(() => {
    if (!open) {
      clearPasswordField();
      setShowPassword(false);
      setError(null);
      setIsChecking(false);
      return;
    }

    let mounted = true;
    void getAuthUsersAction().then((res) => {
      if (!mounted) return;
      if (res.ok && res.users.length > 0) {
        const admins = res.users.filter((u) => u.role === 'admin').map((u) => u.name);
        if (admins.length > 0) {
          setAdminUsers(admins);
        }
      }
    });

    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 25);
    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isChecking) {
        clearPasswordField();
        setShowPassword(false);
        setError(null);
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, isChecking, onCancel]);

  if (!open) {
    return null;
  }

  const trimmedAdminName = adminName.trim();
  const matchedAdminAccount = adminUsers.find(
    (name) => name.toLowerCase() === trimmedAdminName.toLowerCase()
  );
  const displayAdminName = matchedAdminAccount || trimmedAdminName || 'Admin';
  const keychainUsername = matchedAdminAccount
    ? `clearwater-${matchedAdminAccount.toLowerCase().replace(/[^a-z0-9]/g, '')}`
    : `clearwater-${displayAdminName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'admin'}`;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isChecking) return;

    // Read DOM value as fallback in case browser password manager autofilled without firing onChange
    const rawValue = password || inputRef.current?.value || '';
    const trimmed = rawValue.trim();

    // Clear immediately on submit so the password never lingers in state or the input
    clearPasswordField();

    if (!trimmed) {
      setError('Please enter your login password.');
      window.setTimeout(() => inputRef.current?.focus(), 10);
      return;
    }

    setIsChecking(true);
    setError(null);

    // Build ordered candidate user hints so the exact Login password always verifies reliably
    // against the backend (matching the signed-in admin first, then fallback admin accounts).
    const attempts: Array<string | undefined> = [];
    if (matchedAdminAccount) {
      attempts.push(matchedAdminAccount);
    }
    attempts.push(undefined);
    for (const candidate of adminUsers) {
      if (!attempts.some((a) => a?.toLowerCase() === candidate.toLowerCase())) {
        attempts.push(candidate);
      }
    }

    let verifiedAdmin = false;
    let lastError = 'Incorrect admin password. Please enter your ClearWater login password.';
    let sawNonAdminMatch = false;

    for (const userHint of attempts) {
      const result = await onVerify(trimmed, false, userHint);
      if (result.ok) {
        if (result.role === 'admin') {
          verifiedAdmin = true;
          break;
        }
        sawNonAdminMatch = true;
      } else if (result.error) {
        lastError = result.error;
      }
    }

    setIsChecking(false);

    if (verifiedAdmin) {
      onVerified();
      return;
    }

    setError(
      sawNonAdminMatch
        ? 'Admin access is required to manage the site version.'
        : lastError || 'Incorrect admin password. Please try again.'
    );
    window.setTimeout(() => inputRef.current?.focus(), 10);
  };

  return (
    <div
      id="admin-password-confirm-modal"
      className="cw-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-password-confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleDismiss();
        }
      }}
    >
      <div className="cw-modal-card">
        <h2 id="admin-password-confirm-title">Confirm Admin Password</h2>
        <p>Enter {displayAdminName}&apos;s login password again to manage the site version.</p>

        <form onSubmit={handleSubmit} className="cw-modal-form" autoComplete="on">
          <input
            type="text"
            name="username"
            autoComplete="username"
            value={keychainUsername}
            readOnly
            className="cw-keychain-username"
            tabIndex={-1}
            aria-hidden="true"
          />

          <div className="cw-password-input-wrap">
            <input
              ref={inputRef}
              type={showPassword ? 'text' : 'password'}
              name="password"
              className="cw-edit-input cw-password-input-with-toggle"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={`Enter ${displayAdminName}'s login password`}
              autoComplete="current-password"
              disabled={isChecking}
              required
            />
            <button
              type="button"
              className="cw-password-toggle-btn"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              title={showPassword ? 'Hide password' : 'Show password'}
              disabled={isChecking}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            </button>
          </div>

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
              onClick={handleDismiss}
            >
              Cancel
            </button>
            <button type="submit" className="cw-btn-primary" disabled={isChecking}>
              {isChecking ? 'Verifying...' : 'Unlock Version'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ManageVersionModalProps {
  open: boolean;
  currentVersion: string;
  isBusy: boolean;
  statusMessage?: { text: string; isError: boolean } | null;
  onSave: (rawVersion: string) => Promise<boolean>;
  onCancel: () => void;
}

export function ManageVersionModal({
  open,
  currentVersion,
  isBusy,
  statusMessage,
  onSave,
  onCancel,
}: ManageVersionModalProps) {
  const [draft, setDraft] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const nextPatch = useMemo(() => bumpSemver(currentVersion, 'patch'), [currentVersion]);
  const nextMinor = useMemo(() => bumpSemver(currentVersion, 'minor'), [currentVersion]);
  const nextMajor = useMemo(() => bumpSemver(currentVersion, 'major'), [currentVersion]);
  const nextDateBuild = useMemo(() => bumpDateBuildVersion(currentVersion), [currentVersion]);

  useEffect(() => {
    if (!open) {
      setDraft('');
      setLocalError(null);
      return;
    }
    setDraft(nextPatch);
    setLocalError(null);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 25);
    return () => window.clearTimeout(timer);
  }, [open, nextPatch]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, isBusy, onCancel]);

  if (!open) {
    return null;
  }

  const quickGenerators: ReadonlyArray<{ id: string; label: string; value: string }> = [
    { id: 'patch', label: '+ Patch', value: nextPatch },
    { id: 'minor', label: '+ Minor', value: nextMinor },
    { id: 'major', label: '+ Major', value: nextMajor },
    { id: 'date', label: 'Date Build', value: nextDateBuild },
  ];

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBusy) return;

    const normalized = normalizeVersionString(draft);
    if (!normalized) {
      setLocalError(
        'Enter a valid version using digits, dots, hyphens, or letters (for example, 1.1.0 or 2027.01.01.1).'
      );
      inputRef.current?.focus();
      return;
    }

    setLocalError(null);
    const ok = await onSave(normalized);
    if (ok) {
      onCancel();
    }
  };

  return (
    <div
      id="manage-version-modal"
      className="cw-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manage-version-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onCancel();
        }
      }}
    >
      <div className="cw-modal-card cw-manage-version-modal-card">
        <h2 id="manage-version-modal-title">Manage Version</h2>
        <p className="cw-manage-version-sub">
          Current footer version: <strong>v{currentVersion}</strong>
        </p>

        <form onSubmit={handleSubmit} className="cw-modal-form">
          <div className="cw-version-quick-grid" role="group" aria-label="Quick version generators">
            {quickGenerators.map((gen) => {
              const isSelected = normalizeVersionString(draft) === gen.value;
              return (
                <button
                  key={gen.id}
                  type="button"
                  className={`cw-version-quick-btn${isSelected ? ' is-selected' : ''}`}
                  disabled={isBusy}
                  onClick={() => {
                    setDraft(gen.value);
                    setLocalError(null);
                  }}
                >
                  <span className="cw-version-quick-title">{gen.label}</span>
                  <span className="cw-version-quick-preview">v{gen.value}</span>
                </button>
              );
            })}
          </div>

          <div className="cw-manage-version-field">
            <label htmlFor="cw-manage-version-input" className="cw-manage-version-label">
              Version Number
            </label>
            <input
              ref={inputRef}
              id="cw-manage-version-input"
              type="text"
              className="cw-edit-input cw-manage-version-input"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder={nextPatch}
              maxLength={64}
              disabled={isBusy}
              required
            />
          </div>

          {localError && (
            <div className="cw-modal-error" role="alert">
              {localError}
            </div>
          )}

          {statusMessage && (
            <div
              className={statusMessage.isError ? 'cw-modal-error' : 'cw-status-banner'}
              role={statusMessage.isError ? 'alert' : 'status'}
            >
              {statusMessage.text}
            </div>
          )}

          <div className="cw-modal-actions">
            <button
              type="button"
              className="cw-refresh-btn"
              disabled={isBusy}
              onClick={onCancel}
            >
              Cancel
            </button>
            <button type="submit" className="cw-btn-primary" disabled={isBusy}>
              {isBusy ? 'Saving...' : 'Save Version'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}


