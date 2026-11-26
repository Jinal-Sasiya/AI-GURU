"""Multimodal Gemini textbook analysis helpers for AI Guru."""

import asyncio
import hashlib
import logging
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from weakref import WeakKeyDictionary

import httpx
from fastapi import HTTPException, status
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, Field

from app.config import settings
from app.db import (
    CachedChapterRecord,
    CachedConceptRecord,
    CachedLessonRecord,
    ChapterSummaryRecord,
    ImageRecord,
    LocalizedConceptFields,
    LocalizedLessonFields,
    SUPPORTED_LANGUAGES,
    clear_model_cooldown,
    get_active_model_cooldowns,
    get_analysis_job,
    get_cached_chapter_by_hash,
    get_cached_chapter_by_id,
    get_cached_lesson,
    get_image_by_id,
    list_chapters,
    mark_analysis_job_completed,
    mark_analysis_job_failed,
    save_chapter_bundle,
    save_lesson_with_concepts,
    set_model_cooldown,
    touch_image_access,
    try_acquire_analysis_job,
)
from app.local_lessons import (
    CHAPTER3_CHAPTER_ID,
    ensure_local_chapter3_lesson,
    is_chapter3_image,
)
from app.narration_planner import build_dynamic_micro_narration_plan
from app.video_catalog import resolve_static_video_url

IMAGE_ID_PATTERN = re.compile(r"^[a-f0-9]{32}$")
CHAPTER_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
EXTENSION_MIME_MAP = {
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}
FALLBACK_GEMINI_MODELS = (
    "gemini-3-flash-preview",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
)
GEMINI_ATTEMPT_TIMEOUT_MS = settings.gemini_attempt_timeout_ms
GEMINI_WAIT_TIMEOUT_SEC = settings.gemini_wait_timeout_sec
ANALYSIS_LEASE_SEC = GEMINI_WAIT_TIMEOUT_SEC + 15.0
EXTERNAL_POLL_INTERVAL_SEC = 0.25

logger = logging.getLogger("ai_guru")
if not logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("INFO:     %(message)s"))
    logger.addHandler(_handler)
logger.setLevel(logging.INFO)
logger.propagate = False


def get_candidate_models(primary_model: str) -> list[str]:
    """Return deduplicated Gemini models starting with the configured primary model."""
    configured_fallbacks = getattr(settings, "gemini_fallback_model_list", None)
    fallbacks = configured_fallbacks if configured_fallbacks else list(FALLBACK_GEMINI_MODELS)
    ordered = [primary_model.strip(), *fallbacks]
    seen: set[str] = set()
    candidates: list[str] = []
    for name in ordered:
        if name and name not in seen:
            seen.add(name)
            candidates.append(name)
    return candidates

KINDERGARTEN_SYSTEM_INSTRUCTION = """You are Guru, a warm, joyful kindergarten teacher teaching a 5-year-old child.
Carefully inspect BOTH all visible printed/handwritten text AND all educational illustrations, diagrams, labels, bundles, groups, arrows, word problems, and numbers across ALL uploaded textbook page image(s) in exact page order.

You MUST generate the entire chapter lesson in ALL THREE languages in this single response:
- `en`: English
- `hi`: Hindi (natural conversational Hindi written in Devanagari script, simple enough for a 5-year-old child)
- `gu`: Gujarati (natural conversational Gujarati written in Gujarati script, simple enough for a 5-year-old child)

Your job:
1. First decide if the image(s) are readable and show educational or textbook content.
   - If the page photos are blurry, too dark, cut off, blank, or contain no readable educational/textbook content:
     - Set `readable` to false.
     - Write a kind, simple message in `unreadable_reason` explaining in English why the child should take the picture again clearly.
     - Leave `concepts` empty, set `translations` to null, and set `subject_name`, `chapter_or_topic`, and `chapter_overview` to "Unknown".
2. When readable:
   - Identify the English `subject_name` (for example: Math, Science, English, Nature).
   - Identify the exact chapter title from the pages as `chapter_or_topic` (for example: "2-Digit Addition" or "Multiplication").
   - Write a brief English `chapter_overview` in 1-2 short, simple sentences.
   - Provide `translations` for the lesson with keys `en`, `hi`, and `gu` (`subject_name`, `chapter_or_topic`, `chapter_overview`), keeping `subject_name`, `chapter_or_topic`, and `chapter_overview` matching `translations.en`.
   - Extract EVERY distinct concept, rule, worked example, reverse conversion, activity section, and word problem in the EXACT logical order shown across the uploaded pages as SEPARATE concepts.
   - When a textbook page teaches a unit relationship plus worked examples and practice exercises (for instance: 1) unit relationship like 1 kg = 1,000 g, 2) worked example like 5 kg 50 g = 5,050 g, 3) reverse conversions g -> kg g, 4) practice problems), output a separate ordered concept for each pedagogical step rather than collapsing the whole page into one concept.
   - Extract the natural number of concepts present on the pages (could be 2, 4, 5, 6, etc.). NEVER pad or truncate to force 5 concepts, and NEVER invent textbook content not visible on the pages.
   - Every concept MUST stay 1:1 aligned across `en`, `hi`, and `gu` (same math numbers, objects, meaning, and order). Write `hi` strictly in Devanagari script (for example गणित, किलोग्राम, ग्राम) and `gu` strictly in Gujarati script (for example ગણિત, કિલોગ્રામ, ગ્રામ)—NEVER copy Devanagari words into Gujarati.
   - For EACH concept, provide:
     - `canonical_title_en`: concise canonical English title (matching `translations.en.title`).
     - `suggested_characters`: 1-3 cute cartoon character ideas (in English).
     - `suggested_scenes`: 1-3 visual scene ideas (in English).
     - `translations` (`en`, `hi`, `gu`): `title`, `explanation` (child-friendly 5-year-old level), `real_life_example`, and `story_narration` (~18-28 simple words). Never leave English words untranslated in `hi` or `gu`.
     - `animation_spec`: structured visual specification for interactive local PixiJS animation:
       - `archetype`: choose `"single_addition"`, `"place_value_addition"` (tens & ones / 2-digit addition like 23 + 14), `"equal_groups"` (multiplication like 3 groups of 4 = 12), `"repeated_addition"` (like 3+3+3+3=12 and 4x3=12), `"measurement_conversion"` (weight/mass conversions like 1 kg = 1,000 g, 5 kg 50 g = 5,050 g, 10,760 g = 10 kg 760 g), `"word_problem"`, or `"general_concept"`.
       - `setting`: `"orchard"`, `"pond"`, `"park"`, `"playroom"`, `"garden"`, `"classroom"`, `"market"`, or `"meadow"`.
       - `prop_kind`: concrete visual object from the page such as `"sugar_bags"`, `"weights"`, `"scale"`, `"apples"`, `"ducks"`, `"balloons"`, `"fingers"`, `"bananas"`, `"buttons"`, `"flowers"`, `"sticks"`, `"marbles"`, `"pencils"`, `"mangoes"`, `"plates"`, or `"stars"`.
       - Exact numeric values visible on the page: `left_value`, `right_value`, `result_value`, `group_count`, `items_per_group`, `left_tens`, `left_ones`, `right_tens`, `right_ones`, `equation_text`, and concise `visual_instructions`.
       - For `archetype == "measurement_conversion"`, also populate: `unit_large` (e.g. `"kg"`), `unit_small` (e.g. `"g"`), `conversion_factor` (`1000`), `conversion_direction` (`"unit_relation"`, `"large_to_small"`, `"small_to_large"`, or `"mixed_practice"`), and `examples` (every distinct conversion example or practice problem in that concept with `whole_large`, `part_small`, `total_small`, and localized `label_en`/`label_hi`/`label_gu`; preserve exact textbook numbers—never confuse `5 kg 50 g = 5050` with `5500`!).
     - `interactive_activity`: `activity_type` (`"tap_to_count"`, `"tap_equal_groups"`, `"build_tens_ones"`, `"weigh_and_convert"`, or `"solve_word_problem"`), `target_count`, and `translations` (`en`, `hi`, `gu`) each with `prompt` and `success_feedback`.
     - `qa_items`: 1-3 simple age-5 questions about that concept with `translations` (`en`, `hi`, `gu`) containing `question`, `options` (3 short choices), `answer`, and `explanation`.
     - `micro_beats`: synchronized 5-beat script (`en`, `hi`, `gu`) for a 10-second animated micro-lesson (`beat1_intro`, `beat2_action`, `beat3_count`, `beat4_equation`, `beat5_celebrate`), keeping each beat super concise (2-5 short words) so all 5 beats speak naturally within 8-9 seconds without cutting off.
"""


class ConversionExampleSpec(BaseModel):
    """One verified unit conversion example or practice item inside a concept."""

    label_en: str = ""
    label_hi: str = ""
    label_gu: str = ""
    conversion_direction: str = "large_to_small"
    whole_large: int = 0
    part_small: int = 0
    total_small: int = 0


class ConceptAnimationSpec(BaseModel):
    """Structured math/visual scene metadata for local PixiJS animation."""

    archetype: str = "general_concept"
    setting: str = "meadow"
    prop_kind: str = "stars"
    equation_text: str = ""
    left_value: int = 0
    right_value: int = 0
    result_value: int = 0
    group_count: int = 0
    items_per_group: int = 0
    left_tens: int = 0
    left_ones: int = 0
    right_tens: int = 0
    right_ones: int = 0
    secondary_left: int = 0
    secondary_right: int = 0
    secondary_prop_kind: str = ""
    unit_large: str = "kg"
    unit_small: str = "g"
    conversion_factor: int = 1000
    conversion_direction: str = ""
    examples: list[ConversionExampleSpec] = Field(default_factory=list)
    visual_instructions: str = ""


class LocalizedActivityText(BaseModel):
    """Interactive prompt & celebratory feedback in one language."""

    prompt: str = Field(..., min_length=1)
    success_feedback: str = Field(..., min_length=1)


