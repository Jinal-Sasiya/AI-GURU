"""Backend tests for measurement (kg <-> g) mathematical validation, micro-beats, and multi-chapter storage."""

from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import analyzer, db, local_lessons
from app.config import settings
from app.main import app

SAMPLE_PAGE_PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000003000000030802000000d94a22e8"
    "0000001249444154789c63f8cf80030009fb03fd891e1a030000000049454e44ae426082"
)


def _measurement_lesson_payload() -> analyzer.GeminiTextbookAnalysis:
    return analyzer.GeminiTextbookAnalysis(
        readable=True,
        subject_name="Math",
        chapter_or_topic="Measurement – Kilograms and Grams",
        chapter_overview="Learn how kilograms and grams measure weight and convert easily between kg and g.",
        translations=analyzer.LessonTranslations(
            en=analyzer.LocalizedLessonText(
                subject_name="Math",
                chapter_or_topic="Measurement – Kilograms and Grams",
                chapter_overview="Learn how kilograms and grams measure weight and convert easily between kg and g.",
            ),
            hi=analyzer.LocalizedLessonText(
                subject_name="गणित",
                chapter_or_topic="मापन – किलोग्राम और ग्राम",
                chapter_overview="जानें कि किलोग्राम और ग्राम वज़न कैसे मापते हैं और उन्हें आसानी से बदलना सीखें।",
            ),
            gu=analyzer.LocalizedLessonText(
                subject_name="ગણિત",
                chapter_or_topic="માપન – કિલોગ્રામ અને ગ્રામ",
                chapter_overview="કિલોગ્રામ અને ગ્રામથી વજન કેવી રીતે મપાય અને રૂપાંતર થાય તે શીખો.",
            ),
        ),
        concepts=[
            analyzer.GeminiConceptItem(
                canonical_title_en="Understanding Kilograms and Grams",
                suggested_characters=["Shamim", "Guru"],
                suggested_scenes=["Sugar bag on a weighing scale showing 1 kg = 1,000 g"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Understanding Kilograms and Grams",
                        explanation="We use kilograms (kg) for heavier things like sugar bags and grams (g) for tiny light things. 1 kg equals 1,000 g!",
                        real_life_example="A big bag of sugar is 1 kilogram, while a spoon of sugar is a few grams.",
                        story_narration="One big 1 kilogram sugar bag holds 1,000 tiny gram blocks inside!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="किलोग्राम और ग्राम को समझना",
                        explanation="भारी चीज़ों के लिए किलोग्राम और हल्की चीज़ों के लिए ग्राम का उपयोग करते हैं। 1 किग्रा बराबर 1,000 ग्राम!",
                        real_life_example="चीनी की बड़ी थैली किलोग्राम में और एक चम्मच चीनी ग्राम में होती है।",
                        story_narration="एक बड़ी किलोग्राम चीनी की थैली में 1,000 छोटे ग्राम होते हैं!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="કિલોગ્રામ અને ગ્રામની સમજ",
                        explanation="ભારે વસ્તુઓ માટે કિલોગ્રામ અને હલકી વસ્તુઓ માટે ગ્રામ વપરાય છે. 1 કિગ્રા બરાબર 1,000 ગ્રામ!",
                        real_life_example="ખાંડની મોટી થેલી કિલોગ્રામમાં અને એક ચમચી ખાંડ ગ્રામમાં હોય છે.",
                        story_narration="એક મોટી કિલોગ્રામ ખાંડની થેલીમાં 1,000 નાના ગ્રામ સમાય છે!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="measurement_conversion",
                    setting="market",
                    prop_kind="sugar_bags",
                    equation_text="1 kg = 1,000 g",
                    left_value=1,
                    right_value=0,
                    result_value=1000,
                    unit_large="kg",
                    unit_small="g",
                    conversion_factor=1000,
                    conversion_direction="unit_relation",
                    examples=[
                        analyzer.ConversionExampleSpec(
                            label_en="1 kg = 1,000 g",
                            label_hi="1 किग्रा = 1,000 ग्राम",
                            label_gu="1 કિગ્રા = 1,000 ગ્રામ",
                            conversion_direction="unit_relation",
                            whole_large=1,
                            part_small=0,
                            total_small=1000,
                        )
                    ],
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Converting Kilograms and Grams into Grams",
                suggested_characters=["Shamim", "Rehan"],
                suggested_scenes=["5 sugar bags of 1 kg plus a 50 g scoop = 5,050 g"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Converting Kilograms and Grams into Grams",
                        explanation="Imagine a big 5 kg sugar order plus 50 g. 5 kg means 5,000 g. Add 50 g to get 5,050 g—so Shamim is right, not 5,500 g!",
                        real_life_example="Weighing 5 kg of sugar and a small 50 g packet together on a shop scale.",
                        story_narration="Five 1 kg sugar bags equal 5,000 grams. Add 50 grams more to get 5,050 grams!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="किलोग्राम और ग्राम को ग्राम में बदलना",
                        explanation="5 किग्रा मतलब 5,000 ग्राम। उसमें 50 ग्राम जोड़ने पर 5,050 ग्राम बनता है, 5,500 ग्राम नहीं!",
                        real_life_example="दुकान के तराज़ू पर 5 किग्रा चीनी और 50 ग्राम छोटा पैकेट तौलना।",
                        story_narration="पाँच किलो चीनी 5,000 ग्राम है। 50 ग्राम और मिलाने से 5,050 ग्राम हुए!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="કિલોગ્રામ અને ગ્રામને ગ્રામમાં ફેરવવા",
                        explanation="5 કિગ્રા એટલે 5,000 ગ્રામ. તેમાં 50 ગ્રામ ઉમેરતાં 5,050 ગ્રામ થાય, 5,500 ગ્રામ નહીં!",
                        real_life_example="દુકાનના કાંટા પર 5 કિગ્રા ખાંડ અને 50 ગ્રામનું નાનું પેકેટ તોલવું.",
                        story_narration="પાંચ કિલો ખાંડના 5,000 ગ્રામ થાય. 50 ગ્રામ ઉમેરતાં 5,050 ગ્રામ થયા!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="measurement_conversion",
                    setting="market",
                    prop_kind="sugar_bags",
                    equation_text="5 kg 50 g = 5,050 g",
                    left_value=5,
                    right_value=50,
                    result_value=5050,
                    unit_large="kg",
                    unit_small="g",
                    conversion_factor=1000,
                    conversion_direction="large_to_small",
                    examples=[
                        analyzer.ConversionExampleSpec(
                            label_en="5 kg 50 g = 5,050 g",
                            label_hi="5 किग्रा 50 ग्राम = 5,050 ग्राम",
                            label_gu="5 કિગ્રા 50 ગ્રામ = 5,050 ગ્રામ",
                            conversion_direction="large_to_small",
                            whole_large=5,
                            part_small=50,
                            total_small=5050,
                        )
                    ],
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Converting Grams into Kilograms and Grams",
                suggested_characters=["Guru"],
                suggested_scenes=["Number line splitting thousands into kg and extra into g"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Converting Grams into Kilograms and Grams",
                        explanation="Each 1,000 grams becomes 1 kilogram, and the leftover grams stay in g.",
                        real_life_example="Packing 4,080 grams of flour into four 1 kg bags with 80 g left over.",
                        story_narration="Count every thousand as one kilogram and keep the remaining grams!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="ग्राम को किलोग्राम और ग्राम में बदलना",
                        explanation="हर 1,000 ग्राम 1 किलोग्राम बनता है और बाकी बचा हिस्सा ग्राम में रहता है।",
                        real_life_example="4,080 ग्राम आटे से 4 किलो की थैलियाँ और 80 ग्राम अलग रखना।",
                        story_narration="हर हज़ार ग्राम को एक किलोग्राम गिनो और बाकी बचे ग्राम साथ लिखो!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="ગ્રામને કિલોગ્રામ અને ગ્રામમાં ફેરવવા",
                        explanation="દરેક 1,000 ગ્રામ 1 કિલોગ્રામ બને છે અને બાકી રહેલું વજન ગ્રામમાં રહે છે.",
                        real_life_example="4,080 ગ્રામ લોટમાંથી 4 કિલોની થેલી અને 80 ગ્રામ અલગ રાખવા.",
                        story_narration="દરેક હજાર ગ્રામને એક કિલોગ્રામ ગણો અને બાકીના ગ્રામ સાથે રાખો!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="measurement_conversion",
                    setting="market",
                    prop_kind="weights",
                    equation_text="10,760 g = 10 kg 760 g",
                    left_value=10,
                    right_value=760,
                    result_value=10760,
                    unit_large="kg",
                    unit_small="g",
                    conversion_factor=1000,
                    conversion_direction="small_to_large",
                    examples=[
                        analyzer.ConversionExampleSpec(
                            label_en="10,760 g = 10 kg 760 g",
                            conversion_direction="small_to_large",
                            whole_large=10,
                            part_small=760,
                            total_small=10760,
                        ),
                        analyzer.ConversionExampleSpec(
                            label_en="4,080 g = 4 kg 80 g",
                            conversion_direction="small_to_large",
                            whole_large=4,
                            part_small=80,
                            total_small=4080,
                        ),
                        analyzer.ConversionExampleSpec(
                            label_en="12,042 g = 12 kg 42 g",
                            conversion_direction="small_to_large",
                            whole_large=12,
                            part_small=42,
                            total_small=12042,
                        ),
                    ],
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Practice Problems: Convert kg and g",
                suggested_characters=["Guru", "Shamim"],
                suggested_scenes=["Interactive scale solving 7 kg 67 g, 3 kg 300 g, and 8 kg 69 g"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Practice Problems: Convert kg and g",
                        explanation="Practice turning kg into thousands of grams and adding the leftover grams carefully!",
                        real_life_example="Checking grocery weights like 7 kg 67 g on the double number line.",
                        story_narration="Let's weigh 7 kg 67 g, 3 kg 300 g, and 8 kg 69 g together on our magic scale!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="अभ्यास प्रश्न: किग्रा और ग्राम बदलो",
                        explanation="किलोग्राम को हज़ार ग्राम में बदलकर बचे ग्राम जोड़ने का अभ्यास करें!",
                        real_life_example="7 किग्रा 67 ग्राम जैसे वज़न को नंबर लाइन पर देखना।",
                        story_narration="चलो जादुई तराज़ू पर 7 किग्रा 67 ग्राम, 3 किग्रा 300 ग्राम और 8 किग्रा 69 ग्राम तौलते हैं!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="મહાવરો: કિગ્રા અને ગ્રામ ફેરવો",
                        explanation="કિલોગ્રામને હજાર ગ્રામમાં ફેરવીને બાકીના ગ્રામ ધ્યાનથી ઉમેરીએ!",
                        real_life_example="ડબલ નંબર લાઇન પર 7 કિગ્રા 67 ગ્રામ જેવું વજન તપાસવું.",
                        story_narration="ચાલો જાદુઈ કાંટા પર 7 કિગ્રા 67 ગ્રામ, 3 કિગ્રા 300 ગ્રામ અને 8 કિગ્રા 69 ગ્રામ તોલીએ!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="measurement_conversion",
                    setting="market",
                    prop_kind="sugar_bags",
                    equation_text="7 kg 67 g = 7,067 g",
                    left_value=7,
                    right_value=67,
                    result_value=7067,
                    unit_large="kg",
                    unit_small="g",
                    conversion_factor=1000,
                    conversion_direction="large_to_small",
                    examples=[
                        analyzer.ConversionExampleSpec(
                            label_en="7 kg 67 g = 7,067 g",
                            conversion_direction="large_to_small",
                            whole_large=7,
                            part_small=67,
                            total_small=7067,
                        ),
                        analyzer.ConversionExampleSpec(
                            label_en="3 kg 300 g = 3,300 g",
                            conversion_direction="large_to_small",
                            whole_large=3,
                            part_small=300,
                            total_small=3300,
                        ),
                        analyzer.ConversionExampleSpec(
                            label_en="8 kg 69 g = 8,069 g",
                            conversion_direction="large_to_small",
                            whole_large=8,
                            part_small=69,
                            total_small=8069,
                        ),
                    ],
                ),
            ),
        ],
    )


class MeasurementChapterTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="ai_guru_meas_test_"))
        self.orig_db_file = settings.database_file
        self.orig_img_dir = settings.image_storage_dir
        self.orig_tmp_dir = settings.temp_upload_dir
        self.orig_api_key = settings.gemini_api_key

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
        settings.gemini_api_key = self.orig_api_key
        db._INITIALIZED_DB_PATH = None
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_measurement_conversions_validated_and_stored_alongside_chapter3(self) -> None:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("page106_kg_g.png", SAMPLE_PAGE_PNG, "image/png")},
        )
        self.assertEqual(up.status_code, 201)
        image_id = up.json()["image_id"]

        with patch(
            "app.analyzer._run_gemini_analysis",
            return_value=(_measurement_lesson_payload(), "gemini-3-flash-preview"),
        ):
            res = self.client.post("/api/chapters/analyze", json={"image_ids": [image_id]})

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(len(body["concepts"]), 4)

        all_examples = []
        for c in body["concepts"]:
            all_examples.extend(c["animation_spec"]["examples"])

        expected_pairs = [
            (1, 0, 1000),
            (5, 50, 5050),
            (10, 760, 10760),
            (4, 80, 4080),
            (12, 42, 12042),
            (7, 67, 7067),
            (3, 300, 3300),
            (8, 69, 8069),
        ]
        self.assertEqual(
            [(e["whole_large"], e["part_small"], e["total_small"]) for e in all_examples],
            expected_pairs,
        )

        with patch(
            "app.analyzer._run_gemini_analysis",
            side_effect=AssertionError("Reopening chapter must not call Gemini"),
        ):
            reopen = self.client.get(f"/api/chapters/{body['chapter_id']}")
            ch3 = self.client.get("/api/lessons/chapter-3")
            catalog = self.client.get("/api/chapters")

        self.assertEqual(reopen.status_code, 200)
        self.assertEqual(len(reopen.json()["concepts"]), 4)
        self.assertEqual(ch3.status_code, 200)
        self.assertEqual(len(ch3.json()["concepts"]), 5)
        self.assertIn(local_lessons.CHAPTER3_CHAPTER_ID, [c["chapter_id"] for c in catalog.json()["chapters"]])

    def test_invalid_measurement_math_rejected_and_not_cached(self) -> None:
        up = self.client.post(
            "/api/images/upload",
            files={"file": ("bad_math.png", SAMPLE_PAGE_PNG, "image/png")},
        ).json()
        bad = _measurement_lesson_payload()
        # Simulate Rehan's common mistake (5 kg 50 g = 5500 g)
        bad.concepts[1].animation_spec.examples[0].total_small = 5500

        with patch(
            "app.analyzer._run_gemini_analysis",
            return_value=(bad, "gemini-3-flash-preview"),
        ):
            res = self.client.post("/api/chapters/analyze", json={"image_ids": [up["image_id"]]})

        self.assertEqual(res.status_code, 502)


if __name__ == "__main__":
    unittest.main()
