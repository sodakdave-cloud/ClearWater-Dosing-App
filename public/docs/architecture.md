# ClearWater Dosing — System Architecture & Frontend Design

## 1. Overview

ClearWater Dosing is a static-first React + TypeScript Single Page Application (SPA) built with Vite and deployed to its canonical GitHub Pages home at `https://sodakdave-cloud.github.io/ClearWater-Dosing-App/`, linked directly from the parent hub at `https://sodakdave.com/#projects` (`sodakdave.com/ClearWater-Dosing/` remains only as a legacy route). It pairs with a Google Apps Script (GAS) Web App backend that aggregates WaterGuru Cloud chemistry readings, computes dosing recommendations for a 13,440-gallon backyard pool, tracks dosing/maintenance/equipment completions, serves historical chart data, and executes admin-restricted diagnostics.

## 2. High-Level Architecture

- **Frontend (Static SPA):** React 19, TypeScript, Vite, Tailwind CSS v4 (`src/index.css`). Runs 100% client-side with zero embedded iframes and zero runtime Node.js server requirements in production.
- **Backend (Google Apps Script):** Serves live JSON payloads (`?format=json&env=staging`) and role-gated JSON actions (`?action=...&env=staging`) via `ContentService`.
- **External Integrations:**
  - WaterGuru Cloud API (polled by Apps Script triggers and logged to Google Sheets).
  - Google Form screenshot upload (`Upload ↗` under **Utilities**) for Leslie's Water Analysis or manual OCR processing.
  - Gmail / SMS alerting (with Test Mode routing guard and Admin Sandbox email preview/send).

## 3. Navigation & View Structure

The sticky top navigation bar (`#0f172a`) uses a two-row layout: a brand row with **Home** (`sodakdave.com`), the centered **ClearWater Dosing** title, and the **User Avatar Menu** (`Refresh Data`, `Print View`, Admin-only `Tools & Simulator`, Admin-only `Manage Version` with current version badge, Admin role emulation `View as Non-Admin` / `View as Guest` / `Return to Admin View`, and `Sign In / Sign Out`), followed by three locked-width navigation buttons centered cleanly across mobile and desktop:

