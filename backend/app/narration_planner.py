"""Concise multilingual micro-narration planner and duration validator (strictly local).

Ensures every concept narration in English (en), Hindi (hi), and Gujarati (gu):
- Conveys the complete learning objective for ~5-year-old learners.
- Reliably fits within an 8–9 second narration target inside a 10.0-second max animation.
- Automatically condenses overly long scripts instead of truncating speech or using unnatural speeds.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

MAX_ANIMATION_DURATION_SEC = 10.0
TARGET_NARRATION_MAX_SEC = 9.0
HARD_NARRATION_LIMIT_SEC = 9.5
MIN_NATURAL_SPEECH_RATE = 0.96
MAX_NATURAL_SPEECH_RATE = 1.10

NUMBER_NAMES: dict[str, dict[int, str]] = {
    "en": {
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
    "hi": {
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
    "gu": {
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
}


@dataclass(frozen=True)
class NarrationBeat:
    """One synchronized narration clause mapped to an animation timeline window."""

    beat_id: str
    phase: str
    text: str
    start_sec: float
    end_sec: float
    estimated_sec: float


@dataclass(frozen=True)
class MicroNarrationPlan:
    """Validated narration plan paired with <=10.0s animation timeline."""

    concept_id: str
    language: str
    scene_kind: str
    speech_rate: float
    estimated_narration_sec: float
    animation_duration_sec: float
    within_limit: bool
    was_condensed: bool
    beats: tuple[NarrationBeat, ...]

    @property
    def full_script(self) -> str:
        return " ".join(b.text for b in self.beats if b.text.strip())


def _count_english_syllables(word: str) -> int:
    clean = re.sub(r"[^a-zA-Z]", "", word).lower()
    if not clean:
        return 0
    if len(clean) <= 3:
        return 1
    clean = re.sub(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$", "", clean)
    clean = re.sub(r"^y", "", clean)
    groups = re.findall(r"[aeiouy]{1,2}", clean)
    return max(1, len(groups))


def _count_indic_syllables(word: str) -> float:
    """Approximate spoken syllable count for Devanagari (hi) and Gujarati (gu) tokens.

    Note: In Hindi/Gujarati abugida script, medial/final schwa-deleted coda consonants
    (e.g., एक, तीन, चार, बत्तख, ત્રણ, બતક) do not add full open syllables unless
    carrying a vowel sign, so we weight vowel-bearing akshars plus coda consonants.
    """
    clean = re.sub(r"[^\u0900-\u097F\u0A80-\u0AFF]", "", word)
    if not clean:
        return 0.0
    deva_base = len(re.findall(r"[\u0904-\u0939\u0958-\u0961]", clean))
    guj_base = len(re.findall(r"[\u0A85-\u0AB9\u0AE0-\u0AE1]", clean))
    vowel_signs = len(re.findall(r"[\u093E-\u094C\u0962-\u0963\u0ABE-\u0ACC]", clean))
    halants = len(re.findall(r"[\u094D\u0ACD]", clean))
    akshars = max(1.0, float(max(deva_base, guj_base) - halants))
    # Vowel signs indicate explicit sounded syllables; bare final consonants compress (~0.65).
    return max(1.0, vowel_signs + max(0.0, akshars - vowel_signs) * 0.65)


def estimate_text_duration_sec(text: str, language: str, rate: float = 1.0) -> float:
    """Estimate natural spoken duration in seconds for en, hi, or gu."""
    clean = text.strip()
    if not clean:
        return 0.0

    # Expand bare digits so numbers like "7" are weighted at full spoken length.
    num_map = NUMBER_NAMES.get(language, NUMBER_NAMES["en"])
    expanded = re.sub(
        r"\b(10|[1-9])\b",
        lambda m: num_map.get(int(m.group(1)), m.group(1)),
        clean,
    )
    thousands_filler = (
        "five thousand"
        if language == "en"
        else ("पाँच हज़ार" if language == "hi" else "પાંચ હજાર")
    )
    small_multi_filler = (
        "fifty" if language == "en" else ("पचास" if language == "hi" else "પચાસ")
    )
    expanded = re.sub(
        r"\b\d{1,3}(?:,\d{3})+\b|\b\d{4,}\b",
        thousands_filler,
        expanded,
    )
    expanded = re.sub(r"\b\d{2,3}\b", small_multi_filler, expanded)
    expanded = expanded.replace("+", " plus " if language == "en" else (" और " if language == "hi" else " વત્તા "))
    expanded = expanded.replace("=", " equals " if language == "en" else (" बराबर " if language == "hi" else " બરાબર "))

    tokens = [tok for tok in re.split(r"\s+", expanded) if tok]
    if language == "en":
        syllables = sum(_count_english_syllables(t) for t in tokens)
        syllables_per_sec = 2.85
    elif language == "hi":
        syllables = sum(_count_indic_syllables(t) for t in tokens)
        syllables_per_sec = 3.15
    else:  # gu
        syllables = sum(_count_indic_syllables(t) for t in tokens)
        syllables_per_sec = 3.10

    comma_pauses = clean.count(",") * 0.14 + clean.count(":") * 0.14
    sentence_pauses = max(1, len(re.findall(r"[.!?।]", clean))) * 0.24
    safe_rate = max(0.75, min(1.35, rate))
    raw_sec = (syllables / syllables_per_sec) + comma_pauses + sentence_pauses
    return round(raw_sec / safe_rate, 2)


# ---------------------------------------------------------------------------
# Chapter 3 Authoritative Concise Micro-Scripts (Complete & Child-Friendly)
# ---------------------------------------------------------------------------

CHAPTER3_BEATS: dict[str, dict[str, tuple[str, list[tuple[str, str, str]]]]] = {
    # Concept 0: 3 apples + 2 apples = 5 apples
    "944daae6cf5e4751b45b8de0d3cd156c": {
        "en": (
            "apples",
            [
                ("groupA", "groupA", "3 red apples."),
                ("addGroupB", "addGroupB", "Add 2!"),
                ("combineCount", "countAll", "1 2 3 4 5."),
                ("equation", "revealEquation", "3 plus 2 is 5!"),
                ("celebrate", "celebrate", "Yum!"),
            ],
        ),
        "hi": (
            "apples",
            [
                ("groupA", "groupA", "तीन लाल सेब।"),
                ("addGroupB", "addGroupB", "दो जोड़ो!"),
                ("combineCount", "countAll", "एक दो तीन चार पाँच।"),
                ("equation", "revealEquation", "तीन दो पाँच!"),
                ("celebrate", "celebrate", "वाह!"),
            ],
        ),
        "gu": (
            "apples",
            [
                ("groupA", "groupA", "ત્રણ લાલ સફરજન."),
                ("addGroupB", "addGroupB", "બે ઉમેરો!"),
                ("combineCount", "countAll", "એક બે ત્રણ ચાર પાંચ."),
                ("equation", "revealEquation", "ત્રણ બે પાંચ!"),
                ("celebrate", "celebrate", "વાહ!"),
            ],
        ),
    },
    # Concept 1: Activity 1 — 3 ducks + 2 ducks = 5 ducks
    "c3d2a1b40e5f4a889c1d2e3f4a5b6c01": {
        "en": (
            "ducks",
            [
                ("groupA", "groupA", "3 ducks swim."),
                ("addGroupB", "addGroupB", "Add 2!"),
                ("combineCount", "countAll", "1 2 3 4 5."),
                ("equation", "revealEquation", "3 plus 2 is 5!"),
                ("celebrate", "celebrate", "Yay!"),
            ],
        ),
        "hi": (
            "ducks",
            [
                ("groupA", "groupA", "तीन बत्तख हैं।"),
                ("addGroupB", "addGroupB", "दो आईं!"),
                ("combineCount", "countAll", "एक दो तीन चार पाँच।"),
                ("equation", "revealEquation", "तीन दो पाँच!"),
                ("celebrate", "celebrate", "वाह!"),
            ],
        ),
        "gu": (
            "ducks",
            [
                ("groupA", "groupA", "ત્રણ બતક તરે."),
                ("addGroupB", "addGroupB", "બે આવી!"),
                ("combineCount", "countAll", "એક બે ત્રણ ચાર પાંચ."),
                ("equation", "revealEquation", "ત્રણ બે પાંચ!"),
                ("celebrate", "celebrate", "વાહ!"),
            ],
        ),
    },
    # Concept 2: Activity 2 — 4 balloons + 3 balloons = 7 balloons
    "c3d2a1b40e5f4a889c1d2e3f4a5b6c02": {
        "en": (
            "balloons",
            [
                ("groupA", "groupA", "4 balloons."),
                ("addGroupB", "addGroupB", "Plus 3!"),
                ("combineCount", "countAll", "1 2 3 4 5 6 7!"),
                ("equation", "revealEquation", "4 plus 3 is 7!"),
                ("celebrate", "celebrate", "Yay!"),
            ],
        ),
        "hi": (
            "balloons",
            [
                ("groupA", "groupA", "चार गुब्बारे।"),
                ("addGroupB", "addGroupB", "तीन आए!"),
                ("combineCount", "countAll", "एक दो तीन चार पाँच छह सात!"),
                ("equation", "revealEquation", "चार तीन सात!"),
                ("celebrate", "celebrate", "वाह!"),
            ],
        ),
        "gu": (
            "balloons",
            [
                ("groupA", "groupA", "ચાર ફુગ્ગા."),
                ("addGroupB", "addGroupB", "ત્રણ આવ્યા!"),
                ("combineCount", "countAll", "એક બે ત્રણ ચાર પાંચ છ સાત!"),
                ("equation", "revealEquation", "ચાર ત્રણ સાત!"),
                ("celebrate", "celebrate", "વાહ!"),
            ],
        ),
    },
    # Concept 3: Activity 3 — 3 fingers + 1 finger = 4 fingers
    "766047bf72bb45a68c76d2197becfb60": {
        "en": (
            "fingers",
            [
                ("groupA", "groupA", "3 fingers."),
                ("addGroupB", "addGroupB", "Add 1!"),
                ("combineCount", "countAll", "1 2 3 4."),
                ("equation", "revealEquation", "3 plus 1 is 4!"),
                ("celebrate", "celebrate", "Yay!"),
            ],
        ),
        "hi": (
            "fingers",
            [
                ("groupA", "groupA", "तीन उंगलियाँ।"),
                ("addGroupB", "addGroupB", "एक जोड़ो!"),
                ("combineCount", "countAll", "एक दो तीन चार।"),
                ("equation", "revealEquation", "तीन एक चार!"),
                ("celebrate", "celebrate", "वाह!"),
            ],
        ),
        "gu": (
            "fingers",
            [
                ("groupA", "groupA", "ત્રણ આંગળી."),
                ("addGroupB", "addGroupB", "એક ઉમેરો!"),
                ("combineCount", "countAll", "એક બે ત્રણ ચાર."),
                ("equation", "revealEquation", "ત્રણ એક ચાર!"),
                ("celebrate", "celebrate", "વાહ!"),
            ],
        ),
    },
    # Concept 4: Counting Ducks and Balloons (3+2=5 ducks & 4+3=7 balloons)
    "ba2533b7bc8c45c6acb858a5457d2970": {
        "en": (
            "ducks_and_balloons",
            [
                ("groupA", "groupA", "3 ducks plus 2!"),
                ("addGroupB", "addGroupB", "4 balloons plus 3!"),
                ("combineCount", "countAll", "Tap to count!"),
                ("equation", "revealEquation", "5 and 7!"),
                ("celebrate", "celebrate", "Super!"),
            ],
        ),
        "hi": (
            "ducks_and_balloons",
            [
                ("groupA", "groupA", "तीन बत्तख दो!"),
                ("addGroupB", "addGroupB", "चार गुब्बारे तीन!"),
                ("combineCount", "countAll", "टैप कर गिनो!"),
                ("equation", "revealEquation", "पाँच और सात!"),
                ("celebrate", "celebrate", "शाबाश!"),
            ],
        ),
        "gu": (
            "ducks_and_balloons",
            [
                ("groupA", "groupA", "ત્રણ બતક બે!"),
                ("addGroupB", "addGroupB", "ચાર ફુગ્ગા ત્રણ!"),
                ("combineCount", "countAll", "દબાવીને ગણો!"),
                ("equation", "revealEquation", "પાંચ અને સાત!"),
                ("celebrate", "celebrate", "શાબાશ!"),
            ],
        ),
    },
}


def _condense_clause(text: str, language: str) -> str:
    """Condense filler phrases without truncating mid-thought or losing the math point."""
    t = text.strip()
    if language == "en":
        for filler in ("Now ", "Let's ", "Here are ", "Hold up "):
            if t.startswith(filler) and len(t) > 18:
                t = t[len(filler) :]
                t = t[0].upper() + t[1:]
                break
        t = re.sub(r"\s{2,}", " ", t)
        return t
    if language == "hi":
        for filler in ("हमारे पास ", "तालाब में ", "यहाँ ", "अब ", "चलो "):
            if t.startswith(filler) and len(t) > 12:
                t = t[len(filler) :]
                break
        return t
    for filler in ("આપણી પાસે ", "તળાવમાં ", "ચાલો ", "હવે ", "અહીં "):
        if t.startswith(filler) and len(t) > 12:
            t = t[len(filler) :]
            break
    return t


def fit_narration_beats(
    *,
    concept_id: str,
    language: str,
    scene_kind: str,
    raw_beats: list[tuple[str, str, str]],
    animation_duration_sec: float = MAX_ANIMATION_DURATION_SEC,
) -> MicroNarrationPlan:
    """Validate and fit 4-beat narration to finish in <=9.0s inside a <=10.0s animation."""
    anim_cap = min(MAX_ANIMATION_DURATION_SEC, max(6.0, float(animation_duration_sec)))
    beat_gap = 0.22
    items = [(bid, phase, txt.strip()) for bid, phase, txt in raw_beats if txt.strip()]
    was_condensed = False

    # Try natural rate first (1.00 .. MAX_NATURAL_SPEECH_RATE) targeting <= 9.0s
    chosen_rate = 1.0
    for candidate_rate in (1.0, 1.04, 1.08, MAX_NATURAL_SPEECH_RATE):
        raw_total = sum(estimate_text_duration_sec(txt, language, candidate_rate) for _, _, txt in items)
        raw_total += max(0, len(items) - 1) * beat_gap
        chosen_rate = candidate_rate
        if raw_total <= TARGET_NARRATION_MAX_SEC:
            break
    else:
        # Condense clauses semantically if script still exceeds target at max natural rate
        was_condensed = True
        condensed = [(bid, phase, _condense_clause(txt, language)) for bid, phase, txt in items]
        items = condensed

    est_durs = [estimate_text_duration_sec(txt, language, chosen_rate) for _, _, txt in items]
    total_narration_sec = round(sum(est_durs) + max(0, len(items) - 1) * beat_gap, 2)

    # Map beats uniformly to synchronized visual timeline slots (e.g. 0-2, 2-4, 4-6, 6-8, 8-10s)
    slot_sec = anim_cap / max(1, len(items))
    built_beats: list[NarrationBeat] = []
    for idx, ((bid, phase, txt), dur) in enumerate(zip(items, est_durs)):
        start_s = round(idx * slot_sec, 2)
        end_s = round(min(anim_cap, (idx + 1) * slot_sec), 2)
        built_beats.append(
            NarrationBeat(
                beat_id=bid,
                phase=phase,
                text=txt,
                start_sec=start_s,
                end_sec=end_s,
                estimated_sec=dur,
            )
        )

    return MicroNarrationPlan(
        concept_id=concept_id,
        language=language,
        scene_kind=scene_kind,
        speech_rate=chosen_rate,
        estimated_narration_sec=total_narration_sec,
        animation_duration_sec=round(anim_cap, 2),
        within_limit=total_narration_sec <= HARD_NARRATION_LIMIT_SEC and anim_cap <= MAX_ANIMATION_DURATION_SEC,
        was_condensed=was_condensed,
        beats=tuple(built_beats),
    )


def build_chapter3_narration_plan(concept_id: str, language: str) -> MicroNarrationPlan:
    """Return the validated micro-narration plan for a Chapter 3 concept & language."""
    lang = language if language in ("en", "hi", "gu") else "en"
    entry = CHAPTER3_BEATS.get(concept_id)
    if entry is None:
        raise KeyError(f"Unknown Chapter 3 concept_id: {concept_id}")
    scene_kind, raw_beats = entry[lang]
    return fit_narration_beats(
        concept_id=concept_id,
        language=lang,
        scene_kind=scene_kind,
        raw_beats=raw_beats,
        animation_duration_sec=MAX_ANIMATION_DURATION_SEC,
    )


def build_dynamic_micro_narration_plan(
    *,
    concept_id: str,
    language: str,
    scene_kind: str,
    micro_beats_for_lang: dict[str, str],
) -> MicroNarrationPlan:
    """Validate and rate-fit 5 structured micro-beats for any dynamic chapter concept."""
    lang = language if language in ("en", "hi", "gu") else "en"
    raw_beats = [
        ("beat1", "groupA", micro_beats_for_lang.get("beat1_intro", "")),
        ("beat2", "addGroupB", micro_beats_for_lang.get("beat2_action", "")),
        ("beat3", "countAll", micro_beats_for_lang.get("beat3_count", "")),
        ("beat4", "revealEquation", micro_beats_for_lang.get("beat4_equation", "")),
        ("beat5", "celebrate", micro_beats_for_lang.get("beat5_celebrate", "")),
    ]
    return fit_narration_beats(
        concept_id=concept_id,
        language=lang,
        scene_kind=scene_kind or "general_concept",
        raw_beats=raw_beats,
        animation_duration_sec=MAX_ANIMATION_DURATION_SEC,
    )
