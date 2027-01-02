import {
  type EditorRole,
  type EditorSession,
  normalizeEditorRole,
} from '../utils/editorSession';
import { formatPoolDayKey } from '../utils/time';

export interface ReorderLinkItem {
  id: string;
  category: string;
  label: string;
  url: string;
}

export type AuthCredential = Pick<EditorSession, 'token' | 'passcode'>;

interface GasApiResponse {
  ok?: boolean;
  error?: string;
  editor?: string;
  role?: string;
  token?: string;
  sessionToken?: string;
  expiresAt?: string;
  reorder_links?: unknown;
  reorderLinks?: unknown;
  links?: unknown;
  result?: unknown;
  completedAt?: string;
  testMode?: boolean;
}

const GAS_HOST = 'script.google.com';
const CW_STAGING_ID = 'AKfycbx3csKZQwhAd0Wjs90Q0737oQS4B5aDSdXO2D1KIABdGb1HJC-wO-i2v9gJ4AqnxB5U';
const GAS_EXEC_URL = `https://${GAS_HOST}/macros/s/${CW_STAGING_ID}/exec`;

function buildAuthParams(auth: AuthCredential): Record<string, string> {
  if (auth.token && auth.token.trim()) {
    return { token: auth.token.trim() };
  }
  if (auth.passcode && auth.passcode.trim()) {
    return { passcode: auth.passcode.trim() };
  }
  return {};
}

export function normalizeReorderLinks(raw: unknown): ReorderLinkItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const rawId = typeof item.id === 'string' ? item.id.trim() : '';
      return {
        id: rawId || `link-${idx}`,
        category: typeof item.category === 'string' ? item.category.trim() : '',
        label: typeof item.label === 'string' ? item.label.trim() : '',
        url: typeof item.url === 'string' ? item.url.trim() : '',
      };
    })
    .filter((item) => Boolean(item.label && item.url));
}

function extractLinksFromResponse(data: GasApiResponse): ReorderLinkItem[] | null {
  const candidate = data.links ?? data.reorder_links ?? data.reorderLinks;
  if (!Array.isArray(candidate)) {
    return null;
  }
  return normalizeReorderLinks(candidate);
}

async function callGasAction(
  action: string,
  params: Record<string, string>
): Promise<{ ok: true; data: GasApiResponse } | { ok: false; error: string }> {
  const query = new URLSearchParams({
    action,
    env: 'staging',
    ...params,
  });

  try {
    const res = await fetch(`${GAS_EXEC_URL}?${query.toString()}`, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
    });

    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }

    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    if (!contentType.includes('application/json') && text.trim().startsWith('<')) {
      return {
        ok: false,
        error: `Apps Script action "${action}" returned HTML instead of JSON.`,
      };
    }

    let data: GasApiResponse;
    try {
      data = JSON.parse(text) as GasApiResponse;
    } catch {
      return {
        ok: false,
        error: `Invalid JSON response for action "${action}".`,
      };
    }

    if (!data || !data.ok) {
      return {
        ok: false,
        error: data?.error || `Action "${action}" failed.`,
      };
    }

    return { ok: true, data };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message || 'Network error.' };
  }
}

export function isForbiddenAdminError(message: string): boolean {
  return /admin\s+access\s+required|forbidden.*admin|requires?\s+admin/i.test(message);
}

export function isAuthFailureError(message: string): boolean {
  if (isForbiddenAdminError(message)) {
    return false;
  }
  return /unauthorized|passcode|invalid\s+password|invalid\s+token|session\s+expired|token\s+expired/i.test(
    message
  );
}

export interface AuthUserSummary {
  name: string;
  role: EditorRole;
  hasPassword: boolean;
}

export interface AuthCheckSuccess {
  ok: true;
  editor: string;
  role: EditorRole;
  token?: string;
  expiresAt?: string;
}

export async function getAuthUsersAction(): Promise<
  | { ok: true; users: AuthUserSummary[]; setupCodeRequired: boolean }
  | { ok: false; notDeployed?: boolean; error: string }
> {
  const res = await callGasAction('getAuthUsers', {});
  if (!res.ok) {
    return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
  }
  const rawUsers = (res.data as { users?: unknown }).users;
  if (!Array.isArray(rawUsers)) {
    return { ok: false, notDeployed: true, error: 'Server did not return auth users list.' };
  }
  const users: AuthUserSummary[] = rawUsers
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      name: typeof item.name === 'string' ? item.name.trim() : '',
      role: normalizeEditorRole(item.role),
      hasPassword: Boolean(item.hasPassword),
    }))
    .filter((item) => Boolean(item.name));

  const setupCodeRequired = Boolean((res.data as { setupCodeRequired?: unknown }).setupCodeRequired);
  return { ok: true, users, setupCodeRequired };
}

