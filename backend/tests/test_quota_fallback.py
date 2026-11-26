"""Tests for quota-aware Gemini model fallback, error classification, and persistent cooldowns."""

from __future__ import annotations

import base64
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from google.genai import errors as genai_errors

from app import analyzer, db
from app.config import settings
from app.main import app


PNG_BYTES_1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4z8DAwMAAgAQA"
    "Bf///8cAAAAASUVORK5CYII="
)
PNG_BYTES_2 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP8z8DAwMDEAAQAA"
    "gQAAZ4AAAAASUVORK5CYII="
)


def _sample_analysis(topic: str) -> analyzer.GeminiTextbookAnalysis:
    return analyzer.GeminiTextbookAnalysis(
        readable=True,
        subject_name="Mathematics",
        chapter_or_topic=topic,
        chapter_overview=f"Fun overview of {topic}",
        translations=analyzer.LessonTranslations(
            en=analyzer.LocalizedLessonText(
                subject_name="Mathematics",
                chapter_or_topic=topic,
                chapter_overview=f"Fun overview of {topic}",
            ),
            hi=analyzer.LocalizedLessonText(
                subject_name="गणित",
                chapter_or_topic="सरल गणित",
                chapter_overview="आसान गणित परिचय।",
            ),
            gu=analyzer.LocalizedLessonText(
                subject_name="ગણિત",
                chapter_or_topic="સરળ ગણિત",
                chapter_overview="સરળ ગણિત પરિચય.",
            ),
        ),
        concepts=[
            analyzer.GeminiConceptItem(
                canonical_title_en="Equal Groups",
                suggested_characters=["Aarav", "Mira"],
                suggested_scenes=["Garden"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Equal Groups",
                        explanation="Each group has the same number of items.",
                        real_life_example="3 plates with 4 apples each.",
                        story_narration="Count 3 plates of 4 apples together!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="बराबर समूह",
                        explanation="हर समूह में बराबर चीज़ें हैं।",
                        real_life_example="3 प्लेटों में 4-4 सेब।",
                        story_narration="आओ मिलकर सेब गिनें!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="સમાન જૂથ",
                        explanation="દરેક જૂથમાં સરખી વસ્તુઓ છે.",
                        real_life_example="3 થાળીમાં 4-4 સફરજન.",
                        story_narration="ચાલો સાથે સફરજન ગણીએ!",
                    ),
                ),
            )
        ],
    )


class QuotaAwareFallbackTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        tmp_path = Path(self._tmp.name)

        self.orig_db = settings.database_file
        self.orig_img = settings.image_storage_dir
        self.orig_upload = settings.temp_upload_dir
        self.orig_audio = settings.audio_storage_dir
        self.orig_video = settings.video_storage_dir
        self.orig_key = settings.gemini_api_key
        self.orig_delay = settings.gemini_retry_base_delay_sec
        self.orig_retry_attempts = settings.gemini_max_retry_attempts

        settings.database_file = str(tmp_path / "quota_test.db")
        settings.image_storage_dir = str(tmp_path / "images")
        settings.temp_upload_dir = str(tmp_path / "tmp_uploads")
        settings.audio_storage_dir = str(tmp_path / "audio")
        settings.video_storage_dir = str(tmp_path / "videos")
        settings.gemini_api_key = "AIzaTestFakeSecretKey9999999999999999"
        settings.gemini_retry_base_delay_sec = 0.01
        settings.gemini_max_retry_attempts = 3

        db._INITIALIZED_DB_PATH = None
        db.init_db()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        settings.database_file = self.orig_db
        settings.image_storage_dir = self.orig_img
        settings.temp_upload_dir = self.orig_upload
        settings.audio_storage_dir = self.orig_audio
        settings.video_storage_dir = self.orig_video
        settings.gemini_api_key = self.orig_key
        settings.gemini_retry_base_delay_sec = self.orig_delay
        settings.gemini_max_retry_attempts = self.orig_retry_attempts
        db._INITIALIZED_DB_PATH = None
        self._tmp.cleanup()

    def _upload(self, raw: bytes, name: str) -> str:
        res = self.client.post(
            "/api/images/upload",
            files={"file": (name, raw, "image/png")},
        )
        self.assertEqual(res.status_code, 201)
        return res.json()["image_id"]

    def test_1_primary_429_immediately_falls_back_to_second_model_and_persists_cooldown(self) -> None:
        img1 = self._upload(PNG_BYTES_1, "ch-a.png")
        img2 = self._upload(PNG_BYTES_2, "ch-b.png")
        called_models: list[str] = []

        def mock_gemini(_key: str, model: str, *_args):
            called_models.append(model)
            if model == "gemini-3-flash-preview":
                raise genai_errors.ClientError(
                    429,
                    {"error": {"code": 429, "message": "Quota exceeded for RequestsPerDay (RPD)"}},
                    None,
                )
            return _sample_analysis("Fallback Model 2 Success"), model

        with patch("app.analyzer._run_gemini_analysis", side_effect=mock_gemini):
            with self.assertLogs("ai_guru", level="INFO") as logs1:
                r1 = self.client.post("/api/chapters/analyze", json={"image_ids": [img1]})
            self.assertEqual(r1.status_code, 200)
            self.assertEqual(
                called_models,
                ["gemini-3-flash-preview", "gemini-3.5-flash-lite"],
            )
            log_text1 = "\n".join(logs1.output)
            self.assertIn("category=rpd_quota_exhausted", log_text1)
            self.assertIn("fallback_triggered=True", log_text1)
            self.assertIn("final_model=gemini-3.5-flash-lite", log_text1)

            # Subsequent distinct chapter must skip primary (in SQLite cooldown) without hitting it!
            called_models.clear()
            with self.assertLogs("ai_guru", level="INFO") as logs2:
                r2 = self.client.post("/api/chapters/analyze", json={"image_ids": [img2]})
            self.assertEqual(r2.status_code, 200)
            self.assertEqual(called_models, ["gemini-3.5-flash-lite"])
            self.assertIn("[GEMINI MODEL SKIP] Skipping model=gemini-3-flash-preview", "\n".join(logs2.output))

            # Cooldown automatically expires (not permanently disabled)
            past_iso = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
            with db.get_connection() as conn:
                with conn:
                    conn.execute(
                        "UPDATE model_cooldowns SET cooldown_until = ? WHERE model_name = ?",
                        (past_iso, "gemini-3-flash-preview"),
                    )
            self.assertEqual(db.get_active_model_cooldowns(), {})

    def test_2_primary_503_retries_according_to_policy_then_falls_back(self) -> None:
        img1 = self._upload(PNG_BYTES_1, "ch-503.png")
        called_models: list[str] = []

        def mock_503(_key: str, model: str, *_args):
            called_models.append(model)
            if model == "gemini-3-flash-preview":
                raise genai_errors.ServerError(
                    503,
                    {"error": {"code": 503, "message": "The service is currently unavailable."}},
                    None,
                )
            return _sample_analysis("Recovered via Fallback"), model

        with patch("app.analyzer._run_gemini_analysis", side_effect=mock_503):
            with self.assertLogs("ai_guru", level="INFO") as logs:
                res = self.client.post("/api/chapters/analyze", json={"image_ids": [img1]})

        self.assertEqual(res.status_code, 200)
        self.assertEqual(
            called_models,
            [
                "gemini-3-flash-preview",
                "gemini-3-flash-preview",
                "gemini-3-flash-preview",
                "gemini-3.5-flash-lite",
            ],
        )
        log_text = "\n".join(logs.output)
        self.assertIn("category=service_unavailable_503, will_retry=True", log_text)
        self.assertIn("next_model=gemini-3.5-flash-lite", log_text)
        self.assertIn("final_model=gemini-3.5-flash-lite", log_text)

    def test_3_primary_and_second_429_fall_back_to_third_model(self) -> None:
        img1 = self._upload(PNG_BYTES_1, "ch-3rd.png")
        called_models: list[str] = []

        def mock_two_429(_key: str, model: str, *_args):
            called_models.append(model)
            if model == "gemini-3-flash-preview":
                raise genai_errors.ClientError(
                    429,
                    {"error": {"code": 429, "message": "RequestsPerMinute (RPM) exceeded"}},
                    None,
                )
            if model == "gemini-3.5-flash-lite":
                raise genai_errors.ClientError(
                    429,
                    {"error": {"code": 429, "message": "TokensPerMinute (TPM) limit reached"}},
                    None,
                )
            return _sample_analysis("Third Model Worked"), model

        with patch("app.analyzer._run_gemini_analysis", side_effect=mock_two_429):
            with self.assertLogs("ai_guru", level="INFO") as logs:
                res = self.client.post("/api/chapters/analyze", json={"image_ids": [img1]})

        self.assertEqual(res.status_code, 200)
        self.assertEqual(
            called_models,
            [
                "gemini-3-flash-preview",
                "gemini-3.5-flash-lite",
                "gemini-3.1-flash-lite",
            ],
        )
        log_text = "\n".join(logs.output)
        self.assertIn("category=rpm_limit_exceeded", log_text)
        self.assertIn("category=tpm_limit_exceeded", log_text)
        self.assertIn("final_model=gemini-3.1-flash-lite", log_text)

    def test_4_all_models_fail_returns_clear_model_specific_error(self) -> None:
        img1 = self._upload(PNG_BYTES_1, "ch-all-fail.png")
        called_models: list[str] = []

        def mock_all_fail(_key: str, model: str, *_args):
            called_models.append(model)
            if model == "gemini-3-flash-preview":
                raise genai_errors.ClientError(
                    429, {"error": {"code": 429, "message": "RPD exhausted"}}, None
                )
            if model == "gemini-3.5-flash-lite":
                raise genai_errors.ClientError(
                    404, {"error": {"code": 404, "message": "Model not found"}}, None
                )
            raise genai_errors.ServerError(
                500, {"error": {"code": 500, "message": "Internal error"}}, None
            )

        with patch("app.analyzer._run_gemini_analysis", side_effect=mock_all_fail):
            res = self.client.post("/api/chapters/analyze", json={"image_ids": [img1]})

        self.assertEqual(res.status_code, 503)
        detail = res.json()["detail"]
        self.assertIn("gemini-3-flash-preview: rpd_quota_exhausted", detail)
        self.assertIn("gemini-3.5-flash-lite: model_not_found", detail)
        self.assertIn("gemini-3.1-flash-lite: server_error_5xx", detail)
        self.assertEqual(
            called_models,
            [
                "gemini-3-flash-preview",
                "gemini-3.5-flash-lite",
                "gemini-3.1-flash-lite",
                "gemini-3.1-flash-lite",
            ],
        )

    def test_5_invalid_api_key_aborts_without_cycling_or_leaking_key(self) -> None:
        img1 = self._upload(PNG_BYTES_1, "ch-bad-key.png")
        called_models: list[str] = []

        def mock_bad_key(key: str, model: str, *_args):
            called_models.append(model)
            raise genai_errors.ClientError(
                401,
                {"error": {"code": 401, "message": f"API key not valid: {key}"}},
                None,
            )

        with patch("app.analyzer._run_gemini_analysis", side_effect=mock_bad_key):
            with self.assertLogs("ai_guru", level="INFO") as logs:
                res = self.client.post("/api/chapters/analyze", json={"image_ids": [img1]})

        self.assertEqual(res.status_code, 401)
        self.assertEqual(called_models, ["gemini-3-flash-preview"])
        self.assertEqual(db.get_active_model_cooldowns(), {})
        combined_text = res.json()["detail"] + "\n" + "\n".join(logs.output)
        self.assertNotIn(settings.gemini_api_key, combined_text)
        self.assertIn("invalid_api_key", "\n".join(logs.output))

    def test_6_and_7_cached_chapter_and_builtin_chapter3_zero_gemini_calls(self) -> None:
        img1 = self._upload(PNG_BYTES_1, "ch-cached.png")

        with patch(
            "app.analyzer._run_gemini_analysis",
            return_value=(_sample_analysis("Cached Chapter"), "gemini-3-flash-preview"),
        ) as first_mock:
            first = self.client.post("/api/chapters/analyze", json={"image_ids": [img1]})
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first_mock.call_count, 1)

        with patch(
            "app.analyzer._run_gemini_analysis",
            side_effect=AssertionError("Must not call Gemini for cached or builtin chapters"),
        ):
            cached = self.client.post("/api/chapters/analyze", json={"image_ids": [img1]})
            ch3 = self.client.get("/api/lessons/chapter-3")
            ch3_meta = self.client.get("/api/chapters/chapter-3-addition")

        self.assertEqual(cached.status_code, 200)
        self.assertTrue(cached.json()["cached"])
        self.assertEqual(ch3.status_code, 200)
        self.assertEqual(ch3_meta.status_code, 200)


if __name__ == "__main__":
    unittest.main()
