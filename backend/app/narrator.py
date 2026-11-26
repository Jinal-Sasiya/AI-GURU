"""Lazy Gemini Text-to-Speech narration helpers with PCM->WAV conversion and SQLite caching."""

from __future__ import annotations

import asyncio
import hashlib
import io
import logging
import os
import re
import time
import uuid
import wave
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
    SUPPORTED_AUDIO_SECTIONS,
    SUPPORTED_LANGUAGES,
    ConceptAudioRecord,
    LocalizedConceptFields,
    delete_concept_audio_by_id,
    get_concept_audio,
    get_concept_audio_by_id,
    get_concept_localized_text,
    save_concept_audio,
    touch_audio_access,
)

CONCEPT_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
AUDIO_ID_PATTERN = re.compile(r"^[a-f0-9]{32}$")
PCM_RATE_PATTERN = re.compile(r"(?:^|;)\s*rate=(\d+)", re.IGNORECASE)
PCM_CHANNELS_PATTERN = re.compile(r"(?:^|;)\s*channels=(\d+)", re.IGNORECASE)

DEFAULT_PCM_SAMPLE_RATE = 24_000
DEFAULT_PCM_CHANNELS = 1
PCM_SAMPLE_WIDTH_BYTES = 2  # 16-bit signed little-endian

logger = logging.getLogger("ai_guru")


class NarrationSpeakRequest(BaseModel):
    """Request body for generating or retrieving spoken concept narration."""

    concept_id: str = Field(..., min_length=1)
    language_code: str = Field(..., min_length=2, max_length=8)
    section: str = Field(..., min_length=1, max_length=32)


class NarrationSpeakResponse(BaseModel):
    """Audio URL and cache status returned to callers."""

    success: bool
    audio_id: str
    concept_id: str
    language_code: str
    section: str
    audio_url: str
    mime_type: str
    cached: bool
    voice_name: str
    model_used: str


@dataclass
class _InFlightAudio:
    """In-process single-flight coordinator for concurrent identical TTS requests."""

    event: asyncio.Event = field(default_factory=asyncio.Event)
    result: NarrationSpeakResponse | None = None
    error: BaseException | None = None


_LoopKey = tuple[str, str, str, str, str, str]
_INFLIGHT_BY_LOOP: WeakKeyDictionary[
    asyncio.AbstractEventLoop, dict[_LoopKey, _InFlightAudio]
] = WeakKeyDictionary()
_TTS_QUOTA_COOLDOWN_UNTIL: dict[str, float] = {}


def _get_inflight_map() -> dict[_LoopKey, _InFlightAudio]:
    loop = asyncio.get_running_loop()
    inflight_map = _INFLIGHT_BY_LOOP.get(loop)
    if inflight_map is None:
        inflight_map = {}
        _INFLIGHT_BY_LOOP[loop] = inflight_map
    return inflight_map


def validate_concept_id(concept_id: str) -> str:
    """Validate concept_id characters strictly to block traversal and empty IDs."""
    clean = (concept_id or "").strip()
    if not CONCEPT_ID_PATTERN.fullmatch(clean):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid concept ID.",
        )
    return clean


def validate_language_code(language_code: str) -> str:
    """Validate language_code against supported AI Guru languages."""
    clean = (language_code or "").strip().lower()
    if clean not in SUPPORTED_LANGUAGES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported language code. Choose en, hi, or gu.",
        )
    return clean


def validate_section(section: str) -> str:
    """Validate narration section against supported concept sections."""
    clean = (section or "").strip().lower()
    if clean not in SUPPORTED_AUDIO_SECTIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid narration section.",
        )
    return clean


def validate_audio_id(audio_id: str) -> str:
    """Validate audio_id as lowercase 32-char hex."""
    clean = (audio_id or "").strip().lower()
    if not AUDIO_ID_PATTERN.fullmatch(clean):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid audio ID.",
        )
    return clean