export async function setInitialPasswordAction(params: {
  user: string;
  password: string;
  rememberDevice?: boolean;
  setupCode?: string;
}): Promise<AuthCheckSuccess | { ok: false; error: string }> {
  const reqParams: Record<string, string> = {
    user: params.user.trim(),
    password: params.password,
  };
  if (params.rememberDevice !== false) {
    reqParams.remember = '1';
  }
  if (params.setupCode && params.setupCode.trim()) {
    reqParams.setupCode = params.setupCode.trim();
  }

  const res = await callGasAction('setInitialPassword', reqParams);
  if (!res.ok) {
    return { ok: false, error: res.error };
  }

  const rawEditor = typeof res.data.editor === 'string' ? res.data.editor.trim() : params.user.trim();
  const role = normalizeEditorRole(res.data.role);
  const token =
    typeof res.data.token === 'string'
      ? res.data.token.trim()
      : typeof res.data.sessionToken === 'string'
        ? res.data.sessionToken.trim()
        : '';
  const expiresAt = typeof res.data.expiresAt === 'string' ? res.data.expiresAt.trim() : '';

  return {
    ok: true,
    editor: rawEditor || params.user.trim(),
    role,
    ...(token ? { token } : {}),
    ...(expiresAt ? { expiresAt } : {}),
  };
}

export async function authCheckAction(
  passcode: string,
  rememberDevice = true,
  user?: string
): Promise<AuthCheckSuccess | { ok: false; error: string }> {
  const params: Record<string, string> = { passcode };
  if (rememberDevice) {
    params.remember = '1';
  }
  if (user && user.trim()) {
    params.user = user.trim();
  }
  const res = await callGasAction('authCheck', params);
  if (res.ok) {
    const rawEditor = typeof res.data.editor === 'string' ? res.data.editor.trim() : '';
    const role = normalizeEditorRole(res.data.role);
    const token =
      typeof res.data.token === 'string'
        ? res.data.token.trim()
        : typeof res.data.sessionToken === 'string'
          ? res.data.sessionToken.trim()
          : '';
    const expiresAt = typeof res.data.expiresAt === 'string' ? res.data.expiresAt.trim() : '';
    return {
      ok: true,
      editor: rawEditor || user?.trim() || 'Editor',
      role,
      ...(token ? { token } : {}),
      ...(expiresAt ? { expiresAt } : {}),
    };
  }

  // Fallback while Code.gs still serves verifyTestPageAccess before authCheck is deployed
  if (isUnknownActionError(res.error)) {
    const legacy = await callGasAction('verifyTestPageAccess', { passcode });
    if (!legacy.ok) {
      return { ok: false, error: legacy.error };
    }
    const rawEditor = typeof legacy.data.editor === 'string' ? legacy.data.editor.trim() : '';
    const role = normalizeEditorRole(legacy.data.role);
    return { ok: true, editor: rawEditor || 'Owner', role };
  }

  return { ok: false, error: res.error };
}

export async function verifySessionTokenAction(
  token: string
): Promise<AuthCheckSuccess | { ok: false; notDeployed?: boolean; error: string }> {
  const res = await callGasAction('authCheck', { token });
  if (res.ok) {
    const rawEditor = typeof res.data.editor === 'string' ? res.data.editor.trim() : '';
    const role = normalizeEditorRole(res.data.role);
    const nextToken =
      typeof res.data.token === 'string'
        ? res.data.token.trim()
        : typeof res.data.sessionToken === 'string'
          ? res.data.sessionToken.trim()
          : token;
    const expiresAt = typeof res.data.expiresAt === 'string' ? res.data.expiresAt.trim() : '';
    return {
      ok: true,
      editor: rawEditor || 'Editor',
      role,
      ...(nextToken ? { token: nextToken } : {}),
      ...(expiresAt ? { expiresAt } : {}),
    };
  }
  return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
}

export async function revokeSessionTokenAction(token: string): Promise<void> {
  if (!token.trim()) return;
  await callGasAction('revokeSession', { token: token.trim() });
}

export async function verifyPasscodeAction(
  passcode: string,
  rememberDevice = true,
  user?: string
): Promise<AuthCheckSuccess | { ok: false; error: string }> {
  return authCheckAction(passcode, rememberDevice, user);
}

export async function listReorderLinksAction(): Promise<
  { ok: true; links: ReorderLinkItem[] } | { ok: false; error: string }
