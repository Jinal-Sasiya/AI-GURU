import type { ConceptLesson } from "@/lib/analyzeImage";
import { type AppLanguage, getLocalizedConceptFields } from "@/lib/i18n";

export const MAX_ANIMATION_DURATION_SEC = 10.0;
export const TARGET_NARRATION_MAX_SEC = 9.0;
export const HARD_NARRATION_LIMIT_SEC = 9.5;
export const MIN_NATURAL_SPEECH_RATE = 0.96;
export const MAX_NATURAL_SPEECH_RATE = 1.10;

export type InteractiveSceneKind =
  | "apples"
  | "ducks"
  | "balloons"
  | "fingers"
  | "ducks_and_balloons"
  | "generic_addition"
  | "equal_groups"
  | "place_value_addition"
  | "measurement_conversion"
  | "passive_video";

export type BeatPhase =
  | "groupA"
  | "addGroupB"
  | "countAll"
  | "revealEquation"
  | "celebrate";

const LOCALIZED_DIGITS: Record<AppLanguage, Record<string, string>> = {
  en: { "0": "0", "1": "1", "2": "2", "3": "3", "4": "4", "5": "5", "6": "6", "7": "7", "8": "8", "9": "9" },
  hi: { "0": "०", "1": "१", "2": "२", "3": "३", "4": "४", "5": "५", "6": "६", "7": "७", "8": "८", "9": "९" },
  gu: { "0": "૦", "1": "૧", "2": "૨", "3": "૩", "4": "૪", "5": "૫", "6": "૬", "7": "૭", "8": "૮", "9": "૯" },
};

export function toLocalizedDigits(num: number, language: AppLanguage): string {
  const map = LOCALIZED_DIGITS[language];
  return String(num)
    .split("")
    .map((ch) => map[ch] ?? ch)
    .join("");
}

const PROP_NOUNS: Record<string, Record<AppLanguage, [string, string]>> = {
  apple: { en: ["Apple", "Apples"], hi: ["सेब", "सेब"], gu: ["સફરજન", "સફરજન"] },
  duck: { en: ["Duck", "Ducks"], hi: ["बत्तख", "बत्तख"], gu: ["બતક", "બતક"] },
  balloon: { en: ["Balloon", "Balloons"], hi: ["गुब्बारा", "गुब्बारे"], gu: ["ફુગ્ગો", "ફુગ્ગા"] },
  finger: { en: ["Finger", "Fingers"], hi: ["उंगली", "उंगलियाँ"], gu: ["આંગળી", "આંગળી"] },
  banana: { en: ["Banana", "Bananas"], hi: ["केला", "केले"], gu: ["કેળું", "કેળાં"] },
  button: { en: ["Button", "Buttons"], hi: ["बटन", "बटन"], gu: ["બટન", "બટન"] },
  flower: { en: ["Flower", "Flowers"], hi: ["फूल", "फूल"], gu: ["ફૂલ", "ફૂલ"] },
  stick: { en: ["Stick", "Sticks"], hi: ["छड़ी", "छड़ियाँ"], gu: ["સળી", "સળી"] },
  pencil: { en: ["Pencil", "Pencils"], hi: ["पेंसिल", "पेंसिलें"], gu: ["પેન્સિલ", "પેન્સિલ"] },
  marble: { en: ["Marble", "Marbles"], hi: ["कंचा", "कंचे"], gu: ["લખોટી", "લખોટી"] },
  mango: { en: ["Mango", "Mangoes"], hi: ["आम", "आम"], gu: ["કેરી", "કેરી"] },
  star: { en: ["Star", "Stars"], hi: ["तारा", "तारे"], gu: ["તારો", "તારા"] },
  plate: { en: ["Plate", "Plates"], hi: ["प्लेट", "प्लेटें"], gu: ["થાળી", "થાળી"] },
};

export function getLocalizedCountBadge(
  kind: InteractiveSceneKind,
  count: number,
  language: AppLanguage,
  propKind?: string,
): string {
  const d = toLocalizedDigits(count, language);
  if (propKind) {
    const low = propKind.toLowerCase();
    for (const key of Object.keys(PROP_NOUNS)) {
      if (low.includes(key)) {
        const [s, p] = PROP_NOUNS[key][language];
        return `${d} ${count === 1 ? s : p}`;
      }
    }
  }
  const nouns: Record<InteractiveSceneKind, Record<AppLanguage, [string, string]>> = {
    apples: PROP_NOUNS.apple,
    ducks: PROP_NOUNS.duck,
    balloons: PROP_NOUNS.balloon,
    fingers: PROP_NOUNS.finger,
    ducks_and_balloons: {
      en: ["Item", "Items"],
      hi: ["चीज़", "चीज़ें"],
      gu: ["વસ્તુ", "વસ્તુ"],
    },
    generic_addition: {
      en: ["Item", "Items"],
      hi: ["चीज़", "चीज़ें"],
      gu: ["વસ્તુ", "વસ્તુ"],
    },
    equal_groups: {
      en: ["Total", "Total"],
      hi: ["कुल", "कुल"],
      gu: ["કુલ", "કુલ"],
    },
    place_value_addition: {
      en: ["Total", "Total"],
      hi: ["कुल", "कुल"],
      gu: ["કુલ", "કુલ"],
    },
    measurement_conversion: {
      en: ["Kilogram", "Kilograms"],
      hi: ["किग्रा", "किग्रा"],
      gu: ["કિગ્રા", "કિગ્રા"],
    },
    passive_video: {
      en: ["Item", "Items"],
      hi: ["चीज़", "चीज़ें"],
      gu: ["વસ્તુ", "વસ્તુ"],
    },
  };
  const [sing, plur] = nouns[kind][language];
  return `${d} ${count === 1 ? sing : plur}`;
}

export interface EqualGroupsSceneData {
  groupCount: number;
  itemsPerGroup: number;
  total: number;
  propKind: string;
  isRepeatedAddition: boolean;
}

export interface PlaceValueSceneData {
  leftValue: number;
  rightValue: number;
  totalValue: number;
  leftTens: number;
  leftOnes: number;
  rightTens: number;
  rightOnes: number;
  propKind: string;
}

export interface MeasurementSceneData {
  unitLarge: string;
  unitSmall: string;
  factor: number;
  direction: "unit_relation" | "large_to_small" | "small_to_large";
  wholeLarge: number;
  partSmall: number;
  totalSmall: number;
  subSceneIndex: number;
  subSceneCount: number;
  subSceneLabels: string[];
}

export interface NarrationBeat {
  beatId: string;
  phase: BeatPhase;
  text: string;
  startSec: number;
  endSec: number;
  estimatedSec: number;
}

