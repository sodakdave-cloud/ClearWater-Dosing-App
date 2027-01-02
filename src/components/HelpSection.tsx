import { useMemo, useState } from 'react';
import {
  DESIGN_DOCS,
  DesignDocViewer,
  getDesignDocUrl,
  type DesignDocMeta,
} from './DesignDocViewer';

export type HelpTargetTab =
  | 'report'
  | 'history'
  | 'charts'
  | 'comparison'
  | 'equipment'
  | 'maintenance'
  | 'sheet'
  | 'reorder'
  | 'test';

interface HelpSectionProps {
  onNavigateTab: (tab: HelpTargetTab) => void;
}

type HelpCategory =
  | 'all'
  | 'chem101'
  | 'workflow'
  | 'chemistry'
  | 'editing'
  | 'troubleshooting'
  | 'docs';

interface WorkflowGuideItem {
  id: string;
  title: string;
  summary: string;
  actionLabel: string;
  targetTab: HelpTargetTab;
  keywords: string;
}

interface ChemistryRow {
  parameter: string;
  target: string;
  adjustment: string;
  notes: string;
}

interface FaqItem {
  id: string;
  category: Exclude<HelpCategory, 'all' | 'docs'>;
  question: string;
  answer: string;
  actionLabel?: string;
  targetTab?: HelpTargetTab;
}

interface Chem101Concept {
  id: string;
  name: string;
  nickname: string;
  ideal: string;
  plainEnglish: string;
  ifLow: string;
  ifHigh: string;
  keywords: string;
}

interface Chem101MathRow {
  id: string;
  chemical: string;
  ruleOfThumb: string;
  example: string;
  keywords: string;
}

interface Chem101SafetyRule {
  id: string;
  title: string;
  detail: string;
  keywords: string;
}

type QuickCalcChemId = 'chlorine' | 'acid' | 'baking_soda' | 'calcium' | 'cya' | 'boric';

interface QuickCalcOption {
  id: QuickCalcChemId;
  label: string;
  direction: string;
  unitLabel: string;
  defaultDelta: string;
  step: string;
  min: string;
  max: string;
  compute: (delta: number) => { doseText: string; mathLine: string; note?: string };
}

const VOL_FACTOR = 13440 / 10000; // 1.344

const QUICK_CALC_OPTIONS: QuickCalcOption[] = [
  {
    id: 'chlorine',
    label: '12.5% Liquid Chlorine (raises Free Chlorine)',
    direction: 'Raise FC by',
    unitLabel: 'ppm',
    defaultDelta: '1.5',
    step: '0.5',
    min: '0.1',
    max: '10',
    compute: (delta) => {
      const flOz = delta * 10.24 * VOL_FACTOR;
      const cups = flOz / 8;
      return {
        doseText: `${Math.round(flOz)} fl oz (${cups.toFixed(1)} cups)`,
        mathLine: `${delta} ppm × 13.8 fl oz per ppm = ${flOz.toFixed(1)} fl oz`,
        note: 'Best added after sunset in Summer so Las Vegas UV doesn’t burn it off.',
      };
    },
  },
  {
    id: 'acid',
    label: '31.45% Muriatic Acid (lowers pH)',
    direction: 'Lower pH by',
    unitLabel: 'pH units',
    defaultDelta: '0.2',
    step: '0.1',
    min: '0.1',
    max: '1.0',
    compute: (delta) => {
      // Typical 13,440-gal pool with 50 ppm borates & ~80 ppm Carb Alk (~1.15x buffer factor)
      const flOz = delta * 72 * VOL_FACTOR * 1.15;
      const cups = flOz / 8;
      return {
        doseText: `~${Math.round(flOz)} fl oz (${cups.toFixed(1)} cups)`,
        mathLine: `${delta} pH drop × ~111 fl oz per 1.0 pH (with 50 ppm borate buffer) ≈ ${flOz.toFixed(0)} fl oz`,
        note: 'Actual report doses also adjust slightly if your Carbonate Alkalinity is above 80 ppm.',
      };
    },
  },
  {
    id: 'baking_soda',
    label: 'Baking Soda (raises Carbonate Alkalinity)',
    direction: 'Raise Carb Alk by',
    unitLabel: 'ppm',
    defaultDelta: '10',
    step: '5',
    min: '1',
    max: '60',
    compute: (delta) => {
      const lbs = (delta / 10) * 1.5 * VOL_FACTOR;
      const oz = lbs * 16;
      return {
        doseText: `${lbs.toFixed(1)} lb (${Math.round(oz)} oz)`,
        mathLine: `(${delta} ÷ 10) × 2.02 lb per 10 ppm = ${lbs.toFixed(2)} lb`,
        note: 'Wait 4 hours before or after adding Calcium Chloride so the water stays crystal clear.',
      };
    },
  },
  {
    id: 'calcium',
    label: 'Calcium Chloride 77% (raises Calcium Hardness)',
    direction: 'Raise CH by',
    unitLabel: 'ppm',
    defaultDelta: '20',
    step: '10',
    min: '5',
    max: '150',
    compute: (delta) => {
      const lbs = (delta / 10) * 1.25 * VOL_FACTOR;
      const oz = lbs * 16;
      return {
        doseText: `${lbs.toFixed(1)} lb (${Math.round(oz)} oz)`,
        mathLine: `(${delta} ÷ 10) × 1.68 lb per 10 ppm = ${lbs.toFixed(2)} lb`,
        note: 'Always add calcium to a bucket of water (it warms up as it dissolves). Wait 4 hrs from Baking Soda/Soda Ash.',
      };
    },
  },
  {
    id: 'cya',
    label: 'Liquid Stabilizer / CYA (raises sunscreen for chlorine)',
    direction: 'Raise CYA by',
    unitLabel: 'ppm',
    defaultDelta: '10',
    step: '5',
    min: '2',
    max: '40',
    compute: (delta) => {
      const flOz = (delta / 8) * 32 * VOL_FACTOR;
      const cups = flOz / 8;
      return {
        doseText: `${Math.round(flOz)} fl oz (${cups.toFixed(1)} cups)`,
        mathLine: `(${delta} ÷ 8) × 43.0 fl oz per 8 ppm = ${flOz.toFixed(1)} fl oz`,
        note: 'Shake the jug well before pouring. Paused automatically below 65°F due to cold-water sensor drift.',
      };
    },
  },
  {
    id: 'boric',
    label: 'Granular Boric Acid (tops off Borate Buffer)',
    direction: 'Raise Borates by',
    unitLabel: 'ppm',
    defaultDelta: '5',
    step: '1',
    min: '1',
    max: '50',
    compute: (delta) => {
      const lbs = delta * 0.61;
      const cups = delta * 1.8;
      return {
        doseText: `${lbs.toFixed(1)} lb (~${cups.toFixed(1)} cups)`,
        mathLine: `${delta} ppm × 0.61 lb per ppm = ${lbs.toFixed(2)} lb`,
        note: 'Borates do not evaporate—only top off after partial draining or heavy splash-out.',
      };
    },
  },
];

