"""Tests for Step 1 multilingual (en, hi, gu) generation, SQLite storage, and caching."""

from __future__ import annotations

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

PNG_SAMPLE = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
)


def _valid_multilingual_analysis() -> analyzer.GeminiTextbookAnalysis:
    return analyzer.GeminiTextbookAnalysis(
        readable=True,
        subject_name="Math",
        chapter_or_topic="Fun with Numbers",
        chapter_overview="Let us count cute objects from one to ten.",
        translations=analyzer.LessonTranslations(
            en=analyzer.LocalizedLessonText(
                subject_name="Math",
                chapter_or_topic="Fun with Numbers",
                chapter_overview="Let us count cute objects from one to ten.",
            ),
            hi=analyzer.LocalizedLessonText(
                subject_name="गणित",
                chapter_or_topic="संख्याओं के साथ मज़ा",
                chapter_overview="चलो एक से दस तक प्यारी चीज़ें गिनते हैं।",
            ),
            gu=analyzer.LocalizedLessonText(
                subject_name="ગણિત",
                chapter_or_topic="સંખ્યાઓ સાથે મજા",
                chapter_overview="ચાલો એક થી દસ સુધી સરસ વસ્તુઓ ગણીએ.",
            ),
        ),
        concepts=[
            analyzer.GeminiConceptItem(
                canonical_title_en="Counting 1 to 5",
                suggested_characters=["Bunny", "Guru"],
                suggested_scenes=["Sunny meadow with five flowers"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Counting 1 to 5",
                        explanation="We count one, two, three, four, five slowly.",
                        real_life_example="Five fingers on one hand.",
                        story_narration="Bunny hops across five bright flowers in the meadow!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="1 से 5 तक गिनती",
                        explanation="हम धीरे-धीरे एक, दो, तीन, चार, पाँच गिनते हैं।",
                        real_life_example="एक हाथ की पाँच उँगलियाँ।",
                        story_narration="नन्हा खरगोश बगीचे में पाँच चमकते फूलों पर कूदता है!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="1 થી 5 સુધી ગણતરી",
                        explanation="આપણે ધીમેથી એક, બે, ત્રણ, ચાર, પાંચ ગણીએ છીએ.",
                        real_life_example="એક હાથની પાંચ આંગળીઓ.",
                        story_narration="નાનું સસલું બગીચામાં પાંચ સુંદર ફૂલો પર કૂદકા મારે છે!",
                    ),
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Sharing Toys",
                suggested_characters=["Bear"],
                suggested_scenes=["Playroom with blocks"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Sharing Toys",
                        explanation="Sharing toys with friends makes playtime joyful.",
                        real_life_example="Passing a red ball to a friend.",
                        story_narration="Bear shares bright wooden blocks so everyone smiles together!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="खिलौने बाँटना",
                        explanation="दोस्तों के साथ खिलौने बाँटने से खेल और मज़ेदार बनता है।",
                        real_life_example="अपने दोस्त को लाल गेंद देना।",
                        story_narration="भालू अपने दोस्तों के साथ रंगीन ब्लॉक बाँटकर खुशी से खेलता है!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="રમકડાં વહેંચવા",
                        explanation="મિત્રો સાથે રમકડાં વહેંચવાથી રમવાની ખૂબ મજા આવે છે.",
                        real_life_example="મિત્રને લાલ દડો રમવા આપવો.",
                        story_narration="રીંછ પોતાના મિત્રો સાથે રંગીન બ્લોક્સ વહેંચીને હસીને રમે છે!",
                    ),
                ),
            ),
        ],
    )


class MultilingualStorageAndApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="ai_guru_i18n_test_"))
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

        db.init_db()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        settings.database_file = self.orig_db_file
        settings.image_storage_dir = self.orig_img_dir
        settings.temp_upload_dir = self.orig_tmp_dir
        settings.gemini_retry_base_delay_sec = self.orig_backoff
        db._INITIALIZED_DB_PATH = None
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_schema_constraints_and_cascade_on_translation_tables(self) -> None:
        with db.get_connection() as conn:
            lt_cols = {r["name"] for r in conn.execute("PRAGMA table_info(lesson_translations)")}
            ct_cols = {r["name"] for r in conn.execute("PRAGMA table_info(concept_translations)")}
            lt_fks = conn.execute("PRAGMA foreign_key_list(lesson_translations)").fetchall()
            ct_fks = conn.execute("PRAGMA foreign_key_list(concept_translations)").fetchall()

        self.assertEqual(
            lt_cols,
            {
                "id",
                "lesson_id",
                "language_code",
                "subject_name",
                "chapter_or_topic",
                "chapter_overview",
                "created_at",
            },
        )
        self.assertEqual(
            ct_cols,
            {
                "id",
                "concept_id",
                "language_code",
                "title",
                "explanation",
                "real_life_example",
                "story_narration",
                "created_at",
            },
        )
        self.assertEqual(lt_fks[0]["table"], "lessons")
        self.assertEqual(lt_fks[0]["on_delete"], "CASCADE")
        self.assertEqual(ct_fks[0]["table"], "concepts")
        self.assertEqual(ct_fks[0]["on_delete"], "CASCADE")

    def test_single_gemini_call_saves_and_serves_trilingual_lesson_with_cache_hit(self) -> None:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("numbers.png", PNG_SAMPLE, "image/png")},
        ).json()
        image_id = up["image_id"]

        call_count = 0

        def fake_gemini(*_args):
            nonlocal call_count
            call_count += 1
            return _valid_multilingual_analysis(), "gemini-3.5-flash"

        with patch("app.analyzer._run_gemini_analysis", side_effect=fake_gemini):
            first = self.client.post("/api/images/analyze", json={"image_id": image_id})
            second = self.client.post("/api/images/analyze", json={"image_id": image_id})

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(call_count, 1)
        self.assertEqual(first.json(), second.json())

        body = first.json()
        # Backward-compatible English top-level fields
        self.assertEqual(body["subject_name"], "Math")
        self.assertEqual(body["chapter_or_topic"], "Fun with Numbers")
        self.assertEqual(set(body["translations"].keys()), {"en", "hi", "gu"})
        self.assertEqual(body["translations"]["hi"]["chapter_or_topic"], "संख्याओं के साथ मज़ा")
        self.assertEqual(body["translations"]["gu"]["chapter_or_topic"], "સંખ્યાઓ સાથે મજા")

        concepts = body["concepts"]
        self.assertEqual(len(concepts), 2)
        self.assertEqual(concepts[0]["canonical_title_en"], "Counting 1 to 5")
        self.assertEqual(concepts[0]["video_url"], "/videos/counting-1-5.mp4")
        self.assertIsNone(concepts[1]["video_url"])
        self.assertEqual(concepts[0]["translations"]["hi"]["title"], "1 से 5 तक गिनती")
        self.assertEqual(concepts[0]["translations"]["gu"]["title"], "1 થી 5 સુધી ગણતરી")
        self.assertEqual(concepts[1]["translations"]["hi"]["title"], "खिलौने बाँटना")
        self.assertEqual(concepts[1]["translations"]["gu"]["title"], "રમકડાં વહેંચવા")

        # Verify SQLite uniqueness constraints & cascade deletion
        with db.get_connection() as conn:
            lt_count = conn.execute("SELECT COUNT(*) FROM lesson_translations").fetchone()[0]
            ct_count = conn.execute("SELECT COUNT(*) FROM concept_translations").fetchone()[0]
            self.assertEqual(lt_count, 3)
            self.assertEqual(ct_count, 6)

            lesson_id = conn.execute("SELECT id FROM lessons LIMIT 1").fetchone()[0]
            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute(
                    """
                    INSERT INTO lesson_translations (id, lesson_id, language_code, subject_name, chapter_or_topic, chapter_overview, created_at)
                    VALUES ('dup_lt', ?, 'hi', 'S', 'T', 'O', '2026-01-01T00:00:00Z')
                    """,
                    (lesson_id,),
                )

            with conn:
                conn.execute("DELETE FROM concepts WHERE id = ?", (concepts[0]["concept_id"],))
            remaining_ct = conn.execute("SELECT COUNT(*) FROM concept_translations").fetchone()[0]
            self.assertEqual(remaining_ct, 3)

    def test_incomplete_or_untranslated_multilingual_response_not_cached(self) -> None:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("broken_lang.png", PNG_SAMPLE, "image/png")},
        ).json()

        bad = _valid_multilingual_analysis()
        # Simulate Gemini leaving Hindi untranslated in English script
        bad.concepts[0].translations.hi = analyzer.LocalizedConceptText(
            title="Counting 1 to 5",
            explanation="Untranslated English text",
            real_life_example="Five fingers",
            story_narration="English story in Hindi slot",
        )

        with patch(
            "app.analyzer._run_gemini_analysis",
            return_value=(bad, "gemini-3.5-flash"),
        ):
            res = self.client.post("/api/images/analyze", json={"image_id": up["image_id"]})

        self.assertEqual(res.status_code, 502)
        with db.get_connection() as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM lessons").fetchone()[0], 0)
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM lesson_translations").fetchone()[0], 0)
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM concepts").fetchone()[0], 0)
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM concept_translations").fetchone()[0], 0)

    def test_legacy_v1_lesson_preserved_and_triggers_v2_generation(self) -> None:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("legacy_v1.png", PNG_SAMPLE, "image/png")},
        ).json()
        image_id = up["image_id"]

        # Seed a legacy single-language kindergarten-v1 row directly in SQLite
        with db.get_connection() as conn:
            with conn:
                conn.execute(
                    """
                    INSERT INTO lessons (
                        id, image_id, readable, subject_name, chapter_or_topic,
                        chapter_overview, message, model_used, prompt_version, created_at
                    ) VALUES ('legacy_lesson_1', ?, 1, 'Math', 'Old Lesson', 'Old Overview', 'Msg', 'm', 'kindergarten-v1', '2026-01-01T00:00:00Z')
                    """,
                    (image_id,),
                )
                conn.execute(
                    """
                    INSERT INTO concepts (
                        id, lesson_id, concept_order, title, explanation,
                        real_life_example, story_narration, suggested_characters_json, suggested_scenes_json
                    ) VALUES ('legacy_c1', 'legacy_lesson_1', 0, 'Counting 1 to 5', 'Exp', 'Ex', 'Story', '[]', '[]')
                    """
                )

        calls = 0

        def generate_v2(*_args):
            nonlocal calls
            calls += 1
            return _valid_multilingual_analysis(), "gemini-3.5-flash"

        with patch("app.analyzer._run_gemini_analysis", side_effect=generate_v2):
            res = self.client.post("/api/images/analyze", json={"image_id": image_id})

        self.assertEqual(res.status_code, 200)
        self.assertEqual(calls, 1)
        self.assertEqual(res.json()["translations"]["gu"]["subject_name"], "ગણિત")

        # Confirm the legacy v1 lesson and concept were NOT deleted
        with db.get_connection() as conn:
            versions = {
                row["prompt_version"]
                for row in conn.execute("SELECT prompt_version FROM lessons WHERE image_id = ?", (image_id,))
            }
            legacy_exists = conn.execute(
                "SELECT COUNT(*) FROM lessons WHERE id = 'legacy_lesson_1'"
            ).fetchone()[0]
        self.assertEqual(versions, {"kindergarten-v1", settings.prompt_version})
        self.assertEqual(legacy_exists, 1)


if __name__ == "__main__":
    unittest.main()
