"""SQLite persistence layer for deduplicated images, multilingual lessons, and videos."""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterator

from app.config import settings
from app.video_catalog import resolve_static_video_url

SUPPORTED_LANGUAGES: tuple[str, ...] = ("en", "hi", "gu")
SUPPORTED_AUDIO_SECTIONS: tuple[str, ...] = (
    "title",
    "explanation",
    "example",
    "story",
    "full",
)

_INIT_LOCK = threading.Lock()
_INITIALIZED_DB_PATH: Path | None = None

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS images (
    id TEXT PRIMARY KEY,
    sha256 TEXT NOT NULL UNIQUE,
    original_filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    extension TEXT NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
    storage_rel_path TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_accessed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lessons (
    id TEXT PRIMARY KEY,
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    readable INTEGER NOT NULL CHECK (readable IN (0, 1)),
    subject_name TEXT NOT NULL,
    chapter_or_topic TEXT NOT NULL,
    chapter_overview TEXT NOT NULL,
    message TEXT NOT NULL,
    model_used TEXT NOT NULL,
    prompt_version TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (image_id, prompt_version)
);

CREATE TABLE IF NOT EXISTS lesson_translations (
    id TEXT PRIMARY KEY,
    lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    language_code TEXT NOT NULL CHECK (language_code IN ('en', 'hi', 'gu')),
    subject_name TEXT NOT NULL,
    chapter_or_topic TEXT NOT NULL,
    chapter_overview TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (lesson_id, language_code)
);

CREATE TABLE IF NOT EXISTS concepts (
    id TEXT PRIMARY KEY,
    lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    concept_order INTEGER NOT NULL CHECK (concept_order >= 0),
    title TEXT NOT NULL,
    explanation TEXT NOT NULL,
    real_life_example TEXT NOT NULL,
    story_narration TEXT NOT NULL,
    suggested_characters_json TEXT NOT NULL,
    suggested_scenes_json TEXT NOT NULL,
    UNIQUE (lesson_id, concept_order)
);

CREATE TABLE IF NOT EXISTS concept_translations (
    id TEXT PRIMARY KEY,
    concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    language_code TEXT NOT NULL CHECK (language_code IN ('en', 'hi', 'gu')),
    title TEXT NOT NULL,
    explanation TEXT NOT NULL,
    real_life_example TEXT NOT NULL,
    story_narration TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (concept_id, language_code)
);

CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY,
    concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    video_url TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'static',
    status TEXT NOT NULL DEFAULT 'ready',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (concept_id)
);

CREATE TABLE IF NOT EXISTS generated_videos (
    id TEXT PRIMARY KEY,
    concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    content_sha256 TEXT NOT NULL,
    template_name TEXT NOT NULL,
    duration_sec REAL NOT NULL,
    file_rel_path TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'video/mp4',
    size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
    status TEXT NOT NULL CHECK (status IN ('generating', 'ready', 'failed')),
    error_detail TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (concept_id)
);

CREATE TABLE IF NOT EXISTS concept_audio (
    id TEXT PRIMARY KEY,
    concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    language_code TEXT NOT NULL CHECK (language_code IN ('en', 'hi', 'gu')),
    section TEXT NOT NULL CHECK (section IN ('title', 'explanation', 'example', 'story', 'full')),
    text_sha256 TEXT NOT NULL,
    voice_name TEXT NOT NULL,
    model_used TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    audio_rel_path TEXT NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
    created_at TEXT NOT NULL,
    last_accessed_at TEXT NOT NULL,
    UNIQUE (concept_id, language_code, section, text_sha256, voice_name, model_used)
);

CREATE TABLE IF NOT EXISTS analysis_jobs (
    image_id TEXT NOT NULL,
    prompt_version TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('processing', 'completed', 'failed')),
    started_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    failure_count INTEGER NOT NULL DEFAULT 0,
    retry_after TEXT,
    error_detail TEXT,
    PRIMARY KEY (image_id, prompt_version)
);

CREATE TABLE IF NOT EXISTS chapters (
    id TEXT PRIMARY KEY,
    chapter_hash TEXT NOT NULL,
    prompt_version TEXT NOT NULL,
    lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    primary_image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    is_builtin INTEGER NOT NULL DEFAULT 0 CHECK (is_builtin IN (0, 1)),
    page_count INTEGER NOT NULL DEFAULT 1 CHECK (page_count >= 1),
    created_at TEXT NOT NULL,
    last_opened_at TEXT NOT NULL,
    UNIQUE (chapter_hash, prompt_version)
);

CREATE TABLE IF NOT EXISTS chapter_pages (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    page_order INTEGER NOT NULL CHECK (page_order >= 0),
    created_at TEXT NOT NULL,
    UNIQUE (chapter_id, page_order)
);

