# ClearWater Dosing — Google Apps Script API Contract

## 1. Base Endpoint

All frontend reads and authenticated actions target the staging Google Apps Script Web App deployment:

```
https://script.google.com/macros/s/AKfycbx3csKZQwhAd0Wjs90Q0737oQS4B5aDSdXO2D1KIABdGb1HJC-wO-i2v9gJ4AqnxB5U/exec
```

All requests use `GET` with query parameters (`env=staging`, `redirect: "follow"`, `cache: "no-store"`), returning JSON via `ContentService.MimeType.JSON`.

## 2. Public Read Endpoint

### Portal Data Feed (`?format=json&env=staging`)

Returns the complete initial payload for the portal in a single request (`portalData`, `chartRows`, `reorderLinks`, `completions`, `maintenanceCompletions`, `equipmentHistory`, `hiddenLogRows`, optional `contentOverrides`, and optional `weatherHistory`).

#### `weatherHistory` Payload (Diagnostic Only)

An optional array of daily Las Vegas weather records keyed by local `America/Los_Angeles` date (`YYYY-MM-DD`) so each entry matches WaterGuru log and dosing timestamps cleanly. Weather overlays are **100% diagnostic** — they never alter chemical dosing math, targets, or LSI calculations.

```json
{
  "weatherHistory": [
    {
      "date": "2026-07-18",
      "highTempF": 108.4,
      "lowTempF": 83.2,
      "maxWindGustMph": 31.6,
      "peakUvIndex": 10.4,
      "precipIn": 0,
      "solarRadiationMj": 28.5
    }
  ]
}
```

| Field | Type | Units / Notes |
| --- | --- | --- |
| `date` | `string` | Local `America/Los_Angeles` calendar day (`YYYY-MM-DD`). |
| `highTempF` | `number \| null` | Daily high air temperature in `&deg;F`. |
| `lowTempF` | `number \| null` | Daily low air temperature in `&deg;F`. |
| `maxWindGustMph` | `number \| null` | Daily peak wind gust in `mph` (highlighted as High Wind at `&ge; 25 mph`). |
| `peakUvIndex` | `number \| null` | Daily maximum UV Index (highlighted as Extreme UV at `&ge; 9`). |
| `precipIn` | `number \| null` | Daily total precipitation in `inches`. |
| `solarRadiationMj` | `number \| null` | Daily shortwave solar radiation sum in `MJ/m²`. |

- **Client-Side Fallback:** If `weatherHistory` is omitted, empty, or missing dates present in the WaterGuru Log / Dosing History, the frontend automatically backfills missing dates from Open-Meteo's free Forecast/Archive API for Las Vegas (`36.17, -115.14`, `timezone=America/Los_Angeles`, Fahrenheit, mph, inches) and caches results in `localStorage`. Any record returned by Apps Script takes precedence over Open-Meteo for that date.

## 3. Role-Based Action Endpoints (`?action=...&env=staging`)

Every authenticated endpoint accepts **either** a 30-day revocable device `token` (preferred) **or** a personal `passcode` (with optional `user`).

| Action | Role Required | Parameters | Response |
| --- | --- | --- | --- |
| `getAuthUsers` | Public (safe summary only — never returns passwords/hashes) | none | `{ "ok": true, "users": [{ "name": "Dave", "role": "admin", "hasPassword": false }, ...], "setupCodeRequired": false }` |
| `setInitialPassword` | One-time First Sign-In (locks itself permanently once set) | `user`, `password` (min 6 chars), optional `remember=1`, optional `setupCode` | `{ "ok": true, "editor": "Dave" \| "Tim" \| "Paul", "role": "admin" \| "dosing", "token": "...", "expiresAt": "..." }` |
| `authCheck` | Any User (`admin` or `dosing`) | `passcode` (with optional `user` & `remember=1`) **or** `token` | `{ "ok": true, "editor": "Dave" \| "Tim" \| "Paul", "role": "admin" \| "dosing", "token": "...", "expiresAt": "..." }` (also used to re-verify Admin login password before unlocking **Manage Version**) |
| `revokeSession` | Valid Token | `token` | `{ "ok": true }` (invalidates the device token immediately) |
| `markDoseComplete` | `admin` or `dosing` (Dave, Tim, Paul) | `reportTimestamp`, `steps` (JSON array), `token` or `passcode` | `{ "ok": true, "editor": "...", "role": "...", "completions": [ ... ] }` |
| `markMaintenanceComplete` | `admin` or `dosing` (Dave, Tim, Paul) | `year`, `taskId`, `season`, `taskTitle`, `completedAtISO` (empty to undo), optional `notes`, `token` or `passcode` | `{ "ok": true, "editor": "...", "role": "...", "maintenanceCompletions": [ ... ] }` |
| `logEquipmentReplacement` | `admin` or `dosing` (Dave, Tim, Paul) | `id`, `equipmentId`, `equipmentName`, `partReplaced`, `replacedDate` (`YYYY-MM-DD`), optional `replacedBy`, optional `warrantyExpires` (`YYYY-MM-DD`), optional `notes`, optional `remove=1`, `token` or `passcode` | `{ "ok": true, "editor": "...", "role": "...", "equipmentHistory": [ ... ] }` |
| `toggleHideLogRow` | `admin` only (Dave, Tim) | `rowKey` (timestamp ms string), `hidden` (`1` or `0`), optional `rowLabel`, `token` or `passcode` | `{ "ok": true, "editor": "Dave" \| "Tim", "role": "admin", "hiddenLogRows": [ "..." ] }` (excluded from Charts and auto-adjusted WaterGuru Flow Targets) |
| `sendSandboxReportEmail` | `admin` only (Dave, Tim) | `subject`, `payload` (compact JSON of sandbox chemistry & steps), optional `to` (defaults to `CW_TEST_RECIPIENT_EMAIL`), optional `note`, `token` or `passcode` | `{ "ok": true, "editor": "Dave" \| "Tim", "role": "admin", "sentTo": "...", "subject": "...", "remainingQuota": 98 }` |
| `verifyTestPageAccess` | `admin` only (Dave, Tim) | `token` or `passcode` | `{ "ok": true, "editor": "Dave" \| "Tim", "role": "admin" }` |
| `runTest` | `admin` only (Dave, Tim) | `functionName`, `token` or `passcode` | `{ "ok": true, "result": ..., "completedAt": "...", "testMode": false }` |
| `getReorderLinks` | Public | none | `{ "ok": true, "links": [ { "category", "label", "url" } ] }` |
| `saveReorderLinks` | `admin` only (Dave, Tim) | `links` (JSON array string), `token` or `passcode` | `{ "ok": true, "links": [ ... ] }` |
| `getTestCards` (optional) | Public | none | `{ "ok": true, "cards": [ { "id", "section", "fn", "desc" } ] }` |
| `saveTestCards` (optional) | `admin` only (Dave, Tim) | `cards` (JSON array string), `token` or `passcode` | `{ "ok": true, "cards": [ ... ] }` |
| `saveContentOverride` (optional) | `admin` only (Dave, Tim) | `key` (string, e.g. `chem-note:fc`, `maint-why:spring-filter-rinse`, `maint-reminders:v1`, `app-version:current`, or historical report edit override keys), `value` (empty string to reset), `token` or `passcode` | `{ "ok": true, "editor": "Dave" \| "Tim", "role": "admin", "contentOverrides": { ... } }` |

