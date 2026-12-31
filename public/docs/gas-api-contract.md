# ClearWater Dosing — Google Apps Script API Contract

## 1. Base Endpoint

All frontend reads and authenticated actions target the staging Google Apps Script Web App deployment:

```
https://script.google.com/macros/s/AKfycbx3csKZQwhAd0Wjs90Q0737oQS4B5aDSdXO2D1KIABdGb1HJC-wO-i2v9gJ4AqnxB5U/exec
```

All requests use `GET` with query parameters (`env=staging`, `redirect: "follow"`, `cache: "no-store"`), returning JSON via `ContentService.MimeType.JSON`.

## 2. Public Read Endpoint

### Portal Data Feed (`?format=json&env=staging`)

Returns the complete initial payload for the portal in a single request:

```json
{
  "ok": true,
  "portalData": {
    "poolName": "Backyard Pool",
    "volumeGallons": "13,440",
    "testMode": false,
    "latestReportName": "Latest Report",
    "latestReportDate": "Dec 28, 2026 · 10:29 AM",
    "latestReportHtml": "<div>...</div>",
    "sheetUrl": "https://docs.google.com/spreadsheets/d/...",
    "uploadFormUrl": "https://docs.google.com/forms/d/e/..."
  },
  "chartRows": {
    "hasSheet": true,
    "windowDays": 365,
    "points": [
      {
        "ts": 1798482564000,
        "label": "Dec 28, 2026 · 10:29 AM",
        "shortDate": "Dec 28",
        "season": "Winter",
        "fc": 1.8,
        "ph": 8.0,
        "ta": 105,
        "carbAlk": 87,
        "ch": 311,
        "cya": 42,
        "tempF": 43,
        "lsi": 0.11,
        "flow": 12,
        "lowFlow": false,
        "suspicious": false
      }
    ],
    "targets": {
      "fcWinterMin": 1,
      "fcWinterMax": 3,
      "fcSummerMin": 2.5,
      "fcSummerMax": 4.5,
      "phMin": 7.2,
      "phIdeal": 7.5,
      "phMax": 7.7,
      "taMin": 70,
      "taIdeal": 80,
      "taMax": 100,
      "chMin": 240,
      "chIdeal": 270,
      "chMax": 300,
      "cyaMin": 30,
      "cyaIdeal": 40,
      "cyaMax": 50
    }
  },
  "reorderLinks": [
    {
      "category": "WaterGuru Cassettes",
      "label": "WaterGuru Cassette C5+ (3-Pack — Direct)",
      "url": "https://waterguru.com/..."
    }
  ]
}
```

## 3. Action Endpoints (`?action=...&env=staging`)

| Action | Auth Required | Parameters | Response |
| --- | --- | --- | --- |
| `authCheck` | Named Passcode | `passcode` | `{ "ok": true, "editor": "Dave" \| "Tim" }` or `{ "ok": false, "error": "Unauthorized: ..." }` |
| `verifyTestPageAccess` | Named Passcode | `passcode` | `{ "ok": true, "editor": "Dave" \| "Tim" }` or `{ "ok": false, "error": "Unauthorized: ..." }` |
| `runTest` | Named Passcode | `functionName`, `passcode` | `{ "ok": true, "result": ..., "completedAt": "...", "testMode": false }` |
| `getReorderLinks` | Public | none | `{ "ok": true, "links": [ { "category", "label", "url" } ] }` |
| `saveReorderLinks` | Named Passcode | `links` (JSON array string), `passcode` | `{ "ok": true, "links": [ ... ] }` |
| `markDoseComplete` | Named Passcode | `reportTimestamp`, `steps` (JSON array of `{ stepNumber, chemical, amount, completedAtISO }`), `passcode` | `{ "ok": true, "editor": "Dave" \| "Tim", "completions": [ ... ] }` |
| `getTestCards` (optional) | Public | none | `{ "ok": true, "cards": [ { "id", "section", "fn", "desc" } ] }` |
| `saveTestCards` (optional) | Named Passcode | `cards` (JSON array string), `passcode` | `{ "ok": true, "cards": [ ... ] }` |

### `Dosing_Completions` Sheet Schema (`markDoseComplete`)

