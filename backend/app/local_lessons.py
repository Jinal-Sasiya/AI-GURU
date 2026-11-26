"""Permanent local Chapter 3 (Addition) lesson loader and SQLite seeder."""

from __future__ import annotations

import hashlib
import json
import uuid
from functools import lru_cache
from pathlib import Path

from app.config import BACKEND_ROOT, settings
from app.db import (
    SUPPORTED_LANGUAGES,
    CachedLessonRecord,
    _utc_now_iso,
    ensure_builtin_chapter_entry,
    get_cached_lesson,
    get_connection,
    get_image_by_id,
    get_image_by_sha256,
)

CHAPTER3_CHAPTER_ID = "chapter-3-addition"
CHAPTER3_DATASET_PATH = (
    BACKEND_ROOT / "app" / "seed_data" / "chapter3_addition.json"
)
CHAPTER3_DEFAULT_PREVIEW_IMAGE = (
    BACKEND_ROOT.parent / "frontend" / "public" / "lessons" / "chapter3-addition.png"
)


@lru_cache(maxsize=1)
def load_chapter3_dataset() -> dict:
    """Load the immutable local Chapter 3 JSON lesson bundle from disk."""
    return json.loads(CHAPTER3_DATASET_PATH.read_text(encoding="utf-8"))


def is_chapter3_image(image_id: str) -> bool:
    """Return True when image_id belongs to the stored local Chapter 3 dataset."""
    dataset = load_chapter3_dataset()
    if image_id == dataset["image_id"]:
        return True
    record = get_image_by_id(image_id)
    if record is None:
        return False
    return record.sha256 in set(dataset.get("known_image_sha256s", []))


def ensure_local_chapter3_lesson() -> CachedLessonRecord:
    """Ensure the permanent Chapter 3 Addition lesson exists in SQLite without calling Gemini."""
    dataset = load_chapter3_dataset()
    lesson_id: str = dataset["lesson_id"]
    image_id: str = dataset["image_id"]
    prompt_version: str = dataset["prompt_version"]
    model_used: str = dataset["model_used"]
    message: str = dataset["message"]
    en_lesson = dataset["translations"]["en"]
    now = _utc_now_iso()

    with get_connection() as conn:
        with conn:
            # 1. Ensure the textbook image record exists (never replacing existing storage files).
            existing_img = conn.execute(
                "SELECT id FROM images WHERE id = ?",
                (image_id,),
            ).fetchone()
            if existing_img is None:
                primary_sha = dataset["known_image_sha256s"][0]
                rel_path = f"{primary_sha}.png"
                target = settings.image_storage_path / rel_path
                if not target.is_file() and CHAPTER3_DEFAULT_PREVIEW_IMAGE.is_file():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(CHAPTER3_DEFAULT_PREVIEW_IMAGE.read_bytes())
                size_bytes = target.stat().st_size if target.is_file() else 1
                conn.execute(
                    """
                    INSERT OR IGNORE INTO images (
                        id, sha256, original_filename, mime_type, extension,
                        size_bytes, storage_rel_path, created_at, last_accessed_at
                    ) VALUES (?, ?, ?, 'image/png', '.png', ?, ?, ?, ?)
                    """,
                    (
                        image_id,
                        primary_sha,
                        "chapter3_addition.png",
                        size_bytes,
                        rel_path,
                        now,
                        now,
                    ),
                )

            # 2. Ensure the canonical lesson row exists cleanly.
            existing_lesson = conn.execute(
                "SELECT id FROM lessons WHERE id = ?",
                (lesson_id,),
            ).fetchone()
            if existing_lesson is None:
                conn.execute(
                    """
                    INSERT INTO lessons (
                        id, image_id, readable, subject_name, chapter_or_topic,
                        chapter_overview, message, model_used, prompt_version, created_at
                    ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        lesson_id,
                        image_id,
                        en_lesson["subject_name"],
                        en_lesson["chapter_or_topic"],
                        en_lesson["chapter_overview"],
                        message,
                        model_used,
                        prompt_version,
                        now,
                    ),
                )

            # 3. Ensure all 3 lesson translations exist without overwriting existing content.
            for lang in SUPPORTED_LANGUAGES:
                tr = dataset["translations"][lang]
                conn.execute(
                    """
                    INSERT OR IGNORE INTO lesson_translations (
                        id, lesson_id, language_code, subject_name,
                        chapter_or_topic, chapter_overview, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        uuid.uuid4().hex,
                        lesson_id,
                        lang,
                        tr["subject_name"],
                        tr["chapter_or_topic"],
                        tr["chapter_overview"],
                        now,
                    ),
                )

            # 4. Shift any existing concept_order temporarily by +1000 so inserting/reordering
            #    Activity 1 (ducks) & Activity 2 (balloons) stays collision-free and idempotent.
            concept_ids = [c["concept_id"] for c in dataset["concepts"]]
            existing_for_lesson = conn.execute(
                "SELECT id, concept_order FROM concepts WHERE lesson_id = ?",
                (lesson_id,),
            ).fetchall()
            desired_order_by_id = {c["concept_id"]: c["concept_order"] for c in dataset["concepts"]}
            needs_reorder = any(
                row["id"] in desired_order_by_id
                and row["concept_order"] != desired_order_by_id[row["id"]]
                for row in existing_for_lesson
            )
            if needs_reorder:
                conn.execute(
                    "UPDATE concepts SET concept_order = concept_order + 1000 WHERE lesson_id = ?",
                    (lesson_id,),
                )

            for c in dataset["concepts"]:
                cid = c["concept_id"]
                c_order = c["concept_order"]
                c_en = c["translations"]["en"]
                row = conn.execute(
                    "SELECT id FROM concepts WHERE id = ?",
                    (cid,),
                ).fetchone()
                if row is None:
                    conn.execute(
                        """
                        INSERT INTO concepts (
                            id, lesson_id, concept_order, title,
                            explanation, real_life_example, story_narration,
                            suggested_characters_json, suggested_scenes_json
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            cid,
                            lesson_id,
                            c_order,
                            c["canonical_title_en"],
                            c_en["explanation"],
                            c_en["real_life_example"],
                            c_en["story_narration"],
                            json.dumps(c["suggested_characters"]),
                            json.dumps(c["suggested_scenes"]),
                        ),
                    )
                elif needs_reorder:
                    conn.execute(
                        "UPDATE concepts SET concept_order = ? WHERE id = ?",
                        (c_order, cid),
                    )

                for lang in SUPPORTED_LANGUAGES:
                    tr = c["translations"][lang]
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO concept_translations (
                            id, concept_id, language_code, title,
                            explanation, real_life_example, story_narration, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            uuid.uuid4().hex,
                            cid,
                            lang,
                            tr["title"],
                            tr["explanation"],
                            tr["real_life_example"],
                            tr["story_narration"],
                            now,
                        ),
                    )

    cached = get_cached_lesson(image_id, prompt_version)
    if cached is None:
        raise RuntimeError("Failed to load local Chapter 3 Addition lesson from SQLite.")
    primary_sha = dataset["known_image_sha256s"][0]
    chapter_hash = hashlib.sha256(primary_sha.encode("utf-8")).hexdigest()
    ensure_builtin_chapter_entry(
        chapter_id=CHAPTER3_CHAPTER_ID,
        chapter_hash=chapter_hash,
        prompt_version=prompt_version,
        lesson_id=cached.id,
        primary_image_id=cached.image_id,
    )
    return cached
