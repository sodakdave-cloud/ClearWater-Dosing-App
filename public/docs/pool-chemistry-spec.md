# ClearWater Dosing — Pool Chemistry & Equipment Specification

## 1. Pool Profile

- **Location:** Las Vegas, NV (high UV exposure, hard municipal fill water, seasonal temperature swings)
- **Geometry:** Uniform-depth outdoor plaster pool with spa-to-pool spillover
- **Calibrated Volume:** **13,440 gallons** (updated from legacy 13,000-gallon estimate)
- **Pool Comparison Benchmarks:** Compared in-app against a standard DIY pool (no Ozone/UV, Borates, or WaterGuru) and a standard Las Vegas weekly pool cleaning service

## 2. Target Chemistry Ranges

| Parameter | Target Range | Ideal | Primary Chemical / Control |
| --- | --- | --- | --- |
| Free Chlorine (Winter < 65°F) | 1.0–3.0 ppm | 1.2–3.0 ppm (top off to 2.5–3.0 ppm) | 12.5% Hasachlor Liquid Chlorine + Jandy AOP |
| Free Chlorine (Summer ≥ 80°F) | 2.5–4.5 ppm | 3.5 ppm (4.5 ppm top-off after sunset) | 12.5% Hasachlor Liquid Chlorine + Jandy AOP |
| pH | 7.2–7.7 (Target) | 7.5–7.7 | 31.45% Muriatic Acid |
| Carbonate Alkalinity | 70–100 ppm | 80 ppm | Baking Soda (up) / Muriatic Acid (down) |
| Calcium Hardness (CH) | 240–300 ppm | 270 ppm | Calcium Chloride / Partial Drain |
| Cyanuric Acid (CYA) | 30–50 ppm | ~30 ppm Winter · 40–45 ppm Summer | Stabilizer / Dilution |
| Langelier Saturation Index (LSI) | -0.30 to +0.30 | 0.00 | Balanced via pH, Temp, CH, Carb Alk |
| Borate Buffer | 50 ppm | 50 ppm | Granular Boric Acid |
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
| Heater | Jandy JXiQ400NK (400,000 BTU Natural Gas) | Annual burner & header inspection |
| Automation & Valves | Jandy AquaLink RS (6612F) + iAquaLink 3.0 (iQ30) | 2x Jandy JVA2444 24 VAC valve actuators |
| Variable-Speed Pump | Century M48AB29A04 / Hayward SP3220Z1ECM3 (2.70 THP) | Scheduled Clean Mode aligned with WaterGuru test window |

## 6. Chemical Dosing Safety Protocol

1. Always verify the variable-speed pump is actively circulating before adding chemicals.
2. Never mix 12.5% liquid chlorine and 31.45% muriatic acid, and never pour them in the same spot.
3. Add chemicals separately in front of a deep-end return jet and wait 20–30 minutes of full circulation between additions.
4. Ignore dosing recommendations on readings flagged `Suspicious` or `Low Flow` until skimmer flow and cassette seating are verified.