> {
  const res = await callGasAction('getReorderLinks', {});
  if (!res.ok) {
    return { ok: false, error: res.error };
  }
  const links = extractLinksFromResponse(res.data);
  if (!links) {
    return { ok: false, error: 'Server did not return reorder links.' };
  }
  return { ok: true, links };
}

export async function saveReorderLinksAction(
  nextLinks: Array<{ category: string; label: string; url: string }>,
  auth: AuthCredential
): Promise<{ ok: true; links: ReorderLinkItem[] } | { ok: false; error: string }> {
  const payload = nextLinks.map((item) => ({
    category: item.category,
    label: item.label,
    url: item.url,
  }));

  const res = await callGasAction('saveReorderLinks', {
    links: JSON.stringify(payload),
    ...buildAuthParams(auth),
  });
  if (!res.ok) {
    return { ok: false, error: res.error };
  }

  const returnedLinks = extractLinksFromResponse(res.data);
  if (returnedLinks) {
    return { ok: true, links: returnedLinks };
  }

  // Fallback: fetch authoritative list if saveReorderLinks returned { ok: true } without links
  const refreshed = await listReorderLinksAction();
  if (refreshed.ok) {
    return { ok: true, links: refreshed.links };
  }
  return { ok: true, links: normalizeReorderLinks(payload) };
}

export async function runTestFunctionAction(
  fnName: string,
  auth: AuthCredential
): Promise<
  | { ok: true; result: unknown; completedAt?: string; testMode?: boolean }
  | { ok: false; error: string }
> {
  const reqParams: Record<string, string> = {
    functionName: fnName,
    ...buildAuthParams(auth),
  };
  const resetMatch = fnName.trim().match(/^resetUserPassword\(\s*['"]([A-Za-z]+)['"]\s*\)$/);
  if (resetMatch) {
    reqParams.targetUser = resetMatch[1];
  }
  const res = await callGasAction('runTest', reqParams);
  if (!res.ok) {
    return { ok: false, error: res.error };
  }
  const payload = res.data.result !== undefined ? res.data.result : res.data;
  const payloadTestMode =
    payload && typeof payload === 'object' && 'testMode' in payload
      ? Boolean((payload as { testMode?: unknown }).testMode)
      : typeof res.data.testMode === 'boolean'
        ? res.data.testMode
        : undefined;

  return {
    ok: true,
    result: payload,
    completedAt: res.data.completedAt,
    testMode: payloadTestMode,
  };
}

export interface TestCardItem {
  id: string;
  section: string;
  fn: string;
  desc: string;
}

export function normalizeTestCards(raw: unknown): TestCardItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const rawId = typeof item.id === 'string' ? item.id.trim() : '';
      const fn = typeof item.fn === 'string' ? item.fn.trim() : '';
      const section = typeof item.section === 'string' ? item.section.trim() : '';
      const desc = typeof item.desc === 'string' ? item.desc.trim() : '';
      return {
        id: rawId || `test-${idx}-${fn}`,
        section: section || 'Custom Tests',
        fn,
        desc,
      };
    })
    .filter((item) => Boolean(item.fn));
}

function isUnknownActionError(error: string): boolean {
  return /unknown action|returned html instead of json/i.test(error);
}

export async function listTestCardsAction(): Promise<
  { ok: true; cards: TestCardItem[] } | { ok: false; notDeployed?: boolean; error: string }
> {
  const res = await callGasAction('getTestCards', {});
  if (!res.ok) {
    return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
  }
  const candidate =
    (res.data as { cards?: unknown; testCards?: unknown }).cards ??
    (res.data as { testCards?: unknown }).testCards;
  if (!Array.isArray(candidate)) {
    return { ok: false, error: 'Server did not return test cards.' };
  }
  return { ok: true, cards: normalizeTestCards(candidate) };
}

export async function saveTestCardsAction(
  cards: TestCardItem[],
  auth: AuthCredential
): Promise<
  { ok: true; cards: TestCardItem[] } | { ok: false; notDeployed?: boolean; error: string }
> {
  const payload = cards.map((item) => ({
    id: item.id,
    section: item.section,
    fn: item.fn,
    desc: item.desc,
  }));

  const res = await callGasAction('saveTestCards', {
    cards: JSON.stringify(payload),
    ...buildAuthParams(auth),
  });

  if (!res.ok) {
    return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
  }

  const candidate =
    (res.data as { cards?: unknown; testCards?: unknown }).cards ??
    (res.data as { testCards?: unknown }).testCards;
  if (Array.isArray(candidate)) {
    return { ok: true, cards: normalizeTestCards(candidate) };
  }

  return { ok: true, cards: normalizeTestCards(payload) };
}