class ActivityTranslations(BaseModel):
    """Interactive activity translations (en, hi, gu)."""

    en: LocalizedActivityText
    hi: LocalizedActivityText
    gu: LocalizedActivityText


class ConceptActivitySpec(BaseModel):
    """Interactive child activity specification for a concept."""

    activity_type: str = "tap_to_count"
    target_count: int = 0
    translations: ActivityTranslations


class LocalizedQAText(BaseModel):
    """Simple child-friendly Q&A item in one language."""

    question: str = Field(..., min_length=1)
    options: list[str] = Field(default_factory=list)
    answer: str = Field(..., min_length=1)
    explanation: str = Field(..., min_length=1)


class QATranslations(BaseModel):
    """Multilingual Q&A item (en, hi, gu)."""

    en: LocalizedQAText
    hi: LocalizedQAText
    gu: LocalizedQAText


class ConceptQAItem(BaseModel):
    """One interactive question & answer item for a concept."""

    translations: QATranslations


class LocalizedMicroBeats(BaseModel):
    """Five concise synchronized beats fitting inside an 8-9s narration window."""

    beat1_intro: str = Field(..., min_length=1)
    beat2_action: str = Field(..., min_length=1)
    beat3_count: str = Field(..., min_length=1)
    beat4_equation: str = Field(..., min_length=1)
    beat5_celebrate: str = Field(..., min_length=1)


class MicroBeatTranslations(BaseModel):
    """Five-beat narration scripts across en, hi, and gu."""

    en: LocalizedMicroBeats = Field(..., description="Concise beats in English.")
    hi: LocalizedMicroBeats = Field(..., description="Concise beats strictly in Hindi Devanagari script.")
    gu: LocalizedMicroBeats = Field(..., description="Concise beats strictly in Gujarati script (no Devanagari).")


class LocalizedLessonText(BaseModel):
    """Lesson-level educational text in one language."""

    subject_name: str = Field(..., min_length=1, description="Subject name strictly in this field's language script (Math / गणित / ગણિત).")
    chapter_or_topic: str = Field(..., min_length=1)
    chapter_overview: str = Field(..., min_length=1)


class LessonTranslations(BaseModel):
    """All required lesson translations (English, Hindi, Gujarati)."""

    en: LocalizedLessonText = Field(..., description="English lesson metadata.")
    hi: LocalizedLessonText = Field(..., description="Hindi lesson metadata strictly in Devanagari script.")
    gu: LocalizedLessonText = Field(..., description="Gujarati lesson metadata strictly in Gujarati script (ગણિત, કિલોગ્રામ; zero Devanagari).")


class LocalizedConceptText(BaseModel):
    """Concept-level educational text in one language."""

    title: str = Field(..., min_length=1)
    explanation: str = Field(..., min_length=1)
    real_life_example: str = Field(..., min_length=1)
    story_narration: str = Field(..., min_length=1)


class ConceptTranslations(BaseModel):
    """All required concept translations (English, Hindi, Gujarati)."""

    en: LocalizedConceptText = Field(..., description="English concept fields.")
    hi: LocalizedConceptText = Field(..., description="Hindi concept fields strictly in Devanagari script.")
    gu: LocalizedConceptText = Field(..., description="Gujarati concept fields strictly in Gujarati script (no Devanagari).")


class ConceptItem(BaseModel):
    """A single educational concept tailored for a 5-year-old learner."""

    concept_id: str | None = None
    canonical_title_en: str | None = None
    title: str = Field(..., min_length=1)
    explanation: str = Field(..., min_length=1)
    real_life_example: str = Field(..., min_length=1)
    story_narration: str = Field(..., min_length=1)
    suggested_characters: list[str] = Field(default_factory=list)
    suggested_scenes: list[str] = Field(default_factory=list)
    video_url: str | None = None
    video_source: str | None = None
    video_status: str | None = None
    translations: ConceptTranslations | None = None
    animation_spec: ConceptAnimationSpec | None = None
    interactive_activity: ConceptActivitySpec | None = None
    qa_items: list[ConceptQAItem] = Field(default_factory=list)
    micro_beats: MicroBeatTranslations | None = None


class GeminiConceptItem(BaseModel):
    """Structured schema for a single multilingual concept returned by Gemini."""

    canonical_title_en: str = Field(..., min_length=1)
    suggested_characters: list[str] = Field(default_factory=list)
    suggested_scenes: list[str] = Field(default_factory=list)
    translations: ConceptTranslations
    animation_spec: ConceptAnimationSpec | None = None
    interactive_activity: ConceptActivitySpec | None = None
    qa_items: list[ConceptQAItem] = Field(default_factory=list)
    micro_beats: MicroBeatTranslations | None = None


class GeminiTextbookAnalysis(BaseModel):
    """Structured schema enforced for Gemini multimodal output."""

    readable: bool
    unreadable_reason: str | None = None
    subject_name: str
    chapter_or_topic: str
    chapter_overview: str
    translations: LessonTranslations | None = None
    concepts: list[GeminiConceptItem] = Field(default_factory=list)


class ImageAnalyzeRequest(BaseModel):
    """Request body for analyzing a previously uploaded image."""

    image_id: str = Field(..., min_length=1)


class ImageAnalyzeResponse(BaseModel):
    """Structured educational response returned to the frontend."""

    success: bool
    image_id: str
    readable: bool
    message: str
    subject_name: str
    chapter_or_topic: str
    chapter_overview: str
    translations: LessonTranslations | None = None
    concepts: list[ConceptItem] = Field(default_factory=list)


class ChapterAnalyzeRequest(BaseModel):
    """Request body for analyzing 1..N ordered textbook page images for one chapter."""

    image_ids: list[str] = Field(..., min_length=1, max_length=12)


class ChapterPageResponse(BaseModel):
    """Metadata and preview URL for an ordered textbook page inside a chapter."""

    page_order: int
    image_id: str
    filename: str
    image_url: str


class ChapterAnalyzeResponse(BaseModel):
    """Complete multi-page chapter lesson payload returned by /api/chapters/*."""

    success: bool
    chapter_id: str | None = None
    chapter_hash: str
    cached: bool = False
    is_builtin: bool = False
    readable: bool
    message: str
    subject_name: str
    chapter_or_topic: str
    chapter_overview: str
    translations: LessonTranslations | None = None
    pages: list[ChapterPageResponse] = Field(default_factory=list)
    concepts: list[ConceptItem] = Field(default_factory=list)


class ChapterSummaryResponseItem(BaseModel):
    """Lightweight chapter metadata for library listing."""

    chapter_id: str
    lesson_id: str
    is_builtin: bool
    subject_name: str
    chapter_or_topic: str
    chapter_overview: str
    translations: LessonTranslations
    concept_count: int
    page_count: int
    primary_image_id: str
    primary_image_url: str
    created_at: str
    last_opened_at: str


class ChapterListResponse(BaseModel):
    """Response payload for GET /api/chapters."""

    success: bool
    chapters: list[ChapterSummaryResponseItem] = Field(default_factory=list)


@dataclass
class _InflightAnalysis:
    event: asyncio.Event = field(default_factory=asyncio.Event)
    result: object | None = None
    error: HTTPException | None = None


_LOOP_INFLIGHT: WeakKeyDictionary[
    asyncio.AbstractEventLoop, dict[tuple[str, str], _InflightAnalysis]
] = WeakKeyDictionary()


def _get_inflight_map() -> dict[tuple[str, str], _InflightAnalysis]:
    loop = asyncio.get_running_loop()
    inflight_map = _LOOP_INFLIGHT.get(loop)
    if inflight_map is None:
        inflight_map = {}
        _LOOP_INFLIGHT[loop] = inflight_map
    return inflight_map


def resolve_uploaded_image_file(
    image_id: str,
) -> tuple[bytes, str, ImageRecord | None, Path | None]:
    """Safely locate, verify integrity of, and read a stored image by its UUID."""
    clean_id = image_id.strip().lower()
    if not IMAGE_ID_PATTERN.fullmatch(clean_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image ID. Please upload or take a picture again.",
        )

    record = get_image_by_id(clean_id)
    if record is not None:
        storage_root = settings.image_storage_path.resolve()
        try:
            candidate = (storage_root / record.storage_rel_path).resolve()
            candidate.relative_to(storage_root)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="We couldn't find that picture anymore. Please take or upload it again!",
            ) from exc

        if not candidate.is_file():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="We couldn't find that picture anymore. Please take or upload it again!",
            )

        try:
            data = candidate.read_bytes()
        except OSError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="That stored picture could not be read. Please take or upload it again!",
            ) from exc

        if not data or hashlib.sha256(data).hexdigest() != record.sha256:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="That stored picture looks corrupted. Please take or upload it again!",
            )

        touch_image_access(record.id)
        return data, record.mime_type, record, candidate

    # Fallback for pre-existing temporary uploads in backend/tmp_uploads/.
    legacy_dir: Path = settings.upload_storage_path
    for ext, mime_type in EXTENSION_MIME_MAP.items():
        candidate = legacy_dir / f"{clean_id}{ext}"
        if candidate.is_file():
            try:
                data = candidate.read_bytes()
            except OSError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="That stored picture could not be read. Please take or upload it again!",
                ) from exc
            if not data:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="That stored picture looks corrupted. Please take or upload it again!",
                )
            return data, mime_type, None, candidate

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="We couldn't find that picture anymore. Please take or upload it again!",
    )


def resolve_uploaded_image(image_id: str) -> tuple[bytes, str]:
    """Safely locate and validate a stored image by its UUID."""
    data, mime_type, _record, _path = resolve_uploaded_image_file(image_id)
    return data, mime_type


def resolve_image_file_for_serving(image_id: str) -> tuple[Path, str]:
    """Return validated image file path and MIME type for GET /api/images/file/{image_id}."""
    _data, mime_type, _record, candidate = resolve_uploaded_image_file(image_id)
    assert candidate is not None
    return candidate, mime_type