const CHEM101_CONCEPTS: Chem101Concept[] = [
  {
    id: 'c101-fc',
    name: 'Free Chlorine (FC)',
    nickname: 'The Germ & Algae Fighter',
    ideal: 'Winter (<65°F): 1.0–3.0 ppm · Summer: 2.5–4.5 ppm',
    plainEnglish:
      'Active sanitizer that keeps water safe, clear, and algae-free. Because your Jandy JAOPX200 Ozone + UV system destroys most contaminants automatically, this pool stays crystal clear at lower chlorine levels (top off in winter when FC dips to 1.0–1.2 ppm; handle small top-offs after weekly heated spa use in the 5:00–10:00 PM window).',
    ifLow: 'Cloudy water, dull finish, or algae starting on walls and steps.',
    ifHigh: 'Wasted liquid chlorine and stronger chlorine smell for swimmers.',
    keywords: 'free chlorine fc sanitizer germs algae ozone uv winter summer bleach hasachlor spa',
  },
  {
    id: 'c101-ph',
    name: 'pH Balance',
    nickname: 'Water Comfort & Chlorine Strength',
    ideal: 'Ideal: 7.5–7.7 (Acceptable: 7.2–7.7)',
    plainEnglish:
      'Measures how acidic (low) or basic (high) your water is on a 0–14 scale. Keeping pH right around 7.5–7.6 makes water comfortable on eyes and skin, keeps chlorine working at peak strength, and protects plaster and heater coils.',
    ifLow: 'Stings eyes and makes water mildly corrosive to plaster and metal parts.',
    ifHigh: 'Chlorine becomes sluggish and hard Las Vegas water can form white calcium scale.',
    keywords: 'ph acidity basic muriatic acid soda ash comfort scale etching eyes',
  },
  {
    id: 'c101-ta',
    name: 'Alkalinity (Raw TA vs. Carbonate Alk)',
    nickname: 'The pH Anchor',
    ideal: 'Carb Alk: 70–100 ppm (Raw WaterGuru TA: 90–115 ppm)',
    plainEnglish:
      'Alkalinity acts like a shock absorber so your pH doesn’t swing wildly. WaterGuru measures “Raw Total Alkalinity,” which accidentally counts your 50 ppm Borates (~18 ppm extra). ClearWater automatically subtracts that borate offset to find your true Carbonate Alkalinity.',
    ifLow: 'pH bounces rapidly up and down and water can become aggressive to plaster.',
    ifHigh: 'pH keeps creeping upward constantly, forcing more frequent acid additions.',
    keywords: 'total alkalinity ta carbonate alkalinity carb alk buffer anchor baking soda borate offset',
  },
  {
    id: 'c101-ch',
    name: 'Calcium Hardness (CH)',
    nickname: 'Plaster Armor',
    ideal: '240–300 ppm (Target 270 ppm)',
    plainEnglish:
      'Pool water naturally wants a balanced amount of dissolved calcium. Giving the water the right amount keeps it satisfied so it leaves your plaster walls and tile grout completely alone.',
    ifLow: '“Hungry” water slowly pulls calcium right out of plaster walls (etching/roughness).',
    ifHigh: 'White crusty calcium scale builds up along the waterline tile and inside the heater.',
    keywords: 'calcium hardness ch plaster etching scaling tile calcium chloride',
  },
  {
    id: 'c101-cya',
    name: 'Cyanuric Acid (CYA)',
    nickname: 'Sunscreen for Chlorine',
    ideal: 'Winter: ~30–35 ppm · Summer: 40–45 ppm',
    plainEnglish:
      'Acts like UV sunscreen that shields Free Chlorine molecules from intense Las Vegas sunlight. Without enough CYA, midday desert sun can destroy half your chlorine in just a couple of hours.',
    ifLow: 'Chlorine disappears rapidly in direct sun, making you dose much more often.',
    ifHigh: 'Too much sunscreen “locks up” chlorine so it sanitizes too slowly (only dilution lowers CYA).',
    keywords: 'cyanuric acid cya stabilizer sunscreen uv sunlight las vegas',
  },
  {
    id: 'c101-lsi-borates',
    name: 'LSI & Borates (No Salt Added)',
    nickname: 'The Overall Balance Score & Silk Buffer',
    ideal: 'LSI: -0.30 to +0.30 · Borates: 50 ppm · Low TDS',
    plainEnglish:
      'LSI (Langelier Saturation Index) combines pH, Temperature, Calcium, and Alkalinity into one health score centered at 0.00. No salt is added to this pool—keeping TDS low and relying on 50 ppm borates + CYA for skin/eye comfort and a soft pH ceiling without evaporating.',
    ifLow: 'LSI below -0.30 means corrosive water (can etch Spring 2026 plaster over time).',
    ifHigh: 'LSI above +0.30 means scale-forming water (cloudy water or white calcium deposits).',
    keywords: 'lsi langelier saturation index borates boric acid balance score corrosive scale silky no salt tds',
  },
];

const CHEM101_MATH_ROWS: Chem101MathRow[] = [
  {
    id: 'm-fc',
    chemical: '12.5% Liquid Chlorine',
    ruleOfThumb: '~13.8 fl oz (1¾ cups) raises FC by +1.0 ppm',
    example: 'FC is 1.5, target is 3.0 (+1.5 ppm) → ~21 fl oz (~2.6 cups)',
    keywords: 'chlorine bleach liquid fc ppm fl oz cups math',
  },
  {
    id: 'm-acid',
    chemical: '31.45% Muriatic Acid',
    ruleOfThumb: '~22–26 fl oz (~3 cups) lowers pH by 0.2 (e.g. 7.8 → 7.6)',
    example: 'pH is 7.9, target is 7.5 (-0.4 drop) → ~45 fl oz (~5.6 cups)',
    keywords: 'muriatic acid ph drop fl oz cups borate alkalinity math',
  },
  {
    id: 'm-ta',
    chemical: 'Baking Soda',
    ruleOfThumb: '~2.0 lb raises Carbonate Alkalinity by +10 ppm',
    example: 'Carb Alk is 60, target is 80 (+20 ppm) → ~4.0 lb',
    keywords: 'baking soda sodium bicarbonate alkalinity ta lb pounds math',
  },
  {
    id: 'm-ch',
    chemical: 'Calcium Chloride (77%)',
    ruleOfThumb: '~1.7 lb raises Calcium Hardness by +10 ppm',
    example: 'CH is 230, target is 270 (+40 ppm) → ~6.7 lb',
    keywords: 'calcium chloride hardness ch lb pounds math',
  },
  {
    id: 'm-cya',
    chemical: 'Liquid Stabilizer (CYA)',
    ruleOfThumb: '~54 fl oz (~6¾ cups) raises CYA by +10 ppm',
    example: 'CYA is 25, target is 35 (+10 ppm) → ~54 fl oz',
    keywords: 'liquid stabilizer cya cyanuric acid fl oz cups math',
  },
  {
    id: 'm-boric',
    chemical: 'Granular Boric Acid',
    ruleOfThumb: '~0.6 lb (~1.8 cups) raises Borates by +1 ppm',
    example: 'Borates dipped to 45, target is 50 (+5 ppm) → ~3.1 lb',
    keywords: 'boric acid borates buffer lb cups math',
  },
];

