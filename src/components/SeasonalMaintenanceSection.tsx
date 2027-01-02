import { useMemo, useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  Ban,
  Bell,
  BellOff,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Pencil,
  RotateCcw,
  ShieldAlert,
  Tv,
} from 'lucide-react';
import type { MaintenanceCompletionRecord } from '../services/reorderApi';
import type { ContentEditTarget } from '../utils/contentOverrides';
import { formatSkippedText, isSkippedText, stripSkippedPrefix } from '../utils/skippedStatus';
import {
  addDaysToYmd,
  evaluateAllMaintenanceReminders,
  formatShortYmd,
  getPacificYMD,
  type MaintenanceReminderConfig,
  type MaintenanceReminderMap,
} from '../utils/maintenanceReminders';
import { toSafeHttpUrl } from '../utils/sanitize';
import {
  formatPoolTimestamp,
  pacificDateTimeLocalToISO,
  parseTimestampMs,
  POOL_TIME_ZONE,
  toPacificDateTimeLocalValue,
} from '../utils/time';

export interface SeasonalTaskItem {
  id: string;
  title: string;
  description: string;
  cadence?: string;
  whyItMatters: string;
  instructions: string[];
  videoUrl: string;
  videoTitle: string;
}

export interface SeasonGroup {
  id: string;
  title: string;
  months: string;
  badgeClass: string;
  tasks: SeasonalTaskItem[];
}

const FILTER_CARTRIDGE_STEPS = [
  'Turn off the pool pump and automation schedule (or flip the main pump circuit breaker off) so the pump cannot auto-start.',
  'Open the air-relief valve on top of the Jandy filter tank to bleed off all internal pressure, then remove the bottom drain plug to empty the tank.',
  'Loosen the safety lock nut on the stainless clamp band, lift off the clamp ring, and set the upper tank shell aside cleanly.',
  'Lift the top manifold off and pull all 4 Jandy R0554600 cartridges straight up out of the lower tank.',
  'Using a standard garden hose with a spray nozzle (never a pressure washer), spray downward at a 45° angle between every pleat from top to bottom until runoff runs clear.',
  'Inspect cartridge bands for tears, rinse debris out of the lower tank, wipe the large tank O-ring clean, and apply a light coat of silicone pool lube.',
  'Re-seat all 4 cartridges and the top manifold squarely, replace the upper shell, tighten the clamp ring evenly (tapping gently around the band), reinstall the drain plug, and leave the air-relief valve open.',
  'Restore power, start the pump on high speed, and close the air-relief valve once a steady stream of water shoots out. Note your clean starting filter PSI.',
];

const UV_SLEEVE_STEPS = [
  'Shut off the pool pump and turn off the circuit breaker feeding the Jandy JAOPX200 AOP unit. Allow 10–15 minutes for the UV-C lamps to cool.',
  'Close any isolation valves (or relieve line pressure) so pool water does not flood out when the quartz sleeve assembly is opened.',
  'Remove the protective enclosure cap, unplug the UV-C lamp wiring connectors, and gently slide both lamps straight out onto a clean, dry towel.',
  'Loosen the quartz sleeve retaining nut carefully and slide the glass quartz sleeve straight out of the chamber — handle gently, as quartz cracks easily.',
  'Wipe away white calcium film using a soft lint-free cloth dampened with white vinegar or mild diluted descaler (never use scouring pads or abrasives that scratch the glass).',
  'Rinse the sleeve thoroughly with clean water, then wipe the exterior with isopropyl alcohol and handle with clean gloves so skin oils do not bake onto the glass.',
  'Inspect the quartz sealing O-rings, apply a thin film of pool-safe silicone lube, slide the sleeve back in, and tighten the retaining nut hand-tight only (do not over-tighten).',
  'Open valves, restore pump flow, and check carefully for leaks around the seal before re-inserting the UV-C lamps, reconnecting harnesses, closing the cover, and restoring AOP power.',
];

