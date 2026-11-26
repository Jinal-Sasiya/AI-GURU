"""Video generation service with persistent caching, status tracking, and concurrency locks."""

from __future__ import annotations

import asyncio
import logging
import re
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from weakref import WeakKeyDictionary

from fastapi import HTTPException, status
from pydantic import BaseModel, Field

from app.config import settings
from app.db import (
    GeneratedVideoRecord,
    get_concept_video_context,
    get_generated_video_by_concept,
    get_generated_video_by_id,
    mark_video_generation_failed,
    mark_video_generation_ready,
    try_acquire_video_generation,
)
from app.video_engine import (
    build_scene_spec,
    compute_concept_content_hash,
    render_concept_video_to_file,
)

CONCEPT_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
VIDEO_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")

logger = logging.getLogger("ai_guru")


class VideoGenerateRequest(BaseModel):
    """Request body for generating or fetching a concept's educational animation."""

    concept_id: str = Field(..., min_length=1)
    force_regenerate: bool = False


class VideoGenerateResponse(BaseModel):
    """Structured video generation status and streaming URL response."""

    success: bool
    video_id: str
    concept_id: str
    status: str
    source: str
    video_url: str
    template_name: str
    duration_sec: float
    cached: bool


class VideoStatusResponse(BaseModel):
    """Status snapshot for a concept's dynamically generated video."""

    concept_id: str
    status: str
    video_id: str | None = None
    source: str | None = None
    video_url: str | None = None
    template_name: str | None = None
    duration_sec: float | None = None
    error_detail: str | None = None


@dataclass
class _InFlightVideoJob:
    event: asyncio.Event = field(default_factory=asyncio.Event)
    result: VideoGenerateResponse | None = None
    error: BaseException | None = None


_INFLIGHT_BY_LOOP: WeakKeyDictionary[
    asyncio.AbstractEventLoop, dict[str, _InFlightVideoJob]
] = WeakKeyDictionary()


def _get_inflight_map() -> dict[str, _InFlightVideoJob]:
    loop = asyncio.get_running_loop()
    inflight_map = _INFLIGHT_BY_LOOP.get(loop)
    if inflight_map is None:
        inflight_map = {}
        _INFLIGHT_BY_LOOP[loop] = inflight_map
    return inflight_map


def validate_concept_id(concept_id: str) -> str:
    """Validate concept ID strictly to prevent traversal or empty inputs."""
    clean = (concept_id or "").strip()
    if not CONCEPT_ID_PATTERN.fullmatch(clean):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid concept ID.",
        )
    return clean


def validate_video_id(video_id: str) -> str:
    """Validate video ID strictly to prevent traversal or invalid lookups."""
    clean = (video_id or "").strip()
    if not VIDEO_ID_PATTERN.fullmatch(clean):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid video ID.",
        )
    return clean


def _resolve_video_path_safely(rel_path: str) -> Path:
    """Resolve rel_path strictly inside settings.video_storage_path."""
    storage_root = settings.video_storage_path.resolve()
    candidate = (storage_root / rel_path).resolve()
    candidate.relative_to(storage_root)
    return candidate


def _is_stored_mp4_valid(record: GeneratedVideoRecord) -> bool:
    """Verify the generated MP4 file exists inside video storage and has valid MP4 header."""
    try:
        candidate = _resolve_video_path_safely(record.file_rel_path)
    except ValueError:
        return False

    if not candidate.is_file():
        return False

    try:
        with candidate.open("rb") as fh:
            header = fh.read(32)
        size = candidate.stat().st_size
    except OSError:
        return False

    return size > 256 and b"ftyp" in header[:24]


def _to_generate_response(
    record: GeneratedVideoRecord,
    *,
    cached: bool,
) -> VideoGenerateResponse:
    return VideoGenerateResponse(
        success=True,
        video_id=record.id,
        concept_id=record.concept_id,
        status=record.status,
        source="generated",
        video_url=f"/api/videos/file/{record.id}",
        template_name=record.template_name,
        duration_sec=record.duration_sec,
        cached=cached,
    )


async def _wait_for_external_video(
    concept_id: str,
    timeout_sec: float,
) -> VideoGenerateResponse:
    """Wait briefly when another process is actively rendering the same concept video."""
    deadline = asyncio.get_running_loop().time() + timeout_sec
    while asyncio.get_running_loop().time() < deadline:
        existing = get_generated_video_by_concept(concept_id)
        if existing is not None:
            if existing.status == "ready" and _is_stored_mp4_valid(existing):
                return _to_generate_response(existing, cached=True)
            if existing.status == "failed":
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=existing.error_detail
                    or "Guru couldn't create the cartoon video right now. Please try again!",
                )
        await asyncio.sleep(0.25)

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Guru is still drawing that cartoon video. Please try again in a moment!",
    )