export interface DoseCompletionRecord {
  reportTimestamp: string;
  stepNumber: number;
  chemical: string;
  amount: string;
  completedAtISO: string;
  completedBy?: string;
  comment?: string;
  loggedAtISO?: string;
}

export interface DoseCompletionStepInput {
  stepNumber: number;
  chemical: string;
  amount: string;
  completedAtISO: string | null;
  comment?: string;
}

export function normalizeDoseCompletions(raw: unknown): DoseCompletionRecord[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const reportTimestamp = String(
        item.reportTimestamp ?? item.Report_Timestamp ?? item.report_timestamp ?? ''
      ).trim();
      const rawStep = item.stepNumber ?? item.Step_Number ?? item.step_number;
      const stepNumber = typeof rawStep === 'number' ? rawStep : parseInt(String(rawStep ?? ''), 10);
      const chemical = String(
        item.chemical ?? item.Chemical_Name ?? item.chemical_name ?? ''
      ).trim();
      const amount = String(
        item.amount ?? item.Dose_Amount ?? item.dose_amount ?? ''
      ).trim();
      const completedAtISO = String(
        item.completedAtISO ?? item.Completed_At_ISO ?? item.completed_at_iso ?? ''
      ).trim();
      const completedBy = String(
        item.completedBy ?? item.Completed_By ?? item.completed_by ?? item.editor ?? ''
      ).trim();
      const comment = String(
        item.comment ?? item.Comment ?? item.notes ?? item.Notes ?? ''
      ).trim();
      const loggedAtISO = String(
        item.loggedAtISO ?? item.Logged_At_ISO ?? item.logged_at_iso ?? ''
      ).trim();

      return {
        reportTimestamp,
        stepNumber,
        chemical,
        amount,
        completedAtISO,
        ...(completedBy ? { completedBy } : {}),
        ...(comment ? { comment } : {}),
        ...(loggedAtISO ? { loggedAtISO } : {}),
      };
    })
    .filter(
      (item) =>
        Boolean(item.reportTimestamp) &&
        Number.isFinite(item.stepNumber) &&
        item.stepNumber > 0 &&
        Boolean(item.completedAtISO)
    );
}

export async function markDoseCompleteAction(params: {
  auth: AuthCredential;
  reportTimestamp: string;
  steps: DoseCompletionStepInput[];
}): Promise<
  | { ok: true; editor?: string; role?: EditorRole; completions: DoseCompletionRecord[] | null }
  | { ok: false; notDeployed?: boolean; error: string }
> {
  const res = await callGasAction('markDoseComplete', {
    ...buildAuthParams(params.auth),
    reportTimestamp: params.reportTimestamp,
    steps: JSON.stringify(params.steps),
  });

  if (!res.ok) {
    return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
  }

  const rawCompletions =
    (res.data as { completions?: unknown; doseCompletions?: unknown }).completions ??
    (res.data as { doseCompletions?: unknown }).doseCompletions;
  const editor = typeof res.data.editor === 'string' ? res.data.editor.trim() : undefined;
  const role =
    typeof res.data.role === 'string' ? normalizeEditorRole(res.data.role) : undefined;

  return {
    ok: true,
    ...(editor ? { editor } : {}),
    ...(role ? { role } : {}),
    completions: Array.isArray(rawCompletions) ? normalizeDoseCompletions(rawCompletions) : null,
  };
}

export interface MaintenanceCompletionRecord {
  year: number;
  taskId: string;
  season: string;
  taskTitle: string;
  completedAtISO: string;
  completedBy?: string;
  notes?: string;
  loggedAtISO?: string;
}

export function normalizeMaintenanceCompletions(raw: unknown): MaintenanceCompletionRecord[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const rawYear = item.year ?? item.Year;
      const year = typeof rawYear === 'number' ? rawYear : parseInt(String(rawYear ?? ''), 10);
      const taskId = String(item.taskId ?? item.Task_ID ?? item.task_id ?? '').trim();
      const season = String(item.season ?? item.Season ?? '').trim();
      const taskTitle = String(
        item.taskTitle ?? item.Task_Title ?? item.task_title ?? ''
      ).trim();
      const completedAtISO = String(
        item.completedAtISO ?? item.Completed_At_ISO ?? item.completed_at_iso ?? ''
      ).trim();
      const completedBy = String(
        item.completedBy ?? item.Completed_By ?? item.completed_by ?? item.editor ?? ''
      ).trim();
      const notes = String(item.notes ?? item.Notes ?? '').trim();
      const loggedAtISO = String(
        item.loggedAtISO ?? item.Logged_At_ISO ?? item.logged_at_iso ?? ''
      ).trim();

      return {
        year,
        taskId,
        season,
        taskTitle,
        completedAtISO,
        ...(completedBy ? { completedBy } : {}),
        ...(notes ? { notes } : {}),
        ...(loggedAtISO ? { loggedAtISO } : {}),
      };
    })
    .filter(
      (item) =>
        Number.isFinite(item.year) &&
        item.year >= 2020 &&
        Boolean(item.taskId) &&
        Boolean(item.completedAtISO)
    );
}