- **Sheet Tab:** `Dosing_Completions`
- **Columns:** `Report_Timestamp` | `Step_Number` | `Chemical_Name` | `Dose_Amount` | `Completed_At_ISO` (explicit offset, e.g. `2026-12-30T19:00:00-08:00`) | `Completed_By` (`"Dave"` or `"Tim"`) | `Logged_At_ISO`
- **Upsert & Undo:** Acquires `LockService.getScriptLock()`, resolves the named editor from `EDITOR_PASSCODES`, upserts matching `(Report_Timestamp, Step_Number)` rows when `completedAtISO` is non-empty, deletes matching rows when `completedAtISO` is `null` or empty (Undo), and returns `{ "ok": true, "editor": "Dave", "completions": [...] }`.
- **Read Payload:** Include `completions: getDoseCompletions_()` at the top level of `?format=json&env=staging` so page reloads immediately reflect completed step cards, Mixing-Window Guard banners, and WaterGuru Cloud Log `Dosed` badges.

## 4. Named Passcode Authentication (`EDITOR_PASSCODES`) & `Code.gs` Reference

- **Script Property:** Store a JSON map in Apps Script **Project Settings → Script Properties** under **`EDITOR_PASSCODES`**, e.g.:
  `{"CODE_1": "Dave", "CODE_2": "Tim"}`
- **Server-Side Verification:** Every write action (`markDoseComplete`, `saveReorderLinks`, `runTest`, `saveTestCards`) and `authCheck` validates the submitted `passcode` against `EDITOR_PASSCODES` on the server and rejects unmatched passcodes with `{ "ok": false, "error": "Unauthorized: Invalid passcode." }`.
- **Tab Session & Keychain:** The frontend stores `{ passcode, editor }` in tab-scoped `sessionStorage` (persisting across page reloads and tab switches until the browser tab/window closes or the user clicks `Lock (Dave)` / `Lock (Tim)` in the header) and uses a semantic `<form autocomplete="on">` for Safari / iOS iCloud Keychain + Touch ID / Face ID autofill.
- **Auth Failure Detection:** Whenever an error matches `/unauthorized|passcode|invalid password|forbidden/i`, the frontend clears `sessionStorage` and prompts the user to re-authenticate.

### Reference `Code.gs` Handlers

```javascript
function resolveEditorFromPasscode_(passcode) {
  var code = String(passcode || '').trim();
  if (!code) return null;
  var rawMap = PropertiesService.getScriptProperties().getProperty('EDITOR_PASSCODES');
  if (rawMap) {
    try {
      var parsed = JSON.parse(rawMap);
      if (parsed && typeof parsed === 'object' && Object.prototype.hasOwnProperty.call(parsed, code)) {
        var name = String(parsed[code] || '').trim();
        return name || 'Editor';
      }
    } catch (e) {}
  }
  return null;
}

function getOrCreateDosingCompletionsSheet_() {
  var ss = getWaterGuruSpreadsheet_(); // your existing logger spreadsheet helper
  var sheet = ss.getSheetByName('Dosing_Completions');
  if (!sheet) {
    sheet = ss.insertSheet('Dosing_Completions');
    sheet.appendRow([
      'Report_Timestamp',
      'Step_Number',
      'Chemical_Name',
      'Dose_Amount',
      'Completed_At_ISO',
      'Completed_By',
      'Logged_At_ISO',
    ]);
  }
  return sheet;
}

function getDoseCompletions_() {
  var ss = getWaterGuruSpreadsheet_();
  var sheet = ss.getSheetByName('Dosing_Completions');
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  return values
    .map(function (r) {
      return {
        reportTimestamp: String(r[0] || '').trim(),
        stepNumber: Number(r[1]),
        chemical: String(r[2] || '').trim(),
        amount: String(r[3] || '').trim(),
        completedAtISO: String(r[4] || '').trim(),
        completedBy: String(r[5] || '').trim(),
        loggedAtISO: String(r[6] || '').trim(),
      };
    })
    .filter(function (c) {
      return c.reportTimestamp && c.stepNumber > 0 && c.completedAtISO;
    });
}

function handleMarkDoseComplete_(params) {
  var editor = resolveEditorFromPasscode_(params.passcode);
  if (!editor) {
    return { ok: false, error: 'Unauthorized: Invalid passcode.' };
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
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues()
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
          editor,
          loggedAtISO,
        ];
        if (idx !== -1) existing[idx] = nextRow;
        else existing.push(nextRow);
      }
    });

    if (sheet.getLastRow() >= 2) {
      sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).clearContent();
    }
    if (existing.length > 0) {
      sheet.getRange(2, 1, existing.length, 7).setValues(existing);
    }
    return { ok: true, editor: editor, completions: getDoseCompletions_() };
  } finally {
    lock.releaseLock();
  }
}
```