def _invoke_gemini_structured(
    api_key: str,
    model_name: str,
    contents: list[object],
) -> tuple[GeminiTextbookAnalysis, str]:
    """Run one Gemini structured multimodal generate_content call."""
    attempt_timeout_ms = settings.gemini_attempt_timeout_ms
    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=attempt_timeout_ms),
    )
    config = types.GenerateContentConfig(
        system_instruction=KINDERGARTEN_SYSTEM_INSTRUCTION,
        temperature=0.2,
        response_mime_type="application/json",
        response_schema=GeminiTextbookAnalysis,
        http_options=types.HttpOptions(timeout=attempt_timeout_ms),
    )

    response = client.models.generate_content(
        model=model_name,
        contents=contents,
        config=config,
    )

    if isinstance(response.parsed, GeminiTextbookAnalysis):
        return response.parsed, model_name

    raw_text = (response.text or "").strip()
    if not raw_text:
        raise ValueError("Gemini returned an empty response.")

    return GeminiTextbookAnalysis.model_validate_json(raw_text), model_name


def _run_gemini_analysis(
    api_key: str,
    model_name: str,
    image_bytes: bytes,
    mime_type: str,
) -> tuple[GeminiTextbookAnalysis, str]:
    """Invoke a single Gemini multimodal generate_content call for one model."""
    image_part = types.Part.from_bytes(data=image_bytes, mime_type=mime_type)
    prompt = (
        "Look closely at all text and illustrations in this textbook picture "
        "and create a gentle, accurate kindergarten-level lesson in English (en), "
        "Hindi (hi), and Gujarati (gu) in this single response."
    )
    return _invoke_gemini_structured(api_key, model_name, [image_part, prompt])


def _run_gemini_chapter_analysis(
    api_key: str,
    model_name: str,
    pages: list[tuple[bytes, str]],
) -> tuple[GeminiTextbookAnalysis, str]:
    """Invoke a single Gemini multimodal call across 1..N ordered textbook pages."""
    if len(pages) == 1:
        return _run_gemini_analysis(api_key, model_name, pages[0][0], pages[0][1])

    contents: list[object] = []
    for idx, (page_bytes, page_mime) in enumerate(pages, start=1):
        contents.append(f"Textbook Page {idx}:")
        contents.append(types.Part.from_bytes(data=page_bytes, mime_type=page_mime))
    contents.append(
        f"These {len(pages)} pages belong to ONE textbook chapter in exact page order. "
        "Read all pages together carefully, extract the real chapter title, overview, "
        "and all concepts/examples/activities/word problems in logical order in "
        "English (en), Hindi (hi), and Gujarati (gu), including animation_spec, "
        "interactive_activity, qa_items, and concise 5-beat micro_beats per concept."
    )
    return _invoke_gemini_structured(api_key, model_name, contents)


@dataclass(frozen=True)
class GeminiErrorClassification:
    """Structured classification of a Gemini API failure for fallback & cooldown routing."""

    category: str
    retry_same_model: bool
    fallback_eligible: bool
    http_status: int
    cooldown_seconds: float
    user_detail: str
    model_summary: str


def _redact_secret(text: str, api_key: str) -> str:
    if not text:
        return ""
    safe = text.replace(api_key, "[REDACTED]") if api_key else text
    return re.sub(r"AIza[0-9A-Za-z_-]{20,}", "[REDACTED]", safe)


def _classify_gemini_error(
    exc: Exception,
    api_key: str,
) -> GeminiErrorClassification:
    """Classify Gemini failures into quota, rate-limit, transient, auth, or model errors."""
    err_name = type(exc).__name__
    err_text = _redact_secret(str(exc), api_key)
    lower_text = err_text.lower()

    if (
        isinstance(exc, (TimeoutError, httpx.TimeoutException))
        or "timeout" in err_name.lower()
        or "timeout" in lower_text
    ):
        return GeminiErrorClassification(
            category="timeout",
            retry_same_model=True,
            fallback_eligible=True,
            http_status=status.HTTP_504_GATEWAY_TIMEOUT,
            cooldown_seconds=settings.gemini_transient_model_cooldown_sec,
            user_detail="Guru took a little too long reading that page. Please try again!",
            model_summary="timeout",
        )

    code = getattr(exc, "code", None)
    if isinstance(exc, genai_errors.ClientError) or code in (400, 401, 403, 404, 429):
        # 1. Authentication / invalid API key — abort immediately without fallback cycling
        if (
            code in (401, 403)
            or "api key not valid" in lower_text
            or "api_key_invalid" in lower_text
            or "invalid api key" in lower_text
            or "permission_denied" in lower_text
            or "permission denied" in lower_text
            or "unauthenticated" in lower_text
        ):
            return GeminiErrorClassification(
                category="invalid_api_key",
                retry_same_model=False,
                fallback_eligible=False,
                http_status=status.HTTP_401_UNAUTHORIZED,
                cooldown_seconds=0.0,
                user_detail="Gemini API authentication failed due to an invalid or unauthorized API key.",
                model_summary="invalid_api_key",
            )

        # 2. Quota / Rate Limits (429 / RESOURCE_EXHAUSTED) — skip retries & immediately fallback
        if (
            code == 429
            or "resource_exhausted" in lower_text
            or "quota" in lower_text
            or "rate limit" in lower_text
            or "too many requests" in lower_text
        ):
            if any(
                tok in lower_text
                for tok in ("perday", "per_day", "requestsperday", "daily", "rpd")
            ):
                return GeminiErrorClassification(
                    category="rpd_quota_exhausted",
                    retry_same_model=False,
                    fallback_eligible=True,
                    http_status=status.HTTP_429_TOO_MANY_REQUESTS,
                    cooldown_seconds=settings.gemini_rpd_cooldown_sec,
                    user_detail="Daily Gemini request quota (RPD) is exhausted. Trying or waiting for an available fallback model.",
                    model_summary="rpd_quota_exhausted (429)",
                )
            if any(
                tok in lower_text
                for tok in ("tokensperminute", "tokens_per_minute", "tpm", "input_token")
            ):
                return GeminiErrorClassification(
                    category="tpm_limit_exceeded",
                    retry_same_model=False,
                    fallback_eligible=True,
                    http_status=status.HTTP_429_TOO_MANY_REQUESTS,
                    cooldown_seconds=settings.gemini_tpm_cooldown_sec,
                    user_detail="Gemini tokens-per-minute (TPM) limit was reached. Trying an available fallback model.",
                    model_summary="tpm_limit_exceeded (429)",
                )
            if any(
                tok in lower_text
                for tok in ("requestsperminute", "requests_per_minute", "perminute", "per_minute", "rpm")
            ):
                return GeminiErrorClassification(
                    category="rpm_limit_exceeded",
                    retry_same_model=False,
                    fallback_eligible=True,
                    http_status=status.HTTP_429_TOO_MANY_REQUESTS,
                    cooldown_seconds=settings.gemini_rpm_cooldown_sec,
                    user_detail="Gemini requests-per-minute (RPM) limit was reached. Trying an available fallback model.",
                    model_summary="rpm_limit_exceeded (429)",
                )
            return GeminiErrorClassification(
                category="quota_exceeded_429",
                retry_same_model=False,
                fallback_eligible=True,
                http_status=status.HTTP_429_TOO_MANY_REQUESTS,
                cooldown_seconds=settings.analysis_quota_cooldown_sec,
                user_detail="Guru is resting for a moment because too many pictures were read right now. Please try again shortly!",
                model_summary="quota_exceeded_429",
            )

        # 3. Model not found / unsupported — immediately fallback to next configured model
        if (
            code == 404
            or "not_found" in lower_text
            or "is not found" in lower_text
            or "not supported for generatecontent" in lower_text
        ):
            return GeminiErrorClassification(
                category="model_not_found",
                retry_same_model=False,
                fallback_eligible=True,
                http_status=status.HTTP_502_BAD_GATEWAY,
                cooldown_seconds=settings.gemini_model_not_found_cooldown_sec,
                user_detail=f"Configured Gemini model was unavailable ({err_name}): {err_text}",
                model_summary="model_not_found (404)",
            )

        return GeminiErrorClassification(
            category="client_error",
            retry_same_model=False,
            fallback_eligible=False,
            http_status=status.HTTP_502_BAD_GATEWAY,
            cooldown_seconds=0.0,
            user_detail=f"Guru had trouble reading that picture ({err_name}): {err_text}",
            model_summary=f"client_error ({code or err_name})",
        )

    if isinstance(exc, genai_errors.ServerError) or (
        isinstance(code, int) and 500 <= code < 600
    ):
        is_503 = code == 503 or "unavailable" in lower_text or "overloaded" in lower_text
        category = "service_unavailable_503" if is_503 else "server_error_5xx"
        return GeminiErrorClassification(
            category=category,
            retry_same_model=True,
            fallback_eligible=True,
            http_status=status.HTTP_503_SERVICE_UNAVAILABLE,
            cooldown_seconds=settings.gemini_transient_model_cooldown_sec,
            user_detail="Guru's helper brain is very busy right now. Please try again in a few seconds!",
            model_summary=f"{category} ({code or err_name})",
        )

    if isinstance(exc, httpx.TransportError):
        return GeminiErrorClassification(
            category="network_error",
            retry_same_model=True,
            fallback_eligible=True,
            http_status=status.HTTP_503_SERVICE_UNAVAILABLE,
            cooldown_seconds=settings.gemini_transient_model_cooldown_sec,
            user_detail="Guru had trouble reaching the helper server. Please try again in a few seconds!",
            model_summary="network_error",
        )

    return GeminiErrorClassification(
        category="api_error",
        retry_same_model=False,
        fallback_eligible=False,
        http_status=status.HTTP_502_BAD_GATEWAY,
        cooldown_seconds=0.0,
        user_detail=f"Guru had trouble reading that picture ({err_name}): {err_text}",
        model_summary=f"api_error ({err_name})",
    )


def _classify_gemini_exception(
    exc: Exception,
    api_key: str,
) -> tuple[str, bool, int, str]:
    """Return (category, retryable, http_status, user_friendly_detail)."""
    info = _classify_gemini_error(exc, api_key)
    return (info.category, info.retry_same_model, info.http_status, info.user_detail)