def build_narration_text(fields: LocalizedConceptFields, section: str) -> str:
    """Assemble spoken text for the requested section from localized concept fields."""
    if section == "title":
        text = fields.title.strip()
    elif section == "explanation":
        text = fields.explanation.strip()
    elif section == "example":
        text = fields.real_life_example.strip()
    elif section == "story":
        text = fields.story_narration.strip()
    elif section == "full":
        parts = [
            fields.title.strip(),
            fields.explanation.strip(),
            fields.real_life_example.strip(),
            fields.story_narration.strip(),
        ]
        text = "\n\n".join(part for part in parts if part)
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid narration section.",
        )

    if not text:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No narration text is available for that section.",
        )
    return text


def convert_pcm_to_wav(
    raw_audio: bytes,
    mime_type: str | None = None,
) -> tuple[bytes, str]:
    """Convert raw Gemini PCM audio bytes into a browser-compatible WAV file."""
    if not raw_audio:
        raise ValueError("Gemini TTS returned an empty audio payload.")

    # Return intact WAV bytes directly if already wrapped in a RIFF/WAVE container.
    if len(raw_audio) > 44 and raw_audio[:4] == b"RIFF" and raw_audio[8:12] == b"WAVE":
        return raw_audio, "audio/wav"

    normalized_mime = (mime_type or "audio/L16;codec=pcm;rate=24000").strip().lower()
    sample_rate = DEFAULT_PCM_SAMPLE_RATE
    channels = DEFAULT_PCM_CHANNELS

    rate_match = PCM_RATE_PATTERN.search(normalized_mime)
    if rate_match:
        parsed_rate = int(rate_match.group(1))
        if 8_000 <= parsed_rate <= 96_000:
            sample_rate = parsed_rate

    ch_match = PCM_CHANNELS_PATTERN.search(normalized_mime)
    if ch_match:
        parsed_channels = int(ch_match.group(1))
        if 1 <= parsed_channels <= 2:
            channels = parsed_channels

    frame_size = channels * PCM_SAMPLE_WIDTH_BYTES
    usable_len = len(raw_audio) - (len(raw_audio) % frame_size)
    if usable_len <= 0:
        raise ValueError("Gemini TTS returned incomplete PCM audio bytes.")
    pcm_frames = raw_audio[:usable_len]

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_out:
        wav_out.setnchannels(channels)
        wav_out.setsampwidth(PCM_SAMPLE_WIDTH_BYTES)
        wav_out.setframerate(sample_rate)
        wav_out.writeframes(pcm_frames)

    return buf.getvalue(), "audio/wav"


def _resolve_audio_path_safely(rel_path: str) -> Path:
    """Resolve rel_path strictly inside settings.audio_storage_path."""
    storage_root = settings.audio_storage_path.resolve()
    candidate = (storage_root / rel_path).resolve()
    candidate.relative_to(storage_root)
    return candidate


def _is_cached_audio_file_valid(record: ConceptAudioRecord) -> bool:
    """Verify the cached WAV file exists inside audio storage and is playable."""
    try:
        candidate = _resolve_audio_path_safely(record.audio_rel_path)
    except ValueError:
        return False

    if not candidate.is_file():
        return False

    try:
        data = candidate.read_bytes()
    except OSError:
        return False

    if len(data) <= 44:
        return False
    return data[:4] == b"RIFF" and data[8:12] == b"WAVE"


