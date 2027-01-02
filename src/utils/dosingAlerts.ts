import { formatPoolTimeOnly } from './time';

export type ShortcutInputMode = 'minutes' | 'json';

export interface DosingAlertPrefs {
  shortcutName: string;
  shortcutInputMode: ShortcutInputMode;
  autoOpenShortcut: boolean;
  pushoverEnabled: boolean;
  browserSoundEnabled: boolean;
  browserNotifyEnabled: boolean;
}

export interface ActiveDosingSession {
  reportKey: string;
  startedAtMs: number;
  /** Timer IDs that have already triggered an expiry chime / alert */
  firedTimerIds: string[];
  /** Timer IDs for which Pushover has already been scheduled via GAS */
  scheduledPushoverIds: string[];
  /** Wait timer IDs manually skipped by the user to advance immediately to the next step */
  skippedTimerIds?: string[];
  /** Final 30-minute Cleaning Mode circulation timer after last chemical step */
  finalCleanDismissed?: boolean;
}

export interface ActiveWaitTimerInfo {
  id: string;
  kind: 'inter_step' | 'final_clean';
  prevStep: number;
  nextStep: number | null;
  waitMinutes: number;
  /** Original real-world wait duration before any simulator 30-second fast-forward override */
  nominalWaitMinutes?: number;
  startedAtMs: number;
  readyAtMs: number;
  readyAtLabel: string;
  title: string;
  nextActionLabel: string;
  severity: 'critical' | 'caution' | 'standard';
}

const ALERT_PREFS_STORAGE_KEY = 'cw_dosing_alert_prefs_v1';
const SESSION_STORAGE_KEY = 'cw_active_dosing_session_v1';
const SESSION_MAX_AGE_MS = 16 * 60 * 60 * 1000; // Auto-expire stale sessions after 16 hours

export const DEFAULT_DOSING_ALERT_PREFS: DosingAlertPrefs = {
  shortcutName: 'ClearWater Timer',
  shortcutInputMode: 'minutes',
  autoOpenShortcut: false,
  pushoverEnabled: true,
  browserSoundEnabled: true,
  browserNotifyEnabled: false,
};

export function loadDosingAlertPrefs(): DosingAlertPrefs {
  try {
    const raw = window.localStorage.getItem(ALERT_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DOSING_ALERT_PREFS };
    const parsed = JSON.parse(raw) as Partial<DosingAlertPrefs>;
    return {
      shortcutName:
        typeof parsed.shortcutName === 'string' && parsed.shortcutName.trim()
          ? parsed.shortcutName.trim().slice(0, 80)
          : DEFAULT_DOSING_ALERT_PREFS.shortcutName,
      shortcutInputMode: parsed.shortcutInputMode === 'json' ? 'json' : 'minutes',
      autoOpenShortcut: Boolean(parsed.autoOpenShortcut),
      pushoverEnabled:
        typeof parsed.pushoverEnabled === 'boolean'
          ? parsed.pushoverEnabled
          : DEFAULT_DOSING_ALERT_PREFS.pushoverEnabled,
      browserSoundEnabled:
        typeof parsed.browserSoundEnabled === 'boolean'
          ? parsed.browserSoundEnabled
          : DEFAULT_DOSING_ALERT_PREFS.browserSoundEnabled,
      browserNotifyEnabled: Boolean(parsed.browserNotifyEnabled),
    };
  } catch {
    return { ...DEFAULT_DOSING_ALERT_PREFS };
  }
}

export function saveDosingAlertPrefs(prefs: DosingAlertPrefs): void {
  try {
    window.localStorage.setItem(ALERT_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage restrictions
  }
}

export function loadActiveDosingSession(reportKey: string): ActiveDosingSession | null {
  if (!reportKey) return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveDosingSession>;
    if (!parsed || parsed.reportKey !== reportKey) return null;
    if (typeof parsed.startedAtMs !== 'number' || !Number.isFinite(parsed.startedAtMs)) {
      return null;
    }
    if (Date.now() - parsed.startedAtMs > SESSION_MAX_AGE_MS) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return {
      reportKey: parsed.reportKey,
      startedAtMs: parsed.startedAtMs,
      firedTimerIds: Array.isArray(parsed.firedTimerIds)
        ? parsed.firedTimerIds.map(String)
        : [],
      scheduledPushoverIds: Array.isArray(parsed.scheduledPushoverIds)
        ? parsed.scheduledPushoverIds.map(String)
        : [],
      skippedTimerIds: Array.isArray(parsed.skippedTimerIds)
        ? parsed.skippedTimerIds.map(String)
        : [],
      finalCleanDismissed: Boolean(parsed.finalCleanDismissed),
    };
  } catch {
    return null;
  }
}

