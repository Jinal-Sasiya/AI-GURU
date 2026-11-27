"""Tests for Gemini model selection, fallback ordering, and /api/gemini/health reporting."""

from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from app import analyzer
from app.config import Settings, settings
from app.main import app


class GeminiModelConfigTests(unittest.TestCase):
    def test_default_primary_and_tts_models(self) -> None:
        defaults = Settings(_env_file=None)
        self.assertEqual(defaults.gemini_model, "gemini-3-flash-preview")
        self.assertEqual(defaults.gemini_tts_model, "gemini-3.8-flash-tts")
        self.assertEqual(settings.gemini_model, "gemini-3-flash-preview")
        self.assertEqual(settings.gemini_tts_model, "gemini-3.8-flash-tts")

    def test_fallback_order_starts_with_primary_and_skips_unavailable_models(self) -> None:
        candidates = analyzer.get_candidate_models(settings.gemini_model)
        self.assertEqual(
            candidates,
            [
                "gemini-3-flash-preview",
                "gemini-3.5-flash-lite",
                "gemini-3.1-flash-lite",
            ],
        )
        for skipped in (
            "gemini-2.5-flash",
            "gemini-2.5-flash-lite",
            "gemini-3.5-flash",
            "gemini-3.6-flash",
            "gemini-3.7-flash",
            "gemini-3.8-flash",
        ):
            self.assertNotIn(skipped, candidates)

    def test_health_endpoint_reports_actual_configured_primary_model(self) -> None:
        orig_key = settings.gemini_api_key
        settings.gemini_api_key = "test-dummy-key"
        fake_client = MagicMock()
        fake_client.models.generate_content.return_value = SimpleNamespace(text="OK")
        try:
            with patch("app.main.genai.Client", return_value=fake_client):
                res = TestClient(app).get("/api/gemini/health")
        finally:
            settings.gemini_api_key = orig_key

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["success"])
        self.assertEqual(body["model"], "gemini-3-flash-preview")
        self.assertEqual(body["response_text"], "OK")
        fake_client.models.generate_content.assert_called_once_with(
            model="gemini-3-flash-preview",
            contents="Reply with the single word: OK",
        )

    def test_cors_origins_normalize_trailing_slashes_and_optional_regex(self) -> None:
        cfg = Settings(
            _env_file=None,
            cors_origins=" https://ai-guru.vercel.app/ , http://localhost:3000/// , ",
            cors_origin_regex="  ^https://.*\\.vercel\\.app$  ",
        )
        self.assertEqual(
            cfg.cors_origin_list,
            ["https://ai-guru.vercel.app", "http://localhost:3000"],
        )
        self.assertEqual(cfg.cors_origin_regex_value, r"^https://.*\.vercel\.app$")

        empty_regex_cfg = Settings(_env_file=None, cors_origin_regex="   ")
        self.assertIsNone(empty_regex_cfg.cors_origin_regex_value)

    def test_api_health_and_preflight_cors_headers(self) -> None:
        client = TestClient(app)
        res = client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"status": "ok", "service": settings.app_name})

        preflight = client.options(
            "/api/health",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "GET",
            },
        )
        self.assertEqual(preflight.status_code, 200)
        self.assertEqual(
            preflight.headers.get("access-control-allow-origin"),
            "http://localhost:3000",
        )


if __name__ == "__main__":
    unittest.main()