export const SEASONAL_MAINTENANCE_GROUPS: SeasonGroup[] = [
  {
    id: 'spring',
    title: 'Spring',
    months: 'March / April',
    badgeClass: 'cw-season-spring',
    tasks: [
      {
        id: 'spring-filter-rinse',
        title: 'Tear down and hose off filter cartridges',
        description: 'Tear down and hose off all 4 Jandy R0554600 filter cartridges.',
        cadence: 'Twice yearly',
        whyItMatters:
          'Why this matters: Loaded pleats restrict circulation flow, which triggers WaterGuru low-flow flags, starves the JXiQ400NK heater pressure switch, cuts Ozone/UV turnover efficiency, and forces the variable-speed pump to draw more power.',
        instructions: FILTER_CARTRIDGE_STEPS,
        videoUrl: 'https://www.youtube.com/watch?v=lLMM7kWyl8U',
        videoTitle: 'How To Clean A Jandy CL Cartridge Filter (INYOpools)',
      },
      {
        id: 'spring-uv-sleeve',
        title: 'Wipe JAOPX200 UV quartz sleeve',
        description: 'Wipe mineral film off the JAOPX200 UV quartz sleeve.',
        cadence: 'Spring & Fall',
        whyItMatters:
          'Why this matters: Hard Las Vegas water bakes a hazy calcium film onto the quartz sleeve; even light mineral buildup blocks UV-C light from reaching the water, sharply reducing AOP oxidation and increasing chlorine demand.',
        instructions: UV_SLEEVE_STEPS,
        videoUrl: 'https://www.youtube.com/watch?v=912PIM2A9ws',
        videoTitle: 'Pool UV System — Lamp Replacement & Quartz Sleeve Cleaning',
      },
      {
        id: 'spring-uv-lamps',
        title: 'Replace both Kit R0991800 UV-C lamps',
        description: 'Replace both Kit R0991800 UV-C lamps every 12–18 months.',
        cadence: 'Every 12–18 mo',
        whyItMatters:
          'Why this matters: UV-C bulbs continue glowing visible blue long after their germicidal 254 nm output drops off (~9,000–12,000 hours). Swapping both lamps on schedule preserves AOP chloramine destruction so your lower chlorine targets remain safe.',
        instructions: [
          'Switch off the pool pump and turn off the circuit breaker supplying the Jandy JAOPX200 AOP unit. Wait 10–15 minutes so the old lamps cool completely.',
          'Remove the top access enclosure cover on the JAOPX200 housing to expose both UV lamp sockets.',
          'Carefully unplug the electrical harness connectors from both old UV-C lamps and slide both lamps straight out of their quartz sleeves.',
          'Optional: If the quartz sleeves show mineral haze, wipe them clean before inserting the new bulbs.',
          'Put on clean cotton or nitrile gloves — never touch the quartz glass of the new Kit R0991800 lamps with bare fingers (skin oils create hot spots that shorten bulb life).',
          'Slide both new R0991800 UV-C lamps gently into the sleeves until seated, reconnect both wiring harnesses firmly, and reinstall the protective enclosure cover.',
          'Restore power at the breaker, start the pump, and confirm the JAOPX200 status indicator lights show normal UV operation.',
          'Log the lamp swap in Utilities → Equipment History (with warranty date) and dispose of old UV-C lamps at a household hazardous waste / bulb recycling drop-off.',
        ],
        videoUrl: 'https://www.youtube.com/watch?v=U6JCOrdyKvM',
        videoTitle: 'How to Replace a Pool UV Lamp & Quartz Sleeve',
      },
      {
        id: 'spring-ozone-check-valve',
        title: 'Swap one-way ozone check valve',
        description: 'Swap the one-way ozone check valve on the JAOPX200 AOP system.',
        cadence: 'Annually',
        whyItMatters:
          'Why this matters: Ozone gas oxidizes internal check-valve seals over 12 months. A failing check valve lets pressurized pool water back-siphon up the tubing into the JAOPX200 ozone cell, permanently destroying the generator.',
        instructions: [
          'Turn off the pool pump and switch off the JAOPX200 breaker so the return line is depressurized and the ozone cell is unpowered.',
          'Locate the small inline one-way check valve along the flexible ozone tubing running between the JAOPX200 ozone output and the venturi injector on the return pipe.',
          'Check the flow-direction arrow stamped on the old valve body: the arrow MUST point AWAY from the ozone generator and TOWARD the pool return line.',
          'Pull the flexible tubing off both barbed ends of the old check valve. If the tubing ends are stiff, cracked, or brittle, snip off 1/2 inch cleanly (or replace the ozone-rated tubing).',
          'Firmly push the new ozone-rated check valve (Viton/Kynar — never a standard aquarium valve) into the tubing with the directional arrow pointing toward the venturi/water line.',
          'Double-check all hose clamps or friction fits, then restore power and start the pump on high speed.',
          'Inspect the clear tubing for steady vacuum draw toward the venturi and confirm zero water backing up past the check valve toward the JAOPX200 unit.',
        ],
        videoUrl: 'https://www.youtube.com/watch?v=mAeushvVQkE',
        videoTitle: 'How to Replace an Inline Ozone Check Valve',
      },
    ],
  },
  {
    id: 'late-spring',
    title: 'Late Spring',
    months: 'May',
    badgeClass: 'cw-season-late-spring',
    tasks: [
      {
        id: 'late-spring-cya',
        title: 'Resume CYA monitoring & boost stabilizer',
        description:
          'Resume watching CYA once water warms past 65°F–70°F; add 1.5–2 quarts liquid stabilizer (or ~1.1–1.7 lbs granular CYA) to bump CYA from ~30 ppm up to 40–45 ppm.',
        cadence: 'Seasonal',
        whyItMatters:
          'Why this matters: Intense Las Vegas summer UV destroys over half your liquid chlorine within 2 hours if CYA is too low, while exceeding 50 ppm weakens chlorine speed. Holding 40–45 ppm strikes the ideal desert balance.',
        instructions: [
          'Confirm pool water temperature has warmed past 65°F–70°F and check your latest WaterGuru / Taylor CYA reading.',
          'Switch the pool into Cleaning Mode (high-speed circulation) before measuring or adding stabilizer.',
          'Shake the liquid stabilizer jug vigorously for 45–60 seconds (thick stabilizer settles to the bottom).',
          'Pre-dilute the measured dose (1.5–2 quarts for a +10 to +15 ppm lift in 13,440 gal) in a 5-gallon bucket of pool water, rinsing the jug with pool water so none of the thick concentrate is wasted.',
          'Pour the diluted mixture slowly in front of deep-end return jets while walking along the wall, and brush lightly if any milky wisps drift downward.',
          'Keep the pump circulating continuously for at least 4–6 hours (avoid cleaning the filter for 24–48 hours if using granular CYA in a skimmer sock).',
          'Wait 24–48 hours before relying on the updated CYA reading on WaterGuru or a manual turbidity test.',
        ],
        videoUrl: 'https://www.youtube.com/watch?v=S3pJsWMu_Z4',
        videoTitle: 'How to Add Liquid Stabilizer (CYA) to Your Swimming Pool',
      },
      {
        id: 'late-spring-borates',
        title: 'Verify borates with test strips & top off if diluted',
        description:
          'Verify borates with test strips and top off (~1.8 cups boric acid per 1 ppm needed) only if diluted.',
        cadence: 'Annually',
        whyItMatters:
          'Why this matters: A 50 ppm borate buffer locks pH steady against upward drift, cuts muriatic acid usage, suppresses algae growth, and gives water a silky feel. Because borates never evaporate, you only top off after splash-out or draining.',
        instructions: [
          'Dip a dedicated borate test strip (such as LaMotte Insta-Test Borates) into elbow-deep pool water and read against the color chart at the exact timing printed on the bottle.',
          'If your reading is near 50 ppm (45–50 ppm), no addition is needed — log this task complete with your strip result in the notes.',
          'If borates have diluted below ~40–45 ppm, calculate the top-off dose for 13,440 gallons: approximately 1.8 cups of granular boric acid per 1 ppm needed (or follow your ClearWater Dosing Report).',
          'Switch the pool into Cleaning Mode (high-speed pump circulation).',
          'Pre-dissolve the measured granular boric acid in batches inside a 5-gallon bucket of pool water, stirring with a dedicated plastic stirrer until completely dissolved (never pour dry granules directly onto plaster).',
          'Pour the dissolved solution slowly in front of active return jets around the pool perimeter, brushing walls and floor lightly.',
          'Circulate continuously for 4–6 hours and re-verify with a borate strip the next day.',
        ],
        videoUrl:
          'https://www.youtube.com/results?search_query=how+to+add+boric+acid+borates+to+swimming+pool',
        videoTitle: 'YouTube Guides: How to Test & Add Boric Acid (Borates) to a Pool',
      },
    ],
  },
  {
    id: 'summer',
    title: 'Summer',
    months: 'June – August',
    badgeClass: 'cw-season-summer',
    tasks: [
      {
        id: 'summer-clean-mode',
        title: 'Verify daily 10:00 AM Clean Mode & evening dosing mix',
        description:
          'Confirm daily 1-hour high-speed Clean Mode at 10:00 AM (covering the 10:30 AM WaterGuru test) plus 30-min evening Clean Mode after adding chemicals.',
        cadence: 'Summer schedule',
        whyItMatters:
          'Why this matters: WaterGuru SENSE S2 runs its automated daily test at 10:30 AM mid-Clean cycle; running high-speed Clean Mode from 10:00 AM to 11:00 AM homogenizes combined pool and spa water and guarantees strong skimmer flow (> 2) for an accurate baseline.',
        instructions: [
          'Open the Jandy iAquaLink app (or WebTouch portal) and select your Backyard Pool system.',
          'Navigate to Menu → Schedules (or Equipment Schedules) to review all active daily pump and OneTouch schedules.',
          'Confirm daily high-speed Clean Mode is scheduled from 10:00 AM to 11:00 AM Las Vegas PT so the 10:30 AM WaterGuru test runs mid-cycle.',
          'Confirm your evening dosing workflow (5:00 PM – 10:00 PM) includes running high-speed Clean Mode while adding chemicals and for 30 minutes afterward.',
          'Save any schedule corrections, then verify on the next 10:30 AM WaterGuru Log entry that Skimmer Flow reads > 2 and Status shows OK.',
        ],
        videoUrl: 'https://www.youtube.com/watch?v=6lWWQZQfrV4',
        videoTitle: 'Jandy iAquaLink App: How To Program Equipment Schedules',
      },
      {
        id: 'summer-spillover',
        title: 'Verify 24/7 low-speed laminar spa-to-pool spillover',
        description:
          'Keep 24/7 low-speed spa-to-pool spillover flowing smoothly (laminar flow, minimal splashing) so pool and spa stay blended without excess pH rise.',
        cadence: 'Summer schedule',
        whyItMatters:
          'Why this matters: Continuous low-speed laminar spillover blends evening chemical doses (5:00 PM – 10:00 PM) overnight and flushes the connected spa after weekly 2–3 person heated spa sessions, while avoiding heavy splashing that strips CO₂, drives pH upward, or accelerates calcium scale on spillover tile.',
        instructions: [
          'Walk out to the pool during normal low-speed 24/7 filtration and inspect the spa weir.',
          'Confirm water glides over the spillover as a smooth, quiet laminar sheet rather than heavy aerated cascading or bubbling.',
          'If pH creeps up rapidly after weekly heated spa use (spa jet aeration), verify low-speed pump RPM is set gently and 50 ppm borates remain on target.',
          'Monitor your 7-day pH trend on Pool Health Charts to confirm steady buffering and minimal muriatic acid demand.',
        ],
        videoUrl:
          'https://www.youtube.com/results?search_query=pool+spa+spillover+aeration+raises+pH+iAquaLink',
        videoTitle: 'YouTube Guides: Why Spa Spillover Aeration Raises Pool pH',
      },
    ],
  },
  {
    id: 'fall',
    title: 'Fall',
    months: 'October',
    badgeClass: 'cw-season-fall',
    tasks: [
      {
        id: 'fall-uv-sleeve',
        title: 'Wipe UV quartz sleeve after peak summer evaporation',
        description: 'Wipe the JAOPX200 UV quartz sleeve after peak summer evaporation.',
        cadence: 'Spring & Fall',
        whyItMatters:
          'Why this matters: Peak Las Vegas summer evaporation concentrates dissolved calcium fastest on the warm quartz glass; a fall cleaning clears summer mineral film and restores full UV-C transmittance.',
        instructions: UV_SLEEVE_STEPS,
        videoUrl: 'https://www.youtube.com/watch?v=912PIM2A9ws',
        videoTitle: 'Pool UV System — Lamp Replacement & Quartz Sleeve Cleaning',
      },
      {
        id: 'fall-filter-rinse',
        title: 'Hose off all 4 filter cartridges',
        description: 'Tear down and hose off all 4 Jandy R0554600 filter cartridges.',
        cadence: 'Twice yearly',
        whyItMatters:
          'Why this matters: Removing a full summer of desert dust, sunscreen oils, and pollen lowers filter backpressure and ensures strong, reliable water flow for fall/winter spa heating and freeze protection.',
        instructions: FILTER_CARTRIDGE_STEPS,
        videoUrl: 'https://www.youtube.com/watch?v=lLMM7kWyl8U',
        videoTitle: 'How To Clean A Jandy CL Cartridge Filter (INYOpools)',
      },
      {
        id: 'fall-heater-test',
        title: 'Test-fire Jandy JXiQ400NK heater',
        description:
          'Test-fire the Jandy JXiQ400NK 400,000 BTU natural gas heater before cooler evenings.',
        cadence: 'Annually',
        whyItMatters:
          'Why this matters: A brief October test fire catches clogged burner orifices, spider webs, igniter faults, or pressure-switch errors before the first cool night you want to heat the spa—and confirms the VersaFlo bypass actuates smoothly.',
        instructions: [
          'Inspect around the Jandy JXiQ400NK enclosure and exhaust vent to ensure no leaves, cobwebs, or flammable debris are blocking airflow.',
          'Confirm the manual natural gas shutoff valve on the supply line is open and the pool pump is running at high speed (Clean Mode or Spa Mode) with clean filter flow.',
          'Turn the heater ON via iAquaLink (or directly on the JXiQ control panel) and set the target temperature a few degrees above current water temperature.',
          'Listen for the startup sequence: combustion blower purge → hot-surface igniter warm-up → smooth main burner ignition without rumbling, soot, or fault codes on the display.',
          'Let the heater run for 10 minutes and confirm warm water is flowing from the return jets with zero leaks around the header or VersaFlo bypass.',
          'MANDATORY COOLDOWN: Turn the heater OFF and keep high-speed pump circulation running for 10–15 full minutes before slowing or stopping the pump so residual heat never boils inside the heat exchanger.',
        ],
        videoUrl: 'https://www.youtube.com/watch?v=wGaNHS78CM8',
        videoTitle: 'Jandy JXi Pool Heater Startup Sequence & Diagnostics',
      },
    ],
  },
  {
    id: 'winter',
    title: 'Winter',
    months: 'November – February',
    badgeClass: 'cw-season-winter',
    tasks: [
      {
        id: 'winter-backup-battery',
        title: 'Replace AquaLink RS 9V lithium backup battery',
        description:
          'Replace the 9V lithium backup battery inside the AquaLink RS (6612F) Power Center annually.',
        cadence: 'Annually',
        whyItMatters:
          'Why this matters: A healthy 9V lithium backup battery keeps the AquaLink RS real-time clock accurate through winter power outages so freeze protection, 10:00 AM Clean Mode, and your 10:30 AM WaterGuru test window never drift out of sync.',
        instructions: [
          'Turn OFF the main circuit breaker(s) supplying the Jandy AquaLink RS (6612F) Power Center before opening the panel — never work near live high-voltage relays.',
          'Open the outer weather door of the Power Center and unscrew the upper dead-front control bezel to access the main AquaLink RS circuit board (PCB).',
          'Locate the 9V backup battery clip connected to the board (note: ignore the spare plastic "PDA battery" storage holder on the front cover if present).',
          'Disconnect the old 9V battery carefully without tugging the circuit board pins, and snap in a fresh 9V lithium battery matching polarity.',
          'Re-secure the upper bezel cover and close the outer weather door firmly.',
          'Restore power at the main circuit breaker, wait 60 seconds for AquaLink to boot, and verify the Pacific date, time, and active schedules in iAquaLink.',
        ],
        videoUrl: 'https://www.youtube.com/watch?v=Nn8d8e7rRKg',
        videoTitle: 'How To Access the Jandy AquaLink Power Center & PCB (INYOpools)',
      },
      {
        id: 'winter-pump-seals',
        title: 'Inspect pump seals for cold-night drips',
        description:
          'Inspect Hayward SP3220Z1ECM3 wet-end shaft seal and housing O-rings for cold-night drips.',
        cadence: 'Winter check',
        whyItMatters:
          'Why this matters: Cold Las Vegas winter nights shrink rubber O-rings and mechanical shaft seals. Catching a slow drip early lets you replace an inexpensive shaft seal before water seeps into the bearings and ruins the variable-speed motor.',
        instructions: [
          'Inspect the equipment pad on a cool morning while the Hayward SP3220Z1ECM3 pump is running, ideally before any rain or sprinklers dampen the concrete.',
          'Shine a bright flashlight underneath the seam between the black wet-end housing (seal plate) and the motor body — look for active drips, damp wet spots, or white chalky calcium trails.',
          'Check around both threaded pump drain plugs, the union nuts, and the clear strainer lid for weeping water or air bubbles entering the pump basket.',
          'If shutting off the pump to inspect the strainer lid O-ring, wipe the O-ring and groove clean, check for cracks or flattening, and apply a light coat of silicone/PTFE pool lube (never petroleum jelly).',
          'If you spot ANY moisture or white mineral crust dripping between the wet end and motor shaft, plan a mechanical shaft seal replacement right away before motor bearings corrode.',
        ],
        videoUrl: 'https://www.youtube.com/watch?v=Js-c5Eaaarg',
        videoTitle: 'Hayward TriStar Pump Shaft Seal & Motor Inspection (Official Hayward)',
      },
    ],
  },
];

