"""Basic FastAPI entry point for AI Guru."""

import hashlib
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from google import genai
from google.genai import errors as genai_errors
from pydantic import BaseModel

from app.analyzer import (
    ChapterAnalyzeRequest,
    ChapterAnalyzeResponse,
    ChapterListResponse,
    ImageAnalyzeRequest,
    ImageAnalyzeResponse,
    analyze_chapter_pages,
    analyze_stored_image,
    build_cached_response,
    get_candidate_models,
    get_chapter_by_id,
    get_chapters_catalog,
    resolve_image_file_for_serving,
)
from app.local_lessons import ensure_local_chapter3_lesson
from app.config import settings
from app.db import (
    get_image_by_sha256,
    init_db,
    insert_image_record,
    touch_image_access,
)
from app.narrator import (
    NarrationSpeakRequest,
    NarrationSpeakResponse,
    generate_or_get_narration,
    resolve_stored_audio_file,
)
from app.video_service import (
    VideoGenerateRequest,
    VideoGenerateResponse,
    VideoStatusResponse,
    generate_or_get_concept_video,
    get_video_status_for_concept,
    resolve_stored_video_file,
)

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_CONTENT_TYPES = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
}
READ_CHUNK_SIZE = 1024 * 1024


class ImageUploadResponse(BaseModel):
    """Response payload returned after temporary image upload."""

    success: bool
    image_id: str
    filename: str
    message: str


class GeminiHealthResponse(BaseModel):
    """Response payload returned by the Gemini connectivity check."""

    success: bool
    configured: bool
    model: str
    response_text: str | None = None
    message: str


def _detect_image_format(data: bytes) -> str | None:
    """Detect supported image format from magic bytes."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def _sanitize_filename(raw_name: str | None, fallback_ext: str) -> str:
    """Strip any directory components from the uploaded filename."""
    clean_name = Path(raw_name or "").name.strip()
    if not clean_name:
        return f"picture{fallback_ext}"
    return clean_name


def _write_image_bytes_atomically(target_path: Path, data: bytes) -> None:
    """Write image bytes safely using a temporary file and atomic rename."""
    target_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target_path.with_name(f".{target_path.name}.{os.getpid()}.tmp")
    tmp_path.write_bytes(data)
    os.replace(tmp_path, target_path)


def _is_stored_file_valid(storage_dir: Path, rel_path: str, expected_sha256: str) -> bool:
    """Confirm the stored image file exists inside storage_dir and matches its hash."""
    try:
        base_resolved = storage_dir.resolve()
        candidate = (storage_dir / rel_path).resolve()
        candidate.relative_to(base_resolved)
    except ValueError:
        return False

    if not candidate.is_file():
        return False

    try:
        disk_bytes = candidate.read_bytes()
    except OSError:
        return False

    if not disk_bytes:
        return False

    return hashlib.sha256(disk_bytes).hexdigest() == expected_sha256


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize SQLite schema, storage directories, and permanent Chapter 3 lesson."""
    init_db()
    ensure_local_chapter3_lesson()
    yield


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.cors_origin_regex_value,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def read_root() -> dict[str, str]:
    """Return basic service metadata."""
    return {
        "service": settings.app_name,
        "status": "running",
        "environment": settings.environment,
    }


@app.get("/health")
@app.get("/api/health")
def health_check() -> dict[str, str]:
    """Return service health status."""
    return {
        "status": "ok",
        "service": settings.app_name,
    }


@app.get(
    "/api/gemini/health",
    response_model=GeminiHealthResponse,
)
def gemini_health_check() -> GeminiHealthResponse:
    """Send a minimal test prompt to Gemini to verify API connectivity."""
    api_key = settings.gemini_api_key.strip()
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GEMINI_API_KEY is not configured.",
        )

    client = genai.Client(api_key=api_key)
    candidates = get_candidate_models(settings.gemini_model)
    last_exc: Exception | None = None
    response = None
    used_model = settings.gemini_model

    for idx, model_name in enumerate(candidates):
        try:
            response = client.models.generate_content(
                model=model_name,
                contents="Reply with the single word: OK",
            )
            used_model = model_name
            break
        except genai_errors.ServerError as exc:
            last_exc = exc
            if idx < len(candidates) - 1:
                continue
        except genai_errors.ClientError as exc:
            last_exc = exc
            if getattr(exc, "code", None) == 404 and idx < len(candidates) - 1:
                continue
            break
        except Exception as exc:
            last_exc = exc
            break

    if response is None:
        safe_error = str(last_exc).replace(api_key, "[REDACTED]")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Gemini test request failed ({type(last_exc).__name__}): {safe_error}",
        )

    reply_text = (response.text or "").strip()
    if not reply_text:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Gemini returned an empty response.",
        )

    return GeminiHealthResponse(
        success=True,
        configured=True,
        model=used_model,
        response_text=reply_text,
        message="Gemini API connection verified successfully.",
    )


