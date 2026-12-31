export type DosingWaitSeverity = 'critical' | 'caution' | 'standard';

export interface DosingWaitGuidance {
  duration: string;
  waitMinutes: number;
  title: string;
  detail: string;
  whyItMatters: string;
  severity: DosingWaitSeverity;
}

export type ChemicalKind =
  | 'acid'
  | 'chlorine'
  | 'soda_ash'
  | 'baking_soda'
  | 'calcium'
  | 'cya'
  | 'borates'
  | 'non_chemical'
  | 'other_chemical';

export function classifyChemical(chemicalText: string): ChemicalKind {
  const lower = chemicalText.toLowerCase();

  if (
    /\b(partial\s+drain|drain|refill|backwash|verify|inspect|clean\s+filter|skimmer|cassette|no\s+chemical)\b/.test(
      lower
    )
  ) {
    return 'non_chemical';
  }
  if (
    /\b(muriatic|hydrochloric|dry\s+acid|sodium\s+bisulfate|ph\s+down|acid)\b/.test(lower) &&
    !/\b(boric|cyanuric)\b/.test(lower)
  ) {
    return 'acid';
  }
  if (/\b(chlorine|hasachlor|bleach|hypochlorite|cal-?hypo|shock|sanitizer)\b/.test(lower)) {
    return 'chlorine';
  }
  if (/\b(soda\s+ash|sodium\s+carbonate|ph\s+up)\b/.test(lower)) {
    return 'soda_ash';
  }
  if (/\b(baking\s+soda|sodium\s+bicarbonate|alkalinity\s+increaser|bicarb)\b/.test(lower)) {
    return 'baking_soda';
  }
  if (/\b(calcium\s+chloride|calcium\s+hardness|hardness\s+increaser)\b/.test(lower)) {
    return 'calcium';
  }
  if (/\b(cyanuric|stabilizer|cya|conditioner)\b/.test(lower)) {
    return 'cya';
  }
  if (/\b(boric\s+acid|borate|borax)\b/.test(lower)) {
    return 'borates';
  }
  return 'other_chemical';
}

/**
 * Returns a plain-language "Why this matters" explanation for a dosing card chemical.
 */
export function getChemicalWhyItMatters(chemicalText: string): string {
  const kind = classifyChemical(chemicalText);
  switch (kind) {
    case 'acid':
      return 'Why this matters: High pH (> 7.7) reduces chlorine sanitizing strength and drives positive LSI, causing calcium scale on plaster walls, tile line, and the heater core. Lowering pH to 7.5 also gradually walks down excess Carbonate Alkalinity.';
    case 'soda_ash':
      return 'Why this matters: Low pH (< 7.2) makes water corrosive (negative LSI), which etches plaster surfaces, corrodes the heater heat exchanger and pump seals, and causes eye and skin irritation.';
    case 'chlorine':
      return 'Why this matters: Keeping Free Chlorine within the seasonal target range prevents algae blooms and bacteria between Ozone/UV (AOP) circulation cycles, especially under strong Las Vegas UV sunlight.';
    case 'baking_soda':
      return 'Why this matters: Carbonate Alkalinity buffers your water against sudden pH swings and helps maintain neutral LSI so water neither corrodes plaster/metal nor deposits scale.';
    case 'calcium':
      return 'Why this matters: Plaster pools need 240–300 ppm Calcium Hardness to satisfy water’s mineral balance. If calcium drops too low, aggressive water leaches calcium directly out of your plaster finish and grout.';
    case 'cya':
      return 'Why this matters: Cyanuric Acid acts as sunscreen for Free Chlorine—without 30–45 ppm CYA, direct UV sunlight can destroy more than half your liquid chlorine within a couple of hours.';
    case 'borates':
      return 'Why this matters: A 50 ppm borate buffer locks pH steady against upward drift, cuts muriatic acid demand, discourages algae growth, and gives water a softer feel without evaporating over time.';
    default:
      return 'Why this matters: Keeping this parameter inside its target range protects plaster surfaces, pool equipment, water clarity, and sanitizer effectiveness.';
  }
}

/**
 * Returns the recommended circulation wait window between two consecutive
 * chemical dosing steps, or null when no inter-step wait applies.
 */