CREATE TABLE IF NOT EXISTS concept_learning_specs (
    concept_id TEXT PRIMARY KEY REFERENCES concepts(id) ON DELETE CASCADE,
    animation_spec_json TEXT NOT NULL,
    interactive_activity_json TEXT NOT NULL,
    qa_items_json TEXT NOT NULL,
    micro_beats_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_cooldowns (
    model_name TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    error_detail TEXT NOT NULL,
    consecutive_failures INTEGER NOT NULL DEFAULT 1,
    cooldown_until TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_images_sha256 ON images (sha256);
CREATE INDEX IF NOT EXISTS idx_lessons_lookup ON lessons (image_id, prompt_version, readable);
CREATE INDEX IF NOT EXISTS idx_lesson_translations_lookup ON lesson_translations (lesson_id, language_code);
CREATE INDEX IF NOT EXISTS idx_concepts_order ON concepts (lesson_id, concept_order);
CREATE INDEX IF NOT EXISTS idx_concept_translations_lookup ON concept_translations (concept_id, language_code);
CREATE INDEX IF NOT EXISTS idx_videos_concept_id ON videos (concept_id);
CREATE INDEX IF NOT EXISTS idx_generated_videos_concept ON generated_videos (concept_id, status);
CREATE INDEX IF NOT EXISTS idx_concept_audio_lookup ON concept_audio (
    concept_id, language_code, section, text_sha256, voice_name, model_used
);
CREATE INDEX IF NOT EXISTS idx_analysis_jobs_status ON analysis_jobs (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_chapters_hash ON chapters (chapter_hash, prompt_version);
CREATE INDEX IF NOT EXISTS idx_chapters_lesson ON chapters (lesson_id);
CREATE INDEX IF NOT EXISTS idx_chapter_pages_order ON chapter_pages (chapter_id, page_order);
"""


@dataclass(frozen=True)
class ImageRecord:
    """Stored image metadata row."""

    id: str
    sha256: str
    original_filename: str
    mime_type: str
    extension: str
    size_bytes: int
    storage_rel_path: str
    created_at: str
    last_accessed_at: str


@dataclass(frozen=True)
class LocalizedLessonFields:
    """Localized lesson-level fields for one language."""

    subject_name: str
    chapter_or_topic: str
    chapter_overview: str


@dataclass(frozen=True)
class LocalizedConceptFields:
    """Localized concept-level fields for one language."""

    title: str
    explanation: str
    real_life_example: str
    story_narration: str


@dataclass(frozen=True)
class CachedConceptRecord:
    """Stored canonical educational concept row with all language translations."""

    title: str
    explanation: str
    real_life_example: str
    story_narration: str
    suggested_characters: list[str]
    suggested_scenes: list[str]
    translations: dict[str, LocalizedConceptFields]
    canonical_title_en: str | None = None
    concept_id: str | None = None
    video_url: str | None = None
    video_source: str | None = None
    video_status: str | None = None
    animation_spec: dict | None = None
    interactive_activity: dict | None = None
    qa_items: list[dict] = field(default_factory=list)
    micro_beats: dict | None = None


@dataclass(frozen=True)
class CachedLessonRecord:
    """Stored canonical lesson row with translations and ordered concepts."""

    id: str
    image_id: str
    subject_name: str
    chapter_or_topic: str
    chapter_overview: str
    message: str
    model_used: str
    prompt_version: str
    translations: dict[str, LocalizedLessonFields]
    concepts: list[CachedConceptRecord]


@dataclass(frozen=True)
class ChapterPageRecord:
    """Ordered textbook page belonging to a chapter."""

    id: str
    chapter_id: str
    image_id: str
    page_order: int
    original_filename: str
    mime_type: str
    created_at: str


@dataclass(frozen=True)
class ChapterSummaryRecord:
    """Summary metadata for a saved chapter listed in the library."""

    id: str
    chapter_hash: str
    prompt_version: str
    lesson_id: str
    primary_image_id: str
    is_builtin: bool
    page_count: int
    subject_name: str
    chapter_or_topic: str
    chapter_overview: str
    translations: dict[str, LocalizedLessonFields]
    concept_count: int
    created_at: str
    last_opened_at: str


@dataclass(frozen=True)
class CachedChapterRecord:
    """Complete multi-page chapter bundle with ordered pages and cached lesson."""

    id: str
    chapter_hash: str
    prompt_version: str
    lesson_id: str
    primary_image_id: str
    is_builtin: bool
    created_at: str
    last_opened_at: str
    pages: list[ChapterPageRecord]
    lesson: CachedLessonRecord


@dataclass(frozen=True)
class AnalysisJobRecord:
    """Persistent processing state for an (image_id, prompt_version) analysis."""

    image_id: str
    prompt_version: str
    status: str
    started_at: str
    updated_at: str
    expires_at: str
    failure_count: int = 0
    retry_after: str | None = None
    error_detail: str | None = None


@dataclass(frozen=True)
class ConceptAudioRecord:
    """Stored TTS narration metadata row."""

    id: str
    concept_id: str
    language_code: str
    section: str
    text_sha256: str
    voice_name: str
    model_used: str
    mime_type: str
    audio_rel_path: str
    size_bytes: int
    created_at: str
    last_accessed_at: str


@dataclass(frozen=True)
class ConceptVideoContext:
    """Canonical concept and lesson context used for local programmatic animation."""

    concept_id: str
    lesson_id: str
    subject_name: str
    chapter_or_topic: str
    title: str
    explanation: str
    real_life_example: str
    story_narration: str
    suggested_characters: list[str]
    suggested_scenes: list[str]
    animation_spec: dict | None = None


@dataclass(frozen=True)
class GeneratedVideoRecord:
    """Persisted generated MP4 video metadata and generation status."""

    id: str
    concept_id: str
    content_sha256: str
    template_name: str
    duration_sec: float
    file_rel_path: str
    mime_type: str
    size_bytes: int
    status: str
    error_detail: str | None
    created_at: str
    updated_at: str


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _utc_now_iso() -> str:
    return _utc_now().isoformat()


def _configure_connection(conn: sqlite3.Connection) -> None:
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA busy_timeout = 5000;")


def _ensure_analysis_jobs_columns(conn: sqlite3.Connection) -> None:
    """Safely add failure_count/retry_after columns to existing analysis_jobs tables."""
    cols = {
        row["name"]
        for row in conn.execute("PRAGMA table_info(analysis_jobs)").fetchall()
    }
    if "failure_count" not in cols:
        conn.execute(
            "ALTER TABLE analysis_jobs ADD COLUMN failure_count INTEGER NOT NULL DEFAULT 0;"
        )
    if "retry_after" not in cols:
        conn.execute("ALTER TABLE analysis_jobs ADD COLUMN retry_after TEXT;")


def _backfill_static_videos(conn: sqlite3.Connection) -> None:
    """Idempotently associate matching existing concepts with static catalog videos."""
    now = _utc_now_iso()
    rows = conn.execute("SELECT id, title FROM concepts").fetchall()
    to_insert: list[tuple[str, str, str, str, str]] = []
    for row in rows:
        video_url = resolve_static_video_url(row["title"])
        if video_url is not None:
            to_insert.append((uuid.uuid4().hex, row["id"], video_url, now, now))

    if to_insert:
        conn.executemany(
            """
            INSERT OR IGNORE INTO videos (
                id, concept_id, video_url, source, status, created_at, updated_at
            ) VALUES (?, ?, ?, 'static', 'ready', ?, ?)
            """,
            to_insert,
        )


def init_db() -> Path:
    """Create database directory, enable WAL/FKs, initialize tables, and backfill videos."""
    global _INITIALIZED_DB_PATH
    db_path = settings.database_path
    with _INIT_LOCK:
        db_path.parent.mkdir(parents=True, exist_ok=True)
        settings.image_storage_path.mkdir(parents=True, exist_ok=True)
        settings.audio_storage_path.mkdir(parents=True, exist_ok=True)
        settings.video_storage_path.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(db_path), timeout=5.0)
        try:
            _configure_connection(conn)
            conn.executescript(SCHEMA_SQL)
            with conn:
                _ensure_analysis_jobs_columns(conn)
                _backfill_static_videos(conn)
        finally:
            conn.close()
        _INITIALIZED_DB_PATH = db_path
    return db_path


@contextmanager
def get_connection() -> Iterator[sqlite3.Connection]:
    """Yield a configured SQLite connection with schema guaranteed."""
    db_path = settings.database_path
    if _INITIALIZED_DB_PATH != db_path or not db_path.exists():
        init_db()
    conn = sqlite3.connect(str(db_path), timeout=5.0)
    try:
        _configure_connection(conn)
        yield conn
    finally:
        conn.close()


def _row_to_image(row: sqlite3.Row) -> ImageRecord:
    return ImageRecord(
        id=row["id"],
        sha256=row["sha256"],
        original_filename=row["original_filename"],
        mime_type=row["mime_type"],
        extension=row["extension"],
        size_bytes=row["size_bytes"],
        storage_rel_path=row["storage_rel_path"],
        created_at=row["created_at"],
        last_accessed_at=row["last_accessed_at"],
    )


def get_image_by_sha256(sha256: str) -> ImageRecord | None:
    """Look up an uploaded image record by its SHA-256 digest."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM images WHERE sha256 = ?",
            (sha256,),
        ).fetchone()
        return _row_to_image(row) if row is not None else None


def get_image_by_id(image_id: str) -> ImageRecord | None:
    """Look up an uploaded image record by its ID."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM images WHERE id = ?",
            (image_id,),
        ).fetchone()
        return _row_to_image(row) if row is not None else None


def touch_image_access(
    image_id: str,
    *,
    storage_rel_path: str | None = None,
    size_bytes: int | None = None,
) -> None:
    """Update last_accessed_at and optionally repair storage metadata."""
    now = _utc_now_iso()
    with get_connection() as conn:
        with conn:
            if storage_rel_path is not None and size_bytes is not None:
                conn.execute(
                    """
                    UPDATE images
                    SET last_accessed_at = ?, storage_rel_path = ?, size_bytes = ?
                    WHERE id = ?
                    """,
                    (now, storage_rel_path, size_bytes, image_id),
                )
            else:
                conn.execute(
                    "UPDATE images SET last_accessed_at = ? WHERE id = ?",
                    (now, image_id),
                )


def insert_image_record(
    *,
    sha256: str,
    original_filename: str,
    mime_type: str,
    extension: str,
    size_bytes: int,
    storage_rel_path: str,
) -> ImageRecord:
    """Insert a new image record, safely resolving concurrent duplicate inserts."""
    now = _utc_now_iso()
    image_id = uuid.uuid4().hex
    with get_connection() as conn:
        try:
            with conn:
                conn.execute(
                    """
                    INSERT INTO images (
                        id, sha256, original_filename, mime_type,
                        extension, size_bytes, storage_rel_path,
                        created_at, last_accessed_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        image_id,
                        sha256,
                        original_filename,
                        mime_type,
                        extension,
                        size_bytes,
                        storage_rel_path,
                        now,
                        now,
                    ),
                )
        except sqlite3.IntegrityError:
            existing = conn.execute(
                "SELECT * FROM images WHERE sha256 = ?",
                (sha256,),
            ).fetchone()
            if existing is not None:
                return _row_to_image(existing)
            raise

        created = conn.execute(
            "SELECT * FROM images WHERE id = ?",
            (image_id,),
        ).fetchone()
        assert created is not None
        return _row_to_image(created)


def _has_complete_lesson_translations(
    translations: dict[str, LocalizedLessonFields],
) -> bool:
    for lang in SUPPORTED_LANGUAGES:
        item = translations.get(lang)
        if item is None:
            return False
        if (
            not item.subject_name.strip()
            or not item.chapter_or_topic.strip()
            or not item.chapter_overview.strip()
        ):
            return False
    return True


def _has_complete_concept_translations(
    translations: dict[str, LocalizedConceptFields],
) -> bool:
    for lang in SUPPORTED_LANGUAGES:
        item = translations.get(lang)
        if item is None:
            return False
        if (
            not item.title.strip()
            or not item.explanation.strip()
            or not item.real_life_example.strip()
            or not item.story_narration.strip()
        ):
            return False
    return True


def _load_lesson_from_row(
    conn: sqlite3.Connection,
    lesson_row: sqlite3.Row,
) -> CachedLessonRecord | None:
    """Hydrate a CachedLessonRecord with translations, concepts, videos, and specs."""
    lesson_trans_rows = conn.execute(
        """
        SELECT language_code, subject_name, chapter_or_topic, chapter_overview
        FROM lesson_translations
        WHERE lesson_id = ?
        """,
        (lesson_row["id"],),
    ).fetchall()
    lesson_translations: dict[str, LocalizedLessonFields] = {
        row["language_code"]: LocalizedLessonFields(
            subject_name=row["subject_name"],
            chapter_or_topic=row["chapter_or_topic"],
            chapter_overview=row["chapter_overview"],
        )
        for row in lesson_trans_rows
    }
    if not _has_complete_lesson_translations(lesson_translations):
        return None

    concept_rows = conn.execute(
        """
        SELECT
            c.*,
            v.video_url AS video_url,
            v.source AS video_source,
            v.status AS video_status,
            s.animation_spec_json AS animation_spec_json,
            s.interactive_activity_json AS interactive_activity_json,
            s.qa_items_json AS qa_items_json,
            s.micro_beats_json AS micro_beats_json
        FROM concepts c
        LEFT JOIN videos v
            ON v.concept_id = c.id
           AND v.status = 'ready'
        LEFT JOIN concept_learning_specs s
            ON s.concept_id = c.id
        WHERE c.lesson_id = ?
        ORDER BY c.concept_order ASC
        """,
        (lesson_row["id"],),
    ).fetchall()

    if not concept_rows:
        return None

    concept_ids = [row["id"] for row in concept_rows]
    placeholders = ",".join("?" for _ in concept_ids)
    concept_trans_rows = conn.execute(
        f"""
        SELECT concept_id, language_code, title, explanation, real_life_example, story_narration
        FROM concept_translations
        WHERE concept_id IN ({placeholders})
        """,
        concept_ids,
    ).fetchall()

    trans_by_concept: dict[str, dict[str, LocalizedConceptFields]] = {
        cid: {} for cid in concept_ids
    }
    for row in concept_trans_rows:
        trans_by_concept[row["concept_id"]][row["language_code"]] = (
            LocalizedConceptFields(
                title=row["title"],
                explanation=row["explanation"],
                real_life_example=row["real_life_example"],
                story_narration=row["story_narration"],
            )
        )

    concepts: list[CachedConceptRecord] = []
    for row in concept_rows:
        c_trans = trans_by_concept[row["id"]]
        if not _has_complete_concept_translations(c_trans):
            return None
        concepts.append(
            CachedConceptRecord(
                concept_id=row["id"],
                canonical_title_en=row["title"],
                title=c_trans["en"].title,
                explanation=c_trans["en"].explanation,
                real_life_example=c_trans["en"].real_life_example,
                story_narration=c_trans["en"].story_narration,
                suggested_characters=json.loads(row["suggested_characters_json"]),
                suggested_scenes=json.loads(row["suggested_scenes_json"]),
                translations=c_trans,
                video_url=row["video_url"],
                video_source=row["video_source"],
                video_status=row["video_status"],
                animation_spec=(
                    json.loads(row["animation_spec_json"])
                    if row["animation_spec_json"]
                    else None
                ),
                interactive_activity=(
                    json.loads(row["interactive_activity_json"])
                    if row["interactive_activity_json"]
                    else None
                ),
                qa_items=(
                    json.loads(row["qa_items_json"])
                    if row["qa_items_json"]
                    else []
                ),
                micro_beats=(
                    json.loads(row["micro_beats_json"])
                    if row["micro_beats_json"]
                    else None
                ),
            )
        )

    return CachedLessonRecord(
        id=lesson_row["id"],
        image_id=lesson_row["image_id"],
        subject_name=lesson_translations["en"].subject_name,
        chapter_or_topic=lesson_translations["en"].chapter_or_topic,
        chapter_overview=lesson_translations["en"].chapter_overview,
        message=lesson_row["message"],
        model_used=lesson_row["model_used"],
        prompt_version=lesson_row["prompt_version"],
        translations=lesson_translations,
        concepts=concepts,
    )


def get_cached_lesson(
    image_id: str,
    prompt_version: str,
) -> CachedLessonRecord | None:
    """Retrieve a cached readable multilingual lesson, ordered concepts, and videos."""
    with get_connection() as conn:
        lesson_row = conn.execute(
            """
            SELECT * FROM lessons
            WHERE image_id = ? AND prompt_version = ? AND readable = 1
            """,
            (image_id, prompt_version),
        ).fetchone()
        if lesson_row is None:
            return None
        return _load_lesson_from_row(conn, lesson_row)


def save_lesson_with_concepts(
    *,
    image_id: str,
    subject_name: str,
    chapter_or_topic: str,
    chapter_overview: str,
    message: str,
    model_used: str,
    prompt_version: str,
    lesson_translations: dict[str, LocalizedLessonFields],
    concepts: list[CachedConceptRecord],
) -> CachedLessonRecord | None:
    """Persist a readable multilingual lesson, concepts, translations, and videos atomically."""
    if not concepts:
        return None
    if not _has_complete_lesson_translations(lesson_translations):
        raise ValueError("Incomplete lesson translations: all of en, hi, gu are required.")

    now = _utc_now_iso()
    lesson_id = uuid.uuid4().hex

    lesson_trans_rows: list[tuple[str, str, str, str, str, str, str]] = [
        (
            uuid.uuid4().hex,
            lesson_id,
            lang,
            lesson_translations[lang].subject_name.strip(),
            lesson_translations[lang].chapter_or_topic.strip(),
            lesson_translations[lang].chapter_overview.strip(),
            now,
        )
        for lang in SUPPORTED_LANGUAGES
    ]

    concept_rows_data: list[tuple[str, str, int, str, str, str, str, str, str]] = []
    concept_trans_rows: list[tuple[str, str, str, str, str, str, str, str]] = []
    concept_spec_rows: list[tuple[str, str, str, str, str, str]] = []
    video_rows_data: list[tuple[str, str, str, str, str]] = []
    saved_concepts: list[CachedConceptRecord] = []

    for idx, concept in enumerate(concepts):
        if not _has_complete_concept_translations(concept.translations):
            raise ValueError(
                f"Incomplete concept translations at index {idx}: all of en, hi, gu are required."
            )

        concept_id = uuid.uuid4().hex
        canonical_en = (concept.canonical_title_en or concept.translations["en"].title).strip()
        video_url = concept.video_url or resolve_static_video_url(canonical_en)
        video_source = (
            concept.video_source
            if concept.video_source is not None
            else ("static" if video_url is not None else None)
        )
        video_status = "ready" if video_url is not None else None
        en_fields = concept.translations["en"]

        concept_rows_data.append(
            (
                concept_id,
                lesson_id,
                idx,
                canonical_en,
                en_fields.explanation.strip(),
                en_fields.real_life_example.strip(),
                en_fields.story_narration.strip(),
                json.dumps(concept.suggested_characters),
                json.dumps(concept.suggested_scenes),
            )
        )

        cleaned_translations: dict[str, LocalizedConceptFields] = {}
        for lang in SUPPORTED_LANGUAGES:
            loc = concept.translations[lang]
            cleaned = LocalizedConceptFields(
                title=loc.title.strip(),
                explanation=loc.explanation.strip(),
                real_life_example=loc.real_life_example.strip(),
                story_narration=loc.story_narration.strip(),
            )
            cleaned_translations[lang] = cleaned
            concept_trans_rows.append(
                (
                    uuid.uuid4().hex,
                    concept_id,
                    lang,
                    cleaned.title,
                    cleaned.explanation,
                    cleaned.real_life_example,
                    cleaned.story_narration,
                    now,
                )
            )

        if (
            concept.animation_spec is not None
            or concept.interactive_activity is not None
            or concept.qa_items
            or concept.micro_beats is not None
        ):
            concept_spec_rows.append(
                (
                    concept_id,
                    json.dumps(concept.animation_spec or {}),
                    json.dumps(concept.interactive_activity or {}),
                    json.dumps(concept.qa_items or []),
                    json.dumps(concept.micro_beats or {}),
                    now,
                )
            )

        if video_url is not None:
            video_rows_data.append(
                (uuid.uuid4().hex, concept_id, video_url, now, now)
            )

        saved_concepts.append(
            CachedConceptRecord(
                concept_id=concept_id,
                canonical_title_en=canonical_en,
                title=cleaned_translations["en"].title,
                explanation=cleaned_translations["en"].explanation,
                real_life_example=cleaned_translations["en"].real_life_example,
                story_narration=cleaned_translations["en"].story_narration,
                suggested_characters=concept.suggested_characters,
                suggested_scenes=concept.suggested_scenes,
                translations=cleaned_translations,
                video_url=video_url,
                video_source=video_source,
                video_status=video_status,
                animation_spec=concept.animation_spec,
                interactive_activity=concept.interactive_activity,
                qa_items=list(concept.qa_items),
                micro_beats=concept.micro_beats,
            )
        )

    with get_connection() as conn:
        try:
            with conn:
                conn.execute(
                    """
                    INSERT INTO lessons (
                        id, image_id, readable, subject_name,
                        chapter_or_topic, chapter_overview, message,
                        model_used, prompt_version, created_at
                    ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        lesson_id,
                        image_id,
                        subject_name.strip(),
                        chapter_or_topic.strip(),
                        chapter_overview.strip(),
                        message,
                        model_used,
                        prompt_version,
                        now,
                    ),
                )

                conn.executemany(
                    """
                    INSERT INTO lesson_translations (
                        id, lesson_id, language_code, subject_name,
                        chapter_or_topic, chapter_overview, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    lesson_trans_rows,
                )

                conn.executemany(
                    """
                    INSERT INTO concepts (
                        id, lesson_id, concept_order, title,
                        explanation, real_life_example, story_narration,
                        suggested_characters_json, suggested_scenes_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    concept_rows_data,
                )

                conn.executemany(
                    """
                    INSERT INTO concept_translations (
                        id, concept_id, language_code, title,
                        explanation, real_life_example, story_narration, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    concept_trans_rows,
                )

                if concept_spec_rows:
                    conn.executemany(
                        """
                        INSERT INTO concept_learning_specs (
                            concept_id, animation_spec_json, interactive_activity_json,
                            qa_items_json, micro_beats_json, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        concept_spec_rows,
                    )

                if video_rows_data:
                    conn.executemany(
                        """
                        INSERT INTO videos (
                            id, concept_id, video_url, source, status, created_at, updated_at
                        ) VALUES (?, ?, ?, 'static', 'ready', ?, ?)
                        """,
                        video_rows_data,
                    )
        except sqlite3.IntegrityError:
            # Another concurrent request already persisted this (image_id, prompt_version).
            return get_cached_lesson(image_id, prompt_version)

    return CachedLessonRecord(
        id=lesson_id,
        image_id=image_id,
        subject_name=lesson_translations["en"].subject_name.strip(),
        chapter_or_topic=lesson_translations["en"].chapter_or_topic.strip(),
        chapter_overview=lesson_translations["en"].chapter_overview.strip(),
        message=message,
        model_used=model_used,
        prompt_version=prompt_version,
        translations={
            lang: LocalizedLessonFields(
                subject_name=lesson_translations[lang].subject_name.strip(),
                chapter_or_topic=lesson_translations[lang].chapter_or_topic.strip(),
                chapter_overview=lesson_translations[lang].chapter_overview.strip(),
            )
            for lang in SUPPORTED_LANGUAGES
        },
        concepts=saved_concepts,
    )


def try_acquire_analysis_job(
    image_id: str,
    prompt_version: str,
    *,
    lease_seconds: float = 70.0,
) -> tuple[bool, AnalysisJobRecord | None]:
    """Atomically acquire a processing lease unless active or in retry cooldown."""
    now = _utc_now()
    now_iso = now.isoformat()
    expires_iso = (now + timedelta(seconds=lease_seconds)).isoformat()

    with get_connection() as conn:
        conn.isolation_level = None
        conn.execute("BEGIN IMMEDIATE;")
        try:
            row = conn.execute(
                """
                SELECT *
                FROM analysis_jobs
                WHERE image_id = ? AND prompt_version = ?
                """,
                (image_id, prompt_version),
            ).fetchone()

            if row is not None:
                existing = AnalysisJobRecord(
                    image_id=row["image_id"],
                    prompt_version=row["prompt_version"],
                    status=row["status"],
                    started_at=row["started_at"],
                    updated_at=row["updated_at"],
                    expires_at=row["expires_at"],
                    failure_count=row["failure_count"],
                    retry_after=row["retry_after"],
                    error_detail=row["error_detail"],
                )
                if existing.status == "processing" and existing.expires_at > now_iso:
                    conn.execute("ROLLBACK;")
                    return False, existing
                if (
                    existing.status == "failed"
                    and existing.retry_after is not None
                    and existing.retry_after > now_iso
                ):
                    conn.execute("ROLLBACK;")
                    return False, existing

            conn.execute(
                """
                INSERT INTO analysis_jobs (
                    image_id, prompt_version, status,
                    started_at, updated_at, expires_at,
                    failure_count, retry_after, error_detail
                ) VALUES (?, ?, 'processing', ?, ?, ?, 0, NULL, NULL)
                ON CONFLICT (image_id, prompt_version) DO UPDATE SET
                    status = 'processing',
                    started_at = excluded.started_at,
                    updated_at = excluded.updated_at,
                    expires_at = excluded.expires_at,
                    retry_after = NULL,
                    error_detail = NULL
                """,
                (image_id, prompt_version, now_iso, now_iso, expires_iso),
            )
            conn.execute("COMMIT;")
            return True, None
        except Exception:
            if conn.in_transaction:
                conn.execute("ROLLBACK;")
            raise


def get_analysis_job(
    image_id: str,
    prompt_version: str,
) -> AnalysisJobRecord | None:
    """Return the persisted analysis job row if one exists."""
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT * FROM analysis_jobs
            WHERE image_id = ? AND prompt_version = ?
            """,
            (image_id, prompt_version),
        ).fetchone()
        if row is None:
            return None
        return AnalysisJobRecord(
            image_id=row["image_id"],
            prompt_version=row["prompt_version"],
            status=row["status"],
            started_at=row["started_at"],
            updated_at=row["updated_at"],
            expires_at=row["expires_at"],
            failure_count=row["failure_count"],
            retry_after=row["retry_after"],
            error_detail=row["error_detail"],
        )


def mark_analysis_job_completed(image_id: str, prompt_version: str) -> None:
    """Mark an analysis job as completed and reset failure counters."""
    now_iso = _utc_now_iso()
    with get_connection() as conn:
        with conn:
            conn.execute(
                """
                UPDATE analysis_jobs
                SET status = 'completed',
                    updated_at = ?,
                    expires_at = ?,
                    failure_count = 0,
                    retry_after = NULL,
                    error_detail = NULL
                WHERE image_id = ? AND prompt_version = ?
                """,
                (now_iso, now_iso, image_id, prompt_version),
            )


def mark_analysis_job_failed(
    image_id: str,
    prompt_version: str,
    *,
    error_detail: str | None = None,
    cooldown_seconds: float = 0.0,
) -> None:
    """Release a processing lease on failure and apply optional retry cooldown."""
    now = _utc_now()
    now_iso = now.isoformat()
    retry_after_iso = (
        (now + timedelta(seconds=cooldown_seconds)).isoformat()
        if cooldown_seconds > 0
        else None
    )
    with get_connection() as conn:
        with conn:
            conn.execute(
                """
                UPDATE analysis_jobs
                SET status = 'failed',
                    updated_at = ?,
                    expires_at = ?,
                    failure_count = failure_count + 1,
                    retry_after = ?,
                    error_detail = ?
                WHERE image_id = ? AND prompt_version = ?
                """,
                (
                    now_iso,
                    now_iso,
                    retry_after_iso,
                    error_detail,
                    image_id,
                    prompt_version,
                ),
            )


@dataclass(frozen=True)
class ModelCooldownRecord:
    """Persisted temporary cooldown state for a Gemini model."""

    model_name: str
    category: str
    error_detail: str
    consecutive_failures: int
    cooldown_until: str
    updated_at: str


def get_active_model_cooldowns() -> dict[str, ModelCooldownRecord]:
    """Return models whose temporary cooldown window has not yet expired."""
    now_iso = _utc_now_iso()
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT model_name, category, error_detail, consecutive_failures,
                   cooldown_until, updated_at
            FROM model_cooldowns
            WHERE cooldown_until > ?
            """,
            (now_iso,),
        ).fetchall()
    return {
        row["model_name"]: ModelCooldownRecord(
            model_name=row["model_name"],
            category=row["category"],
            error_detail=row["error_detail"],
            consecutive_failures=row["consecutive_failures"],
            cooldown_until=row["cooldown_until"],
            updated_at=row["updated_at"],
        )
        for row in rows
    }


def set_model_cooldown(
    model_name: str,
    category: str,
    error_detail: str,
    cooldown_seconds: float,
) -> ModelCooldownRecord:
    """Persist a bounded temporary cooldown window for `model_name` across restarts."""
    now = _utc_now()
    now_iso = now.isoformat()
    safe_seconds = max(1.0, float(cooldown_seconds))
    until_iso = (now + timedelta(seconds=safe_seconds)).isoformat()
    with get_connection() as conn:
        with conn:
            conn.execute(
                """
                INSERT INTO model_cooldowns (
                    model_name, category, error_detail, consecutive_failures,
                    cooldown_until, updated_at
                ) VALUES (?, ?, ?, 1, ?, ?)
                ON CONFLICT(model_name) DO UPDATE SET
                    category = excluded.category,
                    error_detail = excluded.error_detail,
                    consecutive_failures = model_cooldowns.consecutive_failures + 1,
                    cooldown_until = CASE
                        WHEN excluded.cooldown_until > model_cooldowns.cooldown_until
                        THEN excluded.cooldown_until
                        ELSE model_cooldowns.cooldown_until
                    END,
                    updated_at = excluded.updated_at
                """,
                (model_name, category, error_detail[:400], until_iso, now_iso),
            )
            row = conn.execute(
                """
                SELECT model_name, category, error_detail, consecutive_failures,
                       cooldown_until, updated_at
                FROM model_cooldowns
                WHERE model_name = ?
                """,
                (model_name,),
            ).fetchone()
    assert row is not None
    return ModelCooldownRecord(
        model_name=row["model_name"],
        category=row["category"],
        error_detail=row["error_detail"],
        consecutive_failures=row["consecutive_failures"],
        cooldown_until=row["cooldown_until"],
        updated_at=row["updated_at"],
    )


def clear_model_cooldown(model_name: str) -> None:
    """Remove any active cooldown for `model_name` after a successful request."""
    with get_connection() as conn:
        with conn:
            conn.execute(
                "DELETE FROM model_cooldowns WHERE model_name = ?",
                (model_name,),
            )


def clear_all_model_cooldowns() -> None:
    """Clear all stored Gemini model cooldown entries."""
    with get_connection() as conn:
        with conn:
            conn.execute("DELETE FROM model_cooldowns")


def _row_to_concept_audio(row: sqlite3.Row) -> ConceptAudioRecord:
    return ConceptAudioRecord(
        id=row["id"],
        concept_id=row["concept_id"],
        language_code=row["language_code"],
        section=row["section"],
        text_sha256=row["text_sha256"],
        voice_name=row["voice_name"],
        model_used=row["model_used"],
        mime_type=row["mime_type"],
        audio_rel_path=row["audio_rel_path"],
        size_bytes=row["size_bytes"],
        created_at=row["created_at"],
        last_accessed_at=row["last_accessed_at"],
    )


def get_concept_localized_text(
    concept_id: str,
    language_code: str,
) -> LocalizedConceptFields | None:
    """Fetch stored localized concept text for one concept and language."""
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT title, explanation, real_life_example, story_narration
            FROM concept_translations
            WHERE concept_id = ? AND language_code = ?
            """,
            (concept_id, language_code),
        ).fetchone()
        if row is not None:
            return LocalizedConceptFields(
                title=row["title"],
                explanation=row["explanation"],
                real_life_example=row["real_life_example"],
                story_narration=row["story_narration"],
            )

        if language_code == "en":
            fallback = conn.execute(
                """
                SELECT title, explanation, real_life_example, story_narration
                FROM concepts
                WHERE id = ?
                """,
                (concept_id,),
            ).fetchone()
            if fallback is not None:
                return LocalizedConceptFields(
                    title=fallback["title"],
                    explanation=fallback["explanation"],
                    real_life_example=fallback["real_life_example"],
                    story_narration=fallback["story_narration"],
                )

    return None


def get_concept_audio(
    *,
    concept_id: str,
    language_code: str,
    section: str,
    text_sha256: str,
    voice_name: str,
    model_used: str,
) -> ConceptAudioRecord | None:
    """Look up a cached audio record by exact narration key."""
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT *
            FROM concept_audio
            WHERE concept_id = ?
              AND language_code = ?
              AND section = ?
              AND text_sha256 = ?
              AND voice_name = ?
              AND model_used = ?
            """,
            (
                concept_id,
                language_code,
                section,
                text_sha256,
                voice_name,
                model_used,
            ),
        ).fetchone()
        return _row_to_concept_audio(row) if row is not None else None


def get_concept_audio_by_id(audio_id: str) -> ConceptAudioRecord | None:
    """Look up a stored audio record by primary ID."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM concept_audio WHERE id = ?",
            (audio_id,),
        ).fetchone()
        return _row_to_concept_audio(row) if row is not None else None


def save_concept_audio(
    *,
    concept_id: str,
    language_code: str,
    section: str,
    text_sha256: str,
    voice_name: str,
    model_used: str,
    mime_type: str,
    audio_rel_path: str,
    size_bytes: int,
    audio_id: str | None = None,
) -> ConceptAudioRecord:
    """Persist generated narration metadata atomically, resolving races cleanly."""
    now = _utc_now_iso()
    record_id = audio_id or uuid.uuid4().hex
    with get_connection() as conn:
        try:
            with conn:
                conn.execute(
                    """
                    INSERT INTO concept_audio (
                        id, concept_id, language_code, section,
                        text_sha256, voice_name, model_used,
                        mime_type, audio_rel_path, size_bytes,
                        created_at, last_accessed_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        record_id,
                        concept_id,
                        language_code,
                        section,
                        text_sha256,
                        voice_name,
                        model_used,
                        mime_type,
                        audio_rel_path,
                        size_bytes,
                        now,
                        now,
                    ),
                )
        except sqlite3.IntegrityError:
            existing = conn.execute(
                """
                SELECT *
                FROM concept_audio
                WHERE concept_id = ?
                  AND language_code = ?
                  AND section = ?
                  AND text_sha256 = ?
                  AND voice_name = ?
                  AND model_used = ?
                """,
                (
                    concept_id,
                    language_code,
                    section,
                    text_sha256,
                    voice_name,
                    model_used,
                ),
            ).fetchone()
            if existing is not None:
                return _row_to_concept_audio(existing)
            raise

        created = conn.execute(
            "SELECT * FROM concept_audio WHERE id = ?",
            (record_id,),
        ).fetchone()
        assert created is not None
        return _row_to_concept_audio(created)


def touch_audio_access(audio_id: str) -> None:
    """Update last_accessed_at when serving a cached audio clip."""
    now = _utc_now_iso()
    with get_connection() as conn:
        with conn:
            conn.execute(
                "UPDATE concept_audio SET last_accessed_at = ? WHERE id = ?",
                (now, audio_id),
            )


def delete_concept_audio_by_id(audio_id: str) -> None:
    """Remove a stale audio row when its underlying file is missing or corrupt."""
    with get_connection() as conn:
        with conn:
            conn.execute("DELETE FROM concept_audio WHERE id = ?", (audio_id,))


def _row_to_generated_video(row: sqlite3.Row) -> GeneratedVideoRecord:
    return GeneratedVideoRecord(
        id=row["id"],
        concept_id=row["concept_id"],
        content_sha256=row["content_sha256"],
        template_name=row["template_name"],
        duration_sec=float(row["duration_sec"]),
        file_rel_path=row["file_rel_path"],
        mime_type=row["mime_type"],
        size_bytes=int(row["size_bytes"]),
        status=row["status"],
        error_detail=row["error_detail"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def get_concept_video_context(concept_id: str) -> ConceptVideoContext | None:
    """Load canonical English concept text, subject, characters, and scenes from SQLite."""
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT
                c.id AS concept_id,
                c.lesson_id AS lesson_id,
                c.title AS title,
                c.explanation AS explanation,
                c.real_life_example AS real_life_example,
                c.story_narration AS story_narration,
                c.suggested_characters_json AS suggested_characters_json,
                c.suggested_scenes_json AS suggested_scenes_json,
                s.animation_spec_json AS animation_spec_json,
                l.subject_name AS subject_name,
                l.chapter_or_topic AS chapter_or_topic
            FROM concepts c
            JOIN lessons l ON l.id = c.lesson_id
            LEFT JOIN concept_learning_specs s ON s.concept_id = c.id
            WHERE c.id = ?
            """,
            (concept_id,),
        ).fetchone()
        if row is None:
            return None

        raw_spec = row["animation_spec_json"]
        parsed_spec = json.loads(raw_spec) if raw_spec else None
        return ConceptVideoContext(
            concept_id=row["concept_id"],
            lesson_id=row["lesson_id"],
            subject_name=row["subject_name"],
            chapter_or_topic=row["chapter_or_topic"],
            title=row["title"],
            explanation=row["explanation"],
            real_life_example=row["real_life_example"],
            story_narration=row["story_narration"],
            suggested_characters=json.loads(row["suggested_characters_json"] or "[]"),
            suggested_scenes=json.loads(row["suggested_scenes_json"] or "[]"),
            animation_spec=parsed_spec if parsed_spec else None,
        )


def get_generated_video_by_concept(concept_id: str) -> GeneratedVideoRecord | None:
    """Fetch a generated_videos row by canonical concept ID."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM generated_videos WHERE concept_id = ?",
            (concept_id,),
        ).fetchone()
        return _row_to_generated_video(row) if row is not None else None


def get_generated_video_by_id(video_id: str) -> GeneratedVideoRecord | None:
    """Fetch a generated_videos row by primary video ID."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM generated_videos WHERE id = ?",
            (video_id,),
        ).fetchone()
        return _row_to_generated_video(row) if row is not None else None


