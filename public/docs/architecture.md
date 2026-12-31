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

The sticky top navigation bar (`#0f172a`) uses a two-row layout: a brand row with **Home** (`sodakdave.com`), the centered **ClearWater Dosing** title, and the **User Avatar Menu** (`Sign In / Sign Out`, `Refresh Data`, `Print View`, and Admin-only `Tools & Simulator`), followed by three locked-width navigation buttons centered cleanly across mobile and desktop:

| Navigation Control | View ID | Purpose |
| --- | --- | --- |
| Dosing Report | `view-report` | Renders sanitized live or Sandbox report HTML with the high-contrast **Before Adding Chemicals: Set Pool to Cleaning Mode** banner, ordered dosing cards (with fixed-width `Instructions` and `Mark Complete` buttons + inline **Why this matters** `i` icons), color-coded inter-step **Wait** cards (with **Why this matters** `i` icons), the **Skim with Net & Brush Pool** card (placed during the Step 1 → Step 2 wait window when multiple doses exist, or as Final Step for a single dose), collapsible chemistry range `i` toggles, `Show Paused` legend button (via React `createPortal`), and `Mark All Complete` |
| Utilities ▾ → Upload ↗ | External link | Opens the Google Form screenshot submission flow in a new tab |
| Utilities ▾ → Charts | `view-charts` | Native interactive SVG time-series charts (`ChartsSection`) with 30D–365D/All windows and Winter/Summer FC bands |
| Utilities ▾ → Maintenance | `view-maintenance` | Seasonal pool & equipment maintenance checklist (`SeasonalMaintenanceSection`) with mandatory hardware rules and per-year completion tracking |
| Utilities ▾ → Equipment | `view-equipment` | Installed equipment roster (`EquipmentRosterSection`) with warranty dates and replacement history logging |
| Utilities ▾ → WaterGuru Log | `view-sheet` | Native read-only WaterGuru Cloud log table (`LoggerSheetSection`) with `Dosed` badges, Admin row hiding/unhiding, and a link to the full Google Sheet |
| Utilities ▾ → Reorder Consumables | `view-reorder` | Native grouped supply links (`QuickReorderSection`) with Admin Edit Mode and drag-and-drop reordering |
| Utilities ▾ → Pool Comparison | `view-comparison` | 3-way Las Vegas comparison (Backyard Pool vs. Standard DIY Pool vs. Weekly Las Vegas Pool Service) |
| Help | `view-help` | Searchable Help & Reference guide, chemistry target table, sign-in/editing steps, FAQ, and Design Docs reader |
| User Avatar Menu → Tools & Simulator | `view-test` | Admin-only **WaterGuru Dosing Report Simulator (Dry-Run)** and collapsible Apps Script diagnostic function runner (`TestPageSection`, `ReportSimulatorCard`) |

## 4. Native Zero-Iframe Architecture & Key Modules

All portal views run as native React components consuming live JSON from Apps Script:

- **Dosing Report Pipeline (`src/utils/sanitize.ts` & `src/utils/dosingWait.ts`):** Every live and simulated report passes through `sanitizeReportHtml` → `stripChemistryRangesSection` → `tagInactiveCardBars`. The pipeline scales legacy `13,000 gal` doses to `13,440 gal`, upgrades dosing cards with fixed-width `Instructions` + `Mark Complete` controls, injects the **Cleaning Mode** pre-dosing card, inserts inter-step **Wait** cards (30 min standard, 4-hour anti-clouding, 30 min mandatory acid/chlorine), places the **Skim & Brush** card during the first wait window (or below Step 1 for single-dose plans), and attaches inline **Why this matters** `i` toggles to every card.
- **WaterGuru Dosing Report Simulator (`src/components/ReportSimulatorCard.tsx` & `src/utils/simulatedReportHtml.ts`):** Dry-run simulator inside **Tools & Simulator** with **Set All Values** preset dropdown (**Low** default, **Normal**, **High**), **Season** (`Auto` / `Winter` / `Summer`), **Suspicious Data** (`Auto` / `On` / `Off`), **Cold-Water Safeguard** (`Auto` / `On` / `Off`)—each with an inline `i` explanation—plus header **Test Mode** toggle, **Reset Targets**, **Send Dosing Email** (`SandboxEmailModal`), **Send to Dosing Page**, and live inline **Preview Here** toggle.
- **Diagnostic Terminal & Collapsible Groups (`src/components/TestPageSection.tsx`):** Output terminal stays hidden by default behind a **Show Terminal / Hide Terminal** toggle and expands dynamically to fit output; diagnostic function cards are organized into collapsible section accordions with Admin **Edit Cards** mode.
- **Charts, Log, Maintenance, Equipment & Reorder:** Native components (`ChartsSection`, `LoggerSheetSection`, `SeasonalMaintenanceSection`, `EquipmentRosterSection`, `QuickReorderSection`) backed by Google Sheets tabs via Apps Script JSON actions.

## 5. Accessibility & Outdoor Sunlight Design

Because ClearWater Dosing is primarily used outdoors in bright Las Vegas sunlight by users with green color deficiency:

- High-contrast solid fills with crisp white text are used for critical cues: solid deep blue (`#0369a1`) for the **Cleaning Mode** banner and primary dose pills, solid red (`#dc2626` / `#b91c1c`) with white text for **4-hour** and **30 min Mandatory** wait banners, and high-contrast light sky blue for standard 30-minute wait banners.
- Meaning is never conveyed by green/red or green/amber hues alone—every card pairs strong lightness contrast with explicit badges, icons, and text labels.
- Mobile layouts keep primary controls (`Dosing Report` / `Utilities ▾` / `Help` nav tabs and card `Instructions` / `Mark Complete` buttons) at locked, touch-friendly non-wrapping sizes and prevent dose amounts or inline info icons from wrapping awkwardly on narrow screens.

## 6. Authentication, Edit Mode & Security Controls

- **Named Accounts & Roles (`src/components/PortalModals.tsx`):** **Dave** (`admin`), **Tim** (`admin`), and **Paul** (`dosing`) each create a personal password on first sign-in (stored as a per-user salted SHA-256 hash in Apps Script `ScriptProperties`). Optional **Stay signed in on this device (30 days)** stores only a random, server-issued revocable token in a `SameSite=Strict; Secure` cookie (cleared immediately via `revokeSession` on **Sign Out**).
- **Edit Mode Pattern (Quick Reorder & Diagnostic Cards):** Single body class toggles (`body.cw-reorder-editing`, `body.cw-test-editing`), automatic exit on tab switch, custom promise-based modals (no `window.alert`/`prompt`/`confirm`), and optimistic drag-and-drop / arrow reordering with rollback on failure.
- **HTML & URL Sanitization (`src/utils/sanitize.ts`):** All backend report HTML is sanitized via DOMPurify (forbidding `script`, `iframe`, `object`, `embed`, `form`), and all external links are restricted strictly to `http:` or `https:` via `toSafeHttpUrl`.