export async function markMaintenanceCompleteAction(params: {
  auth: AuthCredential;
  year: number;
  taskId: string;
  season: string;
  taskTitle: string;
  completedAtISO: string | null;
  notes?: string;
}): Promise<
  | {
      ok: true;
      editor?: string;
      role?: EditorRole;
      completions: MaintenanceCompletionRecord[] | null;
    }
  | { ok: false; notDeployed?: boolean; error: string }
> {
  const reqParams: Record<string, string> = {
    ...buildAuthParams(params.auth),
    year: String(params.year),
    taskId: params.taskId,
    season: params.season,
    taskTitle: params.taskTitle,
    completedAtISO: params.completedAtISO ?? '',
  };
  if (params.notes !== undefined) {
    reqParams.notes = params.notes.trim();
  }

  const res = await callGasAction('markMaintenanceComplete', reqParams);
  if (!res.ok) {
    return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
  }

  const rawCompletions =
    (res.data as { maintenanceCompletions?: unknown; completions?: unknown })
      .maintenanceCompletions ?? (res.data as { completions?: unknown }).completions;
  const editor = typeof res.data.editor === 'string' ? res.data.editor.trim() : undefined;
  const role =
    typeof res.data.role === 'string' ? normalizeEditorRole(res.data.role) : undefined;

  return {
    ok: true,
    ...(editor ? { editor } : {}),
    ...(role ? { role } : {}),
    completions: Array.isArray(rawCompletions)
      ? normalizeMaintenanceCompletions(rawCompletions)
      : null,
  };
}

export interface EquipmentHistoryRecord {
  id: string;
  equipmentId: string;
  equipmentName: string;
  partReplaced: string;
  replacedDate: string; // YYYY-MM-DD
  replacedBy?: string;
  warrantyExpires?: string; // YYYY-MM-DD
  receiptUrl?: string;
  notes?: string;
  loggedBy?: string;
  loggedAtISO?: string;
}

export function normalizeEquipmentHistory(raw: unknown): EquipmentHistoryRecord[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const id = String(item.id ?? item.Entry_ID ?? item.entry_id ?? '').trim() || `eq-${idx}`;
      const equipmentId = String(
        item.equipmentId ?? item.Equipment_ID ?? item.equipment_id ?? ''
      ).trim();
      const equipmentName = String(
        item.equipmentName ?? item.Equipment_Name ?? item.equipment_name ?? ''
      ).trim();
      const partReplaced = String(
        item.partReplaced ?? item.Part_Replaced ?? item.part_replaced ?? ''
      ).trim();
      const replacedDate = String(
        item.replacedDate ?? item.Replaced_Date ?? item.replaced_date ?? ''
      ).trim();
      const replacedBy = String(
        item.replacedBy ?? item.Replaced_By ?? item.replaced_by ?? ''
      ).trim();
      const warrantyExpires = String(
        item.warrantyExpires ?? item.Warranty_Expires ?? item.warranty_expires ?? ''
      ).trim();
      const receiptUrl = String(
        item.receiptUrl ?? item.Receipt_URL ?? item.receipt_url ?? ''
      ).trim();
      const notes = String(item.notes ?? item.Notes ?? '').trim();
      const loggedBy = String(
        item.loggedBy ?? item.Logged_By ?? item.logged_by ?? item.editor ?? ''
      ).trim();
      const loggedAtISO = String(
        item.loggedAtISO ?? item.Logged_At_ISO ?? item.logged_at_iso ?? ''
      ).trim();

      return {
        id,
        equipmentId,
        equipmentName,
        partReplaced,
        replacedDate,
        ...(replacedBy ? { replacedBy } : {}),
        ...(warrantyExpires ? { warrantyExpires } : {}),
        ...(receiptUrl ? { receiptUrl } : {}),
        ...(notes ? { notes } : {}),
        ...(loggedBy ? { loggedBy } : {}),
        ...(loggedAtISO ? { loggedAtISO } : {}),
      };
    })
    .filter((item) => Boolean(item.equipmentId && item.replacedDate));
}

