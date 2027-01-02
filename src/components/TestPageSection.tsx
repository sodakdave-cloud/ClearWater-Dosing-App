import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Terminal } from 'lucide-react';
import {
  isAuthFailureError,
  isForbiddenAdminError,
  listTestCardsAction,
  normalizeTestCards,
  runTestFunctionAction,
  saveTestCardsAction,
  type TestCardItem,
} from '../services/reorderApi';
import { isAdminSession, type EditorSession } from '../utils/editorSession';
import type { FlowHistorySample } from '../utils/pumpSpeed';
import { AuthSignInForm, ConfirmModal } from './PortalModals';
import {
  ReportSimulatorCard,
  type SimulatedReportResult,
  type SimulatorFastWaitMode,
  type SimulatorTriStateMode,
} from './ReportSimulatorCard';

interface TestPageSectionProps {
  poolName: string;
  initialTestMode: boolean;
  isActive: boolean;
  editorSession: EditorSession | null;
  onUnlockSession: (session: EditorSession) => void;
  onLockSession: () => void;
  onNavigateToReport?: () => void;
  onSendSandboxToReport?: (summary: {
    modeLabel: string;
    result: SimulatedReportResult;
  }) => void;
  onOpenSandboxEmail?: (summary: {
    modeLabel: string;
    result: SimulatedReportResult;
  }) => void;
  flowHistoryPoints?: ReadonlyArray<FlowHistorySample> | null;
  hiddenLogRowKeys?: ReadonlyArray<string> | null;
  simulatorPreMixMode?: SimulatorTriStateMode;
  onChangeSimulatorPreMixMode?: (mode: SimulatorTriStateMode) => void;
  simulatorFastWaitMode?: SimulatorFastWaitMode;
  onChangeSimulatorFastWaitMode?: (mode: SimulatorFastWaitMode) => void;
  isQaMode?: boolean;
  qaResetSeq?: number;
  onQaMutation?: () => void;
}

const LEGACY_LOCAL_CARDS_KEY = 'clearwater_test_cards_v1';
const LOCAL_CARDS_KEY = 'clearwater_test_cards_v2';

const ACCOUNT_RESET_CARDS: TestCardItem[] = [
  {
    id: 'test-resetUserPassword-Dave',
    section: 'Account & Password Management',
    fn: "resetUserPassword('Dave')",
    desc: "Clear Dave's saved password and active device sessions so Dave can set a new password on next sign-in.",
  },
  {
    id: 'test-resetUserPassword-Tim',
    section: 'Account & Password Management',
    fn: "resetUserPassword('Tim')",
    desc: "Clear Tim's saved password and active device sessions so Tim can set a new password on next sign-in.",
  },
  {
    id: 'test-resetUserPassword-Paul',
    section: 'Account & Password Management',
    fn: "resetUserPassword('Paul')",
    desc: "Clear Paul's saved password and active device sessions so Paul can set a new password on next sign-in.",
  },
];

function formatTestFnLabel(fn: string): string {
  const trimmed = fn.trim();
  return trimmed.includes('(') ? trimmed : `${trimmed}()`;
}