def try_acquire_video_generation(
    *,
    concept_id: str,
    content_sha256: str,
    template_name: str,
    duration_sec: float,
    file_rel_path: str,
    video_id: str | None = None,
    stale_after_seconds: float = 120.0,
) -> tuple[bool, GeneratedVideoRecord | None]:
    """Atomically acquire a video generation slot unless already ready/generating."""
    now = _utc_now()
    now_iso = now.isoformat()
    stale_cutoff_iso = (now - timedelta(seconds=stale_after_seconds)).isoformat()
    next_id = video_id or uuid.uuid4().hex

    with get_connection() as conn:
        conn.isolation_level = None
        conn.execute("BEGIN IMMEDIATE;")
        try:
            row = conn.execute(
                "SELECT * FROM generated_videos WHERE concept_id = ?",
                (concept_id,),
            ).fetchone()
            if row is not None:
                existing = _row_to_generated_video(row)
                if existing.status == "generating" and existing.updated_at > stale_cutoff_iso:
                    conn.execute("ROLLBACK;")
                    return False, existing
                if existing.status == "ready" and existing.content_sha256 == content_sha256:
                    conn.execute("ROLLBACK;")
                    return False, existing
                # Reuse existing primary ID so URL stays stable on regeneration/retry if desired,
                # or use a fresh ID to ensure browser cache busting on retry/content change.

            conn.execute(
                """
                INSERT INTO generated_videos (
                    id, concept_id, content_sha256, template_name,
                    duration_sec, file_rel_path, mime_type, size_bytes,
                    status, error_detail, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'video/mp4', 0, 'generating', NULL, ?, ?)
                ON CONFLICT (concept_id) DO UPDATE SET
                    id = excluded.id,
                    content_sha256 = excluded.content_sha256,
                    template_name = excluded.template_name,
                    duration_sec = excluded.duration_sec,
                    file_rel_path = excluded.file_rel_path,
                    mime_type = 'video/mp4',
                    size_bytes = 0,
                    status = 'generating',
                    error_detail = NULL,
                    updated_at = excluded.updated_at
                """,
                (
                    next_id,
                    concept_id,
                    content_sha256,
                    template_name,
                    duration_sec,
                    file_rel_path,
                    now_iso,
                    now_iso,
                ),
            )
            created = conn.execute(
                "SELECT * FROM generated_videos WHERE concept_id = ?",
                (concept_id,),
            ).fetchone()
            conn.execute("COMMIT;")
            assert created is not None
            return True, _row_to_generated_video(created)
        except Exception:
            if conn.in_transaction:
                conn.execute("ROLLBACK;")
            raise