export async function logEquipmentReplacementAction(params: {
  auth: AuthCredential;
  id: string;
  equipmentId: string;
  equipmentName: string;
  partReplaced: string;
  replacedDate: string;
  replacedBy?: string;
  warrantyExpires?: string;
  receiptUrl?: string;
  notes?: string;
  remove?: boolean;
}): Promise<
  | {
      ok: true;
      editor?: string;
      role?: EditorRole;
      history: EquipmentHistoryRecord[] | null;
    }
  | { ok: false; notDeployed?: boolean; error: string }
> {
  const reqParams: Record<string, string> = {
    ...buildAuthParams(params.auth),
    id: params.id,
    equipmentId: params.equipmentId,
    equipmentName: params.equipmentName,
    partReplaced: params.partReplaced.trim(),
    replacedDate: params.replacedDate.trim(),
  };
  if (params.replacedBy !== undefined) {
    reqParams.replacedBy = params.replacedBy.trim();
  }
  if (params.warrantyExpires !== undefined) {
    reqParams.warrantyExpires = params.warrantyExpires.trim();
  }
  if (params.receiptUrl !== undefined) {
    reqParams.receiptUrl = params.receiptUrl.trim();
  }
  if (params.notes !== undefined) {
    reqParams.notes = params.notes.trim();
  }
  if (params.remove) {
    reqParams.remove = '1';
  }

  const res = await callGasAction('logEquipmentReplacement', reqParams);
  if (!res.ok) {
    return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
  }

  const rawHistory =
    (res.data as { equipmentHistory?: unknown; history?: unknown }).equipmentHistory ??
    (res.data as { history?: unknown }).history;
  const editor = typeof res.data.editor === 'string' ? res.data.editor.trim() : undefined;
  const role =
    typeof res.data.role === 'string' ? normalizeEditorRole(res.data.role) : undefined;

  return {
    ok: true,
    ...(editor ? { editor } : {}),
    ...(role ? { role } : {}),
    history: Array.isArray(rawHistory) ? normalizeEquipmentHistory(rawHistory) : null,
  };
}

export function normalizeHiddenLogRowKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    let key = '';
    if (typeof item === 'string' || typeof item === 'number') {
      key = String(item).trim();
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      key = String(obj.rowKey ?? obj.Row_Key ?? obj.ts ?? obj.key ?? '').trim();
    }
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

export async function toggleHideLogRowAction(params: {
  auth: AuthCredential;
  rowKey: string;
  rowLabel: string;
  hidden: boolean;
}): Promise<
  | {
      ok: true;
      editor?: string;
      role?: EditorRole;
      hiddenLogRows: string[] | null;
    }
  | { ok: false; notDeployed?: boolean; error: string }
> {
  const res = await callGasAction('toggleHideLogRow', {
    ...buildAuthParams(params.auth),
    rowKey: params.rowKey.trim(),
    rowLabel: params.rowLabel.trim().slice(0, 80),
    hidden: params.hidden ? '1' : '0',
  });

  if (!res.ok) {
    return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
  }

  const rawHidden =
    (res.data as { hiddenLogRows?: unknown; hiddenRows?: unknown }).hiddenLogRows ??
    (res.data as { hiddenRows?: unknown }).hiddenRows;
  const editor = typeof res.data.editor === 'string' ? res.data.editor.trim() : undefined;
  const role =
    typeof res.data.role === 'string' ? normalizeEditorRole(res.data.role) : undefined;

  return {
    ok: true,
    ...(editor ? { editor } : {}),
    ...(role ? { role } : {}),
    hiddenLogRows: Array.isArray(rawHidden) ? normalizeHiddenLogRowKeys(rawHidden) : null,
  };
}

export interface SandboxEmailPayload {
  poolName: string;
  modeLabel: string;
  generatedAt: string;
  overallStatus: 'balanced' | 'action_required' | 'suspicious';
  overallHeadline: string;
  overallSummary: string;
  activeSeason: string;
  coldGuardActive: boolean;
  lowFlowDetected: boolean;
  suspiciousTriggered: boolean;
  values: {
    fc: number;
    ph: number;
    ta: number;
    carbAlk: number;
    ch: number;
    cya: number;
    tempF: number;
    flow: number;
    borates: number;
    tds: number;
    lsi: number;
  };
  steps: {
    stepNumber: number;
    category: string;
    chemical: string;
    amount: string;
    reason: string;
    instructions: string;
  }[];
  safeguards: string[];
}

export async function sendSandboxReportEmailAction(params: {
  auth: AuthCredential;
  to: string;
  subject: string;
  note?: string;
  payload: SandboxEmailPayload;
}): Promise<
  | {
      ok: true;
      editor?: string;
      role?: EditorRole;
      sentTo?: string;
      subject?: string;
      remainingQuota?: number;
    }
  | { ok: false; notDeployed?: boolean; error: string }