def _write_audio_bytes_atomically(target_path: Path, data: bytes) -> None:
    """Write WAV bytes atomically using a temporary file and os.replace."""
    target_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target_path.with_name(
        f".{target_path.name}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
    )
    try:
        tmp_path.write_bytes(data)
        os.replace(tmp_path, target_path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def _run_gemini_tts(
    api_key: str,
    model_name: str,
    voice_name: str,
    language_code: str,
    text: str,
) -> tuple[bytes, str | None, str]:
    """Perform a single Gemini TTS request and return (raw_audio_bytes, mime_type, model_used)."""
    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(
            api_version="v1beta",
            timeout=settings.gemini_tts_timeout_ms,
        ),
    )

    language_label = {
        "en": "English",
        "hi": "Hindi",
        "gu": "Gujarati",
    }[language_code]
    spoken_prompt = (
        f"Speak this kindergarten lesson text clearly, warmly, and gently in {language_label} "
        f"for a 5-year-old child. Read only the exact text provided without adding extra words:\n\n{text}"
    )

    config = types.GenerateContentConfig(
        response_modalities=["AUDIO"],
        speech_config=types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(
                    voice_name=voice_name,
                )
            )
        ),
        http_options=types.HttpOptions(
            api_version="v1beta",
            timeout=settings.gemini_tts_timeout_ms,
        ),
    )

    response = client.models.generate_content(
        model=model_name,
        contents=spoken_prompt,
        config=config,
    )

    candidates = getattr(response, "candidates", None) or []
    for candidate in candidates:
        content = getattr(candidate, "content", None)
        parts = getattr(content, "parts", None) or []
        for part in parts:
            inline_data = getattr(part, "inline_data", None)
            if inline_data is not None and getattr(inline_data, "data", None):
                return (
                    bytes(inline_data.data),
                    getattr(inline_data, "mime_type", None),
                    model_name,
                )

    raise ValueError("Gemini TTS response did not include audio inline_data.")


def _classify_tts_exception(
    exc: Exception,
    api_key: str,
) -> tuple[str, bool, int, str]:
    """Return (category, retryable, http_status, user_friendly_detail)."""
    err_name = type(exc).__name__
    err_text = str(exc).replace(api_key, "[REDACTED]")
    lower_text = err_text.lower()

    if (
        isinstance(exc, (TimeoutError, httpx.TimeoutException))
        or "timeout" in err_name.lower()
        or "timeout" in lower_text
    ):
        return (
            "timeout",
            True,
            status.HTTP_504_GATEWAY_TIMEOUT,
            "Guru took a little too long preparing the voice clip. Please try again!",
        )

    if isinstance(exc, genai_errors.ClientError):
        code = getattr(exc, "code", None)
        if code == 429 or "resource_exhausted" in lower_text:
            return (
                "quota_exceeded_429",
                False,
                status.HTTP_429_TOO_MANY_REQUESTS,
                "Guru's voice needs a short rest right now. Please try again shortly!",
            )
        return (
            "client_error",
            False,
            status.HTTP_502_BAD_GATEWAY,
            f"Guru couldn't create that voice clip ({err_name}): {err_text}",
        )

    if isinstance(exc, genai_errors.ServerError):
        return (
            "server_error_5xx",
            True,
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Guru's voice helper is busy right now. Please try again in a few seconds!",
        )

    if isinstance(exc, httpx.TransportError):
        return (
            "network_error",
            True,
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Guru couldn't reach the voice helper right now. Please try again!",
        )

    return (
        "tts_error",
        False,
        status.HTTP_502_BAD_GATEWAY,
        "Guru couldn't prepare that voice clip right now. Please try again!",
    )