def mark_video_generation_ready(
    *,
    concept_id: str,
    video_id: str,
    content_sha256: str,
    template_name: str,
    duration_sec: float,
    file_rel_path: str,
    size_bytes: int,
    video_url: str,
) -> GeneratedVideoRecord:
    """Persist completed generated video metadata in both generated_videos and videos."""
    now_iso = _utc_now_iso()
    with get_connection() as conn:
        with conn:
            conn.execute(
                """
                INSERT INTO generated_videos (
                    id, concept_id, content_sha256, template_name,
                    duration_sec, file_rel_path, mime_type, size_bytes,
                    status, error_detail, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'video/mp4', ?, 'ready', NULL, ?, ?)
                ON CONFLICT (concept_id) DO UPDATE SET
                    id = excluded.id,
                    content_sha256 = excluded.content_sha256,
                    template_name = excluded.template_name,
                    duration_sec = excluded.duration_sec,
                    file_rel_path = excluded.file_rel_path,
                    mime_type = 'video/mp4',
                    size_bytes = excluded.size_bytes,
                    status = 'ready',
                    error_detail = NULL,
                    updated_at = excluded.updated_at
                """,
                (
                    video_id,
                    concept_id,
                    content_sha256,
                    template_name,
                    duration_sec,
                    file_rel_path,
                    size_bytes,
                    now_iso,
                    now_iso,
                ),
            )
            conn.execute(
                """
                INSERT INTO videos (
                    id, concept_id, video_url, source, status, created_at, updated_at
                ) VALUES (?, ?, ?, 'generated', 'ready', ?, ?)
                ON CONFLICT (concept_id) DO UPDATE SET
                    video_url = excluded.video_url,
                    source = 'generated',
                    status = 'ready',
                    updated_at = excluded.updated_at
                """,
                (video_id, concept_id, video_url, now_iso, now_iso),
            )
            row = conn.execute(
                "SELECT * FROM generated_videos WHERE concept_id = ?",
                (concept_id,),
            ).fetchone()
            assert row is not None
            return _row_to_generated_video(row)


