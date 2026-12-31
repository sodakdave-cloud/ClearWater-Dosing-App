export interface ReorderLinkItem {
  id: string;
  category: string;
  label: string;
  url: string;
}

interface GasApiResponse {
  ok?: boolean;
  error?: string;
  editor?: string;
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

export function isAuthFailureError(message: string): boolean {
  return /unauthorized|passcode|invalid\s+password|forbidden/i.test(message);
}

export async function authCheckAction(
  passcode: string
): Promise<{ ok: true; editor: string } | { ok: false; error: string }> {
  const res = await callGasAction('authCheck', { passcode });
  if (res.ok) {
    const rawEditor = typeof res.data.editor === 'string' ? res.data.editor.trim() : '';
    return { ok: true, editor: rawEditor || 'Editor' };
  }

  // Fallback while Code.gs still serves verifyTestPageAccess before authCheck is deployed
  if (isUnknownActionError(res.error)) {
    const legacy = await callGasAction('verifyTestPageAccess', { passcode });
    if (!legacy.ok) {
      return { ok: false, error: legacy.error };
    }
    const rawEditor = typeof legacy.data.editor === 'string' ? legacy.data.editor.trim() : '';
    return { ok: true, editor: rawEditor || 'Owner' };
  }

  return { ok: false, error: res.error };
}

export async function verifyPasscodeAction(
  passcode: string
): Promise<{ ok: true; editor: string } | { ok: false; error: string }> {
  return authCheckAction(passcode);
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
  passcode: string
): Promise<{ ok: true; links: ReorderLinkItem[] } | { ok: false; error: string }> {
  const payload = nextLinks.map((item) => ({
    category: item.category,
    label: item.label,
    url: item.url,
  }));

  const res = await callGasAction('saveReorderLinks', {
    links: JSON.stringify(payload),
    passcode,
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
  passcode: string
): Promise<
  | { ok: true; result: unknown; completedAt?: string; testMode?: boolean }
  | { ok: false; error: string }
> {
  const res = await callGasAction('runTest', { functionName: fnName, passcode });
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
  const candidate = (res.data as { cards?: unknown; testCards?: unknown }).cards ??
    (res.data as { testCards?: unknown }).testCards;
  if (!Array.isArray(candidate)) {
    return { ok: false, error: 'Server did not return test cards.' };
  }
  return { ok: true, cards: normalizeTestCards(candidate) };
}

export async function saveTestCardsAction(
  cards: TestCardItem[],
  passcode: string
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
    passcode,
  });

  if (!res.ok) {
    return { ok: false, notDeployed: isUnknownActionError(res.error), error: res.error };
  }

  const candidate = (res.data as { cards?: unknown; testCards?: unknown }).cards ??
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
  loggedAtISO?: string;
}

export interface DoseCompletionStepInput {
  stepNumber: number;
  chemical: string;
  amount: string;
  completedAtISO: string | null;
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
  passcode: string;
  reportTimestamp: string;
  steps: DoseCompletionStepInput[];
}): Promise<
  | { ok: true; editor?: string; completions: DoseCompletionRecord[] | null }
  | { ok: false; notDeployed?: boolean; error: string }
> {
  const res = await callGasAction('markDoseComplete', {
    passcode: params.passcode,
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

  return {
    ok: true,
    ...(editor ? { editor } : {}),
    completions: Array.isArray(rawCompletions) ? normalizeDoseCompletions(rawCompletions) : null,
  };
}

