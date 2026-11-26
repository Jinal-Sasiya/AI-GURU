"""Regression tests for single-source-of-truth concept validation and MP4 spec alignment."""

from __future__ import annotations

import unittest

from app import analyzer, db, video_engine


def _localized_text(title: str) -> analyzer.ConceptTranslations:
    return analyzer.ConceptTranslations(
        en=analyzer.LocalizedConceptText(
            title=title,
            explanation=f"Explain {title}.",
            real_life_example=f"Example of {title}.",
            story_narration=f"Story of {title}.",
        ),
        hi=analyzer.LocalizedConceptText(
            title="गणित अभ्यास",
            explanation="सरल अभ्यास।",
            real_life_example="उदाहरण।",
            story_narration="कहानी।",
        ),
        gu=analyzer.LocalizedConceptText(
            title="ગણિત મહાવરો",
            explanation="સરળ મહાવરો.",
            real_life_example="ઉદાહરણ.",
            story_narration="વાર્તા.",
        ),
    )


def _lesson_payload(concepts: list[analyzer.GeminiConceptItem]) -> analyzer.GeminiTextbookAnalysis:
    return analyzer.GeminiTextbookAnalysis(
        readable=True,
        subject_name="Mathematics",
        chapter_or_topic="Chapter 4: 2-Digit Addition",
        chapter_overview="Add 2-digit numbers carefully.",
        translations=analyzer.LessonTranslations(
            en=analyzer.LocalizedLessonText(
                subject_name="Mathematics",
                chapter_or_topic="Chapter 4: 2-Digit Addition",
                chapter_overview="Add 2-digit numbers carefully.",
            ),
            hi=analyzer.LocalizedLessonText(
                subject_name="गणित",
                chapter_or_topic="दो अंकों का जोड़",
                chapter_overview="आसान परिचय।",
            ),
            gu=analyzer.LocalizedLessonText(
                subject_name="ગણિત",
                chapter_or_topic="બે અંકના સરવાળા",
                chapter_overview="સરળ પરિચય.",
            ),
        ),
        concepts=concepts,
    )


class SingleSourceOfTruthTests(unittest.TestCase):
    def test_large_single_addition_promotes_to_place_value_without_clamping(self) -> None:
        raw = _lesson_payload(
            [
                analyzer.GeminiConceptItem(
                    canonical_title_en="Adding Tens and Ones",
                    translations=_localized_text("Adding Tens and Ones"),
                    animation_spec=analyzer.ConceptAnimationSpec(
                        archetype="place_value_addition",
                        setting="classroom",
                        prop_kind="sticks",
                        equation_text="23 + 14 = 37",
                        left_tens=2,
                        left_ones=3,
                        right_tens=1,
                        right_ones=4,
                    ),
                ),
                analyzer.GeminiConceptItem(
                    canonical_title_en="Practice Time: 12 + 15",
                    translations=_localized_text("Practice Time: 12 + 15"),
                    animation_spec=analyzer.ConceptAnimationSpec(
                        archetype="single_addition",
                        setting="playroom",
                        prop_kind="marbles",
                        equation_text="12 + 15 = 27",
                        left_value=12,
                        right_value=15,
                        result_value=27,
                    ),
                ),
                analyzer.GeminiConceptItem(
                    canonical_title_en="Word Problem: Raju's Mangoes",
                    translations=_localized_text("Word Problem: Raju's Mangoes"),
                    animation_spec=analyzer.ConceptAnimationSpec(
                        archetype="word_problem",
                        setting="market",
                        prop_kind="mangoes",
                        equation_text="14 + 12 = 26",
                        left_value=14,
                        right_value=12,
                        result_value=26,
                    ),
                ),
            ]
        )

        _lesson_tr, cleaned_concepts = analyzer._validate_multilingual_analysis(raw)
        c1, c2, c3 = cleaned_concepts

        assert c1.animation_spec is not None
        self.assertEqual(c1.animation_spec.left_value, 23)
        self.assertEqual(c1.animation_spec.right_value, 14)
        self.assertEqual(c1.animation_spec.result_value, 37)

        assert c2.animation_spec is not None
        self.assertEqual(c2.animation_spec.archetype, "place_value_addition")
        self.assertEqual(c2.animation_spec.left_value, 12)
        self.assertEqual(c2.animation_spec.right_value, 15)
        self.assertEqual(c2.animation_spec.result_value, 27)
        self.assertEqual(c2.animation_spec.left_tens, 1)
        self.assertEqual(c2.animation_spec.left_ones, 2)
        self.assertEqual(c2.animation_spec.right_tens, 1)
        self.assertEqual(c2.animation_spec.right_ones, 5)

        assert c3.animation_spec is not None
        self.assertEqual(c3.animation_spec.archetype, "place_value_addition")
        self.assertEqual(c3.animation_spec.result_value, 26)

    def test_mismatched_equation_result_is_rejected(self) -> None:
        bad = _lesson_payload(
            [
                analyzer.GeminiConceptItem(
                    canonical_title_en="Bad Math",
                    translations=_localized_text("Bad Math"),
                    animation_spec=analyzer.ConceptAnimationSpec(
                        archetype="single_addition",
                        left_value=12,
                        right_value=15,
                        result_value=30,
                    ),
                )
            ]
        )
        with self.assertRaises(ValueError):
            analyzer._validate_multilingual_analysis(bad)

    def test_mp4_scene_spec_uses_canonical_animation_spec_without_3_plus_2_fallback(self) -> None:
        ctx_c2 = db.ConceptVideoContext(
            concept_id="c2-id",
            lesson_id="l1",
            subject_name="Math",
            chapter_or_topic="2-Digit Addition",
            title="Practice Time: Marble and Pencil Addition",
            explanation="12 marbles plus 15 marbles.",
            real_life_example="12 + 15 = 27",
            story_narration="Count 12 and 15.",
            suggested_characters=["Aarav", "Mira"],
            suggested_scenes=["classroom"],
            animation_spec={
                "archetype": "place_value_addition",
                "setting": "classroom",
                "prop_kind": "marbles",
                "left_value": 12,
                "right_value": 15,
                "result_value": 27,
            },
        )
        spec_c2 = video_engine.build_scene_spec(ctx_c2)
        self.assertIn("12 + 15 = 27", spec_c2.labels)
        self.assertNotIn("3 + 2 = 5", spec_c2.labels)

        ctx_meas = db.ConceptVideoContext(
            concept_id="m2-id",
            lesson_id="l2",
            subject_name="Math",
            chapter_or_topic="Measurement",
            title="Double Number Line Conversions",
            explanation="Convert 10,760 g.",
            real_life_example="10,760 g = 10 kg 760 g",
            story_narration="Divide by 1000.",
            suggested_characters=["Aarav", "Mira"],
            suggested_scenes=["market"],
            animation_spec={
                "archetype": "measurement_conversion",
                "conversion_direction": "small_to_large",
                "left_value": 10,
                "right_value": 760,
                "result_value": 10760,
                "unit_large": "kg",
                "unit_small": "g",
                "conversion_factor": 1000,
                "examples": [
                    {
                        "conversion_direction": "small_to_large",
                        "whole_large": 10,
                        "part_small": 760,
                        "total_small": 10760,
                    }
                ],
            },
        )
        spec_m2 = video_engine.build_scene_spec(ctx_meas)
        self.assertIn("10,760 g = 10 kg 760 g", spec_m2.labels)


if __name__ == "__main__":
    unittest.main()