const CHEM101_SAFETY_RULES: Chem101SafetyRule[] = [
  {
    id: 'rule-bucket',
    title: '1. Cleaning Mode (+30 Min) + 5-Gallon Bucket (5:00–10:00 PM Window)',
    detail:
      'Dose during the standard 5:00 PM – 10:00 PM window with the pool in Cleaning Mode (high-speed circulation), keeping Clean Mode running for 30 minutes after your final addition. Fill a 5-gallon bucket with pool water, slowly add one chemical at a time (never add water onto concentrated acid or powder), pour slowly in front of active wall return jets, and rinse the bucket afterward.',
    keywords: 'cleaning mode 30 minutes evening 5pm 10pm bucket pre-dissolve pre-dilute chemical into water return jets plaster',
  },
  {
    id: 'rule-acid-chlorine',
    title: '2. Never Mix Acid & Chlorine (Wait 30 Minutes)',
    detail:
      'Muriatic acid and liquid chlorine react violently if combined directly, releasing toxic chlorine gas. ClearWater always puts pH adjustments first, followed by at least 30 minutes of high-speed pump circulation before adding chlorine.',
    keywords: 'never mix acid chlorine gas wait 30 minutes order sequence',
  },
  {
    id: 'rule-calcium-alk',
    title: '3. Separate Calcium from Alkalinity/pH Raisers (Wait 4 Hours)',
    detail:
      'Adding Baking Soda or Soda Ash right before or after Calcium Chloride causes instant cloudy calcium carbonate precipitation in the water. Always leave at least 4 hours of circulation between them.',
    keywords: 'calcium chloride baking soda soda ash cloudy precipitation wait 4 hours',
  },
];

const CATEGORY_TABS: { id: HelpCategory; label: string }[] = [
  { id: 'all', label: 'All Topics' },
  { id: 'chem101', label: 'Pool Chemistry 101' },
  { id: 'workflow', label: 'Daily Workflow' },
  { id: 'chemistry', label: 'Chemistry & Dosing' },
  { id: 'editing', label: 'Editing & Passcode' },
  { id: 'troubleshooting', label: 'Troubleshooting' },
  { id: 'docs', label: 'Design Docs' },
];

const WORKFLOW_ITEMS: WorkflowGuideItem[] = [
  {
    id: 'report',
    title: 'Dosing Report',
    summary:
      'Displays the latest WaterGuru Cloud reading (or Sandbox Dry-Run) for your 13,440-gallon pool in Pacific Time (PST/PDT), featuring a Pump Speed & Skimmer Flow card directly above Free Chlorine (with inferred VSP speed, estimated RPM, and auto-adjusting WaterGuru accurate min/max flow targets), an inline Start Adding Chemicals button on the Cleaning Mode card, automatic Post-Dose Suspicious Reading evaluation, live inter-step wait countdown timers, ordered dosing cards (all pre-dissolved in a 5-gallon bucket), and a Skim & Brush card. Tap any circular i icon for "Why this matters", Instructions for mixing steps, or Mark Complete / Mark All Complete. Signed-in Admins also see a pencil icon inside notes and instructions to customize copy.',
    actionLabel: 'Open Dosing Report',
    targetTab: 'report',
    keywords:
      'latest report dosing refresh waterguru reading 13440 gallons pump speed rpm skimmer flow auto adjust targets cleaning mode start adding chemicals wait times countdown skim brush show details instructions why it matters season safeguard info mark complete mixing window suspicious post-dose admin edit pencil pacific time pst pdt',
  },
  {
    id: 'history',
    title: 'Lookup Old Reports',
    summary:
      'Found under Utilities → Lookup Old Reports. Browse any historical WaterGuru reading to inspect its full reconstructed Dosing Report, chemistry bars, and recorded dosing steps. Signed-in Admins also have an Edit Report card (with helper guidance tucked under the i icon) to correct historical readings, adjust season mode, add an admin note, or edit completed dosing steps.',
    actionLabel: 'Open Lookup Old Reports',
    targetTab: 'history',
    keywords:
      'lookup old reports history past reports historical edit report admin note override reconstruct',
  },
  {
    id: 'charts',
    title: 'Pool Health Charts',
    summary:
      'Interactive time-series charts for Free Chlorine, pH, LSI, Alkalinity, Calcium Hardness, CYA, Water Temperature, and Skimmer Flow—all formatted in Las Vegas local time (PST/PDT). Toggle ◆ Show Doses to overlay logged chemical additions directly on chemistry curves, filter by 30D–365D or All, switch Winter/Summer FC bands, and hover or tap any point or dose diamond for exact details.',
    actionLabel: 'Open Charts',
    targetTab: 'charts',
    keywords: 'charts graphs trend history target band window winter summer svg dose markers logged doses pacific time pst pdt',
  },
  {
    id: 'maintenance',
    title: 'Seasonal Maintenance',
    summary:
      'Annual and seasonal maintenance checklist (Spring, Late Spring, Summer, Fall, and Winter tasks plus mandatory hardware rules) with per-year completion tracking synced to Google Sheets. Each task includes a circular i "Why this matters" note, step-by-step Instructions, a TV-icon YouTube tutorial link, and configurable Reminders (seasonal window, custom date, early lead time, or snooze) that display a warning badge on Utilities → Maintenance when due. Signed-in Admins can edit notes and instructions inline via the pencil icon.',
    actionLabel: 'Open Maintenance',
    targetTab: 'maintenance',
    keywords: 'maintenance seasonal checklist heater cooldown spring summer winter filter cartridge mark complete instructions youtube video tv icon reminder warning overdue snooze admin edit pencil',
  },
  {
    id: 'sheet',
    title: 'WaterGuru Log & Dosing Log',
    summary:
      'Open Utilities → WaterGuru Log for the WaterGuru Readings table—now with 7 Days, 30 Days, YTD, and All Time filters, Pre-Mix / Unblended, Low Flow, Suspicious, Post-Dose Shift, Mixing Window, and Dosed badges, plus Admin row hiding (hidden tests are automatically ignored by Charts and auto-adjusted Flow Targets). Open Utilities → Dosing Log for Dosing History & Analytics: 30D / YTD / All-Time chemical usage totals and estimated spend, Dose Effectiveness vs 13,440-gal expectations, rolling Daily Chlorine Demand alerts, and chronological dosing completions.',
    actionLabel: 'Open WaterGuru Log',
    targetTab: 'sheet',
    keywords: 'waterguru log dosing log history analytics 7 days 30 days ytd all time filter chemical usage spend effectiveness chlorine demand pre-mix unblended post-dose shift mixing window logger sheet spreadsheet table dosed badge hide row pacific time pst pdt',
  },
  {
    id: 'reorder',
    title: 'Reorder Consumables',
    summary:
      'Grouped direct links for restocking WaterGuru C5+ cassettes, liquid chlorine, acid, and replacement parts. Sign in as an Admin to add, edit, delete, or drag-and-drop reorder links.',
    actionLabel: 'Open Reorder Consumables',
    targetTab: 'reorder',
    keywords: 'reorder consumables quick reorder links supplies cassettes amazon waterguru edit',
  },
  {
    id: 'reference',
    title: 'Equipment & Pool Comparison',
    summary:
      'Installed equipment roster with warranty dates and replacement history logging (Jandy AOP, CL460 filter, JXiQ400NK heater, AquaLink RS, pump), plus a 3-way Las Vegas comparison of your Backyard Pool against a standard DIY pool and weekly pool service—including an Actual Logged Chemical Spend summary fed by your dosing completions.',
    actionLabel: 'Open Equipment',
    targetTab: 'equipment',
    keywords:
      'equipment schedule replacement warranty pool comparison actual spend standard diy las vegas pool service jandy pump filter heater ozone uv borates waterguru',
  },
  {
    id: 'test',
    title: 'Tools & Simulator',
    summary:
      'Admin-only workspace combining the WaterGuru Dosing Report Simulator (Low/Normal/High presets, Auto/On/Off Season, Suspicious Data & Cold-Water Safeguard dropdowns, Test Mode toggle, Reset Targets, live Preview Here, Send to Dosing Page, and Send Dosing Email) with a hideable terminal and collapsible Google Apps Script diagnostic groups. Entering Sandbox mode also generates in-memory sample readings for any missing days across the past year so Charts, Logs, and Lookup Old Reports can be tested cleanly without touching Google Sheets.',
    actionLabel: 'Open Tools & Simulator',
    targetTab: 'test',
    keywords:
      'tools simulator dry-run sandbox 1 year sample data preset high low normal season suspicious cold water safeguard test mode preview send email terminal diagnostics runner triggers sms email quota',
  },
];