> {
  const reqParams: Record<string, string> = {
    ...buildAuthParams(params.auth),
    subject: params.subject.trim().slice(0, 160),
    payload: JSON.stringify(params.payload),
  };
  if (params.to.trim()) {
    reqParams.to = params.to.trim().slice(0, 200);
  }
  if (params.note?.trim()) {
    reqParams.note = params.note.trim().slice(0, 240);
  }

  const res = await callGasAction('sendSandboxReportEmail', reqParams);
  if (!res.ok) {
    return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
  }

  const data = res.data as {
    editor?: unknown;
    role?: unknown;
    sentTo?: unknown;
    to?: unknown;
    subject?: unknown;
    remainingQuota?: unknown;
  };
  const editor = typeof data.editor === 'string' ? data.editor.trim() : undefined;
  const role = typeof data.role === 'string' ? normalizeEditorRole(data.role) : undefined;
  const sentTo =
    typeof data.sentTo === 'string'
      ? data.sentTo.trim()
      : typeof data.to === 'string'
        ? data.to.trim()
        : undefined;
  const subject = typeof data.subject === 'string' ? data.subject.trim() : undefined;
  const remainingQuota =
    typeof data.remainingQuota === 'number' && Number.isFinite(data.remainingQuota)
      ? data.remainingQuota
      : undefined;

  return {
    ok: true,
    ...(editor ? { editor } : {}),
    ...(role ? { role } : {}),
    ...(sentTo ? { sentTo } : {}),
    ...(subject ? { subject } : {}),
    ...(remainingQuota !== undefined ? { remainingQuota } : {}),
  };
}

export function normalizeContentOverrides(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const k = String(obj.key ?? obj.Key ?? '').trim();
      const v = String(obj.value ?? obj.Value ?? obj.text ?? obj.Text ?? '');
      if (k && v.trim()) {
        out[k] = v;
      }
    }
    return out;
  }
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === 'string' && typeof v === 'string' && k.trim() && v.trim()) {
      out[k.trim()] = v;
    }
  }
  return out;
}

export async function saveContentOverrideAction(params: {
  auth: AuthCredential;
  key: string;
  value: string | null;
  label?: string;
}): Promise<
  | {
      ok: true;
      editor?: string;
      role?: EditorRole;
      overrides: Record<string, string> | null;
    }
  | { ok: false; notDeployed?: boolean; error: string }
> {
  const reqParams: Record<string, string> = {
    ...buildAuthParams(params.auth),
    key: params.key.trim().slice(0, 120),
    value: params.value === null ? '' : params.value.trim().slice(0, 4000),
  };
  if (params.label?.trim()) {
    reqParams.label = params.label.trim().slice(0, 160);
  }
  if (params.value === null) {
    reqParams.remove = '1';
  }

  const res = await callGasAction('saveContentOverride', reqParams);
  if (!res.ok) {
    return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
  }

  const data = res.data as {
    editor?: unknown;
    role?: unknown;
    contentOverrides?: unknown;
    overrides?: unknown;
  };
  const editor = typeof data.editor === 'string' ? data.editor.trim() : undefined;
  const role = typeof data.role === 'string' ? normalizeEditorRole(data.role) : undefined;
  const rawOverrides = data.contentOverrides ?? data.overrides;

  return {
    ok: true,
    ...(editor ? { editor } : {}),
    ...(role ? { role } : {}),
    overrides: rawOverrides ? normalizeContentOverrides(rawOverrides) : null,
  };
}

export interface WeatherHistoryRecord {
  date: string; // Local America/Los_Angeles YYYY-MM-DD
  highTempF: number | null;
  lowTempF: number | null;
  maxWindGustMph: number | null;
  peakUvIndex: number | null;
  precipIn: number | null;
  solarRadiationMj: number | null;
  source?: 'gas' | 'open-meteo';
}

function parseOptionalWeatherNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isFinite(num) ? num : null;
}

function normalizeWeatherDateKey(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const text = String(raw).trim();
  if (!text) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }
  const ymdPrefix = text.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s]|$)/);
  if (ymdPrefix) {
    // If timestamp has timezone info (Z or ±HH:MM), convert to America/Los_Angeles local date
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
      return formatPoolDayKey(text) || ymdPrefix[1];
    }
    return ymdPrefix[1];
  }
  return formatPoolDayKey(text);
}