@app.post(
    "/api/images/upload",
    response_model=ImageUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_image(file: UploadFile = File(...)) -> ImageUploadResponse:
    """Validate and temporarily store an uploaded image."""
    raw_name = Path(file.filename or "").name
    ext = Path(raw_name).suffix.lower()
    content_type = (file.content_type or "").lower().split(";")[0].strip()

    if ext and ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please choose a JPG, JPEG, PNG, or WEBP picture.",
        )

    if content_type and content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image type. Please use JPG, JPEG, PNG, or WEBP.",
        )

    if not ext and not content_type:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please provide a valid JPG, JPEG, PNG, or WEBP image.",
        )

    chunks: list[bytes] = []
    total_bytes = 0
    max_bytes = settings.max_upload_size_bytes

    try:
        while True:
            chunk = await file.read(READ_CHUNK_SIZE)
            if not chunk:
                break
            total_bytes += len(chunk)
            if total_bytes > max_bytes:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail="That picture is too big! Please pick one under 15 MB.",
                )
            chunks.append(chunk)
    finally:
        await file.close()

    if total_bytes == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The selected image file is empty.",
        )

    data = b"".join(chunks)
    detected_format = _detect_image_format(data)
    if detected_format is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The file doesn't look like a valid JPG, PNG, or WEBP image.",
        )

    canonical_ext, canonical_mime = {
        "jpeg": (".jpg", "image/jpeg"),
        "png": (".png", "image/png"),
        "webp": (".webp", "image/webp"),
    }[detected_format]

    if ext in {".jpg", ".jpeg"} and detected_format != "jpeg":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The file contents do not match its JPG/JPEG extension.",
        )
    if ext == ".png" and detected_format != "png":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The file contents do not match its PNG extension.",
        )
    if ext == ".webp" and detected_format != "webp":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The file contents do not match its WEBP extension.",
        )

    clean_filename = _sanitize_filename(raw_name, canonical_ext)
    sha256_digest = hashlib.sha256(data).hexdigest()
    storage_dir = settings.image_storage_path
    storage_rel_path = f"{sha256_digest}{canonical_ext}"
    target_path = storage_dir / storage_rel_path

    existing = get_image_by_sha256(sha256_digest)
    if existing is not None:
        if _is_stored_file_valid(storage_dir, existing.storage_rel_path, sha256_digest):
            touch_image_access(existing.id)
        else:
            _write_image_bytes_atomically(target_path, data)
            touch_image_access(
                existing.id,
                storage_rel_path=storage_rel_path,
                size_bytes=len(data),
            )
        image_id = existing.id
    else:
        if not _is_stored_file_valid(storage_dir, storage_rel_path, sha256_digest):
            _write_image_bytes_atomically(target_path, data)
        record = insert_image_record(
            sha256=sha256_digest,
            original_filename=clean_filename,
            mime_type=canonical_mime,
            extension=canonical_ext,
            size_bytes=len(data),
            storage_rel_path=storage_rel_path,
        )
        image_id = record.id

    return ImageUploadResponse(
        success=True,
        image_id=image_id,
        filename=clean_filename,
        message="Yay! Your picture arrived safely!",
    )


@app.get("/api/images/file/{image_id}")
def get_uploaded_image_file(image_id: str) -> FileResponse:
    """Serve a stored textbook page image safely by image ID."""
    file_path, mime_type = resolve_image_file_for_serving(image_id)
    return FileResponse(
        path=file_path,
        media_type=mime_type,
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@app.get(
    "/api/lessons/chapter-3",
    response_model=ImageAnalyzeResponse,
)
def get_chapter3_addition_lesson() -> ImageAnalyzeResponse:
    """Return the permanent local Chapter 3 Addition lesson without any Gemini API call."""
    cached = ensure_local_chapter3_lesson()
    return build_cached_response(cached.image_id, cached)


@app.post(
    "/api/images/analyze",
    response_model=ImageAnalyzeResponse,
)
async def analyze_image(payload: ImageAnalyzeRequest) -> ImageAnalyzeResponse:
    """Analyze a previously uploaded textbook image using Gemini multimodal AI."""
    return await analyze_stored_image(payload.image_id)


@app.post(
    "/api/chapters/analyze",
    response_model=ChapterAnalyzeResponse,
)
async def analyze_chapter(payload: ChapterAnalyzeRequest) -> ChapterAnalyzeResponse:
    """Analyze 1..N ordered textbook page images as a persistent chapter."""
    return await analyze_chapter_pages(payload.image_ids)


@app.get(
    "/api/chapters",
    response_model=ChapterListResponse,
)
def list_saved_chapters() -> ChapterListResponse:
    """List all saved chapters including permanent Chapter 3 without calling Gemini."""
    return get_chapters_catalog()


@app.get(
    "/api/chapters/{chapter_id}",
    response_model=ChapterAnalyzeResponse,
)
def get_saved_chapter(chapter_id: str) -> ChapterAnalyzeResponse:
    """Retrieve a previously analyzed or built-in chapter by ID without calling Gemini."""
    return get_chapter_by_id(chapter_id)


@app.post(
    "/api/narrations/speak",
    response_model=NarrationSpeakResponse,
)
async def speak_narration(payload: NarrationSpeakRequest) -> NarrationSpeakResponse:
    """Generate lazily or retrieve cached multilingual WAV narration for a concept section."""
    return await generate_or_get_narration(payload)


@app.get("/api/narrations/audio/{audio_id}")
def get_narration_audio(audio_id: str) -> FileResponse:
    """Serve a cached WAV narration file safely by audio ID."""
    file_path, mime_type = resolve_stored_audio_file(audio_id)
    return FileResponse(
        path=file_path,
        media_type=mime_type,
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@app.post(
    "/api/videos/generate",
    response_model=VideoGenerateResponse,
)
async def generate_concept_video(payload: VideoGenerateRequest) -> VideoGenerateResponse:
    """Dynamically render or serve a cached animated MP4 video for a concept."""
    return await generate_or_get_concept_video(payload)


@app.get(
    "/api/videos/status/{concept_id}",
    response_model=VideoStatusResponse,
)
def concept_video_status(concept_id: str) -> VideoStatusResponse:
    """Check cached/in-progress/failed generation status for a concept video."""
    return get_video_status_for_concept(concept_id)


@app.get("/api/videos/file/{video_id}")
def get_generated_video_file(video_id: str) -> FileResponse:
    """Serve a generated MP4 animation safely by video ID."""
    file_path, mime_type = resolve_stored_video_file(video_id)
    return FileResponse(
        path=file_path,
        media_type=mime_type,
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )
