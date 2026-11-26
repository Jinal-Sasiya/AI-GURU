"""Tests for persistent SQLite video-to-concept mapping and backfill."""

from __future__ import annotations

import json
import shutil
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import analyzer, db
from app.config import settings
from app.main import app
from app.video_catalog import resolve_static_video_url

PNG_SAMPLE = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
)


class VideoMappingTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="ai_guru_vid_test_"))
        self.orig_db_file = settings.database_file
        self.orig_img_dir = settings.image_storage_dir
        self.orig_tmp_dir = settings.temp_upload_dir

        settings.database_file = str(self.temp_dir / "data" / "ai_guru.db")
        settings.image_storage_dir = str(self.temp_dir / "storage" / "images")
        settings.temp_upload_dir = str(self.temp_dir / "tmp_uploads")
        settings.gemini_api_key = "test-dummy-key"
        db._INITIALIZED_DB_PATH = None

        db.init_db()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        settings.database_file = self.orig_db_file
        settings.image_storage_dir = self.orig_img_dir
        settings.temp_upload_dir = self.orig_tmp_dir
        db._INITIALIZED_DB_PATH = None
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_video_catalog_normalization(self) -> None:
        self.assertEqual(resolve_static_video_url("Counting 1 to 5"), "/videos/counting-1-5.mp4")
        self.assertEqual(resolve_static_video_url("Counting from 1 to 5"), "/videos/counting-1-5.mp4")
        self.assertEqual(resolve_static_video_url("Counting 1–5"), "/videos/counting-1-5.mp4")
        self.assertEqual(resolve_static_video_url("Counting One to Five"), "/videos/counting-1-5.mp4")

        self.assertEqual(resolve_static_video_url("Counting 6 to 10"), "/videos/counting-6-10.mp4")
        self.assertEqual(resolve_static_video_url("Counting from 6 to 10"), "/videos/counting-6-10.mp4")
        self.assertEqual(resolve_static_video_url("Counting 6–10"), "/videos/counting-6-10.mp4")
        self.assertEqual(resolve_static_video_url("Numbers 6-10"), "/videos/counting-6-10.mp4")
        self.assertEqual(resolve_static_video_url("Counting Six to Ten"), "/videos/counting-6-10.mp4")

        self.assertIsNone(resolve_static_video_url("Counting 1 to 10"))
        self.assertIsNone(resolve_static_video_url("Saying Goodbye to the Fish"))
        self.assertIsNone(resolve_static_video_url("Sunlight Gives Energy"))

    def test_videos_schema_constraints_and_cascade(self) -> None:
        with db.get_connection() as conn:
            cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(videos)").fetchall()
            }
            indexes = {
                row["name"]
                for row in conn.execute("PRAGMA index_list(videos)").fetchall()
            }
            fks = conn.execute("PRAGMA foreign_key_list(videos)").fetchall()

        self.assertEqual(
            cols,
            {"id", "concept_id", "video_url", "source", "status", "created_at", "updated_at"},
        )
        self.assertIn("idx_videos_concept_id", indexes)
        self.assertEqual(len(fks), 1)
        self.assertEqual(fks[0]["table"], "concepts")
        self.assertEqual(fks[0]["on_delete"], "CASCADE")

    def test_existing_concepts_backfill_is_idempotent_and_preserves_ids(self) -> None:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("legacy.png", PNG_SAMPLE, "image/png")},
        ).json()

        with db.get_connection() as conn:
            with conn:
                conn.execute(
                    """
                    INSERT INTO lessons (
                        id, image_id, readable, subject_name, chapter_or_topic,
                        chapter_overview, message, model_used, prompt_version, created_at
                    ) VALUES ('lesson1', ?, 1, 'Math', 'Fun with Numbers', 'Overview', 'Msg', 'm', ?, '2026-01-01T00:00:00Z')
                    """,
                    (up["image_id"], settings.prompt_version),
                )
                conn.executemany(
                    """
                    INSERT INTO lesson_translations (
                        id, lesson_id, language_code, subject_name, chapter_or_topic, chapter_overview, created_at
                    ) VALUES (?, 'lesson1', ?, ?, ?, ?, '2026-01-01T00:00:00Z')
                    """,
                    [
                        ("lt_en", "en", "Math", "Fun with Numbers", "Overview"),
                        ("lt_hi", "hi", "गणित", "संख्याओं का मज़ा", "सरल परिचय।"),
                        ("lt_gu", "gu", "ગણિત", "સંખ્યાઓની મજા", "સરળ સમજ."),
                    ],
                )
                conn.executemany(
                    """
                    INSERT INTO concepts (
                        id, lesson_id, concept_order, title, explanation,
                        real_life_example, story_narration, suggested_characters_json, suggested_scenes_json
                    ) VALUES (?, 'lesson1', ?, ?, 'Exp', 'Ex', 'Story', '[]', '[]')
                    """,
                    [
                        ("cid_1_5", 0, "Counting 1 to 5"),
                        ("cid_6_10", 1, "Counting 6 to 10"),
                        ("cid_other", 2, "Saying Goodbye to the Fish"),
                    ],
                )
                conn.executemany(
                    """
                    INSERT INTO concept_translations (
                        id, concept_id, language_code, title, explanation, real_life_example, story_narration, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, '2026-01-01T00:00:00Z')
                    """,
                    [
                        ("ct_1_en", "cid_1_5", "en", "Counting 1 to 5", "Exp", "Ex", "Story"),
                        ("ct_1_hi", "cid_1_5", "hi", "1 से 5 गिनती", "आसान व्याख्या।", "उदाहरण।", "कहानी।"),
                        ("ct_1_gu", "cid_1_5", "gu", "1 થી 5 ગણતરી", "સરળ સમજ.", "ઉદાહરણ.", "વાર્તા."),
                        ("ct_2_en", "cid_6_10", "en", "Counting 6 to 10", "Exp", "Ex", "Story"),
                        ("ct_2_hi", "cid_6_10", "hi", "6 से 10 गिनती", "आसान व्याख्या।", "उदाहरण।", "कहानी।"),
                        ("ct_2_gu", "cid_6_10", "gu", "6 થી 10 ગણતરી", "સરળ સમજ.", "ઉદાહરણ.", "વાર્તા."),
                        ("ct_3_en", "cid_other", "en", "Saying Goodbye to the Fish", "Exp", "Ex", "Story"),
                        ("ct_3_hi", "cid_other", "hi", "मछली को अलविदा", "आसान व्याख्या।", "उदाहरण।", "कहानी।"),
                        ("ct_3_gu", "cid_other", "gu", "માછલીને આવજો કહેવું", "સરળ સમજ.", "ઉદાહરણ.", "વાર્તા."),
                    ],
                )

        # Repeated init_db() calls backfill matching concepts once without duplicates.
        db.init_db()
        db.init_db()

        with db.get_connection() as conn:
            video_rows = conn.execute(
                "SELECT id, concept_id, video_url, source, status FROM videos ORDER BY concept_id"
            ).fetchall()
            # Verify UNIQUE(concept_id) rejects duplicate inserts
            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute(
                    """
                    INSERT INTO videos (id, concept_id, video_url, source, status, created_at, updated_at)
                    VALUES ('dup_vid', 'cid_1_5', '/videos/counting-1-5.mp4', 'static', 'ready', '2026-01-01', '2026-01-01')
                    """
                )

        self.assertEqual(len(video_rows), 2)
        by_cid = {r["concept_id"]: r["video_url"] for r in video_rows}
        self.assertEqual(by_cid["cid_1_5"], "/videos/counting-1-5.mp4")
        self.assertEqual(by_cid["cid_6_10"], "/videos/counting-6-10.mp4")
        self.assertNotIn("cid_other", by_cid)

        # Cached analyze endpoint returns preserved concept IDs and video URLs
        res = self.client.post("/api/images/analyze", json={"image_id": up["image_id"]})
        self.assertEqual(res.status_code, 200)
        concepts = res.json()["concepts"]
        self.assertEqual([c["concept_id"] for c in concepts], ["cid_1_5", "cid_6_10", "cid_other"])
        self.assertEqual(
            [c["video_url"] for c in concepts],
            ["/videos/counting-1-5.mp4", "/videos/counting-6-10.mp4", None],
        )

    def test_newly_generated_lesson_and_cached_hit_return_video_urls(self) -> None:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("numbers.png", PNG_SAMPLE, "image/png")},
        ).json()

        call_count = 0

        def fake_gemini(*_args):
            nonlocal call_count
            call_count += 1
            return (
                analyzer.GeminiTextbookAnalysis(
                    readable=True,
                    subject_name="Math",
                    chapter_or_topic="Fun with Numbers",
                    chapter_overview="Count from one to ten.",
                    translations=analyzer.LessonTranslations(
                        en=analyzer.LocalizedLessonText(
                            subject_name="Math",
                            chapter_or_topic="Fun with Numbers",
                            chapter_overview="Count from one to ten.",
                        ),
                        hi=analyzer.LocalizedLessonText(
                            subject_name="गणित",
                            chapter_or_topic="संख्याओं का मज़ा",
                            chapter_overview="एक से दस तक गिनती सीखें।",
                        ),
                        gu=analyzer.LocalizedLessonText(
                            subject_name="ગણિત",
                            chapter_or_topic="સંખ્યાઓની મજા",
                            chapter_overview="એક થી દસ સુધી ગણતા શીખો.",
                        ),
                    ),
                    concepts=[
                        analyzer.GeminiConceptItem(
                            canonical_title_en="Counting from 1 to 5",
                            suggested_characters=["Bunny"],
                            suggested_scenes=["Garden"],
                            translations=analyzer.ConceptTranslations(
                                en=analyzer.LocalizedConceptText(
                                    title="Counting from 1 to 5",
                                    explanation="Count 1 to 5.",
                                    real_life_example="Five fingers.",
                                    story_narration="One two three four five!",
                                ),
                                hi=analyzer.LocalizedConceptText(
                                    title="1 से 5 तक गिनती",
                                    explanation="आओ 1 से 5 तक गिनें।",
                                    real_life_example="हाथ की पाँच उँगलियाँ।",
                                    story_narration="एक दो तीन चार पाँच!",
                                ),
                                gu=analyzer.LocalizedConceptText(
                                    title="1 થી 5 સુધી ગણતરી",
                                    explanation="ચાલો 1 થી 5 સુધી ગણીએ.",
                                    real_life_example="હાથની પાંચ આંગળીઓ.",
                                    story_narration="એક બે ત્રણ ચાર પાંચ!",
                                ),
                            ),
                        ),
                        analyzer.GeminiConceptItem(
                            canonical_title_en="Counting 6–10",
                            suggested_characters=["Bunny"],
                            suggested_scenes=["Garden"],
                            translations=analyzer.ConceptTranslations(
                                en=analyzer.LocalizedConceptText(
                                    title="Counting 6–10",
                                    explanation="Count 6 to 10.",
                                    real_life_example="Ten toes.",
                                    story_narration="Six seven eight nine ten!",
                                ),
                                hi=analyzer.LocalizedConceptText(
                                    title="6 से 10 गिनती",
                                    explanation="अब 6 से 10 तक गिनें।",
                                    real_life_example="पैर की दस उँगलियाँ।",
                                    story_narration="छह सात आठ नौ दस!",
                                ),
                                gu=analyzer.LocalizedConceptText(
                                    title="6 થી 10 ગણતરી",
                                    explanation="હવે 6 થી 10 સુધી ગણીએ.",
                                    real_life_example="પગની દસ આંગળીઓ.",
                                    story_narration="છ સાત આઠ નવ દસ!",
                                ),
                            ),
                        ),
                        analyzer.GeminiConceptItem(
                            canonical_title_en="Letting the Fish Go",
                            suggested_characters=["Fish"],
                            suggested_scenes=["Pond"],
                            translations=analyzer.ConceptTranslations(
                                en=analyzer.LocalizedConceptText(
                                    title="Letting the Fish Go",
                                    explanation="Be kind to animals.",
                                    real_life_example="Watching fish swim.",
                                    story_narration="Splash!",
                                ),
                                hi=analyzer.LocalizedConceptText(
                                    title="मछली को छोड़ना",
                                    explanation="जानवरों के साथ प्यार से रहें।",
                                    real_life_example="तालाब में तैरती मछली देखना।",
                                    story_narration="छपाक, मछली पानी में तैर गई!",
                                ),
                                gu=analyzer.LocalizedConceptText(
                                    title="માછલીને છોડી દેવી",
                                    explanation="પ્રાણીઓ પ્રત્યે દયા રાખો.",
                                    real_life_example="તળાવમાં તરતી માછલી જોવી.",
                                    story_narration="છબાક, માછલી પાણીમાં તરવા લાગી!",
                                ),
                            ),
                        ),
                    ],
                ),
                "gemini-3.5-flash",
            )

        with patch("app.analyzer._run_gemini_analysis", side_effect=fake_gemini):
            first = self.client.post(
                "/api/images/analyze",
                json={"image_id": up["image_id"]},
            )
            second = self.client.post(
                "/api/images/analyze",
                json={"image_id": up["image_id"]},
            )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(call_count, 1)
        self.assertEqual(first.json(), second.json())

        concepts = first.json()["concepts"]
        self.assertTrue(all(isinstance(c["concept_id"], str) and len(c["concept_id"]) == 32 for c in concepts))
        self.assertEqual(
            [c["video_url"] for c in concepts],
            ["/videos/counting-1-5.mp4", "/videos/counting-6-10.mp4", None],
        )

        # Verify ON DELETE CASCADE removes video rows when concept is deleted
        with db.get_connection() as conn:
            with conn:
                conn.execute("DELETE FROM concepts WHERE id = ?", (concepts[0]["concept_id"],))
            remaining = conn.execute("SELECT COUNT(*) FROM videos").fetchone()[0]
        self.assertEqual(remaining, 1)


if __name__ == "__main__":
    unittest.main()