### `Dosing_Completions`, `Maintenance_Completions`, `Equipment_History`, `Content_Overrides` & `Weather_History` Sheet Schemas

- **`Dosing_Completions` Tab:** `Report_Timestamp` | `Step_Number` | `Chemical_Name` | `Dose_Amount` | `Completed_At_ISO` | `Completed_By` (`"Dave"`, `"Tim"`, or `"Paul"`) | `Comment` | `Logged_At_ISO`
- **`Maintenance_Completions` Tab:** `Year` | `Task_ID` | `Season` | `Task_Title` | `Completed_At_ISO` | `Completed_By` | `Notes` | `Logged_At_ISO`
- **`Equipment_History` Tab:** `Entry_ID` | `Equipment_ID` | `Equipment_Name` | `Part_Replaced` | `Replaced_Date` (`YYYY-MM-DD`) | `Replaced_By` | `Warranty_Expires` (`YYYY-MM-DD`) | `Notes` | `Logged_By` | `Logged_At_ISO`
- **`Content_Overrides` Tab (optional):** `Key` | `Value` | `Updated_By` | `Updated_At_ISO` (stores Admin-edited "Why It Matters" / "Info" / "Instructions" copy, synced maintenance reminders, Lookup Old Reports edit overrides, and Admin **Manage Version** overrides under `app-version:current`; the portal falls back seamlessly to local browser storage if not yet deployed in `Code.gs`).
- **`Weather_History` Tab (optional):** `Date` (`YYYY-MM-DD`, `America/Los_Angeles`) | `High_Temp_F` | `Low_Temp_F` | `Max_Wind_Gust_Mph` | `Peak_UV_Index` | `Precip_In` | `Solar_Radiation_MJ` (purely diagnostic weather history for FC/pH chart overlays and log row badges; if absent or missing recent dates, the portal backfills via Open-Meteo for Las Vegas `36.17, -115.14`).
- **Read Payload:** Include `completions: getDoseCompletions_()`, `maintenanceCompletions: getMaintenanceCompletions_()`, `equipmentHistory: getEquipmentHistory_()`, `hiddenLogRows: getHiddenLogRowKeys_()`, optional `contentOverrides: getContentOverrides_()`, and optional `weatherHistory: getWeatherHistory_()` at the top level of `?format=json&env=staging` so page reloads reflect all completions, equipment replacements, Admin-hidden log rows, custom copy/version overrides, and archived Las Vegas weather.

## 4. First-Sign-In Password Setup, Roles (`admin` vs `dosing`) & Remembered Device Sessions

- **Zero Pre-Configured Passwords Needed:**
  - By default, `Code.gs` initializes the three named accounts — **Dave** (`admin`), **Tim** (`admin`), and **Paul** (`dosing`) — with no password set yet (`hasPassword: false`).
  - The first time **Dave**, **Tim**, or **Paul** clicks **Sign In** and selects their name, the app prompts them to **create their own personal password** (min 6 characters + confirmation) and signs them in immediately!
  - Each password is stored only as a **per-user salted SHA-256 hash** inside Script Properties (`EDITOR_ACCOUNTS`) — never in plaintext — and `setInitialPassword` locks itself atomically (`LockService`) once claimed so nobody can overwrite an already-claimed account.
- **Optional One-Time Setup Code (`FIRST_SIGNIN_CODE`):**
  - If you want to prevent strangers on the public URL from claiming an unclaimed account before Tim or Paul visits, add an optional Script Property named **`FIRST_SIGNIN_CODE`** (e.g., a short phrase you text to Tim & Paul). When present, the app automatically displays a Setup Code box during first-time password creation. Leave it unset if you don't need one.
- **Resetting a Forgotten Password:**
  - Run `resetUserPassword('Paul')` (or `'Tim'` / `'Dave'`) directly from the Apps Script editor whenever someone forgets their password — this clears their saved hash and revokes their active device tokens so they can set a fresh password on their next sign-in.
- **Stay Signed In (30-Day Device Cookie):**
  - Checking **"Stay signed in on this device (30 days)"** saves only a random, server-issued, revocable session token (`SameSite=Strict; Secure` cookie, SHA-256 hashed on the server in `EDITOR_SESSIONS`). Clicking **Sign Out** in the top header calls `revokeSession` immediately and deletes the cookie.

### Reference `Code.gs` Handlers