| Navigation Control | View ID | Purpose |
| --- | --- | --- |
| Dosing Report | `view-report` | Renders sanitized live or Sandbox report HTML with a right-justified title line, **Pump Speed & Skimmer Flow** card directly above Free Chlorine in Chemistry Ranges & Live Readings (with auto-adjusting WaterGuru accurate min/max flow targets and estimated RPM), **Before Adding Chemicals: Set Pool to Cleaning Mode** card with an inline **Start Adding Chemicals** toggle button, ordered dosing cards (with fixed-width `Instructions` and `Mark Complete` buttons + inline **Why this matters** `i` icons), color-coded inter-step **Wait** cards (with **Wait 30 min** circulation guidance and live wait countdown timers), the **Skim with Net & Brush Pool** card (with leaf-net skimming and brushing guidance), collapsible chemistry range `i` toggles, `Show Details` legend button (via React `createPortal`), and `Mark All Complete` |
| Utilities ▾ → Charts | `view-charts` | Native interactive SVG time-series charts (`ChartsSection`) with 30D–365D/All windows, `◆ Show Doses` overlays, and Winter/Summer FC bands |
| Utilities ▾ → WaterGuru Log | `view-sheet` (readings) | Native WaterGuru Cloud readings log (`LoggerSheetSection`) with **7 Days / 30 Days / YTD / All Time** time filters, `Dosed` / `Pre-Mix` / `Suspicious` / `Low Flow` badges, Admin row hiding/unhiding (hidden rows are excluded from Charts and auto-adjusted Flow Targets), and a direct jump to Lookup Old Reports |
| Utilities ▾ → Dosing Log | `view-sheet` (dosing) | Dedicated Dosing History & Analytics view (`LoggerSheetSection`) showing 30D / YTD / All-Time chemical usage totals, estimated spend, Dose Effectiveness, rolling Daily Chlorine Demand alerts, and chronological dosing completions (without Reorder Consumables clutter) |
| Utilities ▾ → Lookup Old Reports | `view-history` | Historical report browser reconstructing full Dosing Reports from any saved WaterGuru reading, with an Admin **Edit Report** card (helper note tucked under an `i` icon) for adjusting readings, season mode, admin notes, and completed dosing steps |
| Utilities ▾ → Maintenance | `view-maintenance` | Seasonal pool & equipment maintenance checklist (`SeasonalMaintenanceSection`) with mandatory hardware rules, per-year completion tracking, reminders, and YouTube tutorials |
| Utilities ▾ → Equipment | `view-equipment` | Installed equipment roster (`EquipmentRosterSection`) with warranty dates and replacement history logging |
| Utilities ▾ → Reorder Consumables | `view-reorder` | Native grouped supply links (`QuickReorderSection`) with Admin Edit Mode and drag-and-drop reordering |
| Utilities ▾ → Pool Comparison | `view-comparison` | 3-way Las Vegas comparison (Backyard Pool vs. Standard DIY Pool vs. Weekly Las Vegas Pool Service) with actual logged chemical spend |
| Utilities ▾ → Upload ↗ | External link | Opens the Google Form screenshot submission flow in a new tab |
| Help | `view-help` | Searchable Help & Reference guide, Pool Chemistry 101 + Quick Dose Estimator, chemistry target table, sign-in/editing steps, FAQ, and Design Docs reader |
| User Avatar Menu → Tools & Simulator | `view-test` | Admin-only **WaterGuru Dosing Report Simulator (Dry-Run)** and collapsible Apps Script diagnostic function runner (`TestPageSection`, `ReportSimulatorCard`) |

## 4. Native Zero-Iframe Architecture & Key Modules

All portal views run as native React components consuming live JSON from Apps Script:

- **Dosing Report Pipeline (`src/utils/sanitize.ts`, `src/utils/pumpSpeed.ts`, & `src/utils/dosingWait.ts`):** Every live, sandbox, simulated, and historical report passes through `sanitizeReportHtml` → `stripChemistryRangesSection` → `tagInactiveCardBars`. The pipeline right-justifies the report title line, scales legacy `13,000 gal` doses to `13,440 gal`, injects the **Pump Speed & Skimmer Flow** range card directly above **Free Chlorine** (with live pump speed mode, subtle estimated RPM, Skimmer Flow, and auto-adjusted WaterGuru accurate flow targets that ignore hidden/low-flow/suspicious log tests), places the **Start Adding Chemicals** button inline on the Cleaning Mode card header, upgrades dosing cards with fixed-width `Instructions` + `Mark Complete` controls, inserts inter-step **Wait** cards (scoping the pH/chlorine high-speed circulation text specifically to **Wait 30 min** cards) with live countdown timers, adds the **Skim & Brush** leaf-net/brushing guidance before "Why this matters", and attaches inline `i` toggles and Admin edit pencils.
- **WaterGuru Dosing Report Simulator & Sandbox Mode (`src/components/ReportSimulatorCard.tsx`, `src/utils/simulatedReportHtml.ts`, & `src/utils/sandboxSampleData.ts`):** Dry-run simulator inside **Tools & Simulator** with **Set All Values** presets (**Low** default, **Normal**, **High**), **Season**, **Suspicious Data**, and **Cold-Water Safeguard** dropdowns, header **Test Mode** toggle, **Reset Targets**, **Send Dosing Email** (`SandboxEmailModal`), **Send to Dosing Page**, and live inline **Preview Here**. Entering Sandbox mode automatically fills in missing days over the trailing 365 days with realistic in-memory sample readings (never persisted to Google Sheets) so Charts, Logs, Lookup Old Reports, and Flow Target calibration can be tested across a full year.
- **Diagnostic Terminal & Collapsible Groups (`src/components/TestPageSection.tsx`):** Output terminal stays hidden by default behind a **Show Terminal / Hide Terminal** toggle and expands dynamically to fit output; diagnostic function cards are organized into collapsible section accordions with Admin **Edit Cards** mode.
- **Versioning & Build Information Footer (`src/utils/appVersion.ts`, `vite.config.ts`, `scripts/bump-version.mjs`):** The footer renders a structured **Build Information** card showing **Version**, **Build (`#N`)**, **Built** (Pacific timestamp), **Commit**, **Branch**, and **Environment**. Versions resolve numerically across `public/version.json` (`cache: 'no-store'`), build-time constants, `localStorage`, and backend `contentOverrides['app-version:current']` so newer GitHub pushes always override stale cached versions. Admins can also update the active version from **User Avatar Menu → Manage Version** after re-confirming their Admin login password.
- **Charts, Log, Maintenance, Equipment & Reorder:** Native components (`ChartsSection`, `LoggerSheetSection`, `SeasonalMaintenanceSection`, `EquipmentRosterSection`, `QuickReorderSection`) backed by Google Sheets tabs via Apps Script JSON actions.

