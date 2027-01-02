# ClearWater Dosing — Pool Chemistry & Equipment Specification

## 1. Pool & Spa Configuration

- **Location:** Las Vegas, NV (high UV exposure, hard municipal fill water, seasonal temperature swings)
- **System Type:** Connected pool and spa with **24/7 low-speed spa-to-pool spillover (laminar flow)** plus **1 hour daily high-speed Clean Mode at 10:00 AM** and a **second high-speed Clean Mode cycle in the evening while adding chemicals, continuing for 30 minutes after**
- **Geometry & Working Volume:** **13,440 gallons total** (`32' × 14'6" × 4'` uniform-depth outdoor plaster pool, Spring 2026 finish, updated from legacy 13,000-gallon estimate)
- **Sanitation & Buffers:** Jandy JAOPX200 Ozone + UV, Jandy CL460 cartridge filter, **50 ppm borates**, 12.5% Hasachlor liquid chlorine, 31.45% muriatic acid. **No salt added** — keeps TDS low and relies on 50 ppm borates + CYA for skin/eye comfort.
- **Pool Comparison Benchmarks:** Compared in-app against a standard DIY pool (no Ozone/UV, Borates, or WaterGuru) and a standard Las Vegas weekly pool cleaning service

## 2. Daily Circulation, Testing & Dosing Schedule

- **10:00 AM PT:** High-speed Clean cycle starts (1 hour — homogenizes combined pool and spa water).
- **10:30 AM PT:** WaterGuru SENSE S2 (C5+ cassette) runs its daily scheduled test mid-Clean cycle (Flow OK baseline).
- **5:00 PM – 10:00 PM PT:** Standard chemical dosing window. Any dose logged in this window runs with high-speed Clean Mode while adding chemicals and for **30 minutes after**, then blends overnight via 24/7 low-speed laminar spillover before the next 10:00 AM Clean cycle and 10:30 AM WaterGuru test.
- **Mixing-Window Guard Rule (`Pre-Mix / Unblended`):** Any WaterGuru reading logged **after an evening dose (5:00 PM – 10:00 PM PT)** and **before the next day's 10:30 AM PT post-Clean cycle test** is automatically flagged as **Pre-Mix / Unblended** rather than triggering a duplicate corrective dose.

## 3. Seasonal & Weekly Heated Spa Usage Rules

- **Pool Usage (Winter / Spring Maintenance Mode):** Mostly swim-free until summer. Keep Winter Free Chlorine target at **1.0–3.0 ppm** below 65°F, topping off when FC dips to **1.0–1.2 ppm**.
- **Weekly Heated Spa Use:** Connected spa is heated and used weekly with an average bather load of **2–3 people**.
- **Post-Spa Recovery:** Expect a mild uptick in chlorine demand (and a slight pH bump from spa jet aeration) following weekly 2–3 person spa sessions. Flush the spa back into the main pool body via spillover/Clean cycle and handle any small sanitizer top-off during the **5:00 PM – 10:00 PM** dosing window.

## 4. Target Chemistry Ranges