async def _execute_gemini_job_with_retries(
    job_key: str,
    prompt_version: str,
    api_key: str,
    invoke_fn,
) -> tuple[GeminiTextbookAnalysis, str]:
    """Run quota-aware model fallback and bounded retries while holding the SQLite job lock."""
    candidates = get_candidate_models(settings.gemini_model)
    active_cooldowns = get_active_model_cooldowns()
    eligible_candidates: list[str] = []
    skipped_reasons: list[str] = []

    for model_name in candidates:
        cd = active_cooldowns.get(model_name)
        if cd is not None:
            logger.info(
                "[GEMINI MODEL SKIP] Skipping model=%s during cooldown until=%s (image_id=%s, category=%s, fallback_triggered=True)",
                model_name,
                cd.cooldown_until,
                job_key,
                cd.category,
            )
            skipped_reasons.append(f"{model_name}: {cd.category} (cooldown until {cd.cooldown_until})")
        else:
            eligible_candidates.append(model_name)

    if not eligible_candidates:
        summary = "; ".join(skipped_reasons) or "all models in quota cooldown"
        detail = f"All Gemini models are currently resting after quota or service limits ({summary}). Please try again shortly."
        mark_analysis_job_failed(
            job_key,
            prompt_version,
            error_detail=detail,
            cooldown_seconds=settings.analysis_quota_cooldown_sec,
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=detail,
        )

    primary_attempts = max(1, settings.gemini_max_retry_attempts)
    fallback_attempts = max(
        1, getattr(settings, "gemini_transient_fallback_retry_attempts", 2)
    )
    deadline = time.monotonic() + GEMINI_WAIT_TIMEOUT_SEC
    model_failures: list[tuple[str, GeminiErrorClassification]] = []

    for model_idx, model_name in enumerate(eligible_candidates):
        fallback_triggered = model_idx > 0 or len(skipped_reasons) > 0
        model_max_attempts = primary_attempts if model_idx == 0 else fallback_attempts

        for attempt in range(1, model_max_attempts + 1):
            logger.info(
                "[GEMINI CALL] Starting Gemini attempt %d/%d (image_id=%s, prompt_version=%s, model=%s, fallback_triggered=%s)",
                attempt,
                model_max_attempts,
                job_key,
                prompt_version,
                model_name,
                fallback_triggered,
            )

            remaining_sec = deadline - time.monotonic()
            per_attempt_timeout = min(
                settings.gemini_attempt_timeout_ms / 1000.0 + 2.0,
                max(0.05, remaining_sec),
            )

            try:
                result_analysis, actual_model = await asyncio.wait_for(
                    asyncio.to_thread(invoke_fn, api_key, model_name),
                    timeout=per_attempt_timeout,
                )
                clear_model_cooldown(model_name)
                if actual_model and actual_model != model_name:
                    clear_model_cooldown(actual_model)
                logger.info(
                    "[GEMINI SUCCESS] Model=%s attempt=%d/%d fallback_triggered=%s final_model=%s (image_id=%s)",
                    model_name,
                    attempt,
                    model_max_attempts,
                    fallback_triggered,
                    actual_model or model_name,
                    job_key,
                )
                return result_analysis, actual_model or model_name
            except Exception as exc:
                info = _classify_gemini_error(exc, api_key)

                if not info.fallback_eligible:
                    logger.info(
                        "[GEMINI ERROR] Attempt %d/%d aborted (image_id=%s, prompt_version=%s, model=%s, category=%s, fallback_triggered=False, will_retry=False)",
                        attempt,
                        model_max_attempts,
                        job_key,
                        prompt_version,
                        model_name,
                        info.category,
                    )
                    mark_analysis_job_failed(
                        job_key,
                        prompt_version,
                        error_detail=info.user_detail,
                        cooldown_seconds=settings.analysis_retry_cooldown_sec
                        if info.category != "invalid_api_key"
                        else 0.0,
                    )
                    raise HTTPException(
                        status_code=info.http_status, detail=info.user_detail
                    ) from exc

                backoff_sec = settings.gemini_retry_base_delay_sec * (2 ** (attempt - 1))
                will_retry_same = (
                    info.retry_same_model
                    and attempt < model_max_attempts
                    and (time.monotonic() + backoff_sec) < deadline
                )
                if will_retry_same:
                    logger.info(
                        "[GEMINI RETRY] Attempt %d/%d failed (image_id=%s, prompt_version=%s, model=%s, category=%s, will_retry=True, fallback_triggered=False, backoff_sec=%.2f)",
                        attempt,
                        model_max_attempts,
                        job_key,
                        prompt_version,
                        model_name,
                        info.category,
                        backoff_sec,
                    )
                    await asyncio.sleep(backoff_sec)
                    continue

                if info.cooldown_seconds > 0:
                    set_model_cooldown(
                        model_name,
                        info.category,
                        info.model_summary,
                        info.cooldown_seconds,
                    )
                model_failures.append((model_name, info))

                has_next_model = (
                    model_idx < len(eligible_candidates) - 1
                    and time.monotonic() < deadline
                )
                next_model = (
                    eligible_candidates[model_idx + 1] if has_next_model else "none"
                )
                logger.info(
                    "[GEMINI ERROR] Attempt %d/%d failed (image_id=%s, prompt_version=%s, model=%s, category=%s, will_retry=False, fallback_triggered=%s, next_model=%s)",
                    attempt,
                    model_max_attempts,
                    job_key,
                    prompt_version,
                    model_name,
                    info.category,
                    has_next_model,
                    next_model,
                )
                break

    failure_parts = [
        *skipped_reasons,
        *(f"{m}: {cls.model_summary}" for m, cls in model_failures),
    ]
    last_info = (
        model_failures[-1][1]
        if model_failures
        else GeminiErrorClassification(
            category="service_unavailable_503",
            retry_same_model=False,
            fallback_eligible=True,
            http_status=status.HTTP_503_SERVICE_UNAVAILABLE,
            cooldown_seconds=settings.analysis_retry_cooldown_sec,
            user_detail="Guru couldn't finish reading that page.",
            model_summary="unknown",
        )
    )
    all_quota = bool(model_failures) and all(
        cls.http_status == status.HTTP_429_TOO_MANY_REQUESTS
        for _, cls in model_failures
    )
    final_status = (
        status.HTTP_429_TOO_MANY_REQUESTS
        if all_quota
        else last_info.http_status
    )
    combined_detail = (
        f"{last_info.user_detail} Tried models failed: {'; '.join(failure_parts)}."
    )
    mark_analysis_job_failed(
        job_key,
        prompt_version,
        error_detail=combined_detail,
        cooldown_seconds=(
            settings.analysis_quota_cooldown_sec
            if all_quota
            else settings.analysis_retry_cooldown_sec
        ),
    )
    raise HTTPException(status_code=final_status, detail=combined_detail)


async def _execute_gemini_with_retries(
    clean_id: str,
    prompt_version: str,
    api_key: str,
    image_bytes: bytes,
    mime_type: str,
) -> tuple[GeminiTextbookAnalysis, str]:
    """Run bounded retries with exponential backoff while holding the image lock."""
    return await _execute_gemini_job_with_retries(
        clean_id,
        prompt_version,
        api_key,
        lambda key, model: _run_gemini_analysis(key, model, image_bytes, mime_type),
    )


_LANGUAGE_SCRIPT_PATTERNS: dict[str, re.Pattern[str]] = {
    "en": re.compile(r"[A-Za-z]"),
    "hi": re.compile(r"[\u0900-\u097F]"),
    "gu": re.compile(r"[\u0A80-\u0AFF]"),
}


def _to_lesson_translations_model(
    translations: dict[str, LocalizedLessonFields],
) -> LessonTranslations:
    """Convert stored SQLite lesson translations into an API response model."""
    return LessonTranslations(
        en=LocalizedLessonText(
            subject_name=translations["en"].subject_name,
            chapter_or_topic=translations["en"].chapter_or_topic,
            chapter_overview=translations["en"].chapter_overview,
        ),
        hi=LocalizedLessonText(
            subject_name=translations["hi"].subject_name,
            chapter_or_topic=translations["hi"].chapter_or_topic,
            chapter_overview=translations["hi"].chapter_overview,
        ),
        gu=LocalizedLessonText(
            subject_name=translations["gu"].subject_name,
            chapter_or_topic=translations["gu"].chapter_or_topic,
            chapter_overview=translations["gu"].chapter_overview,
        ),
    )


def _to_concept_translations_model(
    translations: dict[str, LocalizedConceptFields],
) -> ConceptTranslations:
    """Convert stored SQLite concept translations into an API response model."""
    return ConceptTranslations(
        en=LocalizedConceptText(
            title=translations["en"].title,
            explanation=translations["en"].explanation,
            real_life_example=translations["en"].real_life_example,
            story_narration=translations["en"].story_narration,
        ),
        hi=LocalizedConceptText(
            title=translations["hi"].title,
            explanation=translations["hi"].explanation,
            real_life_example=translations["hi"].real_life_example,
            story_narration=translations["hi"].story_narration,
        ),
        gu=LocalizedConceptText(
            title=translations["gu"].title,
            explanation=translations["gu"].explanation,
            real_life_example=translations["gu"].real_life_example,
            story_narration=translations["gu"].story_narration,
        ),
    )


