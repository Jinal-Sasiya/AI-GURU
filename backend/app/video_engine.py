"""Local open-source programmatic animation engine (Pillow + NumPy + imageio-ffmpeg).

Generates <= 10-second educational cartoon MP4 clips (960x544, H.264 yuv420p)
purely from stored concept metadata—with zero external or Gemini API calls.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from app.config import settings
from app.db import ConceptVideoContext

VIDEO_WIDTH = 960
VIDEO_HEIGHT = 544
MAX_VIDEO_DURATION_SEC = 10.0
SCENE_TEMPLATE_VERSION = "anim-v3"

NUMBER_WORDS: dict[str, int] = {
    "zero": 0,
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
}

OBJECT_KEYWORDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("duck", ("duck", "ducks", "duckling", "ducklings")),
    ("finger", ("finger", "fingers", "hand", "hands")),
    ("apple", ("apple", "apples", "fruit", "mango", "orange", "banana")),
    ("balloon", ("balloon", "balloons", "party", "float")),
    ("fish", ("fish", "fishes", "pond", "swim", "water", "goldfish", "ocean")),
    ("flower", ("flower", "flowers", "rose", "lotus", "petal", "garden", "bloom")),
    ("star", ("star", "stars", "twinkle", "night", "sky", "sparkle")),
    ("butterfly", ("butterfly", "butterflies", "insect", "wings")),
    ("bird", ("bird", "birds", "sparrow", "chick")),
    ("block", ("toy", "toys", "block", "blocks", "cube", "box", "share")),
    ("pencil", ("pencil", "pencils", "crayon", "draw", "pen")),
    ("heart", ("friend", "kind", "love", "care", "smile", "share", "family")),
    ("book", ("book", "read", "story", "page", "letter", "word")),
)

COLOR_RGB: dict[str, tuple[int, int, int]] = {
    "red": (239, 98, 98),
    "blue": (92, 168, 245),
    "yellow": (250, 204, 72),
    "green": (98, 196, 128),
    "orange": (250, 154, 74),
    "purple": (166, 128, 240),
    "pink": (248, 148, 188),
}


@dataclass(frozen=True)
class SceneSpec:
    """Deterministic visual storyboard derived from a stored educational concept."""

    concept_id: str
    template_name: str
    title: str
    subject_name: str
    duration_sec: float
    primary_object: str = "star"
    actor_kind: str = "bunny"
    setting: str = "meadow"
    count_start: int = 1
    count_end: int = 5
    addend_a: int = 3
    addend_b: int = 2
    secondary_object: str | None = None
    secondary_a: int = 0
    secondary_b: int = 0
    sub_total: int = 5
    sub_remove: int = 2
    target_letter: str = "A"
    target_word: str = "Apple"
    featured_shapes: tuple[str, ...] = ("circle", "triangle", "square")
    accent_color: tuple[int, int, int] = (242, 114, 114)
    labels: tuple[str, ...] = field(default_factory=tuple)


# ---------------------------------------------------------------------------
# Easing & Font Helpers
# ---------------------------------------------------------------------------


def _clamp01(x: float) -> float:
    return 0.0 if x <= 0.0 else (1.0 if x >= 1.0 else x)


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _ease_in_out(t: float) -> float:
    t = _clamp01(t)
    return 3 * t * t - 2 * t * t * t


def _ease_out_back(t: float) -> float:
    t = _clamp01(t)
    c1 = 1.70158
    c3 = c1 + 1.0
    return 1.0 + c3 * ((t - 1.0) ** 3) + c1 * ((t - 1.0) ** 2)


_FONT_CACHE: dict[tuple[int, bool], ImageFont.FreeTypeFont | ImageFont.ImageFont] = {}


def _get_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    key = (size, bold)
    cached = _FONT_CACHE.get(key)
    if cached is not None:
        return cached

    candidates = (
        [
            r"C:\Windows\Fonts\seguisb.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
            r"C:\Windows\Fonts\comicbd.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            r"C:\Windows\Fonts\segoeui.ttf",
            r"C:\Windows\Fonts\arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for path in candidates:
        if os.path.isfile(path):
            try:
                loaded = ImageFont.truetype(path, size=size)
                _FONT_CACHE[key] = loaded
                return loaded
            except OSError:
                continue

    fallback = ImageFont.load_default()
    _FONT_CACHE[key] = fallback
    return fallback


# ---------------------------------------------------------------------------
# Concept Parsing & Extensible Template Selection (Zero Gemini Calls)
# ---------------------------------------------------------------------------


def _extract_small_numbers(text: str) -> list[int]:
    """Extract small numbers (0-12) in order of appearance from text & number words."""
    tokens = re.findall(r"\b\d+\b|\b(?:" + "|".join(NUMBER_WORDS.keys()) + r")\b", text.lower())
    nums: list[int] = []
    for tok in tokens:
        val = int(tok) if tok.isdigit() else NUMBER_WORDS[tok]
        if 0 <= val <= 12:
            nums.append(val)
    return nums


def _detect_primary_object(text: str, default: str = "star") -> str:
    low = text.lower()
    for obj_name, keywords in OBJECT_KEYWORDS:
        if any(re.search(rf"\b{re.escape(kw)}\b", low) for kw in keywords):
            return obj_name
    return default


def _detect_actor(ctx: ConceptVideoContext) -> str:
    combined = " ".join(
        [
            *ctx.suggested_characters,
            ctx.title,
            ctx.story_narration,
            ctx.real_life_example,
        ]
    ).lower()
    for actor in ("bunny", "rabbit", "bear", "fish", "duck", "bird", "bee", "butterfly", "cat"):
        if actor in combined:
            return "bunny" if actor == "rabbit" else ("bird" if actor == "duck" else actor)
    return "bunny"


def _detect_setting(ctx: ConceptVideoContext) -> str:
    combined = " ".join(
        [
            *ctx.suggested_scenes,
            ctx.subject_name,
            ctx.title,
            ctx.explanation,
            ctx.story_narration,
        ]
    ).lower()
    if any(w in combined for w in ("space", "planet", "moon", "sun", "earth", "astronaut", "starry")):
        return "space"
    if any(w in combined for w in ("pond", "river", "ocean", "sea", "lake", "water", "fish", "boat")):
        return "pond"
    if any(w in combined for w in ("playroom", "room", "home", "classroom", "school", "toy")):
        return "playroom"
    return "meadow"


def _extract_addition_pair(text: str) -> tuple[int, int] | None:
    expr = re.search(r"\b([1-9])\s*(?:\+|plus|and)\s*([1-9])\b", text.lower())
    if expr:
        a, b = int(expr.group(1)), int(expr.group(2))
        if a + b <= 10:
            return a, b
    nums = [n for n in _extract_small_numbers(text) if 1 <= n <= 7]
    if len(nums) >= 2 and nums[0] + nums[1] <= 10:
        return nums[0], nums[1]
    return None


def _extract_subtraction_pair(text: str) -> tuple[int, int] | None:
    expr = re.search(r"\b([2-9]|10)\s*(?:-|minus|take away|less)\s*([1-9])\b", text.lower())
    if expr:
        total, rem = int(expr.group(1)), int(expr.group(2))
        if total > rem >= 1:
            return total, rem
    nums = [n for n in _extract_small_numbers(text) if 1 <= n <= 10]
    if len(nums) >= 2 and nums[0] > nums[1] >= 1:
        return nums[0], nums[1]
    return None


def _extract_counting_range(text: str) -> tuple[int, int]:
    range_match = re.search(
        r"\b(0|1|2|3|4|5|6|7|8|9)\s*(?:-|–|—|to)\s*([2-9]|10)\b",
        text.lower(),
    )
    if range_match:
        s, e = int(range_match.group(1)), int(range_match.group(2))
        if 0 <= s < e and (e - s) <= 9:
            return s, e

    nums = _extract_small_numbers(text)
    if len(nums) >= 2:
        s, e = nums[0], nums[1]
        if 1 <= s < e <= 10 and (e - s) <= 9:
            return s, e
    if nums and 2 <= nums[0] <= 10:
        return 1, nums[0]
    return 1, 5


def _extract_phonics_target(ctx: ConceptVideoContext) -> tuple[str, str]:
    title_ex = f"{ctx.title} {ctx.real_life_example} {ctx.explanation}"
    match = re.search(r"\bletter\s+['\"]?([A-Za-z])['\"]?\b", title_ex, re.IGNORECASE)
    if not match:
        match = re.search(r"\b([A-Za-z])\s+(?:is\s+for|for)\s+([A-Za-z]+)", title_ex, re.IGNORECASE)
        if match:
            return match.group(1).upper(), match.group(2).capitalize()
    if not match:
        match = re.search(r"['\"]([A-Za-z])['\"]", title_ex)
    if match:
        letter = match.group(1).upper()
        default_word = {
            "A": "Apple",
            "B": "Balloon",
            "C": "Cloud",
            "D": "Duck",
            "F": "Fish",
            "G": "Garden",
            "H": "Heart",
            "P": "Planet",
            "R": "Rainbow",
            "S": "Star",
            "T": "Tree",
        }.get(letter, letter)
        return letter, default_word

    words = re.findall(r"\b[A-Za-z]{3,10}\b", ctx.title)
    skip = {"the", "and", "for", "with", "about", "how", "what", "learn", "letter", "sound"}
    chosen = next((w for w in words if w.lower() not in skip), "Apple")
    return chosen[0].upper(), chosen.capitalize()


def build_scene_spec(ctx: ConceptVideoContext) -> SceneSpec:
    """Analyze SQLite concept metadata and select an appropriate visual animation plan."""
    title_low = ctx.title.lower()
    subject_low = ctx.subject_name.lower()
    full_text = " ".join(
        [
            ctx.subject_name,
            ctx.chapter_or_topic,
            ctx.title,
            ctx.explanation,
            ctx.real_life_example,
            ctx.story_narration,
        ]
    )
    low = full_text.lower()
    actor = _detect_actor(ctx)
    setting = _detect_setting(ctx)
    obj = _detect_primary_object(full_text, default="star")

    accent = (242, 114, 114)
    for cname, rgb in COLOR_RGB.items():
        if re.search(rf"\b{cname}\b", low):
            accent = rgb
            break

    # 0. Exact animation_spec-driven SceneSpec when structured concept specs exist (no 3+2 regex fallback!)
    anim = getattr(ctx, "animation_spec", None) or {}
    if isinstance(anim, dict) and anim.get("archetype"):
        arch = str(anim.get("archetype") or "").strip()
        spec_setting = str(anim.get("setting") or setting).strip()
        if spec_setting not in ("meadow", "pond", "playroom", "space"):
            spec_setting = "meadow"
        spec_prop = str(anim.get("prop_kind") or obj).strip() or obj
        if arch == "measurement_conversion":
            examples = anim.get("examples") or []
            ex0 = examples[0] if examples else {}
            whole = int(ex0.get("whole_large") or anim.get("left_value") or 1)
            part = int(ex0.get("part_small") or anim.get("right_value") or 0)
            factor = int(anim.get("conversion_factor") or 1000) or 1000
            total_s = int(ex0.get("total_small") or anim.get("result_value") or (whole * factor + part))
            direction = str(ex0.get("conversion_direction") or anim.get("conversion_direction") or "large_to_small")
            u_l = str(anim.get("unit_large") or "kg")
            u_s = str(anim.get("unit_small") or "g")
            eq_label = (
                f"1 {u_l} = {factor:,} {u_s}"
                if direction == "unit_relation"
                else (
                    f"{total_s:,} {u_s} = {whole} {u_l} {part} {u_s}"
                    if direction == "small_to_large"
                    else f"{whole} {u_l} {part} {u_s} = {total_s:,} {u_s}"
                )
            )
            return SceneSpec(
                concept_id=ctx.concept_id,
                template_name="storybook_process_fallback",
                title=ctx.title,
                subject_name=ctx.subject_name,
                duration_sec=MAX_VIDEO_DURATION_SEC,
                primary_object="block",
                actor_kind=actor,
                setting=spec_setting,
                accent_color=accent,
                labels=(eq_label,),
            )

        gc = int(anim.get("group_count") or 0)
        ipg = int(anim.get("items_per_group") or 0)
        if arch in ("equal_groups", "repeated_addition") or (arch == "word_problem" and gc > 0 and ipg > 0):
            gc_val = max(1, gc or int(anim.get("left_value") or 1))
            ipg_val = max(1, ipg or int(anim.get("right_value") or 1))
            tot_val = int(anim.get("result_value") or (gc_val * ipg_val))
            return SceneSpec(
                concept_id=ctx.concept_id,
                template_name="storybook_process_fallback",
                title=ctx.title,
                subject_name=ctx.subject_name,
                duration_sec=MAX_VIDEO_DURATION_SEC,
                primary_object=_detect_primary_object(spec_prop, default="apple"),
                actor_kind=actor,
                setting=spec_setting,
                accent_color=accent,
                labels=(f"{gc_val} x {ipg_val} = {tot_val}",),
            )

        lv = int(anim.get("left_value") or (int(anim.get("left_tens") or 0) * 10 + int(anim.get("left_ones") or 0)))
        rv = int(anim.get("right_value") or (int(anim.get("right_tens") or 0) * 10 + int(anim.get("right_ones") or 0)))
        if arch in ("place_value_addition", "single_addition", "word_problem") and (lv > 0 or rv > 0):
            tot_val = int(anim.get("result_value") or (lv + rv))
            if arch == "single_addition" and lv <= 8 and rv <= 8 and (lv + rv) <= 12:
                return SceneSpec(
                    concept_id=ctx.concept_id,
                    template_name="addition",
                    title=ctx.title,
                    subject_name=ctx.subject_name,
                    duration_sec=MAX_VIDEO_DURATION_SEC,
                    primary_object=_detect_primary_object(spec_prop, default="apple"),
                    actor_kind=actor,
                    setting=spec_setting,
                    addend_a=lv,
                    addend_b=rv,
                    accent_color=accent,
                    labels=(f"{lv} + {rv} = {tot_val}",),
                )
            return SceneSpec(
                concept_id=ctx.concept_id,
                template_name="storybook_process_fallback",
                title=ctx.title,
                subject_name=ctx.subject_name,
                duration_sec=MAX_VIDEO_DURATION_SEC,
                primary_object=_detect_primary_object(spec_prop, default="block"),
                actor_kind=actor,
                setting=spec_setting,
                accent_color=accent,
                labels=(f"{lv} + {rv} = {tot_val}",),
            )

    # 1. Addition
    if any(w in low for w in ("addition", "add together", "plus", "altogether", "how many in all", "sum")) or "+" in full_text:
        if "duck" in low and "balloon" in low:
            return SceneSpec(
                concept_id=ctx.concept_id,
                template_name="addition",
                title=ctx.title,
                subject_name=ctx.subject_name,
                duration_sec=MAX_VIDEO_DURATION_SEC,
                primary_object="duck",
                actor_kind=actor,
                setting="pond",
                addend_a=3,
                addend_b=2,
                secondary_object="balloon",
                secondary_a=4,
                secondary_b=3,
                accent_color=accent,
                labels=("3 + 2 = 5", "4 + 3 = 7"),
            )
        pair = _extract_addition_pair(full_text) or (3, 2)
        a, b = pair
        math_obj = _detect_primary_object(full_text, default="apple")
        add_setting = "pond" if math_obj == "duck" else ("playroom" if math_obj == "finger" else "meadow")
        return SceneSpec(
            concept_id=ctx.concept_id,
            template_name="addition",
            title=ctx.title,
            subject_name=ctx.subject_name,
            duration_sec=MAX_VIDEO_DURATION_SEC,
            primary_object=math_obj,
            actor_kind=actor,
            setting=add_setting,
            addend_a=a,
            addend_b=b,
            accent_color=accent,
            labels=(f"{a} + {b} = {a + b}",),
        )

    # 2. Subtraction
    if any(w in low for w in ("subtract", "subtraction", "minus", "take away", "how many left", "fewer")) or re.search(r"\b\d+\s*-\s*\d+\b", title_low):
        pair = _extract_subtraction_pair(full_text) or (5, 2)
        tot, rem = pair
        math_obj = _detect_primary_object(full_text, default="balloon")
        return SceneSpec(
            concept_id=ctx.concept_id,
            template_name="subtraction",
            title=ctx.title,
            subject_name=ctx.subject_name,
            duration_sec=MAX_VIDEO_DURATION_SEC,
            primary_object=math_obj,
            actor_kind=actor,
            setting="meadow",
            sub_total=tot,
            sub_remove=rem,
            accent_color=accent,
            labels=(f"{tot} - {rem} = {tot - rem}",),
        )

    # 3. Plant growth / Science botany
    if any(w in low for w in ("seed", "plant", "plants", "sprout", "photosynthesis", "roots", "stem", "grow", "sunlight", "germinat")):
        return SceneSpec(
            concept_id=ctx.concept_id,
            template_name="plant_growth_science",
            title=ctx.title,
            subject_name=ctx.subject_name,
            duration_sec=MAX_VIDEO_DURATION_SEC,
            primary_object="flower",
            actor_kind="butterfly",
            setting="meadow",
            labels=("Seed", "Water & Sun", "Bloom!"),
        )

    # 4. Water cycle / weather / clouds / rain
    if any(w in low for w in ("water cycle", "evaporat", "rain", "raindrop", "cloud", "weather", "rainbow", "float", "sink")):
        return SceneSpec(
            concept_id=ctx.concept_id,
            template_name="water_weather_cycle",
            title=ctx.title,
            subject_name=ctx.subject_name,
            duration_sec=MAX_VIDEO_DURATION_SEC,
            primary_object="fish",
            actor_kind="fish",
            setting="pond",
            labels=("Sun", "Clouds", "Rain"),
        )

    # 5. Shapes & Colors
    detected_shapes = [
        sh
        for sh in ("circle", "triangle", "square", "star", "rectangle", "oval", "diamond")
        if re.search(rf"\b{sh}s?\b", low)
    ]
    if detected_shapes or any(w in low for w in ("shape", "shapes", "corner", "corners", "colors", "colours")):
        chosen_shapes = tuple(detected_shapes[:3]) if detected_shapes else ("circle", "triangle", "square")
        return SceneSpec(
            concept_id=ctx.concept_id,
            template_name="shapes_colors",
            title=ctx.title,
            subject_name=ctx.subject_name,
            duration_sec=MAX_VIDEO_DURATION_SEC,
            featured_shapes=chosen_shapes,
            actor_kind=actor,
            setting="playroom",
            accent_color=accent,
            labels=tuple(s.capitalize() for s in chosen_shapes),
        )

    # 6. Counting
    if any(w in low for w in ("count", "counting", "numbers", "number")) or (
        "math" in subject_low and re.search(r"\b\d+\s*(?:-|to)\s*\d+\b", title_low)
    ):
        s, e = _extract_counting_range(full_text)
        count_obj = _detect_primary_object(full_text, default="fish" if "fish" in low else "star")
        return SceneSpec(
            concept_id=ctx.concept_id,
            template_name="counting",
            title=ctx.title,
            subject_name=ctx.subject_name,
            duration_sec=MAX_VIDEO_DURATION_SEC,
            primary_object=count_obj,
            actor_kind=actor,
            setting=setting,
            count_start=s,
            count_end=e,
            accent_color=accent,
        )

    # 7. English / Phonics / Alphabet
    if (
        any(w in low for w in ("alphabet", "phonics", "letter", "vowel", "rhym", "spelling", "word"))
        or ("english" in subject_low and any(w in low for w in ("sound", "read", "abc")))
    ):
        letter, word = _extract_phonics_target(ctx)
        word_obj = _detect_primary_object(word + " " + full_text, default="apple")
        return SceneSpec(
            concept_id=ctx.concept_id,
            template_name="language_phonics",
            title=ctx.title,
            subject_name=ctx.subject_name,
            duration_sec=MAX_VIDEO_DURATION_SEC,
            primary_object=word_obj,
            actor_kind=actor,
            setting="playroom",
            target_letter=letter,
            target_word=word,
            accent_color=accent,
        )

    # 8. Extensible animated storybook fallback for any subject (EVS, Animals, Kindness, Space, Health, Habits)
    return SceneSpec(
        concept_id=ctx.concept_id,
        template_name="storybook_process_fallback",
        title=ctx.title,
        subject_name=ctx.subject_name,
        duration_sec=MAX_VIDEO_DURATION_SEC,
        primary_object=obj,
        actor_kind=actor,
        setting=setting,
        accent_color=accent,
    )


def compute_concept_content_hash(ctx: ConceptVideoContext) -> str:
    """Hash canonical concept fields + template version for deterministic caching."""
    payload_parts = [
        SCENE_TEMPLATE_VERSION,
        ctx.subject_name.strip(),
        ctx.title.strip(),
        ctx.explanation.strip(),
        ctx.real_life_example.strip(),
        ctx.story_narration.strip(),
        ",".join(ctx.suggested_characters),
        ",".join(ctx.suggested_scenes),
    ]
    anim_spec = getattr(ctx, "animation_spec", None)
    if anim_spec:
        payload_parts.append(json.dumps(anim_spec, sort_keys=True))
    return hashlib.sha256("|".join(payload_parts).encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# Pastel Vector-Style Drawing Primitives
# ---------------------------------------------------------------------------


_BG_CACHE: dict[str, Image.Image] = {}


def _make_vertical_gradient(
    top_rgb: tuple[int, int, int],
    bottom_rgb: tuple[int, int, int],
) -> Image.Image:
    y = np.linspace(0.0, 1.0, VIDEO_HEIGHT, dtype=np.float32)[:, None, None]
    top = np.array(top_rgb, dtype=np.float32)[None, None, :]
    bot = np.array(bottom_rgb, dtype=np.float32)[None, None, :]
    arr = np.broadcast_to(top * (1.0 - y) + bot * y, (VIDEO_HEIGHT, VIDEO_WIDTH, 3)).astype(np.uint8)
    return Image.fromarray(arr, mode="RGB")


def _get_backdrop(setting: str) -> Image.Image:
    cached = _BG_CACHE.get(setting)
    if cached is not None:
        return cached.copy()

    if setting == "space":
        bg = _make_vertical_gradient((34, 28, 78), (74, 58, 128))
        draw = ImageDraw.Draw(bg)
        # Soft glowing horizon nebula
        draw.ellipse((140, 390, 820, 620), fill=(96, 72, 152))
        rng = np.random.default_rng(42)
        for _ in range(36):
            sx = int(rng.integers(30, VIDEO_WIDTH - 30))
            sy = int(rng.integers(30, VIDEO_HEIGHT - 120))
            r = int(rng.integers(2, 5))
            draw.ellipse((sx - r, sy - r, sx + r, sy + r), fill=(255, 245, 195))
    elif setting == "pond":
        bg = _make_vertical_gradient((164, 218, 252), (228, 246, 255))
        draw = ImageDraw.Draw(bg)
        # Soft sunlit sky clouds & distant misty treeline
        for cx, cy, sc in ((210, 118, 1.15), (690, 108, 1.3), (450, 138, 0.85)):
            _draw_cloud(draw, cx, cy, sc, fill=(252, 253, 255), outline=(218, 236, 250))
        for tx in range(40, VIDEO_WIDTH, 110):
            draw.ellipse((tx - 65, 198, tx + 65, 295), fill=(172, 214, 174))
            draw.ellipse((tx - 40, 218, tx + 40, 300), fill=(148, 198, 152))
        # Sunny grassy pond banks
        draw.ellipse((-90, 275, 580, 420), fill=(166, 224, 140))
        draw.ellipse((380, 270, 1060, 420), fill=(150, 214, 132))
        # Pond water body (lower half so ducks swim IN the pond)
        draw.ellipse((-40, 292, VIDEO_WIDTH + 40, 620), fill=(118, 202, 244), outline=(86, 172, 222), width=4)
        draw.ellipse((60, 322, VIDEO_WIDTH - 60, 560), fill=(142, 216, 250))
        # Cattails & wildflowers on banks
        for rx in (110, 145, 815, 845):
            draw.line((rx, 315, rx, 240), fill=(92, 148, 78), width=4)
            draw.rounded_rectangle((rx - 6, 232, rx + 6, 262), radius=5, fill=(138, 88, 56))
        # Lotus pads & pink water lilies in pond corners
        for lx, ly in ((155, 458), (805, 452), (245, 486)):
            draw.ellipse((lx - 38, ly - 13, lx + 38, ly + 15), fill=(116, 194, 112), outline=(74, 152, 76), width=2)
        for lx, ly in ((155, 450), (805, 444)):
            draw.ellipse((lx - 18, ly - 12, lx + 18, ly + 10), fill=(255, 168, 196), outline=(228, 112, 152), width=2)
            draw.ellipse((lx - 8, ly - 15, lx + 8, ly + 6), fill=(255, 198, 218))
        # Overhanging top-left & top-right storybook tree foliage
        draw.line((0, 75, 155, 132), fill=(128, 86, 54), width=14)
        for fx, fy, r in ((28, 68, 46), (86, 78, 42), (146, 98, 34), (920, 74, 52), (855, 92, 42)):
            draw.ellipse((fx - r, fy - r, fx + r, fy + r), fill=(114, 192, 108))
    elif setting == "playroom":
        bg = _make_vertical_gradient((252, 241, 224), (255, 249, 236))
        draw = ImageDraw.Draw(bg)
        # Framed sunny storybook window
        draw.rounded_rectangle((610, 96, 865, 255), radius=18, fill=(192, 232, 255), outline=(196, 152, 108), width=6)
        draw.line((737, 96, 737, 255), fill=(196, 152, 108), width=4)
        draw.line((610, 175, 865, 175), fill=(196, 152, 108), width=4)
        draw.rectangle((0, 392, VIDEO_WIDTH, VIDEO_HEIGHT), fill=(238, 206, 162))
        draw.line((0, 392, VIDEO_WIDTH, 392), fill=(204, 162, 114), width=5)
    else:  # meadow
        bg = _make_vertical_gradient((174, 224, 255), (236, 249, 255))
        draw = ImageDraw.Draw(bg)
        for cx, cy, sc in ((230, 120, 1.15), (710, 114, 1.2)):
            _draw_cloud(draw, cx, cy, sc, fill=(252, 254, 255), outline=(218, 236, 250))
        for tx in range(60, VIDEO_WIDTH, 130):
            draw.ellipse((tx - 70, 225, tx + 70, 330), fill=(168, 214, 164))
        draw.ellipse((-120, 335, 620, 620), fill=(162, 224, 146))
        draw.ellipse((340, 320, 1100, 620), fill=(144, 214, 134))
        # Cute daisy flowers scattered on grass
        for wx, wy in ((130, 390), (260, 420), (740, 395), (840, 415)):
            draw.ellipse((wx - 10, wy - 10, wx + 10, wy + 10), fill=(255, 250, 240))
            draw.ellipse((wx - 4, wy - 4, wx + 4, wy + 4), fill=(255, 208, 72))

    _BG_CACHE[setting] = bg
    return bg.copy()


def _draw_sun(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, t: float, *, smiling: bool = True) -> None:
    ray_count = 10
    for i in range(ray_count):
        ang = (2.0 * math.pi * i / ray_count) + t * 0.6
        r1 = r * 1.18
        r2 = r * 1.48 + math.sin(t * 3.0 + i) * 3.0
        draw.line(
            (cx + math.cos(ang) * r1, cy + math.sin(ang) * r1, cx + math.cos(ang) * r2, cy + math.sin(ang) * r2),
            fill=(255, 212, 84),
            width=5,
        )
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(255, 224, 102), outline=(238, 172, 52), width=3)
    if smiling:
        eo = r * 0.32
        er = max(2.5, r * 0.09)
        draw.ellipse((cx - eo - er, cy - er - 3, cx - eo + er, cy + er - 3), fill=(92, 60, 20))
        draw.ellipse((cx + eo - er, cy - er - 3, cx + eo + er, cy + er - 3), fill=(92, 60, 20))
        draw.arc((cx - r * 0.3, cy - 2, cx + r * 0.3, cy + r * 0.35), 10, 170, fill=(92, 60, 20), width=3)


def _draw_cloud(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    scale: float = 1.0,
    fill: tuple[int, int, int] = (255, 255, 255),
    outline: tuple[int, int, int] = (196, 222, 245),
    *,
    smiling: bool = False,
) -> None:
    puffs = [(-34, 6, 26), (-8, -10, 32), (24, -4, 28), (44, 10, 20)]
    for ox, oy, pr in puffs:
        px, py, rr = cx + ox * scale, cy + oy * scale, pr * scale
        draw.ellipse((px - rr, py - rr, px + rr, py + rr), fill=fill, outline=outline, width=2)
    # Fill interior smoothly
    for ox, oy, pr in puffs:
        px, py, rr = cx + ox * scale, cy + oy * scale, (pr - 2) * scale
        draw.ellipse((px - rr, py - rr, px + rr, py + rr), fill=fill)
    if smiling:
        draw.ellipse((cx - 10 * scale, cy - 2 * scale, cx - 4 * scale, cy + 4 * scale), fill=(72, 86, 128))
        draw.ellipse((cx + 12 * scale, cy - 2 * scale, cx + 18 * scale, cy + 4 * scale), fill=(72, 86, 128))
        draw.arc(
            (cx - 6 * scale, cy + 4 * scale, cx + 14 * scale, cy + 16 * scale),
            10,
            170,
            fill=(72, 86, 128),
            width=2,
        )


def _draw_star(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    r: float,
    fill: tuple[int, int, int] = (255, 218, 92),
    outline: tuple[int, int, int] = (232, 162, 42),
    rot: float = 0.0,
) -> None:
    pts: list[tuple[float, float]] = []
    for i in range(10):
        ang = rot - math.pi / 2.0 + i * (math.pi / 5.0)
        rad = r if i % 2 == 0 else r * 0.45
        pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    draw.polygon(pts, fill=fill, outline=outline, width=3)


def _draw_guru_owl(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    scale: float = 1.0,
    t: float = 0.0,
    celebrating: bool = False,
) -> None:
    bob = math.sin(t * 4.0) * 5.0 * scale + (-abs(math.sin(t * 7.0)) * 12.0 * scale if celebrating else 0.0)
    cy = cy + bob
    s = scale

    # Soft shadow
    draw.ellipse((cx - 38 * s, cy + 44 * s, cx + 38 * s, cy + 56 * s), fill=(175, 190, 178))

    # Waving left wing
    wave = math.sin(t * 6.0) * 14.0 * s
    draw.polygon(
        [
            (cx - 34 * s, cy - 2 * s),
            (cx - 60 * s, cy - 20 * s + wave),
            (cx - 52 * s, cy + 16 * s + wave * 0.4),
        ],
        fill=(146, 204, 248),
        outline=(104, 92, 168),
        width=3,
    )
    # Right wing
    draw.ellipse((cx + 26 * s, cy - 6 * s, cx + 52 * s, cy + 28 * s), fill=(172, 164, 248), outline=(104, 92, 168), width=3)

    # Ears
    draw.polygon([(cx - 30 * s, cy - 30 * s), (cx - 40 * s, cy - 52 * s), (cx - 16 * s, cy - 38 * s)], fill=(154, 212, 250), outline=(104, 92, 168), width=3)
    draw.polygon([(cx + 30 * s, cy - 30 * s), (cx + 40 * s, cy - 52 * s), (cx + 16 * s, cy - 38 * s)], fill=(192, 176, 252), outline=(104, 92, 168), width=3)

    # Round body
    draw.ellipse((cx - 42 * s, cy - 42 * s, cx + 42 * s, cy + 44 * s), fill=(166, 214, 252), outline=(104, 92, 168), width=3)
    # Cream belly
    draw.ellipse((cx - 26 * s, cy - 4 * s, cx + 26 * s, cy + 38 * s), fill=(255, 248, 220), outline=(240, 212, 146), width=2)
    # Belly star badge
    _draw_star(draw, cx, cy + 16 * s, 10 * s, outline=(235, 162, 52))

    # Eyes
    draw.ellipse((cx - 28 * s, cy - 26 * s, cx - 2 * s, cy), fill=(255, 255, 255))
    draw.ellipse((cx + 2 * s, cy - 26 * s, cx + 28 * s, cy), fill=(255, 255, 255))
    blink = (t % 4.0) > 3.85
    if blink:
        draw.line((cx - 20 * s, cy - 13 * s, cx - 10 * s, cy - 13 * s), fill=(48, 38, 86), width=3)
        draw.line((cx + 10 * s, cy - 13 * s, cx + 20 * s, cy - 13 * s), fill=(48, 38, 86), width=3)
    else:
        draw.ellipse((cx - 20 * s, cy - 19 * s, cx - 8 * s, cy - 7 * s), fill=(48, 38, 86))
        draw.ellipse((cx + 8 * s, cy - 19 * s, cx + 20 * s, cy - 7 * s), fill=(48, 38, 86))
        draw.ellipse((cx - 18 * s, cy - 18 * s, cx - 13 * s, cy - 13 * s), fill=(255, 255, 255))
        draw.ellipse((cx + 10 * s, cy - 18 * s, cx + 15 * s, cy - 13 * s), fill=(255, 255, 255))

    # Rosy cheeks + Beak
    draw.ellipse((cx - 32 * s, cy - 6 * s, cx - 20 * s, cy + 2 * s), fill=(255, 178, 160))
    draw.ellipse((cx + 20 * s, cy - 6 * s, cx + 32 * s, cy + 2 * s), fill=(255, 178, 160))
    draw.polygon([(cx - 6 * s, cy - 10 * s), (cx + 6 * s, cy - 10 * s), (cx, cy - 1 * s)], fill=(255, 174, 88), outline=(218, 128, 44), width=2)


def _draw_bunny(draw: ImageDraw.ImageDraw, cx: float, cy: float, scale: float, t: float) -> None:
    s = scale
    hop = abs(math.sin(t * 3.5)) * 10.0 * s
    cy -= hop
    # Ears
    draw.ellipse((cx - 20 * s, cy - 68 * s, cx - 4 * s, cy - 22 * s), fill=(255, 250, 245), outline=(146, 128, 176), width=3)
    draw.ellipse((cx + 4 * s, cy - 68 * s, cx + 20 * s, cy - 22 * s), fill=(255, 250, 245), outline=(146, 128, 176), width=3)
    draw.ellipse((cx - 15 * s, cy - 58 * s, cx - 9 * s, cy - 30 * s), fill=(255, 194, 206))
    draw.ellipse((cx + 9 * s, cy - 58 * s, cx + 15 * s, cy - 30 * s), fill=(255, 194, 206))
    # Body & Head
    draw.ellipse((cx - 26 * s, cy - 6 * s, cx + 26 * s, cy + 40 * s), fill=(255, 250, 245), outline=(146, 128, 176), width=3)
    draw.ellipse((cx - 24 * s, cy - 36 * s, cx + 24 * s, cy + 8 * s), fill=(255, 250, 245), outline=(146, 128, 176), width=3)
    draw.ellipse((cx - 11 * s, cy - 22 * s, cx - 5 * s, cy - 16 * s), fill=(52, 42, 84))
    draw.ellipse((cx + 5 * s, cy - 22 * s, cx + 11 * s, cy - 16 * s), fill=(52, 42, 84))
    draw.ellipse((cx - 3 * s, cy - 14 * s, cx + 3 * s, cy - 9 * s), fill=(255, 146, 166))


def _draw_edu_object(
    draw: ImageDraw.ImageDraw,
    kind: str,
    cx: float,
    cy: float,
    scale: float,
    t: float,
    *,
    highlighted: bool = False,
    color_override: tuple[int, int, int] | None = None,
) -> None:
    s = max(0.05, scale)
    if highlighted:
        glow_r = 42 * s + math.sin(t * 8.0) * 4.0
        draw.ellipse(
            (cx - glow_r, cy - glow_r, cx + glow_r, cy + glow_r),
            fill=(255, 246, 172),
            outline=(250, 192, 62),
            width=4,
        )

    if kind == "apple":
        fill = color_override or (238, 86, 86)
        draw.ellipse((cx - 24 * s, cy - 16 * s, cx + 8 * s, cy + 22 * s), fill=fill, outline=(176, 44, 44), width=3)
        draw.ellipse((cx - 8 * s, cy - 16 * s, cx + 24 * s, cy + 22 * s), fill=fill, outline=(176, 44, 44), width=3)
        draw.ellipse((cx - 20 * s, cy - 13 * s, cx + 20 * s, cy + 19 * s), fill=fill)
        draw.ellipse((cx - 12 * s, cy - 9 * s, cx - 4 * s, cy), fill=(255, 178, 178))
        draw.line((cx, cy - 12 * s, cx + 2 * s, cy - 26 * s), fill=(128, 82, 42), width=4)
        draw.ellipse((cx + 2 * s, cy - 26 * s, cx + 18 * s, cy - 15 * s), fill=(96, 196, 98), outline=(62, 146, 66), width=2)
    elif kind == "duck":
        fill = color_override or (255, 222, 82)
        bob = math.sin(t * 5.0) * 3.0 * s
        cy_d = cy + bob
        # Body & tail
        draw.polygon(
            [(cx - 28 * s, cy_d - 2 * s), (cx - 12 * s, cy_d + 6 * s), (cx - 22 * s, cy_d + 16 * s)],
            fill=(248, 204, 62),
            outline=(192, 138, 32),
            width=2,
        )
        draw.ellipse((cx - 24 * s, cy_d - 6 * s, cx + 22 * s, cy_d + 22 * s), fill=fill, outline=(192, 138, 32), width=3)
        # Wing
        draw.ellipse((cx - 12 * s, cy_d + 1 * s, cx + 8 * s, cy_d + 15 * s), fill=(255, 236, 136), outline=(192, 138, 32), width=2)
        # Head + orange beak
        draw.ellipse((cx + 2 * s, cy_d - 24 * s, cx + 26 * s, cy_d + 1 * s), fill=fill, outline=(192, 138, 32), width=3)
        draw.polygon([(cx + 23 * s, cy_d - 14 * s), (cx + 38 * s, cy_d - 10 * s), (cx + 23 * s, cy_d - 5 * s)], fill=(255, 148, 62), outline=(198, 92, 28), width=2)
        draw.ellipse((cx + 14 * s, cy_d - 17 * s, cx + 20 * s, cy_d - 11 * s), fill=(42, 36, 68))
    elif kind == "finger":
        fill = color_override or (255, 214, 182)
        draw.rounded_rectangle((cx - 12 * s, cy - 28 * s, cx + 12 * s, cy + 26 * s), radius=11 * s, fill=fill, outline=(188, 128, 92), width=3)
        draw.rounded_rectangle((cx - 7 * s, cy - 23 * s, cx + 7 * s, cy - 11 * s), radius=5 * s, fill=(255, 238, 224))
    elif kind == "fish":
        fill = color_override or (255, 166, 82)
        wag = math.sin(t * 7.0) * 6.0 * s
        draw.polygon(
            [(cx - 18 * s, cy), (cx - 38 * s, cy - 14 * s + wag), (cx - 38 * s, cy + 14 * s + wag)],
            fill=(255, 134, 72),
            outline=(192, 86, 42),
            width=2,
        )
        draw.ellipse((cx - 22 * s, cy - 16 * s, cx + 24 * s, cy + 16 * s), fill=fill, outline=(192, 86, 42), width=3)
        draw.ellipse((cx + 8 * s, cy - 8 * s, cx + 16 * s, cy), fill=(255, 255, 255))
        draw.ellipse((cx + 11 * s, cy - 6 * s, cx + 15 * s, cy - 2 * s), fill=(38, 36, 66))
    elif kind == "flower":
        petal = color_override or (255, 148, 186)
        for i in range(6):
            ang = i * (math.pi / 3.0) + t * 0.4
            px = cx + math.cos(ang) * 16 * s
            py = cy + math.sin(ang) * 16 * s
            draw.ellipse((px - 11 * s, py - 11 * s, px + 11 * s, py + 11 * s), fill=petal, outline=(212, 92, 142), width=2)
        draw.ellipse((cx - 10 * s, cy - 10 * s, cx + 10 * s, cy + 10 * s), fill=(255, 220, 96), outline=(228, 164, 42), width=2)
    elif kind == "balloon":
        fill = color_override or (122, 198, 252)
        draw.line((cx, cy + 18 * s, cx + math.sin(t * 3.0) * 5 * s, cy + 40 * s), fill=(120, 112, 152), width=2)
        draw.ellipse((cx - 20 * s, cy - 24 * s, cx + 20 * s, cy + 20 * s), fill=fill, outline=(72, 142, 206), width=3)
        draw.ellipse((cx - 10 * s, cy - 14 * s, cx - 3 * s, cy - 4 * s), fill=(224, 246, 255))
    elif kind == "butterfly":
        flap = abs(math.cos(t * 9.0)) * 0.65 + 0.35
        wing_w = 18 * s * flap
        draw.ellipse((cx - wing_w - 4 * s, cy - 18 * s, cx - 2 * s, cy + 8 * s), fill=(255, 174, 146), outline=(146, 98, 176), width=2)
        draw.ellipse((cx + 2 * s, cy - 18 * s, cx + wing_w + 4 * s, cy + 8 * s), fill=(255, 174, 146), outline=(146, 98, 176), width=2)
        draw.ellipse((cx - wing_w * 0.7 - 3 * s, cy + 2 * s, cx - 2 * s, cy + 18 * s), fill=(255, 224, 128), outline=(146, 98, 176), width=2)
        draw.ellipse((cx + 2 * s, cy + 2 * s, cx + wing_w * 0.7 + 3 * s, cy + 18 * s), fill=(255, 224, 128), outline=(146, 98, 176), width=2)
        draw.rounded_rectangle((cx - 3 * s, cy - 14 * s, cx + 3 * s, cy + 18 * s), radius=3, fill=(84, 68, 124))
    elif kind == "block":
        fill = color_override or (162, 186, 252)
        draw.rounded_rectangle((cx - 22 * s, cy - 22 * s, cx + 22 * s, cy + 22 * s), radius=8 * s, fill=fill, outline=(96, 118, 204), width=3)
        draw.rounded_rectangle((cx - 12 * s, cy - 12 * s, cx + 12 * s, cy + 12 * s), radius=4 * s, fill=(224, 234, 255))
    elif kind == "heart":
        fill = color_override or (252, 128, 152)
        draw.ellipse((cx - 22 * s, cy - 16 * s, cx + 2 * s, cy + 8 * s), fill=fill)
        draw.ellipse((cx - 2 * s, cy - 16 * s, cx + 22 * s, cy + 8 * s), fill=fill)
        draw.polygon([(cx - 21 * s, cy - 2 * s), (cx + 21 * s, cy - 2 * s), (cx, cy + 22 * s)], fill=fill)
    elif kind == "book":
        draw.rounded_rectangle((cx - 26 * s, cy - 18 * s, cx + 26 * s, cy + 18 * s), radius=6 * s, fill=(255, 210, 128), outline=(168, 118, 52), width=3)
        draw.rectangle((cx - 20 * s, cy - 14 * s, cx - 2 * s, cy + 14 * s), fill=(255, 252, 240))
        draw.rectangle((cx + 2 * s, cy - 14 * s, cx + 20 * s, cy + 14 * s), fill=(255, 252, 240))
        draw.line((cx, cy - 14 * s, cx, cy + 14 * s), fill=(168, 118, 52), width=3)
    else:
        _draw_star(draw, cx, cy, 24 * s, fill=color_override or (255, 216, 84), rot=t * 0.5)


def _draw_top_banner(draw: ImageDraw.ImageDraw, spec: SceneSpec, progress: float) -> None:
    """Draw a minimal, child-friendly pastel header pill showing subject & title."""
    title_font = _get_font(24, bold=True)
    badge_font = _get_font(15, bold=True)

    title_text = spec.title if len(spec.title) <= 36 else f"{spec.title[:33]}..."
    subject_text = spec.subject_name[:16].upper()

    draw.rounded_rectangle((28, 16, VIDEO_WIDTH - 28, 72), radius=26, fill=(255, 255, 255), outline=(212, 202, 244), width=3)
    # Subject chip
    draw.rounded_rectangle((40, 26, 175, 62), radius=16, fill=(224, 242, 255), outline=(164, 214, 248), width=2)
    draw.text((107, 44), subject_text, font=badge_font, fill=(38, 92, 138), anchor="mm")
    # Title
    draw.text((545, 44), title_text, font=title_font, fill=(45, 38, 84), anchor="mm")

    # Gentle bottom progress ribbon
    bar_w = VIDEO_WIDTH - 120
    draw.rounded_rectangle((60, VIDEO_HEIGHT - 22, 60 + bar_w, VIDEO_HEIGHT - 10), radius=6, fill=(234, 228, 248))
    fill_w = max(14, int(bar_w * _clamp01(progress)))
    draw.rounded_rectangle((60, VIDEO_HEIGHT - 22, 60 + fill_w, VIDEO_HEIGHT - 10), radius=6, fill=(255, 192, 128))


def _draw_number_badge(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    label: str,
    *,
    active: bool = False,
    radius: float = 28.0,
    font_size: int = 28,
) -> None:
    fill = (255, 224, 114) if active else (255, 255, 255)
    outline = (232, 148, 52) if active else (194, 180, 238)
    w = 4 if active else 3
    draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=fill, outline=outline, width=w)
    draw.text((cx, cy + 1), label, font=_get_font(font_size, bold=True), fill=(48, 38, 88), anchor="mm")


# ---------------------------------------------------------------------------
# Template Frame Renderers
# ---------------------------------------------------------------------------


def _draw_bubble_symbol(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    text: str,
    fill: tuple[int, int, int],
    *,
    size: int = 58,
) -> None:
    """Draw large, colorful, outlined 3D-style math digit/operator."""
    font = _get_font(size, bold=True)
    draw.text((cx + 2, cy + 4), text, font=font, fill=(65, 52, 94), anchor="mm")
    for ox, oy in ((-3, 0), (3, 0), (0, -3), (0, 3), (-2, -2), (2, -2), (-2, 2), (2, 2)):
        draw.text((cx + ox, cy + oy), text, font=font, fill=(255, 255, 255), anchor="mm")
    draw.text((cx, cy), text, font=font, fill=fill, anchor="mm")


def _render_addition(spec: SceneSpec, t: float, total: float) -> Image.Image:
    bg = _get_backdrop(spec.setting)
    draw = ImageDraw.Draw(bg)
    if spec.setting != "playroom":
        _draw_sun(draw, 855, 128, 38, t)

    balloon_palette = [
        (239, 98, 98),
        (98, 196, 128),
        (250, 204, 72),
        (92, 168, 245),
        (166, 128, 240),
        (248, 148, 188),
        (250, 154, 74),
    ]

    # Dual showcase mode (Concept 4: Ducks 3+2=5 & Balloons 4+3=7 across 5 two-second beats)
    if spec.secondary_object == "balloon":
        duck_merge = _ease_in_out(_clamp01((t - 1.0) / 0.9))
        for i in range(spec.addend_a + spec.addend_b):
            pop = _ease_out_back(_clamp01((t - i * 0.16) / 0.35))
            if pop > 0.05:
                dx = _lerp(90 + i * 52, 108 + i * 62, duck_merge)
                hl = 4.0 <= t < 6.0 and int((t - 4.0) / 0.38) == i
                draw.ellipse((dx - 32, 374, dx + 32, 390), outline=(218, 246, 255), width=2)
                _draw_edu_object(draw, "duck", dx, 365, pop * 0.78, t + i, highlighted=hl)

        tot_b = spec.secondary_a + spec.secondary_b
        bal_merge = _ease_in_out(_clamp01((t - 3.0) / 0.9))
        for j in range(tot_b):
            pop = _ease_out_back(_clamp01((t - (2.0 + j * 0.16)) / 0.35))
            if pop > 0.05:
                bx = _lerp(540 + (j % 4) * 56, 515 + j * 56, bal_merge)
                by = 220 + (j // 4) * 58
                hl = 4.0 <= t < 6.0 and int((t - 4.0) / 0.28) == j
                _draw_edu_object(
                    draw,
                    "balloon",
                    bx,
                    by,
                    pop * 0.72,
                    t + j,
                    highlighted=hl,
                    color_override=balloon_palette[j % len(balloon_palette)],
                )

        if t >= 6.0:
            _draw_bubble_symbol(draw, 250, 215, "3 + 2 = 5", (239, 98, 98), size=46)
            _draw_bubble_symbol(draw, 700, 165, "4 + 3 = 7", (142, 102, 232), size=46)

        if t >= 8.0:
            for p_idx in range(10):
                px = 140 + p_idx * 78 + math.sin(t * 3.0 + p_idx) * 16
                py = 95 + ((t - 8.0) * 95 + p_idx * 35) % 240
                _draw_star(draw, px, py, 10, fill=balloon_palette[p_idx % len(balloon_palette)], rot=t + p_idx)

        _draw_guru_owl(draw, 95, 452, 0.85, t, celebrating=(t >= 8.0))
        _draw_top_banner(draw, spec, t / total)
        return bg

    a, b = spec.addend_a, spec.addend_b
    tot = a + b
    obj = spec.primary_object
    # Exact 5 two-second beats: 0-2 Group A | 2-4 Group B enters | 4-6 Combine & count | 6-8 Equation | 8-10 Celebrate
    merge_p = _ease_in_out(_clamp01((t - 3.6) / 1.0))
    count_start, count_end = 4.1, 6.0
    count_step = (count_end - count_start) / max(1, tot)
    active_count_idx = int((t - count_start) / count_step) if count_start <= t <= count_end else -1

    base_y = 362 if obj == "duck" else (285 if obj == "balloon" else 318)
    if obj == "apple" and merge_p > 0.1:
        mw = 310 * merge_p + 120
        draw.rounded_rectangle(
            (VIDEO_WIDTH / 2 - mw / 2, 344, VIDEO_WIDTH / 2 + mw / 2, 405),
            radius=26,
            fill=(255, 240, 198),
            outline=(212, 154, 78),
            width=4,
        )

    for i in range(a):
        appear_t = _ease_out_back(_clamp01((t - (0.1 + i * 0.25)) / 0.42))
        if appear_t <= 0.02:
            continue
        start_x = 165 + (i % 3) * 74
        start_y = base_y + (i // 3) * 60
        cols = tot if tot <= 5 else 4
        target_x = (VIDEO_WIDTH / 2 - (cols - 1) * 42) + (i % cols) * 84
        target_y = base_y if tot <= 5 else (base_y - 34 + (i // cols) * 76)
        x = _lerp(start_x, target_x, merge_p)
        y = _lerp(start_y, target_y, merge_p)
        hl = active_count_idx == i
        col_ov = balloon_palette[i % len(balloon_palette)] if obj == "balloon" else ((238, 86, 86) if obj == "apple" else None)
        if obj == "duck":
            draw.ellipse((x - 40, y + 12, x + 40, y + 32), outline=(218, 246, 255), width=2)
        _draw_edu_object(draw, obj, x, y, appear_t * 1.05, t + i, highlighted=hl, color_override=col_ov)
        if t >= 4.0 and i <= max(active_count_idx, tot - 1 if t > count_end else -1):
            _draw_number_badge(draw, x + 22, y - 34, str(i + 1), active=hl, radius=16, font_size=16)

    if t >= 2.0:
        for j in range(b):
            appear_t = _ease_out_back(_clamp01((t - (2.05 + j * 0.28)) / 0.45))
            if appear_t <= 0.02:
                continue
            idx = a + j
            cols = tot if tot <= 5 else 4
            target_x = (VIDEO_WIDTH / 2 - (cols - 1) * 42) + (idx % cols) * 84
            target_y = base_y if tot <= 5 else (base_y - 34 + (idx // cols) * 76)
            slide_in = _ease_in_out(_clamp01((t - 2.0) / 0.9))
            start_x = _lerp(VIDEO_WIDTH + 60, 625 + (j % 3) * 74, slide_in)
            start_y = base_y + (j // 3) * 60
            x = _lerp(start_x, target_x, merge_p)
            y = _lerp(start_y, target_y, merge_p)
            hl = active_count_idx == idx
            col_ov = balloon_palette[idx % len(balloon_palette)] if obj == "balloon" else ((114, 198, 96) if obj == "apple" else None)
            if obj == "duck":
                draw.ellipse((x - 40, y + 12, x + 40, y + 32), outline=(218, 246, 255), width=2)
            _draw_edu_object(draw, obj, x, y, appear_t * 1.05, t + idx, highlighted=hl, color_override=col_ov)
            if t >= 4.0 and idx <= max(active_count_idx, tot - 1 if t > count_end else -1):
                _draw_number_badge(draw, x + 22, y - 34, str(idx + 1), active=hl, radius=16, font_size=16)

    if t < 2.0:
        _draw_bubble_symbol(draw, 240, 175, str(a), (239, 98, 98), size=64)
    elif t < 6.0:
        _draw_bubble_symbol(draw, 395, 175, str(a), (239, 98, 98), size=64)
        _draw_bubble_symbol(draw, 480, 175, "+", (98, 196, 128), size=64)
        _draw_bubble_symbol(draw, 565, 175, str(b), (166, 128, 240), size=64)
    else:
        _draw_bubble_symbol(draw, 320, 172, str(a), (239, 98, 98), size=68)
        _draw_bubble_symbol(draw, 400, 172, "+", (98, 196, 128), size=62)
        _draw_bubble_symbol(draw, 480, 172, str(b), (166, 128, 240), size=68)
        _draw_bubble_symbol(draw, 560, 172, "=", (86, 194, 212), size=62)
        _draw_bubble_symbol(draw, 645, 172, str(tot), (250, 188, 52), size=74)

    if t >= 8.0:
        for p_idx in range(12):
            px = 90 + p_idx * 74 + math.sin(t * 3.5 + p_idx) * 18
            py = 88 + ((t - 8.0) * 110 + p_idx * 42) % 340
            _draw_star(draw, px, py, 10, fill=balloon_palette[p_idx % len(balloon_palette)], rot=t * 2 + p_idx)

    _draw_guru_owl(draw, 98, 448, 0.85, t, celebrating=(t >= 8.0))
    _draw_top_banner(draw, spec, t / total)
    return bg


def _render_subtraction(spec: SceneSpec, t: float, total: float) -> Image.Image:
    bg = _get_backdrop("meadow")
    draw = ImageDraw.Draw(bg)
    _draw_sun(draw, 855, 125, 42, t)
    _draw_cloud(draw, 220 + math.sin(t * 0.35) * 20, 128, 0.95)

    n_tot = spec.sub_total
    n_rem = spec.sub_remove
    n_left = max(1, n_tot - n_rem)
    obj = spec.primary_object
    cols = min(5, n_tot)

    for i in range(n_tot):
        appear_t = _ease_out_back(_clamp01((t - (0.6 + i * 0.42)) / 0.5))
        if appear_t <= 0.02:
            continue
        col = i % cols
        row = i // cols
        bx = (VIDEO_WIDTH / 2 - (cols - 1) * 56) + col * 112
        by = 235 + row * 92

        is_removed = i >= n_left
        if is_removed and t > 3.2:
            leave_p = _ease_in_out(_clamp01((t - (3.2 + (i - n_left) * 0.5)) / 1.8))
            bx = _lerp(bx, VIDEO_WIDTH + 90, leave_p)
            by = _lerp(by, 80, leave_p) - math.sin(leave_p * math.pi) * 40
        hl = (not is_removed) and t >= 6.4 and int((t - 6.4) / ((total - 7.0) / max(1, n_left))) == i
        _draw_edu_object(draw, obj, bx, by, appear_t, t + i, highlighted=hl)

    eq_text = f"{n_tot}  -  {n_rem}  =  {n_left}" if t >= 6.2 else f"{n_tot}  -  {n_rem if t >= 3.2 else '?'}"
    draw.rounded_rectangle((300, 412, 660, 480), radius=24, fill=(255, 255, 255), outline=(232, 138, 122), width=4)
    draw.text((480, 446), eq_text, font=_get_font(34, bold=True), fill=(52, 40, 96), anchor="mm")

    _draw_guru_owl(draw, 108, 434, 0.95, t, celebrating=(t >= 7.6))
    _draw_top_banner(draw, spec, t / total)
    return bg


def _render_counting(spec: SceneSpec, t: float, total: float) -> Image.Image:
    bg = _get_backdrop(spec.setting)
    draw = ImageDraw.Draw(bg)
    if spec.setting != "space":
        _draw_sun(draw, 860, 125, 40, t)
        _draw_cloud(draw, 195 + math.sin(t * 0.4) * 24, 125, 0.9)

    numbers = list(range(spec.count_start, spec.count_end + 1))
    count_n = len(numbers)
    reveal_window = max(4.0, total - 4.2)
    step_dur = reveal_window / max(1, count_n)

    cols = min(5, count_n)
    active_idx = -1
    for i, num in enumerate(numbers):
        start_at = 1.2 + i * step_dur
        pop = _ease_out_back(_clamp01((t - start_at) / 0.5))
        if pop <= 0.02:
            continue
        is_current = start_at <= t < start_at + step_dur
        if is_current:
            active_idx = i
        col = i % cols
        row = i // cols
        cx = (VIDEO_WIDTH / 2 - (cols - 1) * 68) + col * 136
        cy = 225 + row * 106
        _draw_edu_object(draw, spec.primary_object, cx, cy, pop, t + i * 0.5, highlighted=is_current)

        # Small number badge attached to object
        _draw_number_badge(draw, cx + 28, cy - 26, str(num), active=is_current, radius=18 * pop, font_size=18)

    # Bottom glowing number strip
    strip_y = 445
    for i, num in enumerate(numbers):
        bx = (VIDEO_WIDTH / 2 - (count_n - 1) * 32) + i * 64
        unlocked = t >= (1.2 + i * step_dur)
        if unlocked:
            _draw_number_badge(draw, bx, strip_y, str(num), active=(i == active_idx or t >= total - 2.4), radius=24, font_size=24)

    _draw_guru_owl(draw, 95, 436, 0.9, t, celebrating=(t >= total - 2.6))
    _draw_top_banner(draw, spec, t / total)
    return bg


def _render_shapes_colors(spec: SceneSpec, t: float, total: float) -> Image.Image:
    bg = _get_backdrop("playroom")
    draw = ImageDraw.Draw(bg)
    shapes = spec.featured_shapes
    n = len(shapes)
    seg = (total - 2.5) / max(1, n)

    palette = [(248, 122, 134), (108, 188, 248), (255, 206, 86)]
    outlines = [(198, 68, 86), (56, 132, 198), (222, 148, 38)]

    for idx, shape in enumerate(shapes):
        cx = VIDEO_WIDTH / 2 + (idx - (n - 1) / 2.0) * 235
        cy = 268
        active = int(t / seg) == idx or t >= total - 2.6
        scale = 1.15 if active else 0.85
        scale *= _ease_out_back(_clamp01((t - idx * 0.4) / 0.6))
        if scale <= 0.05:
            continue
        r = 62 * scale
        fill = palette[idx % len(palette)]
        out = outlines[idx % len(outlines)]
        bob = math.sin(t * 3.5 + idx) * (8.0 if active else 2.0)
        cy += bob

        if shape in ("circle", "oval"):
            rx = r * (1.2 if shape == "oval" else 1.0)
            draw.ellipse((cx - rx, cy - r, cx + rx, cy + r), fill=fill, outline=out, width=5)
        elif shape == "square" or shape == "rectangle":
            rx = r * (1.25 if shape == "rectangle" else 0.92)
            ry = r * 0.92
            draw.rounded_rectangle((cx - rx, cy - ry, cx + rx, cy + ry), radius=14, fill=fill, outline=out, width=5)
            for vx, vy in ((cx - rx, cy - ry), (cx + rx, cy - ry), (cx + rx, cy + ry), (cx - rx, cy + ry)):
                if active:
                    draw.ellipse((vx - 8, vy - 8, vx + 8, vy + 8), fill=(255, 240, 118), outline=out, width=2)
        elif shape == "triangle":
            pts = [(cx, cy - r), (cx + r * 1.05, cy + r * 0.85), (cx - r * 1.05, cy + r * 0.85)]
            draw.polygon(pts, fill=fill, outline=out, width=5)
            if active:
                for vx, vy in pts:
                    draw.ellipse((vx - 8, vy - 8, vx + 8, vy + 8), fill=(255, 240, 118), outline=out, width=2)
        elif shape == "diamond":
            pts = [(cx, cy - r * 1.1), (cx + r * 0.9, cy), (cx, cy + r * 1.1), (cx - r * 0.9, cy)]
            draw.polygon(pts, fill=fill, outline=out, width=5)
        else:
            _draw_star(draw, cx, cy, r * 1.05, fill=fill, outline=out, rot=math.sin(t * 2.0) * 0.15)

        # Cute face on shape
        draw.ellipse((cx - 16, cy - 10, cx - 8, cy - 2), fill=(48, 38, 84))
        draw.ellipse((cx + 8, cy - 10, cx + 16, cy - 2), fill=(48, 38, 84))
        draw.arc((cx - 12, cy + 2, cx + 12, cy + 16), 10, 170, fill=(48, 38, 84), width=3)

        # Label pill
        draw.rounded_rectangle((cx - 66, 370, cx + 66, 408), radius=16, fill=(255, 255, 255), outline=out, width=3)
        draw.text((cx, 389), shape.capitalize(), font=_get_font(18, bold=True), fill=(48, 38, 88), anchor="mm")

    _draw_guru_owl(draw, 108, 438, 0.92, t, celebrating=(t >= total - 2.6))
    _draw_top_banner(draw, spec, t / total)
    return bg


def _render_plant_growth(spec: SceneSpec, t: float, total: float) -> Image.Image:
    bg = _get_backdrop("meadow")
    draw = ImageDraw.Draw(bg)

    # Earth soil mound at center
    draw.ellipse((320, 382, 640, 470), fill=(156, 104, 68), outline=(112, 72, 44), width=4)

    # Seed dropping (0 -> 3.0s)
    seed_p = _ease_in_out(_clamp01(t / 2.6))
    seed_y = _lerp(180, 408, seed_p)
    if t < 4.5:
        draw.ellipse((468, seed_y - 10, 492, seed_y + 14), fill=(214, 152, 78), outline=(138, 92, 38), width=2)

    # Raincloud & droplets (3.2 -> 8.0s)
    cloud_x = _lerp(-120, 380, _ease_in_out(_clamp01((t - 2.8) / 1.8)))
    if t > 8.0:
        cloud_x = _lerp(380, 180, _ease_in_out(_clamp01((t - 8.0) / 1.8)))
    _draw_cloud(draw, cloud_x, 145, 1.1, fill=(235, 246, 255), smiling=True)

    if 4.0 <= t <= 8.2:
        for d in range(6):
            drop_t = ((t - 4.0) * 1.4 + d * 0.22) % 1.0
            dx = cloud_x - 35 + d * 18
            dy = _lerp(178, 392, drop_t)
            draw.ellipse((dx - 4, dy - 7, dx + 4, dy + 7), fill=(92, 182, 248))

    # Sun warming up (6.8s -> end)
    sun_p = _ease_out_back(_clamp01((t - 6.5) / 1.4))
    if sun_p > 0.05:
        _draw_sun(draw, 800, 148, 48 * sun_p, t, smiling=True)
        if t >= 7.5:
            for r in range(3):
                draw.line((756 - r * 14, 195 + r * 14, 540, 265 + r * 20), fill=(255, 234, 142), width=3)

    # Roots below mound (4.5s -> end)
    root_p = _clamp01((t - 4.5) / 3.0)
    if root_p > 0:
        rl = 36 * root_p
        draw.line((480, 416, 480 - rl * 0.8, 416 + rl), fill=(228, 206, 168), width=4)
        draw.line((480, 416, 480 + rl * 0.8, 416 + rl), fill=(228, 206, 168), width=4)

    # Green stem shooting up (4.8 -> 7.6s)
    stem_p = _ease_in_out(_clamp01((t - 4.8) / 2.6))
    if stem_p > 0:
        stem_top = _lerp(395, 225, stem_p)
        draw.line((480, 398, 480, stem_top), fill=(84, 186, 98), width=10)
        if stem_p > 0.45:
            lp = _clamp01((stem_p - 0.45) / 0.35)
            draw.ellipse((480 - 46 * lp, 305, 480, 330), fill=(104, 208, 114), outline=(66, 152, 74), width=2)
            draw.ellipse((480, 285, 480 + 46 * lp, 310), fill=(104, 208, 114), outline=(66, 152, 74), width=2)

    # Blossom opening (7.4s -> end)
    bloom_p = _ease_out_back(_clamp01((t - 7.4) / 1.1))
    if bloom_p > 0.05:
        _draw_edu_object(draw, "flower", 480, 212, bloom_p * 1.45, t, color_override=(255, 134, 178))
        bx = 590 + math.cos(t * 2.5) * 45
        by = 195 + math.sin(t * 4.0) * 18
        _draw_edu_object(draw, "butterfly", bx, by, 0.95, t)

    _draw_guru_owl(draw, 112, 434, 0.95, t, celebrating=(t >= 7.8))
    _draw_top_banner(draw, spec, t / total)
    return bg


def _render_water_cycle(spec: SceneSpec, t: float, total: float) -> Image.Image:
    bg = _get_backdrop("pond")
    draw = ImageDraw.Draw(bg)

    # Smiling golden sun
    _draw_sun(draw, 825, 145, 44, t, smiling=True)

    # Swimming fish in pond
    fx = 310 + ((t * 55) % 340)
    _draw_edu_object(draw, "fish", fx, 468 + math.sin(t * 3.0) * 6, 0.9, t)

    # Rising evaporation mist bubbles (1.5 -> 6.5s)
    if 1.5 <= t <= 8.5:
        for b in range(5):
            ep = ((t - 1.5) * 0.45 + b * 0.2) % 1.0
            bx = 560 + b * 36 + math.sin(t * 3.0 + b) * 10
            by = _lerp(380, 175, ep)
            draw.ellipse((bx - 12, by - 12, bx + 12, by + 12), fill=(224, 246, 255), outline=(146, 212, 248), width=2)

    # Drifting cloud building & raining (2.6 -> 7.6s)
    cloud_x = _lerp(660, 290, _ease_in_out(_clamp01((t - 2.6) / 2.4)))
    cloud_scale = _lerp(0.85, 1.35, _clamp01((t - 2.2) / 2.2))
    cloud_fill = (206, 228, 248) if 4.6 <= t <= 7.8 else (255, 255, 255)
    _draw_cloud(draw, cloud_x, 152, cloud_scale, fill=cloud_fill, smiling=True)

    if 4.6 <= t <= 7.8:
        for r in range(7):
            rp = ((t - 4.6) * 1.5 + r * 0.18) % 1.0
            rx = cloud_x - 50 + r * 18
            ry = _lerp(185, 390, rp)
            draw.ellipse((rx - 4, ry - 8, rx + 4, ry + 8), fill=(84, 174, 246))

    # Rainbow finale (7.4s -> end)
    if t >= 7.4:
        rp = _clamp01((t - 7.4) / 1.2)
        colors = [(255, 162, 148), (255, 218, 122), (146, 222, 168), (146, 212, 252)]
        for idx, col in enumerate(colors):
            pad = idx * 12
            end_deg = int(_lerp(180, 360, rp))
            draw.arc((240 + pad, 165 + pad, 720 - pad, 480 - pad), 180, end_deg, fill=col, width=10)

    _draw_guru_owl(draw, 108, 434, 0.92, t, celebrating=(t >= 7.8))
    _draw_top_banner(draw, spec, t / total)
    return bg


def _render_language_phonics(spec: SceneSpec, t: float, total: float) -> Image.Image:
    bg = _get_backdrop("playroom")
    draw = ImageDraw.Draw(bg)

    # Open pastel storybook base
    draw.rounded_rectangle((220, 175, 740, 415), radius=26, fill=(255, 206, 152), outline=(142, 114, 184), width=4)
    draw.rounded_rectangle((240, 188, 474, 398), radius=16, fill=(255, 252, 242), outline=(218, 206, 242), width=2)
    draw.rounded_rectangle((486, 188, 720, 398), radius=16, fill=(255, 252, 242), outline=(218, 206, 242), width=2)

    # Giant animated letter card on left page
    letter_pop = _ease_out_back(_clamp01((t - 0.8) / 0.8))
    if letter_pop > 0.05:
        lx, ly = 356, 288 + math.sin(t * 2.5) * 6
        sz = 64 * letter_pop
        draw.rounded_rectangle((lx - sz, ly - sz, lx + sz, ly + sz), radius=22, fill=(255, 232, 158), outline=(238, 164, 52), width=4)
        draw.text((lx, ly + 4), spec.target_letter, font=_get_font(int(76 * letter_pop), bold=True), fill=(62, 42, 108), anchor="mm")

    # Matching object popping on right page
    obj_pop = _ease_out_back(_clamp01((t - 3.0) / 0.9))
    if obj_pop > 0.05:
        _draw_edu_object(draw, spec.primary_object, 602, 276 + math.cos(t * 2.8) * 6, obj_pop * 1.55, t, highlighted=(t >= 7.5))
        if t >= 4.5:
            draw.rounded_rectangle((525, 342, 680, 382), radius=16, fill=(228, 244, 255), outline=(136, 198, 242), width=3)
            draw.text((602, 362), spec.target_word[:12], font=_get_font(22, bold=True), fill=(38, 86, 132), anchor="mm")

    if t >= 7.5:
        _draw_star(draw, 480, 145, 22, rot=t)

    _draw_guru_owl(draw, 112, 434, 0.95, t, celebrating=(t >= 8.0))
    _draw_top_banner(draw, spec, t / total)
    return bg


def _render_storybook_fallback(spec: SceneSpec, t: float, total: float) -> Image.Image:
    bg = _get_backdrop(spec.setting)
    draw = ImageDraw.Draw(bg)

    if spec.setting == "space":
        # Smiling ringed planet orbiting gently
        px = VIDEO_WIDTH / 2 + math.sin(t * 0.9) * 45
        py = 250 + math.cos(t * 1.2) * 16
        draw.ellipse((px - 105, py - 24, px + 105, py + 24), outline=(255, 218, 104), width=9)
        draw.ellipse((px - 58, py - 58, px + 58, py + 58), fill=(196, 174, 252), outline=(122, 104, 188), width=4)
        draw.ellipse((px - 22, py - 12, px - 12, py - 2), fill=(48, 38, 84))
        draw.ellipse((px + 12, py - 12, px + 22, py - 2), fill=(48, 38, 84))
        draw.arc((px - 16, py + 2, px + 16, py + 20), 10, 170, fill=(48, 38, 84), width=3)
    else:
        _draw_sun(draw, 845, 132, 42, t)
        _draw_cloud(draw, 210 + math.sin(t * 0.45) * 26, 134, 0.95)

    # Actor + Moving Educational Prop in 3 smooth beats
    actor_x = _lerp(240, 340, _ease_in_out(_clamp01(t / 3.5)))
    if spec.setting == "pond" or spec.actor_kind == "fish":
        fish_x = _lerp(270, 620, _ease_in_out(_clamp01((t - 2.0) / 7.5)))
        _draw_edu_object(draw, "fish", fish_x, 435 + math.sin(t * 4.0) * 12, 1.35, t, highlighted=(t >= 9.0))
        _draw_edu_object(draw, spec.primary_object, 480, 240 + math.sin(t * 2.5) * 14, 1.25, t)
    else:
        if spec.setting != "space":
            _draw_bunny(draw, actor_x, 336, 1.15, t)
        prop_x = _lerp(660, 480, _ease_in_out(_clamp01((t - 3.5) / 4.5)))
        prop_y = 265 + math.sin(t * 3.0) * 14
        _draw_edu_object(draw, spec.primary_object, prop_x, prop_y, 1.35, t, highlighted=(t >= 8.2))
        if t >= 6.0:
            _draw_edu_object(draw, "heart", _lerp(420, 480, _clamp01((t - 6.0) / 2.0)), 185, 0.95, t)

    if spec.labels:
        _draw_bubble_symbol(draw, VIDEO_WIDTH // 2, 165, spec.labels[0], spec.accent_color, size=48)

    _draw_guru_owl(draw, 110, 434, 0.95, t, celebrating=(t >= 9.2))
    _draw_top_banner(draw, spec, t / total)
    return bg


TEMPLATE_RENDERERS: dict[str, Callable[[SceneSpec, float, float], Image.Image]] = {
    "addition": _render_addition,
    "subtraction": _render_subtraction,
    "counting": _render_counting,
    "shapes_colors": _render_shapes_colors,
    "plant_growth_science": _render_plant_growth,
    "water_weather_cycle": _render_water_cycle,
    "language_phonics": _render_language_phonics,
    "storybook_process_fallback": _render_storybook_fallback,
}


def render_concept_video_to_file(
    spec: SceneSpec,
    target_path: Path,
    *,
    fps: int | None = None,
) -> int:
    """Render an educational SceneSpec to an H.264 MP4 file atomically and return byte size."""
    render_fps = max(12, min(30, fps or settings.video_fps))
    capped_dur = min(MAX_VIDEO_DURATION_SEC, max(4.0, float(spec.duration_sec)))
    total_frames = max(1, int(round(capped_dur * render_fps)))
    renderer = TEMPLATE_RENDERERS.get(spec.template_name, _render_storybook_fallback)

    target_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target_path.with_name(
        f".{target_path.stem}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp.mp4"
    )

    writer = None
    try:
        writer = imageio_ffmpeg.write_frames(
            str(tmp_path),
            (VIDEO_WIDTH, VIDEO_HEIGHT),
            pix_fmt_in="rgb24",
            pix_fmt_out="yuv420p",
            fps=render_fps,
            codec="libx264",
            macro_block_size=16,
            ffmpeg_log_level="error",
            output_params=["-movflags", "+faststart", "-preset", "veryfast", "-crf", "24"],
        )
        writer.send(None)
        for frame_idx in range(total_frames):
            t_sec = frame_idx / render_fps
            frame_img = renderer(spec, t_sec, spec.duration_sec)
            writer.send(np.asarray(frame_img, dtype=np.uint8))
        writer.close()
        writer = None

        size_bytes = tmp_path.stat().st_size
        if size_bytes <= 0:
            raise RuntimeError("Generated MP4 file was empty.")
        os.replace(tmp_path, target_path)
        return size_bytes
    except Exception:
        if writer is not None:
            try:
                writer.close()
            except Exception:
                pass
        tmp_path.unlink(missing_ok=True)
        raise