export interface ResolvedExample {
  conceptId: string;
  archetype: InteractiveSceneKind;
  setting: string;
  propKind: string;
  equationText: string;
  subSceneIndex: number;
  leftValue: number;
  rightValue: number;
  totalValue: number;
  expectedNumbers: number[];
}

function normalizeScriptNumerals(text: string): string {
  const indicZero = { hi: 0x0966, gu: 0x0ae6 };
  let out = "";
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= indicZero.hi && code <= indicZero.hi + 9) {
      out += String(code - indicZero.hi);
    } else if (code >= indicZero.gu && code <= indicZero.gu + 9) {
      out += String(code - indicZero.gu);
    } else {
      out += ch;
    }
  }
  return out;
}

function extractExplicitNumbersFromBeats(beats: {
  beat1_intro: string;
  beat2_action: string;
  beat3_count: string;
  beat4_equation: string;
  beat5_celebrate: string;
}): number[] {
  const combined = normalizeScriptNumerals(
    `${beats.beat1_intro} ${beats.beat2_action} ${beats.beat3_count} ${beats.beat4_equation} ${beats.beat5_celebrate}`,
  );
  const matches = combined.match(/\b\d{1,3}(?:,\d{3})+|\b\d+\b/g) ?? [];
  return matches
    .map((tok) => Number(tok.replace(/,/g, "")))
    .filter((n) => Number.isFinite(n));
}

function microBeatsMatchResolvedExample(
  beats:
    | {
        beat1_intro: string;
        beat2_action: string;
        beat3_count: string;
        beat4_equation: string;
        beat5_celebrate: string;
      }
    | undefined,
  allowedNumbers: number[],
): boolean {
  if (!beats) {
    return false;
  }
  const found = extractExplicitNumbersFromBeats(beats);
  if (found.length === 0) {
    return true;
  }
  const allowed = new Set(allowedNumbers.filter((n) => Number.isFinite(n)));
  return found.every((num) => allowed.has(num));
}

export interface InteractiveMicroPlan {
  conceptId: string;
  language: AppLanguage;
  sceneKind: InteractiveSceneKind;
  setting?: string;
  propKind?: string;
  equationText?: string;
  addendA: number;
  addendB: number;
  secondaryA: number;
  secondaryB: number;
  speechRate: number;
  estimatedNarrationSec: number;
  animationDurationSec: number;
  withinLimit: boolean;
  wasCondensed: boolean;
  beats: NarrationBeat[];
  fullScript: string;
  resolvedExample?: ResolvedExample;
  measurement?: MeasurementSceneData;
  equalGroups?: EqualGroupsSceneData;
  placeValue?: PlaceValueSceneData;
}

const NUMBER_WORDS_BY_LANG: Record<AppLanguage, Record<number, string>> = {
  en: {
    1: "one",
    2: "two",
    3: "three",
    4: "four",
    5: "five",
    6: "six",
    7: "seven",
    8: "eight",
    9: "nine",
    10: "ten",
  },
  hi: {
    1: "एक",
    2: "दो",
    3: "तीन",
    4: "चार",
    5: "पाँच",
    6: "छह",
    7: "सात",
    8: "आठ",
    9: "नौ",
    10: "दस",
  },
  gu: {
    1: "એક",
    2: "બે",
    3: "ત્રણ",
    4: "ચાર",
    5: "પાંચ",
    6: "છ",
    7: "સાત",
    8: "આઠ",
    9: "નવ",
    10: "દસ",
  },
};

function countEnglishSyllables(word: string): number {
  const clean = word.replace(/[^a-zA-Z]/g, "").toLowerCase();
  if (!clean) {
    return 0;
  }
  if (clean.length <= 3) {
    return 1;
  }
  const stripped = clean
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "");
  const groups = stripped.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

function countIndicSyllables(word: string): number {
  const clean = word.replace(/[^\u0900-\u097F\u0A80-\u0AFF]/g, "");
  if (!clean) {
    return 0;
  }
  const devaBase = (clean.match(/[\u0904-\u0939\u0958-\u0961]/g) ?? []).length;
  const gujBase = (clean.match(/[\u0A85-\u0AB9\u0AE0-\u0AE1]/g) ?? []).length;
  const vowelSigns = (
    clean.match(/[\u093E-\u094C\u0962-\u0963\u0ABE-\u0ACC]/g) ?? []
  ).length;
  const halants = (clean.match(/[\u094D\u0ACD]/g) ?? []).length;
  const akshars = Math.max(1, Math.max(devaBase, gujBase) - halants);
  return Math.max(1, vowelSigns + Math.max(0, akshars - vowelSigns) * 0.65);
}

export function estimateTextDurationSec(
  text: string,
  language: AppLanguage,
  rate = 1.0,
): number {
  const clean = text.trim();
  if (!clean) {
    return 0;
  }

  const numMap = NUMBER_WORDS_BY_LANG[language];
  const thousandsFiller =
    language === "en"
      ? "five thousand"
      : language === "hi"
        ? "पाँच हज़ार"
        : "પાંચ હજાર";
  const smallMultiFiller =
    language === "en" ? "fifty" : language === "hi" ? "पचास" : "પચાસ";
  const expanded = clean
    .replace(/\b(10|[1-9])\b/g, (m) => numMap[Number(m)] ?? m)
    .replace(/\b\d{1,3}(?:,\d{3})+\b|\b\d{4,}\b/g, thousandsFiller)
    .replace(/\b\d{2,3}\b/g, smallMultiFiller)
    .replace(
      /\+/g,
      language === "en" ? " plus " : language === "hi" ? " और " : " વત્તા ",
    )
    .replace(
      /=/g,
      language === "en"
        ? " equals "
        : language === "hi"
          ? " बराबर "
          : " બરાબર ",
    );

  const tokens = expanded.split(/\s+/).filter(Boolean);
  let syllables = 0;
  let syllablesPerSec = 3.75;
  if (language === "en") {
    syllables = tokens.reduce((acc, t) => acc + countEnglishSyllables(t), 0);
    syllablesPerSec = 2.85;
  } else if (language === "hi") {
    syllables = tokens.reduce((acc, t) => acc + countIndicSyllables(t), 0);
    syllablesPerSec = 3.15;
  } else {
    syllables = tokens.reduce((acc, t) => acc + countIndicSyllables(t), 0);
    syllablesPerSec = 3.10;
  }

  const commaPauses =
    (clean.match(/,/g) ?? []).length * 0.14 +
    (clean.match(/:/g) ?? []).length * 0.14;
  const sentenceMarks = (clean.match(/[.!?।]/g) ?? []).length;
  const sentencePauses = Math.max(1, sentenceMarks) * 0.24;
  const safeRate = Math.max(0.75, Math.min(1.35, rate));

  const rawSec =
    syllables / syllablesPerSec + commaPauses + sentencePauses;
  return Number((rawSec / safeRate).toFixed(2));
}

