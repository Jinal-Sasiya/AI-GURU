"""Tests for Phase 1 multi-chapter SQLite schema, endpoints, caching, and Chapters 3/4/5."""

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

PNG_PAGE_A = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
)
PNG_PAGE_B = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de"
    "0000000c49444154789c63f8cfc000000301010018dd8d0b0000000049454e44ae426082"
)
PNG_PAGE_C = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000002000000020802000000fdd49a73"
    "0000001049444154789c63606060f80f0001040100f1244e5e0000000049454e44ae426082"
)


def _make_beats(
    en: tuple[str, str, str, str, str],
    hi: tuple[str, str, str, str, str],
    gu: tuple[str, str, str, str, str],
) -> analyzer.MicroBeatTranslations:
    return analyzer.MicroBeatTranslations(
        en=analyzer.LocalizedMicroBeats(
            beat1_intro=en[0],
            beat2_action=en[1],
            beat3_count=en[2],
            beat4_equation=en[3],
            beat5_celebrate=en[4],
        ),
        hi=analyzer.LocalizedMicroBeats(
            beat1_intro=hi[0],
            beat2_action=hi[1],
            beat3_count=hi[2],
            beat4_equation=hi[3],
            beat5_celebrate=hi[4],
        ),
        gu=analyzer.LocalizedMicroBeats(
            beat1_intro=gu[0],
            beat2_action=gu[1],
            beat3_count=gu[2],
            beat4_equation=gu[3],
            beat5_celebrate=gu[4],
        ),
    )


def _make_qa(
    en_q: tuple[str, list[str], str, str],
    hi_q: tuple[str, list[str], str, str],
    gu_q: tuple[str, list[str], str, str],
) -> analyzer.ConceptQAItem:
    return analyzer.ConceptQAItem(
        translations=analyzer.QATranslations(
            en=analyzer.LocalizedQAText(
                question=en_q[0],
                options=en_q[1],
                answer=en_q[2],
                explanation=en_q[3],
            ),
            hi=analyzer.LocalizedQAText(
                question=hi_q[0],
                options=hi_q[1],
                answer=hi_q[2],
                explanation=hi_q[3],
            ),
            gu=analyzer.LocalizedQAText(
                question=gu_q[0],
                options=gu_q[1],
                answer=gu_q[2],
                explanation=gu_q[3],
            ),
        )
    )


