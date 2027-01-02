import { useEffect, useMemo, useRef, useState } from 'react';
import {
  scheduleDosingAlertAction,
  type AuthCredential,
  type DoseCompletionRecord,
} from '../services/reorderApi';
import type { DosingWaitSeverity } from '../utils/dosingWait';
import {
  buildAppleShortcutUrl,
  downloadCalendarAlarmIcs,
  fireBrowserNotification,
  formatLiveClockMs,
  playTimerChime,
  requestBrowserNotificationPermission,
  unlockWebAudio,
  type ActiveDosingSession,
  type ActiveWaitTimerInfo,
  type DosingAlertPrefs,
  type ShortcutInputMode,
} from '../utils/dosingAlerts';
import { isSkippedText } from '../utils/skippedStatus';
import { formatPoolTimeOnly } from '../utils/time';
import type { ParsedDosingStep } from './DoseCompletionControls';

export interface SessionWaitTimerSpec {
  prevStep: number;
  nextStep: number;
  waitMinutes: number;
  severity: DosingWaitSeverity;
}

interface DosingSessionPanelProps {
  reportKey: string;
  steps: ParsedDosingStep[];
  waitTimers: SessionWaitTimerSpec[];
  completionsByStep: Map<number, DoseCompletionRecord>;
  session: ActiveDosingSession | null;
  alertPrefs: DosingAlertPrefs;
  auth: AuthCredential | null;
  editorName?: string;
  isBusy?: boolean;
  isSandbox?: boolean;
  isStepsHidden?: boolean;
  onToggleShowSteps?: () => void;
  onEndSession: () => void;
  onUpdateSession: (
    updater: (prev: ActiveDosingSession | null) => ActiveDosingSession | null
  ) => void;
  onUpdateAlertPrefs: (next: DosingAlertPrefs) => void;
  onQuickCompleteStep?: (step: ParsedDosingStep) => Promise<boolean>;
  onQuickSkipStep?: (step: ParsedDosingStep) => Promise<boolean>;
}

const FINAL_CLEAN_WAIT_MINUTES = 30;

function formatStepSummary(step: ParsedDosingStep): string {
  const parts = [step.chemical, step.amount].filter(Boolean);
  return parts.length > 0 ? `Step ${step.stepNumber}: ${parts.join(' — ')}` : `Step ${step.stepNumber}`;
}

function formatWaitDurationTag(waitMinutes: number): string {
  if (waitMinutes >= 60 && waitMinutes % 60 === 0) {
    return `${waitMinutes / 60} HR WAIT`;
  }
  if (waitMinutes > 60) {
    const hrs = Math.floor(waitMinutes / 60);
    const mins = waitMinutes % 60;
    return `${hrs}H ${mins}M WAIT`;
  }
  return `${waitMinutes} MIN WAIT`;
}