function condenseClause(text: string, language: AppLanguage): string {
  let t = text.trim();
  if (language === "en") {
    for (const filler of ["Now ", "Let's ", "Here are ", "Hold up "]) {
      if (t.startsWith(filler) && t.length > 18) {
        t = t.slice(filler.length);
        t = t.charAt(0).toUpperCase() + t.slice(1);
        break;
      }
    }
    return t.replace(/\s{2,}/g, " ");
  }
  if (language === "hi") {
    for (const filler of ["हमारे पास ", "तालाब में ", "यहाँ ", "अब ", "चलो "]) {
      if (t.startsWith(filler) && t.length > 12) {
        t = t.slice(filler.length);
        break;
      }
    }
    return t;
  }
  for (const filler of ["આપણી પાસે ", "તળાવમાં ", "ચાલો ", "હવે ", "અહીં "]) {
    if (t.startsWith(filler) && t.length > 12) {
      t = t.slice(filler.length);
      break;
    }
  }
  return t;
}

interface RawBeatInput {
  beatId: string;
  phase: BeatPhase;
  text: string;
}

const CHAPTER3_SCRIPT_MAP: Record<
  string,
  {
    sceneKind: InteractiveSceneKind;
    addendA: number;
    addendB: number;
    secondaryA: number;
    secondaryB: number;
    beats: Record<AppLanguage, RawBeatInput[]>;
  }
> = {
  "944daae6cf5e4751b45b8de0d3cd156c": {
    sceneKind: "apples",
    addendA: 3,
    addendB: 2,
    secondaryA: 0,
    secondaryB: 0,
    beats: {
      en: [
        { beatId: "groupA", phase: "groupA", text: "3 red apples." },
        { beatId: "addGroupB", phase: "addGroupB", text: "Add 2!" },
        { beatId: "combineCount", phase: "countAll", text: "1 2 3 4 5." },
        { beatId: "equation", phase: "revealEquation", text: "3 plus 2 is 5!" },
        { beatId: "celebrate", phase: "celebrate", text: "Yum!" },
      ],
      hi: [
        { beatId: "groupA", phase: "groupA", text: "तीन लाल सेब।" },
        { beatId: "addGroupB", phase: "addGroupB", text: "दो जोड़ो!" },
        { beatId: "combineCount", phase: "countAll", text: "एक दो तीन चार पाँच।" },
        { beatId: "equation", phase: "revealEquation", text: "तीन दो पाँच!" },
        { beatId: "celebrate", phase: "celebrate", text: "वाह!" },
      ],
      gu: [
        { beatId: "groupA", phase: "groupA", text: "ત્રણ લાલ સફરજન." },
        { beatId: "addGroupB", phase: "addGroupB", text: "બે ઉમેરો!" },
        { beatId: "combineCount", phase: "countAll", text: "એક બે ત્રણ ચાર પાંચ." },
        { beatId: "equation", phase: "revealEquation", text: "ત્રણ બે પાંચ!" },
        { beatId: "celebrate", phase: "celebrate", text: "વાહ!" },
      ],
    },
  },
  c3d2a1b40e5f4a889c1d2e3f4a5b6c01: {
    sceneKind: "ducks",
    addendA: 3,
    addendB: 2,
    secondaryA: 0,
    secondaryB: 0,
    beats: {
      en: [
        { beatId: "groupA", phase: "groupA", text: "3 ducks swim." },
        { beatId: "addGroupB", phase: "addGroupB", text: "Add 2!" },
        { beatId: "combineCount", phase: "countAll", text: "1 2 3 4 5." },
        { beatId: "equation", phase: "revealEquation", text: "3 plus 2 is 5!" },
        { beatId: "celebrate", phase: "celebrate", text: "Yay!" },
      ],
      hi: [
        { beatId: "groupA", phase: "groupA", text: "तीन बत्तख हैं।" },
        { beatId: "addGroupB", phase: "addGroupB", text: "दो आईं!" },
        { beatId: "combineCount", phase: "countAll", text: "एक दो तीन चार पाँच।" },
        { beatId: "equation", phase: "revealEquation", text: "तीन दो पाँच!" },
        { beatId: "celebrate", phase: "celebrate", text: "वाह!" },
      ],
      gu: [
        { beatId: "groupA", phase: "groupA", text: "ત્રણ બતક તરે." },
        { beatId: "addGroupB", phase: "addGroupB", text: "બે આવી!" },
        { beatId: "combineCount", phase: "countAll", text: "એક બે ત્રણ ચાર પાંચ." },
        { beatId: "equation", phase: "revealEquation", text: "ત્રણ બે પાંચ!" },
        { beatId: "celebrate", phase: "celebrate", text: "વાહ!" },
      ],
    },
  },
  c3d2a1b40e5f4a889c1d2e3f4a5b6c02: {
    sceneKind: "balloons",
    addendA: 4,
    addendB: 3,
    secondaryA: 0,
    secondaryB: 0,
    beats: {
      en: [
        { beatId: "groupA", phase: "groupA", text: "4 balloons." },
        { beatId: "addGroupB", phase: "addGroupB", text: "Plus 3!" },
        { beatId: "combineCount", phase: "countAll", text: "1 2 3 4 5 6 7!" },
        { beatId: "equation", phase: "revealEquation", text: "4 plus 3 is 7!" },
        { beatId: "celebrate", phase: "celebrate", text: "Yay!" },
      ],
      hi: [
        { beatId: "groupA", phase: "groupA", text: "चार गुब्बारे।" },
        { beatId: "addGroupB", phase: "addGroupB", text: "तीन आए!" },
        { beatId: "combineCount", phase: "countAll", text: "एक दो तीन चार पाँच छह सात!" },
        { beatId: "equation", phase: "revealEquation", text: "चार तीन सात!" },
        { beatId: "celebrate", phase: "celebrate", text: "वाह!" },
      ],
      gu: [
        { beatId: "groupA", phase: "groupA", text: "ચાર ફુગ્ગા." },
        { beatId: "addGroupB", phase: "addGroupB", text: "ત્રણ આવ્યા!" },
        { beatId: "combineCount", phase: "countAll", text: "એક બે ત્રણ ચાર પાંચ છ સાત!" },
        { beatId: "equation", phase: "revealEquation", text: "ચાર ત્રણ સાત!" },
        { beatId: "celebrate", phase: "celebrate", text: "વાહ!" },
      ],
    },
  },
  "766047bf72bb45a68c76d2197becfb60": {
    sceneKind: "fingers",
    addendA: 3,
    addendB: 1,
    secondaryA: 0,
    secondaryB: 0,
    beats: {
      en: [
        { beatId: "groupA", phase: "groupA", text: "3 fingers." },
        { beatId: "addGroupB", phase: "addGroupB", text: "Add 1!" },
        { beatId: "combineCount", phase: "countAll", text: "1 2 3 4." },
        { beatId: "equation", phase: "revealEquation", text: "3 plus 1 is 4!" },
        { beatId: "celebrate", phase: "celebrate", text: "Yay!" },
      ],
      hi: [
        { beatId: "groupA", phase: "groupA", text: "तीन उंगलियाँ।" },
        { beatId: "addGroupB", phase: "addGroupB", text: "एक जोड़ो!" },
        { beatId: "combineCount", phase: "countAll", text: "एक दो तीन चार।" },
        { beatId: "equation", phase: "revealEquation", text: "तीन एक चार!" },
        { beatId: "celebrate", phase: "celebrate", text: "वाह!" },
      ],
      gu: [
        { beatId: "groupA", phase: "groupA", text: "ત્રણ આંગળી." },
        { beatId: "addGroupB", phase: "addGroupB", text: "એક ઉમેરો!" },
        { beatId: "combineCount", phase: "countAll", text: "એક બે ત્રણ ચાર." },
        { beatId: "equation", phase: "revealEquation", text: "ત્રણ એક ચાર!" },
        { beatId: "celebrate", phase: "celebrate", text: "વાહ!" },
      ],
    },
  },
  ba2533b7bc8c45c6acb858a5457d2970: {
    sceneKind: "ducks_and_balloons",
    addendA: 3,
    addendB: 2,
    secondaryA: 4,
    secondaryB: 3,
    beats: {
      en: [
        { beatId: "groupA", phase: "groupA", text: "3 ducks plus 2!" },
        { beatId: "addGroupB", phase: "addGroupB", text: "4 balloons plus 3!" },
        { beatId: "combineCount", phase: "countAll", text: "Tap to count!" },
        { beatId: "equation", phase: "revealEquation", text: "5 and 7!" },
        { beatId: "celebrate", phase: "celebrate", text: "Super!" },
      ],
      hi: [
        { beatId: "groupA", phase: "groupA", text: "तीन बत्तख दो!" },
        { beatId: "addGroupB", phase: "addGroupB", text: "चार गुब्बारे तीन!" },
        { beatId: "combineCount", phase: "countAll", text: "टैप कर गिनो!" },
        { beatId: "equation", phase: "revealEquation", text: "पाँच और सात!" },
        { beatId: "celebrate", phase: "celebrate", text: "शाबाश!" },
      ],
      gu: [
        { beatId: "groupA", phase: "groupA", text: "ત્રણ બતક બે!" },
        { beatId: "addGroupB", phase: "addGroupB", text: "ચાર ફુગ્ગા ત્રણ!" },
        { beatId: "combineCount", phase: "countAll", text: "દબાવીને ગણો!" },
        { beatId: "equation", phase: "revealEquation", text: "પાંચ અને સાત!" },
        { beatId: "celebrate", phase: "celebrate", text: "શાબાશ!" },
      ],
    },
  },
};