const CHEMISTRY_ROWS: ChemistryRow[] = [
  {
    parameter: 'Free Chlorine (FC)',
    target: '1.0–3.0 ppm (Winter <65°F) / 2.5–4.5 ppm (Summer)',
    adjustment: '12.5% Hasachlor Liquid Chlorine (pre-diluted)',
    notes:
      'Supported by Jandy JAOPX200 Ozone + UV. Winter/spring: top off when FC dips to 1.0–1.2 ppm. Weekly heated spa (2–3 bathers) adds mild demand—top off during the 5:00–10:00 PM dosing window. Wait 30 min from muriatic acid.',
  },
  {
    parameter: 'pH Balance',
    target: '7.2–7.7 Target (7.5–7.7 ideal)',
    adjustment: '31.45% Muriatic Acid (down) / Soda Ash (up)',
    notes:
      'Pre-dilute/pre-dissolve separately in a 5-gallon bucket of pool water (always add chemical to water) and pour slowly in front of active return jets in Cleaning Mode. Expect a slight pH bump after weekly spa jet aeration.',
  },
  {
    parameter: 'Carbonate Alkalinity',
    target: '70–100 ppm (80 ppm ideal)',
    adjustment: 'Baking Soda (pre-dissolved) / Muriatic Acid',
    notes:
      'Calculated by subtracting CYA and 50 ppm borate contributions from raw WaterGuru TA. Wait 4 hours between Baking Soda/Soda Ash and Calcium Chloride.',
  },
  {
    parameter: 'Calcium Hardness (CH)',
    target: '240–300 ppm (270 ppm ideal)',
    adjustment: 'Calcium Chloride 77% (pre-dissolved) / Partial drain',
    notes:
      'Protects Spring 2026 Las Vegas plaster (32\' × 14\'6" × 4\') from etching or scaling. Wait 4 hours from pH/alkalinity raisers to prevent cloudy calcium precipitation.',
  },
  {
    parameter: 'Cyanuric Acid (CYA)',
    target: '30–50 ppm (35 Winter · 45 Summer)',
    adjustment: 'Liquid Stabilizer (pre-diluted) / Partial dilution',
    notes: 'Shields chlorine from Las Vegas UV degradation and pairs with 50 ppm borates for skin/eye comfort.',
  },
  {
    parameter: 'Langelier Saturation Index (LSI)',
    target: '-0.30 to +0.30 (0.00 balanced)',
    adjustment: 'Balanced via pH, Temp, CH, and Carb Alk',
    notes: 'Negative values risk plaster etching; positive values risk calcium scaling.',
  },
  {
    parameter: 'Borate Buffer (No Salt)',
    target: '40–60 ppm (50 ppm ideal · Low TDS)',
    adjustment: 'Granular Boric Acid (pre-dissolved)',
    notes:
      'No salt added to keep TDS low. Pre-dissolve boric acid completely in a 5-gallon bucket of pool water before pouring in front of return jets. Locks pH steady and softens water without evaporating.',
  },
  {
    parameter: 'Pump Speed, Temp & Skimmer Flow',
    target: 'Cold Guard < 65°F · Ideal 20–25 GPM (auto-adjusts) · Low Flow ≤ 10 GPM',
    adjustment: '10:00 AM Clean Mode · 10:30 AM WaterGuru test',
    notes:
      'Shown in the Pump Speed & Skimmer Flow card directly above Free Chlorine with inferred VSP mode and estimated RPM. Ideal baseline is 20–25 GPM with Action Needed Low Flow at ≤ 10 GPM, and targets auto-adjust from accurate non-hidden WaterGuru log tests (floored at 15 GPM; hidden, low-flow, and suspicious tests ignored).',
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'faq-passcode-location',
    category: 'editing',
    question: 'How do user passwords, first sign-in setup (Dave, Tim, Paul), and Stay Signed In work?',
    answer:
      'Dave and Tim have Admin access (dosing completion, Quick Reorder editing, and Tools & Simulator diagnostics), while Paul has Dosing access (marking dosing steps complete and viewing reports). On each user’s first sign-in, selecting their name automatically switches to a one-time Create Password form (stored as a salted hash in Apps Script — never in plaintext). Check "Stay signed in on this device (30 days)" to save a revocable device cookie so the header shows who is signed in on future visits without re-entering a password. Open the user avatar menu in the header anytime to sign out.',
  },
  {
    id: 'faq-edit-reorder',
    category: 'editing',
    question: 'How do I add, edit, or reorder Quick Reorder links?',
    answer:
      'Open Utilities → Reorder Consumables and click Edit Links. After signing in, click + Add New to create a link, Edit or Delete on any row, or drag cards (or press ↑ / ↓) to reorder them. Changes save directly to Google Apps Script. Click Done Editing—or switch to another tab—to exit edit mode cleanly.',
    actionLabel: 'Go to Quick Reorder',
    targetTab: 'reorder',
  },
  {
    id: 'faq-edit-tests',
    category: 'editing',
    question: 'How do I customize the diagnostic cards on the Tools & Simulator page?',
    answer:
      'Sign in as an Admin and open Tools & Simulator from the user avatar menu. Below the simulator card, click Show Terminal to inspect output or click Edit Cards to add new Apps Script function cards, update descriptions or sections, delete cards, drag-and-drop or arrow-reorder them (collapsed sections auto-expand while dragging), or click Reset Defaults. Edits sync across devices when getTestCards and saveTestCards are deployed in Apps Script.',
    actionLabel: 'Go to Tools & Simulator',
    targetTab: 'test',
  },
  {
    id: 'faq-test-mode',
    category: 'workflow',
    question: 'How do I test emails or SMS without notifying live recipients?',
    answer:
      'Open Tools & Simulator from the user avatar menu and check the Test Mode checkbox in the simulator header before running any email or SMS diagnostic. While Test Mode is ON, notifications route only to your configured test email and phone number. Uncheck Test Mode when finished so scheduled live alerts resume normally.',
    actionLabel: 'Open Tools & Simulator',
    targetTab: 'test',
  },
  {
    id: 'faq-suspicious',
    category: 'troubleshooting',
    question: 'Why is a WaterGuru reading flagged as Suspicious or Low Flow?',
    answer:
      'Readings are flagged when skimmer flow drops to 2 or below, pH falls outside 6.6–8.4, FC exceeds 12 ppm, or a measurement jumps unexpectedly relative to the previous valid baseline. Check that the skimmer basket is clear, the WaterGuru C5+ cassette is seated properly, and the pump is running during the scheduled test window before adding chemicals.',
    actionLabel: 'Inspect WaterGuru Log',
    targetTab: 'sheet',
  },
  {
    id: 'faq-gas-deploy',
    category: 'troubleshooting',
    question: 'Why did my Google Apps Script backend edits not take effect?',
    answer:
      'Saving code in the Apps Script editor does not update your live web app URL. In Apps Script, open Deploy → Manage deployments, click the Edit pencil on your active deployment, choose Version: New version, and click Deploy. Frontend-only changes pushed through GitHub Pages deploy automatically without touching Apps Script.',
  },
  {
    id: 'faq-refresh',
    category: 'troubleshooting',
    question: 'How do I pull a brand-new reading right away?',
    answer:
      'Open the user avatar menu in the top-right corner and click Refresh Data to fetch the newest stored report and log rows immediately. To force Apps Script to poll WaterGuru Cloud right now, open Tools & Simulator from the user avatar menu and run pollWaterGuruCloud() or syncLatestWaterGuruAndSendEmail().',
    actionLabel: 'Go to Dosing Report',
    targetTab: 'report',
  },
  {
    id: 'faq-premix-guard',
    category: 'workflow',
    question: 'What does the Pre-Mix / Unblended Mixing-Window Guard mean?',
    answer:
      'Our standard chemical dosing window is 5:00 PM – 10:00 PM PT (with 30 minutes of high-speed Clean Mode while/after adding chemicals, followed by overnight 24/7 low-speed laminar spillover and the 10:00 AM 1-hour Clean cycle). If a WaterGuru reading is logged after an evening dose and before the next day’s 10:30 AM post-Clean cycle test, ClearWater automatically flags it as Pre-Mix / Unblended so you hold corrective dosing instead of double-dosing.',
    actionLabel: 'Inspect WaterGuru Log',
    targetTab: 'sheet',
  },
  {
    id: 'faq-dosing-safety',
    category: 'chemistry',
    question: 'What is the safest dosing sequence, pre-dissolving rule, and wait time between chemicals?',
    answer:
      'Tap Start Adding Chemicals on the Cleaning Mode card to review your pre-dosing prep. Dose during the 5:00 PM – 10:00 PM window with the pool in Cleaning Mode (high-speed circulation), keeping Clean Mode running for 30 minutes after your final addition. Pre-dissolve or pre-dilute every chemical separately in a 5-gallon bucket of pool water first (always add chemical to water). Wait at least 30 minutes of high-speed circulation between Muriatic Acid and 12.5% Liquid Chlorine (never mix them), wait 4 hours between pH/alkalinity raisers (Soda Ash or Baking Soda) and Calcium Chloride, wait 30 minutes between other separate chemical additions, and rinse the bucket thoroughly between chemicals.',
  },
  {
    id: 'faq-pump-flow-targets',
    category: 'chemistry',
    question: 'How do Pump Speed, estimated RPM, and the auto-adjusting WaterGuru Flow targets work?',
    answer:
      'The Pump Speed & Skimmer Flow card above Free Chlorine infers VSP operating speed and estimated RPM from Skimmer Flow and the Pacific Time schedule (Off / < 1,200 RPM at flow ≤ 2, High Speed ~2,800–3,200 RPM at flow ≥ 6 or during the 10:00–11:05 AM PT Clean Mode window, and Low Speed ~1,400–1,800 RPM otherwise). Its baseline Ideal range is 20.0–25.0 GPM with Action Needed Low Flow at ≤ 10.0 GPM, and it automatically adjusts over time from accurate real-world WaterGuru log readings (starting at 3 tests, full calibration at 10+ tests, floored at 15.0 GPM). Any test hidden in the WaterGuru Log, flagged Low Flow, or flagged Suspicious is strictly ignored.',
    actionLabel: 'Open Dosing Report',
    targetTab: 'report',
  },
  {
    id: 'faq-version-build',
    category: 'editing',
    question: 'How do Manage Version and the footer version block work?',
    answer:
      'The footer displays the copyright line alongside live monospace build metadata (Version, Build number, short Commit hash, Build date, and Branch, with the full timestamp and environment available on hover). Every push to GitHub main automatically bumps the patch version and build number, and newer versions from GitHub always take numeric precedence over older cached versions. Signed-in Admins can also open User Avatar Menu → Manage Version, re-confirm their Admin login password, and select + Patch, + Minor, + Major, Date Build, or a custom version number.',
  },
];