def _validate_multilingual_analysis(
    analysis: GeminiTextbookAnalysis,
) -> tuple[LessonTranslations, list[GeminiConceptItem]]:
    """Validate completeness and script sanity across en, hi, and gu."""
    if analysis.translations is None:
        raise ValueError("Missing multilingual lesson translations.")
    if not analysis.concepts:
        raise ValueError("Missing concepts in readable lesson analysis.")

    cleaned_lesson: dict[str, LocalizedLessonText] = {}
    for lang in SUPPORTED_LANGUAGES:
        block = getattr(analysis.translations, lang, None)
        if block is None:
            raise ValueError(f"Missing lesson translation for language '{lang}'.")
        subject = block.subject_name.strip()
        topic = block.chapter_or_topic.strip()
        overview = block.chapter_overview.strip()
        if not subject or not topic or not overview:
            raise ValueError(f"Incomplete lesson translation fields for '{lang}'.")
        script_re = _LANGUAGE_SCRIPT_PATTERNS[lang]
        if not script_re.search(f"{subject} {topic} {overview}"):
            raise ValueError(
                f"Lesson translation for '{lang}' did not use the expected script."
            )
        if lang == "gu" and _LANGUAGE_SCRIPT_PATTERNS["hi"].search(f"{subject} {topic} {overview}"):
            raise ValueError("Lesson translation for 'gu' mixed Devanagari script.")
        if lang == "hi" and _LANGUAGE_SCRIPT_PATTERNS["gu"].search(f"{subject} {topic} {overview}"):
            raise ValueError("Lesson translation for 'hi' mixed Gujarati script.")
        cleaned_lesson[lang] = LocalizedLessonText(
            subject_name=subject,
            chapter_or_topic=topic,
            chapter_overview=overview,
        )

    cleaned_concepts: list[GeminiConceptItem] = []
    for idx, concept in enumerate(analysis.concepts):
        canonical_title_en = concept.canonical_title_en.strip()
        if not canonical_title_en or not _LANGUAGE_SCRIPT_PATTERNS["en"].search(canonical_title_en):
            raise ValueError(
                f"Concept {idx} missing valid English canonical_title_en."
            )
        cleaned_per_lang: dict[str, LocalizedConceptText] = {}
        for lang in SUPPORTED_LANGUAGES:
            tr = getattr(concept.translations, lang, None)
            if tr is None:
                raise ValueError(
                    f"Concept {idx} missing translation for language '{lang}'."
                )
            title = tr.title.strip()
            explanation = tr.explanation.strip()
            example = tr.real_life_example.strip()
            story = tr.story_narration.strip()
            if not title or not explanation or not example or not story:
                raise ValueError(
                    f"Concept {idx} has empty fields for language '{lang}'."
                )
            script_re = _LANGUAGE_SCRIPT_PATTERNS[lang]
            if not (
                script_re.search(explanation)
                and script_re.search(story)
                and script_re.search(f"{title} {example}")
            ):
                raise ValueError(
                    f"Concept {idx} translation for '{lang}' did not use the expected script."
                )
            if lang == "gu" and _LANGUAGE_SCRIPT_PATTERNS["hi"].search(
                f"{title} {explanation} {example} {story}"
            ):
                raise ValueError(
                    f"Concept {idx} translation for 'gu' mixed Devanagari script."
                )
            if lang == "hi" and _LANGUAGE_SCRIPT_PATTERNS["gu"].search(
                f"{title} {explanation} {example} {story}"
            ):
                raise ValueError(
                    f"Concept {idx} translation for 'hi' mixed Gujarati script."
                )
            cleaned_per_lang[lang] = LocalizedConceptText(
                title=title,
                explanation=explanation,
                real_life_example=example,
                story_narration=story,
            )

        cleaned_anim: ConceptAnimationSpec | None = None
        if concept.animation_spec is not None:
            sp = concept.animation_spec
            factor = sp.conversion_factor if sp.conversion_factor > 0 else 1000
            cleaned_examples: list[ConversionExampleSpec] = []
            for ex in sp.examples:
                whole = max(0, ex.whole_large)
                part = max(0, ex.part_small)
                total = max(0, ex.total_small)
                expected_total = whole * factor + part
                if sp.archetype == "measurement_conversion":
                    if ex.conversion_direction == "small_to_large" and total > 0:
                        calc_whole, calc_part = divmod(total, factor)
                        if expected_total != total or part >= factor:
                            whole, part = calc_whole, calc_part
                    elif expected_total > 0 and total != expected_total:
                        raise ValueError(
                            f"Concept {idx} conversion math mismatch: "
                            f"{whole} * {factor} + {part} != {total}"
                        )
                cleaned_examples.append(
                    ConversionExampleSpec(
                        label_en=(ex.label_en or "").strip(),
                        label_hi=(ex.label_hi or "").strip(),
                        label_gu=(ex.label_gu or "").strip(),
                        conversion_direction=(
                            ex.conversion_direction or sp.conversion_direction or "large_to_small"
                        ).strip(),
                        whole_large=whole,
                        part_small=part,
                        total_small=total if total > 0 else expected_total,
                    )
                )

            left_val = max(0, sp.left_value)
            right_val = max(0, sp.right_value)
            res_val = max(0, sp.result_value)
            l_tens = max(0, sp.left_tens)
            l_ones = max(0, sp.left_ones)
            r_tens = max(0, sp.right_tens)
            r_ones = max(0, sp.right_ones)
            grp_cnt = max(0, sp.group_count)
            per_grp = max(0, sp.items_per_group)
            arch_clean = (sp.archetype or "general_concept").strip()

            if arch_clean == "measurement_conversion" and (left_val > 0 or right_val > 0 or res_val > 0):
                expected_main = left_val * factor + right_val
                if res_val > 0 and left_val > 0 and expected_main != res_val:
                    if not cleaned_examples:
                        raise ValueError(
                            f"Concept {idx} measurement equation mismatch: "
                            f"{left_val} * {factor} + {right_val} != {res_val}"
                        )
                elif expected_main > 0:
                    already_has_primary = any(
                        ex.whole_large == left_val
                        and ex.part_small == right_val
                        and ex.total_small == (res_val or expected_main)
                        for ex in cleaned_examples
                    )
                    if not already_has_primary and cleaned_examples:
                        primary_dir = (
                            sp.conversion_direction
                            if sp.conversion_direction in ("unit_relation", "large_to_small", "small_to_large")
                            else "large_to_small"
                        )
                        u_l = (sp.unit_large or "kg").strip()
                        u_s = (sp.unit_small or "g").strip()
                        cleaned_examples.insert(
                            0,
                            ConversionExampleSpec(
                                label_en=f"{res_val:,} {u_s}"
                                if primary_dir == "small_to_large"
                                else f"{left_val} {u_l} {right_val} {u_s}".strip(),
                                label_hi=f"{res_val:,} ग्राम"
                                if primary_dir == "small_to_large"
                                else f"{left_val} किग्रा {right_val} ग्राम",
                                label_gu=f"{res_val:,} ગ્રામ"
                                if primary_dir == "small_to_large"
                                else f"{left_val} કિગ્રા {right_val} ગ્રામ",
                                conversion_direction=primary_dir,
                                whole_large=left_val,
                                part_small=right_val,
                                total_small=res_val or expected_main,
                            ),
                        )
            elif arch_clean == "place_value_addition":
                if left_val == 0 and (l_tens > 0 or l_ones > 0):
                    left_val = l_tens * 10 + l_ones
                elif left_val > 0 and (l_tens == 0 and l_ones == 0):
                    l_tens, l_ones = divmod(left_val, 10)
                if right_val == 0 and (r_tens > 0 or r_ones > 0):
                    right_val = r_tens * 10 + r_ones
                elif right_val > 0 and (r_tens == 0 and r_ones == 0):
                    r_tens, r_ones = divmod(right_val, 10)
                if left_val > 0 or right_val > 0:
                    expected_pv = left_val + right_val
                    if res_val > 0 and res_val != expected_pv:
                        raise ValueError(
                            f"Concept {idx} place-value sum mismatch: {left_val} + {right_val} != {res_val}"
                        )
                    res_val = expected_pv
            elif arch_clean in ("equal_groups", "repeated_addition") or (
                arch_clean == "word_problem" and grp_cnt > 0 and per_grp > 0
            ):
                if grp_cnt > 0 and per_grp > 0:
                    expected_prod = grp_cnt * per_grp
                    if res_val > 0 and res_val != expected_prod:
                        raise ValueError(
                            f"Concept {idx} multiplication mismatch: {grp_cnt} * {per_grp} != {res_val}"
                        )
                    res_val = expected_prod
            elif arch_clean in ("single_addition", "word_problem") and (left_val > 0 or right_val > 0):
                expected_sum = left_val + right_val
                if res_val > 0 and res_val != expected_sum:
                    raise ValueError(
                        f"Concept {idx} addition mismatch: {left_val} + {right_val} != {res_val}"
                    )
                res_val = expected_sum
                if left_val >= 10 or right_val >= 10:
                    arch_clean = "place_value_addition"
                    l_tens, l_ones = divmod(left_val, 10)
                    r_tens, r_ones = divmod(right_val, 10)

            cleaned_anim = ConceptAnimationSpec(
                archetype=arch_clean,
                setting=(sp.setting or "meadow").strip(),
                prop_kind=(sp.prop_kind or "stars").strip(),
                equation_text=(sp.equation_text or "").strip(),
                left_value=left_val,
                right_value=right_val,
                result_value=res_val,
                group_count=grp_cnt,
                items_per_group=per_grp,
                left_tens=l_tens,
                left_ones=l_ones,
                right_tens=r_tens,
                right_ones=r_ones,
                secondary_left=max(0, sp.secondary_left),
                secondary_right=max(0, sp.secondary_right),
                secondary_prop_kind=(sp.secondary_prop_kind or "").strip(),
                unit_large=(sp.unit_large or "kg").strip(),
                unit_small=(sp.unit_small or "g").strip(),
                conversion_factor=factor,
                conversion_direction=(sp.conversion_direction or "").strip(),
                examples=cleaned_examples,
                visual_instructions=(sp.visual_instructions or "").strip(),
            )

        cleaned_activity: ConceptActivitySpec | None = None
        if concept.interactive_activity is not None:
            act = concept.interactive_activity
            act_langs: dict[str, LocalizedActivityText] = {}
            for lang in SUPPORTED_LANGUAGES:
                loc = getattr(act.translations, lang)
                prompt_txt = loc.prompt.strip()
                feedback_txt = loc.success_feedback.strip()
                if not prompt_txt or not feedback_txt:
                    raise ValueError(
                        f"Concept {idx} interactive_activity missing text for '{lang}'."
                    )
                act_langs[lang] = LocalizedActivityText(
                    prompt=prompt_txt,
                    success_feedback=feedback_txt,
                )
            cleaned_activity = ConceptActivitySpec(
                activity_type=(act.activity_type or "tap_to_count").strip(),
                target_count=max(0, act.target_count),
                translations=ActivityTranslations(
                    en=act_langs["en"],
                    hi=act_langs["hi"],
                    gu=act_langs["gu"],
                ),
            )

        cleaned_qa: list[ConceptQAItem] = []
        for q_idx, qa in enumerate(concept.qa_items):
            qa_langs: dict[str, LocalizedQAText] = {}
            for lang in SUPPORTED_LANGUAGES:
                q_loc = getattr(qa.translations, lang)
                question = q_loc.question.strip()
                answer = q_loc.answer.strip()
                explanation = q_loc.explanation.strip()
                options = [o.strip() for o in q_loc.options if o.strip()]
                if not question or not answer or not explanation:
                    raise ValueError(
                        f"Concept {idx} QA item {q_idx} incomplete for '{lang}'."
                    )
                qa_langs[lang] = LocalizedQAText(
                    question=question,
                    options=options or [answer],
                    answer=answer,
                    explanation=explanation,
                )
            cleaned_qa.append(
                ConceptQAItem(
                    translations=QATranslations(
                        en=qa_langs["en"],
                        hi=qa_langs["hi"],
                        gu=qa_langs["gu"],
                    )
                )
            )

        cleaned_beats: MicroBeatTranslations | None = None
        if concept.micro_beats is not None:
            scene_kind_hint = (
                cleaned_anim.archetype if cleaned_anim else "general_concept"
            )
            beat_langs: dict[str, LocalizedMicroBeats] = {}
            for lang in SUPPORTED_LANGUAGES:
                mb = getattr(concept.micro_beats, lang)
                plan = build_dynamic_micro_narration_plan(
                    concept_id=f"concept-{idx}",
                    language=lang,
                    scene_kind=scene_kind_hint,
                    micro_beats_for_lang={
                        "beat1_intro": mb.beat1_intro.strip(),
                        "beat2_action": mb.beat2_action.strip(),
                        "beat3_count": mb.beat3_count.strip(),
                        "beat4_equation": mb.beat4_equation.strip(),
                        "beat5_celebrate": mb.beat5_celebrate.strip(),
                    },
                )
                fitted = [b.text for b in plan.beats]
                while len(fitted) < 5:
                    fitted.append(fitted[-1] if fitted else cleaned_per_lang[lang].title)
                beat_langs[lang] = LocalizedMicroBeats(
                    beat1_intro=fitted[0],
                    beat2_action=fitted[1],
                    beat3_count=fitted[2],
                    beat4_equation=fitted[3],
                    beat5_celebrate=fitted[4],
                )
            cleaned_beats = MicroBeatTranslations(
                en=beat_langs["en"],
                hi=beat_langs["hi"],
                gu=beat_langs["gu"],
            )

        cleaned_concepts.append(
            GeminiConceptItem(
                canonical_title_en=canonical_title_en,
                suggested_characters=[
                    item.strip() for item in concept.suggested_characters if item.strip()
                ],
                suggested_scenes=[
                    item.strip() for item in concept.suggested_scenes if item.strip()
                ],
                translations=ConceptTranslations(
                    en=cleaned_per_lang["en"],
                    hi=cleaned_per_lang["hi"],
                    gu=cleaned_per_lang["gu"],
                ),
                animation_spec=cleaned_anim,
                interactive_activity=cleaned_activity,
                qa_items=cleaned_qa,
                micro_beats=cleaned_beats,
            )
        )

    return (
        LessonTranslations(
            en=cleaned_lesson["en"],
            hi=cleaned_lesson["hi"],
            gu=cleaned_lesson["gu"],
        ),
        cleaned_concepts,
    )