def _chapter4_analysis() -> analyzer.GeminiTextbookAnalysis:
    return analyzer.GeminiTextbookAnalysis(
        readable=True,
        subject_name="Math",
        chapter_or_topic="Chapter 4: 2-Digit Addition",
        chapter_overview="Add tens bundles and ones sticks together to find two-digit totals.",
        translations=analyzer.LessonTranslations(
            en=analyzer.LocalizedLessonText(
                subject_name="Math",
                chapter_or_topic="Chapter 4: 2-Digit Addition",
                chapter_overview="Add tens bundles and ones sticks together to find two-digit totals.",
            ),
            hi=analyzer.LocalizedLessonText(
                subject_name="गणित",
                chapter_or_topic="अध्याय 4: दो अंकों का जोड़",
                chapter_overview="दहाई के बंडल और इकाई की छड़ियों को मिलाकर दो अंकों का जोड़ सीखें।",
            ),
            gu=analyzer.LocalizedLessonText(
                subject_name="ગણિત",
                chapter_or_topic="પ્રકરણ 4: બે અંકના સરવાળા",
                chapter_overview="દશકના બંડલ અને એકમની સળીઓ ભેગી કરીને બે અંકનો સરવાળો શીખો.",
            ),
        ),
        concepts=[
            analyzer.GeminiConceptItem(
                canonical_title_en="Adding Tens and Ones (23 + 14 = 37)",
                suggested_characters=["Aarav", "Guru"],
                suggested_scenes=["23 stick bundles and 14 stick bundles combining into 37"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Adding Tens and Ones (23 + 14 = 37)",
                        explanation="Put tens with tens and ones with ones: 2 tens plus 1 ten makes 3 tens, and 3 ones plus 4 ones makes 7 ones.",
                        real_life_example="2 boxes of 10 crayons plus 3 loose ones and 1 box plus 4 loose ones make 37 crayons.",
                        story_narration="Aarav bundles 23 sticks and adds 14 more sticks to get 37!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="दहाई और इकाई जोड़ना (23 + 14 = 37)",
                        explanation="दहाई को दहाई से और इकाई को इकाई से जोड़ो: 3 दहाई और 7 इकाई बराबर 37!",
                        real_life_example="10-10 पेंसिल के बंडल और खुली पेंसिल गिनना।",
                        story_narration="आरव ने 23 छड़ियों में 14 छड़ियाँ जोड़ीं और 37 बन गईं!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="દશક અને એકમનો સરવાળો (23 + 14 = 37)",
                        explanation="દશકમાં દશક અને એકમમાં એકમ ઉમેરો: 3 દશક અને 7 એકમ એટલે 37!",
                        real_life_example="10-10 પેન્સિલના બંડલ અને છૂટી પેન્સિલ ગણવી.",
                        story_narration="આરવે 23 સળીમાં 14 સળી ઉમેરીને 37 બનાવી!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="place_value_addition",
                    setting="classroom",
                    prop_kind="sticks",
                    equation_text="23 + 14 = 37",
                    left_value=23,
                    right_value=14,
                    result_value=37,
                    left_tens=2,
                    left_ones=3,
                    right_tens=1,
                    right_ones=4,
                    visual_instructions="Show 2 tens bundles and 3 single sticks on left, 1 ten bundle and 4 ones on right, merge into tens and ones.",
                ),
                interactive_activity=analyzer.ConceptActivitySpec(
                    activity_type="build_tens_ones",
                    target_count=10,
                    translations=analyzer.ActivityTranslations(
                        en=analyzer.LocalizedActivityText(
                            prompt="Tap the tens bundles first, then count the ones!",
                            success_feedback="Awesome! 3 tens and 7 ones make 37!",
                        ),
                        hi=analyzer.LocalizedActivityText(
                            prompt="पहले दहाई के बंडल दबाएँ, फिर इकाई गिनें!",
                            success_feedback="शाबाश! 3 दहाई और 7 इकाई बराबर 37!",
                        ),
                        gu=analyzer.LocalizedActivityText(
                            prompt="પહેલા દશકના બંડલ દબાવો, પછી એકમ ગણો!",
                            success_feedback="શાબાશ! 3 દશક અને 7 એકમ એટલે 37!",
                        ),
                    ),
                ),
                qa_items=[
                    _make_qa(
                        ("How many tens in 23?", ["2", "3", "5"], "2", "23 has 2 tens and 3 ones."),
                        ("23 में कितनी दहाई हैं?", ["2", "3", "5"], "2", "23 में 2 दहाई और 3 इकाई हैं।"),
                        ("23 માં કેટલા દશક છે?", ["2", "3", "5"], "2", "23 માં 2 દશક અને 3 એકમ છે."),
                    )
                ],
                micro_beats=_make_beats(
                    ("2 tens 3 ones.", "Add 14 more!", "3 tens 7 ones.", "23 plus 14 is 37!", "Great!"),
                    ("2 दहाई 3 इकाई।", "14 और जोड़ो!", "3 दहाई 7 इकाई।", "23 और 14 बराबर 37!", "शाबाश!"),
                    ("2 દશક 3 એકમ.", "14 વધુ ઉમેરો!", "3 દશક 7 એકમ.", "23 વત્તા 14 બરાબર 37!", "વાહ!"),
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Activity 1: Adding Marbles in Jars (12 + 15 = 27)",
                suggested_characters=["Guru"],
                suggested_scenes=["Two glass jars filled with 12 and 15 marbles"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Activity 1: Adding Marbles in Jars (12 + 15 = 27)",
                        explanation="Add 1 ten and 2 ones to 1 ten and 5 ones to make 27 marbles!",
                        real_life_example="Combining two jars of toy marbles at home.",
                        story_narration="We pour 12 marbles and 15 marbles together to fill 27 marbles!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="गतिविधि 1: कंचों का जोड़ (12 + 15 = 27)",
                        explanation="12 कंचों और 15 कंचों को मिलाकर कुल 27 कंचे होते हैं।",
                        real_life_example="कंचों के दो डिब्बे एक साथ गिनना।",
                        story_narration="12 और 15 कंचे मिलकर 27 कंचे बन जाते हैं!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="પ્રવૃત્તિ 1: લખોટીનો સરવાળો (12 + 15 = 27)",
                        explanation="12 લખોટી અને 15 લખોટી ભેગી કરતાં કુલ 27 લખોટી થાય.",
                        real_life_example="બે બરણીની લખોટીઓ ભેગી કરીને ગણવી.",
                        story_narration="12 અને 15 લખોટીઓ મળીને કુલ 27 થાય છે!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="place_value_addition",
                    setting="playroom",
                    prop_kind="marbles",
                    equation_text="12 + 15 = 27",
                    left_value=12,
                    right_value=15,
                    result_value=27,
                    left_tens=1,
                    left_ones=2,
                    right_tens=1,
                    right_ones=5,
                    visual_instructions="Two jars show tens & ones marble groups combining to 27.",
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Activity 2: Adding Pencils (21 + 13 = 34)",
                suggested_characters=["Guru"],
                suggested_scenes=["21 pencils plus 13 pencils"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Activity 2: Adding Pencils (21 + 13 = 34)",
                        explanation="21 plus 13 makes 3 tens and 4 ones, which equals 34.",
                        real_life_example="Counting colored pencil packs together.",
                        story_narration="Two bundles of ten plus singles join 13 pencils to make 34!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="गतिविधि 2: पेंसिल जोड़ना (21 + 13 = 34)",
                        explanation="21 और 13 मिलकर 34 पेंसिल हो जाती हैं।",
                        real_life_example="स्कूल बैग की रंगीन पेंसिल गिनना।",
                        story_narration="21 पेंसिलों में 13 जोड़ने पर 34 पेंसिल बनती हैं!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="પ્રવૃત્તિ 2: પેન્સિલનો સરવાળો (21 + 13 = 34)",
                        explanation="21 અને 13 ભેગા કરતાં 34 પેન્સિલ થાય છે.",
                        real_life_example="રંગીન પેન્સિલના બોક્સ ગણવા.",
                        story_narration="21 પેન્સિલમાં 13 ઉમેરતા 34 પેન્સિલ થાય છે!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="place_value_addition",
                    setting="classroom",
                    prop_kind="pencils",
                    equation_text="21 + 13 = 34",
                    left_value=21,
                    right_value=13,
                    result_value=34,
                    left_tens=2,
                    left_ones=1,
                    right_tens=1,
                    right_ones=3,
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Word Problem: Raju's Mangoes (14 + 12 = 26)",
                suggested_characters=["Raju"],
                suggested_scenes=["Raju with a basket of 14 mangoes receiving 12 more"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Word Problem: Raju's Mangoes (14 + 12 = 26)",
                        explanation="Raju has 14 mangoes and gets 12 more. 14 plus 12 equals 26 mangoes!",
                        real_life_example="Adding ripe mangoes into a fruit basket.",
                        story_narration="Raju puts 12 sweet mangoes into his basket of 14 to get 26!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="शब्द प्रश्न: राजू के आम (14 + 12 = 26)",
                        explanation="राजू के पास 14 आम हैं और 12 और मिले, तो कुल 26 आम हो गए।",
                        real_life_example="टोकरी में आम रखना।",
                        story_narration="राजू की टोकरी में 14 आम और 12 आम मिलकर 26 आम हुए!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="શબ્દ કોયડો: રાજુની કેરીઓ (14 + 12 = 26)",
                        explanation="રાજુ પાસે 14 કેરી છે અને 12 વધુ મળે, તો કુલ 26 કેરી થાય.",
                        real_life_example="ટોપલીમાં મીઠી કેરીઓ ગણવી.",
                        story_narration="રાજુની ટોપલીમાં 14 અને 12 કેરી મળીને 26 થઈ!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="word_problem",
                    setting="market",
                    prop_kind="mangoes",
                    equation_text="14 + 12 = 26",
                    left_value=14,
                    right_value=12,
                    result_value=26,
                    left_tens=1,
                    left_ones=4,
                    right_tens=1,
                    right_ones=2,
                ),
            ),
        ],
    )


def _chapter5_analysis() -> analyzer.GeminiTextbookAnalysis:
    return analyzer.GeminiTextbookAnalysis(
        readable=True,
        subject_name="Math",
        chapter_or_topic="Chapter 5: Multiplication",
        chapter_overview="Learn equal groups, repeated addition, and multiplication!",
        translations=analyzer.LessonTranslations(
            en=analyzer.LocalizedLessonText(
                subject_name="Math",
                chapter_or_topic="Chapter 5: Multiplication",
                chapter_overview="Learn equal groups, repeated addition, and multiplication!",
            ),
            hi=analyzer.LocalizedLessonText(
                subject_name="गणित",
                chapter_or_topic="अध्याय 5: गुणा",
                chapter_overview="बराबर समूह, बार-बार जोड़ और गुणा करना सीखें!",
            ),
            gu=analyzer.LocalizedLessonText(
                subject_name="ગણિત",
                chapter_or_topic="પ્રકરણ 5: ગુણાકાર",
                chapter_overview="સમાન જૂથ, વારંવાર સરવાળો અને ગુણાકાર શીખો!",
            ),
        ),
        concepts=[
            analyzer.GeminiConceptItem(
                canonical_title_en="Understanding Equal Groups",
                suggested_characters=["Meera"],
                suggested_scenes=["Three shelves with equal plates of snacks"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Understanding Equal Groups",
                        explanation="Equal groups have the exact same number of items in every group.",
                        real_life_example="Three shelves with the same number of cups on each shelf.",
                        story_narration="Meera checks three tidy shelves and finds equal groups on every plate!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="बराबर समूह समझना",
                        explanation="बराबर समूह में हर समूह में एक जैसी संख्या में चीज़ें होती हैं।",
                        real_life_example="हर थाली में बराबर लड्डू रखना।",
                        story_narration="मीरा हर शेल्फ पर बराबर-बराबर समूह देखती है!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="સમાન જૂથ સમજવા",
                        explanation="સમાન જૂથમાં દરેક જૂથમાં સરખી સંખ્યામાં વસ્તુઓ હોય છે.",
                        real_life_example="દરેક થાળીમાં સરખા લાડુ મૂકવા.",
                        story_narration="મીરા ત્રણ ખાનામાં સમાન જૂથો જુએ છે!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="equal_groups",
                    setting="kitchen",
                    prop_kind="plates",
                    equation_text="3 equal groups",
                    group_count=3,
                    items_per_group=3,
                    result_value=9,
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="3 Groups of 4 Apples (3 x 4 = 12)",
                suggested_characters=["Timmy"],
                suggested_scenes=["Three plates holding 4 red apples each"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="3 Groups of 4 Apples (3 x 4 = 12)",
                        explanation="3 plates with 4 apples on each plate makes 12 apples: 3 times 4 equals 12!",
                        real_life_example="Putting 4 apple slices on 3 picnic plates.",
                        story_narration="Three plates hold four red apples each, making twelve apples!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="4 सेब के 3 समूह (3 x 4 = 12)",
                        explanation="3 प्लेट में 4-4 सेब रखने पर कुल 12 सेब बनते हैं।",
                        real_life_example="तीन प्लेटों में चार-चार सेब रखना।",
                        story_narration="तीन प्लेटों में चार-चार लाल सेब मिलकर बारह सेब बने!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="4 સફરજનના 3 જૂથ (3 x 4 = 12)",
                        explanation="3 થાળીમાં 4-4 સફરજન હોય તો કુલ 12 સફરજન થાય.",
                        real_life_example="ત્રણ થાળીમાં ચાર-ચાર સફરજન ગોઠવવા.",
                        story_narration="ત્રણ થાળીમાં ચાર-ચાર લાલ સફરજન મળીને બાર થયા!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="equal_groups",
                    setting="orchard",
                    prop_kind="apples",
                    equation_text="3 x 4 = 12",
                    left_value=3,
                    right_value=4,
                    result_value=12,
                    group_count=3,
                    items_per_group=4,
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Activity 1: Bananas Repeated Addition (4 x 3 = 12)",
                suggested_characters=["Monkey"],
                suggested_scenes=["Four banana bunches of 3 yellow bananas"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Activity 1: Bananas Repeated Addition (4 x 3 = 12)",
                        explanation="3 + 3 + 3 + 3 equals 12. That is 4 groups of 3, or 4 times 3 = 12!",
                        real_life_example="Counting 4 banana bunches with 3 bananas in each bunch.",
                        story_narration="Four sunny bunches of three bananas make twelve tasty bananas!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="गतिविधि 1: केले और बार-बार जोड़ (4 x 3 = 12)",
                        explanation="3 + 3 + 3 + 3 बराबर 12! यानी 4 बार 3 बराबर 12!",
                        real_life_example="चार गुच्छों में तीन-तीन केले गिनना।",
                        story_narration="तीन-तीन केलों के चार गुच्छे मिलकर बारह केले बनाते हैं!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="પ્રવૃત્તિ 1: કેળાનો વારંવાર સરવાળો (4 x 3 = 12)",
                        explanation="3 + 3 + 3 + 3 એટલે 12! 4 જૂથમાં 3 એટલે 12!",
                        real_life_example="ચાર લૂમમાં ત્રણ-ત્રણ કેળા ગણવા.",
                        story_narration="ત્રણ-ત્રણ કેળાની ચાર લૂમ મળીને બાર કેળા થાય!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="repeated_addition",
                    setting="orchard",
                    prop_kind="bananas",
                    equation_text="4 x 3 = 12",
                    left_value=4,
                    right_value=3,
                    result_value=12,
                    group_count=4,
                    items_per_group=3,
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Activity 2: Buttons on Shirts (3 x 5 = 15)",
                suggested_characters=["Guru"],
                suggested_scenes=["Three blue shirts with 5 buttons each"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Activity 2: Buttons on Shirts (3 x 5 = 15)",
                        explanation="3 shirts with 5 buttons on each shirt make 15 buttons in all!",
                        real_life_example="Counting buttons down 3 school shirts.",
                        story_narration="Three blue shirts sparkle with five bright buttons each—fifteen total!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="गतिविधि 2: कमीज़ के बटन (3 x 5 = 15)",
                        explanation="3 कमीज़ पर 5-5 बटन होने से कुल 15 बटन हो जाते हैं।",
                        real_life_example="तीन शर्ट के पाँच-पाँच बटन गिनना।",
                        story_narration="तीन नीली कमीज़ों पर पाँच-पाँच बटन मिलकर पंद्रह हुए!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="પ્રવૃત્તિ 2: શર્ટના બટન (3 x 5 = 15)",
                        explanation="3 શર્ટ પર 5-5 બટન હોય તો કુલ 15 બટન થાય છે.",
                        real_life_example="ત્રણ શર્ટ પરના બટન ગણવા.",
                        story_narration="ત્રણ વાદળી શર્ટ પર પાંચ-પાંચ બટન મળીને પંદર થયા!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="equal_groups",
                    setting="playroom",
                    prop_kind="buttons",
                    equation_text="3 x 5 = 15",
                    left_value=3,
                    right_value=5,
                    result_value=15,
                    group_count=3,
                    items_per_group=5,
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Activity 3: Rani's Flower Pots (5 x 3 = 15)",
                suggested_characters=["Rani"],
                suggested_scenes=["Five flower pots with 3 flowers each in Rani's garden"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Activity 3: Rani's Flower Pots (5 x 3 = 15)",
                        explanation="Rani has 5 flower pots with 3 flowers each: 5 times 3 equals 15 flowers!",
                        real_life_example="Counting blooms across flower pots on a balcony.",
                        story_narration="Rani waters five pots with three blooms each for fifteen flowers!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="गतिविधि 3: रानी के गमले (5 x 3 = 15)",
                        explanation="रानी के पास 5 गमले हैं और हर गमले में 3 फूल हैं, तो कुल 15 फूल हुए।",
                        real_life_example="बगीचे के गमलों में फूल गिनना।",
                        story_narration="रानी ने पाँच गमलों में तीन-तीन फूल लगाकर पंद्रह फूल उगाए!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="પ્રવૃત્તિ 3: રાણીના કૂંડા (5 x 3 = 15)",
                        explanation="રાણી પાસે 5 કૂંડા છે અને દરેકમાં 3 ફૂલ છે, એટલે કુલ 15 ફૂલ થયા.",
                        real_life_example="બગીચાના કૂંડામાં ફૂલો ગણવા.",
                        story_narration="રાણીના પાંચ કૂંડામાં ત્રણ-ત્રણ ફૂલ મળીને પંદર ફૂલ થયા!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="word_problem",
                    setting="garden",
                    prop_kind="flowers",
                    equation_text="5 x 3 = 15",
                    left_value=5,
                    right_value=3,
                    result_value=15,
                    group_count=5,
                    items_per_group=3,
                ),
            ),
            analyzer.GeminiConceptItem(
                canonical_title_en="Skip Counting Groups of 3",
                suggested_characters=["Guru"],
                suggested_scenes=["Number hops 3, 6, 9, 12"],
                translations=analyzer.ConceptTranslations(
                    en=analyzer.LocalizedConceptText(
                        title="Skip Counting Groups of 3",
                        explanation="Skip counting by 3 gives 3, 6, 9, 12, 15 quickly!",
                        real_life_example="Hopping 3 steps at a time on floor tiles.",
                        story_narration="Guru hops by threes—three, six, nine, twelve!",
                    ),
                    hi=analyzer.LocalizedConceptText(
                        title="3-3 छोड़कर गिनती",
                        explanation="3 के पहाड़े से 3, 6, 9, 12 जल्दी गिन सकते हैं।",
                        real_life_example="तीन-तीन कदम कूदकर खेलना।",
                        story_narration="गुरु तीन, छह, नौ, बारह कूदकर गिनता है!",
                    ),
                    gu=analyzer.LocalizedConceptText(
                        title="3 ના કૂદકા મારીને ગણતરી",
                        explanation="3-3 ગણીને 3, 6, 9, 12 ઝડપથી ગણી શકાય.",
                        real_life_example="ત્રણ-ત્રણ પગલાં કૂદીને રમવું.",
                        story_narration="ગુરુ ત્રણ, છ, નવ, બાર કૂદીને ગણે છે!",
                    ),
                ),
                animation_spec=analyzer.ConceptAnimationSpec(
                    archetype="repeated_addition",
                    setting="meadow",
                    prop_kind="stars",
                    equation_text="3 + 3 + 3 + 3 = 12",
                    group_count=4,
                    items_per_group=3,
                    result_value=12,
                ),
            ),
        ],
    )


class MultiChapterPhase1Tests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="ai_guru_multichapter_test_"))
        self.orig_db_file = settings.database_file
        self.orig_img_dir = settings.image_storage_dir
        self.orig_tmp_dir = settings.temp_upload_dir
        self.orig_api_key = settings.gemini_api_key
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
        settings.gemini_api_key = self.orig_api_key
        settings.gemini_retry_base_delay_sec = self.orig_backoff
        db._INITIALIZED_DB_PATH = None
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def _upload_sample(self, filename: str, content: bytes) -> str:
        res = self.client.post(
            "/api/images/upload",
            files={"file": (filename, content, "image/png")},
        )
        self.assertEqual(res.status_code, 201)
        return res.json()["image_id"]

    def test_chapter3_preserved_without_gemini_and_listed_in_chapters(self) -> None:
        with (
            patch(
                "app.analyzer._run_gemini_analysis",
                side_effect=AssertionError("Chapter 3 must never invoke Gemini"),
            ),
            patch(
                "app.analyzer._invoke_gemini_structured",
                side_effect=AssertionError("Chapter 3 must never invoke Gemini"),
            ),
        ):
            ch_list = self.client.get("/api/chapters")
            ch3 = self.client.get(f"/api/chapters/{local_lessons.CHAPTER3_CHAPTER_ID}")
            legacy = self.client.get("/api/lessons/chapter-3")

        self.assertEqual(ch_list.status_code, 200)
        self.assertEqual(ch3.status_code, 200)
        self.assertEqual(legacy.status_code, 200)

        chapters = ch_list.json()["chapters"]
        self.assertGreaterEqual(len(chapters), 1)
        self.assertEqual(chapters[0]["chapter_id"], local_lessons.CHAPTER3_CHAPTER_ID)
        self.assertTrue(chapters[0]["is_builtin"])
        self.assertEqual(chapters[0]["concept_count"], 5)

        ch3_body = ch3.json()
        self.assertEqual(ch3_body["chapter_id"], local_lessons.CHAPTER3_CHAPTER_ID)
        self.assertEqual(len(ch3_body["concepts"]), 5)
        self.assertEqual(
            [c["concept_id"] for c in ch3_body["concepts"]],
            [c["concept_id"] for c in legacy.json()["concepts"]],
        )

    def test_multipage_chapter4_and_chapter5_variable_concepts_caching_and_preservation(self) -> None:
        p44 = self._upload_sample("chapter4-p44.png", PNG_PAGE_A)
        p45 = self._upload_sample("chapter4-p45.png", PNG_PAGE_B)
        p58_59 = self._upload_sample("chapter5-p58-59.png", PNG_PAGE_C)

        gemini_calls: list[tuple[str, int]] = []

        def fake_multipage(_api_key: str, _model: str, contents: list[object]):
            # Identify Chapter 4 (2 image parts) cleanly by checking how many Parts exist
            part_count = sum(1 for item in contents if not isinstance(item, str))
            gemini_calls.append(("multipage", part_count))
            return _chapter4_analysis(), "gemini-3-flash-preview"

        def fake_singlepage(_api_key: str, _model: str, _bytes: bytes, _mime: str):
            gemini_calls.append(("singlepage", 1))
            return _chapter5_analysis(), "gemini-3-flash-preview"

        with (
            patch("app.analyzer._invoke_gemini_structured", side_effect=fake_multipage),
            patch("app.analyzer._run_gemini_analysis", side_effect=fake_singlepage),
        ):
            # 1. Analyze 2-page Chapter 4 (4 concepts, NOT hardcoded to 5)
            r_ch4 = self.client.post(
                "/api/chapters/analyze",
                json={"image_ids": [p44, p45]},
            )
            self.assertEqual(r_ch4.status_code, 200)
            ch4 = r_ch4.json()
            self.assertFalse(ch4["cached"])
            self.assertEqual(ch4["chapter_or_topic"], "Chapter 4: 2-Digit Addition")
            self.assertEqual(len(ch4["pages"]), 2)
            self.assertEqual([p["image_id"] for p in ch4["pages"]], [p44, p45])
            self.assertEqual(len(ch4["concepts"]), 4)
            self.assertEqual(
                ch4["concepts"][0]["animation_spec"]["archetype"],
                "place_value_addition",
            )
            self.assertEqual(ch4["concepts"][0]["animation_spec"]["left_tens"], 2)
            self.assertEqual(ch4["concepts"][0]["animation_spec"]["left_ones"], 3)
            self.assertEqual(len(ch4["concepts"][0]["qa_items"]), 1)
            self.assertIsNotNone(ch4["concepts"][0]["interactive_activity"])
            self.assertIsNotNone(ch4["concepts"][0]["micro_beats"])
            self.assertEqual(gemini_calls, [("multipage", 2)])

            # 2. Re-analyzing identical ordered pages hits SQLite cache with 0 Gemini calls
            r_ch4_repeat = self.client.post(
                "/api/chapters/analyze",
                json={"image_ids": [p44, p45]},
            )
            self.assertEqual(r_ch4_repeat.status_code, 200)
            self.assertTrue(r_ch4_repeat.json()["cached"])
            self.assertEqual(r_ch4_repeat.json()["chapter_id"], ch4["chapter_id"])
            self.assertEqual(len(gemini_calls), 1)

            # 3. Analyze Chapter 5 (6 concepts, NOT hardcoded to 5)
            r_ch5 = self.client.post(
                "/api/chapters/analyze",
                json={"image_ids": [p58_59]},
            )
            self.assertEqual(r_ch5.status_code, 200)
            ch5 = r_ch5.json()
            self.assertFalse(ch5["cached"])
            self.assertNotEqual(ch5["chapter_id"], ch4["chapter_id"])
            self.assertEqual(len(ch5["concepts"]), 6)
            self.assertEqual(
                ch5["concepts"][1]["animation_spec"]["archetype"],
                "equal_groups",
            )
            self.assertEqual(ch5["concepts"][1]["animation_spec"]["group_count"], 3)
            self.assertEqual(ch5["concepts"][1]["animation_spec"]["items_per_group"], 4)
            self.assertEqual(ch5["concepts"][1]["animation_spec"]["result_value"], 12)
            self.assertEqual(len(gemini_calls), 2)

        # 4. Subsequent GET /api/chapters, GET /api/chapters/{id}, /api/images/file/{id},
        #    and /api/lessons/chapter-3 must NEVER invoke Gemini and must preserve all chapters.
        with (
            patch(
                "app.analyzer._invoke_gemini_structured",
                side_effect=AssertionError("Cached reads must never call Gemini"),
            ),
            patch(
                "app.analyzer._run_gemini_analysis",
                side_effect=AssertionError("Cached reads must never call Gemini"),
            ),
        ):
            listing = self.client.get("/api/chapters")
            self.assertEqual(listing.status_code, 200)
            listed = listing.json()["chapters"]
            listed_ids = [item["chapter_id"] for item in listed]
            self.assertEqual(listed_ids[0], local_lessons.CHAPTER3_CHAPTER_ID)
            self.assertIn(ch4["chapter_id"], listed_ids)
            self.assertIn(ch5["chapter_id"], listed_ids)

            fetched_ch4 = self.client.get(f"/api/chapters/{ch4['chapter_id']}").json()
            fetched_ch5 = self.client.get(f"/api/chapters/{ch5['chapter_id']}").json()
            self.assertEqual(len(fetched_ch4["concepts"]), 4)
            self.assertEqual(len(fetched_ch5["concepts"]), 6)

            page_img = self.client.get(f"/api/images/file/{p44}")
            self.assertEqual(page_img.status_code, 200)
            self.assertEqual(page_img.content, PNG_PAGE_A)

            ch3_still_intact = self.client.get("/api/lessons/chapter-3")
            self.assertEqual(ch3_still_intact.status_code, 200)
            self.assertEqual(len(ch3_still_intact.json()["concepts"]), 5)

    def test_unreadable_multipage_chapter_not_cached_and_invalid_ids_rejected(self) -> None:
        p1 = self._upload_sample("blurry.png", PNG_PAGE_A)
        unreadable = analyzer.GeminiTextbookAnalysis(
            readable=False,
            unreadable_reason="The page picture is blurry. Please take another clear photo!",
            subject_name="Unknown",
            chapter_or_topic="Unknown",
            chapter_overview="Unknown",
            translations=None,
            concepts=[],
        )

        with patch(
            "app.analyzer._run_gemini_analysis",
            return_value=(unreadable, "gemini-3-flash-preview"),
        ):
            res = self.client.post("/api/chapters/analyze", json={"image_ids": [p1]})
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.json()["readable"])
        self.assertIsNone(res.json()["chapter_id"])

        with db.get_connection() as conn:
            non_builtin = conn.execute(
                "SELECT COUNT(*) FROM chapters WHERE is_builtin = 0"
            ).fetchone()[0]
        self.assertEqual(non_builtin, 0)

        bad_req = self.client.post("/api/chapters/analyze", json={"image_ids": []})
        self.assertEqual(bad_req.status_code, 422)
        missing_ch = self.client.get("/api/chapters/does_not_exist_123")
        self.assertEqual(missing_ch.status_code, 404)
        bad_ch = self.client.get("/api/chapters/invalid$id")
        self.assertEqual(bad_ch.status_code, 400)


if __name__ == "__main__":
    unittest.main()