export function HelpSection({ onNavigateTab }: HelpSectionProps) {
  const [activeCategory, setActiveCategory] = useState<HelpCategory>('all');
  const [query, setQuery] = useState('');
  const [selectedDoc, setSelectedDoc] = useState<DesignDocMeta | null>(null);
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({
    'faq-passcode-location': true,
  });
  const [calcChemId, setCalcChemId] = useState<QuickCalcChemId>('chlorine');
  const [calcDeltaInput, setCalcDeltaInput] = useState<string>('1.5');

  const selectedCalcOption =
    QUICK_CALC_OPTIONS.find((opt) => opt.id === calcChemId) ?? QUICK_CALC_OPTIONS[0];
  const parsedCalcDelta = Number(calcDeltaInput);
  const calcResult =
    Number.isFinite(parsedCalcDelta) && parsedCalcDelta > 0
      ? selectedCalcOption.compute(parsedCalcDelta)
      : null;

  const normalizedQuery = query.trim().toLowerCase();

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const filteredChem101Concepts = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'chem101') return [];
    if (!normalizedQuery) return CHEM101_CONCEPTS;
    return CHEM101_CONCEPTS.filter((item) =>
      `${item.name} ${item.nickname} ${item.ideal} ${item.plainEnglish} ${item.ifLow} ${item.ifHigh} ${item.keywords}`
        .toLowerCase()
        .includes(normalizedQuery)
    );
  }, [activeCategory, normalizedQuery]);

  const filteredChem101Math = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'chem101') return [];
    if (!normalizedQuery) return CHEM101_MATH_ROWS;
    return CHEM101_MATH_ROWS.filter((row) =>
      `${row.chemical} ${row.ruleOfThumb} ${row.example} ${row.keywords}`
        .toLowerCase()
        .includes(normalizedQuery)
    );
  }, [activeCategory, normalizedQuery]);

  const filteredChem101Safety = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'chem101') return [];
    if (!normalizedQuery) return CHEM101_SAFETY_RULES;
    return CHEM101_SAFETY_RULES.filter((rule) =>
      `${rule.title} ${rule.detail} ${rule.keywords}`.toLowerCase().includes(normalizedQuery)
    );
  }, [activeCategory, normalizedQuery]);

  const showChem101Section =
    filteredChem101Concepts.length > 0 ||
    filteredChem101Math.length > 0 ||
    filteredChem101Safety.length > 0 ||
    ((activeCategory === 'all' || activeCategory === 'chem101') &&
      normalizedQuery.length > 0 &&
      'pool chemistry 101 dosing math calculator formula 13440 gallons homeowner guide'.includes(
        normalizedQuery
      ));

  const filteredWorkflow = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'workflow') return [];
    if (!normalizedQuery) return WORKFLOW_ITEMS;
    return WORKFLOW_ITEMS.filter((item) =>
      `${item.title} ${item.summary} ${item.keywords}`.toLowerCase().includes(normalizedQuery)
    );
  }, [activeCategory, normalizedQuery]);

  const filteredChemistry = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'chemistry') return [];
    if (!normalizedQuery) return CHEMISTRY_ROWS;
    return CHEMISTRY_ROWS.filter((row) =>
      `${row.parameter} ${row.target} ${row.adjustment} ${row.notes}`
        .toLowerCase()
        .includes(normalizedQuery)
    );
  }, [activeCategory, normalizedQuery]);

  const showEditingGuide = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'editing') return false;
    if (!normalizedQuery) return true;
    const editingCorpus =
      'passcode password script properties edit links quick reorder drag drop arrow test cards edit mode edit report lookup old reports manage version build information lock session memory reset defaults';
    return editingCorpus.includes(normalizedQuery);
  }, [activeCategory, normalizedQuery]);

  const filteredFaqs = useMemo(() => {
    if (activeCategory === 'docs' || activeCategory === 'chem101') return [];
    return FAQ_ITEMS.filter((item) => {
      if (activeCategory !== 'all' && item.category !== activeCategory) return false;
      if (!normalizedQuery) return true;
      return `${item.question} ${item.answer}`.toLowerCase().includes(normalizedQuery);
    });
  }, [activeCategory, normalizedQuery]);

  const filteredDocs = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'docs') return [];
    if (!normalizedQuery) return DESIGN_DOCS;
    return DESIGN_DOCS.filter((doc) =>
      `${doc.title} ${doc.scope} ${doc.summary} ${doc.keywords}`
        .toLowerCase()
        .includes(normalizedQuery)
    );
  }, [activeCategory, normalizedQuery]);

  const hasAnyResults =
    showChem101Section ||
    filteredWorkflow.length > 0 ||
    filteredChemistry.length > 0 ||
    showEditingGuide ||
    filteredFaqs.length > 0 ||
    filteredDocs.length > 0;

  return (
    <div className="cw-help-wrap">
      <div className="cw-help-header">
        <div>
          <h1>ClearWater Dosing Help &amp; Reference</h1>
          <p>
            Backyard Pool &middot; 13,440 gal &middot; Portal guide, chemistry targets, editing
            controls, and troubleshooting
          </p>
        </div>
      </div>

      <div className="cw-help-panel">
        {selectedDoc ? (
          <DesignDocViewer
            doc={selectedDoc}
            onClose={() => setSelectedDoc(null)}
            onSelectDoc={(nextDoc) => setSelectedDoc(nextDoc)}
          />
        ) : (
          <>
            <div className="cw-help-toolbar">
              <div className="cw-help-search-wrap">
                <label htmlFor="cw-help-search" className="cw-sr-only">
                  Search help topics
                </label>
                <input
                  id="cw-help-search"
                  type="search"
                  className="cw-help-search"
                  placeholder="Search dosing targets, passcode, charts, design docs..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <div className="cw-help-tabs" role="tablist" aria-label="Help categories">
                {CATEGORY_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeCategory === tab.id}
                    className={`cw-seg-btn${activeCategory === tab.id ? ' active' : ''}`}
                    onClick={() => setActiveCategory(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

        {!hasAnyResults ? (
          <div className="cw-help-empty">
            <h2>No matching help topics</h2>
            <p>
              Nothing matched &ldquo;{query.trim()}&rdquo;. Try searching for chlorine, pH,
              passcode, charts, or test mode.
            </p>
            <button
              type="button"
              className="cw-refresh-btn"
              onClick={() => {
                setQuery('');
                setActiveCategory('all');
              }}
            >
              Reset Search &amp; Filters
            </button>
          </div>
        ) : (
          <div className="cw-help-sections">
            {showChem101Section && (
              <section className="cw-help-section" aria-labelledby="help-sec-chem101">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-chem101">
                    01. Pool Chemistry 101: Plain-English Guide &amp; Dosing Math
                  </h2>
                  <p>
                    A simple, jargon-free walkthrough of what each pool reading does, how ClearWater
                    calculates chemical amounts for your <strong>13,440-gallon</strong> pool, and
                    why the order of steps matters.
                  </p>
                </div>

                {filteredChem101Concepts.length > 0 && (
                  <div className="cw-chem101-block">
                    <h3 className="cw-chem101-subhead">
                      Part A — The &ldquo;Big 6&rdquo; Readings in Plain English
                    </h3>
                    <div className="cw-chem101-grid">
                      {filteredChem101Concepts.map((item) => (
                        <article key={item.id} className="cw-chem101-card">
                          <div className="cw-chem101-card-top">
                            <h4>{item.name}</h4>
                            <span className="cw-chem101-nickname">{item.nickname}</span>
                          </div>
                          <div className="cw-chem101-ideal">{item.ideal}</div>
                          <p className="cw-chem101-desc">{item.plainEnglish}</p>
                          <div className="cw-chem101-extremes">
                            <div>
                              <strong>Too low:</strong> {item.ifLow}
                            </div>
                            <div>
                              <strong>Too high:</strong> {item.ifHigh}
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {filteredChem101Math.length > 0 && (
                  <div className="cw-chem101-block">
                    <h3 className="cw-chem101-subhead">
                      Part B — Simple Dosing Math (How Much Chemical Does What?)
                    </h3>
                    <div className="cw-chem101-formula-box">
                      <div className="cw-chem101-formula-label">The One Simple Formula Behind Every Dose</div>
                      <div className="cw-chem101-formula-eq">
                        Dose = (Target &minus; Current Reading) &times; Pool Size Factor (1.344) &times; Chemical Rate
                      </div>
                      <p className="cw-chem101-formula-note">
                        Most pool charts are written for a 10,000-gallon pool. Since this backyard
                        pool holds <strong>13,440 gallons</strong>, every standard dose is simply
                        multiplied by <strong>1.344</strong>. ClearWater does all of this
                        automatically—here is the cheat sheet so every recommendation makes sense at
                        a glance:
                      </p>
                    </div>

                    <div className="cw-table-wrap">
                      <table className="cw-table cw-help-table">
                        <thead>
                          <tr>
                            <th>Chemical</th>
                            <th>13,440-Gal Rule of Thumb</th>
                            <th>Everyday Example</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredChem101Math.map((row) => (
                            <tr key={row.id}>
                              <td>
                                <strong>{row.chemical}</strong>
                              </td>
                              <td className="cw-tabular">{row.ruleOfThumb}</td>
                              <td>{row.example}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="cw-chem101-calc-card" aria-label="Interactive quick dose estimator">
                      <div className="cw-chem101-calc-head">
                        <h4>Try the Dosing Math Yourself (13,440 gal)</h4>
                        <span>Pick a chemical and enter how much you want to change it:</span>
                      </div>
                      <div className="cw-chem101-calc-controls">
                        <label className="cw-chem101-calc-field">
                          <span>Chemical</span>
                          <select
                            value={calcChemId}
                            onChange={(e) => {
                              const nextId = e.target.value as QuickCalcChemId;
                              setCalcChemId(nextId);
                              const nextOpt = QUICK_CALC_OPTIONS.find((o) => o.id === nextId);
                              if (nextOpt) {
                                setCalcDeltaInput(nextOpt.defaultDelta);
                              }
                            }}
                          >
                            {QUICK_CALC_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="cw-chem101-calc-field cw-chem101-calc-delta">
                          <span>
                            {selectedCalcOption.direction} ({selectedCalcOption.unitLabel})
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            step={selectedCalcOption.step}
                            min={selectedCalcOption.min}
                            max={selectedCalcOption.max}
                            value={calcDeltaInput}
                            onChange={(e) => setCalcDeltaInput(e.target.value)}
                          />
                        </label>
                      </div>
                      {calcResult ? (
                        <div className="cw-chem101-calc-result">
                          <div className="cw-chem101-calc-dose">
                            Estimated Dose: <strong>{calcResult.doseText}</strong>
                          </div>
                          <div className="cw-chem101-calc-eq">{calcResult.mathLine}</div>
                          {calcResult.note && (
                            <div className="cw-chem101-calc-note">{calcResult.note}</div>
                          )}
                        </div>
                      ) : (
                        <div className="cw-chem101-calc-result">
                          Enter a positive number above to see the estimated 13,440-gallon dose.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {filteredChem101Safety.length > 0 && (
                  <div className="cw-chem101-block">
                    <h3 className="cw-chem101-subhead">
                      Part C — The 3 Golden Safety &amp; Timing Rules
                    </h3>
                    <div className="cw-chem101-safety-grid">
                      {filteredChem101Safety.map((rule) => (
                        <div key={rule.id} className="cw-chem101-safety-card">
                          <h4>{rule.title}</h4>
                          <p>{rule.detail}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {filteredWorkflow.length > 0 && (
              <section className="cw-help-section" aria-labelledby="help-sec-workflow">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-workflow">02. Portal Tour &amp; Daily Workflow</h2>
                  <p>
                    Each page connects to your live WaterGuru Cloud feed and Google Apps Script
                    backend—no separate logins required for read-only views.
                  </p>
                </div>

                <div className="cw-ops-grid" aria-label="Operational schedule and spa rules">
                  <article className="cw-ops-card">
                    <h3>Pool &amp; Spa Configuration</h3>
                    <ul>
                      <li>
                        <strong>13,440 gal total:</strong> 32&prime; &times; 14&prime;6&Prime; &times;
                        4&prime; uniform-depth plaster pool (Spring 2026 finish) + connected spa.
                      </li>
                      <li>
                        <strong>Circulation:</strong> 24/7 low-speed laminar spa-to-pool spillover +
                        1 hr daily high-speed Clean Mode at <strong>10:00 AM</strong> + 30-min
                        evening Clean Mode while/after adding chemicals.
                      </li>
                      <li>
                        <strong>No Salt Added:</strong> Jandy JAOPX200 Ozone + UV, Jandy CL460
                        filter, 50 ppm borates, 12.5% Hasachlor, 31.45% muriatic acid — keeping TDS
                        low with borates + CYA for skin/eye comfort.
                      </li>
                    </ul>
                  </article>

                  <article className="cw-ops-card">
                    <h3>Daily Schedule &amp; Pre-Mix Guard</h3>
                    <ul>
                      <li>
                        <strong>10:00 AM:</strong> High-speed Clean cycle starts (homogenizes
                        combined pool &amp; spa water).
                      </li>
                      <li>
                        <strong>10:30 AM:</strong> WaterGuru SENSE S2 (C5+) runs daily scheduled
                        test mid-Clean cycle (Flow OK baseline).
                      </li>
                      <li>
                        <strong>5:00 PM – 10:00 PM:</strong> Standard chemical dosing window (+ 30
                        min Clean Mode after adding, blending overnight via 24/7 spillover).
                      </li>
                      <li>
                        <strong>Mixing-Window Guard:</strong> Any reading logged after a 5:00–10:00
                        PM dose and before the next day&rsquo;s 10:30 AM test is flagged{' '}
                        <strong>Pre-Mix / Unblended</strong> to prevent duplicate corrective dosing.
                      </li>
                    </ul>
                  </article>

                  <article className="cw-ops-card">
                    <h3>Seasonal &amp; Weekly Heated Spa Rules</h3>
                    <ul>
                      <li>
                        <strong>Winter / Spring Pool:</strong> Mostly swim-free until summer; keep
                        winter FC at <strong>1.0–3.0 ppm</strong> below 65&deg;F and top off when FC
                        dips to <strong>1.0–1.2 ppm</strong>.
                      </li>
                      <li>
                        <strong>Weekly Heated Spa (2–3 Bathers):</strong> Connected spa is heated
                        and used weekly. Expect a mild FC demand uptick and slight pH bump from spa
                        jet aeration.
                      </li>
                      <li>
                        <strong>Post-Spa Recovery:</strong> Flush spa back into the main body via
                        spillover/Clean cycle and handle any small sanitizer top-off during the{' '}
                        <strong>5:00 PM – 10:00 PM</strong> dosing window.
                      </li>
                    </ul>
                  </article>
                </div>

                <div className="cw-help-guide-grid">
                  {filteredWorkflow.map((item) => (
                    <div key={item.id} className="cw-help-guide-item">
                      <h3>{item.title}</h3>
                      <p>{item.summary}</p>
                      <button
                        type="button"
                        className="cw-help-inline-link"
                        onClick={() => onNavigateTab(item.targetTab)}
                      >
                        {item.actionLabel} &rarr;
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {filteredChemistry.length > 0 && (
              <section className="cw-help-section" aria-labelledby="help-sec-chemistry">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-chemistry">03. Chemistry Targets &amp; Dosing Rules (13,440 gal)</h2>
                  <p>
                    All automated dosing recommendations use your 13,440-gallon (32&prime; &times;
                    14&prime;6&Prime; &times; 4&prime; Spring 2026 plaster) pool/spa volume with 50
                    ppm borates, no salt added (low TDS), and Jandy JAOPX200 Ozone/UV sanitation.
                  </p>
                </div>

                <div className="cw-table-wrap">
                  <table className="cw-table cw-help-table">
                    <thead>
                      <tr>
                        <th>Parameter</th>
                        <th>Target Range</th>
                        <th>Primary Adjustment</th>
                        <th>Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredChemistry.map((row) => (
                        <tr key={row.parameter}>
                          <td>
                            <strong>{row.parameter}</strong>
                          </td>
                          <td className="cw-tabular">{row.target}</td>
                          <td>{row.adjustment}</td>
                          <td>{row.notes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {showEditingGuide && (
              <section className="cw-help-section" aria-labelledby="help-sec-editing">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-editing">04. Sign-In Roles, Reorder Links &amp; Diagnostic Card Editing</h2>
                  <p>
                    Write actions and diagnostics are verified directly by Google Apps Script using
                    personal passwords for Dave (Admin), Tim (Admin), and Paul (Dosing).
                  </p>
                </div>

                <ol className="cw-help-steps">
                  <li>
                    <strong>Signing In &amp; Roles:</strong> Click the user avatar menu in the
                    top-right header to sign in (or tap any completion/edit action). On first
                    sign-in, select your name to create your personal password, and optionally check{' '}
                    <em>Stay signed in on this device (30 days)</em> to store a revocable device
                    token cookie.
                  </li>
                  <li>
                    <strong>Adding &amp; Updating Items (Admin):</strong> Click <em>Edit Links</em>{' '}
                    on Reorder Consumables or <em>Edit Cards</em> below the simulator on Tools &amp;
                    Simulator, then use <em>+ Add New</em> / <em>+ Add Test Card</em> or click{' '}
                    <em>Edit</em> on any card. Required fields and link URLs (<code>https://</code>)
                    are validated before saving.
                  </li>
                  <li>
                    <strong>Reordering &amp; Deleting:</strong> Drag any card onto another card (or
                    click the <em>&uarr;</em> / <em>&darr;</em> buttons) to reorder immediately with
                    automatic rollback if saving fails. Deleting always asks for confirmation first.
                  </li>
                  <li>
                    <strong>Version Management &amp; Historical Report Edits (Admin):</strong> Open{' '}
                    <em>User Avatar Menu &rarr; Manage Version</em> and re-enter your Admin login
                    password to bump or customize the active site version (displayed in the footer{' '}
                    <em>Build Information</em> card). On <em>Utilities &rarr; Lookup Old Reports</em>,
                    use the <em>Edit Report</em> card to adjust historical chemistry readings,
                    season mode, admin notes, or dosing steps.
                  </li>
                  <li>
                    <strong>Exiting Cleanly:</strong> Click <em>Done Editing</em>—or switch to
                    another tab—to exit edit mode cleanly. Use <em>Sign Out</em> in the user avatar
                    menu anytime to revoke your device session immediately.
                  </li>
                </ol>
              </section>
            )}

            {filteredFaqs.length > 0 && (
              <section className="cw-help-section" aria-labelledby="help-sec-faq">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-faq">05. Frequently Asked Questions &amp; Troubleshooting</h2>
                  <p>Quick answers for common sensor alerts, deployments, and testing workflows.</p>
                </div>

                <div className="cw-faq-list">
                  {filteredFaqs.map((faq) => {
                    const isOpen = Boolean(openFaqIds[faq.id] || normalizedQuery);
                    return (
                      <div key={faq.id} className="cw-faq-item">
                        <button
                          type="button"
                          className="cw-faq-trigger"
                          aria-expanded={isOpen}
                          aria-controls={`faq-panel-${faq.id}`}
                          onClick={() => toggleFaq(faq.id)}
                        >
                          <span>{faq.question}</span>
                          <span className="cw-faq-chevron" aria-hidden="true">
                            {isOpen ? '\u2212' : '+'}
                          </span>
                        </button>
                        {isOpen && (
                          <div id={`faq-panel-${faq.id}`} className="cw-faq-body">
                            <p>{faq.answer}</p>
                            {faq.actionLabel && faq.targetTab && (
                              <button
                                type="button"
                                className="cw-help-inline-link"
                                onClick={() => onNavigateTab(faq.targetTab!)}
                              >
                                {faq.actionLabel} &rarr;
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {filteredDocs.length > 0 && (
              <section className="cw-help-section" aria-labelledby="help-sec-docs">
                <div className="cw-help-section-head">
                  <h2 id="help-sec-docs">06. Project Design Documentation</h2>
                  <p>
                    ClearWater Dosing technical specs plus live hub architecture fetched directly
                    from <code>sodakdave.com/DESIGN.md</code> as the single source of truth.
                  </p>
                </div>

                <div className="cw-hub-pointer-row">
                  <span>Parent Hub Links:</span>
                  <a
                    href="https://sodakdave.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cw-help-ext-link"
                  >
                    sodakdave.com &#8599;
                  </a>
                  <span aria-hidden="true">&middot;</span>
                  <a
                    href="https://sodakdave.com/#projects"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cw-help-ext-link"
                  >
                    Projects &#8599;
                  </a>
                  <span aria-hidden="true">&middot;</span>
                  <a
                    href="https://sodakdave.com/#ideas"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cw-help-ext-link"
                  >
                    Ideas &#8599;
                  </a>
                  <span aria-hidden="true">&middot;</span>
                  <a
                    href="https://sodakdave.com/#tasks"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cw-help-ext-link"
                  >
                    Tasks &#8599;
                  </a>
                </div>

                <div className="cw-help-guide-grid">
                  {filteredDocs.map((doc) => (
                    <div key={doc.id} className="cw-help-guide-item">
                      <div className="cw-doc-meta-line">{doc.scope}</div>
                      <h3>{doc.title}</h3>
                      <p>{doc.summary}</p>
                      <div className="cw-doc-link-row">
                        <button
                          type="button"
                          className="cw-help-inline-link"
                          onClick={() => {
                            setSelectedDoc(doc);
                            window.scrollTo(0, 0);
                          }}
                        >
                          {doc.externalUrl ? 'Read Live Doc \u2192' : 'Read Document \u2192'}
                        </button>
                        <a
                          href={getDesignDocUrl(doc)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="cw-doc-raw-link"
                        >
                          {doc.externalUrl ? 'sodakdave.com/DESIGN.md' : doc.file} &#8599;
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
          </>
        )}
      </div>
    </div>
  );
}