def mark_video_generation_failed(
    *,
    concept_id: str,
    error_detail: str,
) -> None:
    """Record a failed video generation attempt cleanly without leaving it stuck."""
    now_iso = _utc_now_iso()
    with get_connection() as conn:
        with conn:
            conn.execute(
                """
                UPDATE generated_videos
                SET status = 'failed',
                    error_detail = ?,
                    updated_at = ?
                WHERE concept_id = ?
                """,
                (error_detail, now_iso, concept_id),
            )


def _hydrate_chapter_record(
    conn: sqlite3.Connection,
    chapter_row: sqlite3.Row,
) -> CachedChapterRecord | None:
    lesson_row = conn.execute(
        "SELECT * FROM lessons WHERE id = ? AND readable = 1",
        (chapter_row["lesson_id"],),
    ).fetchone()
    if lesson_row is None:
        return None
    lesson = _load_lesson_from_row(conn, lesson_row)
    if lesson is None:
        return None

    page_rows = conn.execute(
        """
        SELECT
            cp.id, cp.chapter_id, cp.image_id, cp.page_order, cp.created_at,
            i.original_filename, i.mime_type
        FROM chapter_pages cp
        JOIN images i ON i.id = cp.image_id
        WHERE cp.chapter_id = ?
        ORDER BY cp.page_order ASC
        """,
        (chapter_row["id"],),
    ).fetchall()
    pages = [
        ChapterPageRecord(
            id=p["id"],
            chapter_id=p["chapter_id"],
            image_id=p["image_id"],
            page_order=p["page_order"],
            original_filename=p["original_filename"],
            mime_type=p["mime_type"],
            created_at=p["created_at"],
        )
        for p in page_rows
    ]
    return CachedChapterRecord(
        id=chapter_row["id"],
        chapter_hash=chapter_row["chapter_hash"],
        prompt_version=chapter_row["prompt_version"],
        lesson_id=chapter_row["lesson_id"],
        primary_image_id=chapter_row["primary_image_id"],
        is_builtin=bool(chapter_row["is_builtin"]),
        created_at=chapter_row["created_at"],
        last_opened_at=chapter_row["last_opened_at"],
        pages=pages,
        lesson=lesson,
    )