def _cached_concept_to_response_item(c: CachedConceptRecord) -> ConceptItem:
    """Convert a CachedConceptRecord into an API ConceptItem."""
    return ConceptItem(
        concept_id=c.concept_id,
        canonical_title_en=c.canonical_title_en or c.title,
        title=c.translations["en"].title,
        explanation=c.translations["en"].explanation,
        real_life_example=c.translations["en"].real_life_example,
        story_narration=c.translations["en"].story_narration,
        suggested_characters=c.suggested_characters,
        suggested_scenes=c.suggested_scenes,
        video_url=c.video_url,
        video_source=c.video_source,
        video_status=c.video_status,
        translations=_to_concept_translations_model(c.translations),
        animation_spec=(
            ConceptAnimationSpec.model_validate(c.animation_spec)
            if c.animation_spec
            else None
        ),
        interactive_activity=(
            ConceptActivitySpec.model_validate(c.interactive_activity)
            if c.interactive_activity
            else None
        ),
        qa_items=[ConceptQAItem.model_validate(q) for q in c.qa_items],
        micro_beats=(
            MicroBeatTranslations.model_validate(c.micro_beats)
            if c.micro_beats
            else None
        ),
    )


def _gemini_concept_to_response_item(c: GeminiConceptItem) -> ConceptItem:
    """Convert a validated GeminiConceptItem into an API ConceptItem."""
    return ConceptItem(
        canonical_title_en=c.canonical_title_en,
        title=c.translations.en.title,
        explanation=c.translations.en.explanation,
        real_life_example=c.translations.en.real_life_example,
        story_narration=c.translations.en.story_narration,
        suggested_characters=c.suggested_characters,
        suggested_scenes=c.suggested_scenes,
        video_url=resolve_static_video_url(c.canonical_title_en),
        translations=c.translations,
        animation_spec=c.animation_spec,
        interactive_activity=c.interactive_activity,
        qa_items=list(c.qa_items),
        micro_beats=c.micro_beats,
    )


def _to_cached_concept_input(c: GeminiConceptItem) -> CachedConceptRecord:
    """Convert a validated GeminiConceptItem into a persistence input record."""
    return CachedConceptRecord(
        title=c.canonical_title_en,
        canonical_title_en=c.canonical_title_en,
        explanation=c.translations.en.explanation,
        real_life_example=c.translations.en.real_life_example,
        story_narration=c.translations.en.story_narration,
        suggested_characters=c.suggested_characters,
        suggested_scenes=c.suggested_scenes,
        translations={
            lang: LocalizedConceptFields(
                title=getattr(c.translations, lang).title,
                explanation=getattr(c.translations, lang).explanation,
                real_life_example=getattr(c.translations, lang).real_life_example,
                story_narration=getattr(c.translations, lang).story_narration,
            )
            for lang in SUPPORTED_LANGUAGES
        },
        animation_spec=(
            c.animation_spec.model_dump() if c.animation_spec is not None else None
        ),
        interactive_activity=(
            c.interactive_activity.model_dump()
            if c.interactive_activity is not None
            else None
        ),
        qa_items=[q.model_dump() for q in c.qa_items],
        micro_beats=(
            c.micro_beats.model_dump() if c.micro_beats is not None else None
        ),
    )


def _build_cached_response(
    clean_id: str,
    cached: CachedLessonRecord,
) -> ImageAnalyzeResponse:
    """Convert a CachedLessonRecord into an API ImageAnalyzeResponse."""
    lesson_tr = _to_lesson_translations_model(cached.translations)
    return ImageAnalyzeResponse(
        success=True,
        image_id=clean_id,
        readable=True,
        message=cached.message,
        subject_name=lesson_tr.en.subject_name,
        chapter_or_topic=lesson_tr.en.chapter_or_topic,
        chapter_overview=lesson_tr.en.chapter_overview,
        translations=lesson_tr,
        concepts=[_cached_concept_to_response_item(c) for c in cached.concepts],
    )


async def _wait_for_external_analysis(
    clean_id: str,
    prompt_version: str,
) -> ImageAnalyzeResponse:
    """Poll SQLite when another worker/process holds the processing lease."""
    deadline = time.monotonic() + GEMINI_WAIT_TIMEOUT_SEC
    while time.monotonic() < deadline:
        cached = get_cached_lesson(clean_id, prompt_version)
        if cached is not None:
            logger.info(
                "[CACHE HIT] Serving lesson from SQLite after wait (image_id=%s, prompt_version=%s, lesson_id=%s, concepts=%d)",
                clean_id,
                prompt_version,
                cached.id,
                len(cached.concepts),
            )
            return _build_cached_response(clean_id, cached)

        job = get_analysis_job(clean_id, prompt_version)
        if job is None or job.status == "failed":
            detail = (
                job.error_detail
                if job is not None and job.error_detail
                else "Guru couldn't finish reading that page. Please try again!"
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=detail,
            )

        await asyncio.sleep(EXTERNAL_POLL_INTERVAL_SEC)

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Guru is still reading that page! Please wait a moment and try again.",
    )


def build_cached_response(
    clean_id: str,
    cached: CachedLessonRecord,
) -> ImageAnalyzeResponse:
    """Convert a CachedLessonRecord into an API ImageAnalyzeResponse."""
    return _build_cached_response(clean_id, cached)


