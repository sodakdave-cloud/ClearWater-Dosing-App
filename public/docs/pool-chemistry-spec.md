# ClearWater Dosing — Pool Chemistry & Equipment Specification

## 1. Pool Profile

- **Location:** Las Vegas, NV (high UV exposure, hard municipal fill water, seasonal temperature swings)
- **Geometry:** Uniform-depth outdoor plaster pool with spa-to-pool spillover
- **Calibrated Volume:** **13,440 gallons** (updated from legacy 13,000-gallon estimate)
- **Pool Comparison Benchmarks:** Compared in-app against a standard DIY pool (no Ozone/UV, Borates, or WaterGuru) and a standard Las Vegas weekly pool cleaning service

## 2. Target Chemistry Ranges

| Parameter | Target Range | Ideal | Primary Chemical / Control |
| --- | --- | --- | --- |
| Free Chlorine (Winter < 65°F) | 1.0–3.0 ppm | 1.2–3.0 ppm (top off to 2.8 ppm) | 12.5% Hasachlor Liquid Chlorine + Jandy AOP |
| Free Chlorine (Summer ≥ 80°F) | 2.5–4.5 ppm | 3.5 ppm (4.5 ppm top-off after sunset) | 12.5% Hasachlor Liquid Chlorine + Jandy AOP |
| pH | 7.2–7.7 (Target) | 7.5–7.7 | 31.45% Muriatic Acid (down) / Soda Ash (up) |
| Carbonate Alkalinity | 70–100 ppm | 80 ppm | Baking Soda (up) / Muriatic Acid (down) |
| Calcium Hardness (CH) | 240–300 ppm | 270 ppm | Calcium Chloride 77% / Partial Drain |
| Cyanuric Acid (CYA) | 30–50 ppm | ~35 ppm Winter · 45 ppm Summer | Liquid Stabilizer / Partial Dilution |
| Langelier Saturation Index (LSI) | -0.30 to +0.30 | 0.00 | Balanced via pH, Temp, CH, Carb Alk |
| Borate Buffer | 40–60 ppm | 50 ppm | Granular Boric Acid (pre-dissolved) |
| Water Temperature Thresholds | Cold Guard < 65°F · Summer ≥ 80°F (4 consecutive days) | — | Drives seasonal FC targets & cold-water safeguards |
| Skimmer Flow | > 2 (normal) | 8–15 | Align Clean Mode with WaterGuru test window |

## 3. Carbonate Alkalinity Adjustment

Raw WaterGuru Total Alkalinity (`ta`) includes alkalinity contributions from Cyanuric Acid (`cya`) and the 50 ppm Borate buffer. ClearWater tracks **Carbonate Alkalinity (`carbAlk`)** as the primary LSI and alkalinity control metric, while plotting raw `ta` as a dashed reference line on the Alkalinity chart.

## 4. Volume Scaling Safeguard (`13,440 gal`)

The frontend includes a fallback report scaler (`scaleReportTo13440Gallons` in `src/utils/sanitize.ts`) that detects legacy `13,000 gal` HTML reports and scales recommended chemical fluid-ounce and weight doses proportionally (`13440 / 13000`). Once the Apps Script backend emits `13,440 gal` directly, the scaler acts as a clean no-op.

## 5. Installed Equipment Schedule

| System | Model / Specification | Replacement / Maintenance |
| --- | --- | --- |
| Water Monitor | WaterGuru SENSE S2 | WaterGuru Cassette C5+ (3-pack) |
| Sanitation (AOP) | Jandy JAOPX200 Ozone + UV (215 mg/hr) | 2x Jandy Kit R0991800 UV lamps |
| Cartridge Filter | Jandy CL460 (460 sq. ft., 150 GPM max) | 4x Jandy R0554600 replacement cartridges |
| Heater | Jandy JXiQ400NK (400,000 BTU Natural Gas) | Annual burner & header inspection; 10–15 min cooldown before stopping pump |
| Automation & Valves | Jandy AquaLink RS (6612F) + iAquaLink 3.0 (iQ30) | 2x Jandy JVA2444 24 VAC valve actuators; annual 9V backup battery |
| Variable-Speed Pump | Century M48AB29A04 / Hayward SP3220Z1ECM3 (2.70 THP) | Scheduled Clean Mode aligned with WaterGuru test window |

## 6. Chemical Dosing Safety Protocol

1. **Start in Cleaning Mode:** Always switch the pool into **Cleaning Mode** (high-speed pump circulation) before pre-dissolving or adding any chemicals so doses disperse immediately away from plaster surfaces and equipment.
2. **Pre-Dissolve / Pre-Dilute Every Chemical Separately:** Every chemical entering this pool—liquid or granular (including Muriatic Acid, 12.5% Liquid Chlorine, Soda Ash, Baking Soda, Calcium Chloride, Liquid Stabilizer, and Granular Boric Acid)—must be pre-dissolved or pre-diluted separately in a **5-gallon bucket of pool water first** (always add chemical to water, never water to chemical), poured slowly in front of active wall return jets, and followed by thoroughly rinsing the bucket.
3. **Mandatory Inter-Step Wait Windows:**
   - **Muriatic Acid ↔ Liquid Chlorine — Wait 30 min (Mandatory):** Never mix or pour in the same spot; maintain high-speed circulation for at least 30 minutes between additions to prevent toxic chlorine gas.
   - **pH / Alkalinity Raisers (Soda Ash or Baking Soda) ↔ Calcium Chloride — Wait 4 hours:** Maintain pump circulation for 4 hours between alkalinity/pH raisers and Calcium Chloride to prevent cloudy calcium carbonate precipitation and scale.
   - **All Other Separate Chemical Additions — Wait 30 min:** Maintain high-speed circulation for 30 minutes between separate chemicals so concentrated plumes fully disperse.
4. **Verify Suspicious or Low-Flow Readings:** Hold dosing on readings flagged `Suspicious` or `Low Flow` (`flow ≤ 2`, pH outside `6.6–8.4`, or `FC > 12 ppm`) until skimmer flow and WaterGuru C5+ cassette seating are verified.
5. **While Waiting / Final Step (If Time Allows):** When multiple dosing steps are scheduled, skim floating leaves and debris with the leaf net and brush pool walls, steps, and tile line during the wait window between Step 1 and Step 2 (or after Step 1 for a single-dose plan) to protect Free Chlorine, dislodge biofilm/algae/scale, and help circulate freshly added chemicals.
