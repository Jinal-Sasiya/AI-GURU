"""Tests for SHA-256 image deduplication and SQLite lesson caching."""

from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import analyzer, db
from app.config import settings
from app.main import app

PNG_1 = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
)
PNG_2 = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de"
    "0000000c49444154789c63f8cfc000000301010018dd8d0b0000000049454e44ae426082"
)


class DedupAndCacheTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="ai_guru_test_"))
        self.orig_db_file = settings.database_file
        self.orig_img_dir = settings.image_storage_dir
        self.orig_tmp_dir = settings.temp_upload_dir
        self.orig_backoff = settings.gemini_retry_base_delay_sec

        settings.database_file = str(self.temp_dir / "data" / "ai_guru.db")
        settings.image_storage_dir = str(self.temp_dir / "storage" / "images")
        settings.temp_upload_dir = str(self.temp_dir / "tmp_uploads")
        settings.gemini_api_key = "test-dummy-key"
        settings.gemini_retry_base_delay_sec = 0.01
        db._INITIALIZED_DB_PATH = None

        # Override BACKEND_ROOT resolution cleanly by patching properties via relative paths?
        # Settings properties join BACKEND_ROOT / attr; Path("/abs") / Path("/other") returns Path("/other")!
        db.init_db()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        settings.database_file = self.orig_db_file
        settings.image_storage_dir = self.orig_img_dir
        settings.temp_upload_dir = self.orig_tmp_dir
        settings.gemini_retry_base_delay_sec = self.orig_backoff
        db._INITIALIZED_DB_PATH = None
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_sqlite_pragmas_and_tables(self) -> None:
        with db.get_connection() as conn:
            fk = conn.execute("PRAGMA foreign_keys;").fetchone()[0]
            wal = conn.execute("PRAGMA journal_mode;").fetchone()[0]
            tables = {
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
        self.assertEqual(fk, 1)
        self.assertEqual(wal.lower(), "wal")
        self.assertTrue(
            {
                "images",
                "lessons",
                "lesson_translations",
                "concepts",
                "concept_translations",
                "videos",
                "analysis_jobs",
            }.issubset(tables)
        )

    def test_duplicate_upload_reuses_image_id_and_single_file(self) -> None:
        r1 = self.client.post(
            "/api/images/upload",
            files={"file": ("first.png", PNG_1, "image/png")},
        )
        r2 = self.client.post(
            "/api/images/upload",
            files={"file": ("second.png", PNG_1, "image/png")},
        )
        self.assertEqual(r1.status_code, 201)
        self.assertEqual(r2.status_code, 201)

        d1 = r1.json()
        d2 = r2.json()
        self.assertEqual(d1["image_id"], d2["image_id"])
        self.assertEqual(set(d1.keys()), {"success", "image_id", "filename", "message"})

        stored_files = list(settings.image_storage_path.iterdir())
        self.assertEqual(len(stored_files), 1)

        with db.get_connection() as conn:
            count = conn.execute("SELECT COUNT(*) FROM images").fetchone()[0]
        self.assertEqual(count, 1)

    def test_lesson_cache_hit_and_independent_images(self) -> None:
        up1 = self.client.post(
            "/api/images/upload",
            files={"file": ("numbers.png", PNG_1, "image/png")},
        ).json()
        up2 = self.client.post(
            "/api/images/upload",
            files={"file": ("plants.png", PNG_2, "image/png")},
        ).json()
        self.assertNotEqual(up1["image_id"], up2["image_id"])

        call_count = 0

        def fake_gemini(api_key: str, model: str, image_bytes: bytes, mime_type: str):
            nonlocal call_count
            call_count += 1
            topic = "Fun with Numbers" if image_bytes == PNG_1 else "How Plants Grow"
            subject = "Math" if image_bytes == PNG_1 else "Science"
            hi_topic = "गिनती का मज़ा" if image_bytes == PNG_1 else "पौधे कैसे बढ़ते हैं"
            hi_subject = "गणित" if image_bytes == PNG_1 else "विज्ञान"
            gu_topic = "ગણતરીની મજા" if image_bytes == PNG_1 else "છોડ કેવી રીતે ઉગે છે"
            gu_subject = "ગણિત" if image_bytes == PNG_1 else "વિજ્ઞાન"
            return (
                analyzer.GeminiTextbookAnalysis(
                    readable=True,
                    subject_name=subject,
                    chapter_or_topic=topic,
                    chapter_overview=f"Overview for {topic}",
                    translations=analyzer.LessonTranslations(
                        en=analyzer.LocalizedLessonText(
                            subject_name=subject,
                            chapter_or_topic=topic,
                            chapter_overview=f"Overview for {topic}",
                        ),
                        hi=analyzer.LocalizedLessonText(
                            subject_name=hi_subject,
                            chapter_or_topic=hi_topic,
                            chapter_overview=f"{hi_topic} का सरल परिचय।",
                        ),
                        gu=analyzer.LocalizedLessonText(
                            subject_name=gu_subject,
                            chapter_or_topic=gu_topic,
                            chapter_overview=f"{gu_topic} વિશે સરળ સમજ.",
                        ),
                    ),
                    concepts=[
                        analyzer.GeminiConceptItem(
                            canonical_title_en="First Concept",
                            suggested_characters=["Guru"],
                            suggested_scenes=["Park"],
                            translations=analyzer.ConceptTranslations(
                                en=analyzer.LocalizedConceptText(
                                    title="First Concept",
                                    explanation="First simple explanation.",
                                    real_life_example="First example.",
                                    story_narration="First story.",
                                ),
                                hi=analyzer.LocalizedConceptText(
                                    title="पहली बात",
                                    explanation="यह पहली आसान बात है।",
                                    real_life_example="पहला रोज़मर्रा का उदाहरण।",
                                    story_narration="एक प्यारी छोटी कहानी।",
                                ),
                                gu=analyzer.LocalizedConceptText(
                                    title="પહેલી વાત",
                                    explanation="આ પહેલી સરળ વાત છે.",
                                    real_life_example="રોજિંદા જીવનનું પહેલું ઉદાહરણ.",
                                    story_narration="એક સરસ નાની વાર્તા.",
                                ),
                            ),
                        ),
                        analyzer.GeminiConceptItem(
                            canonical_title_en="Second Concept",
                            suggested_characters=["Bunny"],
                            suggested_scenes=["Garden"],
                            translations=analyzer.ConceptTranslations(
                                en=analyzer.LocalizedConceptText(
                                    title="Second Concept",
                                    explanation="Second simple explanation.",
                                    real_life_example="Second example.",
                                    story_narration="Second story.",
                                ),
                                hi=analyzer.LocalizedConceptText(
                                    title="दूसरी बात",
                                    explanation="यह दूसरी आसान बात है।",
                                    real_life_example="दूसरा रोज़मर्रा का उदाहरण।",
                                    story_narration="दूसरी प्यारी छोटी कहानी।",
                                ),
                                gu=analyzer.LocalizedConceptText(
                                    title="બીજી વાત",
                                    explanation="આ બીજી સરળ વાત છે.",
                                    real_life_example="રોજિંદા જીવનનું બીજું ઉદાહરણ.",
                                    story_narration="બીજી સરસ નાની વાર્તા.",
                                ),
                            ),
                        ),
                    ],
                ),
                "gemini-3.5-flash",
            )

        with patch("app.analyzer._run_gemini_analysis", side_effect=fake_gemini):
            with self.assertLogs("ai_guru", level="INFO") as miss_logs:
                a1_first = self.client.post(
                    "/api/images/analyze",
                    json={"image_id": up1["image_id"]},
                )
            with self.assertLogs("ai_guru", level="INFO") as hit_logs:
                a1_second = self.client.post(
                    "/api/images/analyze",
                    json={"image_id": up1["image_id"]},
                )
            a2_first = self.client.post(
                "/api/images/analyze",
                json={"image_id": up2["image_id"]},
            )

        miss_output = "\n".join(miss_logs.output)
        hit_output = "\n".join(hit_logs.output)
        self.assertIn("[CACHE MISS]", miss_output)
        self.assertIn("[GEMINI CALL]", miss_output)
        self.assertIn("[CACHE SAVED]", miss_output)
        self.assertIn(up1["image_id"], miss_output)
        self.assertIn(settings.prompt_version, miss_output)

        self.assertIn("[CACHE HIT]", hit_output)
        self.assertNotIn("[CACHE MISS]", hit_output)
        self.assertNotIn("[GEMINI CALL]", hit_output)
        self.assertIn(up1["image_id"], hit_output)
        self.assertIn(settings.prompt_version, hit_output)

        self.assertEqual(a1_first.status_code, 200)
        self.assertEqual(a1_second.status_code, 200)
        self.assertEqual(a2_first.status_code, 200)

        # Gemini called once per distinct image, zero extra calls on cache hit.
        self.assertEqual(call_count, 2)
        self.assertEqual(a1_first.json(), a1_second.json())
        self.assertEqual(a1_first.json()["chapter_or_topic"], "Fun with Numbers")
        self.assertEqual(a2_first.json()["chapter_or_topic"], "How Plants Grow")
        self.assertEqual(
            [c["title"] for c in a1_second.json()["concepts"]],
            ["First Concept", "Second Concept"],
        )

    def test_unreadable_and_failed_responses_not_cached(self) -> None:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("blurry.png", PNG_1, "image/png")},
        ).json()

        def unreadable_gemini(*_args):
            return (
                analyzer.GeminiTextbookAnalysis(
                    readable=False,
                    unreadable_reason="Too blurry, please retake.",
                    subject_name="Unknown",
                    chapter_or_topic="Unknown",
                    chapter_overview="Unknown",
                    concepts=[],
                ),
                "gemini-3.5-flash",
            )

        with patch("app.analyzer._run_gemini_analysis", side_effect=unreadable_gemini):
            res = self.client.post(
                "/api/images/analyze",
                json={"image_id": up["image_id"]},
            )
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.json()["readable"])

        # Failed Gemini response (e.g., 503 ServerError) must also not be cached
        with patch(
            "app.analyzer._run_gemini_analysis",
            side_effect=analyzer.genai_errors.ServerError(
                503, {"error": {"message": "busy"}}, None
            ),
        ):
            err_res = self.client.post(
                "/api/images/analyze",
                json={"image_id": up["image_id"]},
            )
        self.assertEqual(err_res.status_code, 503)

        with db.get_connection() as conn:
            lesson_count = conn.execute("SELECT COUNT(*) FROM lessons").fetchone()[0]
        self.assertEqual(lesson_count, 0)

    def test_corrupted_and_missing_file_recovery(self) -> None:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("corrupt.png", PNG_1, "image/png")},
        ).json()
        rec = db.get_image_by_id(up["image_id"])
        assert rec is not None
        stored = settings.image_storage_path / rec.storage_rel_path

        # Corrupt file on disk -> analyze fails cleanly with 422
        stored.write_bytes(b"corrupted-bytes")
        res_corrupt = self.client.post(
            "/api/images/analyze",
            json={"image_id": up["image_id"]},
        )
        self.assertEqual(res_corrupt.status_code, 422)

        # Re-uploading valid image repairs the file on disk and reuses image_id
        reup = self.client.post(
            "/api/images/upload",
            files={"file": ("repaired.png", PNG_1, "image/png")},
        )
        self.assertEqual(reup.status_code, 201)
        self.assertEqual(reup.json()["image_id"], up["image_id"])
        self.assertEqual(stored.read_bytes(), PNG_1)

        # Deleting file on disk -> analyze fails cleanly with 404
        stored.unlink()
        res_missing = self.client.post(
            "/api/images/analyze",
            json={"image_id": up["image_id"]},
        )
        self.assertEqual(res_missing.status_code, 404)


if __name__ == "__main__":
    unittest.main()
