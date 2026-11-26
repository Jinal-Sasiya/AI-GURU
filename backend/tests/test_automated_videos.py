"""Tests for strictly free programmatic educational video generation and caching."""

from __future__ import annotations

import asyncio
import shutil
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import analyzer, db, video_engine, video_service
from app.config import settings
from app.main import app

PNG_SAMPLE = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
)


def _trilingual_multi_subject_analysis() -> analyzer.GeminiTextbookAnalysis:
    return analyzer.GeminiTextbookAnalysis(
        readable=True,
        subject_name="Primary Discovery",
        chapter_or_topic="Numbers, Plants and Kindness",
        chapter_overview="Learn adding apples, growing seeds, and sharing toys.",
        translations=analyzer.LessonTranslations(
            en=analyzer.LocalizedLessonText(
                subject_name="Primary Discovery",
                chapter_or_topic="Numbers, Plants and Kindness",
                chapter_overview="Learn adding apples, growing seeds, and sharing toys.",
            ),
            hi=analyzer.LocalizedLessonText(
                subject_name="प्रारंभिक ज्ञान",
                chapter_or_topic="संख्याएँ, पौधे और दयालुता",
                chapter_overview="सेब जोड़ना, बीज उगाना और खिलौने बाँटना सीखें।",
            ),
            gu=analyzer.LocalizedLessonText(
                subject_name="પ્રાથમિક જ્ઞાન",
                chapter_or_topic="સંખ્યાઓ, છોડ અને દયા",
                chapter_overview="સફરજન ઉમેરવા, બીજ ઉગાડવા અને રમકડાં વહેંચતા શીખો.",
            ),
        ),
        concepts=[
            analyzer.GeminiConceptItem(
                canonical_title_en="Adding Apples Together",
                suggested_characters=["Bunny", "Guru"],
                suggested_scenes=["Sunny orchard"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Adding Apples Together",
                        explanation="Three apples plus two more apples make five apples altogether!",
                        real_life_example="Put 3 red apples and 2 more apples in a basket.",
                        story_narration="Bunny finds 3 apples, then 2 more join them to make 5!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="सेब जोड़ना",
                        explanation="तीन सेब और दो सेब मिलकर पाँच सेब बनते हैं!",
                        real_life_example="टोकरी में 3 लाल सेब और 2 और सेब रखें।",
                        story_narration="खरगोश को 3 सेब मिले और 2 और जुड़ गए, कुल 5 हुए!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="સફરજન ઉમેરવા",
                        explanation="ત્રણ સફરજન અને બે વધુ સફરજન મળીને પાંચ થાય છે!",
                        real_life_example="ટોપલીમાં 3 લાલ સફરજન અને 2 બીજા મૂકો.",
                        story_narration="સસલાને 3 સફરજન મળ્યા અને બીજા 2 ઉમેરાતા 5 થયા!",
                    ),
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="How a Little Seed Grows",
                suggested_characters=["Butterfly"],
                suggested_scenes=["Garden soil under sunlight"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="How a Little Seed Grows",
                        explanation="A seed needs water and sunlight to sprout roots, leaves, and a flower.",
                        real_life_example="Watering a tiny pot plant near a sunny window.",
                        story_narration="Raindrops wake the sleeping seed and warm sunlight blooms a flower!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="छोटा बीज कैसे उगता है",
                        explanation="बीज को जड़ें, पत्तियाँ और फूल उगाने के लिए पानी और धूप चाहिए।",
                        real_life_example="धूप वाली खिड़की के पास गमले में पानी डालना।",
                        story_narration="बारिश की बूँदों ने बीज जगाया और धूप से सुंदर फूल खिल गया!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="નાનું બીજ કેવી રીતે ઉગે છે",
                        explanation="બીજને મૂળ, પાંદડા અને ફૂલ ઉગાડવા પાણી અને સૂર્યપ્રકાશ જોઈએ.",
                        real_life_example="તડકાવાળી બારી પાસે કૂંડામાં પાણી પાવું.",
                        story_narration="વરસાદના ટીપાંથી બીજ જાગ્યું અને તડકાથી સુંદર ફૂલ ખીલ્યું!",
                    ),
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Sharing Toys with Friends",
                suggested_characters=["Bear"],
                suggested_scenes=["Cozy playroom"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Sharing Toys with Friends",
                        explanation="When we share blocks and smile together, everyone feels happy.",
                        real_life_example="Handing a colorful toy block to your classmate.",
                        story_narration="Bear shares bright blocks with friends and makes everyone smile!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="दोस्तों संग खिलौने बाँटना",
                        explanation="खिलौने बाँटने से सब खुश होकर साथ खेलते हैं।",
                        real_life_example="अपने दोस्त को रंगीन ब्लॉक देना।",
                        story_narration="भालू ने दोस्तों के साथ ब्लॉक बाँटे और सब मुस्कुराने लगे!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="મિત્રો સાથે રમકડાં વહેંચવા",
                        explanation="રમકડાં વહેંચવાથી બધા ખુશ થઈને સાથે રમે છે.",
                        real_life_example="તમારા મિત્રને રંગીન બ્લોક આપવો.",
                        story_narration="રીંછે મિત્રો સાથે બ્લોક્સ વહેંચ્યા અને બધા હસી પડ્યા!",
                    ),
                ),
            ),
        ],
    )


class AutomatedVideoGenerationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="ai_guru_autovid_test_"))
        self.orig_db_file = settings.database_file
        self.orig_img_dir = settings.image_storage_dir
        self.orig_audio_dir = settings.audio_storage_dir
        self.orig_video_dir = settings.video_storage_dir
        self.orig_tmp_dir = settings.temp_upload_dir
        self.orig_fps = settings.video_fps

        settings.database_file = str(self.temp_dir / "data" / "ai_guru.db")
        settings.image_storage_dir = str(self.temp_dir / "storage" / "images")
        settings.audio_storage_dir = str(self.temp_dir / "storage" / "audio")
        settings.video_storage_dir = str(self.temp_dir / "storage" / "videos")
        settings.temp_upload_dir = str(self.temp_dir / "tmp_uploads")
        settings.video_fps = 12  # fast valid H.264 rendering in tests
        settings.gemini_api_key = "test-dummy-key"
        db._INITIALIZED_DB_PATH = None

        db.init_db()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        settings.database_file = self.orig_db_file
        settings.image_storage_dir = self.orig_img_dir
        settings.audio_storage_dir = self.orig_audio_dir
        settings.video_storage_dir = self.orig_video_dir
        settings.temp_upload_dir = self.orig_tmp_dir
        settings.video_fps = self.orig_fps
        db._INITIALIZED_DB_PATH = None
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def _seed_multi_concept_lesson(self) -> tuple[str, list[dict]]:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("lesson.png", PNG_SAMPLE, "image/png")},
        ).json()
        with patch(
            "app.analyzer._run_gemini_analysis",
            return_value=(_trilingual_multi_subject_analysis(), "gemini-3-flash-preview"),
        ):
            res = self.client.post(
                "/api/images/analyze",
                json={"image_id": up["image_id"]},
            )
        self.assertEqual(res.status_code, 200)
        return up["image_id"], res.json()["concepts"]

    def test_scene_selector_covers_math_science_phonics_and_fallback(self) -> None:
        specs = [
            video_engine.build_scene_spec(
                db.ConceptVideoContext(
                    concept_id="c1",
                    lesson_id="l1",
                    subject_name="Math",
                    chapter_or_topic="Addition",
                    title="Adding 3 and 2",
                    explanation="3 + 2 equals 5 apples",
                    real_life_example="3 apples plus 2 more apples",
                    story_narration="Apples join together.",
                    suggested_characters=["Bunny"],
                    suggested_scenes=["Orchard"],
                )
            ),
            video_engine.build_scene_spec(
                db.ConceptVideoContext(
                    concept_id="c2",
                    lesson_id="l1",
                    subject_name="Math",
                    chapter_or_topic="Subtraction",
                    title="Take Away Balloons",
                    explanation="Start with 5 balloons and subtract 2.",
                    real_life_example="5 - 2 = 3 left",
                    story_narration="Two balloons float away.",
                    suggested_characters=["Bear"],
                    suggested_scenes=["Park"],
                )
            ),
            video_engine.build_scene_spec(
                db.ConceptVideoContext(
                    concept_id="c3",
                    lesson_id="l1",
                    subject_name="Science",
                    chapter_or_topic="Weather",
                    title="The Water Cycle and Rain",
                    explanation="Sun warms water to form clouds and rain.",
                    real_life_example="Rain falls into a pond.",
                    story_narration="Droplets rise up and fall back down.",
                    suggested_characters=["Fish"],
                    suggested_scenes=["Pond"],
                )
            ),
            video_engine.build_scene_spec(
                db.ConceptVideoContext(
                    concept_id="c4",
                    lesson_id="l1",
                    subject_name="English",
                    chapter_or_topic="ABC",
                    title="Letter A for Apple",
                    explanation="Sound of letter 'A'.",
                    real_life_example="A is for Apple.",
                    story_narration="Look at bright letter A.",
                    suggested_characters=["Guru"],
                    suggested_scenes=["Book"],
                )
            ),
            video_engine.build_scene_spec(
                db.ConceptVideoContext(
                    concept_id="c5",
                    lesson_id="l1",
                    subject_name="Math",
                    chapter_or_topic="Geometry",
                    title="Fun Shapes",
                    explanation="Circle and triangle have different corners.",
                    real_life_example="A round wheel and a sail.",
                    story_narration="Shapes dance together.",
                    suggested_characters=[],
                    suggested_scenes=[],
                )
            ),
            video_engine.build_scene_spec(
                db.ConceptVideoContext(
                    concept_id="c6",
                    lesson_id="l1",
                    subject_name="EVS",
                    chapter_or_topic="Good Habits",
                    title="Being Kind to Pets",
                    explanation="Speak softly and care for pets.",
                    real_life_example="Giving fresh water to a puppy.",
                    story_narration="Kindness brings big smiles.",
                    suggested_characters=["Bunny"],
                    suggested_scenes=["Garden"],
                )
            ),
        ]
        self.assertEqual(
            [s.template_name for s in specs],
            [
                "addition",
                "subtraction",
                "water_weather_cycle",
                "language_phonics",
                "shapes_colors",
                "storybook_process_fallback",
            ],
        )
        for s in specs:
            self.assertGreaterEqual(s.duration_sec, 10.0)
            self.assertLessEqual(s.duration_sec, 20.0)

    def test_end_to_end_dynamic_mp4_generation_caching_and_reopen_no_gemini_calls(self) -> None:
        image_id, concepts = self._seed_multi_concept_lesson()
        self.assertEqual(len(concepts), 3)

        # Ensure Gemini image analysis and Gemini TTS are never called during video generation
        with (
            patch(
                "app.analyzer._run_gemini_analysis",
                side_effect=AssertionError("Video generation must not call Gemini analysis"),
            ),
            patch(
                "app.narrator._run_gemini_tts",
                side_effect=AssertionError("Video generation must not call Gemini TTS"),
            ),
        ):
            generated_urls: list[str] = []
            for concept in concepts:
                res = self.client.post(
                    "/api/videos/generate",
                    json={"concept_id": concept["concept_id"]},
                )
                self.assertEqual(res.status_code, 200)
                body = res.json()
                self.assertTrue(body["success"])
                self.assertEqual(body["status"], "ready")
                self.assertEqual(body["source"], "generated")
                self.assertFalse(body["cached"])
                self.assertGreaterEqual(body["duration_sec"], 10.0)
                self.assertLessEqual(body["duration_sec"], 20.0)
                generated_urls.append(body["video_url"])

                # Stream actual rendered MP4 file
                mp4_res = self.client.get(body["video_url"])
                self.assertEqual(mp4_res.status_code, 200)
                self.assertEqual(mp4_res.headers["content-type"], "video/mp4")
                self.assertIn(b"ftyp", mp4_res.content[:32])
                self.assertGreater(len(mp4_res.content), 5_000)

            self.assertEqual(len(set(generated_urls)), 3)

            # Second generate call for Concept 0 must hit persistent cache without re-rendering
            with patch(
                "app.video_service.render_concept_video_to_file",
                side_effect=AssertionError("Cached video should not re-render"),
            ):
                cached_res = self.client.post(
                    "/api/videos/generate",
                    json={"concept_id": concepts[0]["concept_id"]},
                )
            self.assertEqual(cached_res.status_code, 200)
            self.assertTrue(cached_res.json()["cached"])
            self.assertEqual(cached_res.json()["video_url"], generated_urls[0])

            # Reopening the lesson returns cached generated video metadata for every concept
            reopen_res = self.client.post(
                "/api/images/analyze",
                json={"image_id": image_id},
            )
            self.assertEqual(reopen_res.status_code, 200)
            reopened_concepts = reopen_res.json()["concepts"]
            self.assertEqual([c["video_url"] for c in reopened_concepts], generated_urls)
            self.assertEqual(
                [c["video_source"] for c in reopened_concepts],
                ["generated", "generated", "generated"],
            )
            self.assertEqual(
                [c["video_status"] for c in reopened_concepts],
                ["ready", "ready", "ready"],
            )

    def test_concurrent_video_requests_render_once_and_failed_render_recovers(self) -> None:
        _, concepts = self._seed_multi_concept_lesson()
        cid = concepts[0]["concept_id"]

        render_calls = 0
        lock = threading.Lock()

        def slow_fake_render(spec, target_path: Path, **_kwargs) -> int:
            nonlocal render_calls
            with lock:
                render_calls += 1
            time.sleep(0.15)
            target_path.parent.mkdir(parents=True, exist_ok=True)
            data = b"\x00\x00\x00\x18ftypisom" + (b"\x00" * 512)
            target_path.write_bytes(data)
            return len(data)

        async def run_parallel():
            req = video_service.VideoGenerateRequest(concept_id=cid)
            with patch("app.video_service.render_concept_video_to_file", side_effect=slow_fake_render):
                return await asyncio.gather(
                    video_service.generate_or_get_concept_video(req),
                    video_service.generate_or_get_concept_video(req),
                    video_service.generate_or_get_concept_video(req),
                )

        results = asyncio.run(run_parallel())
        self.assertEqual(render_calls, 1)
        self.assertEqual(len({r.video_id for r in results}), 1)
        self.assertEqual(sum(1 for r in results if not r.cached), 1)
        self.assertEqual(sum(1 for r in results if r.cached), 2)

        # Test failure status & retry recovery on Concept 1
        cid2 = concepts[1]["concept_id"]
        with patch(
            "app.video_service.render_concept_video_to_file",
            side_effect=RuntimeError("simulated encoder crash"),
        ):
            fail_res = self.client.post("/api/videos/generate", json={"concept_id": cid2})
        self.assertEqual(fail_res.status_code, 500)

        status_res = self.client.get(f"/api/videos/status/{cid2}")
        self.assertEqual(status_res.status_code, 200)
        self.assertEqual(status_res.json()["status"], "failed")

        # Subsequent retry recovers cleanly
        with patch("app.video_service.render_concept_video_to_file", side_effect=slow_fake_render):
            retry_res = self.client.post("/api/videos/generate", json={"concept_id": cid2})
        self.assertEqual(retry_res.status_code, 200)
        self.assertEqual(retry_res.json()["status"], "ready")

        # Verify validation & path traversal protections
        self.assertIn(self.client.get("/api/videos/file/..%2Fsecret").status_code, (400, 404))
        self.assertEqual(self.client.get("/api/videos/file/bad..id").status_code, 400)
        self.assertEqual(
            self.client.post("/api/videos/generate", json={"concept_id": "../bad"}).status_code,
            400,
        )
        self.assertEqual(
            self.client.post("/api/videos/generate", json={"concept_id": "missing_123"}).status_code,
            404,
        )


if __name__ == "__main__":
    unittest.main()