export function computeActiveWaitTimer(
  steps: ParsedDosingStep[],
  waitTimers: SessionWaitTimerSpec[],
  completionsByStep: Map<number, DoseCompletionRecord>,
  session: ActiveDosingSession | null
): {
  activeTimer: ActiveWaitTimerInfo | null;
  nextPendingStep: ParsedDosingStep | null;
  completedCount: number;
  allStepsDone: boolean;
} {
  const sortedSteps = [...steps].sort((a, b) => a.stepNumber - b.stepNumber);
  const completedCount = sortedSteps.filter((s) => completionsByStep.has(s.stepNumber)).length;
  const nextPendingStep = sortedSteps.find((s) => !completionsByStep.has(s.stepNumber)) ?? null;
  const allStepsDone = sortedSteps.length > 0 && !nextPendingStep;
  const skippedTimerIds = session?.skippedTimerIds ?? [];

  // 1. If there is a pending next step, check whether a preceding completed (non-skipped) step requires a wait timer
  if (nextPendingStep) {
    // Prefer an explicit wait timer spec targeting this nextPendingStep
    const explicitTimers = waitTimers
      .filter((w) => w.nextStep === nextPendingStep.stepNumber)
      .sort((a, b) => b.prevStep - a.prevStep);

    for (const spec of explicitTimers) {
      const prevRec = completionsByStep.get(spec.prevStep);
      if (!prevRec || isSkippedText(prevRec.comment)) continue;
      const startedAtMs = Date.parse(prevRec.completedAtISO);
      if (!Number.isFinite(startedAtMs)) continue;
      const timerId = `inter:${spec.prevStep}->${spec.nextStep}:${startedAtMs}`;
      if (skippedTimerIds.includes(timerId)) continue;
      const readyAtMs = startedAtMs + spec.waitMinutes * 60000;
      const readyAtLabel = formatPoolTimeOnly(readyAtMs) || 'soon';
      const nextLabel = formatStepSummary(nextPendingStep);
      return {
        activeTimer: {
          id: timerId,
          kind: 'inter_step',
          prevStep: spec.prevStep,
          nextStep: spec.nextStep,
          waitMinutes: spec.waitMinutes,
          startedAtMs,
          readyAtMs,
          readyAtLabel,
          title: `Wait after Step ${spec.prevStep} before Step ${spec.nextStep}`,
          nextActionLabel: nextLabel,
          severity: spec.severity,
        },
        nextPendingStep,
        completedCount,
        allStepsDone: false,
      };
    }

    // Fallback: if an earlier step was completed (and another step was skipped in between),
    // still enforce the latest non-skipped step's wait spec if one exists.
    const completedBeforeNext = sortedSteps
      .filter((s) => s.stepNumber < nextPendingStep.stepNumber)
      .reverse();
    for (const prevStep of completedBeforeNext) {
      const prevRec = completionsByStep.get(prevStep.stepNumber);
      if (!prevRec || isSkippedText(prevRec.comment)) continue;
      const matchingSpec = waitTimers.find((w) => w.prevStep === prevStep.stepNumber);
      const waitMinutes = matchingSpec?.waitMinutes ?? 30;
      const severity: DosingWaitSeverity = matchingSpec?.severity ?? 'standard';
      const startedAtMs = Date.parse(prevRec.completedAtISO);
      if (!Number.isFinite(startedAtMs)) continue;
      const timerId = `inter:${prevStep.stepNumber}->${nextPendingStep.stepNumber}:${startedAtMs}`;
      if (skippedTimerIds.includes(timerId)) continue;
      const readyAtMs = startedAtMs + waitMinutes * 60000;
      const readyAtLabel = formatPoolTimeOnly(readyAtMs) || 'soon';
      const nextLabel = formatStepSummary(nextPendingStep);
      return {
        activeTimer: {
          id: timerId,
          kind: 'inter_step',
          prevStep: prevStep.stepNumber,
          nextStep: nextPendingStep.stepNumber,
          waitMinutes,
          startedAtMs,
          readyAtMs,
          readyAtLabel,
          title: `Wait after Step ${prevStep.stepNumber} before Step ${nextPendingStep.stepNumber}`,
          nextActionLabel: nextLabel,
          severity,
        },
        nextPendingStep,
        completedCount,
        allStepsDone: false,
      };
    }
  }

  // 2. If all steps are done and session is active, run the 30-min final Cleaning Mode circulation timer
  if (allStepsDone && session && !session.finalCleanDismissed) {
    let latestAddedMs = 0;
    let latestStepNum = 0;
    for (const s of sortedSteps) {
      const rec = completionsByStep.get(s.stepNumber);
      if (!rec || isSkippedText(rec.comment)) continue;
      const ts = Date.parse(rec.completedAtISO);
      if (Number.isFinite(ts) && ts >= latestAddedMs) {
        latestAddedMs = ts;
        latestStepNum = s.stepNumber;
      }
    }
    if (latestAddedMs > 0) {
      const readyAtMs = latestAddedMs + FINAL_CLEAN_WAIT_MINUTES * 60000;
      const readyAtLabel = formatPoolTimeOnly(readyAtMs) || 'soon';
      return {
        activeTimer: {
          id: `final-clean:${latestStepNum}:${latestAddedMs}`,
          kind: 'final_clean',
          prevStep: latestStepNum,
          nextStep: null,
          waitMinutes: FINAL_CLEAN_WAIT_MINUTES,
          startedAtMs: latestAddedMs,
          readyAtMs,
          readyAtLabel,
          title: 'Final Cleaning Mode Circulation (30 min)',
          nextActionLabel: 'Exit Cleaning Mode & return pump to normal schedule',
          severity: 'standard',
        },
        nextPendingStep: null,
        completedCount,
        allStepsDone: true,
      };
    }
  }

  return {
    activeTimer: null,
    nextPendingStep,
    completedCount,
    allStepsDone,
  };
}