function fitBeatsWithinBudget(
  conceptId: string,
  language: AppLanguage,
  sceneKind: InteractiveSceneKind,
  addendA: number,
  addendB: number,
  secondaryA: number,
  secondaryB: number,
  rawBeats: RawBeatInput[],
): InteractiveMicroPlan {
  const beatGap = 0.22;
  let items = rawBeats
    .map((b) => ({ ...b, text: b.text.trim() }))
    .filter((b) => b.text.length > 0);
  let wasCondensed = false;
  let chosenRate = 1.0;

  for (const candidateRate of [1.0, 1.05, 1.1, MAX_NATURAL_SPEECH_RATE, 1.18, 1.24]) {
    const rawTotal =
      items.reduce(
        (sum, item) => sum + estimateTextDurationSec(item.text, language, candidateRate),
        0,
      ) +
      Math.max(0, items.length - 1) * beatGap;
    chosenRate = candidateRate;
    if (rawTotal <= TARGET_NARRATION_MAX_SEC) {
      break;
    }
    if (candidateRate === MAX_NATURAL_SPEECH_RATE) {
      wasCondensed = true;
      items = items.map((item) => ({
        ...item,
        text: condenseClause(item.text, language),
      }));
    }
  }

  const estDurs = items.map((item) =>
    estimateTextDurationSec(item.text, language, chosenRate),
  );
  const estimatedNarrationSec = Number(
    (
      estDurs.reduce((sum, d) => sum + d, 0) +
      Math.max(0, items.length - 1) * beatGap
    ).toFixed(2),
  );

  const slotSec = MAX_ANIMATION_DURATION_SEC / Math.max(1, items.length);
  const beats: NarrationBeat[] = items.map((item, idx) => {
    const dur = estDurs[idx];
    const startSec = Number((idx * slotSec).toFixed(2));
    const endSec = Number(
      Math.min(MAX_ANIMATION_DURATION_SEC, (idx + 1) * slotSec).toFixed(2),
    );
    return {
      beatId: item.beatId,
      phase: item.phase,
      text: item.text,
      startSec,
      endSec,
      estimatedSec: dur,
    };
  });

  return {
    conceptId,
    language,
    sceneKind,
    addendA,
    addendB,
    secondaryA,
    secondaryB,
    speechRate: chosenRate,
    estimatedNarrationSec,
    animationDurationSec: MAX_ANIMATION_DURATION_SEC,
    withinLimit: estimatedNarrationSec <= HARD_NARRATION_LIMIT_SEC,
    wasCondensed,
    beats,
    fullScript: beats.map((b) => b.text).join(" "),
  };
}