```javascript
var SESSION_TTL_MS_ = 30 * 24 * 60 * 60 * 1000; // 30 days

var DEFAULT_ACCOUNTS_ = [
  { name: 'Dave', role: 'admin' },
  { name: 'Tim', role: 'admin' },
  { name: 'Paul', role: 'dosing' },
];

function sha256Hex_(value) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(value || ''),
    Utilities.Charset.UTF_8
  );
  return bytes
    .map(function (b) {
      var v = (b < 0 ? b + 256 : b).toString(16);
      return v.length === 1 ? '0' + v : v;
    })
    .join('');
}

function timingSafeEquals_(a, b) {
  var sa = String(a || '');
  var sb = String(b || '');
  if (sa.length !== sb.length) return false;
  var diff = 0;
  for (var i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function normalizeRole_(rawRole) {
  var r = String(rawRole || '').trim().toLowerCase();
  return r === 'dosing' || r === 'completer' || r === 'limited' ? 'dosing' : 'admin';
}

function readAccountsMap_() {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty('EDITOR_ACCOUNTS');
  var accounts = {};

  DEFAULT_ACCOUNTS_.forEach(function (def) {
    accounts[def.name.toLowerCase()] = {
      name: def.name,
      role: def.role,
      salt: '',
      passwordHash: '',
    };
  });

  if (raw) {
    try {
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        Object.keys(parsed).forEach(function (key) {
          var rec = parsed[key];
          if (!rec || typeof rec !== 'object' || !rec.name) return;
          var k = String(rec.name).trim().toLowerCase();
          accounts[k] = {
            name: String(rec.name).trim(),
            role: normalizeRole_(rec.role),
            salt: String(rec.salt || ''),
            passwordHash: String(rec.passwordHash || ''),
          };
        });
      }
    } catch (e) {}
  }

  return accounts;
}

function writeAccountsMap_(accounts) {
  PropertiesService.getScriptProperties().setProperty('EDITOR_ACCOUNTS', JSON.stringify(accounts));
}

function handleGetAuthUsers_() {
  var accounts = readAccountsMap_();
  var setupCode = String(
    PropertiesService.getScriptProperties().getProperty('FIRST_SIGNIN_CODE') || ''
  ).trim();
  var users = Object.keys(accounts).map(function (key) {
    var rec = accounts[key];
    return {
      name: rec.name,
      role: rec.role,
      hasPassword: Boolean(rec.passwordHash && rec.salt),
    };
  });
  return { ok: true, users: users, setupCodeRequired: Boolean(setupCode) };
}

function handleSetInitialPassword_(params) {
  var userName = String(params.user || '').trim();
  var password = String(params.password || '').trim();
  var suppliedSetupCode = String(params.setupCode || '').trim();

  if (!userName || password.length < 6) {
    return { ok: false, error: 'Choose a valid account and a password with at least 6 characters.' };
  }

  var requiredSetupCode = String(
    PropertiesService.getScriptProperties().getProperty('FIRST_SIGNIN_CODE') || ''
  ).trim();
  if (requiredSetupCode && !timingSafeEquals_(suppliedSetupCode, requiredSetupCode)) {
    return { ok: false, error: 'Invalid setup code.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  var claimedUser = null;
  try {
    var accounts = readAccountsMap_();
    var key = userName.toLowerCase();
    var rec = accounts[key];
    if (!rec) {
      return { ok: false, error: 'Unknown user account.' };
    }
    if (rec.passwordHash && rec.salt) {
      return {
        ok: false,
        error: 'Password is already set for ' + rec.name + '. Please sign in normally.',
      };
    }

    var salt = Utilities.getUuid().replace(/-/g, '');
    rec.salt = salt;
    rec.passwordHash = sha256Hex_(salt + ':' + password);
    accounts[key] = rec;
    writeAccountsMap_(accounts);
    claimedUser = { editor: rec.name, role: rec.role };
  } finally {
    lock.releaseLock();
  }

  var issued = issueSessionToken_(claimedUser);
  return {
    ok: true,
    editor: claimedUser.editor,
    role: claimedUser.role,
    token: issued.token,
    expiresAt: issued.expiresAt,
  };
}

function resolveUserFromPasscode_(passcode, userHint) {
  var code = String(passcode || '').trim();
  if (!code) return null;

  // 1. Check salted hashes in EDITOR_ACCOUNTS (created via first-sign-in)
  var accounts = readAccountsMap_();
  var hintKey = String(userHint || '').trim().toLowerCase();
  var keysToCheck = hintKey && accounts[hintKey] ? [hintKey] : Object.keys(accounts);

  for (var i = 0; i < keysToCheck.length; i++) {
    var rec = accounts[keysToCheck[i]];
    if (rec && rec.salt && rec.passwordHash) {
      var candidate = sha256Hex_(rec.salt + ':' + code);
      if (timingSafeEquals_(candidate, rec.passwordHash)) {
        return { editor: rec.name, role: rec.role };
      }
    }
  }

  // 2. Optional legacy fallback: EDITOR_PASSCODES JSON map
  var rawMap = PropertiesService.getScriptProperties().getProperty('EDITOR_PASSCODES');
  if (rawMap) {
    try {
      var parsed = JSON.parse(rawMap);
      if (parsed && typeof parsed === 'object' && Object.prototype.hasOwnProperty.call(parsed, code)) {
        var entry = parsed[code];
        if (typeof entry === 'string') {
          return { editor: entry.trim() || 'Editor', role: 'admin' };
        }
        if (entry && typeof entry === 'object') {
          var name = String(entry.name || entry.editor || '').trim();
          return { editor: name || 'Editor', role: normalizeRole_(entry.role) };
        }
      }
    } catch (e) {}
  }
  return null;
}

function resetUserPassword(userName) {
  // Run manually in the Apps Script editor (e.g. resetUserPassword('Paul')) to let a user set a new password
  var key = String(userName || '').trim().toLowerCase();
  if (!key) throw new Error('Provide a user name (Dave, Tim, or Paul).');
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var accounts = readAccountsMap_();
    if (!accounts[key]) throw new Error('Unknown user: ' + userName);
    accounts[key].salt = '';
    accounts[key].passwordHash = '';
    writeAccountsMap_(accounts);

    // Revoke any active remembered tokens for that user
    var store = readSessionStore_();
    Object.keys(store).forEach(function (hash) {
      if (store[hash] && String(store[hash].editor || '').toLowerCase() === key) {
        delete store[hash];
      }
    });
    writeSessionStore_(store);
  } finally {
    lock.releaseLock();
  }
}

function readSessionStore_() {
  var raw = PropertiesService.getScriptProperties().getProperty('EDITOR_SESSIONS');
  if (!raw) return {};
  try {
    var parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

function writeSessionStore_(store) {
  var now = Date.now();
  var pruned = {};
  Object.keys(store).forEach(function (hash) {
    var rec = store[hash];
    if (rec && Number(rec.expiresAtMs) > now) {
      pruned[hash] = rec;
    }
  });
  PropertiesService.getScriptProperties().setProperty('EDITOR_SESSIONS', JSON.stringify(pruned));
}

function issueSessionToken_(user) {
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var hash = sha256Hex_(token);
  var expiresAtMs = Date.now() + SESSION_TTL_MS_;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var store = readSessionStore_();
    store[hash] = { editor: user.editor, role: user.role, expiresAtMs: expiresAtMs };
    writeSessionStore_(store);
  } finally {
    lock.releaseLock();
  }
  return { token: token, expiresAt: new Date(expiresAtMs).toISOString() };
}

function resolveUserFromToken_(token) {
  var clean = String(token || '').trim();
  if (!clean) return null;
  var hash = sha256Hex_(clean);
  var store = readSessionStore_();
  var rec = store[hash];
  if (!rec || Number(rec.expiresAtMs) <= Date.now()) {
    return null;
  }
  return {
    editor: String(rec.editor || 'Editor'),
    role: normalizeRole_(rec.role),
    expiresAt: new Date(Number(rec.expiresAtMs)).toISOString(),
  };
}

function resolveAuthCaller_(params) {
  if (params.token) {
    var fromToken = resolveUserFromToken_(params.token);
    if (fromToken) return fromToken;
  }
  if (params.passcode) {
    return resolveUserFromPasscode_(params.passcode, params.user);
  }
  return null;
}

function requireAdminCaller_(params) {
  var caller = resolveAuthCaller_(params);
  if (!caller) {
    return { ok: false, error: 'Unauthorized: Invalid password or expired session.' };
  }
  if (caller.role !== 'admin') {
    return { ok: false, error: 'Forbidden: Admin access required (Dave or Tim).' };
  }
  return { ok: true, caller: caller };
}

function handleAuthCheck_(params) {
  if (params.token) {
    var fromToken = resolveUserFromToken_(params.token);
    if (!fromToken) {
      return { ok: false, error: 'Unauthorized: Session expired. Please sign in again.' };
    }
    return {
      ok: true,
      editor: fromToken.editor,
      role: fromToken.role,
      token: String(params.token).trim(),
      expiresAt: fromToken.expiresAt,
    };
  }

  var fromPasscode = resolveUserFromPasscode_(params.passcode, params.user);
  if (!fromPasscode) {
    return { ok: false, error: 'Unauthorized: Invalid password.' };
  }

  var issued = issueSessionToken_(fromPasscode);
  return {
    ok: true,
    editor: fromPasscode.editor,
    role: fromPasscode.role,
    token: issued.token,
    expiresAt: issued.expiresAt,
  };
}

function handleRevokeSession_(params) {
  var clean = String(params.token || '').trim();
  if (!clean) return { ok: true };
  var hash = sha256Hex_(clean);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var store = readSessionStore_();
    if (Object.prototype.hasOwnProperty.call(store, hash)) {
      delete store[hash];
      writeSessionStore_(store);
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

// Inside your Admin-only runTest allowlist map, register these 3 entries (never use eval):
// "resetUserPassword('Dave')": function () { resetUserPassword('Dave'); return { reset: 'Dave' }; },
// "resetUserPassword('Tim')":  function () { resetUserPassword('Tim');  return { reset: 'Tim' };  },
// "resetUserPassword('Paul')": function () { resetUserPassword('Paul'); return { reset: 'Paul' }; },

function getOrCreateDosingCompletionsSheet_() {
  var ss = getWaterGuruSpreadsheet_(); // your existing logger spreadsheet helper
  var sheet = ss.getSheetByName('Dosing_Completions');
  var headers = [
    'Report_Timestamp',
    'Step_Number',
    'Chemical_Name',
    'Dose_Amount',
    'Completed_At_ISO',
    'Completed_By',
    'Comment',
    'Logged_At_ISO',
  ];
  if (!sheet) {
    sheet = ss.insertSheet('Dosing_Completions');
    sheet.appendRow(headers);
  } else if (sheet.getLastColumn() < headers.length) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sheet;
}

function getDoseCompletions_() {
  var ss = getWaterGuruSpreadsheet_();
  var sheet = ss.getSheetByName('Dosing_Completions');
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  return values
    .map(function (r) {
      return {
        reportTimestamp: String(r[0] || '').trim(),
        stepNumber: Number(r[1]),
        chemical: String(r[2] || '').trim(),
        amount: String(r[3] || '').trim(),
        completedAtISO: String(r[4] || '').trim(),
        completedBy: String(r[5] || '').trim(),
        comment: String(r[6] || '').trim(),
        loggedAtISO: String(r[7] || '').trim(),
      };
    })
    .filter(function (c) {
      return c.reportTimestamp && c.stepNumber > 0 && c.completedAtISO;
    });
}

function handleMarkDoseComplete_(params) {
  var caller = resolveAuthCaller_(params);
  if (!caller) {
    return { ok: false, error: 'Unauthorized: Invalid password or expired session.' };
  }
  var reportTimestamp = String(params.reportTimestamp || '').trim();
  var steps = typeof params.steps === 'string' ? JSON.parse(params.steps) : params.steps;
  if (!reportTimestamp || !Array.isArray(steps) || steps.length === 0) {
    return { ok: false, error: 'Missing reportTimestamp or steps.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getOrCreateDosingCompletionsSheet_();
    var existing = sheet.getLastRow() >= 2
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues()
      : [];
    var loggedAtISO = Utilities.formatDate(new Date(), 'America/Los_Angeles', "yyyy-MM-dd'T'HH:mm:ssXXX");

    steps.forEach(function (step) {
      var stepNum = Number(step.stepNumber);
      if (!stepNum || stepNum <= 0) return;
      var completedAtISO = String(step.completedAtISO || '').trim();
      var idx = existing.findIndex(function (row) {
        return String(row[0] || '').trim() === reportTimestamp && Number(row[1]) === stepNum;
      });
      if (!completedAtISO) {
        if (idx !== -1) existing.splice(idx, 1);
      } else {
        var nextRow = [
          reportTimestamp,
          stepNum,
          String(step.chemical || '').trim(),
          String(step.amount || '').trim(),
          completedAtISO,
          caller.editor,
          String(step.comment || '').trim().slice(0, 200),
          loggedAtISO,
        ];
        if (idx !== -1) existing[idx] = nextRow;
        else existing.push(nextRow);
      }
    });

    if (sheet.getLastRow() >= 2) {
      sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).clearContent();
    }
    if (existing.length > 0) {
      sheet.getRange(2, 1, existing.length, 8).setValues(existing);
    }
    return {
      ok: true,
      editor: caller.editor,
      role: caller.role,
      completions: getDoseCompletions_(),
    };
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateMaintenanceCompletionsSheet_() {
  var ss = getWaterGuruSpreadsheet_();
  var sheet = ss.getSheetByName('Maintenance_Completions');
  if (!sheet) {
    sheet = ss.insertSheet('Maintenance_Completions');
    sheet.appendRow([
      'Year',
      'Task_ID',
      'Season',
      'Task_Title',
      'Completed_At_ISO',
      'Completed_By',
      'Notes',
      'Logged_At_ISO',
    ]);
  }
  return sheet;
}

function getMaintenanceCompletions_() {
  var ss = getWaterGuruSpreadsheet_();
  var sheet = ss.getSheetByName('Maintenance_Completions');
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  return values
    .map(function (r) {
      return {
        year: Number(r[0]),
        taskId: String(r[1] || '').trim(),
        season: String(r[2] || '').trim(),
        taskTitle: String(r[3] || '').trim(),
        completedAtISO: String(r[4] || '').trim(),
        completedBy: String(r[5] || '').trim(),
        notes: String(r[6] || '').trim(),
        loggedAtISO: String(r[7] || '').trim(),
      };
    })
    .filter(function (c) {
      return c.year >= 2020 && c.taskId && c.completedAtISO;
    });
}

function handleMarkMaintenanceComplete_(params) {
  var caller = resolveAuthCaller_(params);
  if (!caller) {
    return { ok: false, error: 'Unauthorized: Invalid password or expired session.' };
  }
  var year = Number(params.year);
  var taskId = String(params.taskId || '').trim();
  if (!year || year < 2020 || !taskId) {
    return { ok: false, error: 'Missing year or taskId.' };
  }
  var completedAtISO = String(params.completedAtISO || '').trim();
  var season = String(params.season || '').trim();
  var taskTitle = String(params.taskTitle || '').trim();
  var notes = String(params.notes || '').trim().slice(0, 200);

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getOrCreateMaintenanceCompletionsSheet_();
    var existing = sheet.getLastRow() >= 2
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues()
      : [];
    var loggedAtISO = Utilities.formatDate(new Date(), 'America/Los_Angeles', "yyyy-MM-dd'T'HH:mm:ssXXX");

    var idx = existing.findIndex(function (row) {
      return Number(row[0]) === year && String(row[1] || '').trim() === taskId;
    });

    if (!completedAtISO) {
      if (idx !== -1) existing.splice(idx, 1);
    } else {
      var nextRow = [
        year,
        taskId,
        season,
        taskTitle,
        completedAtISO,
        caller.editor,
        notes,
        loggedAtISO,
      ];
      if (idx !== -1) existing[idx] = nextRow;
      else existing.push(nextRow);
    }

    if (sheet.getLastRow() >= 2) {
      sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).clearContent();
    }
    if (existing.length > 0) {
      sheet.getRange(2, 1, existing.length, 8).setValues(existing);
    }
    return {
      ok: true,
      editor: caller.editor,
      role: caller.role,
      maintenanceCompletions: getMaintenanceCompletions_(),
    };
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateEquipmentHistorySheet_() {
  var ss = getWaterGuruSpreadsheet_();
  var sheet = ss.getSheetByName('Equipment_History');
  var headers = [
    'Entry_ID',
    'Equipment_ID',
    'Equipment_Name',
    'Part_Replaced',
    'Replaced_Date',
    'Replaced_By',
    'Warranty_Expires',
    'Notes',
    'Logged_By',
    'Logged_At_ISO',
  ];
  if (!sheet) {
    sheet = ss.insertSheet('Equipment_History');
    sheet.appendRow(headers);
  } else if (sheet.getLastColumn() < headers.length) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sheet;
}

function getEquipmentHistory_() {
  var ss = getWaterGuruSpreadsheet_();
  var sheet = ss.getSheetByName('Equipment_History');
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 10).getValues();
  return values
    .map(function (r) {
      return {
        id: String(r[0] || '').trim(),
        equipmentId: String(r[1] || '').trim(),
        equipmentName: String(r[2] || '').trim(),
        partReplaced: String(r[3] || '').trim(),
        replacedDate: String(r[4] || '').trim(),
        replacedBy: String(r[5] || '').trim(),
        warrantyExpires: String(r[6] || '').trim(),
        notes: String(r[7] || '').trim(),
        loggedBy: String(r[8] || '').trim(),
        loggedAtISO: String(r[9] || '').trim(),
      };
    })
    .filter(function (rec) {
      return rec.id && rec.equipmentId && rec.replacedDate;
    });
}

function handleLogEquipmentReplacement_(params) {
  var caller = resolveAuthCaller_(params);
  if (!caller) {
    return { ok: false, error: 'Unauthorized: Invalid password or expired session.' };
  }
  var id = String(params.id || '').trim();
  var equipmentId = String(params.equipmentId || '').trim();
  var remove = String(params.remove || '') === '1';
  var replacedDate = String(params.replacedDate || '').trim();
  var replacedBy = String(params.replacedBy || '').trim().slice(0, 80) || caller.editor;
  var warrantyExpires = String(params.warrantyExpires || '').trim();
  var partReplaced = String(params.partReplaced || '').trim().slice(0, 160);
  var equipmentName = String(params.equipmentName || '').trim().slice(0, 120);
  var notes = String(params.notes || '').trim().slice(0, 200);

  if (warrantyExpires && !/^\d{4}-\d{2}-\d{2}$/.test(warrantyExpires)) {
    return { ok: false, error: 'Warranty expiration date must be YYYY-MM-DD.' };
  }

  if (!id || (!remove && (!equipmentId || !/^\d{4}-\d{2}-\d{2}$/.test(replacedDate) || !partReplaced))) {
    return { ok: false, error: 'Missing required equipment replacement fields.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getOrCreateEquipmentHistorySheet_();
    var existing = sheet.getLastRow() >= 2
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 10).getValues()
      : [];
    var loggedAtISO = Utilities.formatDate(new Date(), 'America/Los_Angeles', "yyyy-MM-dd'T'HH:mm:ssXXX");

    var idx = existing.findIndex(function (row) {
      return String(row[0] || '').trim() === id;
    });

    if (remove) {
      if (idx !== -1) existing.splice(idx, 1);
    } else {
      var nextRow = [
        id,
        equipmentId,
        equipmentName,
        partReplaced,
        replacedDate,
        replacedBy,
        warrantyExpires,
        notes,
        caller.editor,
        loggedAtISO,
      ];
      if (idx !== -1) existing[idx] = nextRow;
      else existing.push(nextRow);
    }

    if (sheet.getLastRow() >= 2) {
      sheet.getRange(2, 1, sheet.getLastRow() - 1, 10).clearContent();
    }
    if (existing.length > 0) {
      sheet.getRange(2, 1, existing.length, 10).setValues(existing);
    }
    return {
      ok: true,
      editor: caller.editor,
      role: caller.role,
      equipmentHistory: getEquipmentHistory_(),
    };
  } finally {
    lock.releaseLock();
  }
}

function getHiddenLogRowKeys_() {
  var raw = PropertiesService.getScriptProperties().getProperty('HIDDEN_LOG_ROWS');
  if (!raw) return [];
  try {
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return [];
    return Object.keys(parsed).filter(function (k) {
      return Boolean(String(k || '').trim());
    });
  } catch (e) {
    return [];
  }
}

function handleToggleHideLogRow_(params) {
  var auth = requireAdminCaller_(params);
  if (!auth.ok) return auth;

  var rowKey = String(params.rowKey || '').trim().slice(0, 64);
  var rowLabel = String(params.rowLabel || '').trim().slice(0, 80);
  var hide = String(params.hidden || '') === '1';
  if (!rowKey) {
    return { ok: false, error: 'Missing rowKey.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var props = PropertiesService.getScriptProperties();
    var raw = props.getProperty('HIDDEN_LOG_ROWS');
    var map = {};
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') map = parsed;
      } catch (e) {}
    }

    if (hide) {
      map[rowKey] = {
        rowKey: rowKey,
        rowLabel: rowLabel,
        hiddenBy: auth.caller.editor,
        hiddenAtISO: Utilities.formatDate(new Date(), 'America/Los_Angeles', "yyyy-MM-dd'T'HH:mm:ssXXX"),
      };
    } else {
      delete map[rowKey];
    }

    props.setProperty('HIDDEN_LOG_ROWS', JSON.stringify(map));
    return {
      ok: true,
      editor: auth.caller.editor,
      role: auth.caller.role,
      hiddenLogRows: Object.keys(map),
    };
  } finally {
    lock.releaseLock();
  }
}

function escapeEmailHtml_(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function handleSendSandboxReportEmail_(params) {
  var auth = requireAdminCaller_(params);
  if (!auth.ok) return auth;

  var subject = String(params.subject || '').trim().slice(0, 160);
  var note = String(params.note || '').trim().slice(0, 240);
  var rawTo = String(params.to || '').trim().slice(0, 200);
  var rawPayload = String(params.payload || '').trim();

  if (!rawPayload) {
    return { ok: false, error: 'Missing sandbox payload.' };
  }

  var data;
  try {
    data = JSON.parse(rawPayload);
  } catch (e) {
    return { ok: false, error: 'Invalid sandbox payload JSON.' };
  }

  var props = PropertiesService.getScriptProperties();
  var defaultRecipient =
    String(props.getProperty('CW_TEST_RECIPIENT_EMAIL') || Session.getEffectiveUser().getEmail() || '').trim();
  var targetTo = rawTo || defaultRecipient;

  if (!targetTo) {
    return {
      ok: false,
      error: 'No recipient email provided and CW_TEST_RECIPIENT_EMAIL Script Property is not set.',
    };
  }

  var emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var recipients = targetTo
    .split(',')
    .map(function (addr) { return addr.trim(); })
    .filter(Boolean);
  if (recipients.length === 0 || recipients.length > 5) {
    return { ok: false, error: 'Provide between 1 and 5 valid email addresses.' };
  }
  for (var i = 0; i < recipients.length; i++) {
    if (!emailRe.test(recipients[i])) {
      return { ok: false, error: 'Invalid email address: ' + recipients[i] };
    }
  }

  var poolName = String(data.poolName || 'Backyard Pool').trim();
  var v = data.values || {};
  var steps = Array.isArray(data.steps) ? data.steps : [];
  var safeguards = Array.isArray(data.safeguards) ? data.safeguards : [];
  var headerBg = data.suspiciousTriggered ? '#991B1B' : '#0369A1';
  var lsiNum = Number(v.lsi || 0);
  var lsiStr = (lsiNum >= 0 ? '+' : '') + lsiNum.toFixed(2);
  var finalSubject =
    subject || ('[SANDBOX] ClearWater Dosing Report — ' + poolName);

  var stepsHtml = steps.length === 0
    ? '<div style="border:1px solid #BBF7D0;border-radius:8px;padding:12px 14px;background:#F0FDF4;color:#166534;font-size:13px;font-weight:700;">✓ All Chemistry Balanced — No Chemicals Needed</div>'
    : steps.map(function (s) {
        return (
          '<div style="border:1px solid #E2E8F0;border-radius:8px;padding:12px 14px;margin-bottom:10px;background:#FFFFFF;">' +
          '<div style="font-size:12px;color:#475569;font-weight:600;">Step ' + escapeEmailHtml_(s.stepNumber) + ' · ' + escapeEmailHtml_(s.category) + ' (' + escapeEmailHtml_(s.reason) + ')</div>' +
          '<div style="font-size:15px;font-weight:700;color:#0F172A;margin-top:4px;">' + escapeEmailHtml_(s.chemical) + ' — <span style="color:#0369A1;">' + escapeEmailHtml_(s.amount) + '</span></div>' +
          '<div style="font-size:13px;color:#334155;margin-top:6px;line-height:1.5;">' + escapeEmailHtml_(s.instructions) + '</div>' +
          '</div>'
        );
      }).join('');

  var safeguardsHtml = safeguards.map(function (msg) {
    return '<div style="background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;border-radius:8px;padding:10px 12px;margin-bottom:8px;font-size:12px;line-height:1.5;">' + escapeEmailHtml_(msg) + '</div>';
  }).join('');

  var noteHtml = note
    ? '<div style="background:#EFF6FF;border:1px solid #BFDBFE;color:#1E40AF;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:12px;"><strong>Note from ' + escapeEmailHtml_(auth.caller.editor) + ':</strong> ' + escapeEmailHtml_(note) + '</div>'
    : '';

  var htmlBody =
    '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:640px;margin:0 auto;color:#0F172A;">' +
    '<div style="background:' + headerBg + ';color:#FFFFFF;padding:16px 20px;border-radius:10px 10px 0 0;">' +
    '<div style="font-size:16px;font-weight:700;">ClearWater Dosing Report</div>' +
    '<div style="margin-top:6px;"><span style="display:inline-block;background:#DBEAFE;color:#1E40AF;font-size:11px;font-weight:700;padding:2px 8px;border-radius:4px;">SANDBOX DRY-RUN</span></div>' +
    '<div style="font-size:12px;opacity:0.9;margin-top:4px;">' + escapeEmailHtml_(poolName) + ' · 13,440 gal · ' + escapeEmailHtml_(data.activeSeason) + ' Season</div>' +
    '<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.25);font-size:12px;font-weight:600;">Simulated WaterGuru: ' + escapeEmailHtml_(data.generatedAt) + '</div>' +
    '</div>' +
    '<div style="border:1px solid #E2E8F0;border-top:none;padding:18px 20px;border-radius:0 0 10px 10px;background:#F8FAFC;">' +
    noteHtml +
    '<div style="font-size:13px;font-weight:700;margin-bottom:8px;">Recommended Dosing Plan (' + escapeEmailHtml_(data.activeSeason) + ')</div>' +
    stepsHtml +
    '<div style="margin:14px 0;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;padding:12px 14px;font-size:12.5px;line-height:1.6;">' +
    '<strong>Simulated WaterGuru Readings:</strong><br>' +
    'FC: ' + escapeEmailHtml_(Number(v.fc || 0).toFixed(1)) + ' ppm · pH: ' + escapeEmailHtml_(Number(v.ph || 0).toFixed(2)) +
    ' · Raw TA: ' + escapeEmailHtml_(Math.round(Number(v.ta || 0))) + ' ppm (Carb Alk: ' + escapeEmailHtml_(Math.round(Number(v.carbAlk || 0))) + ' ppm)<br>' +
    'CH: ' + escapeEmailHtml_(Math.round(Number(v.ch || 0))) + ' ppm · CYA: ' + escapeEmailHtml_(Math.round(Number(v.cya || 0))) +
    ' ppm · Temp: ' + escapeEmailHtml_(Math.round(Number(v.tempF || 0))) + '°F · Flow: ' + escapeEmailHtml_(Number(v.flow || 0).toFixed(1)) + '<br>' +
    'LSI: ' + escapeEmailHtml_(lsiStr) + ' · Borates: ' + escapeEmailHtml_(Math.round(Number(v.borates || 0))) + ' ppm · TDS: ' + escapeEmailHtml_(Math.round(Number(v.tds || 0))) + ' ppm' +
    '</div>' +
    safeguardsHtml +
    '<div style="font-size:11px;color:#64748B;margin-top:10px;">Sent from ClearWater Sandbox Dry-Run by ' + escapeEmailHtml_(auth.caller.editor) + '. No WaterGuru Log rows or Charts were modified.</div>' +
    '</div></div>';

  var plainBody =
    'ClearWater Dosing Report (SANDBOX DRY-RUN)\n' +
    poolName + ' · 13,440 gal · ' + (data.activeSeason || '') + ' Season\n' +
    'FC: ' + Number(v.fc || 0).toFixed(1) + ' ppm | pH: ' + Number(v.ph || 0).toFixed(2) +
    ' | Carb Alk: ' + Math.round(Number(v.carbAlk || 0)) + ' ppm | CH: ' + Math.round(Number(v.ch || 0)) +
    ' ppm | CYA: ' + Math.round(Number(v.cya || 0)) + ' ppm | Temp: ' + Math.round(Number(v.tempF || 0)) +
    '°F | LSI: ' + lsiStr + '\n' +
    (note ? '\nNote: ' + note + '\n' : '') +
    '\nStatus: ' + (data.overallHeadline || '') + '\n' +
    (steps.length === 0
      ? 'No chemicals needed.'
      : steps.map(function (s) {
          return 'Step ' + s.stepNumber + ': ' + s.chemical + ' — ' + s.amount + ' (' + s.reason + ')';
        }).join('\n'));

  MailApp.sendEmail({
    to: recipients.join(','),
    subject: finalSubject,
    body: plainBody,
    htmlBody: htmlBody,
  });

  return {
    ok: true,
    editor: auth.caller.editor,
    role: auth.caller.role,
    sentTo: recipients.join(', '),
    subject: finalSubject,
    remainingQuota: MailApp.getRemainingDailyQuota(),
  };
}

function getWeatherHistory_() {
  var ss = getWaterGuruSpreadsheet_();
  var sheet = ss.getSheetByName('Weather_History');
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  var toNum = function (v) {
    if (v === '' || v === null || v === undefined) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  };
  return values
    .map(function (r) {
      var dateStr =
        r[0] instanceof Date
          ? Utilities.formatDate(r[0], 'America/Los_Angeles', 'yyyy-MM-dd')
          : String(r[0] || '').trim().slice(0, 10);
      return {
        date: dateStr,
        highTempF: toNum(r[1]),
        lowTempF: toNum(r[2]),
        maxWindGustMph: toNum(r[3]),
        peakUvIndex: toNum(r[4]),
        precipIn: toNum(r[5]),
        solarRadiationMj: toNum(r[6]),
      };
    })
    .filter(function (row) {
      return /^\d{4}-\d{2}-\d{2}$/.test(row.date);
    });
}
```