## 5. Accessibility & Outdoor Sunlight Design

Because ClearWater Dosing is primarily used outdoors in bright Las Vegas sunlight by users with green color deficiency:

- High-contrast solid fills with crisp white text are used for critical cues: solid deep blue (`#0369a1`) for the **Cleaning Mode** banner and primary dose pills, solid red (`#dc2626` / `#b91c1c`) with white text for **4-hour** and **30 min Mandatory** wait banners, and high-contrast light sky blue for standard 30-minute wait banners.
- Chemistry and Flow range bars use the color-blind-safe ocean blue (`#0284c7`), amber (`#f59e0b`), crimson (`#dc2626`), and dark slate (`#0f172a`) marker palette paired with explicit status symbols (`✓`, `!`, `▲`, `▼`) and text labels.
- Mobile layouts keep primary controls (`Dosing Report` / `Utilities ▾` / `Help` nav tabs and card `Instructions` / `Mark Complete` buttons) at locked, touch-friendly non-wrapping sizes and allow inline buttons (such as **Start Adding Chemicals**) and secondary metadata (such as estimated RPM) to wrap cleanly on narrow screens.

## 6. Authentication, Edit Mode & Security Controls

- **Named Accounts & Roles (`src/components/PortalModals.tsx`):** **Dave** (`admin`), **Tim** (`admin`), and **Paul** (`dosing`) each create a personal password on first sign-in (stored as a per-user salted SHA-256 hash in Apps Script `ScriptProperties`). Optional **Stay signed in on this device (30 days)** stores only a random, server-issued revocable token in a `SameSite=Strict; Secure` cookie (cleared immediately via `revokeSession` on **Sign Out**).
- **Second-Password Guard for Manage Version:** Opening **User Avatar Menu → Manage Version** requires the signed-in Admin to re-enter their login password every time via a custom `AdminPasswordConfirmModal` verified directly against Apps Script (`authCheck` + Admin role check); unlock state is kept strictly in memory and cleared immediately when the modal closes.
- **Edit Mode Pattern (Quick Reorder & Diagnostic Cards):** Single body class toggles (`body.cw-reorder-editing`, `body.cw-test-editing`), automatic exit on tab switch, custom promise-based modals (no `window.alert`/`prompt`/`confirm`), and optimistic drag-and-drop / arrow reordering with rollback on failure.
- **HTML & URL Sanitization (`src/utils/sanitize.ts`):** All backend report HTML is sanitized via DOMPurify (forbidding `script`, `iframe`, `object`, `embed`, `form`), and all external links are restricted strictly to `http:` or `https:` via `toSafeHttpUrl`.