function buildDynamicAdditionBeats(
  language: AppLanguage,
  a: number,
  b: number,
): RawBeatInput[] {
  const tot = a + b;
  const numMap = NUMBER_WORDS_BY_LANG[language];
  const countWords = Array.from({ length: tot }, (_, i) => numMap[i + 1] ?? String(i + 1)).join(", ");
  if (language === "hi") {
    return [
      { beatId: "intro", phase: "groupA", text: `पहले ${a} हैं।` },
      { beatId: "add", phase: "addGroupB", text: `${b} और जोड़ते हैं।` },
      { beatId: "count", phase: "countAll", text: `गिनें: ${countWords}।` },
      { beatId: "result", phase: "celebrate", text: `${a} और ${b} बराबर ${tot}!` },
    ];
  }
  if (language === "gu") {
    return [
      { beatId: "intro", phase: "groupA", text: `પહેલા ${a} છે.` },
      { beatId: "add", phase: "addGroupB", text: `${b} વધુ ઉમેરીએ.` },
      { beatId: "count", phase: "countAll", text: `ગણો: ${countWords}.` },
      { beatId: "result", phase: "celebrate", text: `${a} વત્તા ${b} બરાબર ${tot}!` },
    ];
  }
  return [
    { beatId: "intro", phase: "groupA", text: `We start with ${numMap[a] ?? a}.` },
    { beatId: "add", phase: "addGroupB", text: `Add ${numMap[b] ?? b} more.` },
    { beatId: "count", phase: "countAll", text: `Count: ${countWords}.` },
    {
      beatId: "result",
      phase: "celebrate",
      text: `${numMap[a] ?? a} plus ${numMap[b] ?? b} equals ${numMap[tot] ?? tot}!`,
    },
  ];
}

function formatIntlComma(num: number): string {
  return num.toLocaleString("en-US");
}

function buildMeasurementBeats(
  language: AppLanguage,
  direction: "unit_relation" | "large_to_small" | "small_to_large",
  wholeLarge: number,
  partSmall: number,
  totalSmall: number,
  factor: number,
): RawBeatInput[] {
  const bigGrams = wholeLarge * factor;
  if (direction === "unit_relation") {
    if (language === "hi") {
      return [
        { beatId: "groupA", phase: "groupA", text: "यह 1 किलो चीनी है।" },
        { beatId: "addGroupB", phase: "addGroupB", text: "1 किलो मतलब 1,000 ग्राम!" },
        { beatId: "combineCount", phase: "countAll", text: "दस सौ-ग्राम ब्लॉक जोड़ो।" },
        { beatId: "equation", phase: "revealEquation", text: "1 किग्रा = 1,000 ग्राम!" },
        { beatId: "celebrate", phase: "celebrate", text: "शाबाश!" },
      ];
    }
    if (language === "gu") {
      return [
        { beatId: "groupA", phase: "groupA", text: "આ 1 કિલો ખાંડ છે." },
        { beatId: "addGroupB", phase: "addGroupB", text: "1 કિલો એટલે 1,000 ગ્રામ!" },
        { beatId: "combineCount", phase: "countAll", text: "દસ સો-ગ્રામ બ્લોક ગણો." },
        { beatId: "equation", phase: "revealEquation", text: "1 કિગ્રા = 1,000 ગ્રામ!" },
        { beatId: "celebrate", phase: "celebrate", text: "શાબાશ!" },
      ];
    }
    return [
      { beatId: "groupA", phase: "groupA", text: "1 big kg sugar bag." },
      { beatId: "addGroupB", phase: "addGroupB", text: "1 kg equals 1,000 grams!" },
      { beatId: "combineCount", phase: "countAll", text: "Count 100 g blocks!" },
      { beatId: "equation", phase: "revealEquation", text: "1 kg is 1,000 g!" },
      { beatId: "celebrate", phase: "celebrate", text: "Super!" },
    ];
  }

  if (direction === "small_to_large") {
    const tFmt = formatIntlComma(totalSmall);
    const bigFmt = formatIntlComma(bigGrams);
    if (language === "hi") {
      return [
        { beatId: "groupA", phase: "groupA", text: `कुल ${tFmt} ग्राम हैं।` },
        { beatId: "addGroupB", phase: "addGroupB", text: `${bigFmt} ग्राम से ${wholeLarge} किग्रा!` },
        { beatId: "combineCount", phase: "countAll", text: `बचे ${partSmall} ग्राम।` },
        { beatId: "equation", phase: "revealEquation", text: `${wholeLarge} किग्रा ${partSmall} ग्राम!` },
        { beatId: "celebrate", phase: "celebrate", text: "वाह!" },
      ];
    }
    if (language === "gu") {
      return [
        { beatId: "groupA", phase: "groupA", text: `કુલ ${tFmt} ગ્રામ છે.` },
        { beatId: "addGroupB", phase: "addGroupB", text: `${bigFmt} ગ્રામના ${wholeLarge} કિગ્રા!` },
        { beatId: "combineCount", phase: "countAll", text: `બાકી ${partSmall} ગ્રામ.` },
        { beatId: "equation", phase: "revealEquation", text: `${wholeLarge} કિગ્રા ${partSmall} ગ્રામ!` },
        { beatId: "celebrate", phase: "celebrate", text: "વાહ!" },
      ];
    }
    return [
      { beatId: "groupA", phase: "groupA", text: `We have ${tFmt} grams.` },
      { beatId: "addGroupB", phase: "addGroupB", text: `${bigFmt} g makes ${wholeLarge} kg!` },
      { beatId: "combineCount", phase: "countAll", text: `Plus ${partSmall} g left.` },
      { beatId: "equation", phase: "revealEquation", text: `${wholeLarge} kg ${partSmall} g!` },
      { beatId: "celebrate", phase: "celebrate", text: "Awesome!" },
    ];
  }

  const bigFmt = formatIntlComma(bigGrams);
  const totFmt = formatIntlComma(totalSmall);
  if (language === "hi") {
    return [
      { beatId: "groupA", phase: "groupA", text: `${wholeLarge} किग्रा मतलब ${bigFmt} ग्राम।` },
      { beatId: "addGroupB", phase: "addGroupB", text: `${partSmall} ग्राम और जोड़ो!` },
      { beatId: "combineCount", phase: "countAll", text: "थैले और ग्राम गिनो।" },
      { beatId: "equation", phase: "revealEquation", text: `कुल ${totFmt} ग्राम!` },
      { beatId: "celebrate", phase: "celebrate", text: "शाबाश!" },
    ];
  }
  if (language === "gu") {
    return [
      { beatId: "groupA", phase: "groupA", text: `${wholeLarge} કિગ્રા એટલે ${bigFmt} ગ્રામ.` },
      { beatId: "addGroupB", phase: "addGroupB", text: `${partSmall} ગ્રામ ઉમેરો!` },
      { beatId: "combineCount", phase: "countAll", text: "થેલી અને ગ્રામ ગણો." },
      { beatId: "equation", phase: "revealEquation", text: `કુલ ${totFmt} ગ્રામ!` },
      { beatId: "celebrate", phase: "celebrate", text: "શાબાશ!" },
    ];
  }
  return [
    { beatId: "groupA", phase: "groupA", text: `${wholeLarge} kg is ${bigFmt} g.` },
    { beatId: "addGroupB", phase: "addGroupB", text: `Add ${partSmall} g more!` },
    { beatId: "combineCount", phase: "countAll", text: "Tap units to check!" },
    { beatId: "equation", phase: "revealEquation", text: `Total is ${totFmt} g!` },
    { beatId: "celebrate", phase: "celebrate", text: "Great job!" },
  ];
}