| Parameter | Target Range | Ideal | Primary Chemical / Control |
| --- | --- | --- | --- |
| Free Chlorine (Winter < 65°F) | 1.0–3.0 ppm | Top off at 1.0–1.2 ppm (to ~2.8 ppm) | 12.5% Hasachlor Liquid Chlorine + Jandy AOP |
| Free Chlorine (Summer ≥ 80°F) | 2.5–4.5 ppm | 3.5 ppm (4.5 ppm top-off in 5:00–10:00 PM window) | 12.5% Hasachlor Liquid Chlorine + Jandy AOP |
| pH | 7.2–7.7 (Target) | 7.5–7.7 | 31.45% Muriatic Acid (down) / Soda Ash (up) |
| Carbonate Alkalinity | 70–100 ppm | 80 ppm | Baking Soda (up) / Muriatic Acid (down) |
| Calcium Hardness (CH) | 240–300 ppm | 270 ppm | Calcium Chloride 77% / Partial Drain |
| Cyanuric Acid (CYA) | 30–50 ppm | ~35 ppm Winter · 45 ppm Summer | Liquid Stabilizer / Partial Dilution |
| Langelier Saturation Index (LSI) | -0.30 to +0.30 | 0.00 | Balanced via pH, Temp, CH, Carb Alk |
| Borate Buffer | 40–60 ppm | 50 ppm (No salt added; low TDS) | Granular Boric Acid (pre-dissolved) |
| Water Temperature Thresholds | Cold Guard < 65°F · Summer ≥ 80°F (4 consecutive days) | — | Drives seasonal FC targets & cold-water safeguards |
| Skimmer Flow & Pump Speed | Ideal `20.0–25.0 GPM` baseline (auto-adjusts, `15 GPM` min floor) · Action Needed Low Flow `≤ 10.0 GPM` | Calibrated from non-hidden accurate WaterGuru log readings | Displayed above Free Chlorine in Chemistry Ranges with inferred VSP speed & estimated RPM |

## 5. Pump Speed Inference & Auto-Adjusting WaterGuru Flow Targets

Displayed directly above **Free Chlorine** in the Dosing Report's **Chemistry Ranges & Live Readings** section (`src/utils/pumpSpeed.ts`), using the same 5-band range bar and status badge format:

- **Inferred VSP Speed & Estimated RPM:** Because WaterGuru measures skimmer flow rather than reading RPM directly from the Hayward VSP, ClearWater infers the operating mode from Skimmer Flow and the Pacific Time schedule:
  - **Low / Off (`Off / < 1,200 RPM`):** `lowFlow` flag or `flow ≤ 2.0`.
  - **High Speed · Clean Mode (`~2,800–3,200 RPM`):** `flow ≥ 6.0`, or `flow > 2.0` during the daily `10:00–11:05 AM PT` Clean Mode window.
  - **Low Speed · 24/7 Spillover (`~1,400–1,800 RPM`):** `flow > 2.0` and `< 6.0` outside the morning Clean Mode window.
  - **Scheduled VSP:** Shown when no flow measurement was included in the report.
- **Auto-Adjusting Accurate Reading Targets (`deriveWaterGuruFlowTargets`):**
  - WaterGuru recommends **`~20–25 GPM`** during the daily measurement window to avoid "Skimmer Flow Low" alerts and ensure accurate chemical readings. The baseline **Ideal** band is **`20.0 – 25.0 GPM`**, **Watch / Buffer (Low)** spans **`10.1 – 19.9 GPM`**, and **Action Needed (Low Flow)** triggers at **`≤ 10.0 GPM`**.
  - Automatically calibrates over time using real-world accurate WaterGuru log tests (`5th–95th` percentile plus a practical `0.5–2.0 GPM` operating margin, floored at `≥ 15.0 GPM` with at least a `3.0 GPM` window), progressively blending from 3 accurate tests to full real-world calibration at 10+ accurate tests.
  - **Strict Filtering:** Any test hidden in the WaterGuru Log (`hidden` or in `hiddenLogRowKeys`), flagged `lowFlow`, flagged `suspicious`, or with `flow ≤ 10.0 GPM` is **strictly ignored** so bad or hidden readings never skew the target range.

## 6. Carbonate Alkalinity Adjustment

Raw WaterGuru Total Alkalinity (`ta`) includes alkalinity contributions from Cyanuric Acid (`cya`) and the 50 ppm Borate buffer. ClearWater tracks **Carbonate Alkalinity (`carbAlk`)** as the primary LSI and alkalinity control metric, while plotting raw `ta` as a dashed reference line on the Alkalinity chart.

## 7. Volume Scaling Safeguard (`13,440 gal`)

The frontend includes a fallback report scaler (`scaleReportTo13440Gallons` in `src/utils/sanitize.ts`) that detects legacy `13,000 gal` HTML reports and scales recommended chemical fluid-ounce and weight doses proportionally (`13440 / 13000`). Once the Apps Script backend emits `13,440 gal` directly, the scaler acts as a clean no-op.

