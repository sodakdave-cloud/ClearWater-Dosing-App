# ClearWater Dosing — Build & Deployment Guide

## 1. Repository & Hosting Topology

- **Parent Hub:** `https://sodakdave.com` (`sodakdave-cloud/Sodakdave-site`, GitHub Pages)
- **Frontend Repository:** `ClearWater-Dosing-App` (Vite + React + TypeScript)
- **Canonical Production URL:** `https://sodakdave-cloud.github.io/ClearWater-Dosing-App/` (linked directly from `https://sodakdave.com/#projects`; `sodakdave.com/ClearWater-Dosing/` remains only as a legacy route)
- **Backend Service:** Google Apps Script Web App (`script.google.com/macros/s/.../exec`)

## 2. Vite Subfolder Base Path

Because GitHub Pages serves secondary repositories under a subfolder matching the repository name, `vite.config.ts` sets the build base path conditionally:

```ts
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/ClearWater-Dosing-App/' : '/',
}));
```

- During local/AI Studio preview (`dev`), assets resolve from `/`.
- During production build (`npm run build`), JavaScript, CSS, and static `/public/docs/*.md` assets resolve from `/ClearWater-Dosing-App/`.

## 3. Automatic Versioning, Build Metadata & GitHub Actions

ClearWater Dosing tracks release versions and deployment metadata automatically across both local builds and GitHub Actions:

- **Version Source (`public/version.json`):** Stores `version`, sequential `buildNumber`, `updatedAt`, and `builtAt` (Pacific timestamp). Served statically and loaded with `cache: 'no-store'` on page load.
- **Version Bump Script (`scripts/bump-version.mjs`):** Run `npm run version:patch`, `npm run version:minor`, `npm run version:major`, or `npm run version:date` to bump `public/version.json` (and increment `buildNumber`), sync `package.json`, and update `FALLBACK_APP_VERSION` in `src/utils/appVersion.ts`.
- **Auto-Bump Workflow (`.github/workflows/bump-version.yml`):** Triggers on every push to `main` (skipping `github-actions[bot]`, `chore(release):`, and `[skip ci]` commits to prevent loops), runs `node scripts/bump-version.mjs patch`, commits updated version files as `github-actions[bot]`, and pushes back to `main`.
- **Build Information Footer (`vite.config.ts` & `src/utils/appVersion.ts`):** At build/serve time, Vite injects `__APP_VERSION__`, `__APP_BUILD_NUMBER__` (from `GITHUB_RUN_NUMBER`, `version.json`, or git commit count), `__APP_BUILT_AT__` (formatted Pacific Time), `__APP_COMMIT__` (`GITHUB_SHA` / git short SHA / `Local / Uncommitted`), `__APP_BRANCH__`, and `__APP_ENVIRONMENT__`. These display in the footer's **Build Information** card, with numeric version precedence ensuring newly pushed GitHub releases always override older cached versions.
- **Admin Manage Version:** Signed-in Admins can also manage the active version from **User Avatar Menu → Manage Version** after re-confirming their Admin login password (`AdminPasswordConfirmModal` → `ManageVersionModal`).

## 4. GitHub Pages CI/CD Workflow

`.github/workflows/static.yml` runs on every push to `main`:

1. Checks out the repository and sets up Node.js.
2. Runs `npm install` and `npm run build` to produce the static `./dist` bundle.
3. Uploads `./dist` via `actions/upload-pages-artifact` and publishes with `actions/deploy-pages`.

Verify under **GitHub Repository → Settings → Pages → Build and deployment** that **Source** is set to **GitHub Actions**.

## 5. Google Apps Script Backend Deployments

Frontend-only changes pushed to GitHub never require touching Google Apps Script. Whenever backend `.gs` code is edited in Apps Script:

1. Save changes in the Apps Script editor.
2. Open **Deploy → Manage deployments**.
3. Click the **Edit (pencil)** icon on the active deployment (do not create a brand-new deployment URL, or the frontend ID will no longer match).
4. Select **Version: New version** and click **Deploy**.

## 6. User Accounts & Password Management

- Named accounts (**Dave** `admin`, **Tim** `admin`, **Paul** `dosing`) are stored as per-user salted SHA-256 hashes in **Google Apps Script → Project Settings → Script Properties** (`EDITOR_ACCOUNTS`), with optional 30-day revocable device sessions in `EDITOR_SESSIONS`.
- First-time users create their own password directly from the **Sign In** dialog (optionally gated by `FIRST_SIGNIN_CODE` in Script Properties).
- To reset a forgotten password, run `resetUserPassword('Paul')` (or `'Tim'` / `'Dave'`) in the Apps Script editor; the user can then set a fresh password on next sign-in without re-deploying the frontend.

## 7. Verification Checklist Before Release

1. Run `npm run lint` (`tsc --noEmit`) and `npm run build` to confirm zero TypeScript or Vite bundling errors.
2. Verify **Dosing Report** loads live chemistry readings scaled to `13,440 gal`, displays the right-justified title line, the **Pump Speed & Skimmer Flow** card above **Free Chlorine** (with estimated RPM and auto-adjusted WaterGuru min/max targets), the inline **Start Adding Chemicals** button on the **Cleaning Mode** card, inter-step **Wait** cards, **Skim & Brush** guidance, and `i` toggles cleanly on desktop and mobile.
3. Verify **Utilities → Charts**, **WaterGuru Log** (`7 Days` / `30 Days` / `YTD` / `All Time` filters), **Dosing Log**, **Lookup Old Reports** (including Admin **Edit Report** card), **Maintenance**, **Equipment**, **Reorder Consumables**, and **Pool Comparison** render natively with zero iframes or horizontal overflow.
4. Sign in via the top-right **User Avatar Menu**, verify **Manage Version** password confirmation and modal, and open **Tools & Simulator** to verify the dry-run simulator (including 1-year missing-day Sandbox sample generation) and collapsible Apps Script diagnostic cards.
5. Confirm the footer **Build Information** card shows accurate Version, Build, Built timestamp, Commit, Branch, and Environment metadata, then push to GitHub and verify the GitHub Actions workflows complete cleanly.