async def _execute_tts_with_retries(
    *,
    concept_id: str,
    language_code: str,
    section: str,
    api_key: str,
    model_name: str,
    voice_name: str,
    text: str,
) -> tuple[bytes, str | None, str]:
    """Run bounded retries on transient errors while never retrying 429 quota errors."""
    now = time.monotonic()
    blocked_until = _TTS_QUOTA_COOLDOWN_UNTIL.get(model_name, 0.0)
    if blocked_until > now:
        remaining = max(1, int(blocked_until - now))
        logger.info(
            "[TTS COOLDOWN] Skipping Gemini TTS call during 429 cooldown "
            "(concept_id=%s, lang=%s, section=%s, model=%s, wait_sec=%d)",
            concept_id,
            language_code,
            section,
            model_name,
            remaining,
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Guru's voice needs a short rest right now. Please try again shortly!",
        )

    max_attempts = max(1, settings.gemini_tts_max_retry_attempts)
    timeout_sec = max(1.0, settings.gemini_tts_timeout_ms / 1000.0 + 2.0)

    for attempt in range(1, max_attempts + 1):
        logger.info(
            "[TTS GEMINI CALL] Starting TTS attempt %d/%d "
            "(concept_id=%s, lang=%s, section=%s, model=%s, voice=%s)",
            attempt,
            max_attempts,
            concept_id,
            language_code,
            section,
            model_name,
            voice_name,
        )
        try:
            return await asyncio.wait_for(
                asyncio.to_thread(
                    _run_gemini_tts,
                    api_key,
                    model_name,
                    voice_name,
                    language_code,
                    text,
                ),
                timeout=timeout_sec,
            )
        except Exception as exc:
            category, retryable, http_status, detail = _classify_tts_exception(
                exc, api_key
            )
            backoff_sec = settings.gemini_tts_retry_base_delay_sec * (
                2 ** (attempt - 1)
            )
            will_retry = retryable and attempt < max_attempts

            if category == "quota_exceeded_429" and settings.tts_quota_cooldown_sec > 0:
                _TTS_QUOTA_COOLDOWN_UNTIL[model_name] = (
                    time.monotonic() + settings.tts_quota_cooldown_sec
                )

            if will_retry:
                logger.info(
                    "[TTS RETRY] Attempt %d/%d failed "
                    "(concept_id=%s, lang=%s, section=%s, model=%s, category=%s, will_retry=True, backoff_sec=%.2f)",
                    attempt,
                    max_attempts,
                    concept_id,
                    language_code,
                    section,
                    model_name,
                    category,
                    backoff_sec,
                )
                await asyncio.sleep(backoff_sec)
                continue

            logger.info(
                "[TTS ERROR] Attempt %d/%d failed "
                "(concept_id=%s, lang=%s, section=%s, model=%s, category=%s, will_retry=False)",
                attempt,
                max_attempts,
                concept_id,
                language_code,
                section,
                model_name,
                category,
            )
            raise HTTPException(status_code=http_status, detail=detail) from exc

    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Guru couldn't prepare that voice clip right now. Please try again!",
    )


def _to_speak_response(
    record: ConceptAudioRecord,
    *,
    cached: bool,
) -> NarrationSpeakResponse:
    return NarrationSpeakResponse(
        success=True,
        audio_id=record.id,
        concept_id=record.concept_id,
        language_code=record.language_code,
        section=record.section,
        audio_url=f"/api/narrations/audio/{record.id}",
        mime_type=record.mime_type,
        cached=cached,
        voice_name=record.voice_name,
        model_used=record.model_used,
    )