async def generate_or_get_concept_video(
    request: VideoGenerateRequest,
) -> VideoGenerateResponse:
    """Return cached generated video or render one programmatically without calling Gemini."""
    concept_id = validate_concept_id(request.concept_id)
    ctx = get_concept_video_context(concept_id)
    if ctx is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Concept was not found.",
        )

    spec = build_scene_spec(ctx)
    content_hash = compute_concept_content_hash(ctx)

    # 1. Fast-path SQLite + disk cache hit
    if not request.force_regenerate:
        existing = get_generated_video_by_concept(concept_id)
        if (
            existing is not None
            and existing.status == "ready"
            and existing.content_sha256 == content_hash
            and _is_stored_video_file_ok(existing)
        ):
            logger.info(
                "[VIDEO CACHE HIT] Serving generated video from cache "
                "(concept_id=%s, video_id=%s, template=%s)",
                concept_id,
                existing.id,
                existing.template_name,
            )
            return _to_generate_response(existing, cached=True)

    # 2. In-process single-flight lock to prevent duplicate simultaneous renders
    inflight_map = _get_inflight_map()
    active_job = inflight_map.get(concept_id)
    if active_job is not None:
        logger.info(
            "[VIDEO WAIT] Video generation already in progress; waiting (concept_id=%s)",
            concept_id,
        )
        await active_job.event.wait()
        if active_job.error is not None:
            raise active_job.error
        if active_job.result is not None:
            return active_job.result.model_copy(update={"cached": True})

    job = _InFlightVideoJob()
    inflight_map[concept_id] = job
    try:
        # Re-check cache after entering lock
        if not request.force_regenerate:
            rechecked = get_generated_video_by_concept(concept_id)
            if (
                rechecked is not None
                and rechecked.status == "ready"
                and rechecked.content_sha256 == content_hash
                and _is_stored_video_file_ok(rechecked)
            ):
                resp = _to_generate_response(rechecked, cached=True)
                job.result = resp
                return resp

        video_id = uuid.uuid4().hex
        rel_path = f"{concept_id}/{spec.template_name}_{content_hash[:12]}.mp4"
        try:
            target_path = _resolve_video_path_safely(rel_path)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid video storage path.",
            ) from exc

        lease_hash = f"force-{uuid.uuid4().hex}" if request.force_regenerate else content_hash
        acquired, existing_row = try_acquire_video_generation(
            concept_id=concept_id,
            content_sha256=lease_hash,
            template_name=spec.template_name,
            duration_sec=spec.duration_sec,
            file_rel_path=rel_path,
            video_id=video_id,
        )
        if not acquired:
            if existing_row is not None and existing_row.status == "ready" and _is_stored_mp4_valid(existing_row):
                resp = _to_generate_response(existing_row, cached=True)
                job.result = resp
                return resp
            resp = await _wait_for_external_video(
                concept_id, settings.video_generation_timeout_sec
            )
            job.result = resp
            return resp

        logger.info(
            "[VIDEO GENERATING] Rendering local cartoon animation "
            "(concept_id=%s, video_id=%s, template=%s, duration_sec=%.1f)",
            concept_id,
            video_id,
            spec.template_name,
            spec.duration_sec,
        )

        try:
            size_bytes = await asyncio.wait_for(
                asyncio.to_thread(render_concept_video_to_file, spec, target_path),
                timeout=settings.video_generation_timeout_sec,
            )
        except asyncio.TimeoutError as exc:
            err_msg = "Guru took a little too long drawing that cartoon video. Please try again!"
            mark_video_generation_failed(concept_id=concept_id, error_detail=err_msg)
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail=err_msg,
            ) from exc
        except Exception as exc:
            logger.exception(
                "[VIDEO ERROR] Local video generation failed (concept_id=%s, template=%s)",
                concept_id,
                spec.template_name,
            )
            err_msg = "Guru couldn't draw the cartoon video right now. Please try again!"
            mark_video_generation_failed(concept_id=concept_id, error_detail=err_msg)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=err_msg,
            ) from exc

        video_url = f"/api/videos/file/{video_id}"
        saved = mark_video_generation_ready(
            concept_id=concept_id,
            video_id=video_id,
            content_sha256=content_hash,
            template_name=spec.template_name,
            duration_sec=spec.duration_sec,
            file_rel_path=rel_path,
            size_bytes=size_bytes,
            video_url=video_url,
        )
        logger.info(
            "[VIDEO SAVED] Saved generated MP4 video "
            "(concept_id=%s, video_id=%s, template=%s, bytes=%d)",
            concept_id,
            saved.id,
            saved.template_name,
            saved.size_bytes,
        )
        resp = _to_generate_response(saved, cached=False)
        job.result = resp
        return resp
    except BaseException as exc:
        job.error = exc
        raise
    finally:
        inflight_map.pop(concept_id, None)
        job.event.set()


def _is_stored_video_file_ok(record: GeneratedVideoRecord) -> bool:
    return _is_stored_mp4_valid(record)


def get_video_status_for_concept(concept_id: str) -> VideoStatusResponse:
    """Return current generated video status for a concept."""
    clean_id = validate_concept_id(concept_id)
    if get_concept_video_context(clean_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Concept was not found.",
        )

    existing = get_generated_video_by_concept(clean_id)
    if existing is None:
        return VideoStatusResponse(concept_id=clean_id, status="pending")

    if existing.status == "ready" and not _is_stored_mp4_valid(existing):
        return VideoStatusResponse(
            concept_id=clean_id,
            status="pending",
            video_id=existing.id,
            template_name=existing.template_name,
        )

    return VideoStatusResponse(
        concept_id=clean_id,
        status=existing.status,
        video_id=existing.id,
        source="generated",
        video_url=f"/api/videos/file/{existing.id}" if existing.status == "ready" else None,
        template_name=existing.template_name,
        duration_sec=existing.duration_sec,
        error_detail=existing.error_detail,
    )


def resolve_stored_video_file(video_id: str) -> tuple[Path, str]:
    """Validate video_id, verify storage containment, and return (file_path, mime_type)."""
    clean_video_id = validate_video_id(video_id)
    record = get_generated_video_by_id(clean_video_id)
    if record is None or record.status != "ready":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Generated video was not found.",
        )

    try:
        resolved = _resolve_video_path_safely(record.file_rel_path)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid video storage path.",
        ) from exc

    if not resolved.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Generated video file is missing.",
        )

    return resolved, record.mime_type
