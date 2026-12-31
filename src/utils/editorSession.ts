export interface EditorSession {
  passcode: string;
  editor: string;
}

const EDITOR_SESSION_KEY = 'cw_editor_session_v1';

export function loadEditorSession(): EditorSession | null {
  try {
    const raw = window.sessionStorage.getItem(EDITOR_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const passcode =
      typeof (parsed as { passcode?: unknown }).passcode === 'string'
        ? (parsed as { passcode: string }).passcode.trim()
        : '';
    const editor =
      typeof (parsed as { editor?: unknown }).editor === 'string'
        ? (parsed as { editor: string }).editor.trim()
        : '';
    if (!passcode || !editor) return null;
    return { passcode, editor };
  } catch {
    return null;
  }
}

export function saveEditorSession(session: EditorSession): void {
  try {
    window.sessionStorage.setItem(
      EDITOR_SESSION_KEY,
      JSON.stringify({
        passcode: session.passcode.trim(),
        editor: session.editor.trim(),
      })
    );
  } catch {
    // Ignore storage failures in restricted browsing modes
  }
}

export function clearEditorSession(): void {
  try {
    window.sessionStorage.removeItem(EDITOR_SESSION_KEY);
  } catch {
    // Ignore storage failures in restricted browsing modes
  }
}