const MANDATORY_HARDWARE_RULES = [
  {
    title: 'Heater Cooldown Window',
    detail:
      'Turn off the JXiQ400NK heater 10–15 minutes before stopping high-speed pump circulation.',
  },
  {
    title: 'Pre-Dilute Chemicals Separately',
    detail: 'Pre-dilute every chemical separately in a 5-gallon bucket of pool water first.',
  },
  {
    title: 'Separate Acid & Chlorine Additions',
    detail: 'Wait 30 minutes between acid and chlorine additions.',
  },
];

function getCurrentPacificYear(): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: POOL_TIME_ZONE,
      year: 'numeric',
    }).formatToParts(new Date());
    const yearStr = parts.find((p) => p.type === 'year')?.value;
    const parsed = yearStr ? parseInt(yearStr, 10) : NaN;
    if (Number.isFinite(parsed) && parsed >= 2020) return parsed;
  } catch {
    // Fallback below
  }
  return new Date().getFullYear();
}

function splitTrailingWord(text: string): { leading: string; lastToken: string } {
  const trimmed = text.trim();
  const lastSpaceIdx = trimmed.lastIndexOf(' ');
  if (lastSpaceIdx < 0) {
    return { leading: '', lastToken: trimmed };
  }
  return {
    leading: trimmed.slice(0, lastSpaceIdx + 1),
    lastToken: trimmed.slice(lastSpaceIdx + 1),
  };
}

