"""Tests for permanent local Chapter 3 (Addition) lesson dataset and zero-Gemini flow."""

from __future__ import annotations

import shutil
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import db, local_lessons, narration_planner, video_engine
from app.config import settings
from app.main import app


class LocalChapter3Tests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="ai_guru_ch3_test_"))
        self.orig_db_file = settings.database_file
        self.orig_img_dir = settings.image_storage_dir
        self.orig_video_dir = settings.video_storage_dir
        self.orig_tmp_dir = settings.temp_upload_dir
        self.orig_fps = settings.video_fps

        settings.database_file = str(self.temp_dir / "data" / "ai_guru.db")
        settings.image_storage_dir = str(self.temp_dir / "storage" / "images")
        settings.video_storage_dir = str(self.temp_dir / "storage" / "videos")
        settings.temp_upload_dir = str(self.temp_dir / "tmp_uploads")
        settings.video_fps = 12
        settings.gemini_api_key = ""
        db._INITIALIZED_DB_PATH = None

        db.init_db()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        settings.database_file = self.orig_db_file
        settings.image_storage_dir = self.orig_img_dir
        settings.video_storage_dir = self.orig_video_dir
        settings.temp_upload_dir = self.orig_tmp_dir
        settings.video_fps = self.orig_fps
        db._INITIALIZED_DB_PATH = None
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_get_chapter3_serves_all_concepts_and_translations_without_gemini(self) -> None:
        with (
            patch(
                "app.analyzer._run_gemini_analysis",
                side_effect=AssertionError("Chapter 3 must never invoke Gemini"),
            ),
            patch(
                "app.narrator._run_gemini_tts",
                side_effect=AssertionError("Chapter 3 must never invoke Gemini TTS"),
            ),
        ):
            res1 = self.client.get("/api/lessons/chapter-3")
            res2 = self.client.get("/api/lessons/chapter-3")

        self.assertEqual(res1.status_code, 200)
        self.assertEqual(res2.status_code, 200)
        body = res1.json()
        self.assertTrue(body["readable"])
        self.assertEqual(body["chapter_or_topic"], "Addition")
        self.assertEqual(set(body["translations"].keys()), {"en", "hi", "gu"})

        concepts = body["concepts"]
        self.assertEqual(len(concepts), 5)
        self.assertEqual(
            [c["concept_id"] for c in concepts],
            [
                "944daae6cf5e4751b45b8de0d3cd156c",
                "c3d2a1b40e5f4a889c1d2e3f4a5b6c01",
                "c3d2a1b40e5f4a889c1d2e3f4a5b6c02",
                "766047bf72bb45a68c76d2197becfb60",
                "ba2533b7bc8c45c6acb858a5457d2970",
            ],
        )
        for c in concepts:
            self.assertEqual(set(c["translations"].keys()), {"en", "hi", "gu"})

        # Verify scene specs match apples (3+2), ducks (3+2), balloons (4+3), fingers (3+1)
        specs = [
            video_engine.build_scene_spec(db.get_concept_video_context(c["concept_id"]))
            for c in concepts[:4]
        ]
        self.assertEqual(
            [(s.template_name, s.primary_object, s.addend_a, s.addend_b, s.setting) for s in specs],
            [
                ("addition", "apple", 3, 2, "meadow"),
                ("addition", "duck", 3, 2, "pond"),
                ("addition", "balloon", 4, 3, "meadow"),
                ("addition", "finger", 3, 1, "playroom"),
            ],
        )

    def test_existing_chapter3_content_preserved_and_video_generation_runs_locally(self) -> None:
        # Seed pre-existing partial 3-concept Chapter 3 rows (matching historical DB state)
        dataset = local_lessons.load_chapter3_dataset()
        with db.get_connection() as conn:
            with conn:
                conn.execute(
                    """
                    INSERT INTO images (
                        id, sha256, original_filename, mime_type, extension,
                        size_bytes, storage_rel_path, created_at, last_accessed_at
                    ) VALUES (?, ?, 'Gemini_Generated_Image.png', 'image/png', '.png', 100, 'test.png', '2026-01-01', '2026-01-01')
                    """,
                    (dataset["image_id"], dataset["known_image_sha256s"][0]),
                )
                conn.execute(
                    """
                    INSERT INTO lessons (
                        id, image_id, readable, subject_name, chapter_or_topic,
                        chapter_overview, message, model_used, prompt_version, created_at
                    ) VALUES (?, ?, 1, 'Math', 'Addition', 'Custom existing overview', 'Msg', 'm', 'kindergarten-v2', '2026-01-01')
                    """,
                    (dataset["lesson_id"], dataset["image_id"]),
                )
                for lang in ("en", "hi", "gu"):
                    conn.execute(
                        """
                        INSERT INTO lesson_translations (
                            id, lesson_id, language_code, subject_name, chapter_or_topic, chapter_overview, created_at
                        ) VALUES (?, ?, ?, 'Math', 'Addition', 'Custom existing overview', '2026-01-01')
                        """,
                        (f"lt_{lang}", dataset["lesson_id"], lang),
                    )
                for idx, cid in enumerate(
                    [
                        "944daae6cf5e4751b45b8de0d3cd156c",
                        "ba2533b7bc8c45c6acb858a5457d2970",
                        "766047bf72bb45a68c76d2197becfb60",
                    ]
                ):
                    conn.execute(
                        """
                        INSERT INTO concepts (
                            id, lesson_id, concept_order, title, explanation,
                            real_life_example, story_narration, suggested_characters_json, suggested_scenes_json
                        ) VALUES (?, ?, ?, 'Existing Title', 'Existing Exp', 'Existing Ex', 'Existing Story', '[]', '[]')
                        """,
                        (cid, dataset["lesson_id"], idx),
                    )
                    for lang in ("en", "hi", "gu"):
                        conn.execute(
                            """
                            INSERT INTO concept_translations (
                                id, concept_id, language_code, title, explanation, real_life_example, story_narration, created_at
                            ) VALUES (?, ?, ?, 'Existing Custom Title', 'Existing Exp', 'Existing Ex', 'Existing Story', '2026-01-01')
                            """,
                            (f"ct_{cid}_{lang}", cid, lang),
                        )

        with patch(
            "app.analyzer._run_gemini_analysis",
            side_effect=AssertionError("Must not call Gemini"),
        ):
            loaded = local_lessons.ensure_local_chapter3_lesson()

        # Existing concept translations were NOT overwritten
        self.assertEqual(loaded.chapter_overview, "Custom existing overview")
        self.assertEqual(loaded.concepts[0].translations["en"].title, "Existing Custom Title")
        # Activity 1 (ducks) & Activity 2 (balloons) were added cleanly without collisions
        self.assertEqual(len(loaded.concepts), 5)
        self.assertIn("Ducks", loaded.concepts[1].title)
        self.assertIn("Balloons", loaded.concepts[2].title)

        # Generate real MP4 locally for Activity 1 (Ducks) without Gemini
        with patch(
            "app.analyzer._run_gemini_analysis",
            side_effect=AssertionError("Must not call Gemini"),
        ):
            gen_res = self.client.post(
                "/api/videos/generate",
                json={"concept_id": "c3d2a1b40e5f4a889c1d2e3f4a5b6c01"},
            )
            self.assertEqual(gen_res.status_code, 200)
            self.assertEqual(gen_res.json()["template_name"], "addition")
            self.assertEqual(gen_res.json()["status"], "ready")
            self.assertLessEqual(gen_res.json()["duration_sec"], 10.0)

    def test_chapter3_micro_narration_all_concepts_and_languages_fit_within_limit(self) -> None:
        concept_ids = [
            "944daae6cf5e4751b45b8de0d3cd156c",
            "c3d2a1b40e5f4a889c1d2e3f4a5b6c01",
            "c3d2a1b40e5f4a889c1d2e3f4a5b6c02",
            "766047bf72bb45a68c76d2197becfb60",
            "ba2533b7bc8c45c6acb858a5457d2970",
        ]
        for cid in concept_ids:
            ctx = db.get_concept_video_context(cid)
            if ctx is None:
                local_lessons.ensure_local_chapter3_lesson()
                ctx = db.get_concept_video_context(cid)
            self.assertIsNotNone(ctx)
            spec = video_engine.build_scene_spec(ctx)
            self.assertLessEqual(spec.duration_sec, 10.0)

            for lang in ("en", "hi", "gu"):
                plan = narration_planner.build_chapter3_narration_plan(cid, lang)
                self.assertTrue(plan.within_limit, f"{cid}/{lang} exceeded limit: {plan}")
                self.assertLessEqual(plan.estimated_narration_sec, 9.5)
                self.assertLessEqual(plan.animation_duration_sec, 10.0)
                self.assertGreaterEqual(plan.speech_rate, narration_planner.MIN_NATURAL_SPEECH_RATE)
                self.assertLessEqual(plan.speech_rate, narration_planner.MAX_NATURAL_SPEECH_RATE)
                self.assertEqual(len(plan.beats), 5)
                self.assertEqual(
                    [(b.start_sec, b.end_sec) for b in plan.beats],
                    [(0.0, 2.0), (2.0, 4.0), (4.0, 6.0), (6.0, 8.0), (8.0, 10.0)],
                )

        # Verify Concept 4 configures both ducks (3+2) and balloons (4+3)
        c4_spec = video_engine.build_scene_spec(
            db.get_concept_video_context("ba2533b7bc8c45c6acb858a5457d2970")
        )
        self.assertEqual((c4_spec.primary_object, c4_spec.addend_a, c4_spec.addend_b), ("duck", 3, 2))
        self.assertEqual((c4_spec.secondary_object, c4_spec.secondary_a, c4_spec.secondary_b), ("balloon", 4, 3))

        # Verify auto-condensation shortens overly verbose input without dropping natural rate bounds
        verbose = narration_planner.fit_narration_beats(
            concept_id="custom",
            language="en",
            scene_kind="apples",
            raw_beats=[
                ("intro", "groupA", "Let's look very carefully together at three shiny delicious red apples."),
                ("add", "addGroupB", "Now let's bring two fresh crisp green apples to join the others."),
                ("count", "countAll", "Now count them slowly: one, two, three, four, five."),
                ("result", "celebrate", "Three plus two equals five yummy apples altogether!"),
            ],
        )
        self.assertTrue(verbose.was_condensed)
        self.assertLessEqual(verbose.speech_rate, narration_planner.MAX_NATURAL_SPEECH_RATE)


if __name__ == "__main__":
    unittest.main()
