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
| `verifyTestPageAccess` | Passcode | `passcode` | `{ "ok": true }` or `{ "ok": false, "error": "Unauthorized: ..." }` |
| `runTest` | Passcode | `functionName`, `passcode` | `{ "ok": true, "result": ..., "completedAt": "...", "testMode": false }` |
| `getReorderLinks` | Public | none | `{ "ok": true, "links": [ { "category", "label", "url" } ] }` |
| `saveReorderLinks` | Passcode | `links` (JSON array string), `passcode` | `{ "ok": true, "links": [ ... ] }` |
| `getTestCards` (optional) | Public | none | `{ "ok": true, "cards": [ { "id", "section", "fn", "desc" } ] }` |
| `saveTestCards` (optional) | Passcode | `cards` (JSON array string), `passcode` | `{ "ok": true, "cards": [ ... ] }` |

## 4. Authentication & Error Contract

- **Unified Passcode:** Stored in Apps Script **Project Settings → Script Properties** and shared across `verifyTestPageAccess`, `runTest`, `saveReorderLinks`, and optional `saveTestCards`.
- **Auth Failure Detection:** Whenever an error matches `/unauthorized|passcode|invalid password|forbidden/i`, the frontend clears its in-memory passcode and prompts the owner to re-authenticate.
- **Graceful Fallback for Test Cards:** If `getTestCards` or `saveTestCards` returns `Unknown action`, the frontend transparently falls back to browser `localStorage` (`clearwater_test_cards_v1`) so Test Card customization works immediately and upgrades seamlessly to cloud sync once deployed in GAS.
- **Concurrency Safety:** Write handlers in Apps Script should acquire `LockService.getScriptLock()` before mutating persisted properties or sheet data and return the complete updated array so client state never drifts out of sync.