export function buildMicroNarrationPlan(
  concept: ConceptLesson,
  language: AppLanguage,
  subSceneIndex = 0,
): InteractiveMicroPlan {
  const conceptId = concept.concept_id ?? "concept";
  const preset = CHAPTER3_SCRIPT_MAP[conceptId];
  if (preset) {
    return fitBeatsWithinBudget(
      conceptId,
      language,
      preset.sceneKind,
      preset.addendA,
      preset.addendB,
      preset.secondaryA,
      preset.secondaryB,
      preset.beats[language],
    );
  }

  const anim = concept.animation_spec;
  if (anim?.archetype === "measurement_conversion") {
    const factor =
      anim.conversion_factor && anim.conversion_factor > 0 ? anim.conversion_factor : 1000;
    const rawDir = anim.conversion_direction || "large_to_small";
    const unitLarge = anim.unit_large || "kg";
    const unitSmall = anim.unit_small || "g";

    const rawExamples = Array.isArray(anim.examples) ? [...anim.examples] : [];
    const primaryTotal =
      anim.result_value > 0
        ? anim.result_value
        : anim.left_value * factor + anim.right_value;
    if (anim.left_value > 0 || anim.right_value > 0 || anim.result_value > 0) {
      const hasPrimary = rawExamples.some(
        (ex) =>
          ex.whole_large === anim.left_value &&
          ex.part_small === anim.right_value &&
          (ex.total_small > 0 ? ex.total_small : ex.whole_large * factor + ex.part_small) ===
            primaryTotal,
      );
      const primaryItem = {
        label_en:
          rawDir === "small_to_large"
            ? `${formatIntlComma(primaryTotal)} ${unitSmall}`
            : rawDir === "unit_relation"
              ? `1 ${unitLarge} = ${formatIntlComma(factor)} ${unitSmall}`
              : `${anim.left_value} ${unitLarge}${anim.right_value > 0 ? ` ${anim.right_value} ${unitSmall}` : ""}`,
        label_hi:
          rawDir === "small_to_large"
            ? `${formatIntlComma(primaryTotal)} ग्राम`
            : rawDir === "unit_relation"
              ? `1 किग्रा = ${formatIntlComma(factor)} ग्राम`
              : `${anim.left_value} किग्रा${anim.right_value > 0 ? ` ${anim.right_value} ग्राम` : ""}`,
        label_gu:
          rawDir === "small_to_large"
            ? `${formatIntlComma(primaryTotal)} ગ્રામ`
            : rawDir === "unit_relation"
              ? `1 કિગ્રા = ${formatIntlComma(factor)} ગ્રામ`
              : `${anim.left_value} કિગ્રા${anim.right_value > 0 ? ` ${anim.right_value} ગ્રામ` : ""}`,
        conversion_direction: rawDir === "mixed_practice" ? "large_to_small" : rawDir,
        whole_large: anim.left_value || 1,
        part_small: anim.right_value || 0,
        total_small: primaryTotal,
      };
      if (rawExamples.length === 0) {
        rawExamples.push(primaryItem);
      } else if (!hasPrimary && rawDir !== "mixed_practice") {
        rawExamples.unshift(primaryItem);
      }
    }

    const examples =
      rawExamples.length > 0
        ? rawExamples
        : [
            {
              label_en: `1 ${unitLarge} = ${formatIntlComma(factor)} ${unitSmall}`,
              label_hi: `1 किग्रा = ${formatIntlComma(factor)} ग्राम`,
              label_gu: `1 કિગ્રા = ${formatIntlComma(factor)} ગ્રામ`,
              conversion_direction: "unit_relation",
              whole_large: 1,
              part_small: 0,
              total_small: factor,
            },
          ];

    const safeSubIdx = Math.min(Math.max(0, subSceneIndex), examples.length - 1);
    const activeEx = examples[safeSubIdx];
    const dir = (
      activeEx.conversion_direction === "small_to_large"
        ? "small_to_large"
        : activeEx.conversion_direction === "unit_relation"
          ? "unit_relation"
          : "large_to_small"
    ) as "unit_relation" | "large_to_small" | "small_to_large";
    const totalSmall =
      activeEx.total_small > 0
        ? activeEx.total_small
        : activeEx.whole_large * factor + activeEx.part_small;
    const wholeLarge =
      dir === "small_to_large"
        ? Math.floor(totalSmall / factor)
        : activeEx.whole_large;
    const partSmall =
      dir === "small_to_large" ? totalSmall % factor : activeEx.part_small;
    const bigGrams = wholeLarge * factor;

    const allowedMeasNums = [wholeLarge, partSmall, totalSmall, bigGrams, factor, 1, 100];
    const mb = concept.micro_beats?.[language];
    const useGeminiBeats =
      safeSubIdx === 0 &&
      examples.length <= 1 &&
      microBeatsMatchResolvedExample(mb, allowedMeasNums);
    const rawBeats: RawBeatInput[] = useGeminiBeats && mb
      ? [
          { beatId: "groupA", phase: "groupA", text: mb.beat1_intro },
          { beatId: "addGroupB", phase: "addGroupB", text: mb.beat2_action },
          { beatId: "combineCount", phase: "countAll", text: mb.beat3_count },
          { beatId: "equation", phase: "revealEquation", text: mb.beat4_equation },
          { beatId: "celebrate", phase: "celebrate", text: mb.beat5_celebrate },
        ]
      : buildMeasurementBeats(
          language,
          dir,
          wholeLarge,
          partSmall,
          totalSmall,
          factor,
        );

    const eqText =
      dir === "unit_relation"
        ? `1 ${unitLarge} = ${formatIntlComma(factor)} ${unitSmall}`
        : dir === "small_to_large"
          ? `${formatIntlComma(totalSmall)} ${unitSmall} = ${wholeLarge} ${unitLarge} ${partSmall} ${unitSmall}`
          : `${wholeLarge} ${unitLarge} ${partSmall} ${unitSmall} = ${formatIntlComma(totalSmall)} ${unitSmall}`;

    const plan = fitBeatsWithinBudget(
      `${conceptId}-sub${safeSubIdx}`,
      language,
      "measurement_conversion",
      wholeLarge,
      partSmall,
      0,
      0,
      rawBeats,
    );
    plan.setting = anim.setting || "market";
    plan.propKind = anim.prop_kind || "sugar_bags";
    plan.equationText = eqText;
    plan.resolvedExample = {
      conceptId: `${conceptId}-sub${safeSubIdx}`,
      archetype: "measurement_conversion",
      setting: plan.setting,
      propKind: plan.propKind,
      equationText: eqText,
      subSceneIndex: safeSubIdx,
      leftValue: wholeLarge,
      rightValue: partSmall,
      totalValue: totalSmall,
      expectedNumbers: allowedMeasNums,
    };
    plan.measurement = {
      unitLarge,
      unitSmall,
      factor,
      direction: dir,
      wholeLarge,
      partSmall,
      totalSmall,
      subSceneIndex: safeSubIdx,
      subSceneCount: examples.length,
      subSceneLabels: examples.map((ex) =>
        language === "hi"
          ? ex.label_hi || ex.label_en
          : language === "gu"
            ? ex.label_gu || ex.label_en
            : ex.label_en || `${ex.whole_large} kg ${ex.part_small} g`,
      ),
    };
    return plan;
  }

  if (anim) {
    const propKind = anim.prop_kind || "stars";
    const setting = anim.setting || "meadow";
    const arch = anim.archetype || "general_concept";
    const eqText = anim.equation_text || "";

    const isMultShape =
      arch === "equal_groups" ||
      arch === "repeated_addition" ||
      (arch === "word_problem" && anim.group_count > 0 && anim.items_per_group > 0);
    if (isMultShape) {
      const gc = Math.max(1, anim.group_count || anim.left_value || 1);
      const ipg = Math.max(1, anim.items_per_group || anim.right_value || 1);
      const tot = gc * ipg;
      const allowedMultNums = [
        gc,
        ipg,
        tot,
        ...Array.from({ length: gc }, (_, idx) => (idx + 1) * ipg),
      ];
      const mb = concept.micro_beats?.[language];
      const useMb = microBeatsMatchResolvedExample(mb, allowedMultNums);
      const rawBeats: RawBeatInput[] =
        useMb && mb
          ? [
              { beatId: "groupA", phase: "groupA", text: mb.beat1_intro },
              { beatId: "addGroupB", phase: "addGroupB", text: mb.beat2_action },
              { beatId: "combineCount", phase: "countAll", text: mb.beat3_count },
              { beatId: "equation", phase: "revealEquation", text: mb.beat4_equation },
              { beatId: "celebrate", phase: "celebrate", text: mb.beat5_celebrate },
            ]
          : language === "hi"
            ? [
                { beatId: "groupA", phase: "groupA", text: `${gc} बराबर समूह हैं।` },
                { beatId: "addGroupB", phase: "addGroupB", text: `हर समूह में ${ipg}!` },
                { beatId: "combineCount", phase: "countAll", text: "समूह दबाकर गिनो।" },
                { beatId: "equation", phase: "revealEquation", text: `${gc} गुणा ${ipg} बराबर ${tot}!` },
                { beatId: "celebrate", phase: "celebrate", text: "शाबाश!" },
              ]
            : language === "gu"
              ? [
                  { beatId: "groupA", phase: "groupA", text: `${gc} સમાન જૂથ છે.` },
                  { beatId: "addGroupB", phase: "addGroupB", text: `દરેકમાં ${ipg}!` },
                  { beatId: "combineCount", phase: "countAll", text: "જૂથ દબાવી ગણો." },
                  { beatId: "equation", phase: "revealEquation", text: `${gc} ગુણ્યા ${ipg} બરાબર ${tot}!` },
                  { beatId: "celebrate", phase: "celebrate", text: "શાબાશ!" },
                ]
              : [
                  { beatId: "groupA", phase: "groupA", text: `${gc} equal groups.` },
                  { beatId: "addGroupB", phase: "addGroupB", text: `${ipg} in each group!` },
                  { beatId: "combineCount", phase: "countAll", text: "Tap groups to skip count!" },
                  { beatId: "equation", phase: "revealEquation", text: `${gc} times ${ipg} is ${tot}!` },
                  { beatId: "celebrate", phase: "celebrate", text: "Awesome!" },
                ];
      const canonicalEq = `${gc} × ${ipg} = ${tot}`;
      const plan = fitBeatsWithinBudget(
        conceptId,
        language,
        "equal_groups",
        gc,
        ipg,
        0,
        0,
        rawBeats,
      );
      plan.setting = setting;
      plan.propKind = propKind;
      plan.equationText = canonicalEq;
      plan.resolvedExample = {
        conceptId,
        archetype: "equal_groups",
        setting,
        propKind,
        equationText: canonicalEq,
        subSceneIndex: 0,
        leftValue: gc,
        rightValue: ipg,
        totalValue: tot,
        expectedNumbers: allowedMultNums,
      };
      plan.equalGroups = {
        groupCount: gc,
        itemsPerGroup: ipg,
        total: tot,
        propKind,
        isRepeatedAddition: arch === "repeated_addition",
      };
      return plan;
    }

    const rawLv =
      anim.left_value > 0
        ? anim.left_value
        : anim.left_tens * 10 + anim.left_ones;
    const rawRv =
      anim.right_value > 0
        ? anim.right_value
        : anim.right_tens * 10 + anim.right_ones;
    const isPlaceValShape =
      arch === "place_value_addition" ||
      ((arch === "single_addition" || arch === "word_problem") &&
        (rawLv >= 10 || rawRv >= 10 || rawLv + rawRv > 12));
    if (isPlaceValShape && (rawLv > 0 || rawRv > 0)) {
      const lv = rawLv;
      const rv = rawRv;
      const tot = lv + rv;
      const lT = Math.floor(lv / 10);
      const lO = lv % 10;
      const rT = Math.floor(rv / 10);
      const rO = rv % 10;
      const allowedPvNums = [lv, rv, tot, lT, lO, rT, rO, lT + rT, lO + rO];
      const mb = concept.micro_beats?.[language];
      const useMb = microBeatsMatchResolvedExample(mb, allowedPvNums);
      const rawBeats: RawBeatInput[] =
        useMb && mb
          ? [
              { beatId: "groupA", phase: "groupA", text: mb.beat1_intro },
              { beatId: "addGroupB", phase: "addGroupB", text: mb.beat2_action },
              { beatId: "combineCount", phase: "countAll", text: mb.beat3_count },
              { beatId: "equation", phase: "revealEquation", text: mb.beat4_equation },
              { beatId: "celebrate", phase: "celebrate", text: mb.beat5_celebrate },
            ]
          : language === "hi"
            ? [
                { beatId: "groupA", phase: "groupA", text: `${lT} दहाई ${lO} इकाई।` },
                { beatId: "addGroupB", phase: "addGroupB", text: `${rT} दहाई ${rO} इकाई जोड़ो!` },
                { beatId: "combineCount", phase: "countAll", text: "दहाई और इकाई गिनो।" },
                { beatId: "equation", phase: "revealEquation", text: `${lv} और ${rv} बराबर ${tot}!` },
                { beatId: "celebrate", phase: "celebrate", text: "वाह!" },
              ]
            : language === "gu"
              ? [
                  { beatId: "groupA", phase: "groupA", text: `${lT} દશક ${lO} એકમ.` },
                  { beatId: "addGroupB", phase: "addGroupB", text: `${rT} દશક ${rO} ઉમેરો!` },
                  { beatId: "combineCount", phase: "countAll", text: "દશક અને એકમ ગણો." },
                  { beatId: "equation", phase: "revealEquation", text: `${lv} વત્તા ${rv} બરાબર ${tot}!` },
                  { beatId: "celebrate", phase: "celebrate", text: "વાહ!" },
                ]
              : [
                  { beatId: "groupA", phase: "groupA", text: `${lT} tens and ${lO} ones.` },
                  { beatId: "addGroupB", phase: "addGroupB", text: `Add ${rT} tens ${rO} ones!` },
                  { beatId: "combineCount", phase: "countAll", text: "Count tens then ones!" },
                  { beatId: "equation", phase: "revealEquation", text: `${lv} plus ${rv} is ${tot}!` },
                  { beatId: "celebrate", phase: "celebrate", text: "Super!" },
                ];
      const canonicalEq = `${lv} + ${rv} = ${tot}`;
      const plan = fitBeatsWithinBudget(
        conceptId,
        language,
        "place_value_addition",
        lv,
        rv,
        0,
        0,
        rawBeats,
      );
      plan.setting = setting === "playroom" ? "classroom" : setting;
      plan.propKind = propKind === "marbles" || propKind === "pencils" || propKind === "sticks" ? propKind : "sticks";
      plan.equationText = canonicalEq;
      plan.resolvedExample = {
        conceptId,
        archetype: "place_value_addition",
        setting: plan.setting,
        propKind: plan.propKind,
        equationText: canonicalEq,
        subSceneIndex: 0,
        leftValue: lv,
        rightValue: rv,
        totalValue: tot,
        expectedNumbers: allowedPvNums,
      };
      plan.placeValue = {
        leftValue: lv,
        rightValue: rv,
        totalValue: tot,
        leftTens: lT,
        leftOnes: lO,
        rightTens: rT,
        rightOnes: rO,
        propKind: plan.propKind,
      };
      return plan;
    }

    if (anim.left_value > 0 || anim.right_value > 0) {
      // Small single-digit addition without clamping: any operand >= 10 was promoted above.
      const a = anim.left_value;
      const b = anim.right_value;
      const tot = a + b;
      let mappedKind: InteractiveSceneKind = "generic_addition";
      const pk = propKind.toLowerCase();
      if (pk.includes("duck")) mappedKind = "ducks";
      else if (pk.includes("balloon")) mappedKind = "balloons";
      else if (pk.includes("finger")) mappedKind = "fingers";
      else if (pk.includes("apple")) mappedKind = "apples";

      const allowedAddNums = [
        a,
        b,
        tot,
        ...Array.from({ length: tot }, (_, idx) => idx + 1),
      ];
      const mb = concept.micro_beats?.[language];
      const useMb = microBeatsMatchResolvedExample(mb, allowedAddNums);
      const rawBeats: RawBeatInput[] =
        useMb && mb
          ? [
              { beatId: "groupA", phase: "groupA", text: mb.beat1_intro },
              { beatId: "addGroupB", phase: "addGroupB", text: mb.beat2_action },
              { beatId: "combineCount", phase: "countAll", text: mb.beat3_count },
              { beatId: "equation", phase: "revealEquation", text: mb.beat4_equation },
              { beatId: "celebrate", phase: "celebrate", text: mb.beat5_celebrate },
            ]
          : buildDynamicAdditionBeats(language, a, b);
      const canonicalEq = eqText || `${a} + ${b} = ${tot}`;
      const plan = fitBeatsWithinBudget(
        conceptId,
        language,
        mappedKind,
        a,
        b,
        0,
        0,
        rawBeats,
      );
      plan.setting = setting;
      plan.propKind = propKind;
      plan.equationText = canonicalEq;
      plan.resolvedExample = {
        conceptId,
        archetype: mappedKind,
        setting,
        propKind,
        equationText: canonicalEq,
        subSceneIndex: 0,
        leftValue: a,
        rightValue: b,
        totalValue: tot,
        expectedNumbers: allowedAddNums,
      };
      return plan;
    }
  }

  // Regex & micro_beats fallback for legacy single-page uploads without animation_spec
  const enText = [
    concept.canonical_title_en ?? concept.title,
    concept.explanation,
    concept.real_life_example,
  ]
    .join(" ")
    .toLowerCase();
  const addMatch = enText.match(/\b([1-9])\s*(?:\+|plus|and)\s*([1-9])\b/);
  if (
    addMatch &&
    (enText.includes("add") || enText.includes("plus") || enText.includes("+"))
  ) {
    const a = Number(addMatch[1]);
    const b = Number(addMatch[2]);
    if (a + b <= 10) {
      let sceneKind: InteractiveSceneKind = "generic_addition";
      if (enText.includes("duck")) sceneKind = "ducks";
      else if (enText.includes("balloon")) sceneKind = "balloons";
      else if (enText.includes("finger")) sceneKind = "fingers";
      else if (enText.includes("apple")) sceneKind = "apples";

      return fitBeatsWithinBudget(
        conceptId,
        language,
        sceneKind,
        a,
        b,
        0,
        0,
        buildDynamicAdditionBeats(language, a, b),
      );
    }
  }

  if (concept.micro_beats?.[language]) {
    const mb = concept.micro_beats[language];
    return fitBeatsWithinBudget(
      conceptId,
      language,
      "passive_video",
      0,
      0,
      0,
      0,
      [
        { beatId: "groupA", phase: "groupA", text: mb.beat1_intro },
        { beatId: "addGroupB", phase: "addGroupB", text: mb.beat2_action },
        { beatId: "combineCount", phase: "countAll", text: mb.beat3_count },
        { beatId: "equation", phase: "revealEquation", text: mb.beat4_equation },
        { beatId: "celebrate", phase: "celebrate", text: mb.beat5_celebrate },
      ],
    );
  }

  const localized = getLocalizedConceptFields(concept, language);
  const rawScript = localized.story_narration || localized.explanation;
  return fitBeatsWithinBudget(
    conceptId,
    language,
    "passive_video",
    0,
    0,
    0,
    0,
    [{ beatId: "story", phase: "celebrate", text: rawScript }],
  );
}
