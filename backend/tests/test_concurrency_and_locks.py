"""Tests for per-image request locking, bounded retries, backoff, and 429 handling."""

from __future__ import annotations

import asyncio
import shutil
import tempfile
import threading
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors

from app import analyzer, db
from app.config import settings
from app.main import app

PNG_A = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
)
PNG_B = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de"
    "0000000c49444154789c63f8cfc000000301010018dd8d0b0000000049454e44ae426082"
)


def _sample_analysis(topic: str) -> analyzer.GeminiTextbookAnalysis:
    return analyzer.GeminiTextbookAnalysis(
        readable=True,
        subject_name="Math",
        chapter_or_topic=topic,
        chapter_overview=f"Overview for {topic}",
        translations=analyzer.LessonTranslations(
            en=analyzer.LocalizedLessonText(
                subject_name="Math",
                chapter_or_topic=topic,
                chapter_overview=f"Overview for {topic}",
            ),
            hi=analyzer.LocalizedLessonText(
                subject_name="गणित",
                chapter_or_topic=f"{topic} (हिन्दी)",
                chapter_overview="सरल हिन्दी पाठ।",
            ),
            gu=analyzer.LocalizedLessonText(
                subject_name="ગણિત",
                chapter_or_topic=f"{topic} (ગુજરાતી)",
                chapter_overview="સરળ ગુજરાતી પાઠ.",
            ),
        ),
        concepts=[
            analyzer.GeminiConceptItem(
                canonical_title_en="Counting 1 to 5",
                suggested_characters=["Bunny"],
                suggested_scenes=["Garden"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Counting 1 to 5",
                        explanation="Count from one to five.",
                        real_life_example="Five fingers.",
                        story_narration="One two three four five!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="1 से 5 गिनती",
                        explanation="एक से पाँच तक गिनो।",
                        real_life_example="पाँच उँगलियाँ।",
                        story_narration="एक दो तीन चार पाँच!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="1 થી 5 ગણતરી",
                        explanation="એક થી પાંચ સુધી ગણો.",
                        real_life_example="પાંચ આંગળીઓ.",
                        story_narration="એક બે ત્રણ ચાર પાંચ!",
                    ),
                ),
            )
        ],
    )


class ConcurrencyAndLockTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="ai_guru_lock_test_"))
        self.orig_db_file = settings.database_file
        self.orig_img_dir = settings.image_storage_dir
        self.orig_tmp_dir = settings.temp_upload_dir
        self.orig_max_attempts = settings.gemini_max_retry_attempts
        self.orig_backoff = settings.gemini_retry_base_delay_sec
        self.orig_retry_cooldown = settings.analysis_retry_cooldown_sec
        self.orig_quota_cooldown = settings.analysis_quota_cooldown_sec

        settings.database_file = str(self.temp_dir / "data" / "ai_guru.db")
        settings.image_storage_dir = str(self.temp_dir / "storage" / "images")
        settings.temp_upload_dir = str(self.temp_dir / "tmp_uploads")
        settings.gemini_api_key = "test-dummy-key"
        settings.gemini_max_retry_attempts = 3
        settings.gemini_retry_base_delay_sec = 0.02
        settings.analysis_retry_cooldown_sec = 10.0
        settings.analysis_quota_cooldown_sec = 30.0
        db._INITIALIZED_DB_PATH = None

        db.init_db()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        settings.database_file = self.orig_db_file
        settings.image_storage_dir = self.orig_img_dir
        settings.temp_upload_dir = self.orig_tmp_dir
        settings.gemini_max_retry_attempts = self.orig_max_attempts
        settings.gemini_retry_base_delay_sec = self.orig_backoff
        settings.analysis_retry_cooldown_sec = self.orig_retry_cooldown
        settings.analysis_quota_cooldown_sec = self.orig_quota_cooldown
        db._INITIALIZED_DB_PATH = None
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def _upload(self, data: bytes, name: str) -> str:
        res = self.client.post(
            "/api/images/upload",
            files={"file": (name, data, "image/png")},
        )
        self.assertEqual(res.status_code, 201)
        return res.json()["image_id"]

    def test_concurrent_requests_same_image_call_gemini_once(self) -> None:
        image_id = self._upload(PNG_A, "concurrent.png")
        call_count = 0
        lock = threading.Lock()

        def slow_gemini(*_args):
            nonlocal call_count
            with lock:
                call_count += 1
            time.sleep(0.2)
            return _sample_analysis("Fun with Numbers"), "gemini-3.5-flash"

        async def run_concurrent():
            with patch("app.analyzer._run_gemini_analysis", side_effect=slow_gemini):
                return await asyncio.gather(
                    analyzer.analyze_stored_image(image_id),
                    analyzer.analyze_stored_image(image_id),
                    analyzer.analyze_stored_image(image_id),
                    analyzer.analyze_stored_image(image_id),
                )

        results = asyncio.run(run_concurrent())
        self.assertEqual(call_count, 1)
        self.assertEqual(len(results), 4)
        for res in results:
            self.assertEqual(res.chapter_or_topic, "Fun with Numbers")
            self.assertEqual(res.concepts[0].video_url, "/videos/counting-1-5.mp4")
            self.assertEqual(res.concepts[0].concept_id, results[0].concepts[0].concept_id)

        job = db.get_analysis_job(image_id, settings.prompt_version)
        self.assertIsNotNone(job)
        assert job is not None
        self.assertEqual(job.status, "completed")

    def test_transient_timeout_retries_with_backoff_and_caches(self) -> None:
        image_id = self._upload(PNG_A, "transient-retry.png")
        call_count = 0

        def flaky_twice(*_args):
            nonlocal call_count
            call_count += 1
            if call_count <= 2:
                raise TimeoutError("transient timeout")
            return _sample_analysis("Recovered on Attempt 3"), "gemini-3.8-flash"

        async def run_test():
            with patch("app.analyzer._run_gemini_analysis", side_effect=flaky_twice):
                with self.assertLogs("ai_guru", level="INFO") as logs:
                    r1, r2 = await asyncio.gather(
                        analyzer.analyze_stored_image(image_id),
                        analyzer.analyze_stored_image(image_id),
                    )
                log_text = "\n".join(logs.output)
                self.assertIn("attempt 1/3", log_text)
                self.assertIn("attempt 2/3", log_text)
                self.assertIn("attempt 3/3", log_text)
                self.assertIn("category=timeout, will_retry=True", log_text)
                self.assertIn("[CACHE WAIT]", log_text)
                self.assertIn("[CACHE SAVED]", log_text)
                self.assertEqual(call_count, 3)
                self.assertEqual(r1.chapter_or_topic, "Recovered on Attempt 3")
                self.assertEqual(r2.chapter_or_topic, "Recovered on Attempt 3")

                # Subsequent request must use SQLite CACHE HIT with zero Gemini calls.
                with self.assertLogs("ai_guru", level="INFO") as hit_logs:
                    r3 = await analyzer.analyze_stored_image(image_id)
                self.assertIn("[CACHE HIT]", "\n".join(hit_logs.output))
                self.assertEqual(call_count, 3)
                self.assertEqual(r3.chapter_or_topic, "Recovered on Attempt 3")

        asyncio.run(run_test())

    def test_repeated_timeouts_cannot_cause_unlimited_gemini_calls(self) -> None:
        image_id = self._upload(PNG_A, "bounded-timeout.png")
        call_count = 0
        force_timeout = True

        def always_timeout_then_succeed(*_args):
            nonlocal call_count
            call_count += 1
            if force_timeout:
                raise TimeoutError("simulated upstream timeout")
            return _sample_analysis("Recovered After Cooldown"), "gemini-3.5-flash-lite"

        async def run_bounded():
            nonlocal force_timeout
            with patch(
                "app.analyzer._run_gemini_analysis",
                side_effect=always_timeout_then_succeed,
            ):
                # First request exhausts bounded attempts across eligible models and returns 504.
                with self.assertLogs("ai_guru", level="INFO") as err_logs:
                    with self.assertRaises(HTTPException) as ctx1:
                        await analyzer.analyze_stored_image(image_id)
                self.assertEqual(ctx1.exception.status_code, 504)
                first_calls = call_count
                self.assertGreaterEqual(first_calls, 3)
                self.assertLessEqual(first_calls, 7)
                self.assertIn("will_retry=False", "\n".join(err_logs.output))

                job = db.get_analysis_job(image_id, settings.prompt_version)
                self.assertIsNotNone(job)
                assert job is not None
                self.assertEqual(job.status, "failed")
                self.assertEqual(job.failure_count, 1)
                self.assertIsNotNone(job.retry_after)

                # Immediate follow-up request is blocked by cooldown (0 extra Gemini calls).
                with self.assertLogs("ai_guru", level="INFO") as cooldown_logs:
                    with self.assertRaises(HTTPException) as ctx2:
                        await analyzer.analyze_stored_image(image_id)
                self.assertEqual(ctx2.exception.status_code, 503)
                self.assertEqual(call_count, first_calls)
                self.assertIn("[RETRY COOLDOWN]", "\n".join(cooldown_logs.output))

                # Once cooldowns expire, next request retries cleanly, succeeds, and caches.
                force_timeout = False
                db.clear_all_model_cooldowns()
                past_iso = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
                with db.get_connection() as conn:
                    with conn:
                        conn.execute(
                            "UPDATE analysis_jobs SET retry_after = ? WHERE image_id = ?",
                            (past_iso, image_id),
                        )

                ok_res = await analyzer.analyze_stored_image(image_id)
                self.assertEqual(ok_res.chapter_or_topic, "Recovered After Cooldown")
                self.assertEqual(call_count, first_calls + 1)

                # Subsequent request uses CACHE HIT.
                with self.assertLogs("ai_guru", level="INFO") as hit_logs:
                    cached_res = await analyzer.analyze_stored_image(image_id)
                self.assertEqual(cached_res.chapter_or_topic, "Recovered After Cooldown")
                self.assertEqual(call_count, first_calls + 1)
                self.assertIn("[CACHE HIT]", "\n".join(hit_logs.output))

        asyncio.run(run_bounded())

    def test_429_quota_error_does_not_retry_and_activates_cooldown(self) -> None:
        image_id = self._upload(PNG_A, "quota-429.png")
        call_models: list[str] = []

        def quota_exceeded(_api_key: str, model: str, *_args):
            call_models.append(model)
            raise genai_errors.ClientError(
                429,
                {"error": {"code": 429, "message": "RESOURCE_EXHAUSTED"}},
                None,
            )

        async def run_429():
            with patch("app.analyzer._run_gemini_analysis", side_effect=quota_exceeded):
                with self.assertLogs("ai_guru", level="INFO") as logs_429:
                    with self.assertRaises(HTTPException) as ctx1:
                        await analyzer.analyze_stored_image(image_id)
                self.assertEqual(ctx1.exception.status_code, 429)
                # Each model in priority order is attempted once (never retried on same model)
                self.assertEqual(
                    call_models,
                    [
                        "gemini-3-flash-preview",
                        "gemini-3.5-flash-lite",
                        "gemini-3.1-flash-lite",
                    ],
                )
                log_text = "\n".join(logs_429.output)
                self.assertIn("category=quota_exceeded_429, will_retry=False", log_text)
                self.assertNotIn("[GEMINI RETRY]", log_text)

                # Immediate follow-up request hits cooldown and does NOT call Gemini.
                with self.assertRaises(HTTPException) as ctx2:
                    await analyzer.analyze_stored_image(image_id)
                self.assertEqual(ctx2.exception.status_code, 429)
                self.assertEqual(len(call_models), 3)

        asyncio.run(run_429())

    def test_external_sqlite_processing_lock_waits_and_returns_cached_lesson(self) -> None:
        image_id = self._upload(PNG_A, "external-lock.png")
        acquired, _ = db.try_acquire_analysis_job(
            image_id, settings.prompt_version, lease_seconds=30.0
        )
        self.assertTrue(acquired)

        async def finish_external_job():
            await asyncio.sleep(0.2)
            db.save_lesson_with_concepts(
                image_id=image_id,
                subject_name="Math",
                chapter_or_topic="Saved By Other Worker",
                chapter_overview="Overview",
                message="Guru read your book! Let's learn together!",
                model_used="gemini-3.5-flash",
                prompt_version=settings.prompt_version,
                lesson_translations={
                    "en": db.LocalizedLessonFields(
                        subject_name="Math",
                        chapter_or_topic="Saved By Other Worker",
                        chapter_overview="Overview",
                    ),
                    "hi": db.LocalizedLessonFields(
                        subject_name="गणित",
                        chapter_or_topic="दूसरे वर्कर द्वारा सहेजा गया",
                        chapter_overview="सरल परिचय।",
                    ),
                    "gu": db.LocalizedLessonFields(
                        subject_name="ગણિત",
                        chapter_or_topic="બીજા વર્કર દ્વારા સાચવેલ",
                        chapter_overview="સરળ સમજ.",
                    ),
                },
                concepts=[
                    db.CachedConceptRecord(
                        title="Counting 1 to 5",
                        canonical_title_en="Counting 1 to 5",
                        explanation="Exp",
                        real_life_example="Ex",
                        story_narration="Story",
                        suggested_characters=["Guru"],
                        suggested_scenes=["Park"],
                        translations={
                            "en": db.LocalizedConceptFields(
                                title="Counting 1 to 5",
                                explanation="Exp",
                                real_life_example="Ex",
                                story_narration="Story",
                            ),
                            "hi": db.LocalizedConceptFields(
                                title="1 से 5 गिनती",
                                explanation="सरल व्याख्या।",
                                real_life_example="उदाहरण।",
                                story_narration="कहानी।",
                            ),
                            "gu": db.LocalizedConceptFields(
                                title="1 થી 5 ગણતરી",
                                explanation="સરળ સમજ.",
                                real_life_example="ઉદાહરણ.",
                                story_narration="વાર્તા.",
                            ),
                        },
                    )
                ],
            )
            db.mark_analysis_job_completed(image_id, settings.prompt_version)

        async def run_waiter():
            with patch(
                "app.analyzer._run_gemini_analysis",
                side_effect=AssertionError("Gemini must not be called while locked"),
            ):
                task = asyncio.create_task(finish_external_job())
                res = await analyzer.analyze_stored_image(image_id)
                await task
                return res

        result = asyncio.run(run_waiter())
        self.assertEqual(result.chapter_or_topic, "Saved By Other Worker")
        self.assertEqual(result.concepts[0].video_url, "/videos/counting-1-5.mp4")

    def test_external_lock_timeout_returns_409_and_expired_lease_recovers(self) -> None:
        image_id = self._upload(PNG_A, "busy.png")
        acquired, _ = db.try_acquire_analysis_job(
            image_id, settings.prompt_version, lease_seconds=30.0
        )
        self.assertTrue(acquired)

        async def check_busy_timeout():
            with patch.object(analyzer, "GEMINI_WAIT_TIMEOUT_SEC", 0.15), patch.object(
                analyzer, "EXTERNAL_POLL_INTERVAL_SEC", 0.05
            ), patch(
                "app.analyzer._run_gemini_analysis",
                side_effect=AssertionError("Gemini must not be called while locked"),
            ):
                with self.assertRaises(HTTPException) as ctx:
                    await analyzer.analyze_stored_image(image_id)
                self.assertEqual(ctx.exception.status_code, 409)

        asyncio.run(check_busy_timeout())

        # Simulate crashed worker whose lease has expired
        expired_iso = (datetime.now(timezone.utc) - timedelta(seconds=10)).isoformat()
        with db.get_connection() as conn:
            with conn:
                conn.execute(
                    "UPDATE analysis_jobs SET expires_at = ? WHERE image_id = ?",
                    (expired_iso, image_id),
                )

        with patch(
            "app.analyzer._run_gemini_analysis",
            return_value=(_sample_analysis("Recovered After Crash"), "gemini-3.5-flash"),
        ):
            recovered = asyncio.run(analyzer.analyze_stored_image(image_id))
        self.assertEqual(recovered.chapter_or_topic, "Recovered After Crash")

    def test_different_images_process_independently(self) -> None:
        image_a = self._upload(PNG_A, "a.png")
        image_b = self._upload(PNG_B, "b.png")

        gate_a_started = threading.Event()
        gate_a_release = threading.Event()

        def gated_gemini(api_key: str, model: str, image_bytes: bytes, mime_type: str):
            if image_bytes == PNG_A:
                gate_a_started.set()
                gate_a_release.wait(timeout=5.0)
                return _sample_analysis("Lesson A"), "gemini-3.5-flash"
            return _sample_analysis("Lesson B"), "gemini-3.5-flash"

        async def run_independent():
            with patch("app.analyzer._run_gemini_analysis", side_effect=gated_gemini):
                task_a = asyncio.create_task(analyzer.analyze_stored_image(image_a))
                await asyncio.to_thread(gate_a_started.wait, 5.0)

                # While image A is blocked in Gemini, image B completes without waiting.
                res_b = await analyzer.analyze_stored_image(image_b)
                self.assertEqual(res_b.chapter_or_topic, "Lesson B")
                self.assertFalse(task_a.done())

                gate_a_release.set()
                res_a = await task_a
                self.assertEqual(res_a.chapter_or_topic, "Lesson A")

        asyncio.run(run_independent())


if __name__ == "__main__":
    unittest.main()
