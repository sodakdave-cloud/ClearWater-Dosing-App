export type DosingWaitSeverity = 'critical' | 'caution' | 'standard';

export interface DosingWaitGuidance {
  duration: string;
  title: string;
  detail: string;
  severity: DosingWaitSeverity;
}

type ChemicalKind =
  | 'acid'
  | 'chlorine'
  | 'soda_ash'
  | 'baking_soda'
  | 'calcium'
  | 'cya'
  | 'borates'
  | 'non_chemical'
  | 'other_chemical';

function classifyChemical(chemicalText: string): ChemicalKind {
  const lower = chemicalText.toLowerCase();

  if (
    /\b(partial\s+drain|drain|refill|backwash|verify|inspect|clean\s+filter|skimmer|cassette|no\s+chemical)\b/.test(
      lower
    )
  ) {
    return 'non_chemical';
  }
  if (/\b(muriatic|hydrochloric|dry\s+acid|sodium\s+bisulfate|ph\s+down|acid)\b/.test(lower) && !/\b(boric|cyanuric)\b/.test(lower)) {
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
      title: 'Wait 30 min (Mandatory)',
      detail:
        'Keep pump running on high between Muriatic Acid and Liquid Chlorine — never mix or pour in the same spot.',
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
      title: 'Wait 4 hours',
      detail:
        'Keep pump circulating after pH/alkalinity raisers before adding Calcium Chloride to prevent cloudy calcium precipitation.',
      severity: 'caution',
    };
  }

  if (prevKind === 'calcium' && (nextKind === 'soda_ash' || nextKind === 'baking_soda')) {
    return {
      duration: 'Wait 4 hours',
      title: 'Wait 4 hours',
      detail:
        'Keep pump circulating after Calcium Chloride before adding pH/alkalinity raisers to prevent cloudy calcium precipitation.',
      severity: 'caution',
    };
  }

  // Standard 30-minute high-speed circulation separation between distinct chemicals
  if (prevKind === 'soda_ash' && nextKind === 'chlorine') {
    return {
      duration: 'Wait 30 min',
      title: 'Wait 30 min',
      detail:
        'Run pump on high so pH circulates and stabilizes before adding Liquid Chlorine; rinse bucket thoroughly.',
      severity: 'standard',
    };
  }

  if (prevKind === 'soda_ash' && nextKind === 'baking_soda') {
    return {
      duration: 'Wait 30 min',
      title: 'Wait 30 min',
      detail:
        'Run pump on high so Soda Ash circulates completely before raising Carbonate Alkalinity; rinse bucket thoroughly.',
      severity: 'standard',
    };
  }

  if (prevKind === 'acid') {
    return {
      duration: 'Wait 30 min',
      title: 'Wait 30 min',
      detail:
        'Run pump on high so Muriatic Acid disperses completely before adding the next chemical; rinse bucket thoroughly.',
      severity: 'standard',
    };
  }

  if (prevKind === 'chlorine') {
    return {
      duration: 'Wait 30 min',
      title: 'Wait 30 min',
      detail:
        'Run pump on high so Liquid Chlorine disperses completely before adding the next chemical; rinse bucket thoroughly.',
      severity: 'standard',
    };
  }

  if (prevKind === 'calcium') {
    return {
      duration: 'Wait 30 min',
      title: 'Wait 30 min',
      detail:
        'Run pump on high so Calcium Chloride disperses completely before adding the next chemical; rinse bucket thoroughly.',
      severity: 'standard',
    };
  }

  if (prevKind === 'cya') {
    return {
      duration: 'Wait 30 min',
      title: 'Wait 30 min',
      detail:
        'Run pump on high so Liquid Stabilizer circulates completely before adding the next chemical; rinse bucket thoroughly.',
      severity: 'standard',
    };
  }

  return {
    duration: 'Wait 30 min',
    title: 'Wait 30 min',
    detail:
      'Run pump on high between separate chemical additions and rinse the 5-gallon bucket thoroughly.',
    severity: 'standard',
  };
}
