# ClearWater Dosing — System Architecture & Frontend Design

## 1. Overview

ClearWater Dosing is a static-first React + TypeScript Single Page Application (SPA) built with Vite and deployed to its canonical GitHub Pages home at `https://sodakdave-cloud.github.io/ClearWater-Dosing-App/`, linked directly from the parent hub at `https://sodakdave.com/#projects` (`sodakdave.com/ClearWater-Dosing/` remains only as a legacy route). It pairs with a Google Apps Script (GAS) Web App backend that aggregates WaterGuru Cloud chemistry readings, computes dosing recommendations for a 13,440-gallon backyard pool, serves historical chart data, and executes owner-restricted diagnostics.

## 2. High-Level Architecture

- **Frontend (Static SPA):** React 19, TypeScript, Vite, Tailwind CSS v4 (`src/index.css`). Runs 100% client-side with zero embedded iframes and zero runtime Node.js server requirements in production.
- **Backend (Google Apps Script):** Serves live JSON payloads (`?format=json&env=staging`) and authenticated JSON actions (`?action=...`) via `ContentService`.
- **External Integrations:**
  - WaterGuru Cloud API (polled by Apps Script triggers and logged to Google Sheets).
  - Google Form screenshot upload (`Upload Screenshot ↗`) for Leslie's Water Analysis or manual OCR processing.
  - Gmail / SMS alerting (with Test Mode routing guard).

## 3. Navigation & View Structure

The sticky top navigation bar (`#0f172a`) provides single-click switching across all portal views without full page reloads:

| Navigation Control | View ID | Purpose |
| --- | --- | --- |
| Latest Report | `view-report` | Renders sanitized report HTML with highlighted dosing callouts, collapsible `Instructions` and `i` (More info) toggles, `Show Paused` legend button (via React `createPortal`), active/inactive Season cards, and bottom footer with filename/timestamp + `Refresh Data` |
| Charts | `view-charts` | Native interactive SVG time-series charts (`ChartsSection`) with 30D–365D/All windows and FC seasonal bands |
| Reports & Reference ▾ | `view-comparison`, `view-equipment`, `view-sheet`, `view-reorder` | Dropdown grouping 3-way Pool Care Comparison (Your Setup vs. Standard DIY Pool vs. Las Vegas Pool Service), Equipment Schedule, native read-only Logger Sheet, and Quick Reorder |
| Upload Screenshot ↗ | External link | Opens the Google Form screenshot submission flow in a new tab |
| Test Page | `view-test` | Native owner-locked Test & Diagnostics Runner (`TestPageSection`) with Test Mode toggle and editable test cards |
| Help | `view-help` | Searchable help guide, chemistry reference table, troubleshooting FAQ, and Design Docs reader |

## 4. Native Zero-Iframe Architecture

Earlier iterations embedded Google Apps Script HTML pages (`?page=charts`, `?page=sheet`, `?page=test`) in iframes. Because Apps Script injects a variable-height warning banner plus its own duplicate `.cw-topbar` navigation header, all portal views were refactored to native React components:

- **Charts (`src/components/ChartsSection.tsx`):** Consumes `data.chartRows` (`points` and `targets`) directly from `?format=json` and renders 8 responsive SVG charts with shaded target bands, reference lines, and hover/tap inspection readouts.
- **Logger Sheet (`src/components/LoggerSheetSection.tsx`):** Renders `data.chartRows.points` sorted newest first in a sticky-header table with status badges (`OK`, `Low Flow`, `Suspicious`) and an optional link to the full Google Sheet.
- **Quick Reorder (`src/components/QuickReorderSection.tsx`):** Native grouped card list synced via `getReorderLinks` / `saveReorderLinks`.
- **Test Page (`src/components/TestPageSection.tsx`):** Native lock screen, Test Mode bar, output log console, and editable diagnostic card grid executing via `action=runTest`.

## 5. Edit Mode Pattern (Quick Reorder & Test Cards)

Both **Quick Reorder Links** and **Test Page Cards** implement the same Edit Mode architecture:

1. **Single Body Class Toggle:** `body.cw-reorder-editing` and `body.cw-test-editing` reveal `.cw-edit-only` / `.cw-test-edit-only` controls (`+ Add New`, `Edit`, `Delete`, `↑`, `↓`) and switch cards to `cursor: grab`.
2. **Auto-Exit on Navigation:** Switching tabs automatically exits edit mode, clears open forms, and removes the body class.
3. **Custom Promise-Based Modals (`src/components/PortalModals.tsx`):** `#passcode-modal` and `#confirm-modal` replace browser `prompt`/`confirm` dialogs with accessible modals supporting Escape and backdrop dismissal.
4. **Optimistic Reordering with Rollback:** Drag-and-drop (top/bottom half drop detection) and accessible `↑`/`↓` buttons reorder immediately in the UI and roll back automatically if the backend returns an error.

## 6. Security & Sanitization Controls

- **Passcode Storage:** Verified passcodes are held strictly in React component memory (`useRef`) for the active tab session—never written to `localStorage` or `sessionStorage`—and cleared immediately on lock or authorization errors.
- **HTML Sanitization (`src/utils/sanitize.ts`):** All backend report HTML is sanitized through DOMPurify (forbidding `script`, `iframe`, `object`, `embed`, `form`) before rendering.
- **URL Validation (`toSafeHttpUrl`):** All dynamic external links (`uploadFormUrl`, `sheetUrl`, Quick Reorder URLs) are parsed and restricted strictly to `http:` or `https:` protocols before saving or rendering.