export function DosingSessionPanel({
  reportKey,
  steps,
  waitTimers,
  completionsByStep,
  session,
  alertPrefs,
  auth,
  editorName,
  isBusy = false,
  isSandbox = false,
  isStepsHidden = true,
  onToggleShowSteps,
  onEndSession,
  onUpdateSession,
  onUpdateAlertPrefs,
  onQuickCompleteStep,
  onQuickSkipStep,
}: DosingSessionPanelProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showSettings, setShowSettings] = useState(false);
  const [expandedInstructionsStep, setExpandedInstructionsStep] = useState<number | null>(null);
  const [pushoverStatus, setPushoverStatus] = useState<{
    timerId: string;
    state: 'sending' | 'scheduled' | 'error' | 'not_configured';
    message: string;
  } | null>(null);
  const [testAlertState, setTestAlertState] = useState<{
    busy: boolean;
    ok?: boolean;
    message?: string;
  }>({ busy: false });

  const autoSchedulingRef = useRef<Set<string>>(new Set());

  const { activeTimer, nextPendingStep, completedCount, allStepsDone } = useMemo(
    () => computeActiveWaitTimer(steps, waitTimers, completionsByStep, session),
    [steps, waitTimers, completionsByStep, session]
  );

  const stepAfterNextPending = useMemo(() => {
    if (!nextPendingStep) return null;
    const sorted = [...steps].sort((a, b) => a.stepNumber - b.stepNumber);
    return (
      sorted.find(
        (s) => s.stepNumber > nextPendingStep.stepNumber && !completionsByStep.has(s.stepNumber)
      ) ?? null
    );
  }, [steps, nextPendingStep, completionsByStep]);

  const handleSkipActiveWait = () => {
    if (!activeTimer) return;
    if (activeTimer.kind === 'final_clean') {
      onUpdateSession((prev) => (prev ? { ...prev, finalCleanDismissed: true } : null));
      return;
    }
    const timerId = activeTimer.id;
    onUpdateSession((prev) => {
      if (!prev) return prev;
      const existing = prev.skippedTimerIds ?? [];
      if (existing.includes(timerId)) return prev;
      return {
        ...prev,
        skippedTimerIds: [...existing, timerId],
      };
    });
  };

  // Tick every 1 second whenever a dosing session is active or an active timer exists
  useEffect(() => {
    if (!session && !activeTimer) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [session, activeTimer]);

  // Trigger in-browser chime & optional browser notification once when activeTimer expires
  useEffect(() => {
    if (!session || !activeTimer) return;
    const remainingMs = activeTimer.readyAtMs - nowMs;
    if (remainingMs > 0) return;
    // Do not fire chime if the timer already expired more than 10 minutes before session started
    if (activeTimer.readyAtMs < session.startedAtMs - 10 * 60 * 1000) return;
    if (session.firedTimerIds.includes(activeTimer.id)) return;

    onUpdateSession((prev) => {
      if (!prev || prev.firedTimerIds.includes(activeTimer.id)) return prev;
      return {
        ...prev,
        firedTimerIds: [...prev.firedTimerIds, activeTimer.id],
      };
    });

    if (alertPrefs.browserSoundEnabled) {
      playTimerChime();
    }
    if (alertPrefs.browserNotifyEnabled) {
      const title =
        activeTimer.kind === 'final_clean'
          ? 'ClearWater: Cleaning Mode Complete'
          : `ClearWater: Ready for Step ${activeTimer.nextStep}`;
      fireBrowserNotification(title, activeTimer.nextActionLabel);
    }
  }, [
    activeTimer,
    alertPrefs.browserNotifyEnabled,
    alertPrefs.browserSoundEnabled,
    nowMs,
    onUpdateSession,
    session,
  ]);

  // Automatically schedule a Pushover alert via Google Apps Script when a new wait timer begins
  useEffect(() => {
    if (!session || !activeTimer || isSandbox) return;
    if (!alertPrefs.pushoverEnabled || !auth) return;
    const remainingMs = activeTimer.readyAtMs - Date.now();
    if (remainingMs < 30_000) return; // Already due or expired
    if (session.scheduledPushoverIds.includes(activeTimer.id)) return;
    if (autoSchedulingRef.current.has(activeTimer.id)) return;

    autoSchedulingRef.current.add(activeTimer.id);
    const timerId = activeTimer.id;
    const delayMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
    const title =
      activeTimer.kind === 'final_clean'
        ? 'ClearWater: 30-Min Cleaning Mode Complete'
        : `ClearWater: Safe to Add Step ${activeTimer.nextStep}`;
    const message =
      activeTimer.kind === 'final_clean'
        ? `Final circulation wait is complete (${activeTimer.readyAtLabel} PT). You can exit Cleaning Mode.`
        : `Wait complete (${activeTimer.readyAtLabel} PT). Ready for ${activeTimer.nextActionLabel}.`;

    setPushoverStatus({
      timerId,
      state: 'sending',
      message: 'Scheduling Pushover iPhone alert...',
    });

    void scheduleDosingAlertAction({
      auth,
      alertId: `${reportKey}:${timerId}`,
      delayMinutes,
      readyAtISO: new Date(activeTimer.readyAtMs).toISOString(),
      title,
      message,
      priority: activeTimer.severity === 'critical' ? 1 : 0,
      sound: activeTimer.severity === 'critical' ? 'siren' : 'pushover',
    }).then((res) => {
      if (res.ok) {
        onUpdateSession((prev) => {
          if (!prev || prev.scheduledPushoverIds.includes(timerId)) return prev;
          return {
            ...prev,
            scheduledPushoverIds: [...prev.scheduledPushoverIds, timerId],
          };
        });
        setPushoverStatus({
          timerId,
          state: 'scheduled',
          message: `Pushover iPhone alert scheduled for ${activeTimer.readyAtLabel} PT${
            res.recipient ? ` (${res.recipient})` : ''
          }`,
        });
      } else if (res.notDeployed || res.notConfigured) {
        setPushoverStatus({
          timerId,
          state: 'not_configured',
          message: res.notDeployed
            ? 'Pushover backend action not deployed yet — use iPhone Timer Shortcut below or deploy scheduleDosingAlert in Apps Script.'
            : `Pushover not configured for ${editorName || 'your account'} in Apps Script Properties — use iPhone Timer Shortcut below.`,
        });
      } else {
        setPushoverStatus({
          timerId,
          state: 'error',
          message: res.error || 'Could not schedule Pushover alert.',
        });
      }
    });
  }, [
    activeTimer,
    alertPrefs.pushoverEnabled,
    auth,
    editorName,
    isSandbox,
    onUpdateSession,
    reportKey,
    session,
  ]);

  if (!session) {
    return null;
  }

  const remainingMs = activeTimer ? Math.max(0, activeTimer.readyAtMs - nowMs) : 0;
  const isTimerReady = Boolean(activeTimer && remainingMs <= 0);
  const isNonStandardWait = Boolean(
    activeTimer && activeTimer.kind === 'inter_step' && activeTimer.waitMinutes !== 30
  );
  const totalTimerMs = activeTimer ? Math.max(60000, activeTimer.waitMinutes * 60000) : 1;
  const progressPct = activeTimer
    ? Math.min(100, Math.max(0, ((totalTimerMs - remainingMs) / totalTimerMs) * 100))
    : 0;

  // Compute overall Dosing Timer countdown & end time across remaining waits + final 30-min Cleaning Mode
  const sortedAllSteps = [...steps].sort((a, b) => a.stepNumber - b.stepNumber);
  const pendingSteps = sortedAllSteps.filter((s) => !completionsByStep.has(s.stepNumber));
  let futureInterStepMinutes = 0;
  for (let i = 0; i < pendingSteps.length - 1; i += 1) {
    const fromNum = pendingSteps[i].stepNumber;
    const toNum = pendingSteps[i + 1].stepNumber;
    const exactWait = waitTimers.find((w) => w.prevStep === fromNum && w.nextStep === toNum);
    const fallbackWait = waitTimers.find((w) => w.prevStep === fromNum);
    futureInterStepMinutes += exactWait?.waitMinutes ?? fallbackWait?.waitMinutes ?? 30;
  }
  const hasAnyAddedOrPendingDose =
    pendingSteps.length > 0 ||
    sortedAllSteps.some((s) => {
      const rec = completionsByStep.get(s.stepNumber);
      return Boolean(rec && !isSkippedText(rec.comment));
    });
  const finalCleanMinutes =
    !session.finalCleanDismissed && hasAnyAddedOrPendingDose ? FINAL_CLEAN_WAIT_MINUTES : 0;

  let dosingTimerRemainingMs = 0;
  let dosingTimerEndMs = nowMs;

  if (activeTimer) {
    if (activeTimer.kind === 'final_clean') {
      dosingTimerRemainingMs = remainingMs;
      dosingTimerEndMs = activeTimer.readyAtMs;
    } else {
      const afterCurrentMs = (futureInterStepMinutes + finalCleanMinutes) * 60000;
      dosingTimerRemainingMs = remainingMs + afterCurrentMs;
      dosingTimerEndMs = Math.max(nowMs, activeTimer.readyAtMs) + afterCurrentMs;
    }
  } else if (pendingSteps.length > 0) {
    const plannedTotalMs = (futureInterStepMinutes + finalCleanMinutes) * 60000;
    let anchorMs = session.startedAtMs;
    for (const s of sortedAllSteps) {
      const rec = completionsByStep.get(s.stepNumber);
      if (!rec || isSkippedText(rec.comment)) continue;
      const ts = Date.parse(rec.completedAtISO);
      if (Number.isFinite(ts) && ts > anchorMs) {
        anchorMs = ts;
      }
    }
    const plannedEndMs = anchorMs + plannedTotalMs;
    if (plannedEndMs > nowMs) {
      dosingTimerRemainingMs = plannedEndMs - nowMs;
      dosingTimerEndMs = plannedEndMs;
    } else {
      dosingTimerRemainingMs = plannedTotalMs;
      dosingTimerEndMs = nowMs + plannedTotalMs;
    }
  }

  const dosingTimerCountdownLabel = formatLiveClockMs(dosingTimerRemainingMs);
  const dosingTimerEndLabel = formatPoolTimeOnly(dosingTimerEndMs) || '';
  const isNextStepInstructionsOpen = Boolean(
    nextPendingStep && expandedInstructionsStep === nextPendingStep.stepNumber
  );

  const shortcutHref =
    activeTimer && !isTimerReady
      ? buildAppleShortcutUrl({
          shortcutName: alertPrefs.shortcutName,
          inputMode: alertPrefs.shortcutInputMode,
          remainingMinutes: remainingMs / 60000,
          readyAtLabel: activeTimer.readyAtLabel,
          title: activeTimer.title,
          nextActionLabel: activeTimer.nextActionLabel,
        })
      : null;

  const activePushoverStatus =
    activeTimer && pushoverStatus && pushoverStatus.timerId === activeTimer.id
      ? pushoverStatus
      : activeTimer && session.scheduledPushoverIds.includes(activeTimer.id)
        ? {
            timerId: activeTimer.id,
            state: 'scheduled' as const,
            message: `Pushover iPhone alert scheduled for ${activeTimer.readyAtLabel} PT`,
          }
        : null;

  const handleManualSchedulePushover = async () => {
    if (!activeTimer || !auth || isSandbox) return;
    const remMs = Math.max(0, activeTimer.readyAtMs - Date.now());
    const delayMinutes = Math.max(1, Math.ceil(remMs / 60000));
    const timerId = activeTimer.id;

    setPushoverStatus({
      timerId,
      state: 'sending',
      message: 'Scheduling Pushover iPhone alert...',
    });

    const title =
      activeTimer.kind === 'final_clean'
        ? 'ClearWater: 30-Min Cleaning Mode Complete'
        : `ClearWater: Safe to Add Step ${activeTimer.nextStep}`;
    const message =
      activeTimer.kind === 'final_clean'
        ? `Final circulation wait is complete (${activeTimer.readyAtLabel} PT). You can exit Cleaning Mode.`
        : `Wait complete (${activeTimer.readyAtLabel} PT). Ready for ${activeTimer.nextActionLabel}.`;

    const res = await scheduleDosingAlertAction({
      auth,
      alertId: `${reportKey}:${timerId}`,
      delayMinutes,
      readyAtISO: new Date(activeTimer.readyAtMs).toISOString(),
      title,
      message,
      priority: activeTimer.severity === 'critical' ? 1 : 0,
      sound: activeTimer.severity === 'critical' ? 'siren' : 'pushover',
    });

    if (res.ok) {
      onUpdateSession((prev) => {
        if (!prev || prev.scheduledPushoverIds.includes(timerId)) return prev;
        return {
          ...prev,
          scheduledPushoverIds: [...prev.scheduledPushoverIds, timerId],
        };
      });
      setPushoverStatus({
        timerId,
        state: 'scheduled',
        message: `Pushover iPhone alert scheduled for ${activeTimer.readyAtLabel} PT${
          res.recipient ? ` (${res.recipient})` : ''
        }`,
      });
    } else {
      setPushoverStatus({
        timerId,
        state: res.notDeployed || res.notConfigured ? 'not_configured' : 'error',
        message: res.error || 'Could not schedule Pushover alert.',
      });
    }
  };

  const handleSendTestPushover = async () => {
    if (!auth || isSandbox || testAlertState.busy) return;
    setTestAlertState({ busy: true });
    const res = await scheduleDosingAlertAction({
      auth,
      alertId: `test-${Date.now()}`,
      delayMinutes: 0,
      readyAtISO: new Date().toISOString(),
      title: 'ClearWater Test Alert',
      message: `iPhone Pushover alerts are active for ${editorName || 'your account'}.`,
      priority: 0,
      sound: 'pushover',
    });
    if (res.ok) {
      setTestAlertState({
        busy: false,
        ok: true,
        message: `Test Pushover sent${res.recipient ? ` to ${res.recipient}` : ''}! Check your iPhone.`,
      });
    } else {
      setTestAlertState({
        busy: false,
        ok: false,
        message: res.notDeployed
          ? 'Deploy the scheduleDosingAlert handler in Google Apps Script first (see GAS API doc).'
          : res.error || 'Pushover test failed.',
      });
    }
  };

  const handleToggleBrowserNotify = async (checked: boolean) => {
    if (checked) {
      const perm = await requestBrowserNotificationPermission();
      onUpdateAlertPrefs({ ...alertPrefs, browserNotifyEnabled: perm === 'granted' });
    } else {
      onUpdateAlertPrefs({ ...alertPrefs, browserNotifyEnabled: false });
    }
  };

  return (
    <div className="cw-session-panel" role="region" aria-label="Guided Dosing Session Timer">
      <div className="cw-session-header">
        <div className="cw-session-clock-group">
          <span
            className={`cw-session-live-dot${dosingTimerRemainingMs === 0 ? ' is-done' : ''}`}
            aria-hidden="true"
          />
          <span className="cw-session-clock-label">Dosing Timer</span>
          <strong className="cw-session-clock-value">{dosingTimerCountdownLabel}</strong>
          <span className="cw-session-started-meta">
            {dosingTimerRemainingMs > 0 && dosingTimerEndLabel
              ? `Ends at ${dosingTimerEndLabel} PT`
              : dosingTimerEndLabel && activeTimer?.kind === 'final_clean'
                ? `Ended at ${dosingTimerEndLabel} PT`
                : 'Complete'}{' '}
            &middot; {completedCount}/{steps.length} steps
          </span>
        </div>
        <div className="cw-session-header-actions">
          {onToggleShowSteps && (
            <button
              type="button"
              className="cw-session-ghost-btn"
              aria-pressed={!isStepsHidden}
              onClick={onToggleShowSteps}
              title={
                isStepsHidden
                  ? 'Show all individual dosing step cards below'
                  : 'Hide individual dosing step cards to simplify the page'
              }
            >
              {isStepsHidden ? 'Show Steps' : 'Hide Steps'}
            </button>
          )}
          <button
            type="button"
            className="cw-session-ghost-btn"
            aria-expanded={showSettings}
            onClick={() => setShowSettings((prev) => !prev)}
          >
            iPhone Alerts {showSettings ? '▲' : '▼'}
          </button>
          <button
            type="button"
            className="cw-session-end-btn"
            onClick={onEndSession}
            title="Stop the dosing session timer and restore full step cards"
          >
            End Session
          </button>
        </div>
      </div>

      {/* Active Wait Countdown or Ready Banner */}
      {activeTimer ? (
        <div
          className={`cw-session-timer-box${
            isTimerReady
              ? ' is-ready'
              : isNonStandardWait
                ? ' is-nonstandard-wait'
                : activeTimer.severity === 'critical'
                  ? ' is-critical'
                  : ' is-waiting'
          }`}
          role="status"
        >
          <div className="cw-session-timer-top">
            <div className="cw-session-timer-copy">
              <div className="cw-session-timer-kicker">
                <span>
                  {isTimerReady
                    ? activeTimer.kind === 'final_clean'
                      ? 'CLEANING MODE COMPLETE'
                      : 'WAIT COMPLETE — SAFE TO ADD NEXT STEP'
                    : activeTimer.kind === 'final_clean'
                      ? 'FINAL CIRCULATION TIMER'
                      : activeTimer.severity === 'critical'
                        ? 'SAFETY WAIT TIMER (REQUIRED)'
                        : 'INTER-STEP WAIT TIMER'}
                </span>
                {!isTimerReady && isNonStandardWait && (
                  <span className="cw-session-wait-alert-badge">
                    {formatWaitDurationTag(activeTimer.waitMinutes)}
                  </span>
                )}
              </div>
              <div className="cw-session-timer-next">{activeTimer.nextActionLabel}</div>
            </div>
            <div className="cw-session-timer-readout">
              <span className="cw-session-countdown-digits">
                {isTimerReady ? 'READY' : formatLiveClockMs(remainingMs)}
              </span>
              <span className="cw-session-ready-time">
                {isTimerReady
                  ? `since ${activeTimer.readyAtLabel} PT`
                  : `ready at ${activeTimer.readyAtLabel} PT`}
              </span>
            </div>
          </div>

          <div className="cw-session-progress-track" aria-hidden="true">
            <div
              className="cw-session-progress-fill"
              style={{ width: `${progressPct.toFixed(1)}%` }}
            />
          </div>

          {!isTimerReady ? (
            <div className="cw-session-alert-actions">
              {shortcutHref && (
                <a
                  href={shortcutHref}
                  className="cw-session-alert-btn is-primary"
                  onClick={() => unlockWebAudio()}
                >
                  Set iPhone Timer (Shortcut)
                </a>
              )}
              {!isSandbox && auth && (
                <button
                  type="button"
                  className="cw-session-alert-btn"
                  disabled={activePushoverStatus?.state === 'sending'}
                  onClick={() => void handleManualSchedulePushover()}
                >
                  {activePushoverStatus?.state === 'scheduled'
                    ? 'Re-send Pushover'
                    : activePushoverStatus?.state === 'sending'
                      ? 'Scheduling...'
                      : 'Schedule Pushover'}
                </button>
              )}
              <button
                type="button"
                className="cw-session-alert-btn"
                onClick={() =>
                  downloadCalendarAlarmIcs({
                    title: `ClearWater: ${activeTimer.nextActionLabel}`,
                    description: `${activeTimer.title}. Ready at ${activeTimer.readyAtLabel} PT.`,
                    fireAtMs: activeTimer.readyAtMs,
                  })
                }
              >
                Calendar Alarm (.ics)
              </button>
              {activeTimer.kind === 'inter_step' &&
                nextPendingStep &&
                nextPendingStep.instructions && (
                  <button
                    type="button"
                    className={`cw-session-alert-btn is-instructions${
                      isNextStepInstructionsOpen ? ' is-open' : ''
                    }`}
                    aria-expanded={isNextStepInstructionsOpen}
                    onClick={() =>
                      setExpandedInstructionsStep((prev) =>
                        prev === nextPendingStep.stepNumber ? null : nextPendingStep.stepNumber
                      )
                    }
                  >
                    Instructions
                  </button>
                )}
              <button
                type="button"
                className="cw-session-alert-btn is-skip"
                onClick={handleSkipActiveWait}
                title={
                  activeTimer.kind === 'final_clean'
                    ? 'Dismiss the 30-minute final Cleaning Mode countdown'
                    : `Skip remaining wait countdown and advance directly to Step ${activeTimer.nextStep}`
                }
              >
                {activeTimer.kind === 'final_clean'
                  ? 'Skip Wait & Finish'
                  : `Skip to Step ${activeTimer.nextStep} →`}
              </button>
            </div>
          ) : (
            <div className="cw-session-alert-actions">
              {activeTimer.kind === 'inter_step' &&
                nextPendingStep &&
                nextPendingStep.instructions && (
                  <button
                    type="button"
                    className={`cw-session-alert-btn is-instructions${
                      isNextStepInstructionsOpen ? ' is-open' : ''
                    }`}
                    aria-expanded={isNextStepInstructionsOpen}
                    onClick={() =>
                      setExpandedInstructionsStep((prev) =>
                        prev === nextPendingStep.stepNumber ? null : nextPendingStep.stepNumber
                      )
                    }
                  >
                    Instructions
                  </button>
                )}
              {activeTimer.kind === 'inter_step' && nextPendingStep && (
                <button
                  type="button"
                  className={`cw-session-alert-btn is-ready-cta${
                    !onQuickCompleteStep ? ' is-guest-disabled' : ''
                  }`}
                  disabled={isBusy || !onQuickCompleteStep}
                  title={!onQuickCompleteStep ? 'Sign in to mark complete' : undefined}
                  onClick={() => {
                    if (!onQuickCompleteStep) return;
                    unlockWebAudio();
                    void onQuickCompleteStep(nextPendingStep);
                  }}
                >
                  {isBusy ? 'Saving...' : 'Mark Complete'}
                </button>
              )}
              {activeTimer.kind === 'inter_step' && nextPendingStep && onQuickSkipStep && (
                <button
                  type="button"
                  className="cw-session-alert-btn is-skip"
                  disabled={isBusy}
                  onClick={() => {
                    unlockWebAudio();
                    void onQuickSkipStep(nextPendingStep);
                  }}
                >
                  {stepAfterNextPending
                    ? `Skip to Step ${stepAfterNextPending.stepNumber} →`
                    : `Skip Step ${nextPendingStep.stepNumber}`}
                </button>
              )}
              {activeTimer.kind === 'final_clean' && (
                <button
                  type="button"
                  className="cw-session-alert-btn is-ready-cta"
                  onClick={() => {
                    onUpdateSession((prev) =>
                      prev ? { ...prev, finalCleanDismissed: true } : null
                    );
                    onEndSession();
                  }}
                >
                  Done — Finish Dosing Session
                </button>
              )}
              {alertPrefs.browserSoundEnabled && (
                <button
                  type="button"
                  className="cw-session-alert-btn"
                  onClick={() => playTimerChime()}
                >
                  Replay Chime
                </button>
              )}
            </div>
          )}

          {activeTimer.kind === 'inter_step' &&
            nextPendingStep &&
            isNextStepInstructionsOpen &&
            nextPendingStep.instructions && (
              <div className="cw-session-instructions-box" role="region" aria-label="Step dosing instructions">
                <div className="cw-session-instructions-label">
                  Step {nextPendingStep.stepNumber} Instructions
                </div>
                <p>{nextPendingStep.instructions}</p>
              </div>
            )}

          {activePushoverStatus && !isTimerReady && (
            <div
              className={`cw-session-pushover-status is-${activePushoverStatus.state}`}
              role="status"
            >
              {activePushoverStatus.message}
            </div>
          )}
        </div>
      ) : nextPendingStep ? (
        <div className="cw-session-next-box">
          <div className="cw-session-next-row">
            <div className="cw-session-next-copy">
              <span className="cw-session-next-kicker">READY NOW</span>
              <strong>{formatStepSummary(nextPendingStep)}</strong>
              <span className="cw-session-next-hint">
                Add this step while in Cleaning Mode, then select Mark Complete to start the next
                wait timer automatically.
              </span>
            </div>
            <div className="cw-session-next-actions">
              {nextPendingStep.instructions && (
                <button
                  type="button"
                  className={`cw-session-instr-btn${isNextStepInstructionsOpen ? ' is-open' : ''}`}
                  aria-expanded={isNextStepInstructionsOpen}
                  onClick={() =>
                    setExpandedInstructionsStep((prev) =>
                      prev === nextPendingStep.stepNumber ? null : nextPendingStep.stepNumber
                    )
                  }
                >
                  Instructions
                </button>
              )}
              <button
                type="button"
                className={`cw-session-quick-done-btn${
                  !onQuickCompleteStep ? ' is-guest-disabled' : ''
                }`}
                disabled={isBusy || !onQuickCompleteStep}
                title={!onQuickCompleteStep ? 'Sign in to mark complete' : undefined}
                onClick={() => {
                  if (!onQuickCompleteStep) return;
                  unlockWebAudio();
                  void onQuickCompleteStep(nextPendingStep);
                }}
              >
                {isBusy ? 'Saving...' : 'Mark Complete'}
              </button>
              {onQuickSkipStep && (
                <button
                  type="button"
                  className="cw-session-skip-btn"
                  disabled={isBusy}
                  onClick={() => {
                    unlockWebAudio();
                    void onQuickSkipStep(nextPendingStep);
                  }}
                >
                  {stepAfterNextPending
                    ? `Skip to Step ${stepAfterNextPending.stepNumber} →`
                    : `Skip Step ${nextPendingStep.stepNumber}`}
                </button>
              )}
            </div>
          </div>
          {isNextStepInstructionsOpen && nextPendingStep.instructions && (
            <div className="cw-session-instructions-box" role="region" aria-label="Step dosing instructions">
              <div className="cw-session-instructions-label">
                Step {nextPendingStep.stepNumber} Instructions
              </div>
              <p>{nextPendingStep.instructions}</p>
            </div>
          )}
        </div>
      ) : allStepsDone ? (
        <div className="cw-session-done-box">
          <strong>All dosing steps completed.</strong> Keep Cleaning Mode running for 30 minutes
          after your final chemical addition.
        </div>
      ) : null}

      {/* Collapsible iPhone Alert Setup Panel */}
      {showSettings && (
        <div className="cw-session-settings">
          <div className="cw-session-settings-title">
            iPhone Alerts Setup (Apple Shortcuts &amp; Pushover)
          </div>

          <div className="cw-session-settings-grid">
            <div className="cw-session-setting-card">
              <div className="cw-session-setting-heading">1. Apple Shortcuts (Native iOS Timer)</div>
              <p className="cw-session-setting-desc">
                In Shortcuts, create{' '}
                <strong>{alertPrefs.shortcutName || 'ClearWater Timer'}</strong> with 2 actions:{' '}
                <strong>1)</strong> <em>Get Numbers from [Shortcut Input]</em>, then{' '}
                <strong>2)</strong> <em>Start Timer for [Numbers] minutes</em>. (Apple Shortcuts
                links always send Text, so <em>Get Numbers</em> converts it to a Number for Start
                Timer.)
              </p>
              <div className="cw-session-setting-row">
                <label className="cw-session-field">
                  <span>Shortcut Name</span>
                  <input
                    type="text"
                    value={alertPrefs.shortcutName}
                    maxLength={80}
                    onChange={(e) =>
                      onUpdateAlertPrefs({ ...alertPrefs, shortcutName: e.target.value })
                    }
                  />
                </label>
                <label className="cw-session-field">
                  <span>Input Format</span>
                  <select
                    value={alertPrefs.shortcutInputMode}
                    onChange={(e) =>
                      onUpdateAlertPrefs({
                        ...alertPrefs,
                        shortcutInputMode: e.target.value as ShortcutInputMode,
                      })
                    }
                  >
                    <option value="minutes">Minutes Only (Recommended)</option>
                    <option value="json">JSON (minutes, readyAt, nextStep)</option>
                  </select>
                </label>
              </div>
              <div className="cw-session-setting-inline-actions">
                <label className="cw-session-checkbox">
                  <input
                    type="checkbox"
                    checked={alertPrefs.autoOpenShortcut}
                    onChange={(e) =>
                      onUpdateAlertPrefs({ ...alertPrefs, autoOpenShortcut: e.target.checked })
                    }
                  />
                  <span>Auto-launch Shortcut immediately when a step wait timer starts</span>
                </label>
                <a
                  href={buildAppleShortcutUrl({
                    shortcutName: alertPrefs.shortcutName,
                    inputMode: alertPrefs.shortcutInputMode,
                    remainingMinutes: 1,
                    readyAtLabel: '1 min test',
                    title: 'ClearWater Timer Test',
                    nextActionLabel: 'Test 1-minute pool timer',
                  })}
                  className="cw-session-test-btn"
                >
                  Test Shortcut (1 min)
                </a>
              </div>
            </div>

            <div className="cw-session-setting-card">
              <div className="cw-session-setting-heading">
                2. Pushover App (Background iPhone Push)
              </div>
              <p className="cw-session-setting-desc">
                Sends an iPhone push alert automatically when the wait expires—even if Safari is
                locked. Uses per-user keys in Google Apps Script Properties.
              </p>
              <div className="cw-session-setting-inline-actions">
                <label className="cw-session-checkbox">
                  <input
                    type="checkbox"
                    checked={alertPrefs.pushoverEnabled}
                    onChange={(e) =>
                      onUpdateAlertPrefs({ ...alertPrefs, pushoverEnabled: e.target.checked })
                    }
                  />
                  <span>Auto-schedule Pushover alert when each wait starts</span>
                </label>
                {!isSandbox && auth ? (
                  <button
                    type="button"
                    className="cw-session-test-btn"
                    disabled={testAlertState.busy}
                    onClick={() => void handleSendTestPushover()}
                  >
                    {testAlertState.busy ? 'Sending...' : 'Send Test Pushover'}
                  </button>
                ) : (
                  <span className="cw-session-muted-note">
                    {isSandbox
                      ? 'Disabled in Sandbox dry-run.'
                      : 'Sign in above to send Pushover alerts.'}
                  </span>
                )}
              </div>
              {testAlertState.message && (
                <div
                  className={`cw-session-test-msg${testAlertState.ok ? ' is-ok' : ' is-err'}`}
                  role="status"
                >
                  {testAlertState.message}
                </div>
              )}
            </div>
          </div>

          <div className="cw-session-browser-row">
            <label className="cw-session-checkbox">
              <input
                type="checkbox"
                checked={alertPrefs.browserSoundEnabled}
                onChange={(e) => {
                  if (e.target.checked) unlockWebAudio();
                  onUpdateAlertPrefs({ ...alertPrefs, browserSoundEnabled: e.target.checked });
                }}
              />
              <span>In-browser chime on timer expiry</span>
            </label>
            <label className="cw-session-checkbox">
              <input
                type="checkbox"
                checked={alertPrefs.browserNotifyEnabled}
                onChange={(e) => void handleToggleBrowserNotify(e.target.checked)}
              />
              <span>Browser popup notification</span>
            </label>
            <button
              type="button"
              className="cw-session-ghost-btn"
              onClick={() => {
                unlockWebAudio();
                playTimerChime();
              }}
            >
              Test Chime
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