function extractPasswordResetTarget(fn: string): string | null {
  const match = fn.trim().match(/^resetUserPassword\(\s*['"]([A-Za-z]+)['"]\s*\)$/);
  return match ? match[1] : null;
}

const DEFAULT_TEST_CARDS: TestCardItem[] = [
  {
    id: 'test-testWaterGuruCloud',
    section: 'WaterGuru Cloud & Email Tests',
    fn: 'testWaterGuruCloud',
    desc: 'Dry-run WaterGuru Cloud fetch and send test dosing report email.',
  },
  {
    id: 'test-testSuspiciousReadingEmail',
    section: 'WaterGuru Cloud & Email Tests',
    fn: 'testSuspiciousReadingEmail',
    desc: 'Send a sample [SUSPICIOUS DATA] HTML report to the test email.',
  },
  {
    id: 'test-syncLatestWaterGuruAndSendEmail',
    section: 'WaterGuru Cloud & Email Tests',
    fn: 'syncLatestWaterGuruAndSendEmail',
    desc: 'Sync latest reading to sheet, save HTML report, and send dosing email.',
  },
  {
    id: 'test-resetLastValidReading',
    section: 'WaterGuru Cloud & Email Tests',
    fn: 'resetLastValidReading',
    desc: 'Clear the saved last valid reading baseline in Script Properties.',
  },
  {
    id: 'test-testWaterGuruSheetAndEmail',
    section: 'Spreadsheet & Chart Tests',
    fn: 'testWaterGuruSheetAndEmail',
    desc: 'Sync latest reading to logger sheet, refresh charts, and email PNGs.',
  },
  {
    id: 'test-syncLatestWaterGuruToSheet',
    section: 'Spreadsheet & Chart Tests',
    fn: 'syncLatestWaterGuruToSheet',
    desc: 'Log latest WaterGuru Cloud reading to the sheet without emailing.',
  },
  {
    id: 'test-buildWaterGuruCharts',
    section: 'Spreadsheet & Chart Tests',
    fn: 'buildWaterGuruCharts',
    desc: 'Rebuild the five 365-day time-series charts on the Charts tab.',
  },
  {
    id: 'test-testLatestFormScreenshot',
    section: 'OCR & Screenshot Tests',
    fn: 'testLatestFormScreenshot',
    desc: 'Re-run OCR on the most recent Google Form screenshot submission.',
  },
  {
    id: 'test-processLesliesDriveFile',
    section: 'OCR & Screenshot Tests',
    fn: 'processLesliesDriveFile',
    desc: "Run Drive OCR on the sample Leslie's Water Analysis image.",
  },
  {
    id: 'test-checkEmailQuota',
    section: 'Quota & SMS Diagnostics',
    fn: 'checkEmailQuota',
    desc: 'Check remaining daily Gmail/MailApp recipient quota.',
  },
  {
    id: 'test-checkTwilioProperties',
    section: 'Quota & SMS Diagnostics',
    fn: 'checkTwilioProperties',
    desc: 'Verify which Twilio Script Properties are configured.',
  },
  {
    id: 'test-checkTextbeltProperties',
    section: 'Quota & SMS Diagnostics',
    fn: 'checkTextbeltProperties',
    desc: 'Verify which Textbelt Script Properties are configured.',
  },
  {
    id: 'test-testTwilioSms',
    section: 'Quota & SMS Diagnostics',
    fn: 'testTwilioSms',
    desc: 'Send the latest report URL via Twilio to the test number.',
  },
  {
    id: 'test-testTextbeltSms',
    section: 'Quota & SMS Diagnostics',
    fn: 'testTextbeltSms',
    desc: 'Send the latest report URL via Textbelt to the test number.',
  },
  {
    id: 'test-pollWaterGuruCloud',
    section: 'Live Polling & Scheduled Jobs',
    fn: 'pollWaterGuruCloud',
    desc: 'Check WaterGuru Cloud for a new reading, log it, and send report if newer.',
  },
  {
    id: 'test-checkDriveFolderAndSendDosing',
    section: 'Live Polling & Scheduled Jobs',
    fn: 'checkDriveFolderAndSendDosing',
    desc: 'Scan watched Drive folder for new pool images, send reports, and archive them.',
  },
  {
    id: 'test-sendWeeklyWaterGuruCharts',
    section: 'Live Polling & Scheduled Jobs',
    fn: 'sendWeeklyWaterGuruCharts',
    desc: 'Refresh the 365-day charts and email them as inline PNGs.',
  },
  {
    id: 'test-setupWaterGuruSheet',
    section: 'Setup & Triggers',
    fn: 'setupWaterGuruSheet',
    desc: 'Create or verify the WaterGuru Cloud Log spreadsheet and return its URL.',
  },
  {
    id: 'test-getLatestWebAppReportLink',
    section: 'Setup & Triggers',
    fn: 'getLatestWebAppReportLink',
    desc: 'Return the deployed Safari Web App URL for the latest report.',
  },
  {
    id: 'test-setupWaterGuruCloudTrigger',
    section: 'Setup & Triggers',
    fn: 'setupWaterGuruCloudTrigger',
    desc: 'Install the 5-minute WaterGuru Cloud polling trigger (replaces existing).',
  },
  {
    id: 'test-setupDriveFolderTrigger',
    section: 'Setup & Triggers',
    fn: 'setupDriveFolderTrigger',
    desc: 'Install the 15-minute Drive folder watcher trigger (replaces existing).',
  },
  {
    id: 'test-removeDriveFolderTrigger',
    section: 'Setup & Triggers',
    fn: 'removeDriveFolderTrigger',
    desc: 'Remove the scheduled Drive folder watcher trigger.',
  },
  {
    id: 'test-setupFormTrigger',
    section: 'Setup & Triggers',
    fn: 'setupFormTrigger',
    desc: 'Attach the Google Form screenshot onFormSubmit trigger (replaces existing).',
  },
  {
    id: 'test-setupWeeklyChartsTrigger',
    section: 'Setup & Triggers',
    fn: 'setupWeeklyChartsTrigger',
    desc: 'Install the weekly Sunday 8 AM charts email trigger (replaces existing).',
  },
  ...ACCOUNT_RESET_CARDS,
];

type RunStatus = 'idle' | 'running' | 'ok' | 'err';

function loadCachedCards(): TestCardItem[] {
  try {
    const rawV2 = window.localStorage.getItem(LOCAL_CARDS_KEY);
    if (rawV2) {
      const parsed = normalizeTestCards(JSON.parse(rawV2));
      return parsed.length > 0 ? parsed : DEFAULT_TEST_CARDS;
    }
    const rawV1 = window.localStorage.getItem(LEGACY_LOCAL_CARDS_KEY);
    if (rawV1) {
      const parsedV1 = normalizeTestCards(JSON.parse(rawV1));
      if (parsedV1.length > 0) {
        const existingFns = new Set(parsedV1.map((c) => c.fn));
        const merged = [
          ...parsedV1,
          ...ACCOUNT_RESET_CARDS.filter((c) => !existingFns.has(c.fn)),
        ];
        saveCachedCards(merged);
        return merged;
      }
    }
    return DEFAULT_TEST_CARDS;
  } catch {
    return DEFAULT_TEST_CARDS;
  }
}

function saveCachedCards(cards: TestCardItem[]): void {
  try {
    window.localStorage.setItem(LOCAL_CARDS_KEY, JSON.stringify(cards));
  } catch {
    // Ignore storage quota errors
  }
}

export function TestPageSection({
  poolName,
  initialTestMode,
  isActive,
  editorSession,
  onUnlockSession,
  onLockSession,
  onNavigateToReport,
  onSendSandboxToReport,
  onOpenSandboxEmail,
  flowHistoryPoints,
  hiddenLogRowKeys,
  simulatorPreMixMode = 'auto',
  onChangeSimulatorPreMixMode,
  simulatorFastWaitMode = 'all',
  onChangeSimulatorFastWaitMode,
  isQaMode = false,
  qaResetSeq = 0,
  onQaMutation,
}: TestPageSectionProps) {
  const unlocked = isAdminSession(editorSession);
  const isSignedInNonAdmin = Boolean(editorSession && !unlocked);
  const [lockError, setLockError] = useState<string | null>(null);

  const [testMode, setTestMode] = useState(initialTestMode);
  const [isRunning, setIsRunning] = useState(false);
  const [outputTitle, setOutputTitle] = useState('Ready to run a test function');
  const [runStatus, setRunStatus] = useState<RunStatus>('idle');
  const [outputLog, setOutputLog] = useState(
    'Select any test button below to execute it on the server and view the result.'
  );
  const [isTerminalVisible, setIsTerminalVisible] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const toggleGroup = useCallback((title: string) => {
    setOpenGroups((prev) => ({ ...prev, [title]: !prev[title] }));
  }, []);

  // Test cards state + Edit mode (Edit Projects pattern)
  const [cards, setCards] = useState<TestCardItem[]>(() => loadCachedCards());
  const qaCardsSnapshotRef = useRef<TestCardItem[] | null>(null);
  const wasQaModeRef = useRef<boolean>(false);
  const [isEditingCards, setIsEditingCards] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [sectionInput, setSectionInput] = useState('');
  const [fnInput, setFnInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [isSavingCard, setIsSavingCard] = useState(false);
  const [editStatusMsg, setEditStatusMsg] = useState<{ text: string; isError: boolean } | null>(
    null
  );

  // Drag-and-drop state
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null);

  // Custom confirmation modal
  const [confirmState, setConfirmState] = useState<{ open: boolean; message: string }>({
    open: false,
    message: '',
  });
  const confirmResolverRef = useRef<((confirmed: boolean) => void) | null>(null);

  const formCardRef = useRef<HTMLDivElement | null>(null);
  const firstFormInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTestMode(initialTestMode);
  }, [initialTestMode]);

  // Snapshot test cards when entering QA Mode and restore production cards on reset/exit
  useEffect(() => {
    if (isQaMode && !wasQaModeRef.current) {
      qaCardsSnapshotRef.current = cards.map((c) => ({ ...c }));
    } else if (!isQaMode && wasQaModeRef.current && qaCardsSnapshotRef.current) {
      setCards(qaCardsSnapshotRef.current.map((c) => ({ ...c })));
      qaCardsSnapshotRef.current = null;
      setEditStatusMsg(null);
    }
    wasQaModeRef.current = isQaMode;
  }, [isQaMode, cards]);

  useEffect(() => {
    if (isQaMode && qaResetSeq > 0 && qaCardsSnapshotRef.current) {
      setCards(qaCardsSnapshotRef.current.map((c) => ({ ...c })));
      setEditStatusMsg({
        text: 'QA Mode reset: restored production test cards.',
        isError: false,
      });
    }
  }, [isQaMode, qaResetSeq]);

  // Optionally sync cards from GAS if getTestCards is deployed
  useEffect(() => {
    if (isQaMode) return;
    let active = true;
    listTestCardsAction().then((res) => {
      if (active && res.ok && res.cards.length > 0) {
        setCards(res.cards);
        saveCachedCards(res.cards);
      }
    });
    return () => {
      active = false;
    };
  }, [isQaMode]);

  const resetForm = useCallback(() => {
    setEditingCardId(null);
    setSectionInput('');
    setFnInput('');
    setDescInput('');
    setIsFormOpen(false);
  }, []);

  const exitEditMode = useCallback(() => {
    setIsEditingCards(false);
    resetForm();
    setDraggedId(null);
    setDropTarget(null);
    document.body.classList.remove('cw-test-editing');
  }, [resetForm]);

  useEffect(() => {
    const activeEditing = unlocked && isEditingCards;
    document.body.classList.toggle('cw-test-editing', activeEditing);
    return () => {
      document.body.classList.remove('cw-test-editing');
    };
  }, [unlocked, isEditingCards]);

  // Auto-exit edit mode when switching tabs
  useEffect(() => {
    if (!isActive && isEditingCards) {
      exitEditMode();
    }
  }, [isActive, isEditingCards, exitEditMode]);

  const showConfirmModal = useCallback((message: string): Promise<boolean> => {
    return new Promise((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmState({ open: true, message });
    });
  }, []);

  const handleConfirmYes = useCallback(() => {
    setConfirmState({ open: false, message: '' });
    confirmResolverRef.current?.(true);
    confirmResolverRef.current = null;
  }, []);

  const handleConfirmNo = useCallback(() => {
    setConfirmState({ open: false, message: '' });
    confirmResolverRef.current?.(false);
    confirmResolverRef.current = null;
  }, []);

  const lockTestPage = useCallback(
    (message?: string) => {
      onLockSession();
      exitEditMode();
      setEditStatusMsg(null);
      setLockError(message || null);
    },
    [exitEditMode, onLockSession]
  );

  const persistCards = useCallback(
    async (
      nextCards: TestCardItem[],
      successLabel: string
    ): Promise<{ ok: true; cards: TestCardItem[] } | { ok: false }> => {
      if (isQaMode) {
        setCards(nextCards);
        onQaMutation?.();
        setEditStatusMsg({
          text: `${successLabel} (QA Mode: in memory only — will be removed when QA Mode exits).`,
          isError: false,
        });
        return { ok: true, cards: nextCards };
      }

      if (!isAdminSession(editorSession) || !editorSession) {
        lockTestPage('Admin access (Dave or Tim) is required to modify test cards.');
        return { ok: false };
      }

      const res = await saveTestCardsAction(nextCards, {
        token: editorSession.token,
        passcode: editorSession.passcode,
      });
      if (!res.ok) {
        if (res.notDeployed) {
          saveCachedCards(nextCards);
          setCards(nextCards);
          setEditStatusMsg({
            text: `${successLabel} (saved in this browser; deploy getTestCards/saveTestCards in GAS to sync across devices).`,
            isError: false,
          });
          return { ok: true, cards: nextCards };
        }
        if (isForbiddenAdminError(res.error)) {
          exitEditMode();
          setEditStatusMsg({ text: res.error, isError: true });
          return { ok: false };
        }
        if (isAuthFailureError(res.error)) {
          lockTestPage(res.error);
          return { ok: false };
        }
        setEditStatusMsg({ text: res.error, isError: true });
        return { ok: false };
      }

      saveCachedCards(res.cards);
      setCards(res.cards);
      setEditStatusMsg({ text: successLabel, isError: false });
      return { ok: true, cards: res.cards };
    },
    [editorSession, exitEditMode, isQaMode, lockTestPage, onQaMutation]
  );

  const toggleEditCards = useCallback(() => {
    setEditStatusMsg(null);
    if (isEditingCards) {
      exitEditMode();
    } else {
      setIsEditingCards(true);
    }
  }, [exitEditMode, isEditingCards]);

  const openAddForm = useCallback(() => {
    setEditStatusMsg(null);
    setEditingCardId(null);
    setSectionInput('');
    setFnInput('');
    setDescInput('');
    setIsFormOpen(true);
    window.setTimeout(() => {
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      firstFormInputRef.current?.focus();
    }, 20);
  }, []);

  const startEditCard = useCallback((card: TestCardItem) => {
    setEditStatusMsg(null);
    setEditingCardId(card.id);
    setSectionInput(card.section);
    setFnInput(card.fn);
    setDescInput(card.desc);
    setIsFormOpen(true);
    window.setTimeout(() => {
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      firstFormInputRef.current?.focus();
    }, 20);
  }, []);

  const handleCardFormSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (isSavingCard) return;

      const section = sectionInput.trim() || 'Custom Tests';
      const cleanedFn = fnInput.trim().replace(/\(\)$/, '');
      const desc = descInput.trim();

      if (
        !cleanedFn ||
        !/^[A-Za-z_$][A-Za-z0-9_$]*(\('[A-Za-z0-9 _.-]+'\))?$/.test(cleanedFn)
      ) {
        setEditStatusMsg({
          text: "Enter a valid Apps Script function name (e.g. checkEmailQuota or resetUserPassword('Paul')).",
          isError: true,
        });
        return;
      }

      const updating = editingCardId !== null;
      const nextCards = updating
        ? cards.map((item) =>
            item.id === editingCardId
              ? { ...item, section, fn: cleanedFn, desc }
              : item
          )
        : [
            ...cards,
            {
              id: `test-${Date.now()}-${cleanedFn}`,
              section,
              fn: cleanedFn,
              desc,
            },
          ];

      setIsSavingCard(true);
      setEditStatusMsg({ text: updating ? 'Updating...' : 'Saving...', isError: false });

      const result = await persistCards(nextCards, updating ? 'Updated.' : 'Saved.');
      setIsSavingCard(false);

      if (result.ok) {
        resetForm();
      }
    },
    [
      cards,
      descInput,
      editingCardId,
      fnInput,
      isSavingCard,
      persistCards,
      resetForm,
      sectionInput,
    ]
  );

  const handleDeleteCard = useCallback(
    async (card: TestCardItem) => {
      const confirmed = await showConfirmModal(`Delete "${formatTestFnLabel(card.fn)}"?`);
      if (!confirmed) return;

      const nextCards = cards.filter((item) => item.id !== card.id);
      setEditStatusMsg({ text: 'Deleting...', isError: false });
      const result = await persistCards(nextCards, 'Deleted.');
      if (result.ok && editingCardId === card.id) {
        resetForm();
      }
    },
    [cards, editingCardId, persistCards, resetForm, showConfirmModal]
  );

  const handleResetDefaults = useCallback(async () => {
    const confirmed = await showConfirmModal(
      `Restore the default ${DEFAULT_TEST_CARDS.length} diagnostic test cards?`
    );
    if (!confirmed) return;

    setEditStatusMsg({ text: 'Restoring defaults...', isError: false });
    const result = await persistCards(DEFAULT_TEST_CARDS, 'Defaults restored.');
    if (result.ok) {
      resetForm();
    }
  }, [persistCards, resetForm, showConfirmModal]);

  const reorderCards = useCallback(
    async (sourceId: string, targetId: string, after: boolean) => {
      if (!sourceId || !targetId || sourceId === targetId) return;

      const previous = cards.map((item) => ({ ...item }));
      const fromIdx = previous.findIndex((item) => item.id === sourceId);
      const targetIdxRaw = previous.findIndex((item) => item.id === targetId);
      if (fromIdx === -1 || targetIdxRaw === -1) return;

      const next = [...previous];
      const [moved] = next.splice(fromIdx, 1);
      const adjustedTargetIdx = next.findIndex((item) => item.id === targetId);
      if (adjustedTargetIdx === -1) return;

      // If dropped onto a card in a different section, move into that section
      const targetSection = next[adjustedTargetIdx].section;
      const movedCard =
        moved.section !== targetSection ? { ...moved, section: targetSection } : moved;

      const insertAt = after ? adjustedTargetIdx + 1 : adjustedTargetIdx;
      next.splice(insertAt, 0, movedCard);

      // Optimistic local update
      setCards(next);
      setEditStatusMsg({ text: 'Saving order...', isError: false });

      const result = await persistCards(next, 'Order saved.');
      if (!result.ok) {
        setCards(previous);
      }
    },
    [cards, persistCards]
  );

  const runTest = useCallback(
    async (fnName: string) => {
      if (isRunning) return;
      if (!isAdminSession(editorSession) || !editorSession) {
        lockTestPage('Admin access (Dave or Tim) is required to run diagnostic functions.');
        return;
      }

      const resetTarget = extractPasswordResetTarget(fnName);
      if (resetTarget) {
        const confirmed = await showConfirmModal(
          `Reset ${resetTarget}'s password and sign out all of ${resetTarget}'s remembered devices? ${resetTarget} will be prompted to create a new password on next sign-in.`
        );
        if (!confirmed) return;
      }

      const fnLabel = formatTestFnLabel(fnName);
      if (isQaMode) {
        setOutputTitle(`${fnLabel} simulated (QA Mode)`);
        setRunStatus('ok');
        setOutputLog(
          `QA Mode is active: "${fnLabel}" was not executed against the live Apps Script backend or Google Sheet. Exit QA Mode to run live server diagnostics.`
        );
        return;
      }

      setIsRunning(true);
      setOutputTitle(`Running ${fnLabel}...`);
      setRunStatus('running');
      setOutputLog('Executing on Apps Script server...');

      const res = await runTestFunctionAction(fnName, {
        token: editorSession.token,
        passcode: editorSession.passcode,
      });
      setIsRunning(false);

      if (!res.ok) {
        if (isForbiddenAdminError(res.error)) {
          setOutputTitle(`${fnLabel} blocked`);
          setRunStatus('err');
          setOutputLog(res.error);
          return;
        }
        if (isAuthFailureError(res.error)) {
          lockTestPage(res.error);
          return;
        }
        setOutputTitle(`${fnLabel} failed`);
        setRunStatus('err');
        setOutputLog(res.error);
        return;
      }

      if (typeof res.testMode === 'boolean') {
        setTestMode(res.testMode);
      } else if (fnName === 'enableTestMode') {
        setTestMode(true);
      } else if (fnName === 'disableTestMode') {
        setTestMode(false);
      }

      setOutputTitle(
        `${fnLabel} completed${res.completedAt ? ` at ${res.completedAt}` : ''}`
      );
      setRunStatus('ok');
      setOutputLog(JSON.stringify(res.result ?? { ok: true }, null, 2));

      if (
        resetTarget &&
        editorSession.editor.trim().toLowerCase() === resetTarget.toLowerCase()
      ) {
        lockTestPage(
          `Password reset for ${resetTarget}. Select ${resetTarget} below to create your new password.`
        );
      }
    },
    [editorSession, isRunning, lockTestPage, showConfirmModal]
  );

  const groupedCards = useMemo(() => {
    const groups: { title: string; items: { card: TestCardItem; globalIndex: number }[] }[] = [];
    const map = new Map<string, { card: TestCardItem; globalIndex: number }[]>();

    cards.forEach((card, globalIndex) => {
      const title = card.section || 'Custom Tests';
      let bucket = map.get(title);
      if (!bucket) {
        bucket = [];
        map.set(title, bucket);
        groups.push({ title, items: bucket });
      }
      bucket.push({ card, globalIndex });
    });

    return groups;
  }, [cards]);

  const sectionNames = useMemo(
    () => Array.from(new Set(cards.map((c) => c.section).filter(Boolean))),
    [cards]
  );

  const statusLabel =
    runStatus === 'running'
      ? 'Running'
      : runStatus === 'ok'
        ? 'Success'
        : runStatus === 'err'
          ? 'Error'
          : 'Idle';

  return (
    <div className="cw-test-wrap">
      <div className="cw-test-header">
        <div className="cw-card-header-row">
          <div>
            <h1>Tools &amp; Simulator</h1>
            <p>{poolName} &middot; Admin diagnostics &amp; sandbox simulator</p>
          </div>
        </div>
      </div>

      {isSignedInNonAdmin ? (
        <div className="cw-test-panel cw-lock-panel">
          <h2 className="cw-lock-title">Admin Access Required</h2>
          <p className="cw-lock-note">
            You are signed in as <strong>{editorSession?.editor}</strong> (Dosing access). The
            Tools &amp; Simulator page is restricted to Admins (Dave and Tim). You can mark
            dosing steps complete on the Dosing Report.
          </p>
          <div className="cw-role-notice-actions">
            {onNavigateToReport && (
              <button
                type="button"
                className="cw-btn-primary"
                onClick={onNavigateToReport}
              >
                Go to Dosing Report
              </button>
            )}
            <button
              type="button"
              className="cw-refresh-btn"
              onClick={() => lockTestPage()}
            >
              Switch Account
            </button>
          </div>
        </div>
      ) : !unlocked ? (
        <div className="cw-test-panel cw-lock-panel">
          <h2 className="cw-lock-title">Admin Access Required</h2>
          <p className="cw-lock-note">
            Select an Admin account (Dave or Tim) to sign in—or create your password on first
            visit—to view and run diagnostic functions.
          </p>
          {lockError && (
            <div className="cw-lock-error" role="alert">
              {lockError}
            </div>
          )}
          <AuthSignInForm
            active={isActive && !unlocked && !isSignedInNonAdmin}
            adminOnly
            submitLabel="Unlock Tools & Simulator"
            onSuccess={(session) => {
              setLockError(null);
              onUnlockSession(session);
            }}
          />
        </div>
      ) : (
        <div className="cw-test-panel">
          <ReportSimulatorCard
            poolName={poolName}
            testMode={testMode}
            isTestModeBusy={isRunning}
            onToggleTestMode={(next) => runTest(next ? 'enableTestMode' : 'disableTestMode')}
            onSendToLatestReport={onSendSandboxToReport}
            onOpenSendEmail={onOpenSandboxEmail}
            flowHistoryPoints={flowHistoryPoints}
            hiddenLogRowKeys={hiddenLogRowKeys}
            preMixMode={simulatorPreMixMode}
            onChangePreMixMode={onChangeSimulatorPreMixMode}
            fastWaitMode={simulatorFastWaitMode}
            onChangeFastWaitMode={onChangeSimulatorFastWaitMode}
            onSimulatedResult={({ modeLabel, result }) => {
              setOutputTitle(`simulateWaterGuruReport() — ${modeLabel} (Dry-Run)`);
              setRunStatus('ok');
              setOutputLog(
                JSON.stringify(
                  {
                    sandbox: true,
                    writesToLogOrCharts: false,
                    generatedAt: result.generatedAtLabel,
                    status: result.overallStatus,
                    headline: result.overallHeadline,
                    activeSeason: result.activeSeason,
                    coldGuardActive: result.coldGuardActive,
                    lowFlowDetected: result.lowFlowDetected,
                    values: result.parsedValues,
                    recommendedSteps: result.steps.map((s) => ({
                      step: s.stepNumber,
                      chemical: s.chemical,
                      amount: s.amount,
                      paused: Boolean(s.pausedBySafeguard),
                    })),
                  },
                  null,
                  2
                )
              );
            }}
          />

          <div className="cw-test-tools-bar">
            <button
              type="button"
              className={`cw-refresh-btn cw-terminal-toggle-btn${isTerminalVisible ? ' is-active' : ''}`}
              aria-expanded={isTerminalVisible}
              onClick={() => setIsTerminalVisible((prev) => !prev)}
            >
              <Terminal size={14} aria-hidden="true" />
              {isTerminalVisible ? 'Hide Terminal' : 'Show Terminal'}
              {!isTerminalVisible && runStatus !== 'idle' && (
                <span
                  className={`cw-terminal-status-dot cw-terminal-dot-${runStatus}`}
                  aria-hidden="true"
                />
              )}
            </button>
            <button
              type="button"
              id="toggle-edit-tests-btn"
              className={`cw-refresh-btn cw-test-edit-toggle-btn${isEditingCards ? ' is-active' : ''}`}
              aria-pressed={isEditingCards}
              onClick={toggleEditCards}
            >
              {isEditingCards ? 'Done Editing' : 'Edit Cards'}
            </button>
            <button
              type="button"
              className="cw-btn-primary cw-test-edit-only"
              onClick={openAddForm}
            >
              + Add Test Card
            </button>
            <button
              type="button"
              className="cw-refresh-btn cw-test-edit-only"
              onClick={handleResetDefaults}
            >
              Reset Defaults
            </button>
          </div>

          {editStatusMsg && (
            <div
              role="status"
              className={`cw-status-banner${editStatusMsg.isError ? ' error' : ''}`}
            >
              {editStatusMsg.text}
            </div>
          )}

          {isFormOpen && (
            <div ref={formCardRef} className="cw-test-edit-form-card">
              <h2>{editingCardId ? 'Edit Test Card' : 'Add Test Card'}</h2>
              <form onSubmit={handleCardFormSubmit}>
                <div className="cw-edit-grid">
                  <div className="cw-edit-field">
                    <label htmlFor="cw-test-section">Section</label>
                    <input
                      ref={firstFormInputRef}
                      id="cw-test-section"
                      list="cw-test-section-list"
                      type="text"
                      className="cw-edit-input"
                      value={sectionInput}
                      onChange={(e) => setSectionInput(e.target.value)}
                      placeholder="e.g. WaterGuru Cloud & Email Tests"
                      disabled={isSavingCard}
                    />
                    <datalist id="cw-test-section-list">
                      {sectionNames.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  </div>
                  <div className="cw-edit-field">
                    <label htmlFor="cw-test-fn">Function Name</label>
                    <input
                      id="cw-test-fn"
                      type="text"
                      className="cw-edit-input"
                      value={fnInput}
                      onChange={(e) => setFnInput(e.target.value)}
                      placeholder="e.g. checkEmailQuota"
                      disabled={isSavingCard}
                      required
                    />
                  </div>
                  <div className="cw-edit-field">
                    <label htmlFor="cw-test-desc">Description</label>
                    <input
                      id="cw-test-desc"
                      type="text"
                      className="cw-edit-input"
                      value={descInput}
                      onChange={(e) => setDescInput(e.target.value)}
                      placeholder="What does this diagnostic run?"
                      disabled={isSavingCard}
                    />
                  </div>
                </div>
                <div className="cw-edit-form-actions">
                  <button
                    type="button"
                    className="cw-refresh-btn"
                    disabled={isSavingCard}
                    onClick={resetForm}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="cw-btn-primary" disabled={isSavingCard}>
                    {isSavingCard
                      ? editingCardId
                        ? 'Updating...'
                        : 'Saving...'
                      : editingCardId
                        ? 'Update Card'
                        : 'Save Card'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {isTerminalVisible && (
            <div className="cw-output-box">
              <div className="cw-output-header">
                <strong className="cw-output-title">{outputTitle}</strong>
                <div className="cw-output-header-right">
                  <span className={`cw-status-pill cw-status-${runStatus}`}>{statusLabel}</span>
                  <button
                    type="button"
                    className="cw-output-hide-btn"
                    aria-label="Hide terminal"
                    onClick={() => setIsTerminalVisible(false)}
                  >
                    Hide
                  </button>
                </div>
              </div>
              <pre className="cw-output-log">{outputLog}</pre>
            </div>
          )}

          <div className="cw-test-groups-list">
            {groupedCards.map((group) => {
              const isGroupOpen = Boolean(openGroups[group.title]);
              return (
                <div
                  key={group.title}
                  className={`cw-test-group${isGroupOpen ? ' is-open' : ''}`}
                >
                  <button
                    type="button"
                    className="cw-test-group-toggle"
                    aria-expanded={isGroupOpen}
                    onClick={() => toggleGroup(group.title)}
                    onDragOver={(e) => {
                      if (!isEditingCards || !draggedId || isGroupOpen) return;
                      e.preventDefault();
                      setOpenGroups((prev) => ({ ...prev, [group.title]: true }));
                    }}
                  >
                    <span className="cw-test-group-toggle-left">
                      <ChevronRight
                        size={16}
                        aria-hidden="true"
                        className="cw-test-group-chevron"
                      />
                      <span className="cw-test-section-title">{group.title}</span>
                    </span>
                    <span className="cw-test-group-count">{group.items.length}</span>
                  </button>
                  {isGroupOpen && (
                    <div className="cw-test-group-body">
                      <div className="cw-test-grid">
                        {group.items.map(({ card, globalIndex }) => {
                  const isDragging = draggedId === card.id;
                  const isDropBefore =
                    dropTarget?.id === card.id && !dropTarget.after && draggedId !== card.id;
                  const isDropAfter =
                    dropTarget?.id === card.id && dropTarget.after && draggedId !== card.id;

                  return (
                    <div
                      key={card.id}
                      data-id={card.id}
                      draggable={isEditingCards}
                      className={`cw-test-card${isDragging ? ' cw-dragging' : ''}${
                        isDropBefore ? ' cw-drag-over-before' : ''
                      }${isDropAfter ? ' cw-drag-over-after' : ''}`}
                      onDragStart={(e) => {
                        if (!isEditingCards) return;
                        setDraggedId(card.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', card.id);
                      }}
                      onDragOver={(e) => {
                        if (!isEditingCards || !draggedId || draggedId === card.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        const rect = e.currentTarget.getBoundingClientRect();
                        const after = e.clientY - rect.top > rect.height / 2;
                        setDropTarget({ id: card.id, after });
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setDropTarget((prev) => (prev?.id === card.id ? null : prev));
                        }
                      }}
                      onDrop={(e) => {
                        if (!isEditingCards) return;
                        e.preventDefault();
                        const sourceId = draggedId || e.dataTransfer.getData('text/plain');
                        const rect = e.currentTarget.getBoundingClientRect();
                        const after = e.clientY - rect.top > rect.height / 2;
                        setDraggedId(null);
                        setDropTarget(null);
                        if (sourceId && sourceId !== card.id) {
                          reorderCards(sourceId, card.id, after);
                        }
                      }}
                      onDragEnd={() => {
                        setDraggedId(null);
                        setDropTarget(null);
                      }}
                    >
                      <button
                        type="button"
                        className="cw-test-btn"
                        disabled={isRunning}
                        onClick={() => runTest(card.fn)}
                      >
                        {formatTestFnLabel(card.fn)}
                      </button>
                      <p className="cw-test-desc">{card.desc}</p>
                      <div className="cw-test-card-actions cw-test-edit-only">
                        <button
                          type="button"
                          className="cw-refresh-btn"
                          aria-label={`Move ${card.fn} up`}
                          disabled={globalIndex === 0}
                          onClick={() => {
                            if (globalIndex > 0) {
                              reorderCards(card.id, cards[globalIndex - 1].id, false);
                            }
                          }}
                        >
                          &uarr;
                        </button>
                        <button
                          type="button"
                          className="cw-refresh-btn"
                          aria-label={`Move ${card.fn} down`}
                          disabled={globalIndex === cards.length - 1}
                          onClick={() => {
                            if (globalIndex < cards.length - 1) {
                              reorderCards(card.id, cards[globalIndex + 1].id, true);
                            }
                          }}
                        >
                          &darr;
                        </button>
                        <button
                          type="button"
                          className="cw-refresh-btn"
                          onClick={() => startEditCard(card)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="cw-btn-danger"
                          onClick={() => handleDeleteCard(card)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmState.open}
        message={confirmState.message}
        onConfirm={handleConfirmYes}
        onCancel={handleConfirmNo}
      />
    </div>
  );
}