def ensure_builtin_chapter_entry(
    *,
    chapter_id: str,
    chapter_hash: str,
    prompt_version: str,
    lesson_id: str,
    primary_image_id: str,
) -> None:
    """Idempotently register a permanent built-in chapter in chapters and chapter_pages."""
    now_iso = _utc_now_iso()
    with get_connection() as conn:
        with conn:
            conn.execute(
                """
                INSERT OR IGNORE INTO chapters (
                    id, chapter_hash, prompt_version, lesson_id,
                    primary_image_id, is_builtin, page_count, created_at, last_opened_at
                ) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)
                """,
                (
                    chapter_id,
                    chapter_hash,
                    prompt_version,
                    lesson_id,
                    primary_image_id,
                    now_iso,
                    now_iso,
                ),
            )
            conn.execute(
                """
                INSERT OR IGNORE INTO chapter_pages (
                    id, chapter_id, image_id, page_order, created_at
                ) VALUES (?, ?, ?, 0, ?)
                """,
                (uuid.uuid4().hex, chapter_id, primary_image_id, now_iso),
            )


def get_cached_chapter_by_hash(
    chapter_hash: str,
    prompt_version: str,
) -> CachedChapterRecord | None:
    """Retrieve a cached chapter bundle by its ordered-pages SHA-256 hash."""
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT * FROM chapters
            WHERE chapter_hash = ? AND prompt_version = ?
            """,
            (chapter_hash, prompt_version),
        ).fetchone()
        if row is None:
            return None
        return _hydrate_chapter_record(conn, row)


def get_cached_chapter_by_id(
    chapter_id: str,
    *,
    touch_opened: bool = False,
) -> CachedChapterRecord | None:
    """Retrieve a cached chapter bundle by chapter_id."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM chapters WHERE id = ?",
            (chapter_id,),
        ).fetchone()
        if row is None:
            return None
        record = _hydrate_chapter_record(conn, row)
        if record is not None and touch_opened:
            now_iso = _utc_now_iso()
            with conn:
                conn.execute(
                    "UPDATE chapters SET last_opened_at = ? WHERE id = ?",
                    (now_iso, chapter_id),
                )
        return record