export function getDosingWaitGuidance(
  prevChemical: string,
  nextChemical: string,
  priorChemicals: string[] = []
): DosingWaitGuidance | null {
  const prevKind = classifyChemical(prevChemical);
  const nextKind = classifyChemical(nextChemical);

  if (prevKind === 'non_chemical' || nextKind === 'non_chemical') {
    return null;
  }

  const priorKinds = priorChemicals.map(classifyChemical);

  // Critical safety rule: Muriatic Acid <-> Liquid Chlorine separation
  if (
    (prevKind === 'acid' && nextKind === 'chlorine') ||
    (prevKind === 'chlorine' && nextKind === 'acid')
  ) {
    return {
      duration: 'Wait 30 min',
      waitMinutes: 30,
      title: 'Wait 30 min (Mandatory)',
      detail:
        'Keep pump running on high between Muriatic Acid and Liquid Chlorine — never mix or pour in the same spot.',
      whyItMatters:
        'Why this matters: Concentrated muriatic acid and liquid chlorine react immediately on contact—even inside the pool if not yet dispersed—releasing dangerous chlorine gas and neutralizing your fresh chlorine dose.',
      severity: 'critical',
    };
  }

  // Extended anti-clouding rule: Calcium Chloride separated from pH/alkalinity raisers
  const hadAlkOrPhRaiser =
    prevKind === 'soda_ash' ||
    prevKind === 'baking_soda' ||
    priorKinds.includes('soda_ash') ||
    priorKinds.includes('baking_soda');

  if (nextKind === 'calcium' && hadAlkOrPhRaiser) {
    return {
      duration: 'Wait 4 hours',
      waitMinutes: 240,
      title: 'Wait 4 hours',
      detail:
        'Keep pump circulating after pH/alkalinity raisers before adding Calcium Chloride to prevent cloudy calcium precipitation.',
      whyItMatters:
        'Why this matters: Elevated localized pH or carbonate alkalinity reacts rapidly with concentrated calcium chloride to form insoluble calcium carbonate—turning water milky cloudy for days and leaving scale on plaster, filters, and the heater.',
      severity: 'caution',
    };
  }

  if (prevKind === 'calcium' && (nextKind === 'soda_ash' || nextKind === 'baking_soda')) {
    return {
      duration: 'Wait 4 hours',
      waitMinutes: 240,
      title: 'Wait 4 hours',
      detail:
        'Keep pump circulating after Calcium Chloride before adding pH/alkalinity raisers to prevent cloudy calcium precipitation.',
      whyItMatters:
        'Why this matters: Adding pH or alkalinity raisers before concentrated calcium chloride has fully dispersed creates insoluble calcium carbonate—causing milky cloudiness and chalky scale buildup on plaster and equipment.',
      severity: 'caution',
    };
  }

  // Standard 30-minute high-speed circulation separation between distinct chemicals
  if (prevKind === 'soda_ash' && nextKind === 'chlorine') {
    return {
      duration: 'Wait 30 min',
      waitMinutes: 30,
      title: 'Wait 30 min',
      detail:
        'Run pump on high so pH circulates and stabilizes before adding Liquid Chlorine; rinse bucket thoroughly.',
      whyItMatters:
        'Why this matters: Letting Soda Ash disperse and stabilize pH first prevents localized high-pH zones that weaken liquid chlorine and can trigger temporary water clouding.',
      severity: 'standard',
    };
  }

  if (prevKind === 'soda_ash' && nextKind === 'baking_soda') {
    return {
      duration: 'Wait 30 min',
      waitMinutes: 30,
      title: 'Wait 30 min',
      detail:
        'Run pump on high so Soda Ash circulates completely before raising Carbonate Alkalinity; rinse bucket thoroughly.',
      whyItMatters:
        'Why this matters: Spacing Soda Ash and Baking Soda apart prevents localized carbonate oversaturation that can cause temporary clouding or calcium scale along return walls.',
      severity: 'standard',
    };
  }

  if (prevKind === 'acid') {
    return {
      duration: 'Wait 30 min',
      waitMinutes: 30,
      title: 'Wait 30 min',
      detail:
        'Run pump on high so Muriatic Acid disperses completely before adding the next chemical; rinse bucket thoroughly.',
      whyItMatters:
        'Why this matters: Waiting 30 minutes on high speed ensures acidic plumes fully dilute through the 13,440-gallon volume so the next chemical does not react in a concentrated pocket or lose effectiveness.',
      severity: 'standard',
    };
  }

  if (prevKind === 'chlorine') {
    return {
      duration: 'Wait 30 min',
      waitMinutes: 30,
      title: 'Wait 30 min',
      detail:
        'Run pump on high so Liquid Chlorine disperses completely before adding the next chemical; rinse bucket thoroughly.',
      whyItMatters:
        'Why this matters: Allowing Liquid Chlorine to disperse fully at high speed prevents unwanted chemical interactions in concentrated zones and protects plaster and equipment.',
      severity: 'standard',
    };
  }

  if (prevKind === 'calcium') {
    return {
      duration: 'Wait 30 min',
      waitMinutes: 30,
      title: 'Wait 30 min',
      detail:
        'Run pump on high so Calcium Chloride disperses completely before adding the next chemical; rinse bucket thoroughly.',
      whyItMatters:
        'Why this matters: Giving pre-dissolved Calcium Chloride 30 minutes of high-speed mixing ensures even distribution before introducing stabilizer or borates so water stays crystal clear.',
      severity: 'standard',
    };
  }

  if (prevKind === 'cya') {
    return {
      duration: 'Wait 30 min',
      waitMinutes: 30,
      title: 'Wait 30 min',
      detail:
        'Run pump on high so Liquid Stabilizer circulates completely before adding the next chemical; rinse bucket thoroughly.',
      whyItMatters:
        'Why this matters: Full circulation lets Liquid Stabilizer blend thoroughly through the filter and pool volume before adding the next chemical, preventing clumping or localized buildup.',
      severity: 'standard',
    };
  }

  return {
    duration: 'Wait 30 min',
    waitMinutes: 30,
    title: 'Wait 30 min',
    detail:
      'Run pump on high between separate chemical additions and rinse the 5-gallon bucket thoroughly.',
    whyItMatters:
      'Why this matters: Waiting 30 minutes of high-speed circulation ensures each pre-dissolved chemical fully disperses before the next addition so concentrated plumes never react with one another.',
    severity: 'standard',
  };
}