async def analyze_stored_image(image_id: str) -> ImageAnalyzeResponse:
    """Return a cached lesson if available, otherwise analyze once per image via Gemini."""
    clean_id = image_id.strip().lower()
    prompt_version = settings.prompt_version
    image_bytes, mime_type = resolve_uploaded_image(clean_id)

    cached = get_cached_lesson(clean_id, prompt_version)
    if cached is not None:
        logger.info(
            "[CACHE HIT] Serving lesson from SQLite (image_id=%s, prompt_version=%s, lesson_id=%s, concepts=%d)",
            clean_id,
            prompt_version,
            cached.id,
            len(cached.concepts),
        )
        return _build_cached_response(clean_id, cached)

    if is_chapter3_image(clean_id):
        local_lesson = ensure_local_chapter3_lesson()
        logger.info(
            "[LOCAL DATASET HIT] Serving Chapter 3 Addition from permanent local store without calling Gemini "
            "(image_id=%s, lesson_id=%s, concepts=%d)",
            clean_id,
            local_lesson.id,
            len(local_lesson.concepts),
        )
        return _build_cached_response(local_lesson.image_id, local_lesson)

    inflight_map = _get_inflight_map()
    key = (clean_id, prompt_version)
    existing_inflight = inflight_map.get(key)
    if existing_inflight is not None:
        logger.info(
            "[CACHE WAIT] Analysis already in progress; waiting for existing result (image_id=%s, prompt_version=%s)",
            clean_id,
            prompt_version,
        )
        try:
            await asyncio.wait_for(
                existing_inflight.event.wait(),
                timeout=GEMINI_WAIT_TIMEOUT_SEC + 5.0,
            )
        except TimeoutError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Guru is still reading that page! Please wait a moment and try again.",
            ) from exc

        cached_after_wait = get_cached_lesson(clean_id, prompt_version)
        if cached_after_wait is not None:
            logger.info(
                "[CACHE HIT] Serving lesson from SQLite (image_id=%s, prompt_version=%s, lesson_id=%s, concepts=%d)",
                clean_id,
                prompt_version,
                cached_after_wait.id,
                len(cached_after_wait.concepts),
            )
            return _build_cached_response(clean_id, cached_after_wait)

        if existing_inflight.result is not None:
            return existing_inflight.result
        if existing_inflight.error is not None:
            raise existing_inflight.error
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Guru couldn't finish reading that page. Please try again!",
        )

    inflight = _InflightAnalysis()
    inflight_map[key] = inflight

    try:
        # Re-check cache after claiming the in-process slot.
        cached = get_cached_lesson(clean_id, prompt_version)
        if cached is not None:
            logger.info(
                "[CACHE HIT] Serving lesson from SQLite (image_id=%s, prompt_version=%s, lesson_id=%s, concepts=%d)",
                clean_id,
                prompt_version,
                cached.id,
                len(cached.concepts),
            )
            response = _build_cached_response(clean_id, cached)
            inflight.result = response
            return response

        acquired, existing_job = try_acquire_analysis_job(
            clean_id,
            prompt_version,
            lease_seconds=ANALYSIS_LEASE_SEC,
        )
        if not acquired:
            if existing_job is not None and existing_job.status == "failed":
                logger.info(
                    "[RETRY COOLDOWN] Skipping Gemini call during cooldown (image_id=%s, prompt_version=%s, failure_count=%d, retry_after=%s)",
                    clean_id,
                    prompt_version,
                    existing_job.failure_count,
                    existing_job.retry_after,
                )
                detail = (
                    existing_job.error_detail
                    or "Guru is taking a short break before trying again. Please wait a few seconds!"
                )
                http_status = (
                    status.HTTP_429_TOO_MANY_REQUESTS
                    if any(w in detail.lower() for w in ("resting", "quota", "limit"))
                    else status.HTTP_503_SERVICE_UNAVAILABLE
                )
                cooldown_exc = HTTPException(status_code=http_status, detail=detail)
                inflight.error = cooldown_exc
                raise cooldown_exc

            logger.info(
                "[CACHE WAIT] Active SQLite processing lock found; waiting (image_id=%s, prompt_version=%s)",
                clean_id,
                prompt_version,
            )
            try:
                response = await _wait_for_external_analysis(clean_id, prompt_version)
                inflight.result = response
                return response
            except HTTPException as exc:
                inflight.error = exc
                raise

        logger.info(
            "[CACHE MISS] No cached lesson in SQLite (image_id=%s, prompt_version=%s)",
            clean_id,
            prompt_version,
        )

        api_key = settings.gemini_api_key.strip()
        if not api_key:
            missing_exc = HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Guru's helper brain is not configured yet. Please check the backend settings.",
            )
            mark_analysis_job_failed(
                clean_id,
                prompt_version,
                error_detail=str(missing_exc.detail),
            )
            inflight.error = missing_exc
            raise missing_exc

        try:
            analysis, used_model = await _execute_gemini_with_retries(
                clean_id,
                prompt_version,
                api_key,
                image_bytes,
                mime_type,
            )
        except HTTPException as exc:
            inflight.error = exc
            raise

        if not analysis.readable or not analysis.concepts:
            retake_reason = (analysis.unreadable_reason or "").strip()
            if not retake_reason:
                retake_reason = (
                    "This picture is a bit blurry or hard to read. "
                    "Please retake a clear, bright picture of the page!"
                )
            mark_analysis_job_failed(clean_id, prompt_version, error_detail=None)
            unreadable_response = ImageAnalyzeResponse(
                success=True,
                image_id=clean_id,
                readable=False,
                message=retake_reason,
                subject_name=analysis.subject_name or "Book Page",
                chapter_or_topic=analysis.chapter_or_topic or "Let's Try Another Picture",
                chapter_overview=analysis.chapter_overview or retake_reason,
                translations=None,
                concepts=[],
            )
            inflight.result = unreadable_response
            return unreadable_response

        try:
            lesson_translations_model, validated_concepts = _validate_multilingual_analysis(
                analysis
            )
        except ValueError as exc:
            logger.warning(
                "[CACHE SKIP] Incomplete or invalid multilingual analysis; refusing to cache "
                "(image_id=%s, prompt_version=%s, reason=%s)",
                clean_id,
                prompt_version,
                exc,
            )
            detail = (
                "Guru couldn't prepare all three languages cleanly for this page. "
                "Please try again!"
            )
            mark_analysis_job_failed(
                clean_id,
                prompt_version,
                error_detail=detail,
            )
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=detail,
            ) from exc

        success_message = "Guru read your book! Let's learn together!"
        subject_name = lesson_translations_model.en.subject_name
        chapter_or_topic = lesson_translations_model.en.chapter_or_topic
        chapter_overview = lesson_translations_model.en.chapter_overview
        lesson_translations_db = {
            lang: LocalizedLessonFields(
                subject_name=getattr(lesson_translations_model, lang).subject_name,
                chapter_or_topic=getattr(lesson_translations_model, lang).chapter_or_topic,
                chapter_overview=getattr(lesson_translations_model, lang).chapter_overview,
            )
            for lang in SUPPORTED_LANGUAGES
        }

        response_concepts: list[ConceptItem]
        if get_image_by_id(clean_id) is not None:
            cached_concept_inputs = [
                _to_cached_concept_input(c) for c in validated_concepts
            ]
            saved_lesson = save_lesson_with_concepts(
                image_id=clean_id,
                subject_name=subject_name,
                chapter_or_topic=chapter_or_topic,
                chapter_overview=chapter_overview,
                message=success_message,
                model_used=used_model,
                prompt_version=prompt_version,
                lesson_translations=lesson_translations_db,
                concepts=cached_concept_inputs,
            )
            mark_analysis_job_completed(clean_id, prompt_version)
            if saved_lesson is not None:
                logger.info(
                    "[CACHE SAVED] Persisted multilingual lesson to SQLite "
                    "(image_id=%s, prompt_version=%s, lesson_id=%s, model=%s, concepts=%d, languages=en,hi,gu)",
                    clean_id,
                    prompt_version,
                    saved_lesson.id,
                    used_model,
                    len(saved_lesson.concepts),
                )
                response_concepts = [
                    _cached_concept_to_response_item(c) for c in saved_lesson.concepts
                ]
            else:
                response_concepts = [
                    _gemini_concept_to_response_item(c) for c in validated_concepts
                ]
        else:
            mark_analysis_job_completed(clean_id, prompt_version)
            response_concepts = [
                _gemini_concept_to_response_item(c) for c in validated_concepts
            ]

        final_response = ImageAnalyzeResponse(
            success=True,
            image_id=clean_id,
            readable=True,
            message=success_message,
            subject_name=subject_name,
            chapter_or_topic=chapter_or_topic,
            chapter_overview=chapter_overview,
            translations=lesson_translations_model,
            concepts=response_concepts,
        )
        inflight.result = final_response
        return final_response
    finally:
        if inflight.result is None and inflight.error is None:
            # Ensure cancelled tasks never leave an image stuck in 'processing'.
            mark_analysis_job_failed(
                clean_id,
                prompt_version,
                error_detail="Analysis did not finish. Please try again!",
            )
        inflight_map.pop(key, None)
        inflight.event.set()


def _cached_chapter_to_response(
    cached: CachedChapterRecord,
    *,
    from_cache: bool,
) -> ChapterAnalyzeResponse:
    """Serialize a CachedChapterRecord into ChapterAnalyzeResponse."""
    lesson_tr = _to_lesson_translations_model(cached.lesson.translations)
    return ChapterAnalyzeResponse(
        success=True,
        chapter_id=cached.id,
        chapter_hash=cached.chapter_hash,
        cached=from_cache,
        is_builtin=cached.is_builtin,
        readable=True,
        message=cached.lesson.message,
        subject_name=lesson_tr.en.subject_name,
        chapter_or_topic=lesson_tr.en.chapter_or_topic,
        chapter_overview=lesson_tr.en.chapter_overview,
        translations=lesson_tr,
        pages=[
            ChapterPageResponse(
                page_order=p.page_order,
                image_id=p.image_id,
                filename=p.original_filename,
                image_url=f"/api/images/file/{p.image_id}",
            )
            for p in cached.pages
        ],
        concepts=[_cached_concept_to_response_item(c) for c in cached.lesson.concepts],
    )


def get_chapters_catalog() -> ChapterListResponse:
    """List all saved chapters including permanent Chapter 3 without calling Gemini."""
    ensure_local_chapter3_lesson()
    rows: list[ChapterSummaryRecord] = list_chapters()
    return ChapterListResponse(
        success=True,
        chapters=[
            ChapterSummaryResponseItem(
                chapter_id=r.id,
                lesson_id=r.lesson_id,
                is_builtin=r.is_builtin,
                subject_name=r.subject_name,
                chapter_or_topic=r.chapter_or_topic,
                chapter_overview=r.chapter_overview,
                translations=_to_lesson_translations_model(r.translations),
                concept_count=r.concept_count,
                page_count=r.page_count,
                primary_image_id=r.primary_image_id,
                primary_image_url=f"/api/images/file/{r.primary_image_id}",
                created_at=r.created_at,
                last_opened_at=r.last_opened_at,
            )
            for r in rows
        ],
    )