interface SeasonalMaintenanceSectionProps {
  completions: MaintenanceCompletionRecord[];
  reminders?: MaintenanceReminderMap;
  onUpdateReminder?: (taskId: string, config: MaintenanceReminderConfig | null) => void;
  isUnlocked: boolean;
  isAdmin?: boolean;
  isBusy: boolean;
  statusMessage: { text: string; isError: boolean } | null;
  contentOverrides?: Record<string, string>;
  onEditContent?: (target: ContentEditTarget) => void;
  onRequestUnlock: () => Promise<boolean>;
  onSaveTask: (params: {
    year: number;
    taskId: string;
    season: string;
    taskTitle: string;
    completedAtISO: string;
    notes: string;
  }) => Promise<boolean>;
  onUndoTask: (params: {
    year: number;
    taskId: string;
    season: string;
    taskTitle: string;
  }) => Promise<boolean>;
  onNavigateEquipment?: () => void;
}

export function SeasonalMaintenanceSection({
  completions,
  reminders = {},
  onUpdateReminder,
  isUnlocked,
  isAdmin = false,
  isBusy,
  statusMessage,
  contentOverrides = {},
  onEditContent,
  onRequestUnlock,
  onSaveTask,
  onUndoTask,
  onNavigateEquipment,
}: SeasonalMaintenanceSectionProps) {
  const currentYear = useMemo(() => getCurrentPacificYear(), []);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [dateTimeVal, setDateTimeVal] = useState<string>(() =>
    toPacificDateTimeLocalValue(new Date())
  );
  const [notesVal, setNotesVal] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [openWhyIds, setOpenWhyIds] = useState<Record<string, boolean>>({});
  const [openInstrIds, setOpenInstrIds] = useState<Record<string, boolean>>({});
  const [openReminderTaskId, setOpenReminderTaskId] = useState<string | null>(null);
  const [openSnoozeTaskId, setOpenSnoozeTaskId] = useState<string | null>(null);
  const [customSnoozeDate, setCustomSnoozeDate] = useState<string>('');
  const [snoozeNotice, setSnoozeNotice] = useState<string | null>(null);
  const [remEnabled, setRemEnabled] = useState<boolean>(true);
  const [remCustomDate, setRemCustomDate] = useState<string>('');
  const [remLeadDays, setRemLeadDays] = useState<number>(0);

  const taskTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of SEASONAL_MAINTENANCE_GROUPS) {
      for (const task of group.tasks) {
        map.set(task.id, task.title);
      }
    }
    return map;
  }, []);

  const reminderSummary = useMemo(
    () => evaluateAllMaintenanceReminders(SEASONAL_MAINTENANCE_GROUPS, completions, reminders),
    [completions, reminders]
  );

  const toggleWhy = (taskId: string) => {
    setOpenWhyIds((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  const toggleInstructions = (taskId: string) => {
    setOpenInstrIds((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  const toggleReminderEditor = (taskId: string) => {
    setOpenSnoozeTaskId(null);
    if (openReminderTaskId === taskId) {
      setOpenReminderTaskId(null);
      return;
    }
    const existing = reminders[taskId];
    setRemEnabled(existing?.enabled !== false);
    setRemCustomDate(existing?.customDateISO ?? '');
    setRemLeadDays(existing?.leadDays ?? 0);
    setOpenReminderTaskId(taskId);
  };

  const toggleSnoozePopover = (taskId: string) => {
    setOpenReminderTaskId(null);
    if (openSnoozeTaskId === taskId) {
      setOpenSnoozeTaskId(null);
      return;
    }
    const existing = reminders[taskId];
    const defaultDate = existing?.snoozedUntilISO || addDaysToYmd(getPacificYMD().iso, 7);
    setCustomSnoozeDate(defaultDate);
    setOpenSnoozeTaskId(taskId);
  };

  const handleSaveReminder = (taskId: string) => {
    if (!onUpdateReminder) return;
    const existing = reminders[taskId];
    onUpdateReminder(taskId, {
      enabled: remEnabled,
      ...(remCustomDate.trim() ? { customDateISO: remCustomDate.trim() } : {}),
      ...(remLeadDays > 0 ? { leadDays: remLeadDays } : {}),
      ...(existing?.snoozedUntilISO ? { snoozedUntilISO: existing.snoozedUntilISO } : {}),
    });
    setOpenReminderTaskId(null);
    setSnoozeNotice(`Saved reminder settings for ${taskTitleById.get(taskId) || 'maintenance item'}.`);
  };

  const handleSnoozeReminder = (taskId: string, days: number) => {
    if (!onUpdateReminder) return;
    const existing = reminders[taskId];
    const todayIso = getPacificYMD().iso;
    const targetYmd = addDaysToYmd(todayIso, days);
    onUpdateReminder(taskId, {
      enabled: true,
      ...(existing?.customDateISO ? { customDateISO: existing.customDateISO } : {}),
      ...(existing?.leadDays ? { leadDays: existing.leadDays } : {}),
      snoozedUntilISO: targetYmd,
    });
    setOpenReminderTaskId(null);
    setOpenSnoozeTaskId(null);
    setSnoozeNotice(
      `Snoozed "${taskTitleById.get(taskId) || 'maintenance item'}" for ${days} days (until ${formatShortYmd(targetYmd)}).`
    );
  };

  const handleSnoozeUntilDate = (taskId: string, targetYmd: string) => {
    if (!onUpdateReminder || !/^\d{4}-\d{2}-\d{2}$/.test(targetYmd)) return;
    const existing = reminders[taskId];
    onUpdateReminder(taskId, {
      enabled: true,
      ...(existing?.customDateISO ? { customDateISO: existing.customDateISO } : {}),
      ...(existing?.leadDays ? { leadDays: existing.leadDays } : {}),
      snoozedUntilISO: targetYmd,
    });
    setOpenReminderTaskId(null);
    setOpenSnoozeTaskId(null);
    setSnoozeNotice(
      `Snoozed "${taskTitleById.get(taskId) || 'maintenance item'}" until ${formatShortYmd(targetYmd)}.`
    );
  };

  const handleClearSnooze = (taskId: string) => {
    if (!onUpdateReminder) return;
    const existing = reminders[taskId];
    onUpdateReminder(taskId, {
      enabled: existing?.enabled !== false,
      ...(existing?.customDateISO ? { customDateISO: existing.customDateISO } : {}),
      ...(existing?.leadDays ? { leadDays: existing.leadDays } : {}),
    });
    setOpenSnoozeTaskId(null);
    setSnoozeNotice(`Cleared snooze for "${taskTitleById.get(taskId) || 'maintenance item'}".`);
  };

  const handleResetReminder = (taskId: string) => {
    if (!onUpdateReminder) return;
    onUpdateReminder(taskId, null);
    setOpenReminderTaskId(null);
    setOpenSnoozeTaskId(null);
    setSnoozeNotice(`Reset reminder to default for "${taskTitleById.get(taskId) || 'maintenance item'}".`);
  };

  const availableYears = useMemo(() => {
    const set = new Set<number>([currentYear - 1, currentYear, currentYear + 1]);
    for (const rec of completions) {
      if (Number.isFinite(rec.year) && rec.year >= 2020) {
        set.add(rec.year);
      }
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [completions, currentYear]);

  const completionsForYear = useMemo(() => {
    const map = new Map<string, MaintenanceCompletionRecord>();
    for (const rec of completions) {
      if (rec.year === selectedYear) {
        map.set(rec.taskId, rec);
      }
    }
    return map;
  }, [completions, selectedYear]);

  const completionsLast365ByTaskId = useMemo(() => {
    const nowMs = Date.now();
    const cutoffMs = nowMs - 365 * 24 * 60 * 60 * 1000;
    const maxFutureMs = nowMs + 24 * 60 * 60 * 1000;
    const dateFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: POOL_TIME_ZONE,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    const grouped = new Map<
      string,
      Array<{
        ts: number;
        shortDate: string;
        fullLabel: string;
        skipped: boolean;
        completedBy?: string;
      }>
    >();

    for (const rec of completions) {
      const ts = parseTimestampMs(rec.completedAtISO);
      if (ts === null || ts < cutoffMs || ts > maxFutureMs) continue;
      const list = grouped.get(rec.taskId) ?? [];
      list.push({
        ts,
        shortDate: dateFmt.format(new Date(ts)),
        fullLabel: formatPoolTimestamp(ts, rec.completedAtISO),
        skipped: isSkippedText(rec.notes),
        completedBy: rec.completedBy,
      });
      grouped.set(rec.taskId, list);
    }

    for (const [, list] of grouped) {
      list.sort((a, b) => b.ts - a.ts);
    }

    return grouped;
  }, [completions]);

  const dueTaskEntries = useMemo(() => {
    if (selectedYear !== currentYear) return [];
    const lookup = new Map<string, { group: SeasonGroup; task: SeasonalTaskItem }>();
    for (const group of SEASONAL_MAINTENANCE_GROUPS) {
      for (const task of group.tasks) {
        lookup.set(task.id, { group, task });
      }
    }
    const items: Array<{ group: SeasonGroup; task: SeasonalTaskItem }> = [];
    for (const dueEval of reminderSummary.dueItems) {
      if (completionsForYear.has(dueEval.taskId)) continue;
      const found = lookup.get(dueEval.taskId);
      if (found) {
        items.push(found);
      }
    }
    return items;
  }, [selectedYear, currentYear, reminderSummary.dueItems, completionsForYear]);

  const promotedDueTaskIds = useMemo(
    () => new Set(dueTaskEntries.map((entry) => entry.task.id)),
    [dueTaskEntries]
  );

  const totalTasks = useMemo(
    () => SEASONAL_MAINTENANCE_GROUPS.reduce((sum, group) => sum + group.tasks.length, 0),
    []
  );
  const completedCount = useMemo(() => {
    let count = 0;
    for (const group of SEASONAL_MAINTENANCE_GROUPS) {
      for (const task of group.tasks) {
        if (completionsForYear.has(task.id)) count += 1;
      }
    }
    return count;
  }, [completionsForYear]);

  const handleOpenEditor = async (task: SeasonalTaskItem, existing?: MaintenanceCompletionRecord) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setLocalError(null);
    setDateTimeVal(toPacificDateTimeLocalValue(existing ? existing.completedAtISO : new Date()));
    setNotesVal(stripSkippedPrefix(existing?.notes));
    setEditingTaskId(task.id);
  };

  const handleSave = async (group: SeasonGroup, task: SeasonalTaskItem, skipped = false) => {
    const iso = pacificDateTimeLocalToISO(dateTimeVal);
    if (!iso) {
      setLocalError('Please enter a valid Pacific Time date and time.');
      return;
    }
    setLocalError(null);
    const finalNotes = skipped ? formatSkippedText(notesVal) : stripSkippedPrefix(notesVal);
    const ok = await onSaveTask({
      year: selectedYear,
      taskId: task.id,
      season: `${group.title} (${group.months})`,
      taskTitle: task.title,
      completedAtISO: iso,
      notes: finalNotes,
    });
    if (ok) {
      setEditingTaskId(null);
      setNotesVal('');
    }
  };

  const handleUndo = async (group: SeasonGroup, task: SeasonalTaskItem) => {
    if (!isUnlocked) {
      const ok = await onRequestUnlock();
      if (!ok) return;
    }
    setLocalError(null);
    const ok = await onUndoTask({
      year: selectedYear,
      taskId: task.id,
      season: `${group.title} (${group.months})`,
      taskTitle: task.title,
    });
    if (ok && editingTaskId === task.id) {
      setEditingTaskId(null);
    }
  };

  const renderTaskCard = (
    group: SeasonGroup,
    task: SeasonalTaskItem,
    opts?: { showSeasonPill?: boolean; isPromotedDue?: boolean }
  ) => {
    const completion = completionsForYear.get(task.id);
    const isSkipped = Boolean(completion && isSkippedText(completion.notes));
    const displayNote = stripSkippedPrefix(completion?.notes);
    const isEditing = editingTaskId === task.id;
    const isWhyOpen = Boolean(openWhyIds[task.id]);
    const isInstrOpen = Boolean(openInstrIds[task.id]);
    const isReminderOpen = openReminderTaskId === task.id;
    const isSnoozeOpen = openSnoozeTaskId === task.id;
    const remEval = reminderSummary.byTaskId[task.id];
    const showDueHighlight =
      selectedYear === currentYear &&
      !completion &&
      (remEval?.status === 'due' || remEval?.status === 'overdue');
    const canQuickSnooze =
      isUnlocked &&
      Boolean(onUpdateReminder) &&
      selectedYear === currentYear &&
      !completion &&
      remEval?.enabled !== false;
    const isSnoozed = remEval?.status === 'snoozed';
    const completedLabel = completion
      ? formatPoolTimestamp(completion.completedAtISO, completion.completedAtISO)
      : '';
    const last365Entries = completionsLast365ByTaskId.get(task.id) ?? [];
    const { leading, lastToken } = splitTrailingWord(task.title);

    return (
      <div
        key={`${opts?.isPromotedDue ? 'due-' : ''}${task.id}`}
        className={`cw-maint-task-card${completion ? (isSkipped ? ' skipped' : ' completed') : ''}${showDueHighlight ? (remEval?.status === 'overdue' ? ' is-overdue' : ' is-due') : ''}${opts?.isPromotedDue ? ' is-promoted-due' : ''}${isWhyOpen ? ' cw-maint-why-open' : ''}${isInstrOpen ? ' cw-maint-instr-open' : ''}`}
      >
        <div className="cw-maint-task-main">
          <div className="cw-maint-task-head">
            <div className="cw-maint-task-title-wrap">
              {opts?.showSeasonPill && (
                <span className={`cw-season-badge cw-season-badge-sm ${group.badgeClass}`}>
                  {group.title} &middot; {group.months}
                </span>
              )}
              <span className="cw-maint-task-title">
                {leading}
                <span className="cw-inline-info-tail">
                  {lastToken}
                  <button
                    type="button"
                    className={`cw-card-info-btn${isWhyOpen ? ' is-open' : ''}`}
                    aria-expanded={isWhyOpen}
                    aria-label={`Why ${task.title} matters`}
                    title={isWhyOpen ? 'Hide why it matters' : 'Why this matters'}
                    onClick={() => toggleWhy(task.id)}
                  >
                    i
                  </button>
                </span>
              </span>
              {task.cadence && <span className="cw-maint-cadence">{task.cadence}</span>}
              {selectedYear === currentYear && remEval && !completion && (
                <span
                  className={`cw-maint-status-pill is-${remEval.status}`}
                  title={remEval.detailText}
                >
                  {(remEval.status === 'due' || remEval.status === 'overdue') && (
                    <AlertTriangle size={11} aria-hidden="true" />
                  )}
                  <span>{remEval.badgeText}</span>
                </span>
              )}
            </div>

            {!isEditing && !completion && (
              <button
                type="button"
                className={`cw-mark-complete-btn cw-maint-action-btn${!isUnlocked ? ' is-guest-disabled' : ''}`}
                disabled={isBusy || !isUnlocked}
                aria-disabled={!isUnlocked || undefined}
                title={!isUnlocked ? 'Sign in to mark complete' : undefined}
                onClick={() => {
                  if (!isUnlocked) return;
                  void handleOpenEditor(task);
                }}
              >
                <Check size={15} aria-hidden="true" />
                Mark Complete
              </button>
            )}
          </div>

          <p className="cw-maint-task-desc">{task.description}</p>

          <div className="cw-maint-history-365" aria-label="Completed dates in the last 365 days">
            <CalendarDays size={13} aria-hidden="true" className="cw-maint-history-icon" />
            <span className="cw-maint-history-label">Completed (Last 365d):</span>
            {last365Entries.length > 0 ? (
              <div className="cw-maint-history-pills">
                {last365Entries.map((entry, idx) => (
                  <span
                    key={`${entry.ts}-${idx}`}
                    className={`cw-maint-history-pill${entry.skipped ? ' is-skipped' : ''}`}
                    title={`${entry.skipped ? 'Skipped' : 'Completed'} · ${entry.fullLabel}${entry.completedBy ? ` · by ${entry.completedBy}` : ''}`}
                  >
                    {entry.shortDate}
                    {entry.skipped ? ' (Skipped)' : ''}
                  </span>
                ))}
              </div>
            ) : (
              <span className="cw-maint-history-none">None</span>
            )}
          </div>

          <div className="cw-maint-tools-row">
            <button
              type="button"
              className={`cw-instructions-btn cw-maint-instr-btn${isInstrOpen ? ' is-open' : ''}`}
              aria-expanded={isInstrOpen}
              onClick={() => toggleInstructions(task.id)}
            >
              {isInstrOpen ? 'Hide Instructions' : 'Instructions'}
            </button>
            {(() => {
              const videoKey = `maint-video:${task.id}`;
              const effectiveVideoUrl =
                toSafeHttpUrl(contentOverrides[videoKey]) || task.videoUrl;
              return (
                <span className="cw-maint-video-group">
                  <a
                    href={effectiveVideoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cw-maint-video-link"
                    title={task.videoTitle}
                    aria-label={`Watch YouTube video: ${task.videoTitle}`}
                  >
                    <Tv size={14} aria-hidden="true" />
                    <span>YouTube Video</span>
                  </a>
                  {isAdmin && onEditContent && (
                    <button
                      type="button"
                      className="cw-admin-edit-pencil cw-admin-edit-pencil-visible cw-maint-video-edit-btn"
                      title={`Edit YouTube link for ${task.title} (Admin)`}
                      aria-label={`Edit YouTube link for ${task.title}`}
                      onClick={() =>
                        onEditContent({
                          key: videoKey,
                          label: `${task.title} — YouTube Video Link`,
                          kind: 'url',
                          currentValue: effectiveVideoUrl,
                          defaultValue: task.videoUrl,
                        })
                      }
                    >
                      <Pencil size={12} aria-hidden="true" />
                    </button>
                  )}
                </span>
              );
            })()}
            {canQuickSnooze && (
              <button
                type="button"
                className={`cw-maint-snooze-trigger${isSnoozeOpen ? ' is-open' : ''}${isSnoozed ? ' is-active' : ''}`}
                aria-expanded={isSnoozeOpen}
                onClick={() => toggleSnoozePopover(task.id)}
              >
                <AlarmClock size={13} aria-hidden="true" />
                <span>{isSnoozed ? 'Snoozed' : 'Snooze'}</span>
              </button>
            )}
            {isUnlocked && onUpdateReminder && (
              <button
                type="button"
                className={`cw-maint-reminder-btn${isReminderOpen ? ' is-open' : ''}${remEval?.enabled === false ? ' is-muted' : ''}`}
                aria-expanded={isReminderOpen}
                onClick={() => toggleReminderEditor(task.id)}
              >
                {remEval?.enabled === false ? (
                  <BellOff size={13} aria-hidden="true" />
                ) : (
                  <Bell size={13} aria-hidden="true" />
                )}
                <span>
                  {remEval?.enabled === false
                    ? 'Reminder Off'
                    : remEval?.isCustomDate
                      ? `Reminder: ${remEval.dueDateLabel.replace('Target ', '')}`
                      : 'Reminder'}
                </span>
              </button>
            )}
          </div>

          {canQuickSnooze && isSnoozeOpen && (
            <div className="cw-maint-snooze-panel" role="region" aria-label={`Snooze ${task.title}`}>
              <div className="cw-maint-snooze-quick-row">
                <span className="cw-maint-snooze-kicker">Snooze reminder:</span>
                <button
                  type="button"
                  className="cw-maint-snooze-btn"
                  onClick={() => handleSnoozeReminder(task.id, 3)}
                >
                  3 days
                </button>
                <button
                  type="button"
                  className="cw-maint-snooze-btn"
                  onClick={() => handleSnoozeReminder(task.id, 7)}
                >
                  7 days
                </button>
                <button
                  type="button"
                  className="cw-maint-snooze-btn"
                  onClick={() => handleSnoozeReminder(task.id, 14)}
                >
                  14 days
                </button>
                <button
                  type="button"
                  className="cw-maint-snooze-btn"
                  onClick={() => handleSnoozeReminder(task.id, 30)}
                >
                  30 days
                </button>
                {isSnoozed && (
                  <button
                    type="button"
                    className="cw-maint-snooze-btn is-clear"
                    onClick={() => handleClearSnooze(task.id)}
                  >
                    Clear Snooze
                  </button>
                )}
              </div>
              <div className="cw-maint-snooze-custom-row">
                <label className="cw-maint-snooze-date-label">
                  <span>Or until date:</span>
                  <input
                    type="date"
                    value={customSnoozeDate}
                    min={addDaysToYmd(getPacificYMD().iso, 1)}
                    onChange={(e) => setCustomSnoozeDate(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="cw-dose-save-btn cw-maint-snooze-apply"
                  disabled={!customSnoozeDate}
                  onClick={() => handleSnoozeUntilDate(task.id, customSnoozeDate)}
                >
                  Apply
                </button>
                <button
                  type="button"
                  className="cw-dose-cancel-btn cw-maint-snooze-apply"
                  onClick={() => setOpenSnoozeTaskId(null)}
                >
                  Close
                </button>
              </div>
            </div>
          )}

          {isUnlocked && isReminderOpen && onUpdateReminder && (
            <div className="cw-maint-reminder-panel">
              <div className="cw-maint-reminder-head">
                <strong>Reminder Settings</strong>
                <span className="cw-maint-reminder-sub">{remEval?.detailText}</span>
              </div>
              <div className="cw-maint-reminder-controls">
                <label className="cw-maint-reminder-toggle">
                  <input
                    type="checkbox"
                    checked={remEnabled}
                    onChange={(e) => setRemEnabled(e.target.checked)}
                  />
                  <span>Show warning icon on Utilities &rarr; Maintenance when due</span>
                </label>
                <div className="cw-maint-reminder-grid">
                  <label className="cw-maint-reminder-field">
                    <span>Custom target date (optional)</span>
                    <input
                      type="date"
                      value={remCustomDate}
                      disabled={!remEnabled}
                      onChange={(e) => setRemCustomDate(e.target.value)}
                    />
                  </label>
                  <label className="cw-maint-reminder-field">
                    <span>Remind early</span>
                    <select
                      value={remLeadDays}
                      disabled={!remEnabled}
                      onChange={(e) => setRemLeadDays(Number(e.target.value))}
                    >
                      <option value={0}>At start of window / due date</option>
                      <option value={7}>7 days before</option>
                      <option value={14}>14 days before</option>
                      <option value={30}>30 days before</option>
                    </select>
                  </label>
                </div>
              </div>
              <div className="cw-maint-reminder-actions">
                <div className="cw-maint-reminder-snooze-group">
                  {remEval?.status === 'snoozed' ? (
                    <button
                      type="button"
                      className="cw-maint-snooze-btn is-clear"
                      onClick={() => handleClearSnooze(task.id)}
                    >
                      Clear Snooze
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="cw-maint-snooze-btn"
                        onClick={() => handleSnoozeReminder(task.id, 3)}
                      >
                        Snooze 3d
                      </button>
                      <button
                        type="button"
                        className="cw-maint-snooze-btn"
                        onClick={() => handleSnoozeReminder(task.id, 7)}
                      >
                        Snooze 7d
                      </button>
                      <button
                        type="button"
                        className="cw-maint-snooze-btn"
                        onClick={() => handleSnoozeReminder(task.id, 14)}
                      >
                        Snooze 14d
                      </button>
                      <button
                        type="button"
                        className="cw-maint-snooze-btn"
                        onClick={() => handleSnoozeReminder(task.id, 30)}
                      >
                        Snooze 30d
                      </button>
                    </>
                  )}
                  {reminders[task.id] && (
                    <button
                      type="button"
                      className="cw-maint-snooze-btn"
                      onClick={() => handleResetReminder(task.id)}
                    >
                      Reset Default
                    </button>
                  )}
                </div>
                <div className="cw-dose-inline-actions">
                  <button
                    type="button"
                    className="cw-dose-save-btn"
                    onClick={() => handleSaveReminder(task.id)}
                  >
                    Save Reminder
                  </button>
                  <button
                    type="button"
                    className="cw-dose-cancel-btn"
                    onClick={() => setOpenReminderTaskId(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          {isWhyOpen &&
            (() => {
              const whyKey = `maint-why:${task.id}`;
              const effectiveWhy = contentOverrides[whyKey]?.trim() || task.whyItMatters;
              return (
                <div className="cw-maint-why-note cw-editable-note-block">
                  <span className="cw-editable-text">{effectiveWhy}</span>
                  {isAdmin && onEditContent && (
                    <button
                      type="button"
                      className="cw-admin-edit-pencil cw-admin-edit-pencil-visible"
                      title={`Edit Why This Matters for ${task.title} (Admin)`}
                      aria-label={`Edit Why This Matters for ${task.title}`}
                      onClick={() =>
                        onEditContent({
                          key: whyKey,
                          label: `${task.title} — Why This Matters`,
                          kind: 'why',
                          currentValue: effectiveWhy,
                          defaultValue: task.whyItMatters,
                        })
                      }
                    >
                      <Pencil size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })()}

          {isInstrOpen &&
            (() => {
              const instrKey = `maint-instr:${task.id}`;
              const defaultInstrText = task.instructions.join('\n');
              const effectiveInstrText = contentOverrides[instrKey]?.trim() || defaultInstrText;
              const renderedSteps = effectiveInstrText
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean);
              return (
                <div className="cw-maint-instructions-box">
                  <div className="cw-maint-instructions-header-row">
                    <div className="cw-maint-instructions-heading">Step-by-Step Instructions</div>
                    {isAdmin && onEditContent && (
                      <button
                        type="button"
                        className="cw-admin-edit-pencil cw-admin-edit-pencil-visible"
                        title={`Edit Instructions for ${task.title} (Admin)`}
                        aria-label={`Edit Instructions for ${task.title}`}
                        onClick={() =>
                          onEditContent({
                            key: instrKey,
                            label: `${task.title} — Instructions`,
                            kind: 'instructions',
                            currentValue: effectiveInstrText,
                            defaultValue: defaultInstrText,
                            isMultilineSteps: true,
                          })
                        }
                      >
                        <Pencil size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <ol className="cw-maint-steps-list">
                    {renderedSteps.map((stepText, stepIdx) => (
                      <li key={stepIdx}>{stepText}</li>
                    ))}
                  </ol>
                </div>
              );
            })()}

          {completion && !isEditing && (
            <div className="cw-maint-completed-row">
              <span className={`cw-dose-completed-badge${isSkipped ? ' is-skipped' : ''}`}>
                {isSkipped ? (
                  <Ban size={14} aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={14} aria-hidden="true" />
                )}
                <span>
                  {isSkipped ? 'Skipped' : 'Completed'} &middot; {completedLabel}
                  {completion.completedBy ? ` \u00b7 by ${completion.completedBy}` : ''}
                </span>
              </span>
              {isUnlocked && (
                <div className="cw-dose-completed-actions">
                  <button
                    type="button"
                    className="cw-dose-link-btn"
                    disabled={isBusy}
                    onClick={() => {
                      void handleOpenEditor(task, completion);
                    }}
                  >
                    <Pencil size={12} aria-hidden="true" />
                    Edit
                  </button>
                  <button
                    type="button"
                    className="cw-dose-link-btn danger"
                    disabled={isBusy}
                    onClick={() => {
                      void handleUndo(group, task);
                    }}
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    Undo
                  </button>
                </div>
              )}
            </div>
          )}

          {displayNote && !isEditing && (
            <div className={`cw-maint-note-display${isSkipped ? ' is-skipped' : ''}`}>
              {isSkipped ? 'Reason' : 'Note'}: {displayNote}
            </div>
          )}

          {isEditing && isUnlocked && (
            <form
              className="cw-maint-inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                void handleSave(group, task, false);
              }}
            >
              <div className="cw-maint-inline-fields">
                <label className="cw-dose-inline-label">
                  <Clock size={13} aria-hidden="true" />
                  <span>Completed (PT)</span>
                  <input
                    type="datetime-local"
                    className="cw-dose-datetime-input"
                    value={dateTimeVal}
                    onChange={(e) => setDateTimeVal(e.target.value)}
                    disabled={isBusy}
                    required
                  />
                </label>
                <input
                  type="text"
                  className="cw-maint-note-input"
                  value={notesVal}
                  onChange={(e) => setNotesVal(e.target.value)}
                  placeholder="Optional note or skip reason"
                  maxLength={180}
                  disabled={isBusy}
                />
              </div>
              <div className="cw-dose-inline-actions">
                <button type="submit" className="cw-dose-save-btn" disabled={isBusy}>
                  {isBusy ? 'Saving...' : 'Save'}
                </button>
                <button
                  type="button"
                  className="cw-dose-skip-btn"
                  disabled={isBusy}
                  onClick={() => {
                    void handleSave(group, task, true);
                  }}
                >
                  Skipped
                </button>
                <button
                  type="button"
                  className="cw-dose-cancel-btn"
                  disabled={isBusy}
                  onClick={() => {
                    setEditingTaskId(null);
                    setLocalError(null);
                  }}
                >
                  Cancel
                </button>
              </div>
              {localError && (
                <div className="cw-dose-inline-error" role="alert">
                  {localError}
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="cw-maint-stack">
      <div className="cw-sheet-wrap cw-equipment-card">
        <div className="header">
          <div>
            <h1>Seasonal Maintenance Calendar</h1>
            <p>
              Backyard Pool &middot; 13,440 gal &middot; {completedCount} of {totalTasks} tasks
              completed for {selectedYear} &middot; Las Vegas time (PST/PDT)
            </p>
          </div>
          <div className="cw-header-actions">
            <label className="cw-maint-year-picker">
              <span className="cw-maint-year-label">Year</span>
              <select
                aria-label="Select maintenance year"
                value={selectedYear}
                onChange={(e) => {
                  setSelectedYear(Number(e.target.value));
                  setEditingTaskId(null);
                  setOpenSnoozeTaskId(null);
                  setOpenReminderTaskId(null);
                  setLocalError(null);
                }}
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </label>
            {onNavigateEquipment && (
              <button
                type="button"
                className="cw-sheet-open-btn"
                onClick={onNavigateEquipment}
              >
                Equipment
              </button>
            )}
          </div>
        </div>

        <div className="panel cw-maint-panel">
          {statusMessage && (
            <div
              role="status"
              className={`cw-status-banner${statusMessage.isError ? ' error' : ''}`}
            >
              {statusMessage.text}
            </div>
          )}

          {snoozeNotice && (
            <div role="status" className="cw-status-banner cw-maint-snooze-notice">
              <span>{snoozeNotice}</span>
              <button
                type="button"
                className="cw-dose-link-btn"
                onClick={() => setSnoozeNotice(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          {selectedYear === currentYear && dueTaskEntries.length > 0 && (
            <section
              className={`cw-maint-due-top-section${reminderSummary.overdueCount > 0 ? ' is-overdue' : ''}`}
              aria-label="Currently due maintenance items"
            >
              <div className="cw-maint-due-top-header">
                <div className="cw-maint-due-top-title-row">
                  <AlertTriangle size={18} aria-hidden="true" className="cw-maint-due-top-icon" />
                  <div>
                    <h2>
                      Currently Due Maintenance ({dueTaskEntries.length})
                    </h2>
                    <p>
                      Mark complete or tap <strong>Snooze</strong> to postpone a reminder and clear
                      the menu warning badge.
                    </p>
                  </div>
                </div>
              </div>
              <div className="cw-maint-task-list">
                {dueTaskEntries.map(({ group, task }) =>
                  renderTaskCard(group, task, { showSeasonPill: true, isPromotedDue: true })
                )}
              </div>
            </section>
          )}

          <div className="cw-maint-groups">
            {SEASONAL_MAINTENANCE_GROUPS.map((group) => {
              const groupDone = group.tasks.filter((t) => completionsForYear.has(t.id)).length;
              const remainingTasks = group.tasks.filter((t) => !promotedDueTaskIds.has(t.id));
              const promotedCount = group.tasks.length - remainingTasks.length;

              return (
                <section key={group.id} className="cw-maint-season-block">
                  <div className="cw-maint-season-header">
                    <div className="cw-maint-season-title-row">
                      <span className={`cw-season-badge ${group.badgeClass}`}>{group.title}</span>
                      <h2>{group.months}</h2>
                    </div>
                    <span className="cw-maint-season-count">
                      {groupDone} / {group.tasks.length} complete
                      {promotedCount > 0 ? ` · ${promotedCount} due above` : ''}
                    </span>
                  </div>

                  {remainingTasks.length > 0 && (
                    <div className="cw-maint-task-list">
                      {remainingTasks.map((task) => renderTaskCard(group, task))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      </div>

      <div className="cw-sheet-wrap cw-equipment-card cw-rules-card">
        <div className="header cw-rules-header">
          <div className="cw-rules-header-title">
            <ShieldAlert size={20} aria-hidden="true" />
            <div>
              <h2>Mandatory Hardware &amp; Chemical Safety Rules</h2>
              <p>Always follow these protection rules during equipment operation and dosing.</p>
            </div>
          </div>
        </div>
        <div className="panel cw-seasonal-panel">
          <ul className="cw-seasonal-list">
            {MANDATORY_HARDWARE_RULES.map((rule) => (
              <li key={rule.title}>
                <strong>{rule.title}:</strong> {rule.detail}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