## 8. Installed Equipment Schedule

| System | Model / Specification | Replacement / Maintenance |
| --- | --- | --- |
| Water Monitor | WaterGuru SENSE S2 (daily test 10:30 AM PT) | WaterGuru Cassette C5+ (3-pack) |
| Sanitation (AOP) | Jandy JAOPX200 Ozone + UV (215 mg/hr, no salt) | 2x Jandy Kit R0991800 UV lamps |
| Cartridge Filter | Jandy CL460 (460 sq. ft., 150 GPM max) | 4x Jandy R0554600 replacement cartridges |
| Heater | Jandy JXiQ400NK (400,000 BTU Natural Gas) | Annual burner & header inspection; 10–15 min cooldown before stopping pump |
| Automation & Valves | Jandy AquaLink RS (6612F) + iAquaLink 3.0 (iQ30) | 2x Jandy JVA2444 24 VAC valve actuators; annual 9V backup battery |
| Variable-Speed Pump | Century M48AB29A04 / Hayward SP3220Z1ECM3 (2.70 THP) | 24/7 low-speed laminar spillover + 10:00 AM 1-hr Clean Mode + 30-min evening dosing mix |

## 9. Chemical Dosing Safety Protocol

1. **Start in Cleaning Mode (5:00 PM – 10:00 PM Standard Window):** Tap **Start Adding Chemicals** on the Cleaning Mode card to review the prep steps—switch the pool into **Cleaning Mode** (high-speed pump circulation) before adding chemicals and keep it running for **30 minutes after** your final addition so doses disperse immediately away from Spring 2026 plaster and equipment, then blend overnight via 24/7 laminar spillover.
2. **Pre-Dissolve / Pre-Dilute Every Chemical Separately:** Every chemical entering this pool—liquid or granular (including Muriatic Acid, 12.5% Liquid Chlorine, Soda Ash, Baking Soda, Calcium Chloride, Liquid Stabilizer, and Granular Boric Acid)—must be pre-dissolved or pre-diluted separately in a **5-gallon bucket of pool water first** (always add chemical to water, never water to chemical), poured slowly in front of active wall return jets, and followed by thoroughly rinsing the bucket.
3. **Mandatory Inter-Step Wait Windows:**
   - **Muriatic Acid ↔ Liquid Chlorine — Wait 30 min (Mandatory):** Run pump on high so pH circulates and stabilizes before adding Liquid Chlorine; rinse bucket thoroughly. Never mix or pour in the same spot to prevent toxic chlorine gas.
   - **pH / Alkalinity Raisers (Soda Ash or Baking Soda) ↔ Calcium Chloride — Wait 4 hours:** Maintain pump circulation for 4 hours between alkalinity/pH raisers and Calcium Chloride to prevent cloudy calcium carbonate precipitation and scale.
   - **All Other Separate Chemical Additions — Wait 30 min:** Maintain high-speed circulation for 30 minutes between separate chemicals so concentrated plumes fully disperse.
4. **Verify Suspicious, Low-Flow, or Pre-Mix / Unblended Readings:** Hold corrective dosing on readings flagged `Pre-Mix / Unblended` (logged after a 5:00–10:00 PM dose and before the next 10:30 AM post-Clean test), `Suspicious`, or `Low Flow` (`flow ≤ 2`, pH outside `6.6–8.4`, or `FC > 12 ppm`) until the next 10:30 AM post-Clean cycle test completes or skimmer flow/cassette seating is verified.
5. **While Waiting / Final Step (If Time Allows):** Skim floating leaves and surface debris with the leaf net, and brush pool walls, steps, and tile line if time allows—placed during the wait window between Step 1 and Step 2 when multiple doses exist (or after Step 1 for a single-dose plan) to protect Free Chlorine, dislodge biofilm/algae/scale, and help circulate freshly added chemicals.