def get_chapter_by_id(chapter_id: str) -> ChapterAnalyzeResponse:
    """Load one previously saved chapter by ID without calling Gemini."""
    clean_id = (chapter_id or "").strip()
    if not CHAPTER_ID_PATTERN.fullmatch(clean_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid chapter ID.",
        )

    if clean_id == CHAPTER3_CHAPTER_ID:
        ensure_local_chapter3_lesson()

    cached = get_cached_chapter_by_id(clean_id, touch_opened=True)
    if cached is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="We couldn't find that chapter anymore.",
        )
    return _cached_chapter_to_response(cached, from_cache=True)


async def _wait_for_external_chapter_analysis(
    chapter_hash: str,
    job_key: str,
    prompt_version: str,
) -> ChapterAnalyzeResponse:
    """Poll SQLite while another request/worker analyzes the same chapter bundle."""
    deadline = time.monotonic() + GEMINI_WAIT_TIMEOUT_SEC
    while time.monotonic() < deadline:
        cached = get_cached_chapter_by_hash(chapter_hash, prompt_version)
        if cached is not None:
            return _cached_chapter_to_response(cached, from_cache=True)

        job = get_analysis_job(job_key, prompt_version)
        if job is None or job.status == "failed":
            detail = (
                job.error_detail
                if job is not None and job.error_detail
                else "Guru couldn't finish reading these pages. Please try again!"
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=detail,
            )
        await asyncio.sleep(EXTERNAL_POLL_INTERVAL_SEC)

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Guru is still reading those pages! Please wait a moment and try again.",
    )


async def analyze_chapter_pages(image_ids: list[str]) -> ChapterAnalyzeResponse:
    """Analyze 1..N ordered textbook pages for a chapter, caching permanently by SHA-256."""
    clean_ids = [raw.strip().lower() for raw in image_ids if raw.strip()]
    if not clean_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload at least one textbook page image.",
        )

    prompt_version = settings.prompt_version
    resolved_pages: list[tuple[bytes, str]] = []
    page_shas: list[str] = []
    ordered_db_image_ids: list[str] = []
    for cid in clean_ids:
        data, mime_type, record, _path = resolve_uploaded_image_file(cid)
        resolved_pages.append((data, mime_type))
        page_shas.append(record.sha256 if record is not None else hashlib.sha256(data).hexdigest())
        ordered_db_image_ids.append(record.id if record is not None else cid)

    if len(clean_ids) == 1 and is_chapter3_image(clean_ids[0]):
        ensure_local_chapter3_lesson()
        ch3 = get_cached_chapter_by_id(CHAPTER3_CHAPTER_ID)
        if ch3 is not None:
            logger.info(
                "[LOCAL DATASET HIT] Serving Chapter 3 chapter bundle without calling Gemini (chapter_id=%s)",
                ch3.id,
            )
            return _cached_chapter_to_response(ch3, from_cache=True)

    chapter_hash = hashlib.sha256("|".join(page_shas).encode("utf-8")).hexdigest()
    cached = get_cached_chapter_by_hash(chapter_hash, prompt_version)
    if cached is not None:
        logger.info(
            "[CHAPTER CACHE HIT] Serving chapter from SQLite (chapter_id=%s, pages=%d, concepts=%d)",
            cached.id,
            len(cached.pages),
            len(cached.lesson.concepts),
        )
        return _cached_chapter_to_response(cached, from_cache=True)

    job_key = f"chapter:{chapter_hash}"
    inflight_map = _get_inflight_map()
    key = (job_key, prompt_version)
    existing_inflight = inflight_map.get(key)
    if existing_inflight is not None:
        try:
            await asyncio.wait_for(
                existing_inflight.event.wait(),
                timeout=GEMINI_WAIT_TIMEOUT_SEC + 5.0,
            )
        except TimeoutError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Guru is still reading those pages! Please wait a moment and try again.",
            ) from exc

        cached_after = get_cached_chapter_by_hash(chapter_hash, prompt_version)
        if cached_after is not None:
            return _cached_chapter_to_response(cached_after, from_cache=True)
        if isinstance(existing_inflight.result, ChapterAnalyzeResponse):
            return existing_inflight.result
        if existing_inflight.error is not None:
            raise existing_inflight.error
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Guru couldn't finish reading those pages. Please try again!",
        )

    inflight = _InflightAnalysis()
    inflight_map[key] = inflight

    try:
        cached = get_cached_chapter_by_hash(chapter_hash, prompt_version)
        if cached is not None:
            response = _cached_chapter_to_response(cached, from_cache=True)
            inflight.result = response
            return response

        acquired, existing_job = try_acquire_analysis_job(
            job_key,
            prompt_version,
            lease_seconds=ANALYSIS_LEASE_SEC,
        )
        if not acquired:
            if existing_job is not None and existing_job.status == "failed":
                detail = (
                    existing_job.error_detail
                    or "Guru is taking a short break before trying again. Please wait a few seconds!"
                )
                http_status = (
                    status.HTTP_429_TOO_MANY_REQUESTS
                    if any(w in detail.lower() for w in ("resting", "quota", "limit"))
                    else status.HTTP_503_SERVICE_UNAVAILABLE
                )
                cooldown_exc = HTTPException(status_code=http_status, detail=detail)
                inflight.error = cooldown_exc
                raise cooldown_exc
            try:
                response = await _wait_for_external_chapter_analysis(
                    chapter_hash, job_key, prompt_version
                )
                inflight.result = response
                return response
            except HTTPException as exc:
                inflight.error = exc
                raise

        api_key = settings.gemini_api_key.strip()
        if not api_key:
            missing_exc = HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Guru's helper brain is not configured yet. Please check the backend settings.",
            )
            mark_analysis_job_failed(job_key, prompt_version, error_detail=str(missing_exc.detail))
            inflight.error = missing_exc
            raise missing_exc

        try:
            analysis, used_model = await _execute_gemini_job_with_retries(
                job_key,
                prompt_version,
                api_key,
                lambda key, model: _run_gemini_chapter_analysis(key, model, resolved_pages),
            )
        except HTTPException as exc:
            inflight.error = exc
            raise

        if not analysis.readable or not analysis.concepts:
            retake_reason = (analysis.unreadable_reason or "").strip() or (
                "These pictures are a bit blurry or hard to read. "
                "Please retake clear, bright pictures of the pages!"
            )
            mark_analysis_job_failed(job_key, prompt_version, error_detail=None)
            unreadable = ChapterAnalyzeResponse(
                success=True,
                chapter_id=None,
                chapter_hash=chapter_hash,
                cached=False,
                is_builtin=False,
                readable=False,
                message=retake_reason,
                subject_name=analysis.subject_name or "Book Pages",
                chapter_or_topic=analysis.chapter_or_topic or "Let's Try Again",
                chapter_overview=analysis.chapter_overview or retake_reason,
                translations=None,
                pages=[
                    ChapterPageResponse(
                        page_order=idx,
                        image_id=cid,
                        filename=f"page-{idx + 1}",
                        image_url=f"/api/images/file/{cid}",
                    )
                    for idx, cid in enumerate(ordered_db_image_ids)
                ],
                concepts=[],
            )
            inflight.result = unreadable
            return unreadable

        try:
            lesson_translations_model, validated_concepts = _validate_multilingual_analysis(
                analysis
            )
        except ValueError as exc:
            logger.warning(
                "[CHAPTER CACHE SKIP] Incomplete or invalid multilingual chapter analysis; refusing to cache "
                "(chapter_hash=%s, prompt_version=%s, reason=%s)",
                chapter_hash,
                prompt_version,
                exc,
            )
            detail = (
                "Guru couldn't prepare all three languages cleanly for this chapter. "
                "Please try again!"
            )
            mark_analysis_job_failed(job_key, prompt_version, error_detail=detail)
            bad_exc = HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=detail)
            inflight.error = bad_exc
            raise bad_exc from exc

        lesson_translations_db = {
            lang: LocalizedLessonFields(
                subject_name=getattr(lesson_translations_model, lang).subject_name,
                chapter_or_topic=getattr(lesson_translations_model, lang).chapter_or_topic,
                chapter_overview=getattr(lesson_translations_model, lang).chapter_overview,
            )
            for lang in SUPPORTED_LANGUAGES
        }
        cached_concept_inputs = [_to_cached_concept_input(c) for c in validated_concepts]
        saved_chapter = save_chapter_bundle(
            chapter_hash=chapter_hash,
            page_image_ids=ordered_db_image_ids,
            subject_name=lesson_translations_model.en.subject_name,
            chapter_or_topic=lesson_translations_model.en.chapter_or_topic,
            chapter_overview=lesson_translations_model.en.chapter_overview,
            message="Guru read your book! Let's learn together!",
            model_used=used_model,
            prompt_version=prompt_version,
            lesson_translations=lesson_translations_db,
            concepts=cached_concept_inputs,
        )
        mark_analysis_job_completed(job_key, prompt_version)
        if saved_chapter is None:
            fail_exc = HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Guru couldn't save that chapter right now. Please try again!",
            )
            inflight.error = fail_exc
            raise fail_exc

        logger.info(
            "[CHAPTER SAVED] Persisted chapter bundle to SQLite "
            "(chapter_id=%s, pages=%d, concepts=%d, model=%s)",
            saved_chapter.id,
            len(saved_chapter.pages),
            len(saved_chapter.lesson.concepts),
            used_model,
        )
        final_resp = _cached_chapter_to_response(saved_chapter, from_cache=False)
        inflight.result = final_resp
        return final_resp
    finally:
        if inflight.result is None and inflight.error is None:
            mark_analysis_job_failed(
                job_key,
                prompt_version,
                error_detail="Analysis did not finish. Please try again!",
            )
        inflight_map.pop(key, None)
        inflight.event.set()