async def generate_or_get_narration(
    request: NarrationSpeakRequest,
) -> NarrationSpeakResponse:
    """Lazily generate or return cached WAV audio for a concept, language, and section."""
    concept_id = validate_concept_id(request.concept_id)
    language_code = validate_language_code(request.language_code)
    section = validate_section(request.section)

    localized = get_concept_localized_text(concept_id, language_code)
    if localized is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Concept narration text was not found for the requested language.",
        )

    text = build_narration_text(localized, section)
    text_sha256 = hashlib.sha256(text.encode("utf-8")).hexdigest()
    voice_name = settings.gemini_tts_voice.strip() or "Kore"
    model_name = settings.gemini_tts_model.strip() or "gemini-3.8-flash-tts"

    # 1. Fast-path cache lookup before checking API key or acquiring single-flight lock.
    cached_row = get_concept_audio(
        concept_id=concept_id,
        language_code=language_code,
        section=section,
        text_sha256=text_sha256,
        voice_name=voice_name,
        model_used=model_name,
    )
    if cached_row is not None:
        if _is_cached_audio_file_valid(cached_row):
            touch_audio_access(cached_row.id)
            logger.info(
                "[TTS CACHE HIT] Serving audio from cache "
                "(audio_id=%s, concept_id=%s, lang=%s, section=%s, model=%s, voice=%s)",
                cached_row.id,
                concept_id,
                language_code,
                section,
                model_name,
                voice_name,
            )
            return _to_speak_response(cached_row, cached=True)
        delete_concept_audio_by_id(cached_row.id)

    inflight_key: _LoopKey = (
        concept_id,
        language_code,
        section,
        text_sha256,
        voice_name,
        model_name,
    )
    inflight_map = _get_inflight_map()
    existing_inflight = inflight_map.get(inflight_key)
    if existing_inflight is not None:
        logger.info(
            "[TTS CACHE WAIT] Narration already generating; waiting for existing result "
            "(concept_id=%s, lang=%s, section=%s)",
            concept_id,
            language_code,
            section,
        )
        await existing_inflight.event.wait()
        if existing_inflight.error is not None:
            raise existing_inflight.error
        if existing_inflight.result is not None:
            return existing_inflight.result.model_copy(update={"cached": True})

    api_key = settings.gemini_api_key.strip()
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GEMINI_API_KEY is not configured on the backend.",
        )

    inflight = _InFlightAudio()
    inflight_map[inflight_key] = inflight
    try:
        # Re-check SQLite once inside single-flight slot in case a previous task just saved.
        rechecked = get_concept_audio(
            concept_id=concept_id,
            language_code=language_code,
            section=section,
            text_sha256=text_sha256,
            voice_name=voice_name,
            model_used=model_name,
        )
        if rechecked is not None and _is_cached_audio_file_valid(rechecked):
            touch_audio_access(rechecked.id)
            response = _to_speak_response(rechecked, cached=True)
            inflight.result = response
            return response

        logger.info(
            "[TTS CACHE MISS] Generating speech audio "
            "(concept_id=%s, lang=%s, section=%s, model=%s, voice=%s)",
            concept_id,
            language_code,
            section,
            model_name,
            voice_name,
        )

        raw_audio, raw_mime, used_model = await _execute_tts_with_retries(
            concept_id=concept_id,
            language_code=language_code,
            section=section,
            api_key=api_key,
            model_name=model_name,
            voice_name=voice_name,
            text=text,
        )

        try:
            wav_bytes, final_mime = convert_pcm_to_wav(raw_audio, raw_mime)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Gemini returned invalid audio data. Please try again!",
            ) from exc

        audio_id = uuid.uuid4().hex
        rel_path = f"{concept_id}/{language_code}_{section}_{text_sha256[:12]}.wav"
        try:
            target_path = _resolve_audio_path_safely(rel_path)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid audio storage path.",
            ) from exc

        _write_audio_bytes_atomically(target_path, wav_bytes)
        try:
            saved = save_concept_audio(
                audio_id=audio_id,
                concept_id=concept_id,
                language_code=language_code,
                section=section,
                text_sha256=text_sha256,
                voice_name=voice_name,
                model_used=used_model,
                mime_type=final_mime,
                audio_rel_path=rel_path,
                size_bytes=len(wav_bytes),
            )
        except Exception:
            if get_concept_audio(
                concept_id=concept_id,
                language_code=language_code,
                section=section,
                text_sha256=text_sha256,
                voice_name=voice_name,
                model_used=used_model,
            ) is None:
                target_path.unlink(missing_ok=True)
            raise

        logger.info(
            "[TTS CACHE SAVED] Saved audio to disk and SQLite "
            "(audio_id=%s, concept_id=%s, lang=%s, section=%s, bytes=%d)",
            saved.id,
            concept_id,
            language_code,
            section,
            saved.size_bytes,
        )
        response = _to_speak_response(saved, cached=False)
        inflight.result = response
        return response
    except BaseException as exc:
        inflight.error = exc
        raise
    finally:
        inflight_map.pop(inflight_key, None)
        inflight.event.set()


def resolve_stored_audio_file(audio_id: str) -> tuple[Path, str]:
    """Validate audio_id, verify path containment, and return (file_path, mime_type)."""
    clean_audio_id = validate_audio_id(audio_id)
    record = get_concept_audio_by_id(clean_audio_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Audio narration was not found.",
        )

    try:
        resolved = _resolve_audio_path_safely(record.audio_rel_path)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid audio storage path.",
        ) from exc

    if not resolved.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Audio file is missing.",
        )

    touch_audio_access(record.id)
    return resolved, record.mime_type
