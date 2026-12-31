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

## 3. GitHub Pages CI/CD Workflow

`.github/workflows/static.yml` runs on every push to `main`:

1. Checks out the repository and sets up Node.js.
2. Runs `npm install` and `npm run build` to produce the static `./dist` bundle.
3. Uploads `./dist` via `actions/upload-pages-artifact` and publishes with `actions/deploy-pages`.

Verify under **GitHub Repository → Settings → Pages → Build and deployment** that **Source** is set to **GitHub Actions**.

## 4. Google Apps Script Backend Deployments

Frontend-only changes pushed to GitHub never require touching Google Apps Script. Whenever backend `.gs` code is edited in Apps Script:

1. Save changes in the Apps Script editor.
2. Open **Deploy → Manage deployments**.
3. Click the **Edit (pencil)** icon on the active deployment (do not create a brand-new deployment URL, or the frontend ID will no longer match).
4. Select **Version: New version** and click **Deploy**.

## 5. User Accounts & Password Management

- Named accounts (**Dave** `admin`, **Tim** `admin`, **Paul** `dosing`) are stored as per-user salted SHA-256 hashes in **Google Apps Script → Project Settings → Script Properties** (`EDITOR_ACCOUNTS`), with optional 30-day revocable device sessions in `EDITOR_SESSIONS`.
- First-time users create their own password directly from the **Sign In** dialog (optionally gated by `FIRST_SIGNIN_CODE` in Script Properties).
- To reset a forgotten password, run `resetUserPassword('Paul')` (or `'Tim'` / `'Dave'`) in the Apps Script editor; the user can then set a fresh password on next sign-in without re-deploying the frontend.

## 6. Verification Checklist Before Release

1. Run `npm run lint` (`tsc --noEmit`) and `npm run build` to confirm zero TypeScript or Vite bundling errors.
2. Verify **Dosing Report** loads live chemistry readings scaled to `13,440 gal`, displays the **Cleaning Mode** pre-dosing card, inter-step **Wait** cards, **Final Step** Skim & Brush card, and **Why this matters** `i` toggles cleanly on both desktop and mobile.
3. Verify **Utilities → Charts**, **Maintenance**, **Equipment**, **WaterGuru Log**, **Reorder Consumables**, and **Pool Comparison** render natively with zero iframes or horizontal overflow.
4. Sign in via the top-right **User Avatar Menu** and open **Tools & Simulator** to verify the dry-run simulator (`Set All Values`, `Season`, `Suspicious Data`, `Cold-Water Safeguard`, `Test Mode`, `Preview Here`, `Send to Dosing Page`, `Send Dosing Email`) and collapsible Apps Script diagnostic cards.
5. Push changes to GitHub and confirm the GitHub Actions Pages workflow completes with a green checkmark.
