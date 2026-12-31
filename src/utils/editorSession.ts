export type EditorRole = 'admin' | 'dosing';

export interface EditorSession {
  editor: string;
  role: EditorRole;
  /** Opaque, server-issued revocable session token (safe for persistent device cookie). */
  token?: string;
  /** Raw passcode kept ONLY in tab-scoped sessionStorage when backend has not yet enabled tokens. */
  passcode?: string;
  /** ISO-8601 expiry timestamp for remembered device sessions. */
  expiresAt?: string;
  /** Whether the user opted into staying signed in across browser restarts on this device. */
  rememberDevice?: boolean;
}

const TAB_SESSION_KEY = 'cw_editor_session_v2';
const LEGACY_TAB_SESSION_KEY = 'cw_editor_session_v1';
const DEVICE_COOKIE_NAME = 'cw_editor_device_v1';
const DEFAULT_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

export function normalizeEditorRole(raw: unknown): EditorRole {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (value === 'dosing' || value === 'completer' || value === 'limited') {
    return 'dosing';
  }
  return 'admin';
}

export function isAdminSession(session: EditorSession | null | undefined): boolean {
  return Boolean(session && (session.token || session.passcode) && session.role === 'admin');
}

export function canMarkDoseComplete(session: EditorSession | null | undefined): boolean {
  return Boolean(
    session &&
      (session.token || session.passcode) &&
      (session.role === 'admin' || session.role === 'dosing')
  );
}

export function formatRoleLabel(role: EditorRole): string {
  return role === 'admin' ? 'Admin' : 'Dosing';
}

function isExpired(expiresAt?: string): boolean {
  if (!expiresAt) return false;
  const ms = Date.parse(expiresAt);
  if (!Number.isFinite(ms)) return false;
  return Date.now() >= ms;
}

function readCookie(name: string): string | null {
  try {
    const cookies = document.cookie ? document.cookie.split(';') : [];
    const prefix = `${name}=`;
    for (const part of cookies) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
    return null;
  } catch {
    return null;
  }
}

function writeDeviceCookie(value: string, maxAgeSeconds: number): void {
  try {
    const isHttps = window.location.protocol === 'https:';
    const secureFlag = isHttps ? '; Secure' : '';
    const encoded = encodeURIComponent(value);
    document.cookie = `${DEVICE_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${Math.max(
      0,
      Math.floor(maxAgeSeconds)
    )}; SameSite=Strict${secureFlag}`;
  } catch {
    // Ignore cookie write failures in restricted browsing modes
  }
}

function clearDeviceCookie(): void {
  try {
    const isHttps = window.location.protocol === 'https:';
    const secureFlag = isHttps ? '; Secure' : '';
    document.cookie = `${DEVICE_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Strict${secureFlag}`;
  } catch {
    // Ignore cookie clear failures
  }
}

function parseStoredSession(
  raw: string | null,
  allowPasscode: boolean,
  rememberDeviceDefault: boolean
): EditorSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;

    const editor = typeof parsed.editor === 'string' ? parsed.editor.trim() : '';
    const role = normalizeEditorRole(parsed.role);
    const token = typeof parsed.token === 'string' ? parsed.token.trim() : '';
    const passcode =
      allowPasscode && typeof parsed.passcode === 'string' ? parsed.passcode.trim() : '';
    const expiresAt = typeof parsed.expiresAt === 'string' ? parsed.expiresAt.trim() : '';
    const rememberDevice =
      typeof parsed.rememberDevice === 'boolean' ? parsed.rememberDevice : rememberDeviceDefault;

    if (!editor) return null;
    if (!token && !passcode) return null;
    if (isExpired(expiresAt)) return null;

    return {
      editor,
      role,
      ...(token ? { token } : {}),
      ...(passcode ? { passcode } : {}),
      ...(expiresAt ? { expiresAt } : {}),
      rememberDevice,
    };
  } catch {
    return null;
  }
}

export function loadEditorSession(): EditorSession | null {
  // 1. Prefer tab-scoped sessionStorage if present
  try {
    const tabRaw =
      window.sessionStorage.getItem(TAB_SESSION_KEY) ??
      window.sessionStorage.getItem(LEGACY_TAB_SESSION_KEY);
    const tabSession = parseStoredSession(tabRaw, true, false);
    if (tabSession) {
      return tabSession;
    }
  } catch {
    // Ignore storage failures in restricted browsing modes
  }

  // 2. Fall back to persistent SameSite=Strict device cookie (token-only, never raw password)
  const cookieRaw = readCookie(DEVICE_COOKIE_NAME);
  const cookieSession = parseStoredSession(cookieRaw, false, true);
  if (cookieSession) {
    return cookieSession;
  }

  // Clean up expired/corrupted cookie if one was present
  if (cookieRaw) {
    clearDeviceCookie();
  }
  return null;
}

export function saveEditorSession(session: EditorSession): void {
  const cleanedEditor = session.editor.trim();
  const role = normalizeEditorRole(session.role);
  const cleanedToken = session.token?.trim() || '';
  const cleanedPasscode = session.passcode?.trim() || '';
  const expiresAt = session.expiresAt?.trim() || '';
  const rememberDevice = Boolean(session.rememberDevice);

  if (!cleanedEditor || (!cleanedToken && !cleanedPasscode)) {
    return;
  }

  // Tab session: stores opaque token (preferred) or legacy passcode for current tab only
  try {
    window.sessionStorage.removeItem(LEGACY_TAB_SESSION_KEY);
    window.sessionStorage.setItem(
      TAB_SESSION_KEY,
      JSON.stringify({
        editor: cleanedEditor,
        role,
        ...(cleanedToken ? { token: cleanedToken } : {}),
        ...(!cleanedToken && cleanedPasscode ? { passcode: cleanedPasscode } : {}),
        ...(expiresAt ? { expiresAt } : {}),
        rememberDevice,
      })
    );
  } catch {
    // Ignore storage failures in restricted browsing modes
  }

  // Persistent device cookie: ONLY store server-issued revocable opaque token (never raw passcode)
  if (rememberDevice && cleanedToken) {
    let maxAge = DEFAULT_COOKIE_MAX_AGE_SECONDS;
    if (expiresAt) {
      const remainingSec = Math.floor((Date.parse(expiresAt) - Date.now()) / 1000);
      if (Number.isFinite(remainingSec) && remainingSec > 60) {
        maxAge = remainingSec;
      }
    }
    writeDeviceCookie(
      JSON.stringify({
        editor: cleanedEditor,
        role,
        token: cleanedToken,
        ...(expiresAt ? { expiresAt } : {}),
        rememberDevice: true,
      }),
      maxAge
    );
  } else {
    clearDeviceCookie();
  }
}

export function clearEditorSession(): void {
  try {
    window.sessionStorage.removeItem(TAB_SESSION_KEY);
    window.sessionStorage.removeItem(LEGACY_TAB_SESSION_KEY);
  } catch {
    // Ignore storage failures
  }
  clearDeviceCookie();
}