export function normalizeWeatherHistory(raw: unknown): WeatherHistoryRecord[] {
  if (!raw) return [];
  const items: unknown[] = Array.isArray(raw)
    ? raw
    : typeof raw === 'object'
      ? Object.entries(raw as Record<string, unknown>).map(([dateKey, val]) =>
          val && typeof val === 'object' && !Array.isArray(val)
            ? { date: dateKey, ...(val as Record<string, unknown>) }
            : null
        )
      : [];

  const byDate = new Map<string, WeatherHistoryRecord>();

  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const date = normalizeWeatherDateKey(
      obj.date ?? obj.Date ?? obj.day ?? obj.dayKey ?? obj.localDate
    );
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    const highTempF = parseOptionalWeatherNumber(
      obj.highTempF ?? obj.high_temp_f ?? obj.High_Temp_F ?? obj.tempMaxF
    );
    const lowTempF = parseOptionalWeatherNumber(
      obj.lowTempF ?? obj.low_temp_f ?? obj.Low_Temp_F ?? obj.tempMinF
    );
    const maxWindGustMph = parseOptionalWeatherNumber(
      obj.maxWindGustMph ??
        obj.max_wind_gust_mph ??
        obj.Max_Wind_Gust_Mph ??
        obj.windGustMph ??
        obj.wind_gusts_10m_max
    );
    const peakUvIndex = parseOptionalWeatherNumber(
      obj.peakUvIndex ?? obj.peak_uv_index ?? obj.Peak_UV_Index ?? obj.uvIndexMax ?? obj.uv_index_max
    );
    const precipIn = parseOptionalWeatherNumber(
      obj.precipIn ?? obj.precip_in ?? obj.Precip_In ?? obj.precipitationIn ?? obj.precipitation_sum
    );
    const solarRadiationMj = parseOptionalWeatherNumber(
      obj.solarRadiationMj ??
        obj.solar_radiation_mj ??
        obj.Solar_Radiation_MJ ??
        obj.shortwave_radiation_sum
    );

    if (
      highTempF === null &&
      lowTempF === null &&
      maxWindGustMph === null &&
      peakUvIndex === null &&
      precipIn === null &&
      solarRadiationMj === null
    ) {
      continue;
    }

    byDate.set(date, {
      date,
      highTempF,
      lowTempF,
      maxWindGustMph,
      peakUvIndex,
      precipIn,
      solarRadiationMj,
      source: 'gas',
    });
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export async function scheduleDosingAlertAction(params: {
  auth: AuthCredential;
  alertId: string;
  delayMinutes: number;
  readyAtISO: string;
  title: string;
  message: string;
  priority?: 0 | 1;
  sound?: string;
}): Promise<
  | {
      ok: true;
      editor?: string;
      role?: EditorRole;
      mode: 'immediate' | 'scheduled';
      scheduledForISO?: string;
      recipient?: string;
    }
  | { ok: false; notDeployed?: boolean; notConfigured?: boolean; error: string }
> {
  const reqParams: Record<string, string> = {
    ...buildAuthParams(params.auth),
    alertId: params.alertId.trim().slice(0, 80),
    delayMinutes: String(Math.max(0, Math.round(params.delayMinutes))),
    readyAtISO: params.readyAtISO.trim(),
    title: params.title.trim().slice(0, 120),
    message: params.message.trim().slice(0, 400),
    priority: String(params.priority ?? 1),
  };
  if (params.sound?.trim()) {
    reqParams.sound = params.sound.trim().slice(0, 40);
  }

  const res = await callGasAction('scheduleDosingAlert', reqParams);
  if (!res.ok) {
    const lower = (res.error || '').toLowerCase();
    const notConfigured =
      lower.includes('pushover') &&
      (lower.includes('not configured') ||
        lower.includes('missing') ||
        lower.includes('no pushover'));
    return {
      ok: false,
      notDeployed: isUnknownActionError(res.error),
      notConfigured,
      error: res.error,
    };
  }

  const data = res.data as {
    editor?: unknown;
    role?: unknown;
    mode?: unknown;
    scheduledForISO?: unknown;
    recipient?: unknown;
  };
  const editor = typeof data.editor === 'string' ? data.editor.trim() : undefined;
  const role = typeof data.role === 'string' ? normalizeEditorRole(data.role) : undefined;
  const mode = data.mode === 'immediate' ? 'immediate' : 'scheduled';
  const scheduledForISO =
    typeof data.scheduledForISO === 'string' ? data.scheduledForISO.trim() : undefined;
  const recipient = typeof data.recipient === 'string' ? data.recipient.trim() : undefined;

  return {
    ok: true,
    ...(editor ? { editor } : {}),
    ...(role ? { role } : {}),
    mode,
    ...(scheduledForISO ? { scheduledForISO } : {}),
    ...(recipient ? { recipient } : {}),
  };
}




