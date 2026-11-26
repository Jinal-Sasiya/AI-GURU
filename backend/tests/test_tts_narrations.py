"""Tests for Step 3A multilingual Gemini TTS narration and SQLite audio caching."""

from __future__ import annotations

import asyncio
import io
import shutil
import sqlite3
import tempfile
import threading
import time
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors

from app import analyzer, db, narrator
from app.config import settings
from app.main import app

PNG_SAMPLE = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
)


def _fake_pcm_bytes(num_frames: int = 240) -> bytes:
    """Create 16-bit signed little-endian mono PCM audio frames."""
    return b"\x01\x00\xff\xff" * (num_frames // 2)


def _sample_multilingual_analysis() -> analyzer.GeminiTextbookAnalysis:
    return analyzer.GeminiTextbookAnalysis(
        readable=True,
        subject_name="Math",
        chapter_or_topic="Fun with Numbers",
        chapter_overview="Let us count from one to five.",
        translations=analyzer.LessonTranslations(
            en=analyzer.LocalizedLessonText(
                subject_name="Math",
                chapter_or_topic="Fun with Numbers",
                chapter_overview="Let us count from one to five.",
            ),
            hi=analyzer.LocalizedLessonText(
                subject_name="गणित",
                chapter_or_topic="संख्याओं के साथ मज़ा",
                chapter_overview="चलो एक से पाँच तक गिनते हैं।",
            ),
            gu=analyzer.LocalizedLessonText(
                subject_name="ગણિત",
                chapter_or_topic="સંખ્યાઓ સાથે મજા",
                chapter_overview="ચાલો એક થી પાંચ સુધી ગણીએ.",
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
                        explanation="We count one, two, three, four, five.",
                        real_life_example="Five fingers on one hand.",
                        story_narration="Bunny counts five bright flowers!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="1 से 5 तक गिनती",
                        explanation="हम एक, दो, तीन, चार, पाँच गिनते हैं।",
                        real_life_example="हाथ की पाँच उँगलियाँ।",
                        story_narration="खरगोश ने पाँच फूल गिने!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="1 થી 5 સુધી ગણતરી",
                        explanation="આપણે એક, બે, ત્રણ, ચાર, પાંચ ગણીએ છીએ.",
                        real_life_example="હાથની પાંચ આંગળીઓ.",
                        story_narration="સસલાએ પાંચ સુંદર ફૂલો ગણ્યા!",
                    ),
                ),
            )
        ],
    )


class TtsNarrationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="ai_guru_tts_test_"))
        self.orig_db_file = settings.database_file
        self.orig_img_dir = settings.image_storage_dir
        self.orig_audio_dir = settings.audio_storage_dir
        self.orig_tmp_dir = settings.temp_upload_dir
        self.orig_tts_model = settings.gemini_tts_model
        self.orig_tts_voice = settings.gemini_tts_voice
        self.orig_tts_backoff = settings.gemini_tts_retry_base_delay_sec
        self.orig_tts_cooldown = settings.tts_quota_cooldown_sec

        settings.database_file = str(self.temp_dir / "data" / "ai_guru.db")
        settings.image_storage_dir = str(self.temp_dir / "storage" / "images")
        settings.audio_storage_dir = str(self.temp_dir / "storage" / "audio")
        settings.temp_upload_dir = str(self.temp_dir / "tmp_uploads")
        settings.gemini_api_key = "test-dummy-key"
        settings.gemini_tts_model = "gemini-3.8-flash-tts"
        settings.gemini_tts_voice = "Kore"
        settings.gemini_tts_retry_base_delay_sec = 0.01
        settings.tts_quota_cooldown_sec = 30.0
        narrator._TTS_QUOTA_COOLDOWN_UNTIL.clear()
        db._INITIALIZED_DB_PATH = None

        db.init_db()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        settings.database_file = self.orig_db_file
        settings.image_storage_dir = self.orig_img_dir
        settings.audio_storage_dir = self.orig_audio_dir
        settings.temp_upload_dir = self.orig_tmp_dir
        settings.gemini_tts_model = self.orig_tts_model
        settings.gemini_tts_voice = self.orig_tts_voice
        settings.gemini_tts_retry_base_delay_sec = self.orig_tts_backoff
        settings.tts_quota_cooldown_sec = self.orig_tts_cooldown
        narrator._TTS_QUOTA_COOLDOWN_UNTIL.clear()
        db._INITIALIZED_DB_PATH = None
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def _seed_analyzed_concept(self) -> str:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("numbers.png", PNG_SAMPLE, "image/png")},
        ).json()
        with (
            patch(
                "app.analyzer._run_gemini_analysis",
                return_value=(_sample_multilingual_analysis(), "gemini-3.5-flash"),
            ),
            patch(
                "app.narrator._run_gemini_tts",
                side_effect=AssertionError("Analyze must never eagerly generate TTS"),
            ),
        ):
            res = self.client.post(
                "/api/images/analyze",
                json={"image_id": up["image_id"]},
            )
        self.assertEqual(res.status_code, 200)
        return res.json()["concepts"][0]["concept_id"]

    def test_pcm_to_wav_conversion_headers_and_frames(self) -> None:
        pcm = _fake_pcm_bytes(320)
        wav_bytes, mime = narrator.convert_pcm_to_wav(
            pcm, "audio/L16;codec=pcm;rate=24000"
        )
        self.assertEqual(mime, "audio/wav")
        self.assertTrue(wav_bytes.startswith(b"RIFF"))
        self.assertEqual(wav_bytes[8:12], b"WAVE")

        with wave.open(io.BytesIO(wav_bytes), "rb") as reader:
            self.assertEqual(reader.getnchannels(), 1)
            self.assertEqual(reader.getsampwidth(), 2)
            self.assertEqual(reader.getframerate(), 24_000)
            self.assertEqual(reader.readframes(reader.getnframes()), pcm)

    def test_multilingual_speak_cache_hits_and_distinct_languages_sections(self) -> None:
        concept_id = self._seed_analyzed_concept()
        seen_calls: list[tuple[str, str, str]] = []

        def fake_tts(
            api_key: str,
            model_name: str,
            voice_name: str,
            language_code: str,
            text: str,
        ):
            seen_calls.append((model_name, voice_name, language_code))
            return _fake_pcm_bytes(480), "audio/L16;codec=pcm;rate=24000", model_name

        with patch("app.narrator._run_gemini_tts", side_effect=fake_tts):
            # 1. Generate en, hi, gu for 'explanation' -> separate cached entries
            en_first = self.client.post(
                "/api/narrations/speak",
                json={
                    "concept_id": concept_id,
                    "language_code": "en",
                    "section": "explanation",
                },
            )
            hi_first = self.client.post(
                "/api/narrations/speak",
                json={
                    "concept_id": concept_id,
                    "language_code": "hi",
                    "section": "explanation",
                },
            )
            gu_first = self.client.post(
                "/api/narrations/speak",
                json={
                    "concept_id": concept_id,
                    "language_code": "gu",
                    "section": "explanation",
                },
            )
            # 2. Different section ('full') generates separate audio
            en_full = self.client.post(
                "/api/narrations/speak",
                json={
                    "concept_id": concept_id,
                    "language_code": "en",
                    "section": "full",
                },
            )
            # 3. Repeated request hits SQLite + disk cache without Gemini TTS call
            hi_cached = self.client.post(
                "/api/narrations/speak",
                json={
                    "concept_id": concept_id,
                    "language_code": "hi",
                    "section": "explanation",
                },
            )

        for resp in (en_first, hi_first, gu_first, en_full, hi_cached):
            self.assertEqual(resp.status_code, 200)

        self.assertEqual(len(seen_calls), 4)
        self.assertFalse(en_first.json()["cached"])
        self.assertFalse(hi_first.json()["cached"])
        self.assertFalse(gu_first.json()["cached"])
        self.assertFalse(en_full.json()["cached"])
        self.assertTrue(hi_cached.json()["cached"])
        self.assertEqual(hi_first.json()["audio_id"], hi_cached.json()["audio_id"])

        ids = {
            en_first.json()["audio_id"],
            hi_first.json()["audio_id"],
            gu_first.json()["audio_id"],
            en_full.json()["audio_id"],
        }
        self.assertEqual(len(ids), 4)

        # Fetch actual WAV file from GET /api/narrations/audio/{audio_id}
        audio_res = self.client.get(hi_cached.json()["audio_url"])
        self.assertEqual(audio_res.status_code, 200)
        self.assertEqual(audio_res.headers["content-type"], "audio/wav")
        self.assertTrue(audio_res.content.startswith(b"RIFF"))

        with wave.open(io.BytesIO(audio_res.content), "rb") as reader:
            self.assertEqual(reader.getframerate(), 24_000)

        # Verify SQLite persistence and ON DELETE CASCADE cleanup
        with db.get_connection() as conn:
            self.assertEqual(
                conn.execute("SELECT COUNT(*) FROM concept_audio").fetchone()[0], 4
            )
            with conn:
                conn.execute("DELETE FROM concepts WHERE id = ?", (concept_id,))
            self.assertEqual(
                conn.execute("SELECT COUNT(*) FROM concept_audio").fetchone()[0], 0
            )

    def test_concurrent_duplicate_speak_requests_call_tts_once(self) -> None:
        concept_id = self._seed_analyzed_concept()
        call_count = 0
        lock = threading.Lock()

        def slow_tts(api_key, model_name, voice_name, language_code, text):
            nonlocal call_count
            with lock:
                call_count += 1
            time.sleep(0.15)
            return _fake_pcm_bytes(240), "audio/L16;codec=pcm;rate=24000", model_name

        async def run_concurrent():
            req = narrator.NarrationSpeakRequest(
                concept_id=concept_id,
                language_code="gu",
                section="story",
            )
            with patch("app.narrator._run_gemini_tts", side_effect=slow_tts):
                return await asyncio.gather(
                    narrator.generate_or_get_narration(req),
                    narrator.generate_or_get_narration(req),
                    narrator.generate_or_get_narration(req),
                )

        results = asyncio.run(run_concurrent())
        self.assertEqual(call_count, 1)
        self.assertEqual(len({r.audio_id for r in results}), 1)
        self.assertEqual(sum(1 for r in results if not r.cached), 1)
        self.assertEqual(sum(1 for r in results if r.cached), 2)

    def test_validation_errors_and_path_traversal_blocked(self) -> None:
        concept_id = self._seed_analyzed_concept()

        bad_concept = self.client.post(
            "/api/narrations/speak",
            json={
                "concept_id": "../etc/passwd",
                "language_code": "en",
                "section": "story",
            },
        )
        missing_concept = self.client.post(
            "/api/narrations/speak",
            json={
                "concept_id": "nonexistent_concept_123",
                "language_code": "en",
                "section": "story",
            },
        )
        bad_lang = self.client.post(
            "/api/narrations/speak",
            json={
                "concept_id": concept_id,
                "language_code": "fr",
                "section": "story",
            },
        )
        bad_section = self.client.post(
            "/api/narrations/speak",
            json={
                "concept_id": concept_id,
                "language_code": "en",
                "section": "quiz",
            },
        )
        bad_audio_id = self.client.get("/api/narrations/audio/..%2Fsecret")
        missing_audio = self.client.get(
            "/api/narrations/audio/0123456789abcdef0123456789abcdef"
        )

        self.assertEqual(bad_concept.status_code, 400)
        self.assertEqual(missing_concept.status_code, 404)
        self.assertEqual(bad_lang.status_code, 400)
        self.assertEqual(bad_section.status_code, 400)
        self.assertIn(bad_audio_id.status_code, (400, 404))
        self.assertEqual(missing_audio.status_code, 404)

    def test_quota_429_and_empty_audio_failures_not_cached(self) -> None:
        concept_id = self._seed_analyzed_concept()
        quota_calls = 0

        def quota_error(*_args):
            nonlocal quota_calls
            quota_calls += 1
            raise genai_errors.ClientError(
                429, {"error": {"code": 429, "message": "RESOURCE_EXHAUSTED"}}, None
            )

        with patch("app.narrator._run_gemini_tts", side_effect=quota_error):
            r1 = self.client.post(
                "/api/narrations/speak",
                json={
                    "concept_id": concept_id,
                    "language_code": "hi",
                    "section": "title",
                },
            )
            r2 = self.client.post(
                "/api/narrations/speak",
                json={
                    "concept_id": concept_id,
                    "language_code": "hi",
                    "section": "title",
                },
            )
        self.assertEqual(r1.status_code, 429)
        self.assertEqual(r2.status_code, 429)
        # 429 neither retries nor triggers a second call during cooldown
        self.assertEqual(quota_calls, 1)

        narrator._TTS_QUOTA_COOLDOWN_UNTIL.clear()
        with patch(
            "app.narrator._run_gemini_tts",
            return_value=(b"", "audio/L16;codec=pcm;rate=24000", "gemini-3.8-flash-tts"),
        ):
            bad_audio = self.client.post(
                "/api/narrations/speak",
                json={
                    "concept_id": concept_id,
                    "language_code": "en",
                    "section": "example",
                },
            )
        self.assertEqual(bad_audio.status_code, 502)

        with db.get_connection() as conn:
            self.assertEqual(
                conn.execute("SELECT COUNT(*) FROM concept_audio").fetchone()[0], 0
            )
        stored_files = list(settings.audio_storage_path.rglob("*"))
        self.assertEqual([p for p in stored_files if p.is_file()], [])


if __name__ == "__main__":
    unittest.main()