export function saveActiveDosingSession(session: ActiveDosingSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Formats millisecond durations as MM:SS or H:MM:SS for live ticking clocks & countdowns.
 */
export function formatLiveClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad2(mins)}:${pad2(secs)}`;
  }
  return `${pad2(mins)}:${pad2(secs)}`;
}

/**
 * Formats elapsed time (flooring seconds) as MM:SS or H:MM:SS.
 */
export function formatElapsedClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad2(mins)}:${pad2(secs)}`;
  }
  return `${pad2(mins)}:${pad2(secs)}`;
}

/**
 * Builds an Apple Shortcuts deep-link (`shortcuts://run-shortcut?...`) that runs on iPhone
 * to start a native iOS Clock Timer / Alarm for the remaining wait minutes.
 */
export function buildAppleShortcutUrl(params: {
  shortcutName: string;
  inputMode: ShortcutInputMode;
  remainingMinutes: number;
  readyAtLabel: string;
  title: string;
  nextActionLabel: string;
}): string {
  const safeName = (params.shortcutName || DEFAULT_DOSING_ALERT_PREFS.shortcutName).trim();
  const safeRemaining = Number.isFinite(params.remainingMinutes) ? params.remainingMinutes : 30;
  const mins =
    safeRemaining > 0 && safeRemaining < 1
      ? Math.max(0.08, Math.round(safeRemaining * 100) / 100)
      : Math.max(1, Math.ceil(safeRemaining));
  const textPayload =
    params.inputMode === 'json'
      ? JSON.stringify({
          minutes: mins,
          readyAt: params.readyAtLabel,
          title: params.title,
          nextStep: params.nextActionLabel,
        })
      : String(mins);

  return `shortcuts://run-shortcut?name=${encodeURIComponent(safeName)}&input=text&text=${encodeURIComponent(textPayload)}`;
}

/**
 * Triggers an Apple Shortcuts deep-link synchronously within a user click gesture
 * so iOS/macOS Safari does not block the custom `shortcuts://` URL scheme.
 */
export function openAppleShortcutUrl(url: string): void {
  if (!url) return;
  const link = document.createElement('a');
  link.href = url;
  link.rel = 'noopener noreferrer';
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Generates and downloads a universal `.ics` calendar alarm file (works on iPhone Safari
 * without requiring any extra apps or Shortcuts setup).
 */
export function downloadCalendarAlarmIcs(params: {
  title: string;
  description: string;
  fireAtMs: number;
}): void {
  const toIcsUtc = (ms: number): string => {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return (
      `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T` +
      `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
    );
  };
  const escapeIcs = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

  const startMs = Math.max(Date.now() + 30000, params.fireAtMs);
  const endMs = startMs + 5 * 60 * 1000;
  const uid = `cw-timer-${startMs}@clearwaterdosing.local`;
  const readyLabel = formatPoolTimeOnly(startMs) || 'now';

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ClearWater Dosing//Step Timer//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${toIcsUtc(Date.now())}`,
    `DTSTART:${toIcsUtc(startMs)}`,
    `DTEND:${toIcsUtc(endMs)}`,
    `SUMMARY:${escapeIcs(params.title)}`,
    `DESCRIPTION:${escapeIcs(`${params.description} (Ready at ${readyLabel} PT)`)}`,
    'BEGIN:VALARM',
    'TRIGGER:PT0M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcs(params.title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'clearwater-dosing-timer.ics';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Unlocks Web Audio on iOS Safari during a user tap ("Start Adding Chemicals").
 */
export function unlockWebAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {
      // Ignore autoplay restrictions
    });
  }
}

/**
 * Plays a crisp 3-note chime when a wait timer expires while the tab is open.
 */
export function playTimerChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const notes = [659.25, 783.99, 1046.5]; // E5 -> G5 -> C6
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.18);
      gain.gain.setValueAtTime(0.001, now + idx * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.18 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.18 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.18);
      osc.stop(now + idx * 0.18 + 0.48);
    });
  } catch {
    // Ignore audio playback errors
  }
}

export async function requestBrowserNotificationPermission(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function fireBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      tag: 'clearwater-dosing-timer',
    });
  } catch {
    // Ignore notification restrictions in embedded contexts
  }
}