def list_chapters() -> list[ChapterSummaryRecord]:
    """List all saved chapters ordered with built-in Chapter 3 first, then newest uploaded."""
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT
                c.*,
                l.subject_name,
                l.chapter_or_topic,
                l.chapter_overview,
                (SELECT COUNT(*) FROM concepts cp WHERE cp.lesson_id = l.id) AS concept_count
            FROM chapters c
            JOIN lessons l ON l.id = c.lesson_id
            WHERE l.readable = 1
            ORDER BY c.is_builtin DESC, c.created_at DESC
            """
        ).fetchall()
        if not rows:
            return []

        lesson_ids = [r["lesson_id"] for r in rows]
        placeholders = ",".join("?" for _ in lesson_ids)
        tr_rows = conn.execute(
            f"""
            SELECT lesson_id, language_code, subject_name, chapter_or_topic, chapter_overview
            FROM lesson_translations
            WHERE lesson_id IN ({placeholders})
            """,
            lesson_ids,
        ).fetchall()
        tr_by_lesson: dict[str, dict[str, LocalizedLessonFields]] = {
            lid: {} for lid in lesson_ids
        }
        for tr in tr_rows:
            tr_by_lesson[tr["lesson_id"]][tr["language_code"]] = LocalizedLessonFields(
                subject_name=tr["subject_name"],
                chapter_or_topic=tr["chapter_or_topic"],
                chapter_overview=tr["chapter_overview"],
            )

        summaries: list[ChapterSummaryRecord] = []
        for r in rows:
            translations = tr_by_lesson.get(r["lesson_id"], {})
            if not _has_complete_lesson_translations(translations):
                continue
            summaries.append(
                ChapterSummaryRecord(
                    id=r["id"],
                    chapter_hash=r["chapter_hash"],
                    prompt_version=r["prompt_version"],
                    lesson_id=r["lesson_id"],
                    primary_image_id=r["primary_image_id"],
                    is_builtin=bool(r["is_builtin"]),
                    page_count=r["page_count"],
                    subject_name=translations["en"].subject_name,
                    chapter_or_topic=translations["en"].chapter_or_topic,
                    chapter_overview=translations["en"].chapter_overview,
                    translations=translations,
                    concept_count=int(r["concept_count"]),
                    created_at=r["created_at"],
                    last_opened_at=r["last_opened_at"],
                )
            )
        return summaries


def attach_existing_lesson_as_chapter(
    *,
    chapter_hash: str,
    prompt_version: str,
    lesson_id: str,
    page_image_ids: list[str],
) -> CachedChapterRecord | None:
    """Idempotently create a chapters + chapter_pages entry pointing to an existing lesson."""
    if not page_image_ids:
        return None
    now_iso = _utc_now_iso()
    chapter_id = uuid.uuid4().hex
    with get_connection() as conn:
        try:
            with conn:
                conn.execute(
                    """
                    INSERT INTO chapters (
                        id, chapter_hash, prompt_version, lesson_id,
                        primary_image_id, is_builtin, page_count, created_at, last_opened_at
                    ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)
                    """,
                    (
                        chapter_id,
                        chapter_hash,
                        prompt_version,
                        lesson_id,
                        page_image_ids[0],
                        len(page_image_ids),
                        now_iso,
                        now_iso,
                    ),
                )
                conn.executemany(
                    """
                    INSERT INTO chapter_pages (
                        id, chapter_id, image_id, page_order, created_at
                    ) VALUES (?, ?, ?, ?, ?)
                    """,
                    [
                        (uuid.uuid4().hex, chapter_id, img_id, idx, now_iso)
                        for idx, img_id in enumerate(page_image_ids)
                    ],
                )
        except sqlite3.IntegrityError:
            return get_cached_chapter_by_hash(chapter_hash, prompt_version)
    return get_cached_chapter_by_hash(chapter_hash, prompt_version)


def save_chapter_bundle(
    *,
    chapter_hash: str,
    page_image_ids: list[str],
    subject_name: str,
    chapter_or_topic: str,
    chapter_overview: str,
    message: str,
    model_used: str,
    prompt_version: str,
    lesson_translations: dict[str, LocalizedLessonFields],
    concepts: list[CachedConceptRecord],
) -> CachedChapterRecord | None:
    """Atomically save a multi-page chapter, its lesson, concepts, translations, and specs."""
    if not page_image_ids or not concepts:
        return None
    if not _has_complete_lesson_translations(lesson_translations):
        raise ValueError("Incomplete lesson translations: all of en, hi, gu are required.")

    primary_image_id = page_image_ids[0]

    # Single-page chapter: if that image already has a cached lesson, attach cleanly without duplicating.
    if len(page_image_ids) == 1:
        existing_single = get_cached_lesson(primary_image_id, prompt_version)
        if existing_single is not None:
            return attach_existing_lesson_as_chapter(
                chapter_hash=chapter_hash,
                prompt_version=prompt_version,
                lesson_id=existing_single.id,
                page_image_ids=page_image_ids,
            )

    # Determine which images.id lessons.image_id should reference so multi-page chapters never
    # collide with UNIQUE(image_id, prompt_version) if page 0 was also analyzed standalone earlier.
    with get_connection() as conn:
        existing_for_primary = conn.execute(
            "SELECT id FROM lessons WHERE image_id = ? AND prompt_version = ?",
            (primary_image_id, prompt_version),
        ).fetchone()
        primary_img_row = conn.execute(
            "SELECT * FROM images WHERE id = ?",
            (primary_image_id,),
        ).fetchone()

    if primary_img_row is None:
        return None

    lesson_image_id = primary_image_id
    if existing_for_primary is not None:
        bundle_sha_key = f"bundle:{chapter_hash}"
        with get_connection() as conn:
            with conn:
                existing_bundle_img = conn.execute(
                    "SELECT id FROM images WHERE sha256 = ?",
                    (bundle_sha_key,),
                ).fetchone()
                if existing_bundle_img is not None:
                    lesson_image_id = existing_bundle_img["id"]
                else:
                    lesson_image_id = uuid.uuid4().hex
                    now_iso = _utc_now_iso()
                    conn.execute(
                        """
                        INSERT INTO images (
                            id, sha256, original_filename, mime_type,
                            extension, size_bytes, storage_rel_path,
                            created_at, last_accessed_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            lesson_image_id,
                            bundle_sha_key,
                            primary_img_row["original_filename"],
                            primary_img_row["mime_type"],
                            primary_img_row["extension"],
                            primary_img_row["size_bytes"],
                            primary_img_row["storage_rel_path"],
                            now_iso,
                            now_iso,
                        ),
                    )

    saved_lesson = save_lesson_with_concepts(
        image_id=lesson_image_id,
        subject_name=subject_name,
        chapter_or_topic=chapter_or_topic,
        chapter_overview=chapter_overview,
        message=message,
        model_used=model_used,
        prompt_version=prompt_version,
        lesson_translations=lesson_translations,
        concepts=concepts,
    )
    if saved_lesson is None:
        return None

    return attach_existing_lesson_as_chapter(
        chapter_hash=chapter_hash,
        prompt_version=prompt_version,
        lesson_id=saved_lesson.id,
        page_image_ids=page_image_ids,
    )