## 5. Daily Report Email Template Notes (`Code.gs`)

- **Omit `Retest WaterGuru (If Needed)` Card:** Remove the final `Retest WaterGuru (If Needed)` footer/action card from the daily report email HTML builder in `Code.gs` (and deploy a new Web App version). The web portal (`src/utils/sanitize.ts`) and Sandbox email template (`handleSendSandboxReportEmail_` / `SandboxEmailModal.tsx`) already omit this card.
- **Pre-Mix / Unblended Window:** Daily tests run at **10:30 AM PT** mid-Clean cycle (`10:00 AM` 1-hr high-speed Clean Mode); standard dosing runs **5:00 PM – 10:00 PM PT** (+ 30 min high-speed Clean Mode). Any reading logged after an evening dose and before the next day's 10:30 AM post-Clean test is flagged `Pre-Mix / Unblended`.

## 6. Guided Dosing Step Timers & iPhone Alerts (`scheduleDosingAlert`)

When a signed-in user starts a dosing session (`Start Adding Chemicals`) and completes a step that requires a wait before the next chemical (or finishes the last chemical and starts the 30-minute Cleaning Mode timer), the portal supports two iPhone alert channels:

1. **Apple Shortcuts (No backend setup required):**
   - Create a 2-action Shortcut on iPhone/Mac named `ClearWater Timer` (customizable in the portal's **iPhone Alerts** drawer):
     - Action 1: **Get Numbers from Input** → `Get Numbers from [Shortcut Input]` (required because `shortcuts://run-shortcut` always delivers Text).
     - Action 2: **Clock → Start Timer** for `[Numbers]` **minutes**.
   - Tapping **Set iPhone Timer (Shortcut)** (or enabling auto-launch) opens `shortcuts://run-shortcut?name=ClearWater%20Timer&input=text&text=30`.

2. **Pushover App (Background push notification via Apps Script):**
   - Store your Pushover application token and per-user keys in **Project Settings → Script Properties** (never in client code):
     - `PUSHOVER_API_TOKEN` — Your Pushover application API token.
     - Per-user keys (either individual properties or one JSON map):
       - `PUSHOVER_USER_DAVE`, `PUSHOVER_USER_TIM`, `PUSHOVER_USER_PAUL` (matched case-insensitively to `caller.editor`), **or**
       - `PUSHOVER_USER_KEYS` = `{"Dave":"u...","Tim":"u...","Paul":"u..."}`.
   - Route `action === 'scheduleDosingAlert'` inside `doGet(e)` to `handleScheduleDosingAlert_(params)`:

```javascript
function resolvePushoverUserKey_(editorName) {
  var props = PropertiesService.getScriptProperties();
  var normalized = String(editorName || '').trim();
  if (!normalized) return '';
  var upperKey = 'PUSHOVER_USER_' + normalized.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  var direct = String(props.getProperty(upperKey) || '').trim();
  if (direct) return direct;

  var rawMap = props.getProperty('PUSHOVER_USER_KEYS');
  if (rawMap) {
    try {
      var parsed = JSON.parse(rawMap);
      var target = normalized.toLowerCase();
      for (var k in parsed) {
        if (String(k).trim().toLowerCase() === target && parsed[k]) {
          return String(parsed[k]).trim();
        }
      }
    } catch (e) {}
  }
  return '';
}

function sendPushoverMessage_(apiToken, userKey, alert) {
  var payload = {
    token: apiToken,
    user: userKey,
    title: String(alert.title || 'ClearWater Dosing Timer').slice(0, 120),
    message: String(alert.message || 'Your dosing wait time is complete.').slice(0, 400),
    priority: Number(alert.priority) === 1 ? 1 : 0,
    sound: String(alert.sound || 'pushover').slice(0, 40),
  };
  var resp = UrlFetchApp.fetch('https://api.pushover.net/1/messages.json', {
    method: 'post',
    payload: payload,
    muteHttpExceptions: true,
  });
  var code = resp.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error('Pushover API error (' + code + '): ' + resp.getContentText());
  }
}

function handleScheduleDosingAlert_(params) {
  var caller = resolveAuthCaller_(params);
  if (!caller) {
    return { ok: false, error: 'Unauthorized: Invalid password or expired session.' };
  }
  var props = PropertiesService.getScriptProperties();
  var apiToken = String(props.getProperty('PUSHOVER_API_TOKEN') || '').trim();
  var userKey = resolvePushoverUserKey_(caller.editor);
  if (!apiToken || !userKey) {
    return {
      ok: false,
      error: 'Pushover not configured for ' + caller.editor + ' (set PUSHOVER_API_TOKEN and PUSHOVER_USER_' + caller.editor.toUpperCase() + ' in Script Properties).',
    };
  }

  var alertId = String(params.alertId || ('cw-' + Date.now())).trim().slice(0, 80);
  var delayMinutes = Math.max(0, Math.min(240, Math.round(Number(params.delayMinutes || 0))));
  var readyAtISO = String(params.readyAtISO || new Date(Date.now() + delayMinutes * 60000).toISOString());
  var alert = {
    alertId: alertId,
    editor: caller.editor,
    userKey: userKey,
    title: String(params.title || 'ClearWater Dosing Timer').trim().slice(0, 120),
    message: String(params.message || 'Wait complete — safe to add next chemical step.').trim().slice(0, 400),
    priority: Number(params.priority) === 1 ? 1 : 0,
    sound: String(params.sound || 'pushover').trim().slice(0, 40),
    fireAtMs: Date.now() + delayMinutes * 60000,
    readyAtISO: readyAtISO,
  };

  if (delayMinutes === 0) {
    sendPushoverMessage_(apiToken, userKey, alert);
    return {
      ok: true,
      editor: caller.editor,
      role: caller.role,
      mode: 'immediate',
      scheduledForISO: new Date().toISOString(),
      recipient: caller.editor,
    };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var queueRaw = props.getProperty('PENDING_DOSING_ALERTS');
    var queue = [];
    if (queueRaw) {
      try {
        var parsed = JSON.parse(queueRaw);
        if (Array.isArray(parsed)) queue = parsed;
      } catch (e) {}
    }
    queue = queue.filter(function (item) {
      return item && item.alertId !== alertId && Number(item.fireAtMs || 0) > Date.now() - 3600000;
    });
    queue.push(alert);
    props.setProperty('PENDING_DOSING_ALERTS', JSON.stringify(queue));
    ScriptApp.newTrigger('deliverScheduledDosingAlerts_')
      .timeBased()
      .after(Math.max(1, delayMinutes) * 60 * 1000)
      .create();
  } finally {
    lock.releaseLock();
  }

  return {
    ok: true,
    editor: caller.editor,
    role: caller.role,
    mode: 'scheduled',
    scheduledForISO: new Date(alert.fireAtMs).toISOString(),
    recipient: caller.editor,
  };
}

function deliverScheduledDosingAlerts_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var props = PropertiesService.getScriptProperties();
    var apiToken = String(props.getProperty('PUSHOVER_API_TOKEN') || '').trim();
    var raw = props.getProperty('PENDING_DOSING_ALERTS');
    if (!raw || !apiToken) return;
    var queue = JSON.parse(raw);
    if (!Array.isArray(queue) || queue.length === 0) return;

    var now = Date.now();
    var remaining = [];
    for (var i = 0; i < queue.length; i++) {
      var item = queue[i];
      if (!item || !item.userKey) continue;
      if (Number(item.fireAtMs || 0) <= now + 45000) {
        try {
          sendPushoverMessage_(apiToken, item.userKey, item);
        } catch (err) {
          Logger.log('Pushover send failed: ' + err);
        }
      } else {
        remaining.push(item);
      }
    }
    props.setProperty('PENDING_DOSING_ALERTS', JSON.stringify(remaining));

    // Clean up fired one-shot triggers if queue is empty
    if (remaining.length === 0) {
      var triggers = ScriptApp.getProjectTriggers();
      for (var t = 0; t < triggers.length; t++) {
        if (triggers[t].getHandlerFunction() === 'deliverScheduledDosingAlerts_') {
          ScriptApp.deleteTrigger(triggers[t]);
        }
      }
    }
  } finally {
    lock.releaseLock();
  }
}
```

